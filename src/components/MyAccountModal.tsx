import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  Bell,
  Camera,
  Check,
  ChevronRight,
  Eye,
  EyeOff,
  KeyRound,
  Lock,
  LogOut,
  Palette,
  Pencil,
  Radio,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  User as UserIcon,
  UserX,
  Users,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import {
  CHAT_WALLPAPERS,
  WALLPAPER_SECTIONS,
  getContrastTextColor,
  getWallpaperOption,
  type ChatWallpaperId,
  type ChatWallpaperSection,
  type SavedChatMode,
} from '../lib/wallpapers';
import type { AuthUser } from '../types';
import { UserAvatar, VerifiedBadge, useResolvedMediaUrl } from './ConogramLogo';
import { WallpaperEditorModal, type WallpaperEditorDraft } from './WallpaperEditorModal';

type AccountSubView =
  | 'menu'
  | 'profile'
  | 'privacy'
  | 'notifications'
  | 'wallpaper'
  | 'password'
  | 'chat-lock'
  | 'blocked'
  | 'admin';

interface AdminOverviewData {
  users: {
    id: number;
    uid: string;
    fullName: string;
    email: string;
    avatarUrl: string | null;
    about: string;
    isAdmin: boolean;
    isVerified: boolean;
    isOnline: boolean;
    createdAt: string;
  }[];
  groups: {
    id: number;
    conversationId: number;
    name: string;
    description: string;
    avatarUrl: string | null;
    isVerified: boolean;
    memberCount: number;
    createdAt: string;
  }[];
  channels: {
    id: number;
    conversationId: number;
    name: string;
    description: string;
    avatarUrl: string | null;
    isVerified: boolean;
    followerCount: number;
    createdAt: string;
  }[];
}

export function MyAccountModal({
  currentUser,
  onClose,
  onUserUpdated,
  onChatLockPasswordChanged,
  onAdminUpdated,
  onLogout,
}: {
  currentUser: AuthUser;
  onClose: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onChatLockPasswordChanged?: () => void;
  onAdminUpdated?: () => void;
  onLogout: () => void;
}) {
  const [view, setView] = useState<AccountSubView>('menu');
  const [fullName, setFullName] = useState(currentUser.fullName);
  const [about, setAbout] = useState(currentUser.about);
  const [privacyLastSeen, setPrivacyLastSeen] = useState(currentUser.privacyLastSeen);
  const [privacyProfilePhoto, setPrivacyProfilePhoto] = useState(
    currentUser.privacyProfilePhoto
  );
  const [privacyAbout, setPrivacyAbout] = useState(currentUser.privacyAbout);
  const [privacyReadReceipts, setPrivacyReadReceipts] = useState(
    currentUser.privacyReadReceipts
  );
  const [notificationsEnabled, setNotificationsEnabled] = useState(
    currentUser.notificationsEnabled
  );
  const [soundEnabled, setSoundEnabled] = useState(currentUser.soundEnabled);
  const [showMessagePreview, setShowMessagePreview] = useState(
    currentUser.showMessagePreview
  );
  const [selectedWallpaper, setSelectedWallpaper] = useState<ChatWallpaperId>(
    currentUser.chatWallpaper || 'doodle-dots'
  );
  const [wallpaperSection, setWallpaperSection] = useState<ChatWallpaperSection>(
    () => getWallpaperOption(currentUser.chatWallpaper)?.section || 'Nature'
  );
  const [editorDraft, setEditorDraft] = useState<WallpaperEditorDraft | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [prevChatLockPassword, setPrevChatLockPassword] = useState('');
  const [newChatLockPassword, setNewChatLockPassword] = useState('');
  const [confirmChatLockPassword, setConfirmChatLockPassword] = useState('');
  const [showPrevChatLock, setShowPrevChatLock] = useState(false);
  const [showNewChatLock, setShowNewChatLock] = useState(false);
  const [showConfirmChatLock, setShowConfirmChatLock] = useState(false);

  const [blockedList, setBlockedList] = useState<
    { id: number; fullName: string; avatarUrl: string | null; about: string }[]
  >([]);
  const [adminTab, setAdminTab] = useState<'users' | 'groups' | 'channels'>('users');
  const [adminSearch, setAdminSearch] = useState('');
  const [adminLoading, setAdminLoading] = useState(false);
  const [adminOverview, setAdminOverview] = useState<AdminOverviewData>({
    users: [],
    groups: [],
    channels: [],
  });
  const [editingUserId, setEditingUserId] = useState<number | null>(null);
  const [editingUserName, setEditingUserName] = useState('');
  const [confirmRemoveUserId, setConfirmRemoveUserId] = useState<number | null>(null);
  const [adminBusyKey, setAdminBusyKey] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const customWallpaperInputRef = useRef<HTMLInputElement>(null);
  const resolvedActiveCustomUrl = useResolvedMediaUrl(
    currentUser.chatWallpaper === 'custom' ? currentUser.chatWallpaperUrl : null
  );

  useEffect(() => {
    setSelectedWallpaper(currentUser.chatWallpaper || 'doodle-dots');
  }, [currentUser.chatWallpaper]);

  const loadAdminOverview = () => {
    if (!currentUser.isAdmin) return;
    setAdminLoading(true);
    apiFetch<AdminOverviewData>('/api/admin/overview')
      .then((res) => setAdminOverview(res))
      .catch((err) => {
        setFeedback({
          type: 'err',
          text: err instanceof Error ? err.message : 'Unable to load admin directory.',
        });
      })
      .finally(() => setAdminLoading(false));
  };

  useEffect(() => {
    if (view === 'blocked') {
      apiFetch<{
        blockedUsers: {
          id: number;
          fullName: string;
          avatarUrl: string | null;
          about: string;
        }[];
      }>('/api/users/me/blocked')
        .then((res) => setBlockedList(res.blockedUsers))
        .catch(() => {});
    } else if (view === 'admin' && currentUser.isAdmin) {
      loadAdminOverview();
    }
  }, [view, currentUser.isAdmin]);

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
      setFeedback({ type: 'ok', text: 'Saved successfully.' });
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

  const handleChangeChatLockPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (newChatLockPassword.length < 4) {
      setFeedback({
        type: 'err',
        text: 'New chat lock password must be at least 4 characters long.',
      });
      return;
    }
    if (newChatLockPassword !== confirmChatLockPassword) {
      setFeedback({ type: 'err', text: 'New chat lock passwords do not match.' });
      return;
    }

    setSaving(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        hasChatLockPassword: boolean;
        message: string;
      }>('/api/auth/change-chat-lock-password', {
        method: 'POST',
        body: JSON.stringify({
          previousPassword: prevChatLockPassword,
          newPassword: newChatLockPassword,
          confirmPassword: confirmChatLockPassword,
        }),
      });
      setPrevChatLockPassword('');
      setNewChatLockPassword('');
      setConfirmChatLockPassword('');
      onUserUpdated({
        ...currentUser,
        hasChatLockPassword: res.hasChatLockPassword,
      });
      onChatLockPasswordChanged?.();
      setFeedback({ type: 'ok', text: res.message });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update chat lock password.',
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

  const handleToggleUserBadge = async (userId: number, currentVal: boolean) => {
    const key = `user-${userId}`;
    setAdminBusyKey(key);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${userId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ isVerified: !currentVal }),
      });
      setAdminOverview((prev) => ({
        ...prev,
        users: prev.users.map((u) =>
          u.id === userId ? { ...u, isVerified: !currentVal } : u
        ),
      }));
      onAdminUpdated?.();
      setFeedback({
        type: 'ok',
        text: !currentVal ? 'Verified badge granted.' : 'Verified badge removed.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update badge.',
      });
    } finally {
      setAdminBusyKey(null);
    }
  };

  const handleToggleGroupBadge = async (conversationId: number, currentVal: boolean) => {
    const key = `group-${conversationId}`;
    setAdminBusyKey(key);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/groups/${conversationId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ isVerified: !currentVal }),
      });
      setAdminOverview((prev) => ({
        ...prev,
        groups: prev.groups.map((g) =>
          g.conversationId === conversationId ? { ...g, isVerified: !currentVal } : g
        ),
      }));
      onAdminUpdated?.();
      setFeedback({
        type: 'ok',
        text: !currentVal ? 'Group verified badge granted.' : 'Group verified badge removed.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update group badge.',
      });
    } finally {
      setAdminBusyKey(null);
    }
  };

  const handleToggleChannelBadge = async (conversationId: number, currentVal: boolean) => {
    const key = `channel-${conversationId}`;
    setAdminBusyKey(key);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/channels/${conversationId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ isVerified: !currentVal }),
      });
      setAdminOverview((prev) => ({
        ...prev,
        channels: prev.channels.map((c) =>
          c.conversationId === conversationId ? { ...c, isVerified: !currentVal } : c
        ),
      }));
      onAdminUpdated?.();
      setFeedback({
        type: 'ok',
        text: !currentVal
          ? 'Channel verified badge granted.'
          : 'Channel verified badge removed.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to update channel badge.',
      });
    } finally {
      setAdminBusyKey(null);
    }
  };

  const handleAdminRenameUser = async (userId: number) => {
    const clean = editingUserName.trim();
    if (clean.length < 2) {
      setFeedback({ type: 'err', text: 'Name must be at least 2 characters.' });
      return;
    }
    setAdminBusyKey(`rename-${userId}`);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${userId}/moderate`, {
        method: 'POST',
        body: JSON.stringify({ action: 'change_name', newName: clean }),
      });
      setAdminOverview((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? { ...u, fullName: clean } : u)),
      }));
      setEditingUserId(null);
      setEditingUserName('');
      onAdminUpdated?.();
      setFeedback({ type: 'ok', text: 'User name changed and notice sent in chat.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to change user name.',
      });
    } finally {
      setAdminBusyKey(null);
    }
  };

  const handleAdminRemoveUserAvatar = async (userId: number) => {
    setAdminBusyKey(`avatar-${userId}`);
    setFeedback(null);
    try {
      await apiFetch(`/api/admin/users/${userId}/moderate`, {
        method: 'POST',
        body: JSON.stringify({ action: 'remove_avatar' }),
      });
      setAdminOverview((prev) => ({
        ...prev,
        users: prev.users.map((u) => (u.id === userId ? { ...u, avatarUrl: null } : u)),
      }));
      setConfirmRemoveUserId(null);
      onAdminUpdated?.();
      setFeedback({ type: 'ok', text: 'Profile photo removed and notice sent in chat.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to remove profile photo.',
      });
    } finally {
      setAdminBusyKey(null);
    }
  };

  const handleApplySavedMode = async (mode: SavedChatMode) => {
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>('/api/users/me', {
        method: 'PATCH',
        body: JSON.stringify({
          chatWallpaper: mode.wallpaper,
          chatWallpaperUrl: mode.wallpaperUrl,
          chatWallpaperOpacity: mode.opacity,
          chatBubbleColor: mode.bubbleColor,
          chatThemeMode: mode.name,
          saveAsMode: false,
        }),
      });
      onUserUpdated(res.user);
      setSelectedWallpaper(res.user.chatWallpaper);
      setFeedback({ type: 'ok', text: `Switched to "${mode.name}".` });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to switch mode.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteSavedMode = async (modeId: string) => {
    if (saving) return;
    setSaving(true);
    setFeedback(null);
    try {
      const res = await apiFetch<{ user: AuthUser }>(
        `/api/users/me/wallpaper-modes/${encodeURIComponent(modeId)}`,
        { method: 'DELETE' }
      );
      onUserUpdated(res.user);
      setFeedback({ type: 'ok', text: 'Saved mode removed.' });
    } catch (err) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Unable to delete mode.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleCustomWallpaperPicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setFeedback({ type: 'err', text: 'Please select a valid image file.' });
      return;
    }
    const localPreviewUrl = URL.createObjectURL(file);
    setFeedback(null);
    setEditorDraft({
      wallpaper: 'custom',
      wallpaperUrl: null,
      pendingFile: file,
      localPreviewUrl,
      defaultName: 'Custom Upload',
      initialOpacity: 55,
      initialBubbleColor: currentUser.chatBubbleColor || '#005C4B',
      initialModeName: 'My Custom Mode',
    });
  };

  const openEditorForCurrent = () => {
    const currentOpt = getWallpaperOption(currentUser.chatWallpaper);
    setEditorDraft({
      wallpaper: currentUser.chatWallpaper || 'doodle-dots',
      wallpaperUrl: currentUser.chatWallpaperUrl || null,
      defaultName:
        currentUser.chatWallpaper === 'custom'
          ? 'Custom Photo'
          : currentOpt?.name || 'Conogram Dots',
      initialOpacity: currentUser.chatWallpaperOpacity ?? 45,
      initialBubbleColor: currentUser.chatBubbleColor || '#005C4B',
      initialModeName: currentUser.chatThemeMode || 'Conogram Default',
    });
  };

  const viewTitle: Record<AccountSubView, string> = {
    menu: 'My account',
    profile: 'Profile Name Change and About',
    privacy: 'Privacy',
    notifications: 'Notifications',
    wallpaper: 'Chat background & Modes',
    password: 'Password',
    'chat-lock': 'Chat lock password',
    blocked: 'Blocked users',
    admin: 'Admin & Badges',
  };

  const activeBuiltinOption = getWallpaperOption(selectedWallpaper);
  const activeWallpaperLabel =
    selectedWallpaper === 'custom'
      ? 'Custom Photo'
      : activeBuiltinOption?.name || 'Conogram Dots';
  const savedModes = currentUser.savedChatModes || [];
  const sectionWallpapers = CHAT_WALLPAPERS.filter(
    (w) => w.section === wallpaperSection
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4">
      <div className="w-full h-full sm:h-auto sm:max-h-[88vh] sm:max-w-md bg-[#111B21] border-0 sm:border border-[#2A3942] sm:rounded-2xl shadow-2xl overflow-hidden flex flex-col">
        {/* Header */}
        <header className="h-[60px] px-4 bg-[#202C33] border-b border-[#2A3942] flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            {view !== 'menu' && (
              <button
                type="button"
                onClick={() => {
                  setFeedback(null);
                  setView('menu');
                }}
                aria-label="Back to My account"
                className="w-9 h-9 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] cursor-pointer shrink-0"
              >
                <ArrowLeft size={20} />
              </button>
            )}
            <h2 className="font-display text-base font-bold text-[#E9EDEF] truncate">
              {viewTitle[view]}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close My account"
            className="w-9 h-9 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] cursor-pointer shrink-0"
          >
            <X size={20} />
          </button>
        </header>

        <div className="flex-1 overflow-y-auto">
          {feedback && (
            <div
              className={`mx-4 mt-4 p-3 rounded-xl text-xs ${
                feedback.type === 'ok'
                  ? 'bg-[#00A884]/15 border border-[#00A884]/40 text-[#E9EDEF]'
                  : 'bg-red-500/10 border border-red-500/30 text-red-300'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {view === 'menu' && (
            <div>
              {/* Centered Profile Header (Image 3 style in Conogram dark colors) */}
              <div className="px-6 pt-7 pb-6 bg-gradient-to-b from-[#202C33]/80 to-[#111B21] flex flex-col items-center text-center border-b border-[#2A3942]/70">
                <div className="relative mb-3">
                  <UserAvatar
                    src={currentUser.avatarUrl}
                    name={currentUser.fullName}
                    size={92}
                  />
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    title="Change profile photo"
                    aria-label="Change profile photo"
                    className="absolute bottom-0 right-0 w-8 h-8 rounded-full bg-[#00A884] hover:bg-[#029475] text-[#111B21] flex items-center justify-center shadow-lg cursor-pointer"
                  >
                    <Camera size={15} />
                  </button>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={handleAvatarUpload}
                    className="hidden"
                  />
                </div>
                <div className="flex items-center justify-center gap-1.5">
                  <h3 className="font-display text-xl font-bold text-[#E9EDEF]">
                    {currentUser.fullName}
                  </h3>
                  {currentUser.isVerified && <VerifiedBadge size={17} />}
                </div>
                <p className="text-xs text-[#8696A0] mt-0.5">{currentUser.email}</p>
              </div>

              {/* Strictly the 6 requested options */}
              <div className="py-2 divide-y divide-[#202C33]">
                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setView('profile');
                  }}
                  className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#202C33]/70 transition-colors text-left cursor-pointer"
                >
                  <UserIcon size={20} className="text-[#8696A0] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-[#E9EDEF]">
                      Profile Name Change and About
                    </p>
                    <p className="text-xs text-[#8696A0] truncate mt-0.5">
                      {currentUser.fullName} · {currentUser.about}
                    </p>
                  </div>
                  <ChevronRight size={17} className="text-[#8696A0] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setView('privacy');
                  }}
                  className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#202C33]/70 transition-colors text-left cursor-pointer"
                >
                  <Shield size={20} className="text-[#8696A0] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-[#E9EDEF]">Privacy</p>
                    <p className="text-xs text-[#8696A0] truncate mt-0.5">
                      Last seen, profile photo, about, read receipts
                    </p>
                  </div>
                  <ChevronRight size={17} className="text-[#8696A0] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setView('notifications');
                  }}
                  className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#202C33]/70 transition-colors text-left cursor-pointer"
                >
                  <Bell size={20} className="text-[#8696A0] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-[#E9EDEF]">Notifications</p>
                    <p className="text-xs text-[#8696A0] truncate mt-0.5">
                      Message alerts, sounds, previews
                    </p>
                  </div>
                  <ChevronRight size={17} className="text-[#8696A0] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setView('wallpaper');
                  }}
                  className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#202C33]/70 transition-colors text-left cursor-pointer"
                >
                  <Palette size={20} className="text-[#8696A0] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-[#E9EDEF]">Chat background</p>
                    <p className="text-xs text-[#8696A0] truncate mt-0.5">
                      {currentUser.chatThemeMode || activeWallpaperLabel} ·{' '}
                      {currentUser.chatWallpaperOpacity ?? 45}%
                    </p>
                  </div>
                  <ChevronRight size={17} className="text-[#8696A0] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setView('password');
                  }}
                  className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#202C33]/70 transition-colors text-left cursor-pointer"
                >
                  <Lock size={20} className="text-[#8696A0] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-[#E9EDEF]">Password</p>
                    <p className="text-xs text-[#8696A0] truncate mt-0.5">
                      Update your account password
                    </p>
                  </div>
                  <ChevronRight size={17} className="text-[#8696A0] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setPrevChatLockPassword('');
                    setNewChatLockPassword('');
                    setConfirmChatLockPassword('');
                    setView('chat-lock');
                  }}
                  className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#202C33]/70 transition-colors text-left cursor-pointer"
                >
                  <KeyRound size={20} className="text-[#8696A0] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-[#E9EDEF]">
                      Chat lock password
                    </p>
                    <p className="text-xs text-[#8696A0] truncate mt-0.5">
                      {currentUser.hasChatLockPassword
                        ? 'Change password used for all locked chats'
                        : 'Set a password for locked chats'}
                    </p>
                  </div>
                  <ChevronRight size={17} className="text-[#8696A0] shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setFeedback(null);
                    setView('blocked');
                  }}
                  className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#202C33]/70 transition-colors text-left cursor-pointer"
                >
                  <Ban size={20} className="text-[#8696A0] shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-[#E9EDEF]">Blocked users</p>
                    <p className="text-xs text-[#8696A0] truncate mt-0.5">
                      Manage blocked contacts
                    </p>
                  </div>
                  <ChevronRight size={17} className="text-[#8696A0] shrink-0" />
                </button>

                {currentUser.isAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setFeedback(null);
                      setAdminSearch('');
                      setView('admin');
                    }}
                    className="w-full px-5 py-4 flex items-center gap-4 hover:bg-[#202C33]/70 transition-colors text-left cursor-pointer"
                  >
                    <BadgeCheck size={20} className="text-[#00A884] shrink-0" />
                    <div className="flex-1 min-w-0">
                      <p className="text-[15px] font-medium text-[#E9EDEF]">
                        Admin &amp; Badges
                      </p>
                      <p className="text-xs text-[#8696A0] truncate mt-0.5">
                        Manage verified badges, user names, and profile photos
                      </p>
                    </div>
                    <ChevronRight size={17} className="text-[#8696A0] shrink-0" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={onLogout}
                  className="w-full px-5 py-4 flex items-center gap-4 hover:bg-red-500/10 transition-colors text-left cursor-pointer"
                >
                  <LogOut size={20} className="text-red-400 shrink-0" />
                  <div className="flex-1 min-w-0">
                    <p className="text-[15px] font-medium text-red-400">Log out</p>
                    <p className="text-xs text-red-400/70 truncate mt-0.5">
                      Sign out of Conogram on this device
                    </p>
                  </div>
                </button>
              </div>

              <div className="px-5 py-3.5 text-center border-t border-[#202C33]">
                <p className="text-xs text-[#8696A0] leading-relaxed">
                  Want APK ? Mail to{' '}
                  <a
                    href="mailto:conocedor786@gmail.com"
                    className="text-[#00A884] hover:underline font-medium"
                  >
                    conocedor786@gmail.com
                  </a>{' '}
                  or{' '}
                  <a
                    href="mailto:mnafih073@gmail.com"
                    className="text-[#00A884] hover:underline font-medium"
                  >
                    mnafih073@gmail.com
                  </a>
                </p>
              </div>
            </div>
          )}

          {view === 'profile' && (
            <form onSubmit={handleSaveSettings} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                  Profile name
                </label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1.5">
                  About
                </label>
                <textarea
                  rows={3}
                  maxLength={160}
                  value={about}
                  onChange={(e) => setAbout(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884] resize-none"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-sm font-semibold cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save changes'}
              </button>
            </form>
          )}

          {view === 'privacy' && (
            <form onSubmit={handleSaveSettings} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  Last seen &amp; online visibility
                </label>
                <select
                  value={privacyLastSeen}
                  onChange={(e) =>
                    setPrivacyLastSeen(e.target.value as AuthUser['privacyLastSeen'])
                  }
                  className="w-full px-3 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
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
                    setPrivacyProfilePhoto(
                      e.target.value as AuthUser['privacyProfilePhoto']
                    )
                  }
                  className="w-full px-3 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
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
                  className="w-full px-3 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
                >
                  <option value="everyone">Everyone</option>
                  <option value="contacts">My chats</option>
                  <option value="nobody">Nobody</option>
                </select>
              </div>

              <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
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
                className="w-full py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-sm font-semibold cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save privacy'}
              </button>
            </form>
          )}

          {view === 'notifications' && (
            <form onSubmit={handleSaveSettings} className="p-5 space-y-3">
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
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
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
                <div>
                  <p className="text-sm text-[#E9EDEF]">Message sounds</p>
                  <p className="text-xs text-[#8696A0]">
                    Play a subtle chime for incoming messages
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={soundEnabled}
                  onChange={(e) => setSoundEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#00A884]"
                />
              </label>
              <label className="flex items-center justify-between p-3.5 rounded-xl bg-[#202C33] border border-[#2A3942] cursor-pointer">
                <div>
                  <p className="text-sm text-[#E9EDEF]">Show message previews</p>
                  <p className="text-xs text-[#8696A0]">
                    Include message snippet in notifications
                  </p>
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
                className="w-full py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-sm font-semibold cursor-pointer mt-2"
              >
                {saving ? 'Saving...' : 'Save notification settings'}
              </button>
            </form>
          )}

          {view === 'wallpaper' && (
            <div className="p-4 sm:p-5 space-y-4">
              <input
                ref={customWallpaperInputRef}
                type="file"
                accept="image/*"
                onChange={handleCustomWallpaperPicked}
                className="hidden"
              />

              {/* Active Mode Summary + Custom Upload CTA */}
              <div className="p-3.5 rounded-2xl bg-[#202C33] border border-[#2A3942] space-y-3">
                <div className="flex items-center gap-3">
                  <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-[#0B141A] border border-[#2A3942] shrink-0">
                    {currentUser.chatWallpaper === 'custom' && resolvedActiveCustomUrl ? (
                      <div
                        className="absolute inset-0 bg-cover bg-center"
                        style={{
                          backgroundImage: `url("${resolvedActiveCustomUrl}")`,
                          opacity: (currentUser.chatWallpaperOpacity ?? 45) / 100,
                        }}
                      />
                    ) : activeBuiltinOption?.kind === 'image' ? (
                      <div
                        className="absolute inset-0 bg-cover bg-center"
                        style={{
                          backgroundImage: `url("${activeBuiltinOption.imageUrl}")`,
                          opacity: (currentUser.chatWallpaperOpacity ?? 45) / 100,
                        }}
                      />
                    ) : (
                      <div
                        className={`absolute inset-0 ${activeBuiltinOption?.className || 'chat-wallpaper-doodle-dots'}`}
                        style={{
                          opacity: (currentUser.chatWallpaperOpacity ?? 45) / 100,
                        }}
                      />
                    )}
                    <span
                      className="absolute bottom-1.5 right-1.5 w-4 h-4 rounded-full border border-white/60 shadow-xs"
                      style={{ backgroundColor: currentUser.chatBubbleColor || '#005C4B' }}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wider text-[#00A884] flex items-center gap-1">
                      <Sparkles size={11} /> Active Mode
                    </p>
                    <p className="text-sm font-bold text-[#E9EDEF] truncate mt-0.5">
                      {currentUser.chatThemeMode || 'Conogram Default'}
                    </p>
                    <p className="text-[11px] text-[#8696A0] truncate">
                      {activeWallpaperLabel} · {currentUser.chatWallpaperOpacity ?? 45}% opacity
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={openEditorForCurrent}
                    className="py-2 px-3 rounded-xl bg-[#111B21] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-medium text-[#E9EDEF] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <SlidersHorizontal size={14} className="text-[#00A884]" />
                    Edit Current
                  </button>
                  <button
                    type="button"
                    onClick={() => customWallpaperInputRef.current?.click()}
                    className="py-2 px-3 rounded-xl bg-[#00A884] hover:bg-[#029475] text-xs font-semibold text-[#111B21] flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Upload size={14} />
                    Upload Photo
                  </button>
                </div>
              </div>

              {/* Saved Modes */}
              {savedModes.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8696A0]">
                    Saved Modes
                  </p>
                  <div className="space-y-1.5">
                    {savedModes.map((mode) => {
                      const isCurrentMode =
                        currentUser.chatThemeMode === mode.name &&
                        currentUser.chatWallpaper === mode.wallpaper &&
                        currentUser.chatWallpaperOpacity === mode.opacity &&
                        currentUser.chatBubbleColor.toLowerCase() ===
                          mode.bubbleColor.toLowerCase();

                      return (
                        <div
                          key={mode.id}
                          className={`p-2.5 rounded-xl border flex items-center gap-2.5 transition-colors ${
                            isCurrentMode
                              ? 'bg-[#202C33] border-[#00A884]'
                              : 'bg-[#182229] border-[#2A3942] hover:border-[#8696A0]/60'
                          }`}
                        >
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleApplySavedMode(mode)}
                            className="flex-1 min-w-0 flex items-center gap-2.5 text-left cursor-pointer"
                          >
                            <span
                              className="w-6 h-6 rounded-full border border-white/40 shrink-0 flex items-center justify-center"
                              style={{ backgroundColor: mode.bubbleColor }}
                            >
                              {isCurrentMode && (
                                <Check
                                  size={12}
                                  strokeWidth={3}
                                  style={{ color: getContrastTextColor(mode.bubbleColor) }}
                                />
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                                {mode.name}
                              </p>
                              <p className="text-[10px] text-[#8696A0] truncate">
                                {mode.wallpaper === 'custom'
                                  ? 'Custom photo'
                                  : getWallpaperOption(mode.wallpaper)?.name || mode.wallpaper}{' '}
                                · {mode.opacity}%
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setEditorDraft({
                                wallpaper: mode.wallpaper,
                                wallpaperUrl: mode.wallpaperUrl,
                                defaultName:
                                  mode.wallpaper === 'custom'
                                    ? 'Custom Photo'
                                    : getWallpaperOption(mode.wallpaper)?.name || mode.name,
                                initialOpacity: mode.opacity,
                                initialBubbleColor: mode.bubbleColor,
                                initialModeName: mode.name,
                              })
                            }
                            aria-label={`Edit ${mode.name}`}
                            className="p-1.5 rounded-lg text-[#8696A0] hover:text-[#E9EDEF] hover:bg-[#2A3942] cursor-pointer"
                          >
                            <Pencil size={13} />
                          </button>
                          <button
                            type="button"
                            disabled={saving}
                            onClick={() => handleDeleteSavedMode(mode.id)}
                            aria-label={`Delete ${mode.name}`}
                            className="p-1.5 rounded-lg text-[#8696A0] hover:text-red-400 hover:bg-red-500/10 cursor-pointer"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Wallpaper Section Tabs */}
              <div className="space-y-2.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-[#8696A0]">
                  Wallpapers — tap any to preview &amp; customize
                </p>
                <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                  {WALLPAPER_SECTIONS.map((sec) => {
                    const active = wallpaperSection === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => setWallpaperSection(sec)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer shrink-0 ${
                          active
                            ? 'bg-[#00A884] text-[#111B21]'
                            : 'bg-[#202C33] text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF]'
                        }`}
                      >
                        {sec}
                      </button>
                    );
                  })}
                </div>

                {/* Wallpapers Grid */}
                <div className="grid grid-cols-2 gap-3">
                  {sectionWallpapers.map((item) => {
                    const isActive = selectedWallpaper === item.id;
                    const bubbleHex = isActive
                      ? currentUser.chatBubbleColor || item.defaultBubbleColor
                      : item.defaultBubbleColor;
                    const bubbleTextHex = getContrastTextColor(bubbleHex);

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() =>
                          setEditorDraft({
                            wallpaper: item.id,
                            wallpaperUrl: null,
                            defaultName: item.name,
                            initialOpacity: isActive
                              ? currentUser.chatWallpaperOpacity ?? 55
                              : item.kind === 'image'
                              ? 55
                              : 100,
                            initialBubbleColor: isActive
                              ? currentUser.chatBubbleColor || item.defaultBubbleColor
                              : item.defaultBubbleColor,
                            initialModeName: isActive
                              ? currentUser.chatThemeMode || `${item.name} Mode`
                              : `${item.name} Mode`,
                          })
                        }
                        aria-pressed={isActive}
                        className={`group rounded-2xl overflow-hidden border text-left transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-[#00A884] ${
                          isActive
                            ? 'border-[#00A884] bg-[#202C33]'
                            : 'border-[#2A3942] bg-[#182229] hover:border-[#8696A0]/60'
                        }`}
                      >
                        <div className="relative h-28 w-full bg-[#0B141A] p-2.5 flex flex-col justify-between border-b border-[#2A3942]/60 overflow-hidden">
                          {item.kind === 'image' && item.imageUrl ? (
                            <img
                              src={item.imageUrl}
                              alt={item.name}
                              loading="lazy"
                              className="absolute inset-0 w-full h-full object-cover opacity-75 group-hover:scale-105 transition-transform duration-300"
                            />
                          ) : (
                            <div
                              className={`absolute inset-0 ${item.className || 'chat-wallpaper-doodle-dots'}`}
                            />
                          )}

                          {isActive && (
                            <span className="relative z-10 self-end w-5 h-5 rounded-full bg-[#00A884] text-[#111B21] flex items-center justify-center shadow-sm">
                              <Check size={12} strokeWidth={3} />
                            </span>
                          )}

                          <div className="relative z-10 mt-auto space-y-1">
                            <div className="self-start max-w-[78%] px-2 py-0.5 rounded-lg rounded-tl-xs bg-[#202C33]/90 text-[9px] text-[#E9EDEF] truncate">
                              Preview
                            </div>
                            <div
                              className="ml-auto max-w-[75%] px-2 py-0.5 rounded-lg rounded-tr-xs text-[9px] truncate"
                              style={{
                                backgroundColor: bubbleHex,
                                color: bubbleTextHex,
                              }}
                            >
                              Customize
                            </div>
                          </div>
                        </div>
                        <div className="px-3 py-2">
                          <p className="text-xs font-semibold text-[#E9EDEF] truncate">
                            {item.name}
                          </p>
                          <p className="text-[10.5px] text-[#8696A0] truncate mt-0.5">
                            {item.description}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {view === 'password' && (
            <form onSubmit={handleChangePassword} className="p-5 space-y-3.5">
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
                    className="w-full px-3.5 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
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
                  className="w-full px-3.5 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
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
                  className="w-full px-3.5 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF]"
                />
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-sm font-semibold cursor-pointer"
              >
                {saving ? 'Updating...' : 'Update password'}
              </button>
            </form>
          )}

          {view === 'chat-lock' && (
            <form onSubmit={handleChangeChatLockPassword} className="p-5 space-y-3.5">
              <p className="text-xs text-[#8696A0] leading-relaxed">
                {currentUser.hasChatLockPassword
                  ? 'Enter your previous chat lock password to set a new password. This password protects all your locked chats.'
                  : 'Create a password (minimum 4 characters) to lock and unlock private or group chats.'}
              </p>

              {currentUser.hasChatLockPassword && (
                <div>
                  <label className="block text-xs font-medium text-[#8696A0] mb-1">
                    Previous chat lock password
                  </label>
                  <div className="relative">
                    <input
                      type={showPrevChatLock ? 'text' : 'password'}
                      required
                      value={prevChatLockPassword}
                      onChange={(e) => setPrevChatLockPassword(e.target.value)}
                      placeholder="Enter previous chat lock password"
                      className="w-full pl-3.5 pr-10 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPrevChatLock((v) => !v)}
                      aria-label={
                        showPrevChatLock
                          ? 'Hide previous chat lock password'
                          : 'Show previous chat lock password'
                      }
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                    >
                      {showPrevChatLock ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  New chat lock password
                </label>
                <div className="relative">
                  <input
                    type={showNewChatLock ? 'text' : 'password'}
                    required
                    minLength={4}
                    value={newChatLockPassword}
                    onChange={(e) => setNewChatLockPassword(e.target.value)}
                    placeholder="At least 4 characters"
                    className="w-full pl-3.5 pr-10 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewChatLock((v) => !v)}
                    aria-label={
                      showNewChatLock
                        ? 'Hide new chat lock password'
                        : 'Show new chat lock password'
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                  >
                    {showNewChatLock ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-[#8696A0] mb-1">
                  Confirm new chat lock password
                </label>
                <div className="relative">
                  <input
                    type={showConfirmChatLock ? 'text' : 'password'}
                    required
                    minLength={4}
                    value={confirmChatLockPassword}
                    onChange={(e) => setConfirmChatLockPassword(e.target.value)}
                    placeholder="Re-enter new chat lock password"
                    className="w-full pl-3.5 pr-10 py-2.5 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                  />
                  <button
                    type="button"
                    onClick={() => setShowConfirmChatLock((v) => !v)}
                    aria-label={
                      showConfirmChatLock
                        ? 'Hide confirm chat lock password'
                        : 'Show confirm chat lock password'
                    }
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                  >
                    {showConfirmChatLock ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-xl bg-[#00A884] hover:bg-[#029475] text-[#111B21] text-sm font-semibold cursor-pointer"
              >
                {saving
                  ? 'Updating...'
                  : currentUser.hasChatLockPassword
                  ? 'Change chat lock password'
                  : 'Set chat lock password'}
              </button>
            </form>
          )}

          {view === 'blocked' && (
            <div className="p-5 space-y-2">
              {blockedList.length === 0 ? (
                <p className="text-xs text-[#8696A0] py-6 text-center">
                  You have not blocked any users.
                </p>
              ) : (
                blockedList.map((u) => (
                  <div
                    key={u.id}
                    className="p-3 rounded-xl bg-[#202C33] border border-[#2A3942] flex items-center justify-between gap-3"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <UserAvatar src={u.avatarUrl} name={u.fullName} size={38} />
                      <div className="min-w-0">
                        <p className="text-sm text-[#E9EDEF] truncate">{u.fullName}</p>
                        <p className="text-xs text-[#8696A0] truncate">{u.about}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleUnblock(u.id)}
                      className="px-3 py-1.5 rounded-lg bg-[#111B21] hover:bg-[#2A3942] text-xs font-medium text-[#00A884] cursor-pointer shrink-0"
                    >
                      Unblock
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {view === 'admin' && currentUser.isAdmin && (() => {
            const q = adminSearch.trim().toLowerCase();
            const filteredUsers = q
              ? adminOverview.users.filter(
                  (u) =>
                    u.fullName.toLowerCase().includes(q) ||
                    u.email.toLowerCase().includes(q)
                )
              : adminOverview.users;
            const filteredGroups = q
              ? adminOverview.groups.filter((g) => g.name.toLowerCase().includes(q))
              : adminOverview.groups;
            const filteredChannels = q
              ? adminOverview.channels.filter((c) => c.name.toLowerCase().includes(q))
              : adminOverview.channels;

            return (
              <div className="p-4 space-y-3.5">
                <div className="grid grid-cols-3 gap-1.5 bg-[#202C33] p-1 rounded-xl border border-[#2A3942]">
                  {(
                    [
                      { id: 'users', label: `Users (${adminOverview.users.length})`, icon: UserIcon },
                      { id: 'groups', label: `Groups (${adminOverview.groups.length})`, icon: Users },
                      { id: 'channels', label: `Channels (${adminOverview.channels.length})`, icon: Radio },
                    ] as const
                  ).map((t) => {
                    const Icon = t.icon;
                    const active = adminTab === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setAdminTab(t.id)}
                        className={`py-2 px-2 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#00A884] text-[#111B21]'
                            : 'text-[#AEBAC1] hover:text-[#E9EDEF]'
                        }`}
                      >
                        <Icon size={13} />
                        <span className="truncate">{t.label}</span>
                      </button>
                    );
                  })}
                </div>

                <div className="relative">
                  <Search
                    size={15}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[#8696A0]"
                  />
                  <input
                    type="text"
                    value={adminSearch}
                    onChange={(e) => setAdminSearch(e.target.value)}
                    placeholder={`Search ${adminTab}...`}
                    className="w-full pl-9 pr-3 py-2 bg-[#202C33] border border-[#2A3942] rounded-xl text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none focus:border-[#00A884]"
                  />
                </div>

                {adminLoading ? (
                  <p className="text-xs text-[#8696A0] text-center py-6">
                    Loading directory...
                  </p>
                ) : adminTab === 'users' ? (
                  filteredUsers.length === 0 ? (
                    <p className="text-xs text-[#8696A0] text-center py-6">No users found.</p>
                  ) : (
                    <div className="space-y-2.5">
                      {filteredUsers.map((u) => (
                        <div
                          key={u.id}
                          className="p-3 rounded-xl bg-[#202C33] border border-[#2A3942] space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2.5">
                            <div className="flex items-center gap-2.5 min-w-0">
                              <UserAvatar src={u.avatarUrl} name={u.fullName} size={38} />
                              <div className="min-w-0">
                                <div className="flex items-center gap-1.5 min-w-0">
                                  <p className="text-sm font-medium text-[#E9EDEF] truncate">
                                    {u.fullName}
                                  </p>
                                  {u.isVerified && <VerifiedBadge size={13} />}
                                </div>
                                <p className="text-[11px] text-[#8696A0] truncate">{u.email}</p>
                              </div>
                            </div>
                            <button
                              type="button"
                              disabled={adminBusyKey === `user-${u.id}`}
                              onClick={() => handleToggleUserBadge(u.id, u.isVerified)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                                u.isVerified
                                  ? 'bg-[#00A884]/20 text-[#00A884] border border-[#00A884]/40 hover:bg-[#00A884]/30'
                                  : 'bg-[#111B21] text-[#AEBAC1] border border-[#2A3942] hover:text-[#E9EDEF]'
                              }`}
                            >
                              {u.isVerified ? 'Remove badge' : 'Give badge'}
                            </button>
                          </div>

                          {editingUserId === u.id ? (
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="text"
                                value={editingUserName}
                                onChange={(e) => setEditingUserName(e.target.value)}
                                placeholder="New real name"
                                className="flex-1 px-2.5 py-1.5 bg-[#111B21] border border-[#2A3942] rounded-lg text-xs text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                              />
                              <button
                                type="button"
                                disabled={adminBusyKey === `rename-${u.id}`}
                                onClick={() => handleAdminRenameUser(u.id)}
                                className="px-2.5 py-1.5 rounded-lg bg-[#00A884] text-[#111B21] text-[11px] font-semibold cursor-pointer"
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUserId(null)}
                                className="px-2 py-1.5 rounded-lg bg-[#111B21] text-[#8696A0] text-[11px] cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : confirmRemoveUserId === u.id ? (
                            <div className="p-2 rounded-lg bg-red-500/10 border border-red-500/30 flex items-center justify-between gap-2">
                              <span className="text-[11px] text-red-200">
                                Remove photo &amp; message user?
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => setConfirmRemoveUserId(null)}
                                  className="px-2 py-1 rounded bg-[#111B21] text-[11px] text-[#8696A0] cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={adminBusyKey === `avatar-${u.id}`}
                                  onClick={() => handleAdminRemoveUserAvatar(u.id)}
                                  className="px-2.5 py-1 rounded bg-red-500/25 text-red-200 text-[11px] font-semibold cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          ) : (
                            <div className="flex items-center gap-2 pt-0.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setConfirmRemoveUserId(null);
                                  setEditingUserId(u.id);
                                  setEditingUserName(u.fullName);
                                }}
                                className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#111B21] hover:bg-[#2A3942] text-[11px] font-medium text-[#E9EDEF] flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <Pencil size={12} />
                                Rename user
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingUserId(null);
                                  setConfirmRemoveUserId(u.id);
                                }}
                                className="flex-1 py-1.5 px-2.5 rounded-lg bg-[#111B21] hover:bg-red-500/10 text-[11px] font-medium text-red-300 flex items-center justify-center gap-1.5 cursor-pointer"
                              >
                                <UserX size={12} />
                                Remove photo
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )
                ) : adminTab === 'groups' ? (
                  filteredGroups.length === 0 ? (
                    <p className="text-xs text-[#8696A0] text-center py-6">No groups found.</p>
                  ) : (
                    <div className="space-y-2">
                      {filteredGroups.map((g) => (
                        <div
                          key={g.id}
                          className="p-3 rounded-xl bg-[#202C33] border border-[#2A3942] flex items-center justify-between gap-2.5"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <UserAvatar src={g.avatarUrl} name={g.name} size={38} isGroup />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <p className="text-sm font-medium text-[#E9EDEF] truncate">
                                  {g.name}
                                </p>
                                {g.isVerified && <VerifiedBadge size={13} />}
                              </div>
                              <p className="text-[11px] text-[#8696A0]">
                                {g.memberCount} {g.memberCount === 1 ? 'member' : 'members'}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            disabled={adminBusyKey === `group-${g.conversationId}`}
                            onClick={() => handleToggleGroupBadge(g.conversationId, g.isVerified)}
                            className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                              g.isVerified
                                ? 'bg-[#00A884]/20 text-[#00A884] border border-[#00A884]/40 hover:bg-[#00A884]/30'
                                : 'bg-[#111B21] text-[#AEBAC1] border border-[#2A3942] hover:text-[#E9EDEF]'
                            }`}
                          >
                            {g.isVerified ? 'Remove badge' : 'Give badge'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )
                ) : filteredChannels.length === 0 ? (
                  <p className="text-xs text-[#8696A0] text-center py-6">No channels found.</p>
                ) : (
                  <div className="space-y-2">
                    {filteredChannels.map((c) => (
                      <div
                        key={c.id}
                        className="p-3 rounded-xl bg-[#202C33] border border-[#2A3942] flex items-center justify-between gap-2.5"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <UserAvatar src={c.avatarUrl} name={c.name} size={38} isGroup />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <p className="text-sm font-medium text-[#E9EDEF] truncate">
                                {c.name}
                              </p>
                              {c.isVerified && <VerifiedBadge size={13} />}
                            </div>
                            <p className="text-[11px] text-[#8696A0]">
                              {c.followerCount}{' '}
                              {c.followerCount === 1 ? 'follower' : 'followers'}
                            </p>
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={adminBusyKey === `channel-${c.conversationId}`}
                          onClick={() => handleToggleChannelBadge(c.conversationId, c.isVerified)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition-colors disabled:opacity-50 ${
                            c.isVerified
                              ? 'bg-[#00A884]/20 text-[#00A884] border border-[#00A884]/40 hover:bg-[#00A884]/30'
                              : 'bg-[#111B21] text-[#AEBAC1] border border-[#2A3942] hover:text-[#E9EDEF]'
                          }`}
                        >
                          {c.isVerified ? 'Remove badge' : 'Give badge'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {editorDraft && (
        <WallpaperEditorModal
          draft={editorDraft}
          onClose={() => setEditorDraft(null)}
          onSaved={(updatedUser) => {
            onUserUpdated(updatedUser);
            setSelectedWallpaper(updatedUser.chatWallpaper);
            setEditorDraft(null);
            setFeedback({
              type: 'ok',
              text: `Mode "${updatedUser.chatThemeMode}" applied.`,
            });
          }}
        />
      )}
    </div>
  );
}
