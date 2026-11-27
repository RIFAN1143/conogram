import React, { useEffect, useState } from 'react';
import { Check, CheckCheck, Mic, X } from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { ChatMessage, MessageRecipientInfo } from '../types';
import { UserAvatar } from './ConogramLogo';

function formatInfoTime(iso: string | null): string {
  if (!iso) return 'Pending';
  return new Date(iso).toLocaleString([], {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MessageInfoModal({
  message,
  onClose,
}: {
  message: ChatMessage;
  onClose: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recipients, setRecipients] = useState<MessageRecipientInfo[]>([]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch<{ recipients: MessageRecipientInfo[] }>(`/api/messages/${message.id}/info`)
      .then((res) => {
        if (active) setRecipients(res.recipients);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to load message info.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [message.id]);

  const isVoice = message.type === 'voice';

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#111B21] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        <header className="px-5 py-3.5 bg-[#202C33] border-b border-[#2A3942] flex items-center justify-between shrink-0">
          <h2 className="font-display text-base font-bold text-[#E9EDEF]">Message info</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close message info"
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        {/* Sent message preview */}
        <div className="p-4 bg-[#0B141A] border-b border-[#2A3942]">
          <div className="ml-auto max-w-[85%] rounded-2xl rounded-tr-sm bg-[#005C4B] px-3.5 py-2.5 text-sm text-[#E9EDEF]">
            <p className="whitespace-pre-wrap break-words">
              {message.type === 'text'
                ? message.content
                : message.type === 'voice'
                ? 'Voice message'
                : message.type === 'image'
                ? message.content || 'Photo'
                : message.type === 'video'
                ? message.content || 'Video'
                : message.media?.originalName || 'Document'}
            </p>
            <p className="text-[11px] text-[#8696A0] text-right mt-1 tabular-nums">
              {formatInfoTime(message.createdAt)}
              {message.editedAt ? ' · Edited' : ''}
            </p>
          </div>
        </div>

        {/* Receipt Indicators */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {loading ? (
            <div className="py-8 text-center text-xs text-[#8696A0]">
              Loading delivery details...
            </div>
          ) : error ? (
            <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-300">
              {error}
            </div>
          ) : recipients.length === 0 ? (
            <div className="py-8 text-center text-xs text-[#8696A0]">
              No recipient delivery data available.
            </div>
          ) : (
            recipients.map((rec) => {
              const isSeen = Boolean(rec.readAt);
              const isReceived = Boolean(rec.deliveredAt);
              const isVoiceHeard = Boolean(rec.voiceHeardAt);

              return (
                <div
                  key={rec.userId}
                  className="p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] space-y-2.5"
                >
                  <div className="flex items-center gap-3">
                    <UserAvatar src={rec.avatarUrl} name={rec.fullName} size={38} />
                    <span className="text-sm font-medium text-[#E9EDEF] truncate">
                      {rec.fullName}
                    </span>
                  </div>

                  <div className="space-y-1.5 pl-1 border-t border-[#2A3942]/70 pt-2.5">
                    {isVoice && (
                      <div className="flex items-center justify-between text-xs">
                        <span className="flex items-center gap-2">
                          <Mic
                            size={15}
                            className={
                              isVoiceHeard
                                ? 'text-[#53BDEB]'
                                : isReceived
                                ? 'text-[#00A884]'
                                : 'text-[#8696A0]'
                            }
                          />
                          <span
                            className={
                              isVoiceHeard
                                ? 'text-[#53BDEB] font-medium'
                                : isReceived
                                ? 'text-[#00A884] font-medium'
                                : 'text-[#8696A0]'
                            }
                          >
                            {isVoiceHeard
                              ? 'Heard'
                              : isReceived
                              ? 'Received (not heard yet)'
                              : 'Sent (not received yet)'}
                          </span>
                        </span>
                        <span className="text-[#8696A0] tabular-nums">
                          {isVoiceHeard
                            ? formatInfoTime(rec.voiceHeardAt)
                            : isReceived
                            ? formatInfoTime(rec.deliveredAt)
                            : 'Pending'}
                        </span>
                      </div>
                    )}

                    {/* Seen (Blue ticks) */}
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2">
                        <CheckCheck
                          size={15}
                          className={isSeen ? 'text-[#53BDEB]' : 'text-[#8696A0]/50'}
                        />
                        <span className={isSeen ? 'text-[#E9EDEF]' : 'text-[#8696A0]'}>
                          Seen
                        </span>
                      </span>
                      <span className="text-[#8696A0] tabular-nums">
                        {isSeen ? formatInfoTime(rec.readAt) : 'Not seen'}
                      </span>
                    </div>

                    {/* Received / Delivered (2 Green ticks if received and not seen, or timestamp) */}
                    <div className="flex items-center justify-between text-xs">
                      <span className="flex items-center gap-2">
                        {isReceived ? (
                          <CheckCheck size={15} className="text-[#00A884]" />
                        ) : (
                          <Check size={15} className="text-[#8696A0]" />
                        )}
                        <span className={isReceived ? 'text-[#E9EDEF]' : 'text-[#8696A0]'}>
                          Received
                        </span>
                      </span>
                      <span className="text-[#8696A0] tabular-nums">
                        {isReceived ? formatInfoTime(rec.deliveredAt) : 'Waiting'}
                      </span>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
