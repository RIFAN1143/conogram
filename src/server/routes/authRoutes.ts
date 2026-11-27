import crypto from 'node:crypto';
import fs from 'node:fs';
import { Router, type Request } from 'express';
import { and, desc, eq, gte, isNull } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { emailOtps, mediaFiles, users } from '../../db/schema.ts';
import {
  clearSessionCookie,
  createUserSession,
  hashOtpCode,
  hashPassword,
  requireAuth,
  revokeUnlockSession,
  revokeUnlockToken,
  revokeUserSession,
  sanitizeUserProfile,
  setSessionCookie,
  signMediaToken,
  touchUserSession,
  verifyPassword,
  type AuthRequest,
} from '../auth.ts';
import { getEmailProvider, isEmailServiceConfigured, sendOtpEmail } from '../mailer.ts';
import { revokeSocketsUnlock, syncUserChatLockVersion } from '../realtime.ts';
import {
  readUploadAsBase64,
  resolveUploadPath,
  uploadMiddleware,
} from '../storage.ts';

const router = Router();

const OTP_COOLDOWN_SECONDS = 60;
const OTP_EXPIRY_MS = 10 * 60 * 1000;
const MAX_OTP_PER_15_MIN = 5;

const ipRateLimits = new Map<string, number[]>();

function checkIpRateLimit(req: Request, bucket: string, maxHits: number, windowMs: number): boolean {
  const ip = req.ip || req.socket.remoteAddress || 'unknown';
  const key = `${bucket}:${ip}`;
  const now = Date.now();
  const recent = (ipRateLimits.get(key) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxHits) {
    ipRateLimits.set(key, recent);
    return false;
  }
  recent.push(now);
  ipRateLimits.set(key, recent);
  return true;
}

function normalizeEmail(emailRaw: unknown): string | null {
  const email = String(emailRaw || '').trim().toLowerCase();
  if (!email || email.length > 254) return null;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return null;
  return email;
}

async function checkEmailOtpLimits(email: string, purpose: 'register' | 'reset_password') {
  const now = Date.now();
  const windowStart = new Date(now - 15 * 60 * 1000);

  const recentOtps = await db
    .select({ id: emailOtps.id, createdAt: emailOtps.createdAt })
    .from(emailOtps)
    .where(
      and(
        eq(emailOtps.email, email),
        eq(emailOtps.purpose, purpose),
        gte(emailOtps.createdAt, windowStart)
      )
    )
    .orderBy(desc(emailOtps.id));

  if (recentOtps.length >= MAX_OTP_PER_15_MIN) {
    return {
      allowed: false as const,
      status: 429,
      error: 'Too many OTP requests for this email. Please try again in 15 minutes.',
      retryAfterSeconds: 60,
    };
  }

  const latest = recentOtps[0];
  if (latest) {
    const elapsedSec = Math.floor((now - latest.createdAt.getTime()) / 1000);
    if (elapsedSec < OTP_COOLDOWN_SECONDS) {
      const retryAfterSeconds = OTP_COOLDOWN_SECONDS - elapsedSec;
      return {
        allowed: false as const,
        status: 429,
        error: `Please wait ${retryAfterSeconds}s before requesting a new OTP.`,
        retryAfterSeconds,
      };
    }
  }

  return { allowed: true as const };
}

router.get('/capabilities', (_req, res) => {
  res.json({
    emailOtpConfigured: isEmailServiceConfigured(),
    emailProvider: getEmailProvider(),
  });
});

// Registration Step 1: Validate registration fields + send 6-digit email OTP
router.post(
  '/register/request-otp',
  uploadMiddleware.single('avatar'),
  async (req, res) => {
    const uploadedFile = req.file;
    const cleanupUpload = () => {
      if (uploadedFile) {
        try {
          fs.unlinkSync(resolveUploadPath(uploadedFile.filename));
        } catch {
          // ignore
        }
      }
    };

    try {
      if (!checkIpRateLimit(req, 'register_otp', 15, 15 * 60 * 1000)) {
        cleanupUpload();
        return res.status(429).json({
          error: 'Too many verification requests from this network. Please try again later.',
        });
      }

      const fullName = String(req.body.fullName || '').trim();
      const email = normalizeEmail(req.body.email);
      const password = String(req.body.password || '');
      const confirmPassword = String(req.body.confirmPassword || '');

      if (fullName.length < 2 || fullName.length > 80) {
        cleanupUpload();
        return res.status(400).json({ error: 'Full name must be between 2 and 80 characters.' });
      }
      if (!email) {
        cleanupUpload();
        return res.status(400).json({ error: 'Please enter a valid email address.' });
      }
      if (password.length < 8) {
        cleanupUpload();
        return res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      }
      if (password !== confirmPassword) {
        cleanupUpload();
        return res.status(400).json({ error: 'Passwords do not match.' });
      }

      const [existing] = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, email))
        .limit(1);

      if (existing) {
        cleanupUpload();
        return res.status(409).json({
          error: 'An account with this email already exists. Please log in instead.',
        });
      }

      const limitCheck = await checkEmailOtpLimits(email, 'register');
      if (!limitCheck.allowed) {
        cleanupUpload();
        return res.status(limitCheck.status).json({
          error: limitCheck.error,
          retryAfterSeconds: limitCheck.retryAfterSeconds,
        });
      }

      if (!isEmailServiceConfigured()) {
        cleanupUpload();
        return res.status(503).json({
          code: 'EMAIL_SERVICE_NOT_CONFIGURED',
          error:
            'Email OTP service is not configured yet. Add EmailJS or Resend credentials in Settings -> Secrets.',
        });
      }

      let pendingAvatarPayload: string | null = null;
      if (uploadedFile) {
        if (!uploadedFile.mimetype.startsWith('image/')) {
          cleanupUpload();
          return res.status(400).json({ error: 'Profile picture must be an image file.' });
        }
        pendingAvatarPayload = JSON.stringify({
          filename: uploadedFile.filename,
          originalName: uploadedFile.originalname,
          mimeType: uploadedFile.mimetype,
          size: uploadedFile.size,
          dataBase64: readUploadAsBase64(uploadedFile.filename),
        });
      }

      const code = crypto.randomInt(100000, 1000000).toString();
      const codeHash = hashOtpCode(email, code);
      const pendingPasswordHash = await hashPassword(password);

      const emailResult = await sendOtpEmail({
        to: email,
        code,
        fullName,
        purpose: 'register',
      });

      if (!emailResult.sent) {
        cleanupUpload();
        return res.status(502).json({
          error: emailResult.error || 'Failed to send verification email.',
        });
      }

      await db.insert(emailOtps).values({
        email,
        purpose: 'register',
        codeHash,
        pendingName: fullName,
        pendingPasswordHash,
        pendingAvatarUrl: pendingAvatarPayload,
        expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
      });

      res.json({
        ok: true,
        email,
        cooldownSeconds: OTP_COOLDOWN_SECONDS,
        message: `6-digit verification code sent to ${email}.`,
      });
    } catch (error) {
      cleanupUpload();
      console.error('Register request-otp error:', error);
      res.status(500).json({ error: 'Unable to send verification code.' });
    }
  }
);

// Registration Step 1b: Resend 6-digit OTP with cooldown & rate limits
router.post('/register/resend-otp', async (req, res) => {
  try {
    if (!checkIpRateLimit(req, 'register_otp', 15, 15 * 60 * 1000)) {
      return res.status(429).json({
        error: 'Too many verification requests from this network. Please try again later.',
      });
    }

    const email = normalizeEmail(req.body.email);
    if (!email) {
      return res.status(400).json({ error: 'Valid email address is required.' });
    }

    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please log in instead.',
      });
    }

    const [previous] = await db
      .select()
      .from(emailOtps)
      .where(
        and(
          eq(emailOtps.email, email),
          eq(emailOtps.purpose, 'register'),
          isNull(emailOtps.usedAt)
        )
      )
      .orderBy(desc(emailOtps.id))
      .limit(1);

    if (!previous || !previous.pendingName || !previous.pendingPasswordHash) {
      return res.status(400).json({
        error: 'Registration session expired. Please submit your details again.',
      });
    }

    const limitCheck = await checkEmailOtpLimits(email, 'register');
    if (!limitCheck.allowed) {
      return res.status(limitCheck.status).json({
        error: limitCheck.error,
        retryAfterSeconds: limitCheck.retryAfterSeconds,
      });
    }

    if (!isEmailServiceConfigured()) {
      return res.status(503).json({
        code: 'EMAIL_SERVICE_NOT_CONFIGURED',
        error:
          'Email OTP service is not configured yet. Add EmailJS or Resend credentials in Settings -> Secrets.',
      });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const codeHash = hashOtpCode(email, code);

    const emailResult = await sendOtpEmail({
      to: email,
      code,
      fullName: previous.pendingName,
      purpose: 'register',
    });

    if (!emailResult.sent) {
      return res.status(502).json({
        error: emailResult.error || 'Failed to resend verification email.',
      });
    }

    await db.insert(emailOtps).values({
      email,
      purpose: 'register',
      codeHash,
      pendingName: previous.pendingName,
      pendingPasswordHash: previous.pendingPasswordHash,
      pendingAvatarUrl: previous.pendingAvatarUrl,
      expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
    });

    res.json({
      ok: true,
      email,
      cooldownSeconds: OTP_COOLDOWN_SECONDS,
      message: `A new 6-digit verification code was sent to ${email}.`,
    });
  } catch (error) {
    console.error('Register resend-otp error:', error);
    res.status(500).json({ error: 'Unable to resend verification code.' });
  }
});

// Registration Step 2: Verify 6-digit email OTP & create account
router.post('/register/verify-otp', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const otp = String(req.body.otp || '').trim();
    const rememberMe = req.body.rememberMe !== false;

    if (!email || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Valid email and 6-digit OTP code are required.' });
    }

    const [otpRecord] = await db
      .select()
      .from(emailOtps)
      .where(
        and(
          eq(emailOtps.email, email),
          eq(emailOtps.purpose, 'register'),
          isNull(emailOtps.usedAt)
        )
      )
      .orderBy(desc(emailOtps.id))
      .limit(1);

    if (!otpRecord) {
      return res.status(400).json({
        error: 'No active verification code found. Please request a new OTP.',
      });
    }

    if (otpRecord.expiresAt.getTime() < Date.now()) {
      return res.status(400).json({
        error: 'Verification code has expired. Please request a new OTP.',
      });
    }

    if (otpRecord.attempts >= 5) {
      return res.status(429).json({
        error: 'Too many invalid attempts. Please request a new OTP.',
      });
    }

    const providedHash = hashOtpCode(email, otp);
    const a = Buffer.from(providedHash, 'hex');
    const b = Buffer.from(otpRecord.codeHash, 'hex');
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!valid) {
      await db
        .update(emailOtps)
        .set({ attempts: otpRecord.attempts + 1 })
        .where(eq(emailOtps.id, otpRecord.id));
      return res.status(400).json({ error: 'Invalid 6-digit OTP code.' });
    }

    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing) {
      return res.status(409).json({
        error: 'An account with this email already exists. Please log in instead.',
      });
    }

    const uid = `email_${crypto.randomUUID()}`;
    const [newUser] = await db
      .insert(users)
      .values({
        uid,
        email,
        fullName: otpRecord.pendingName || email.split('@')[0],
        passwordHash: otpRecord.pendingPasswordHash,
        emailVerified: true,
      })
      .returning();

    let finalUser = newUser;

    if (otpRecord.pendingAvatarUrl) {
      try {
        const meta = JSON.parse(otpRecord.pendingAvatarUrl) as {
          filename: string;
          originalName: string;
          mimeType: string;
          size: number;
          dataBase64?: string | null;
        };
        const mediaUuid = crypto.randomUUID();
        await db.insert(mediaFiles).values({
          uuid: mediaUuid,
          uploaderId: newUser.id,
          scope: 'avatar',
          storageFilename: meta.filename,
          originalName: meta.originalName,
          mimeType: meta.mimeType,
          sizeBytes: meta.size,
          dataBase64: meta.dataBase64 ?? readUploadAsBase64(meta.filename),
        });
        const [updated] = await db
          .update(users)
          .set({ avatarUrl: `/api/media/${mediaUuid}` })
          .where(eq(users.id, newUser.id))
          .returning();
        finalUser = updated;
      } catch (err) {
        console.error('Failed to attach pending avatar:', err);
      }
    }

    await db
      .update(emailOtps)
      .set({ usedAt: new Date() })
      .where(eq(emailOtps.id, otpRecord.id));

    const persistCookie = rememberMe !== false;
    const token = await createUserSession(finalUser.id, persistCookie);
    setSessionCookie(res, token, persistCookie);

    res.status(201).json({
      token,
      mediaToken: signMediaToken(finalUser.id, finalUser.chatLockVersion ?? 1, token),
      user: sanitizeUserProfile(finalUser, true),
    });
  } catch (error) {
    console.error('Verify OTP error:', error);
    res.status(500).json({ error: 'Unable to verify OTP code.' });
  }
});

// Login with Email + Password
router.post('/login', async (req, res) => {
  try {
    if (!checkIpRateLimit(req, 'login', 20, 15 * 60 * 1000)) {
      return res.status(429).json({
        error: 'Too many login attempts. Please wait a few minutes and try again.',
      });
    }

    const email = normalizeEmail(req.body.email);
    const password = String(req.body.password || '');
    const rememberMe = Boolean(req.body.rememberMe);

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }

    const token = await createUserSession(user.id, rememberMe);
    setSessionCookie(res, token, rememberMe);

    res.json({
      token,
      mediaToken: signMediaToken(user.id, user.chatLockVersion ?? 1, token),
      user: sanitizeUserProfile(user, true),
    });
  } catch (error) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Unable to log in.' });
  }
});

// Forgot Password Step 1: Request 6-digit email OTP
router.post('/forgot-password/request-otp', async (req, res) => {
  try {
    if (!checkIpRateLimit(req, 'forgot_otp', 15, 15 * 60 * 1000)) {
      return res.status(429).json({
        error: 'Too many reset requests. Please try again later.',
      });
    }

    const email = normalizeEmail(req.body.email);
    if (!email) {
      return res.status(400).json({ error: 'Please enter a valid email address.' });
    }

    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user) {
      return res.status(404).json({ error: 'No Conogram account found with that email address.' });
    }

    const limitCheck = await checkEmailOtpLimits(email, 'reset_password');
    if (!limitCheck.allowed) {
      return res.status(limitCheck.status).json({
        error: limitCheck.error,
        retryAfterSeconds: limitCheck.retryAfterSeconds,
      });
    }

    if (!isEmailServiceConfigured()) {
      return res.status(503).json({
        code: 'EMAIL_SERVICE_NOT_CONFIGURED',
        error:
          'Email OTP service is not configured yet. Add EmailJS or Resend credentials in Settings -> Secrets.',
      });
    }

    const code = crypto.randomInt(100000, 1000000).toString();
    const codeHash = hashOtpCode(email, code);

    const emailResult = await sendOtpEmail({
      to: email,
      code,
      fullName: user.fullName,
      purpose: 'reset_password',
    });

    if (!emailResult.sent) {
      return res.status(502).json({
        error: emailResult.error || 'Failed to send password reset code.',
      });
    }

    await db.insert(emailOtps).values({
      email,
      purpose: 'reset_password',
      codeHash,
      expiresAt: new Date(Date.now() + OTP_EXPIRY_MS),
    });

    res.json({
      ok: true,
      email,
      cooldownSeconds: OTP_COOLDOWN_SECONDS,
      message: `Password reset code sent to ${email}.`,
    });
  } catch (error) {
    console.error('Forgot password request error:', error);
    res.status(500).json({ error: 'Unable to send password reset email.' });
  }
});

// Forgot Password Step 2: Verify 6-digit OTP & set new password
router.post('/forgot-password/reset', async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const otp = String(req.body.otp || '').trim();
    const newPassword = String(req.body.newPassword || '');
    const confirmPassword = String(req.body.confirmPassword || '');

    if (!email || !/^\d{6}$/.test(otp)) {
      return res.status(400).json({ error: 'Valid email and 6-digit OTP code are required.' });
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'Passwords do not match.' });
    }

    const [otpRecord] = await db
      .select()
      .from(emailOtps)
      .where(
        and(
          eq(emailOtps.email, email),
          eq(emailOtps.purpose, 'reset_password'),
          isNull(emailOtps.usedAt)
        )
      )
      .orderBy(desc(emailOtps.id))
      .limit(1);

    if (!otpRecord || otpRecord.expiresAt.getTime() < Date.now()) {
      return res.status(400).json({ error: 'Invalid or expired reset code.' });
    }

    if (otpRecord.attempts >= 5) {
      return res.status(429).json({ error: 'Too many invalid attempts. Request a new code.' });
    }

    const providedHash = hashOtpCode(email, otp);
    const a = Buffer.from(providedHash, 'hex');
    const b = Buffer.from(otpRecord.codeHash, 'hex');
    const valid = a.length === b.length && crypto.timingSafeEqual(a, b);

    if (!valid) {
      await db
        .update(emailOtps)
        .set({ attempts: otpRecord.attempts + 1 })
        .where(eq(emailOtps.id, otpRecord.id));
      return res.status(400).json({ error: 'Invalid 6-digit reset code.' });
    }

    const newHash = await hashPassword(newPassword);
    await db
      .update(users)
      .set({ passwordHash: newHash, emailVerified: true, updatedAt: new Date() })
      .where(eq(users.email, email));

    await db
      .update(emailOtps)
      .set({ usedAt: new Date() })
      .where(eq(emailOtps.id, otpRecord.id));

    res.json({
      ok: true,
      message: 'Password updated successfully. You can now log in with your new password.',
    });
  } catch (error) {
    console.error('Reset password error:', error);
    res.status(500).json({ error: 'Unable to update password.' });
  }
});

router.post('/change-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const currentPassword = String(req.body.currentPassword || '');
    const newPassword = String(req.body.newPassword || '');
    const confirmPassword = String(req.body.confirmPassword || '');

    if (user.passwordHash) {
      const ok = await verifyPassword(currentPassword, user.passwordHash);
      if (!ok) {
        return res.status(400).json({ error: 'Current password is incorrect.' });
      }
    }
    if (newPassword.length < 8) {
      return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'New passwords do not match.' });
    }

    const passwordHash = await hashPassword(newPassword);
    await db
      .update(users)
      .set({ passwordHash, updatedAt: new Date() })
      .where(eq(users.id, user.id));

    res.json({ ok: true, message: 'Password updated successfully.' });
  } catch (error) {
    console.error('Change password error:', error);
    res.status(500).json({ error: 'Unable to change password.' });
  }
});

router.post('/change-chat-lock-password', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    const previousPassword = String(req.body.previousPassword || '');
    const newPassword = String(req.body.newPassword || '');
    const confirmPassword = String(req.body.confirmPassword || '');

    if (user.chatLockPasswordHash) {
      if (!previousPassword) {
        return res.status(400).json({ error: 'Previous chat lock password is required.' });
      }
      const ok = await verifyPassword(previousPassword, user.chatLockPasswordHash);
      if (!ok) {
        return res.status(400).json({ error: 'Previous chat lock password is incorrect.' });
      }
    }

    if (newPassword.length < 4 || newPassword.length > 128) {
      return res
        .status(400)
        .json({ error: 'Chat lock password must be between 4 and 128 characters.' });
    }
    if (newPassword !== confirmPassword) {
      return res.status(400).json({ error: 'New chat lock passwords do not match.' });
    }

    const chatLockPasswordHash = await hashPassword(newPassword);
    const nextVersion = (user.chatLockVersion ?? 1) + 1;

    await db
      .update(users)
      .set({
        chatLockPasswordHash,
        chatLockVersion: nextVersion,
        updatedAt: new Date(),
      })
      .where(eq(users.id, user.id));

    syncUserChatLockVersion(user.id, nextVersion);
    revokeUnlockToken(req.chatUnlockJti);
    revokeSocketsUnlock(user.id);

    res.json({
      ok: true,
      hasChatLockPassword: true,
      message: user.chatLockPasswordHash
        ? 'Chat lock password updated successfully.'
        : 'Chat lock password created successfully.',
    });
  } catch (error) {
    console.error('Change chat lock password error:', error);
    res.status(500).json({ error: 'Unable to update chat lock password.' });
  }
});

router.get('/me', requireAuth, async (req: AuthRequest, res) => {
  const user = req.authUser!;
  let activeToken = req.authToken!;
  const touched = await touchUserSession(activeToken);
  if (touched) {
    setSessionCookie(res, activeToken, touched.rememberMe);
  } else {
    activeToken = await createUserSession(user.id, true);
    setSessionCookie(res, activeToken, true);
  }
  res.json({
    token: activeToken,
    mediaToken: signMediaToken(user.id, user.chatLockVersion ?? 1, activeToken, {
      unlocked: Boolean(req.chatsUnlocked),
      unlockJti: req.chatUnlockJti,
    }),
    user: sanitizeUserProfile(user, true),
  });
});

router.post('/logout', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = req.authUser!;
    revokeUnlockToken(req.chatUnlockJti);
    revokeUnlockSession(req.authToken);
    revokeSocketsUnlock(user.id, req.authToken);
    await revokeUserSession(req.authToken);
    await db
      .update(users)
      .set({ isOnline: false, lastSeen: new Date() })
      .where(eq(users.id, user.id));
    clearSessionCookie(res);
    res.json({ ok: true });
  } catch (error) {
    console.error('Logout error:', error);
    clearSessionCookie(res);
    res.json({ ok: true });
  }
});

export default router;
