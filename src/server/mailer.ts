import nodemailer from 'nodemailer';

export type EmailProvider = 'emailjs' | 'smtp' | 'resend' | 'none';

export interface SendOtpEmailParams {
  to: string;
  code: string;
  fullName?: string;
  purpose: 'register' | 'reset_password';
}

export interface EmailSendResult {
  sent: boolean;
  configured: boolean;
  provider: EmailProvider;
  error?: string;
}

function hasEmailJsConfig(): boolean {
  return Boolean(
    process.env.EMAILJS_SERVICE_ID?.trim() &&
      process.env.EMAILJS_TEMPLATE_ID?.trim() &&
      process.env.EMAILJS_PUBLIC_KEY?.trim()
  );
}

function hasSmtpConfig(): boolean {
  return Boolean(process.env.SMTP_USER?.trim() && process.env.SMTP_PASS?.trim());
}

function hasResendConfig(): boolean {
  return Boolean(process.env.RESEND_API_KEY?.trim());
}

export function getEmailProvider(): EmailProvider {
  if (hasEmailJsConfig()) return 'emailjs';
  if (hasSmtpConfig()) return 'smtp';
  if (hasResendConfig()) return 'resend';
  return 'none';
}

export function isEmailServiceConfigured(): boolean {
  return getEmailProvider() !== 'none';
}

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function sendOtpEmail({
  to,
  code,
  fullName,
  purpose,
}: SendOtpEmailParams): Promise<EmailSendResult> {
  const subject =
    purpose === 'register'
      ? `Welcome to Conogram — Your Verification Code: ${code}`
      : `Conogram Password Reset Code: ${code}`;

  const safeName = fullName ? escapeHtml(fullName) : '';
  const greeting = safeName ? `Hi ${safeName},` : 'Hello,';
  const actionLine =
    purpose === 'register'
      ? 'Welcome to Conogram! Use the verification code below to verify your email and finish creating your account.'
      : 'Use the verification code below to reset your Conogram account password.';

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; background:#111B21; color:#E9EDEF; padding:32px; border-radius:12px; max-width:480px; margin:0 auto;">
      <div style="margin-bottom:20px;">
        <span style="color:#00A884; font-size:20px; font-weight:700; letter-spacing:0.02em;">CONOGRAM</span>
      </div>
      <p style="font-size:15px; line-height:1.5; color:#E9EDEF;">${greeting}</p>
      <p style="font-size:14px; line-height:1.6; color:#8696A0;">${actionLine}</p>
      <div style="background:#202C33; border:1px solid #2A3942; border-radius:10px; padding:20px; text-align:center; margin:24px 0;">
        <span style="font-family:monospace; font-size:32px; font-weight:700; letter-spacing:8px; color:#00A884;">${code}</span>
      </div>
      <p style="font-size:12px; color:#8696A0;">This code expires in 10 minutes. If you did not request this, you can safely ignore this email.</p>
      <p style="font-size:12px; color:#8696A0; margin-top:24px;">Connect. Communicate. Conogram.</p>
    </div>
  `;

  const text = `${fullName ? `Hi ${fullName},` : 'Hello,'}\n\n${actionLine}\n\nVerification code: ${code}\n\nThis code expires in 10 minutes.`;

  const errors: string[] = [];

  // 1. EmailJS server-side REST API
  if (hasEmailJsConfig()) {
    try {
      const payload: Record<string, unknown> = {
        service_id: process.env.EMAILJS_SERVICE_ID!.trim(),
        template_id: process.env.EMAILJS_TEMPLATE_ID!.trim(),
        user_id: process.env.EMAILJS_PUBLIC_KEY!.trim(),
        template_params: {
          to_email: to,
          email: to,
          to_name: fullName || 'Conogram User',
          user_name: fullName || 'Conogram User',
          otp_code: code,
          otp: code,
          passcode: code,
          purpose: purpose === 'register' ? 'Account Verification' : 'Password Reset',
          subject,
          app_name: 'Conogram',
          expires_in: '10 minutes',
          message: actionLine,
        },
      };

      const privateKey = process.env.EMAILJS_PRIVATE_KEY?.trim();
      if (privateKey) {
        payload.accessToken = privateKey;
      }

      const response = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (response.ok) {
        return { sent: true, configured: true, provider: 'emailjs' };
      }

      const errText = await response.text();
      console.error('EmailJS delivery failed:', errText);
      if (/non-browser environments is currently disabled/i.test(errText)) {
        errors.push(
          'EmailJS non-browser API access is disabled. Open dashboard.emailjs.com/admin/account/security and enable "Allow EmailJS API for non-browser applications".'
        );
      } else {
        errors.push(`EmailJS failed (${errText || response.status})`);
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'EmailJS request failed';
      console.error('EmailJS request error:', msg);
      errors.push(`EmailJS failed (${msg})`);
    }
  }

  // 2. SMTP (Gmail / custom SMTP)
  if (hasSmtpConfig()) {
    const smtpHost = process.env.SMTP_HOST?.trim() || 'smtp.gmail.com';
    const smtpPort = Number(process.env.SMTP_PORT || 587);
    const smtpUser = process.env.SMTP_USER!.trim();
    const smtpPass = process.env.SMTP_PASS!.trim();
    const smtpFrom = process.env.SMTP_FROM?.trim() || `Conogram <${smtpUser}>`;

    try {
      const transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: {
          user: smtpUser,
          pass: smtpPass,
        },
      });
      await transporter.sendMail({
        from: smtpFrom,
        to,
        subject,
        text,
        html,
      });
      return { sent: true, configured: true, provider: 'smtp' };
    } catch (error) {
      const smtpError = error instanceof Error ? error.message : 'SMTP error';
      console.error('SMTP email delivery failed:', smtpError);
      errors.push(`SMTP failed (${smtpError})`);
    }
  }

  // 3. Resend
  if (hasResendConfig()) {
    const resendKey = process.env.RESEND_API_KEY!.trim();
    const configuredFrom = process.env.RESEND_FROM?.trim() || process.env.SMTP_FROM?.trim() || '';
    const isConsumerWebmail = /@(gmail|yahoo|outlook|hotmail|live|icloud)\./i.test(configuredFrom);
    const primaryFrom =
      configuredFrom && !isConsumerWebmail
        ? configuredFrom
        : 'Conogram <onboarding@resend.dev>';

    const tryResend = async (fromAddress: string) => {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [to],
          subject,
          html,
          text,
        }),
      });
      if (response.ok) {
        return { ok: true as const, message: '' };
      }
      let resendMessage = '';
      try {
        const errJson = (await response.json()) as { message?: string };
        if (errJson.message) resendMessage = errJson.message;
      } catch {
        resendMessage = await response.text();
      }
      return { ok: false as const, message: resendMessage };
    };

    try {
      let result = await tryResend(primaryFrom);
      if (
        !result.ok &&
        primaryFrom !== 'Conogram <onboarding@resend.dev>' &&
        /domain is not verified/i.test(result.message)
      ) {
        result = await tryResend('Conogram <onboarding@resend.dev>');
      }

      if (result.ok) {
        return { sent: true, configured: true, provider: 'resend' };
      }

      console.error('Resend email delivery failed:', result.message);
      errors.push(`Resend failed (${result.message || 'check sender domain'})`);
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Resend request failed';
      console.error('Resend request error:', msg);
      errors.push(`Resend failed (${msg})`);
    }
  }

  if (errors.length > 0) {
    return {
      sent: false,
      configured: true,
      provider: getEmailProvider(),
      error: errors.join('; '),
    };
  }

  return {
    sent: false,
    configured: false,
    provider: 'none',
    error:
      'Email OTP service is not configured yet. Add EmailJS credentials (EMAILJS_SERVICE_ID, EMAILJS_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_PRIVATE_KEY) or RESEND_API_KEY in Settings -> Secrets.',
  };
}
