import React, { useEffect, useState } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  Phone,
  PhoneCall,
  Search,
  Users,
  Video,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type { CallLogItem, ConversationSummary, PublicUser } from '../types';
import { UserAvatar, VerifiedBadge } from './ConogramLogo';

function formatCallTime(iso: string): string {
  const date = new Date(iso);
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  const timeStr = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  if (isToday) return `Today, ${timeStr}`;
  return `${date.toLocaleDateString([], { month: 'short', day: 'numeric' })}, ${timeStr}`;
}

function formatDuration(sec: number): string {
  if (sec <= 0) return '';
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}m ${s}s` : `${s}s`;
}

interface CallsSectionProps {
  calls: CallLogItem[];
  groupConversations: ConversationSummary[];
  loading: boolean;
  searchQuery: string;
  onStartCall: (peer: PublicUser, callType: 'voice' | 'video') => void;
  onStartGroupCall: (conversation: ConversationSummary, callType: 'voice' | 'video') => void;
}

export function CallsSection({
  calls,
  groupConversations,
  loading,
  searchQuery,
  onStartCall,
  onStartGroupCall,
}: CallsSectionProps) {
  const [showPicker, setShowPicker] = useState(false);
  const [pickerTab, setPickerTab] = useState<'friends' | 'groups'>('friends');
  const [userSearch, setUserSearch] = useState('');
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!showPicker || pickerTab !== 'friends') return;
    let cancelled = false;
    setSearching(true);
    const t = window.setTimeout(() => {
      apiFetch<{ users: PublicUser[] }>(
        `/api/users/search?q=${encodeURIComponent(userSearch.trim())}`
      )
        .then((res) => {
          if (!cancelled) setUsers(res.users);
        })
        .catch(() => {
          if (!cancelled) setUsers([]);
        })
        .finally(() => {
          if (!cancelled) setSearching(false);
        });
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(t);
    };
  }, [showPicker, pickerTab, userSearch]);

  const q = searchQuery.trim().toLowerCase();
  const filteredCalls = q
    ? calls.filter((c) => {
        const label = c.isGroup ? c.groupName || 'Group Call' : c.peer.fullName;
        return label.toLowerCase().includes(q);
      })
    : calls;

  const pickerQ = userSearch.trim().toLowerCase();
  const filteredGroups = pickerQ
    ? groupConversations.filter((g) => g.title.toLowerCase().includes(pickerQ))
    : groupConversations;

  return (
    <div className="flex-1 flex flex-col relative overflow-hidden">
      <div className="flex-1 overflow-y-auto pb-24">
        {loading && calls.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-[#8696A0]">
            Loading call history...
          </div>
        ) : filteredCalls.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <div className="w-12 h-12 rounded-2xl bg-[#202C33] text-[#00A884] flex items-center justify-center mx-auto mb-3">
              <PhoneCall size={22} />
            </div>
            <p className="text-sm font-medium text-[#E9EDEF]">No calls yet</p>
            <p className="text-xs text-[#8696A0] mt-1 mb-4">
              Start a voice or video call with any Conogram user or group.
            </p>
            <button
              type="button"
              onClick={() => setShowPicker(true)}
              className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold cursor-pointer"
            >
              Start a call
            </button>
          </div>
        ) : (
          filteredCalls.map((call) => {
            const isMissed =
              call.direction === 'incoming' &&
              (call.status === 'missed' || call.status === 'declined');
            const durText = formatDuration(call.durationSec);
            const displayName = call.isGroup
              ? call.groupName || 'Group Call'
              : call.peer.fullName;
            const matchingGroup =
              call.isGroup && call.conversationId
                ? groupConversations.find((g) => g.id === call.conversationId) || null
                : null;

            return (
              <div
                key={call.id}
                className="px-3.5 py-3 flex items-center justify-between gap-3 border-b border-[#202C33]/70 hover:bg-[#202C33]/50 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <UserAvatar
                    src={call.isGroup ? call.groupAvatarUrl : call.peer.avatarUrl}
                    name={displayName}
                    size={46}
                    isGroup={Boolean(call.isGroup)}
                    isOnline={!call.isGroup && call.peer.isOnline}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <p
                        className={`text-[15px] font-medium truncate ${
                          isMissed ? 'text-red-400' : 'text-[#E9EDEF]'
                        }`}
                      >
                        {displayName}
                      </p>
                      {((!call.isGroup && call.peer.isVerified) ||
                        (call.isGroup && matchingGroup?.group?.isVerified)) && (
                        <VerifiedBadge size={14} />
                      )}
                      {call.isGroup && (
                        <Users size={13} className="text-[#8696A0] shrink-0" />
                      )}
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-[#8696A0] mt-0.5 tabular-nums">
                      {call.direction === 'incoming' ? (
                        <ArrowDownLeft
                          size={14}
                          className={isMissed ? 'text-red-400 shrink-0' : 'text-[#00A884] shrink-0'}
                        />
                      ) : (
                        <ArrowUpRight size={14} className="text-[#00A884] shrink-0" />
                      )}
                      <span className="truncate">
                        {call.isGroup && call.direction === 'incoming'
                          ? `${call.peer.fullName} · `
                          : ''}
                        {formatCallTime(call.startedAt)}
                        {durText ? ` · ${durText}` : ''}
                        {call.status === 'declined' ? ' · Declined' : ''}
                        {call.status === 'missed' ? ' · Missed' : ''}
                      </span>
                    </div>
                  </div>
                </div>

                {(!call.isGroup || matchingGroup) &&
                  (call.isGroup || !call.peer.callDisabled) && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        if (call.isGroup && matchingGroup) {
                          onStartGroupCall(matchingGroup, 'voice');
                        } else {
                          onStartCall(call.peer, 'voice');
                        }
                      }}
                      title={call.isGroup ? 'Group voice call' : 'Voice call'}
                      aria-label={`Voice call ${displayName}`}
                      className="w-9 h-9 rounded-full hover:bg-[#2A3942] text-[#00A884] flex items-center justify-center cursor-pointer"
                    >
                      <Phone size={18} />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (call.isGroup && matchingGroup) {
                          onStartGroupCall(matchingGroup, 'video');
                        } else {
                          onStartCall(call.peer, 'video');
                        }
                      }}
                      title={call.isGroup ? 'Group video call' : 'Video call'}
                      aria-label={`Video call ${displayName}`}
                      className="w-9 h-9 rounded-full hover:bg-[#2A3942] text-[#00A884] flex items-center justify-center cursor-pointer"
                    >
                      <Video size={18} />
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Floating Start Call Button */}
      <button
        type="button"
        onClick={() => setShowPicker(true)}
        title="New call"
        aria-label="New call"
        className="absolute bottom-4 right-4 w-14 h-14 rounded-2xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] shadow-xl flex items-center justify-center transition-colors cursor-pointer z-10"
      >
        <PhoneCall size={23} />
      </button>

      {/* Pick Contact or Group to Call Modal */}
      {showPicker && (
        <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
            <header className="px-5 py-4 border-b border-[#2A3942] flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#E9EDEF]">
                Start a call
              </h2>
              <button
                type="button"
                onClick={() => setShowPicker(false)}
                className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
              >
                <X size={20} />
              </button>
            </header>

            <div className="px-3 pt-3 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setPickerTab('friends')}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  pickerTab === 'friends'
                    ? 'bg-[#00A884] text-[#111B21]'
                    : 'bg-[#111B21] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                Friends
              </button>
              <button
                type="button"
                onClick={() => setPickerTab('groups')}
                className={`flex-1 py-2 rounded-xl text-xs font-semibold transition-colors cursor-pointer ${
                  pickerTab === 'groups'
                    ? 'bg-[#00A884] text-[#111B21]'
                    : 'bg-[#111B21] text-[#8696A0] hover:text-[#E9EDEF]'
                }`}
              >
                Groups ({groupConversations.length})
              </button>
            </div>

            <div className="p-3 border-b border-[#2A3942]">
              <div className="relative">
                <Search
                  size={16}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8696A0]"
                />
                <input
                  type="text"
                  autoFocus
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  placeholder={
                    pickerTab === 'groups'
                      ? 'Search groups for voice or video call...'
                      : 'Search friends on Conogram...'
                  }
                  className="w-full pl-10 pr-4 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#2A3942]/40">
              {pickerTab === 'groups' ? (
                filteredGroups.length === 0 ? (
                  <div className="p-6 text-center text-xs text-[#8696A0]">
                    No groups found.
                  </div>
                ) : (
                  filteredGroups.map((grp) => (
                    <div
                      key={grp.id}
                      className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#111B21]/40"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <UserAvatar
                          src={grp.avatarUrl}
                          name={grp.title}
                          size={40}
                          isGroup
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <p className="text-sm font-medium text-[#E9EDEF] truncate">
                              {grp.title}
                            </p>
                            {grp.group?.isVerified && <VerifiedBadge size={14} />}
                          </div>
                          <p className="text-xs text-[#8696A0] truncate">
                            {grp.group?.memberCount || 0} members
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setShowPicker(false);
                            onStartGroupCall(grp, 'voice');
                          }}
                          aria-label={`Group voice call ${grp.title}`}
                          className="w-9 h-9 rounded-full bg-[#00A884]/15 hover:bg-[#00A884] text-[#00A884] hover:text-[#111B21] flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Phone size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowPicker(false);
                            onStartGroupCall(grp, 'video');
                          }}
                          aria-label={`Group video call ${grp.title}`}
                          className="w-9 h-9 rounded-full bg-[#00A884]/15 hover:bg-[#00A884] text-[#00A884] hover:text-[#111B21] flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Video size={16} />
                        </button>
                      </div>
                    </div>
                  ))
                )
              ) : searching ? (
                <div className="p-6 text-center text-xs text-[#8696A0]">
                  Searching users...
                </div>
              ) : users.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8696A0]">
                  No users found.
                </div>
              ) : (
                users.map((u) => (
                  <div
                    key={u.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#111B21]/40"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <UserAvatar
                        src={u.avatarUrl}
                        name={u.fullName}
                        size={40}
                        isOnline={u.isOnline}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-sm font-medium text-[#E9EDEF] truncate">
                            {u.fullName}
                          </p>
                          {u.isVerified && <VerifiedBadge size={14} />}
                        </div>
                        <p className="text-xs text-[#8696A0] truncate">
                          {u.about || 'Conogram user'}
                        </p>
                      </div>
                    </div>
                    {u.callDisabled ? (
                      <span className="text-[11px] text-[#8696A0] shrink-0">
                        Calls disabled
                      </span>
                    ) : (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => {
                            setShowPicker(false);
                            onStartCall(u, 'voice');
                          }}
                          aria-label={`Voice call ${u.fullName}`}
                          className="w-9 h-9 rounded-full bg-[#00A884]/15 hover:bg-[#00A884] text-[#00A884] hover:text-[#111B21] flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Phone size={16} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowPicker(false);
                            onStartCall(u, 'video');
                          }}
                          aria-label={`Video call ${u.fullName}`}
                          className="w-9 h-9 rounded-full bg-[#00A884]/15 hover:bg-[#00A884] text-[#00A884] hover:text-[#111B21] flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <Video size={16} />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
