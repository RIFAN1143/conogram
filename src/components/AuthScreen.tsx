import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  Mail,
  MessageSquareText,
  Mic,
  RefreshCw,
  ShieldCheck,
  User,
  Users,
} from 'lucide-react';
import { ApiError, apiFetch, setAuthToken, setMediaToken } from '../lib/api';
import type { AuthUser } from '../types';
import { ConogramLogo, PoweredByCeta } from './ConogramLogo';

type AuthMode = 'login' | 'register' | 'verify-otp' | 'forgot-request' | 'forgot-reset';

interface AuthScreenProps {
  onAuthenticated: (user: AuthUser, token: string, mediaToken?: string) => void;
}

export function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [emailOtpConfigured, setEmailOtpConfigured] = useState<boolean>(true);

  // Login fields
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPw, setShowLoginPw] = useState(false);

  // Register fields
  const [fullName, setFullName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showRegPw, setShowRegPw] = useState(false);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  // OTP & Password Reset fields
  const [otpEmail, setOtpEmail] = useState('');
  const [otpCode, setOtpCode] = useState('');
  const [resetPassword, setResetPassword] = useState('');
  const [resetConfirmPassword, setResetConfirmPassword] = useState('');
  const [showResetPw, setShowResetPw] = useState(false);

  // Cooldown & submission states
  const [cooldown, setCooldown] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<{ emailOtpConfigured: boolean; emailProvider: string }>('/api/auth/capabilities')
      .then((res) => setEmailOtpConfigured(res.emailOtpConfigured))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  useEffect(() => {
    return () => {
      if (avatarPreview) {
        URL.revokeObjectURL(avatarPreview);
      }
    };
  }, [avatarPreview]);

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file for your profile picture.');
      return;
    }
    if (avatarPreview) {
      URL.revokeObjectURL(avatarPreview);
    }
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
    setError(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; mediaToken?: string; user: AuthUser }>(
        '/api/auth/login',
        {
          method: 'POST',
          body: JSON.stringify({
            email: loginEmail.trim(),
            password: loginPassword,
            rememberMe,
          }),
        }
      );
      setAuthToken(res.token);
      setMediaToken(res.mediaToken ?? null);
      onAuthenticated(res.user, res.token, res.mediaToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (regPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);
    try {
      const formData = new FormData();
      formData.append('fullName', fullName.trim());
      formData.append('email', regEmail.trim());
      formData.append('password', regPassword);
      formData.append('confirmPassword', confirmPassword);
      if (avatarFile) {
        formData.append('avatar', avatarFile);
      }

      const res = await apiFetch<{
        ok: boolean;
        email: string;
        cooldownSeconds: number;
        message: string;
      }>('/api/auth/register/request-otp', {
        method: 'POST',
        body: formData,
      });

      setOtpEmail(res.email);
      setOtpCode('');
      setCooldown(res.cooldownSeconds || 60);
      setNotice(res.message);
      setMode('verify-otp');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'EMAIL_SERVICE_NOT_CONFIGURED') {
          setEmailOtpConfigured(false);
        }
        if (err.retryAfterSeconds) {
          setCooldown(err.retryAfterSeconds);
        }
      }
      setError(err instanceof Error ? err.message : 'Unable to send verification code.');
    } finally {
      setLoading(false);
    }
  };

  const handleResendRegisterOtp = async () => {
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        email: string;
        cooldownSeconds: number;
        message: string;
      }>('/api/auth/register/resend-otp', {
        method: 'POST',
        body: JSON.stringify({ email: otpEmail }),
      });
      setOtpCode('');
      setCooldown(res.cooldownSeconds || 60);
      setNotice(res.message);
    } catch (err) {
      if (err instanceof ApiError && err.retryAfterSeconds) {
        setCooldown(err.retryAfterSeconds);
      }
      setError(err instanceof Error ? err.message : 'Unable to resend OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{ token: string; mediaToken?: string; user: AuthUser }>(
        '/api/auth/register/verify-otp',
        {
          method: 'POST',
          body: JSON.stringify({
            email: otpEmail,
            otp: otpCode.trim(),
            rememberMe: true,
          }),
        }
      );
      setAuthToken(res.token);
      setMediaToken(res.mediaToken ?? null);
      onAuthenticated(res.user, res.token, res.mediaToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotRequest = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setNotice(null);
    setLoading(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        email: string;
        cooldownSeconds: number;
        message: string;
      }>('/api/auth/forgot-password/request-otp', {
        method: 'POST',
        body: JSON.stringify({ email: otpEmail.trim() }),
      });
      setOtpEmail(res.email);
      setOtpCode('');
      setCooldown(res.cooldownSeconds || 60);
      setNotice(res.message);
      setMode('forgot-reset');
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'EMAIL_SERVICE_NOT_CONFIGURED') {
          setEmailOtpConfigured(false);
        }
        if (err.retryAfterSeconds) {
          setCooldown(err.retryAfterSeconds);
        }
      }
      setError(err instanceof Error ? err.message : 'Unable to send reset code.');
    } finally {
      setLoading(false);
    }
  };

  const handleForgotReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (resetPassword !== resetConfirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        '/api/auth/forgot-password/reset',
        {
          method: 'POST',
          body: JSON.stringify({
            email: otpEmail.trim(),
            otp: otpCode.trim(),
            newPassword: resetPassword,
            confirmPassword: resetConfirmPassword,
          }),
        }
      );
      setNotice(res.message);
      setLoginEmail(otpEmail.trim());
      setLoginPassword('');
      setResetPassword('');
      setResetConfirmPassword('');
      setOtpCode('');
      setMode('login');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-dvh w-full bg-[#111B21] text-[#E9EDEF] flex flex-col">
      {/* Top green accent strip reminiscent of WhatsApp Web */}
      <div className="h-1 w-full bg-[#00A884] shrink-0" />

      <div className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:p-10">
        <div className="w-full max-w-5xl grid grid-cols-1 lg:grid-cols-12 bg-[#202C33] rounded-2xl border border-[#2A3942] overflow-hidden shadow-2xl">
          {/* Left Branding Panel */}
          <div className="lg:col-span-5 bg-[#0B141A] px-6 py-5 lg:p-10 flex flex-col justify-between border-b lg:border-b-0 lg:border-r border-[#2A3942]">
            <div>
              <div className="flex items-center gap-3 lg:mb-8">
                <ConogramLogo size={42} />
                <div>
                  <span className="font-display text-xl font-bold tracking-tight text-[#E9EDEF] block">
                    CONOGRAM
                  </span>
                  <span className="text-xs text-[#00A884] font-medium">
                    Connect. Communicate. Conogram.
                  </span>
                </div>
              </div>

              <div className="hidden lg:block">
                <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#E9EDEF] leading-tight mb-4 [text-wrap:balance]">
                  Fast, private messaging built for real conversations.
                </h1>
                <p className="text-sm text-[#8696A0] leading-relaxed mb-8">
                  Verify your Gmail/email with a 6-digit OTP, discover any registered Conogram user, create group channels, record voice notes, and share View Once media.
                </p>

                <div className="space-y-4">
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#202C33] flex items-center justify-center text-[#00A884] shrink-0">
                      <MessageSquareText size={17} />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-[#E9EDEF]">Instant Real-Time Chats</p>
                      <p className="text-xs text-[#8696A0]">Live typing, online presence, and read receipts.</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#202C33] flex items-center justify-center text-[#00A884] shrink-0">
                      <ShieldCheck size={17} />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-[#E9EDEF]">View Once Media</p>
                      <p className="text-xs text-[#8696A0]">Server-enforced single-open photos and videos.</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#202C33] flex items-center justify-center text-[#00A884] shrink-0">
                      <Mic size={17} />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-[#E9EDEF]">Voice &amp; Group Channels</p>
                      <p className="text-xs text-[#8696A0]">Waveform voice notes, file sharing, and group admin tools.</p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <div className="w-8 h-8 rounded-lg bg-[#202C33] flex items-center justify-center text-[#00A884] shrink-0">
                      <Users size={17} />
                    </div>
                    <div>
                      <p className="text-sm font-medium text-[#E9EDEF]">Open User Discovery</p>
                      <p className="text-xs text-[#8696A0]">Find and message anyone on Conogram immediately.</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="hidden lg:block mt-8 pt-6 border-t border-[#2A3942] text-xs text-[#8696A0]">
              Server-verified email OTP &amp; scrypt-hashed sessions.
            </div>
          </div>

          {/* Right Auth Form Panel */}
          <div className="lg:col-span-7 p-6 sm:p-10 flex flex-col justify-center">
            {/* Mode switcher for Login / Register */}
            {(mode === 'login' || mode === 'register') && (
              <div className="flex items-center gap-1 p-1 bg-[#111B21] rounded-xl mb-6 border border-[#2A3942]">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('login');
                  }}
                  className={`flex-1 py-2.5 px-4 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mode === 'login'
                      ? 'bg-[#00A884] text-[#111B21] font-semibold'
                      : 'text-[#8696A0] hover:text-[#E9EDEF]'
                  }`}
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('register');
                  }}
                  className={`flex-1 py-2.5 px-4 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    mode === 'register'
                      ? 'bg-[#00A884] text-[#111B21] font-semibold'
                      : 'text-[#8696A0] hover:text-[#E9EDEF]'
                  }`}
                >
                  Create account
                </button>
              </div>
            )}

            {error && (
              <div className="mb-4 p-3.5 rounded-xl bg-red-500/10 border border-red-500/30 text-red-300 text-sm">
                {error}
              </div>
            )}

            {notice && (
              <div className="mb-4 p-3.5 rounded-xl bg-[#00A884]/15 border border-[#00A884]/40 text-[#E9EDEF] text-sm flex items-start gap-2.5">
                <CheckCircle2 size={18} className="text-[#00A884] shrink-0 mt-0.5" />
                <span>{notice}</span>
              </div>
            )}

            {!emailOtpConfigured && (mode === 'register' || mode === 'forgot-request') && (
              <div className="mb-4 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs leading-relaxed">
                <strong>Email OTP setup notice:</strong> Configure EmailJS (
                <code className="font-mono">EMAILJS_SERVICE_ID</code>,{' '}
                <code className="font-mono">EMAILJS_TEMPLATE_ID</code>,{' '}
                <code className="font-mono">EMAILJS_PUBLIC_KEY</code>,{' '}
                <code className="font-mono">EMAILJS_PRIVATE_KEY</code>) or{' '}
                <code className="font-mono">RESEND_API_KEY</code> in Settings &rarr; Secrets to send 6-digit verification emails.
              </div>
            )}

            {/* LOGIN FORM */}
            {mode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                    Gmail / Email address
                  </label>
                  <div className="relative">
                    <Mail size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="w-full pl-10 pr-4 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0]/60 focus:outline-none focus:border-[#00A884]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                    Password
                  </label>
                  <div className="relative">
                    <Lock size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                    <input
                      type={showLoginPw ? 'text' : 'password'}
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full pl-10 pr-11 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0]/60 focus:outline-none focus:border-[#00A884]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowLoginPw((v) => !v)}
                      aria-label="Toggle password visibility"
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-[#8696A0] hover:text-[#E9EDEF] p-1 cursor-pointer"
                    >
                      {showLoginPw ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-1">
                  <label className="flex items-center gap-2 text-[#E9EDEF] cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="w-4 h-4 rounded accent-[#00A884]"
                    />
                    Remember session
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setError(null);
                      setNotice(null);
                      setOtpEmail(loginEmail);
                      setMode('forgot-request');
                    }}
                    className="text-[#00A884] hover:underline font-medium cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] font-semibold text-sm transition-colors cursor-pointer"
                >
                  {loading ? 'Signing in...' : 'Log in to Conogram'}
                </button>
              </form>
            )}

            {/* REGISTER FORM */}
            {mode === 'register' && (
              <form onSubmit={handleRegisterRequestOtp} className="space-y-3.5">
                {/* Profile Picture Picker */}
                <div className="flex items-center gap-4 pb-1">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="relative w-16 h-16 rounded-full bg-[#111B21] border-2 border-dashed border-[#2A3942] hover:border-[#00A884] flex items-center justify-center overflow-hidden transition-colors shrink-0 cursor-pointer"
                  >
                    {avatarPreview ? (
                      <img src={avatarPreview} alt="Avatar preview" className="w-full h-full object-cover" />
                    ) : (
                      <Camera size={22} className="text-[#8696A0]" />
                    )}
                  </button>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#E9EDEF]">Profile picture</p>
                    <p className="text-xs text-[#8696A0]">
                      Optional · Click to upload JPG, PNG, or WebP
                    </p>
                  </div>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarChange}
                    className="hidden"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    Full name
                  </label>
                  <div className="relative">
                    <User size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Amina Rahman"
                      className="w-full pl-10 pr-4 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0]/60 focus:outline-none focus:border-[#00A884]"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    Gmail / Email address
                  </label>
                  <div className="relative">
                    <Mail size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                    <input
                      type="email"
                      required
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="w-full pl-10 pr-4 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0]/60 focus:outline-none focus:border-[#00A884]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#8696A0] mb-1">
                      Password
                    </label>
                    <div className="relative">
                      <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                      <input
                        type={showRegPw ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={regPassword}
                        onChange={(e) => setRegPassword(e.target.value)}
                        placeholder="Min. 8 chars"
                        className="w-full pl-9 pr-9 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0]/60 focus:outline-none focus:border-[#00A884]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowRegPw((v) => !v)}
                        aria-label="Toggle password visibility"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                      >
                        {showRegPw ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#8696A0] mb-1">
                      Confirm password
                    </label>
                    <div className="relative">
                      <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                      <input
                        type={showRegPw ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat password"
                        className="w-full pl-9 pr-3 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0]/60 focus:outline-none focus:border-[#00A884]"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] font-semibold text-sm transition-colors cursor-pointer mt-1"
                >
                  {loading ? 'Sending 6-digit OTP...' : 'Send 6-digit email OTP'}
                </button>
              </form>
            )}

            {/* OTP VERIFICATION STEP */}
            {mode === 'verify-otp' && (
              <form onSubmit={handleVerifyOtp} className="space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('register');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                >
                  <ArrowLeft size={14} /> Back to registration
                </button>

                <div>
                  <h2 className="font-display text-xl font-bold text-[#E9EDEF]">Verify your email</h2>
                  <p className="text-sm text-[#8696A0] mt-1">
                    Enter the 6-digit verification code sent to{' '}
                    <span className="text-[#E9EDEF] font-medium">{otpEmail}</span>.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                    6-digit OTP code
                  </label>
                  <div className="relative">
                    <KeyRound size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                    <input
                      type="text"
                      required
                      inputMode="numeric"
                      maxLength={6}
                      pattern="\d{6}"
                      value={otpCode}
                      onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="123456"
                      className="w-full pl-10 pr-4 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-base font-mono tracking-[0.35em] text-[#E9EDEF] placeholder-[#8696A0]/60 focus:outline-none focus:border-[#00A884]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#8696A0]">Code expires in 10 minutes.</span>
                  <button
                    type="button"
                    disabled={cooldown > 0 || loading}
                    onClick={handleResendRegisterOtp}
                    className="inline-flex items-center gap-1.5 text-[#00A884] disabled:text-[#8696A0] hover:underline font-medium cursor-pointer disabled:cursor-not-allowed"
                  >
                    <RefreshCw size={12} />
                    {cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] font-semibold text-sm transition-colors cursor-pointer"
                >
                  {loading ? 'Verifying...' : 'Verify OTP & create account'}
                </button>
              </form>
            )}

            {/* FORGOT PASSWORD: REQUEST OTP */}
            {mode === 'forgot-request' && (
              <form onSubmit={handleForgotRequest} className="space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('login');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                >
                  <ArrowLeft size={14} /> Back to log in
                </button>

                <div>
                  <h2 className="font-display text-xl font-bold text-[#E9EDEF]">Reset your password</h2>
                  <p className="text-sm text-[#8696A0] mt-1">
                    Enter your registered email address to receive a 6-digit password reset OTP.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                    Gmail / Email address
                  </label>
                  <div className="relative">
                    <Mail size={17} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                    <input
                      type="email"
                      required
                      value={otpEmail}
                      onChange={(e) => setOtpEmail(e.target.value)}
                      placeholder="you@gmail.com"
                      className="w-full pl-10 pr-4 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0]/60 focus:outline-none focus:border-[#00A884]"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] font-semibold text-sm transition-colors cursor-pointer"
                >
                  {loading ? 'Sending reset OTP...' : 'Send reset OTP'}
                </button>
              </form>
            )}

            {/* FORGOT PASSWORD: VERIFY & RESET */}
            {mode === 'forgot-reset' && (
              <form onSubmit={handleForgotReset} className="space-y-4">
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setNotice(null);
                    setMode('forgot-request');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                >
                  <ArrowLeft size={14} /> Change email
                </button>

                <div>
                  <h2 className="font-display text-xl font-bold text-[#E9EDEF]">Set new password</h2>
                  <p className="text-sm text-[#8696A0] mt-1">
                    Enter the 6-digit code sent to{' '}
                    <span className="text-[#E9EDEF] font-medium">{otpEmail}</span>.
                  </p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    6-digit code
                  </label>
                  <input
                    type="text"
                    required
                    inputMode="numeric"
                    maxLength={6}
                    pattern="\d{6}"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="123456"
                    className="w-full px-4 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-base font-mono tracking-[0.35em] text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                  />
                </div>

                <div className="flex items-center justify-between text-xs">
                  <span className="text-[#8696A0]">Code expires in 10 minutes.</span>
                  <button
                    type="button"
                    disabled={cooldown > 0 || loading}
                    onClick={() => handleForgotRequest()}
                    className="inline-flex items-center gap-1.5 text-[#00A884] disabled:text-[#8696A0] hover:underline font-medium cursor-pointer disabled:cursor-not-allowed"
                  >
                    <RefreshCw size={12} />
                    {cooldown > 0 ? `Resend OTP in ${cooldown}s` : 'Resend OTP'}
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-[#8696A0] mb-1">
                      New password
                    </label>
                    <div className="relative">
                      <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                      <input
                        type={showResetPw ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={resetPassword}
                        onChange={(e) => setResetPassword(e.target.value)}
                        placeholder="Min. 8 chars"
                        className="w-full pl-9 pr-9 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowResetPw((v) => !v)}
                        aria-label="Toggle password visibility"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                      >
                        {showResetPw ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-[#8696A0] mb-1">
                      Confirm password
                    </label>
                    <div className="relative">
                      <Lock size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8696A0]" />
                      <input
                        type={showResetPw ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={resetConfirmPassword}
                        onChange={(e) => setResetConfirmPassword(e.target.value)}
                        placeholder="Repeat password"
                        className="w-full pl-9 pr-3 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                      />
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={loading || otpCode.length !== 6}
                  className="w-full py-2.5 px-4 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-60 text-[#111B21] font-semibold text-sm transition-colors cursor-pointer"
                >
                  {loading ? 'Updating password...' : 'Update password'}
                </button>
              </form>
            )}
          </div>
        </div>
      </div>

      <footer className="pb-4 pt-1 flex justify-center shrink-0">
        <PoweredByCeta />
      </footer>
    </div>
  );
}
