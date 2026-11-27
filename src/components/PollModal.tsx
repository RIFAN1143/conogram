import React, { useState } from 'react';
import { BarChart3, Clock, Plus, Trash2, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ChatMessage, ConversationSummary, PollData } from '../types';
import { UserAvatar, VerifiedBadge } from './ConogramLogo';

type EndTimePreset = 'none' | '5m' | '30m' | '1h' | '24h' | 'custom';

function toLocalDatetimeValue(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(
    date.getDate()
  )}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CreatePollModal({
  conversationId,
  replyTo,
  onClose,
  onCreated,
}: {
  conversationId: number;
  replyTo: ChatMessage | null;
  onClose: () => void;
  onCreated: (message: ChatMessage, conversation: ConversationSummary) => void;
}) {
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState<string[]>(['', '']);
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [endPreset, setEndPreset] = useState<EndTimePreset>('none');
  const [customEndLocal, setCustomEndLocal] = useState(() =>
    toLocalDatetimeValue(new Date(Date.now() + 60 * 60 * 1000))
  );
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nonEmptyOptions = options.map((o) => o.trim()).filter((o) => o.length > 0);
  const canSubmit = question.trim().length > 0 && nonEmptyOptions.length >= 2 && !sending;

  const handleOptionChange = (idx: number, val: string) => {
    setOptions((prev) => prev.map((item, i) => (i === idx ? val : item)));
  };

  const handleAddOption = () => {
    if (options.length >= 12) return;
    setOptions((prev) => [...prev, '']);
  };

  const handleRemoveOption = (idx: number) => {
    if (options.length <= 2) return;
    setOptions((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanQ = question.trim();
    const cleanOpts = options.map((o) => o.trim()).filter(Boolean);
    if (!cleanQ) {
      setError('Please enter a poll question.');
      return;
    }
    if (cleanOpts.length < 2) {
      setError('Please enter at least 2 poll options.');
      return;
    }

    let durationMinutes: number | undefined;
    let endsAt: string | null = null;

    if (endPreset === '5m') durationMinutes = 5;
    else if (endPreset === '30m') durationMinutes = 30;
    else if (endPreset === '1h') durationMinutes = 60;
    else if (endPreset === '24h') durationMinutes = 24 * 60;
    else if (endPreset === 'custom') {
      const parsed = new Date(customEndLocal);
      if (Number.isNaN(parsed.getTime()) || parsed.getTime() <= Date.now() + 15000) {
        setError('Please choose an end time in the future.');
        return;
      }
      endsAt = parsed.toISOString();
    }

    setSending(true);
    try {
      const res = await apiFetch<{
        message: ChatMessage;
        conversation: ConversationSummary;
      }>(`/api/conversations/${conversationId}/polls`, {
        method: 'POST',
        body: JSON.stringify({
          question: cleanQ,
          options: cleanOpts,
          allowMultiple,
          durationMinutes,
          endsAt,
          replyToId: replyTo?.id ?? null,
        }),
      });
      onCreated(res.message, res.conversation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create poll.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
      >
        <header className="px-5 py-4 border-b border-[#2A3942] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-[#00A884]/15 text-[#00A884] flex items-center justify-center">
              <BarChart3 size={18} />
            </div>
            <h2 className="font-display text-base font-bold text-[#E9EDEF]">
              Create poll
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create poll"
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto p-5 space-y-4">
          {error && (
            <div className="px-3.5 py-2.5 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#00A884] mb-1.5">
              Question
            </label>
            <input
              type="text"
              autoFocus
              required
              maxLength={300}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              placeholder="Ask a question..."
              className="w-full px-3.5 py-2.5 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0]/70 focus:outline-none focus:border-[#00A884]"
            />
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-semibold text-[#00A884]">
                Options ({options.length}/12)
              </label>
              {options.length < 12 && (
                <button
                  type="button"
                  onClick={handleAddOption}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#00A884] hover:text-[#25D366] cursor-pointer"
                >
                  <Plus size={14} /> Add option
                </button>
              )}
            </div>

            <div className="space-y-2">
              {options.map((opt, idx) => (
                <div key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    maxLength={120}
                    value={opt}
                    onChange={(e) => handleOptionChange(idx, e.target.value)}
                    placeholder={`Option ${idx + 1}`}
                    className="flex-1 px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0]/60 focus:outline-none focus:border-[#00A884]"
                  />
                  {options.length > 2 && (
                    <button
                      type="button"
                      onClick={() => handleRemoveOption(idx)}
                      aria-label={`Remove option ${idx + 1}`}
                      className="p-2 rounded-xl text-[#8696A0] hover:text-red-400 hover:bg-[#111B21] cursor-pointer shrink-0"
                    >
                      <Trash2 size={15} />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* End time configuration */}
          <div className="space-y-2 pt-1">
            <label className="flex items-center gap-1.5 text-xs font-semibold text-[#00A884]">
              <Clock size={13} />
              Poll end time
            </label>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'none', label: 'No limit' },
                  { id: '5m', label: '5 min' },
                  { id: '30m', label: '30 min' },
                  { id: '1h', label: '1 hour' },
                  { id: '24h', label: '24 hours' },
                  { id: 'custom', label: 'Custom' },
                ] as const
              ).map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setEndPreset(preset.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                    endPreset === preset.id
                      ? 'bg-[#00A884] text-[#111B21] font-semibold'
                      : 'bg-[#111B21] text-[#8696A0] hover:text-[#E9EDEF] border border-[#2A3942]'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>

            {endPreset === 'custom' && (
              <div className="pt-1">
                <input
                  type="datetime-local"
                  value={customEndLocal}
                  min={toLocalDatetimeValue(new Date(Date.now() + 60 * 1000))}
                  onChange={(e) => setCustomEndLocal(e.target.value)}
                  className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-xs text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                />
                <p className="text-[11px] text-[#8696A0] mt-1">
                  After this time, no one will be able to vote or change votes.
                </p>
              </div>
            )}
          </div>

          <label className="flex items-center justify-between p-3 rounded-xl bg-[#111B21] border border-[#2A3942] cursor-pointer">
            <div>
              <p className="text-sm font-medium text-[#E9EDEF]">Allow multiple answers</p>
              <p className="text-[11px] text-[#8696A0]">
                {allowMultiple
                  ? 'Voters can select more than one option'
                  : 'Voters can pick only one option'}
              </p>
            </div>
            <input
              type="checkbox"
              checked={allowMultiple}
              onChange={(e) => setAllowMultiple(e.target.checked)}
              className="w-4 h-4 accent-[#00A884] cursor-pointer"
            />
          </label>

          <footer className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#111B21] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!canSubmit}
              className="px-5 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-50 disabled:cursor-not-allowed text-[#111B21] text-xs font-semibold cursor-pointer"
            >
              {sending ? 'Sending...' : 'Send poll'}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

export function PollVotesModal({
  poll,
  currentUserId,
  isEnded,
  onClose,
}: {
  poll: PollData;
  currentUserId: number;
  isEnded: boolean;
  onClose: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-md bg-[#202C33] border-t sm:border border-[#2A3942] rounded-t-2xl sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
      >
        <header className="px-5 py-4 border-b border-[#2A3942] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-[#E9EDEF] leading-snug">
              Poll details
            </h2>
            <p className="text-xs text-[#AEBAC1] mt-0.5 break-words">{poll.question}</p>
            <p className="text-[11px] text-[#8696A0] mt-1 tabular-nums">
              {poll.totalVotes} {poll.totalVotes === 1 ? 'vote' : 'votes'}
              {isEnded
                ? ' · Poll ended'
                : poll.endsAt
                ? ` · Ends ${new Date(poll.endsAt).toLocaleString([], {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}`
                : ''}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close poll votes"
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {poll.options.map((opt) => (
            <div
              key={opt.id}
              className="rounded-xl bg-[#111B21]/70 border border-[#2A3942] overflow-hidden"
            >
              <div className="px-3.5 py-2.5 bg-[#182229] border-b border-[#2A3942]/70 flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#E9EDEF] break-words">
                  {opt.text}
                </span>
                <span className="px-2 py-0.5 rounded-full bg-[#00A884]/15 text-[#00A884] text-[11px] font-bold tabular-nums shrink-0">
                  {opt.voteCount} {opt.voteCount === 1 ? 'vote' : 'votes'}
                </span>
              </div>

              {opt.voters.length === 0 ? (
                <p className="px-3.5 py-2.5 text-xs text-[#8696A0]">No votes yet</p>
              ) : (
                <div className="divide-y divide-[#2A3942]/40">
                  {opt.voters.map((voter) => (
                    <div
                      key={`${opt.id}-${voter.userId}`}
                      className="px-3.5 py-2 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <UserAvatar
                          src={voter.avatarUrl}
                          name={voter.userId === currentUserId ? 'You' : voter.userName}
                          size={30}
                        />
                        <span className="text-xs font-medium text-[#E9EDEF] truncate">
                          {voter.userId === currentUserId ? 'You' : voter.userName}
                        </span>
                        {voter.userId !== currentUserId && voter.isVerified && (
                          <VerifiedBadge size={12} />
                        )}
                      </div>
                      <span className="text-[11px] text-[#8696A0] tabular-nums shrink-0">
                        {new Date(voter.votedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
