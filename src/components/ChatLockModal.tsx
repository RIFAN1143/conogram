import React, { useState } from 'react';
import { Eye, EyeOff, Lock, ShieldCheck, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ConversationSummary } from '../types';

interface ChatLockModalProps {
  conversation: ConversationSummary;
  hasChatLockPassword: boolean;
  onClose: () => void;
  onLocked: (conversationId: number, hasChatLockPassword: boolean) => void;
}

export function ChatLockModal({
  conversation,
  hasChatLockPassword,
  onClose,
  onLocked,
}: ChatLockModalProps) {
  const [step, setStep] = useState<'confirm' | 'password'>('confirm');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!hasChatLockPassword) {
      if (password.length < 4) {
        setError('Lock password must be at least 4 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else if (!password) {
      setError('Enter your chat lock password to lock this chat.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        conversationId: number;
        isLocked: boolean;
        hasChatLockPassword: boolean;
      }>(`/api/chats/${conversation.id}/lock`, {
        method: 'POST',
        body: JSON.stringify(
          hasChatLockPassword ? { password } : { password, confirmPassword }
        ),
      });
      onLocked(res.conversationId, res.hasChatLockPassword);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to lock chat.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-sm bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden">
        <header className="px-5 py-4 border-b border-[#2A3942] flex items-center justify-between">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-8 h-8 rounded-full bg-[#00A884]/15 text-[#00A884] flex items-center justify-center shrink-0">
              <Lock size={16} />
            </span>
            <h2 className="font-display text-base font-bold text-[#E9EDEF] truncate">
              {step === 'confirm'
                ? 'Lock this chat?'
                : hasChatLockPassword
                ? 'Confirm chat lock'
                : 'Set chat lock password'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        {step === 'confirm' ? (
          <div className="p-5 space-y-4">
            <div className="p-3.5 rounded-xl bg-[#111B21] border border-[#2A3942] space-y-1.5">
              <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                {conversation.title}
              </p>
              <p className="text-xs text-[#8696A0] leading-relaxed">
                This chat will be hidden from your chat list until you enter your chat lock
                password in the search bar.
              </p>
            </div>

            {hasChatLockPassword && (
              <p className="text-xs text-[#8696A0] flex items-start gap-2">
                <ShieldCheck size={15} className="text-[#00A884] shrink-0 mt-0.5" />
                <span>
                  You already have a chat lock password. In the next step, enter it to confirm
                  locking this chat.
                </span>
              </p>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#111B21] hover:bg-[#2A3942] text-xs font-medium text-[#AEBAC1] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setStep('password');
                }}
                className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] text-xs font-semibold text-[#111B21] cursor-pointer"
              >
                Yes, lock chat
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-4">
            <p className="text-xs text-[#8696A0] leading-relaxed">
              {hasChatLockPassword
                ? 'Enter your existing chat lock password to lock and hide this chat. All locked chats share this password.'
                : 'Create a chat lock password (minimum 4 characters). This password will protect all your locked chats.'}
            </p>

            {error && (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                {hasChatLockPassword ? 'Chat lock password' : 'Lock password'}
              </label>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoFocus
                  required
                  minLength={hasChatLockPassword ? 1 : 4}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={
                    hasChatLockPassword
                      ? 'Enter your chat lock password'
                      : 'At least 4 characters'
                  }
                  className="w-full pl-3.5 pr-10 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            {!hasChatLockPassword && (
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                  Confirm lock password
                </label>
                <div className="relative">
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    required
                    minLength={4}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-enter lock password"
                    className="w-full pl-3.5 pr-10 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmPassword((v) => !v)}
                    aria-label={
                      showConfirmPassword ? 'Hide confirm password' : 'Show confirm password'
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                  >
                    {showConfirmPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-[#111B21] hover:bg-[#2A3942] text-xs font-medium text-[#AEBAC1] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-50 text-xs font-semibold text-[#111B21] cursor-pointer"
              >
                {submitting ? 'Locking...' : 'Lock chat'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
