import React, { useEffect, useRef, useState } from 'react';
import {
  Ban,
  Bell,
  Camera,
  Check,
  Download,
  Lock,
  LogOut,
  MessageSquare,
  Radio,
  Search,
  Shield,
  ShieldAlert,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { apiFetch, fetchAuthenticatedMediaUrl, getAuthToken } from '../lib/api';
import type { AuthUser, ChatMessage, ConversationSummary, PublicUser } from '../types';
import { AuthImage, AuthVideo, UserAvatar, VerifiedBadge } from './ConogramLogo';

/* 1. NEW CHAT / USER DISCOVERY MODAL */
export function NewChatModal({
  onClose,
  onStartChat,
  onAliasUpdated,
}: {
  onClose: () => void;
  onStartChat: (userId: number) => void;
  onAliasUpdated?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedProfile, setSelectedProfile] = useState<PublicUser | null>(null);
  const [editingNickname, setEditingNickname] = useState(false);
  const [nicknameInput, setNicknameInput] = useState('');
  const [savingNickname, setSavingNickname] = useState(false);

  const loadUsers = (q: string, cancelledRef: { cancelled: boolean }) => {
    setLoading(true);
    apiFetch<{ users: PublicUser[] }>(
      `/api/users/search?q=${encodeURIComponent(q.trim())}`
    )
      .then((res) => {
        if (!cancelledRef.cancelled) setUsers(res.users);
      })
      .catch(() => {
        if (!cancelledRef.cancelled) setUsers([]);
      })
      .finally(() => {
        if (!cancelledRef.cancelled) setLoading(false);
      });
  };

  useEffect(() => {
    const state = { cancelled: false };
    const t = window.setTimeout(() => {
      loadUsers(query, state);
    }, 180);
    return () => {
      state.cancelled = true;
      window.clearTimeout(t);
    };
  }, [query]);

  const handleSaveNickname = async (customName: string) => {
    if (!selectedProfile || savingNickname) return;
    setSavingNickname(true);
    try {
      const res = await apiFetch<{
        customName: string | null;
        displayName: string;
        registeredName: string;
      }>(`/api/users/${selectedProfile.id}/alias`, {
        method: 'PUT',
        body: JSON.stringify({ customName }),
      });
      const updatedUser: PublicUser = {
        ...selectedProfile,
        fullName: res.displayName,
        customName: res.customName,
        registeredName: res.registeredName,
      };
      setSelectedProfile(updatedUser);
      setUsers((prev) =>
        prev.map((u) => (u.id === updatedUser.id ? updatedUser : u))
      );
      setEditingNickname(false);
      onAliasUpdated?.();
    } finally {
      setSavingNickname(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[82vh]">
        <header className="px-5 py-4 border-b border-[#2A3942] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#E9EDEF]">
            {selectedProfile ? 'Friend profile' : 'New friend · Find users'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        {selectedProfile ? (
          <div className="p-6 flex flex-col items-center text-center space-y-4">
            <UserAvatar
              src={selectedProfile.avatarUrl}
              name={selectedProfile.fullName}
              size={96}
              isOnline={selectedProfile.isOnline}
            />
            <div className="w-full">
              <div className="flex items-center justify-center gap-1.5">
                <h3 className="font-display text-lg font-bold text-[#E9EDEF]">
                  {selectedProfile.fullName}
                </h3>
                {selectedProfile.isVerified && <VerifiedBadge size={15} />}
                {!selectedProfile.nameLocked && (
                  <button
                    type="button"
                    onClick={() => {
                      setNicknameInput(selectedProfile.customName || '');
                      setEditingNickname((v) => !v);
                    }}
                    title="Rename friend (only visible to you)"
                    className="text-xs text-[#00A884] hover:underline cursor-pointer ml-1"
                  >
                    Rename
                  </button>
                )}
              </div>
              {selectedProfile.customName && selectedProfile.registeredName && (
                <p className="text-[11px] text-[#8696A0] mt-0.5">
                  Conogram name: {selectedProfile.registeredName}
                </p>
              )}
              <p className="text-xs text-[#00A884] mt-0.5">
                {selectedProfile.isOnline ? 'Online now' : 'Conogram user'}
              </p>
            </div>

            {editingNickname && (
              <div className="w-full p-3 rounded-xl bg-[#111B21] border border-[#2A3942] space-y-2 text-left">
                <label className="block text-[11px] text-[#8696A0]">
                  Custom friend name (saved to your account)
                </label>
                <input
                  type="text"
                  maxLength={80}
                  value={nicknameInput}
                  onChange={(e) => setNicknameInput(e.target.value)}
                  placeholder={selectedProfile.registeredName || selectedProfile.fullName}
                  className="w-full px-3 py-1.5 bg-[#202C33] border border-[#2A3942] rounded-lg text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                />
                <div className="flex items-center justify-between">
                  {selectedProfile.customName ? (
                    <button
                      type="button"
                      onClick={() => handleSaveNickname('')}
                      disabled={savingNickname}
                      className="text-xs text-red-400 hover:underline cursor-pointer"
                    >
                      Reset
                    </button>
                  ) : (
                    <span />
                  )}
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setEditingNickname(false)}
                      className="px-2.5 py-1 rounded-lg bg-[#202C33] text-xs text-[#8696A0] cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSaveNickname(nicknameInput)}
                      disabled={savingNickname}
                      className="px-3 py-1 rounded-lg bg-[#00A884] text-[#111B21] text-xs font-semibold cursor-pointer"
                    >
                      Save
                    </button>
                  </div>
                </div>
              </div>
            )}

            <p className="text-sm text-[#8696A0] max-w-xs">
              {selectedProfile.about || 'Hey there! I am using Conogram.'}
            </p>
            <div className="flex items-center gap-3 w-full pt-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedProfile(null);
                  setEditingNickname(false);
                }}
                className="flex-1 py-2.5 rounded-xl bg-[#111B21] hover:bg-[#2A3942] text-sm text-[#E9EDEF] cursor-pointer"
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => onStartChat(selectedProfile.id)}
                className="flex-1 py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-sm font-semibold text-[#111B21] flex items-center justify-center gap-2 cursor-pointer"
              >
                <MessageSquare size={16} /> Message
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="p-3 border-b border-[#2A3942]">
              <div className="relative">
                <Search
                  size={16}
                  className="absolute left-3.5 top-1/2 -translate-y-1/2 text-[#8696A0]"
                />
                <input
                  type="text"
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search registered friends by name..."
                  className="w-full pl-10 pr-4 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
                />
              </div>
            </div>

            <div className="flex-1 overflow-y-auto divide-y divide-[#2A3942]/40">
              {loading ? (
                <div className="p-6 text-center text-xs text-[#8696A0]">
                  Searching Conogram directory...
                </div>
              ) : users.length === 0 ? (
                <div className="p-6 text-center text-xs text-[#8696A0]">
                  No registered users matched your search.
                </div>
              ) : (
                users.map((u) => (
                  <div
                    key={u.id}
                    className="px-4 py-3 flex items-center justify-between gap-3 hover:bg-[#111B21]/40"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedProfile(u)}
                      className="flex items-center gap-3 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <UserAvatar
                        src={u.avatarUrl}
                        name={u.fullName}
                        size={42}
                        isOnline={u.isOnline}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <p className="text-sm font-medium text-[#E9EDEF] truncate">
                            {u.fullName}
                          </p>
                          {u.isVerified && <VerifiedBadge size={13} />}
                        </div>
                        <p className="text-xs text-[#8696A0] truncate">
                          {u.about || 'Hey there! I am using Conogram.'}
                        </p>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartChat(u.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#00A884]/15 hover:bg-[#00A884] text-[#00A884] hover:text-[#111B21] text-xs font-semibold transition-colors shrink-0 cursor-pointer"
                    >
                      Chat
                    </button>
                  </div>
                ))
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/* 2. NEW GROUP MODAL */
export function NewGroupModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (conv: ConversationSummary) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [search, setSearch] = useState('');
  const [users, setUsers] = useState<PublicUser[]>([]);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const avatarRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch<{ users: PublicUser[] }>(
      `/api/users/search?q=${encodeURIComponent(search.trim())}`
    )
      .then((res) => {
        if (!cancelled) setUsers(res.users);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [search]);

  const toggleMember = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || selectedIds.length === 0) {
      setError('Enter a group name and select at least one member.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append('description', description.trim());
      fd.append('memberIds', JSON.stringify(selectedIds));
      if (avatarFile) fd.append('avatar', avatarFile);

      const res = await apiFetch<{ conversation: ConversationSummary }>('/api/groups', {
        method: 'POST',
        body: fd,
      });
      onCreated(res.conversation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create group.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
      >
        <header className="px-5 py-4 border-b border-[#2A3942] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#E9EDEF]">Create new group</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        <div className="p-4 space-y-3.5 overflow-y-auto flex-1">
          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => avatarRef.current?.click()}
              className="w-14 h-14 rounded-full bg-[#111B21] border-2 border-dashed border-[#2A3942] hover:border-[#00A884] flex items-center justify-center overflow-hidden shrink-0 cursor-pointer"
            >
              {avatarPreview ? (
                <img src={avatarPreview} alt="Group icon" className="w-full h-full object-cover" />
              ) : (
                <Camera size={20} className="text-[#8696A0]" />
              )}
            </button>
            <input
              ref={avatarRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setAvatarFile(f);
                  setAvatarPreview(URL.createObjectURL(f));
                }
              }}
              className="hidden"
            />
            <div className="flex-1">
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Group name"
                className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
              />
            </div>
          </div>

          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Group description (optional)"
            className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884] resize-none"
          />

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <span className="text-xs font-medium text-[#8696A0]">
                Select members ({selectedIds.length} selected)
              </span>
            </div>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search users to add..."
              className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884] mb-2"
            />
            <div className="max-h-48 overflow-y-auto space-y-1">
              {users.map((u) => {
                const checked = selectedIds.includes(u.id);
                return (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => toggleMember(u.id)}
                    className={`w-full px-3 py-2 rounded-xl flex items-center justify-between gap-2.5 text-left cursor-pointer ${
                      checked ? 'bg-[#00A884]/15' : 'hover:bg-[#111B21]/60'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <UserAvatar src={u.avatarUrl} name={u.fullName} size={34} />
                      <span className="text-sm text-[#E9EDEF] truncate">{u.fullName}</span>
                      {u.isVerified && <VerifiedBadge size={13} />}
                    </div>
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center border ${
                        checked
                          ? 'bg-[#00A884] border-[#00A884] text-[#111B21]'
                          : 'border-[#8696A0]'
                      }`}
                    >
                      {checked && <Check size={13} />}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        <footer className="px-5 py-3.5 border-t border-[#2A3942] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#111B21] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={creating || !name.trim() || selectedIds.length === 0}
            className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-50 text-[#111B21] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Users size={14} />
            {creating ? 'Creating...' : 'Create group'}
          </button>
        </footer>
      </form>
    </div>
  );
}

/* 3. SETTINGS & PROFILE DRAWER */
export function SettingsDrawer({
  currentUser,
  onClose,
  onUserUpdated,
  onLogout,
}: {
  currentUser: AuthUser;
  onClose: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onLogout: () => void;
}) {
  const [tab, setTab] = useState<'profile' | 'privacy' | 'notifications' | 'security' | 'blocked'>('profile');
  const [fullName, setFullName] = useState(currentUser.fullName);
  const [about, setAbout] = useState(currentUser.about);
  const [privacyLastSeen, setPrivacyLastSeen] = useState(currentUser.privacyLastSeen);
  const [privacyProfilePhoto, setPrivacyProfilePhoto] = useState(currentUser.privacyProfilePhoto);
  const [privacyAbout, setPrivacyAbout] = useState(currentUser.privacyAbout);
  const [privacyReadReceipts, setPrivacyReadReceipts] = useState(currentUser.privacyReadReceipts);
  const [notificationsEnabled, setNotificationsEnabled] = useState(currentUser.notificationsEnabled);
  const [soundEnabled, setSoundEnabled] = useState(currentUser.soundEnabled);
  const [showMessagePreview, setShowMessagePreview] = useState(currentUser.showMessagePreview);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [blockedList, setBlockedList] = useState<
    { id: number; fullName: string; avatarUrl: string | null; about: string }[]
  >([]);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (tab === 'blocked') {
      apiFetch<{
        blockedUsers: { id: number; fullName: string; avatarUrl: string | null; about: string }[];
      }>('/api/users/me/blocked')
        .then((res) => setBlockedList(res.blockedUsers))
        .catch(() => {});
    }
  }, [tab]);

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setSaving(true);
    setFeedback(null);
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const res = await apiFetch<{ user: AuthUser }>('/api/users/me/avatar', {
        method: 'POST',
        body: fd,
      });
      onUserUpdated(res.user);
      setFeedback({ type: 'ok', text: 'Profile picture updated.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to upload avatar.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName,
          about,
          privacyLastSeen,
          privacyProfilePhoto,
          privacyAbout,
          privacyReadReceipts,
          notificationsEnabled,
          soundEnabled,
          showMessagePreview,
        }),
      });
      onUserUpdated(res.user);
      setFeedback({ type: 'ok', text: 'Settings saved.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save settings.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ ok: boolean; message: string }>(
        '/api/auth/change-password',
        {
          method: 'POST',
          body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
        }
      );
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setFeedback({ type: 'ok', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to change password.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleUnblock = async (userId: number) => {
    try {
      await apiFetch(`/api/users/${userId}/block`, { method: 'DELETE' });
      setBlockedList((prev) => prev.filter((u) => u.id !== userId));
      setFeedback({ type: 'ok', text: 'User unblocked.' });
    } catch {
      // ignore
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-2xl bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <header className="px-5 py-4 border-b border-[#2A3942] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#E9EDEF]">Account &amp; Settings</h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        <div className="flex-1 flex flex-col sm:flex-row overflow-hidden">
          {/* Nav tabs */}
          <nav className="sm:w-48 border-b sm:border-b-0 sm:border-r border-[#2A3942] p-2 flex sm:flex-col gap-1 overflow-x-auto shrink-0 bg-[#111B21]/60">
            {(
              [
                { id: 'profile', label: 'Profile', icon: UserIcon },
                { id: 'privacy', label: 'Privacy', icon: Shield },
                { id: 'notifications', label: 'Notifications', icon: Bell },
                { id: 'security', label: 'Password', icon: Lock },
                { id: 'blocked', label: 'Blocked users', icon: Ban },
              ] as const
            ).map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setTab(item.id);
                  }}
                  className={`px-3 py-2.5 rounded-xl text-xs font-medium flex items-center gap-2.5 whitespace-nowrap shrink-0 cursor-pointer ${
                    tab === item.id
                      ? 'bg-[#00A884]/15 text-[#00A884]'
                      : 'text-[#8696A0] hover:bg-[#202C33] hover:text-[#E9EDEF]'
                  }`}
                >
                  <Icon size={15} />
                  {item.label}
                </button>
              );
            })}

            <div className="sm:mt-auto pt-1 sm:border-t border-[#2A3942]">
              <button
                type="button"
                onClick={onLogout}
                className="w-full px-3 py-2.5 rounded-xl text-xs font-medium text-red-400 hover:bg-red-500/10 flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
              >
                <LogOut size={15} />
                Log out
              </button>
            </div>
          </nav>

          {/* Content pane */}
          <div className="flex-1 p-5 overflow-y-auto">
            {feedback && (
              <div
                className={`mb-4 p-3 rounded-xl text-xs ${
                  feedback.type === 'ok'
                    ? 'bg-[#00A884]/15 border border-[#00A884]/40 text-[#E9EDEF]'
                    : 'bg-red-500/10 border border-red-500/30 text-red-300'
                }`}
              >
                {feedback.text}
              </div>
            )}

            {tab === 'profile' && (
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div className="flex items-center gap-4">
                  <div className="relative">
                    <UserAvatar
                      src={currentUser.avatarUrl}
                      name={currentUser.fullName}
                      size={76}
                    />
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="absolute -bottom-1 -right-1 w-8 h-8 rounded-full bg-[#00A884] text-[#111B21] flex items-center justify-center shadow-lg hover:bg-[#029475] cursor-pointer"
                    >
                      <Camera size={14} />
                    </button>
                    <input
                      ref={avatarInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleAvatarUpload}
                      className="hidden"
                    />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[#E9EDEF] truncate">
                      {currentUser.fullName}
                    </p>
                    <p className="text-xs text-[#8696A0] truncate">{currentUser.email}</p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    Full name
                  </label>
                  <input
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    About
                  </label>
                  <textarea
                    rows={2}
                    maxLength={160}
                    value={about}
                    onChange={(e) => setAbout(e.target.value)}
                    className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884] resize-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save profile'}
                </button>
              </form>
            )}

            {tab === 'privacy' && (
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    Last seen &amp; online visibility
                  </label>
                  <select
                    value={privacyLastSeen}
                    onChange={(e) =>
                      setPrivacyLastSeen(e.target.value as AuthUser['privacyLastSeen'])
                    }
                    className="w-full px-3 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="contacts">My chats</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    Profile photo visibility
                  </label>
                  <select
                    value={privacyProfilePhoto}
                    onChange={(e) =>
                      setPrivacyProfilePhoto(e.target.value as AuthUser['privacyProfilePhoto'])
                    }
                    className="w-full px-3 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="contacts">My chats</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    About visibility
                  </label>
                  <select
                    value={privacyAbout}
                    onChange={(e) =>
                      setPrivacyAbout(e.target.value as AuthUser['privacyAbout'])
                    }
                    className="w-full px-3 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
                  >
                    <option value="everyone">Everyone</option>
                    <option value="contacts">My chats</option>
                    <option value="nobody">Nobody</option>
                  </select>
                </div>

                <label className="flex items-center justify-between p-3 rounded-xl bg-[#111B21] border border-[#2A3942] cursor-pointer">
                  <div>
                    <p className="text-sm text-[#E9EDEF]">Read receipts</p>
                    <p className="text-xs text-[#8696A0]">
                      Show blue ticks when you read private messages
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={privacyReadReceipts}
                    onChange={(e) => setPrivacyReadReceipts(e.target.checked)}
                    className="w-4 h-4 accent-[#00A884]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Saving...' : 'Save privacy'}
                </button>
              </form>
            )}

            {tab === 'notifications' && (
              <form onSubmit={handleSaveSettings} className="space-y-3">
                <label className="flex items-center justify-between p-3 rounded-xl bg-[#111B21] border border-[#2A3942] cursor-pointer">
                  <div>
                    <p className="text-sm text-[#E9EDEF]">In-app notifications</p>
                    <p className="text-xs text-[#8696A0]">Alert when new messages arrive</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={notificationsEnabled}
                    onChange={(e) => setNotificationsEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#00A884]"
                  />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl bg-[#111B21] border border-[#2A3942] cursor-pointer">
                  <div>
                    <p className="text-sm text-[#E9EDEF]">Message sounds</p>
                    <p className="text-xs text-[#8696A0]">Play a subtle chime for incoming messages</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={soundEnabled}
                    onChange={(e) => setSoundEnabled(e.target.checked)}
                    className="w-4 h-4 accent-[#00A884]"
                  />
                </label>
                <label className="flex items-center justify-between p-3 rounded-xl bg-[#111B21] border border-[#2A3942] cursor-pointer">
                  <div>
                    <p className="text-sm text-[#E9EDEF]">Show message previews</p>
                    <p className="text-xs text-[#8696A0]">Include message snippet in notifications</p>
                  </div>
                  <input
                    type="checkbox"
                    checked={showMessagePreview}
                    onChange={(e) => setShowMessagePreview(e.target.checked)}
                    className="w-4 h-4 accent-[#00A884]"
                  />
                </label>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold cursor-pointer mt-2"
                >
                  {saving ? 'Saving...' : 'Save notification settings'}
                </button>
              </form>
            )}

            {tab === 'security' && (
              <form onSubmit={handleChangePassword} className="space-y-3.5">
                {currentUser.hasPassword && (
                  <div>
                    <label className="block text-xs font-medium text-[#8696A0] mb-1">
                      Current password
                    </label>
                    <input
                      type="password"
                      required
                      value={currentPassword}
                      onChange={(e) => setCurrentPassword(e.target.value)}
                      className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
                    />
                  </div>
                )}
                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    New password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="At least 8 characters"
                    className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    Confirm new password
                  </label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-xs font-semibold cursor-pointer"
                >
                  {saving ? 'Updating...' : 'Update password'}
                </button>
              </form>
            )}

            {tab === 'blocked' && (
              <div className="space-y-2">
                {blockedList.length === 0 ? (
                  <p className="text-xs text-[#8696A0] py-4">
                    You have not blocked any users.
                  </p>
                ) : (
                  blockedList.map((u) => (
                    <div
                      key={u.id}
                      className="p-3 rounded-xl bg-[#111B21] border border-[#2A3942] flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar src={u.avatarUrl} name={u.fullName} size={36} />
                        <div className="min-w-0">
                          <p className="text-sm text-[#E9EDEF] truncate">{u.fullName}</p>
                          <p className="text-xs text-[#8696A0] truncate">{u.about}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleUnblock(u.id)}
                        className="px-3 py-1.5 rounded-lg bg-[#202C33] hover:bg-[#2A3942] text-xs font-medium text-[#00A884] cursor-pointer"
                      >
                        Unblock
                      </button>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/* 4. FORWARD / SHARE MESSAGES MODAL */
export function ForwardModal({
  messages,
  conversations,
  onClose,
  onForwarded,
}: {
  messages: ChatMessage[];
  conversations: ConversationSummary[];
  onClose: () => void;
  onForwarded: () => void;
}) {
  const [selected, setSelected] = useState<number[]>([]);
  const [search, setSearch] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const toggle = (id: number) => {
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const orderedMessages = [...messages]
    .filter((m) => !m.deletedForEveryone && !m.isViewOnce && m.type !== 'system')
    .sort(
      (a, b) =>
        new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id - b.id
    );

  const filteredConversations = search.trim()
    ? conversations.filter((c) =>
        c.title.toLowerCase().includes(search.trim().toLowerCase())
      )
    : conversations;

  const handleForward = async () => {
    if (selected.length === 0 || orderedMessages.length === 0 || sending) return;
    setSending(true);
    setError(null);
    try {
      for (const msg of orderedMessages) {
        await apiFetch(`/api/messages/${msg.id}/forward`, {
          method: 'POST',
          body: JSON.stringify({ targetConversationIds: selected }),
        });
      }
      onForwarded();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to share selected messages.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]">
        <header className="px-5 py-4 border-b border-[#2A3942] flex items-center justify-between gap-2">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-[#E9EDEF]">
              {orderedMessages.length === 1
                ? 'Share message to'
                : `Share ${orderedMessages.length} messages to`}
            </h2>
            {messages.length > orderedMessages.length && (
              <p className="text-[11px] text-[#8696A0] mt-0.5">
                View-once and deleted messages are excluded.
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </header>

        <div className="px-3 pt-3 pb-1">
          <div className="relative">
            <Search
              size={15}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8696A0]"
            />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search chats or groups..."
              className="w-full pl-9 pr-3 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
            />
          </div>
        </div>

        {error && (
          <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-red-500/15 border border-red-500/30 text-xs text-red-300">
            {error}
          </div>
        )}

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {filteredConversations.length === 0 ? (
            <p className="text-xs text-[#8696A0] text-center py-6">
              No matching chats found.
            </p>
          ) : (
            filteredConversations.map((conv) => {
              const isChecked = selected.includes(conv.id);
              return (
                <button
                  key={conv.id}
                  type="button"
                  onClick={() => toggle(conv.id)}
                  className={`w-full px-3 py-2.5 rounded-xl flex items-center justify-between gap-3 cursor-pointer ${
                    isChecked ? 'bg-[#00A884]/15' : 'hover:bg-[#111B21]/50'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <UserAvatar
                      src={conv.avatarUrl}
                      name={conv.title}
                      size={38}
                      isGroup={conv.type === 'group' || conv.type === 'channel'}
                    />
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span className="text-sm text-[#E9EDEF] truncate">{conv.title}</span>
                      {((conv.type === 'private' && conv.peerUser?.isVerified) ||
                        (conv.type === 'group' && conv.group?.isVerified) ||
                        (conv.type === 'channel' && conv.channel?.isVerified)) && (
                        <VerifiedBadge size={13} />
                      )}
                    </div>
                  </div>
                  <span
                    className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 ${
                      isChecked
                        ? 'bg-[#00A884] border-[#00A884] text-[#111B21]'
                        : 'border-[#8696A0]'
                    }`}
                  >
                    {isChecked && <Check size={13} />}
                  </span>
                </button>
              );
            })
          )}
        </div>

        <footer className="px-5 py-3.5 border-t border-[#2A3942] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#111B21] text-xs text-[#8696A0] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={handleForward}
            disabled={selected.length === 0 || orderedMessages.length === 0 || sending}
            className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-50 text-[#111B21] text-xs font-semibold cursor-pointer"
          >
            {sending ? 'Sharing...' : `Share (${selected.length})`}
          </button>
        </footer>
      </div>
    </div>
  );
}

/* 5. MEDIA LIGHTBOX */
export function MediaLightbox({
  url,
  thumbUrl,
  type,
  name,
  isHd = false,
  onClose,
}: {
  url: string;
  thumbUrl?: string | null;
  type: string;
  name: string;
  isHd?: boolean;
  onClose: () => void;
}) {
  const handleDownload = async () => {
    try {
      const blobUrl = await fetchAuthenticatedMediaUrl(`${url}?download=1`);
      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
    } catch {
      // ignore
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/90 backdrop-blur-xs flex flex-col"
      onClick={onClose}
    >
      <header
        className="h-14 px-5 flex items-center justify-between text-[#E9EDEF] shrink-0"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isHd && (
            <span className="px-1.5 py-0.5 rounded bg-[#00A884] text-[#111B21] text-[10px] font-bold tracking-wider shrink-0">
              HD
            </span>
          )}
          <span className="text-sm font-medium truncate">{name}</span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleDownload}
            className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
            title="Download"
          >
            <Download size={18} />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full hover:bg-white/10 flex items-center justify-center cursor-pointer"
            title="Close"
          >
            <X size={20} />
          </button>
        </div>
      </header>
      <div
        className="flex-1 flex items-center justify-center p-4 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {type === 'video' ? (
          <AuthVideo
            src={url}
            posterSrc={thumbUrl}
            preload="auto"
            className="max-w-full max-h-full rounded-xl"
          />
        ) : (
          <AuthImage
            src={url}
            thumbSrc={thumbUrl}
            loading="eager"
            alt={name}
            className="max-w-full max-h-full object-contain rounded-xl"
          />
        )}
      </div>
    </div>
  );
}

/* 6. VIEW ONCE MODAL (BACKEND-ENFORCED SINGLE OPEN) */
export function ViewOnceModal({
  message,
  onClose,
  onOpened,
}: {
  message: ChatMessage;
  onClose: () => void;
  onOpened: (messageId: number) => void;
}) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [mimeType, setMimeType] = useState<string>('');

  useEffect(() => {
    let active = true;
    let createdUrl: string | null = null;

    async function openOnce() {
      try {
        const headers = new Headers();
        headers.set('X-Requested-With', 'XMLHttpRequest');
        const token = getAuthToken();
        if (token) headers.set('Authorization', `Bearer ${token}`);

        const res = await fetch(`/api/media/view-once/${message.id}`, {
          method: 'POST',
          headers,
          credentials: 'include',
        });

        if (!res.ok) {
          let errMsg = 'View Once media is no longer available.';
          try {
            const j = (await res.json()) as { error?: string };
            if (j.error) errMsg = j.error;
          } catch {
            // ignore
          }
          throw new Error(errMsg);
        }

        const ct = res.headers.get('Content-Type') || '';
        const blob = await res.blob();
        createdUrl = URL.createObjectURL(blob);
        if (active) {
          setMimeType(ct);
          setBlobUrl(createdUrl);
          onOpened(message.id);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Unable to open media.');
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    openOnce();

    return () => {
      active = false;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [message.id]);

  return (
    <div
      className="fixed inset-0 z-50 bg-black/95 flex flex-col select-none"
      onContextMenu={(e) => e.preventDefault()}
    >
      <header className="h-14 px-5 flex items-center justify-between border-b border-white/10 shrink-0">
        <div className="flex items-center gap-2.5">
          <span className="w-6 h-6 rounded-full border-2 border-dashed border-[#00A884] text-[#00A884] text-xs font-bold flex items-center justify-center">
            1
          </span>
          <div>
            <p className="text-sm font-semibold text-[#E9EDEF]">
              View Once · {message.senderName}
            </p>
            <p className="text-[11px] text-[#8696A0]">
              This media disappears permanently once you close it.
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="px-3.5 py-1.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] text-xs font-medium text-[#E9EDEF] flex items-center gap-1.5 cursor-pointer"
        >
          <X size={16} /> Close
        </button>
      </header>

      <div className="flex-1 flex items-center justify-center p-4 overflow-hidden">
        {loading ? (
          <div className="text-sm text-[#8696A0]">Opening View Once media...</div>
        ) : error ? (
          <div className="max-w-sm text-center p-6 rounded-2xl bg-[#202C33] border border-[#2A3942] space-y-3">
            <ShieldAlert size={32} className="text-amber-400 mx-auto" />
            <p className="text-sm font-medium text-[#E9EDEF]">{error}</p>
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-[#00A884] text-[#111B21] text-xs font-semibold cursor-pointer"
            >
              Return to chat
            </button>
          </div>
        ) : blobUrl ? (
          mimeType.startsWith('video/') || message.type === 'video' ? (
            <video
              src={blobUrl}
              controls
              controlsList="nodownload"
              autoPlay
              className="max-w-full max-h-full rounded-xl"
            />
          ) : (
            <img
              src={blobUrl}
              alt="View once"
              draggable={false}
              className="max-w-full max-h-full object-contain rounded-xl"
            />
          )
        ) : null}
      </div>

      <footer className="px-4 py-2 text-center text-[11px] text-[#8696A0] border-t border-white/10">
        Access is restricted to a single view on the server. Note that device screenshots or external recording cannot always be prevented.
      </footer>
    </div>
  );
}

/* 7. NEW CHANNEL MODAL (ADMIN ONLY) */
export function NewChannelModal({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (conv: ConversationSummary) => void;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isVerified, setIsVerified] = useState(true);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const avatarRef = useRef<HTMLInputElement>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Enter a channel name.');
      return;
    }
    setCreating(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('name', name.trim());
      fd.append('description', description.trim());
      fd.append('isVerified', String(isVerified));
      if (avatarFile) fd.append('avatar', avatarFile);

      const res = await apiFetch<{ conversation: ConversationSummary }>('/api/channels', {
        method: 'POST',
        body: fd,
      });
      onCreated(res.conversation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create channel.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-md bg-[#202C33] border border-[#2A3942] rounded-2xl shadow-2xl overflow-hidden flex flex-col"
      >
        <header className="px-5 py-4 border-b border-[#2A3942] flex items-center justify-between">
          <h2 className="font-display text-base font-bold text-[#E9EDEF] flex items-center gap-2">
            <Radio size={18} className="text-[#00A884]" />
            Create new channel
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            <X size={20} />
          </button>
        </header>

        <div className="p-5 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => avatarRef.current?.click()}
              className="w-14 h-14 rounded-full bg-[#111B21] border-2 border-dashed border-[#2A3942] hover:border-[#00A884] flex items-center justify-center overflow-hidden shrink-0 cursor-pointer"
            >
              {avatarPreview ? (
                <img src={avatarPreview} alt="Channel photo" className="w-full h-full object-cover" />
              ) : (
                <Camera size={20} className="text-[#8696A0]" />
              )}
            </button>
            <input
              ref={avatarRef}
              type="file"
              accept="image/*"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setAvatarFile(f);
                  setAvatarPreview(URL.createObjectURL(f));
                }
              }}
              className="hidden"
            />
            <div className="flex-1">
              <input
                type="text"
                required
                maxLength={80}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Channel name"
                className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
              />
            </div>
          </div>

          <textarea
            rows={3}
            maxLength={500}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what updates this channel shares (optional)"
            className="w-full px-3.5 py-2 bg-[#111B21] border border-[#2A3942] rounded-xl text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884] resize-none"
          />

          <label className="flex items-center justify-between p-3 rounded-xl bg-[#111B21] border border-[#2A3942] cursor-pointer">
            <div className="flex items-center gap-2 min-w-0">
              <VerifiedBadge size={16} />
              <div>
                <p className="text-sm text-[#E9EDEF]">Verified channel badge</p>
                <p className="text-[11px] text-[#8696A0]">
                  Display the official white verified check next to channel name
                </p>
              </div>
            </div>
            <input
              type="checkbox"
              checked={isVerified}
              onChange={(e) => setIsVerified(e.target.checked)}
              className="w-4 h-4 accent-[#00A884]"
            />
          </label>
        </div>

        <footer className="px-5 py-3.5 border-t border-[#2A3942] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl bg-[#111B21] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={creating || !name.trim()}
            className="px-4 py-2 rounded-xl bg-[#00A884] hover:bg-[#029475] disabled:opacity-50 text-[#111B21] text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
          >
            <Radio size={14} />
            {creating ? 'Creating...' : 'Create channel'}
          </button>
        </footer>
      </form>
    </div>
  );
}
