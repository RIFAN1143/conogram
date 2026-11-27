import React, { useEffect, useRef, useState } from 'react';
import {
  BadgeCheck,
  Ban,
  Camera,
  Check,
  Edit3,
  FileText,
  LogOut,
  Radio,
  Shield,
  Trash2,
  UserCheck,
  UserMinus,
  UserPlus,
  UserX,
  Users,
  Video,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import type {
  AuthUser,
  ChannelSummary,
  ConversationSummary,
  GroupDetailPayload,
  PublicUser,
  SharedMediaItem,
} from '../types';
import { AuthImage, UserAvatar, VerifiedBadge } from './ConogramLogo';

interface InfoPanelProps {
  currentUser: AuthUser;
  conversation: ConversationSummary;
  onClose: () => void;
  onConversationUpdated: () => void;
  onOpenMedia: (item: SharedMediaItem) => void;
  onSelectConversation: (convId: number) => void;
  onLeaveOrDeleteGroup: () => void;
  onFollowChannel?: (conversationId: number) => void;
  onUnfollowChannel?: (conversationId: number) => void;
  onAdminModerationDone?: () => void;
}

export function InfoPanel({
  currentUser,
  conversation,
  onClose,
  onConversationUpdated,
  onOpenMedia,
  onSelectConversation,
  onLeaveOrDeleteGroup,
  onFollowChannel,
  onUnfollowChannel,
  onAdminModerationDone,
}: InfoPanelProps) {
  const [loading, setLoading] = useState(true);
  const [peerDetail, setPeerDetail] = useState<{
    user: PublicUser;
    commonGroups: {
      id: number;
      conversationId: number;
      name: string;
      avatarUrl: string | null;
      isVerified?: boolean;
    }[];
    sharedMedia: SharedMediaItem[];
  } | null>(null);
  const [groupDetail, setGroupDetail] = useState<GroupDetailPayload | null>(null);
  const [channelDetail, setChannelDetail] = useState<{
    channel: ChannelSummary & { conversationId: number };
    sharedMedia: SharedMediaItem[];
  } | null>(null);
  const [mediaTab, setMediaTab] = useState<'media' | 'docs'>('media');

  // Group editing state
  const [editingGroup, setEditingGroup] = useState(false);
  const [groupNameInput, setGroupNameInput] = useState('');
  const [groupDescInput, setGroupDescInput] = useState('');
  const [savingGroup, setSavingGroup] = useState(false);
  const groupAvatarInputRef = useRef<HTMLInputElement>(null);

  // Channel editing state (admin only)
  const [editingChannel, setEditingChannel] = useState(false);
  const [channelNameInput, setChannelNameInput] = useState('');
  const [channelDescInput, setChannelDescInput] = useState('');
  const [savingChannel, setSavingChannel] = useState(false);
  const [confirmDeleteChannel, setConfirmDeleteChannel] = useState(false);
  const channelAvatarInputRef = useRef<HTMLInputElement>(null);

  // Admin moderation state
  const [adminBusy, setAdminBusy] = useState(false);
  const [adminSuccess, setAdminSuccess] = useState<string | null>(null);
  const [adminEditingName, setAdminEditingName] = useState(false);
  const [adminNameInput, setAdminNameInput] = useState('');
  const [confirmRemoveAvatar, setConfirmRemoveAvatar] = useState(false);

  // Private friend custom nickname state (persisted per user across all logins)
  const [editingAlias, setEditingAlias] = useState(false);
  const [aliasInput, setAliasInput] = useState('');
  const [savingAlias, setSavingAlias] = useState(false);

  // Add member state
  const [addingMember, setAddingMember] = useState(false);
  const [memberSearch, setMemberSearch] = useState('');
  const [searchCandidates, setSearchCandidates] = useState<PublicUser[]>([]);
  const [actionError, setActionError] = useState<string | null>(null);

  const loadDetails = async () => {
    setLoading(true);
    setActionError(null);
    try {
      if (conversation.type === 'private' && conversation.peerUser) {
        const res = await apiFetch<{
          user: PublicUser;
          commonGroups: {
            id: number;
            conversationId: number;
            name: string;
            avatarUrl: string | null;
            isVerified?: boolean;
          }[];
          sharedMedia: SharedMediaItem[];
        }>(`/api/users/${conversation.peerUser.id}`);
        setPeerDetail(res);
        setAliasInput(res.user.customName || '');
        setAdminNameInput(res.user.registeredName || res.user.fullName || '');
        setEditingAlias(false);
        setGroupDetail(null);
        setChannelDetail(null);
      } else if (conversation.type === 'channel') {
        const res = await apiFetch<{
          channel: ChannelSummary & { conversationId: number };
          sharedMedia: SharedMediaItem[];
        }>(`/api/channels/${conversation.id}`);
        setChannelDetail(res);
        setChannelNameInput(res.channel.name);
        setChannelDescInput(res.channel.description);
        setEditingChannel(false);
        setConfirmDeleteChannel(false);
        setPeerDetail(null);
        setGroupDetail(null);
      } else {
        const res = await apiFetch<GroupDetailPayload>(
          `/api/groups/${conversation.id}`
        );
        setGroupDetail(res);
        setGroupNameInput(res.group.name);
        setGroupDescInput(res.group.description);
        setPeerDetail(null);
        setChannelDetail(null);
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to load details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setAdminSuccess(null);
    setAdminEditingName(false);
    setConfirmRemoveAvatar(false);
    setConfirmDeleteChannel(false);
    loadDetails();
  }, [conversation.id]);

  useEffect(() => {
    if (conversation.type === 'private' && conversation.peerUser) {
      setPeerDetail((prev) =>
        prev && prev.user.id === conversation.peerUser!.id
          ? {
              ...prev,
              user: {
                ...prev.user,
                avatarUrl: conversation.peerUser!.avatarUrl,
                fullName: conversation.peerUser!.fullName,
                about: conversation.peerUser!.about,
                isVerified: conversation.peerUser!.isVerified,
              },
            }
          : prev
      );
    }
  }, [
    conversation.type,
    conversation.peerUser?.id,
    conversation.peerUser?.avatarUrl,
    conversation.peerUser?.fullName,
    conversation.peerUser?.about,
    conversation.peerUser?.isVerified,
  ]);

  useEffect(() => {
    if (conversation.type === 'channel' && conversation.channel) {
      setChannelDetail((prev) =>
        prev
          ? {
              ...prev,
              channel: {
                ...prev.channel,
                ...conversation.channel!,
                conversationId: conversation.id,
              },
            }
          : prev
      );
    }
  }, [
    conversation.type,
    conversation.id,
    conversation.channel?.name,
    conversation.channel?.description,
    conversation.channel?.avatarUrl,
    conversation.channel?.isVerified,
    conversation.channel?.followerCount,
    conversation.channel?.isFollowed,
  ]);

  useEffect(() => {
    if (conversation.type === 'group' && conversation.group) {
      setGroupDetail((prev) =>
        prev
          ? {
              ...prev,
              group: {
                ...prev.group,
                name: conversation.group!.name,
                description: conversation.group!.description,
                avatarUrl: conversation.group!.avatarUrl,
                isVerified: conversation.group!.isVerified,
              },
            }
          : prev
      );
    }
  }, [
    conversation.type,
    conversation.group?.name,
    conversation.group?.description,
    conversation.group?.avatarUrl,
    conversation.group?.isVerified,
  ]);

  useEffect(() => {
    if (!addingMember) return;
    let cancelled = false;
    apiFetch<{ users: PublicUser[] }>(
      `/api/users/search?q=${encodeURIComponent(memberSearch.trim())}`
    )
      .then((res) => {
        if (!cancelled) setSearchCandidates(res.users);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [addingMember, memberSearch]);

  const toggleMute = async () => {
    try {
      await apiFetch(`/api/conversations/${conversation.id}/preferences`, {
        method: 'PATCH',
        body: JSON.stringify({ isMuted: !conversation.isMuted }),
      });
      onConversationUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update preference.');
    }
  };

  const toggleBlock = async () => {
    if (!conversation.peerUser) return;
    try {
      if (conversation.isBlockedByMe) {
        await apiFetch(`/api/users/${conversation.peerUser.id}/block`, {
          method: 'DELETE',
        });
      } else {
        await apiFetch(`/api/users/${conversation.peerUser.id}/block`, {
          method: 'POST',
        });
      }
      await loadDetails();
      onConversationUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update block status.');
    }
  };

  const handleSaveGroupEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!groupNameInput.trim()) return;
    setSavingGroup(true);
    try {
      const updated = await apiFetch<GroupDetailPayload>(`/api/groups/${conversation.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: groupNameInput.trim(),
          description: groupDescInput.trim(),
        }),
      });
      setGroupDetail(updated);
      setEditingGroup(false);
      onConversationUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update group.');
    } finally {
      setSavingGroup(false);
    }
  };

  const handleGroupAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const updated = await apiFetch<GroupDetailPayload>(`/api/groups/${conversation.id}`, {
        method: 'PATCH',
        body: fd,
      });
      setGroupDetail(updated);
      onConversationUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update group icon.');
    }
  };

  const handleAddMember = async (userId: number) => {
    try {
      const updated = await apiFetch<GroupDetailPayload>(
        `/api/groups/${conversation.id}/members`,
        {
          method: 'POST',
          body: JSON.stringify({ userIds: [userId] }),
        }
      );
      setGroupDetail(updated);
      onConversationUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to add member.');
    }
  };

  const handleToggleAdmin = async (userId: number, currentRole: 'admin' | 'member') => {
    try {
      const updated = await apiFetch<GroupDetailPayload>(
        `/api/groups/${conversation.id}/members/${userId}/role`,
        {
          method: 'PATCH',
          body: JSON.stringify({ role: currentRole === 'admin' ? 'member' : 'admin' }),
        }
      );
      setGroupDetail(updated);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update role.');
    }
  };

  const handleRemoveMember = async (userId: number) => {
    try {
      await apiFetch(`/api/groups/${conversation.id}/members/${userId}`, {
        method: 'DELETE',
      });
      if (userId === currentUser.id) {
        onLeaveOrDeleteGroup();
      } else {
        await loadDetails();
        onConversationUpdated();
      }
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update membership.');
    }
  };

  const handleDeleteGroup = async () => {
    try {
      await apiFetch(`/api/groups/${conversation.id}`, { method: 'DELETE' });
      onLeaveOrDeleteGroup();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete group.');
    }
  };

  const handleSaveAlias = async (customName: string) => {
    if (!conversation.peerUser || savingAlias) return;
    setSavingAlias(true);
    setActionError(null);
    try {
      await apiFetch(`/api/users/${conversation.peerUser.id}/alias`, {
        method: 'PUT',
        body: JSON.stringify({ customName }),
      });
      setEditingAlias(false);
      await loadDetails();
      onConversationUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to save friend name.');
    } finally {
      setSavingAlias(false);
    }
  };

  const handleSaveChannelEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!channelNameInput.trim() || savingChannel) return;
    setSavingChannel(true);
    setActionError(null);
    try {
      const res = await apiFetch<{
        conversation: ConversationSummary;
        channel: ChannelSummary | null;
      }>(`/api/channels/${conversation.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          name: channelNameInput.trim(),
          description: channelDescInput.trim(),
        }),
      });
      if (res.channel) {
        setChannelDetail((prev) =>
          prev
            ? {
                ...prev,
                channel: { ...res.channel!, conversationId: conversation.id },
              }
            : prev
        );
      }
      setEditingChannel(false);
      onConversationUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update channel.');
    } finally {
      setSavingChannel(false);
    }
  };

  const handleChannelAvatarChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setActionError(null);
    try {
      const fd = new FormData();
      fd.append('avatar', file);
      const res = await apiFetch<{
        conversation: ConversationSummary;
        channel: ChannelSummary | null;
      }>(`/api/channels/${conversation.id}`, {
        method: 'PATCH',
        body: fd,
      });
      if (res.channel) {
        setChannelDetail((prev) =>
          prev
            ? {
                ...prev,
                channel: { ...res.channel!, conversationId: conversation.id },
              }
            : prev
        );
      }
      onConversationUpdated();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to update channel icon.');
    }
  };

  const handleDeleteChannel = async () => {
    if (adminBusy) return;
    setAdminBusy(true);
    setActionError(null);
    try {
      await apiFetch(`/api/channels/${conversation.id}`, { method: 'DELETE' });
      onLeaveOrDeleteGroup();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to delete channel.');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleToggleVerifyChannel = async () => {
    if (adminBusy) return;
    const nextVal = !(channelDetail?.channel.isVerified ?? conversation.channel?.isVerified);
    setAdminBusy(true);
    setActionError(null);
    try {
      await apiFetch(`/api/admin/channels/${conversation.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ isVerified: nextVal }),
      });
      await loadDetails();
      onConversationUpdated();
      onAdminModerationDone?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update verification.');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleToggleVerifyGroup = async () => {
    if (adminBusy) return;
    const nextVal = !(groupDetail?.group.isVerified ?? conversation.group?.isVerified);
    setAdminBusy(true);
    setActionError(null);
    try {
      await apiFetch(`/api/admin/groups/${conversation.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({ isVerified: nextVal }),
      });
      await loadDetails();
      onConversationUpdated();
      onAdminModerationDone?.();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update group verification.');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleToggleVerifyUser = async () => {
    const peerId = peerDetail?.user.id || conversation.peerUser?.id;
    if (!peerId || adminBusy) return;
    const nextVal = !(peerDetail?.user.isVerified ?? conversation.peerUser?.isVerified);
    setAdminBusy(true);
    setActionError(null);
    setAdminSuccess(null);
    try {
      await apiFetch(`/api/admin/users/${peerId}/verify`, {
        method: 'POST',
        body: JSON.stringify({ isVerified: nextVal }),
      });
      await loadDetails();
      onConversationUpdated();
      onAdminModerationDone?.();
      setAdminSuccess(nextVal ? 'Verified badge granted.' : 'Verified badge removed.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update verified badge.');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminChangeRealName = async (e: React.FormEvent) => {
    e.preventDefault();
    const peerId = peerDetail?.user.id || conversation.peerUser?.id;
    if (!peerId || !adminNameInput.trim() || adminBusy) return;
    setAdminBusy(true);
    setActionError(null);
    setAdminSuccess(null);
    try {
      await apiFetch(`/api/admin/users/${peerId}/moderate`, {
        method: 'POST',
        body: JSON.stringify({
          action: 'change_name',
          newName: adminNameInput.trim(),
        }),
      });
      setAdminEditingName(false);
      await loadDetails();
      onConversationUpdated();
      onAdminModerationDone?.();
      setAdminSuccess('User real name updated and user notified in chat.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to update real name.');
    } finally {
      setAdminBusy(false);
    }
  };

  const handleAdminRemoveAvatar = async () => {
    const peerId = peerDetail?.user.id || conversation.peerUser?.id;
    if (!peerId || adminBusy) return;
    setAdminBusy(true);
    setActionError(null);
    setAdminSuccess(null);
    try {
      await apiFetch(`/api/admin/users/${peerId}/moderate`, {
        method: 'POST',
        body: JSON.stringify({ action: 'remove_avatar' }),
      });
      setConfirmRemoveAvatar(false);
      await loadDetails();
      onConversationUpdated();
      onAdminModerationDone?.();
      setAdminSuccess('Profile picture removed and user notified in chat.');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to remove profile picture.');
    } finally {
      setAdminBusy(false);
    }
  };

  const sharedMedia =
    conversation.type === 'private'
      ? peerDetail?.sharedMedia || []
      : conversation.type === 'channel'
      ? channelDetail?.sharedMedia || []
      : groupDetail?.sharedMedia || [];

  const visualMedia = sharedMedia.filter((m) => m.type === 'image' || m.type === 'video');
  const docMedia = sharedMedia.filter((m) => m.type === 'document');

  const isGroupAdmin =
    conversation.type === 'group' &&
    groupDetail?.members.some((m) => m.id === currentUser.id && m.role === 'admin');
  const isChannelAdmin =
    conversation.type === 'channel' && Boolean(currentUser.isAdmin);
  const canModeratePeer =
    currentUser.isAdmin &&
    conversation.type === 'private' &&
    Boolean(peerDetail?.user && peerDetail.user.id !== currentUser.id);

  const existingMemberIds = new Set(groupDetail?.members.map((m) => m.id) || []);

  const headerVerified =
    (conversation.type === 'private' &&
      Boolean(peerDetail?.user.isVerified ?? conversation.peerUser?.isVerified)) ||
    (conversation.type === 'group' &&
      Boolean(groupDetail?.group.isVerified ?? conversation.group?.isVerified)) ||
    (conversation.type === 'channel' &&
      Boolean(channelDetail?.channel.isVerified ?? conversation.channel?.isVerified));

  return (
    <div className="h-full w-full flex flex-col bg-[#111B21] border-l border-[#2A3942]">
      <header className="h-[60px] px-4 bg-[#202C33] flex items-center gap-3 shrink-0 border-b border-[#2A3942]/60">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close info panel"
          className="w-9 h-9 rounded-full flex items-center justify-center text-[#AEBAC1] hover:bg-[#2A3942] hover:text-[#E9EDEF] cursor-pointer"
        >
          <X size={20} />
        </button>
        <h2 className="font-display text-[15px] font-semibold text-[#E9EDEF]">
          {conversation.type === 'channel'
            ? 'Channel info'
            : conversation.type === 'group'
            ? 'Group info'
            : 'Contact info'}
        </h2>
      </header>

      <div className="flex-1 overflow-y-auto divide-y-4 divide-[#0B141A]">
        {actionError && (
          <div className="m-3 p-3 rounded-xl bg-red-500/10 border border-red-500/30 text-xs text-red-300">
            {actionError}
          </div>
        )}

        {/* Profile / Group / Channel Header Card */}
        <div className="p-6 flex flex-col items-center text-center bg-[#111B21]">
          <div className="relative mb-3">
            <UserAvatar
              src={
                conversation.type === 'channel'
                  ? channelDetail?.channel.avatarUrl ?? conversation.avatarUrl
                  : conversation.type === 'group'
                  ? groupDetail?.group.avatarUrl ?? conversation.avatarUrl
                  : peerDetail?.user.avatarUrl ?? conversation.avatarUrl
              }
              name={
                conversation.type === 'channel'
                  ? channelDetail?.channel.name ?? conversation.title
                  : conversation.type === 'group'
                  ? groupDetail?.group.name ?? conversation.title
                  : conversation.title
              }
              size={112}
              isGroup={conversation.type === 'group' || conversation.type === 'channel'}
            />
            {isGroupAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => groupAvatarInputRef.current?.click()}
                  title="Change group icon"
                  className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[#00A884] text-[#111B21] flex items-center justify-center shadow-lg hover:bg-[#029475] cursor-pointer"
                >
                  <Camera size={16} />
                </button>
                <input
                  ref={groupAvatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleGroupAvatarChange}
                  className="hidden"
                />
              </>
            )}
            {isChannelAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => channelAvatarInputRef.current?.click()}
                  title="Change channel photo"
                  className="absolute bottom-0 right-0 w-9 h-9 rounded-full bg-[#00A884] text-[#111B21] flex items-center justify-center shadow-lg hover:bg-[#029475] cursor-pointer"
                >
                  <Camera size={16} />
                </button>
                <input
                  ref={channelAvatarInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleChannelAvatarChange}
                  className="hidden"
                />
              </>
            )}
          </div>

          {conversation.type === 'channel' && isChannelAdmin && editingChannel ? (
            <form onSubmit={handleSaveChannelEdit} className="w-full space-y-2.5 text-left mt-2">
              <input
                type="text"
                required
                value={channelNameInput}
                onChange={(e) => setChannelNameInput(e.target.value)}
                placeholder="Channel name"
                className="w-full px-3 py-2 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
              />
              <textarea
                rows={2}
                value={channelDescInput}
                onChange={(e) => setChannelDescInput(e.target.value)}
                placeholder="Channel description"
                className="w-full px-3 py-2 bg-[#202C33] border border-[#2A3942] rounded-xl text-xs text-[#E9EDEF] focus:outline-none focus:border-[#00A884] resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingChannel(false)}
                  className="px-3 py-1.5 rounded-lg bg-[#202C33] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingChannel}
                  className="px-3 py-1.5 rounded-lg bg-[#00A884] text-[#111B21] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Check size={14} /> Save
                </button>
              </div>
            </form>
          ) : conversation.type === 'group' && editingGroup ? (
            <form onSubmit={handleSaveGroupEdit} className="w-full space-y-2.5 text-left mt-2">
              <input
                type="text"
                required
                value={groupNameInput}
                onChange={(e) => setGroupNameInput(e.target.value)}
                placeholder="Group name"
                className="w-full px-3 py-2 bg-[#202C33] border border-[#2A3942] rounded-xl text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
              />
              <textarea
                rows={2}
                value={groupDescInput}
                onChange={(e) => setGroupDescInput(e.target.value)}
                placeholder="Group description"
                className="w-full px-3 py-2 bg-[#202C33] border border-[#2A3942] rounded-xl text-xs text-[#E9EDEF] focus:outline-none focus:border-[#00A884] resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingGroup(false)}
                  className="px-3 py-1.5 rounded-lg bg-[#202C33] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingGroup}
                  className="px-3 py-1.5 rounded-lg bg-[#00A884] text-[#111B21] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                >
                  <Check size={14} /> Save
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="flex items-center gap-1.5 justify-center">
                <h3 className="font-display text-lg font-bold text-[#E9EDEF]">
                  {conversation.type === 'channel'
                    ? channelDetail?.channel.name ?? conversation.title
                    : conversation.type === 'group'
                    ? groupDetail?.group.name ?? conversation.title
                    : peerDetail?.user.fullName ?? conversation.title}
                </h3>
                {headerVerified && <VerifiedBadge size={16} />}
                {isGroupAdmin && (
                  <button
                    type="button"
                    onClick={() => setEditingGroup(true)}
                    aria-label="Edit group info"
                    className="p-1 text-[#8696A0] hover:text-[#00A884] cursor-pointer"
                  >
                    <Edit3 size={15} />
                  </button>
                )}
                {isChannelAdmin && (
                  <button
                    type="button"
                    onClick={() => setEditingChannel(true)}
                    aria-label="Edit channel info"
                    className="p-1 text-[#8696A0] hover:text-[#00A884] cursor-pointer"
                  >
                    <Edit3 size={15} />
                  </button>
                )}
                {conversation.type === 'private' &&
                  conversation.peerUser &&
                  !conversation.peerUser.nameLocked &&
                  !peerDetail?.user.nameLocked && (
                    <button
                      type="button"
                      onClick={() => {
                        setAliasInput(peerDetail?.user.customName || '');
                        setEditingAlias((v) => !v);
                      }}
                      title="Change friend name (only visible to you)"
                      aria-label="Change friend name"
                      className="p-1 text-[#8696A0] hover:text-[#00A884] cursor-pointer"
                    >
                      <Edit3 size={15} />
                    </button>
                  )}
              </div>

              {conversation.type === 'private' &&
                peerDetail?.user.customName &&
                peerDetail?.user.registeredName && (
                  <p className="text-[11px] text-[#8696A0] mt-0.5">
                    Conogram name: {peerDetail.user.registeredName}
                  </p>
                )}

              {conversation.type === 'private' && editingAlias && (
                <div className="w-full mt-3 p-3 rounded-xl bg-[#202C33] border border-[#2A3942] space-y-2 text-left">
                  <label className="block text-[11px] font-medium text-[#8696A0]">
                    Custom name (only you see this across all logins)
                  </label>
                  <input
                    type="text"
                    maxLength={80}
                    value={aliasInput}
                    onChange={(e) => setAliasInput(e.target.value)}
                    placeholder={
                      peerDetail?.user.registeredName || conversation.title
                    }
                    className="w-full px-3 py-1.5 bg-[#111B21] border border-[#2A3942] rounded-lg text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                  />
                  <div className="flex items-center justify-between gap-2">
                    {peerDetail?.user.customName ? (
                      <button
                        type="button"
                        disabled={savingAlias}
                        onClick={() => handleSaveAlias('')}
                        className="text-xs text-red-400 hover:underline cursor-pointer"
                      >
                        Reset original
                      </button>
                    ) : (
                      <span />
                    )}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingAlias(false)}
                        className="px-2.5 py-1 rounded-lg bg-[#111B21] text-xs text-[#8696A0] hover:text-[#E9EDEF] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={savingAlias}
                        onClick={() => handleSaveAlias(aliasInput)}
                        className="px-3 py-1 rounded-lg bg-[#00A884] text-[#111B21] text-xs font-semibold flex items-center gap-1 cursor-pointer"
                      >
                        <Check size={13} /> Save
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <p className="text-xs text-[#8696A0] mt-1">
                {conversation.type === 'channel'
                  ? (() => {
                      const cnt =
                        channelDetail?.channel.followerCount ??
                        conversation.channel?.followerCount ??
                        0;
                      return `Public channel · ${cnt} ${cnt === 1 ? 'follower' : 'followers'}`;
                    })()
                  : conversation.type === 'group'
                  ? `Group · ${groupDetail?.members.length ?? conversation.group?.memberCount ?? 0} members`
                  : peerDetail?.user.isOnline
                  ? 'Online'
                  : peerDetail?.user.lastSeen
                  ? `Last seen ${new Date(peerDetail.user.lastSeen).toLocaleString([], {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}`
                  : 'Conogram user'}
              </p>

              {conversation.type === 'channel' && !currentUser.isAdmin && (
                <button
                  type="button"
                  onClick={() =>
                    (channelDetail?.channel.isFollowed ?? conversation.channel?.isFollowed)
                      ? onUnfollowChannel?.(conversation.id)
                      : onFollowChannel?.(conversation.id)
                  }
                  className={`mt-3 px-5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer ${
                    (channelDetail?.channel.isFollowed ?? conversation.channel?.isFollowed)
                      ? 'bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF] border border-[#2A3942]'
                      : 'bg-[#00A884] hover:bg-[#029475] text-[#111B21]'
                  }`}
                >
                  {(channelDetail?.channel.isFollowed ?? conversation.channel?.isFollowed) ? (
                    <>
                      <UserCheck size={14} />
                      Following
                    </>
                  ) : (
                    <>
                      <UserPlus size={14} />
                      Follow channel
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </div>

        {/* About / Description */}
        <div className="p-5 bg-[#111B21]">
          <p className="text-xs font-medium text-[#8696A0] mb-1.5">
            {conversation.type === 'channel' || conversation.type === 'group'
              ? 'Description'
              : 'About'}
          </p>
          <p className="text-sm text-[#E9EDEF] leading-relaxed">
            {loading
              ? 'Loading...'
              : conversation.type === 'channel'
              ? channelDetail?.channel.description || 'Official Conogram channel.'
              : conversation.type === 'group'
              ? groupDetail?.group.description || 'No group description added.'
              : peerDetail?.user.about || 'Hey there! I am using Conogram.'}
          </p>
        </div>

        {/* Admin Moderation Controls (only visible when Conogram official account opens info) */}
        {(canModeratePeer ||
          (currentUser.isAdmin && conversation.type === 'group') ||
          isChannelAdmin) && (
          <div className="p-5 bg-[#111B21] space-y-2.5">
            <p className="text-xs font-semibold text-[#00A884] flex items-center gap-1.5">
              <BadgeCheck size={14} />
              Admin controls
            </p>

            {adminSuccess && (
              <div className="p-2.5 rounded-xl bg-[#00A884]/15 border border-[#00A884]/35 text-xs text-[#E9EDEF]">
                {adminSuccess}
              </div>
            )}

            {canModeratePeer && peerDetail && (
              <div className="space-y-2">
                <button
                  type="button"
                  disabled={adminBusy}
                  onClick={handleToggleVerifyUser}
                  className="w-full px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-medium text-[#E9EDEF] flex items-center justify-between cursor-pointer disabled:opacity-50"
                >
                  <span className="flex items-center gap-2">
                    <BadgeCheck size={15} className="text-[#00A884]" />
                    {peerDetail.user.isVerified
                      ? 'Remove verified badge'
                      : 'Give verified badge'}
                  </span>
                  <span className="text-[11px] text-[#8696A0]">
                    {peerDetail.user.isVerified ? 'Verified' : 'Not verified'}
                  </span>
                </button>

                {adminEditingName ? (
                  <form
                    onSubmit={handleAdminChangeRealName}
                    className="p-3 rounded-xl bg-[#202C33] border border-[#2A3942] space-y-2"
                  >
                    <label className="block text-[11px] text-[#8696A0]">
                      Change user real name (notifies user in chat)
                    </label>
                    <input
                      type="text"
                      required
                      minLength={2}
                      maxLength={80}
                      value={adminNameInput}
                      onChange={(e) => setAdminNameInput(e.target.value)}
                      className="w-full px-3 py-1.5 bg-[#111B21] border border-[#2A3942] rounded-lg text-sm text-[#E9EDEF] focus:outline-none focus:border-[#00A884]"
                    />
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setAdminEditingName(false)}
                        className="px-2.5 py-1 rounded-lg bg-[#111B21] text-xs text-[#8696A0] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={adminBusy}
                        className="px-3 py-1 rounded-lg bg-[#00A884] text-[#111B21] text-xs font-semibold cursor-pointer"
                      >
                        Save name
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => {
                      setAdminNameInput(
                        peerDetail.user.registeredName || peerDetail.user.fullName
                      );
                      setAdminEditingName(true);
                    }}
                    className="w-full px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-medium text-[#E9EDEF] flex items-center gap-2 cursor-pointer"
                  >
                    <Edit3 size={15} className="text-[#8696A0]" />
                    Change user real name
                  </button>
                )}

                {confirmRemoveAvatar ? (
                  <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 space-y-2">
                    <p className="text-xs text-red-200">
                      Remove this user&apos;s profile photo and notify them in chat?
                    </p>
                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={() => setConfirmRemoveAvatar(false)}
                        className="px-2.5 py-1 rounded-lg bg-[#202C33] text-xs text-[#8696A0] cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={adminBusy}
                        onClick={handleAdminRemoveAvatar}
                        className="px-3 py-1 rounded-lg bg-red-500/25 border border-red-400/40 text-xs font-semibold text-red-200 cursor-pointer"
                      >
                        Remove photo
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => setConfirmRemoveAvatar(true)}
                    className="w-full px-3 py-2 rounded-xl bg-[#202C33] hover:bg-red-500/10 border border-[#2A3942] text-xs font-medium text-red-300 flex items-center gap-2 cursor-pointer"
                  >
                    <UserX size={15} />
                    Remove profile photo
                  </button>
                )}
              </div>
            )}

            {currentUser.isAdmin && conversation.type === 'group' && (
              <button
                type="button"
                disabled={adminBusy}
                onClick={handleToggleVerifyGroup}
                className="w-full px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-medium text-[#E9EDEF] flex items-center justify-between cursor-pointer disabled:opacity-50"
              >
                <span className="flex items-center gap-2">
                  <BadgeCheck size={15} className="text-[#00A884]" />
                  {headerVerified ? 'Remove group verified badge' : 'Give group verified badge'}
                </span>
                <span className="text-[11px] text-[#8696A0]">
                  {headerVerified ? 'Verified' : 'Not verified'}
                </span>
              </button>
            )}

            {isChannelAdmin && (
              <button
                type="button"
                disabled={adminBusy}
                onClick={handleToggleVerifyChannel}
                className="w-full px-3 py-2 rounded-xl bg-[#202C33] hover:bg-[#2A3942] border border-[#2A3942] text-xs font-medium text-[#E9EDEF] flex items-center justify-between cursor-pointer disabled:opacity-50"
              >
                <span className="flex items-center gap-2">
                  <BadgeCheck size={15} className="text-[#00A884]" />
                  {headerVerified ? 'Remove channel verified badge' : 'Give channel verified badge'}
                </span>
                <span className="text-[11px] text-[#8696A0]">
                  {headerVerified ? 'Verified' : 'Not verified'}
                </span>
              </button>
            )}
          </div>
        )}

        {/* Shared Media */}
        <div className="p-5 bg-[#111B21]">
          <div className="flex items-center justify-between mb-3">
            <p className="text-xs font-medium text-[#8696A0]">
              Shared media ({sharedMedia.length})
            </p>
            <div className="flex items-center gap-1 bg-[#202C33] p-0.5 rounded-lg">
              <button
                type="button"
                onClick={() => setMediaTab('media')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  mediaTab === 'media' ? 'bg-[#2A3942] text-[#E9EDEF]' : 'text-[#8696A0]'
                }`}
              >
                Photos &amp; Videos
              </button>
              <button
                type="button"
                onClick={() => setMediaTab('docs')}
                className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer ${
                  mediaTab === 'docs' ? 'bg-[#2A3942] text-[#E9EDEF]' : 'text-[#8696A0]'
                }`}
              >
                Docs
              </button>
            </div>
          </div>

          {mediaTab === 'media' ? (
            visualMedia.length === 0 ? (
              <p className="text-xs text-[#8696A0]/80 py-3">No shared photos or videos yet.</p>
            ) : (
              <div className="grid grid-cols-3 gap-1.5">
                {visualMedia.slice(0, 9).map((item) => (
                  <button
                    key={item.messageId}
                    type="button"
                    onClick={() => onOpenMedia(item)}
                    className="aspect-square rounded-lg overflow-hidden bg-[#202C33] hover:opacity-90 transition-opacity cursor-pointer"
                  >
                    {item.type === 'image' ? (
                      <AuthImage
                        src={item.thumbUrl || item.url}
                        alt={item.originalName}
                        className="w-full h-full object-cover"
                      />
                    ) : item.thumbUrl ? (
                      <div className="relative w-full h-full bg-[#202C33]">
                        <AuthImage
                          src={item.thumbUrl}
                          alt={item.originalName}
                          className="w-full h-full object-cover"
                        />
                        <span className="absolute bottom-1.5 right-1.5 w-6 h-6 rounded-full bg-black/70 text-white flex items-center justify-center">
                          <Video size={12} />
                        </span>
                      </div>
                    ) : (
                      <div className="w-full h-full flex items-center justify-center gap-1 text-xs text-[#E9EDEF] bg-[#202C33]">
                        <Video size={14} />
                        Video
                      </div>
                    )}
                  </button>
                ))}
              </div>
            )
          ) : docMedia.length === 0 ? (
            <p className="text-xs text-[#8696A0]/80 py-3">No shared documents yet.</p>
          ) : (
            <div className="space-y-2">
              {docMedia.slice(0, 6).map((item) => (
                <button
                  key={item.messageId}
                  type="button"
                  onClick={() => onOpenMedia(item)}
                  className="w-full p-2.5 rounded-xl bg-[#202C33] hover:bg-[#2A3942] flex items-center gap-2.5 text-left cursor-pointer"
                >
                  <FileText size={16} className="text-[#00A884] shrink-0" />
                  <span className="text-xs text-[#E9EDEF] truncate">{item.originalName}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Group Members */}
        {conversation.type === 'group' && groupDetail && (
          <div className="p-5 bg-[#111B21]">
            <div className="flex items-center justify-between mb-3">
              <p className="text-xs font-medium text-[#8696A0]">
                {groupDetail.members.length} participants
              </p>
              {isGroupAdmin && (
                <button
                  type="button"
                  onClick={() => setAddingMember((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-[#00A884] hover:underline cursor-pointer"
                >
                  <UserPlus size={14} />
                  {addingMember ? 'Done' : 'Add member'}
                </button>
              )}
            </div>

            {addingMember && (
              <div className="mb-4 p-3 rounded-xl bg-[#202C33] border border-[#2A3942] space-y-2">
                <input
                  type="text"
                  value={memberSearch}
                  onChange={(e) => setMemberSearch(e.target.value)}
                  placeholder="Search registered users..."
                  className="w-full px-3 py-1.5 bg-[#111B21] rounded-lg text-xs text-[#E9EDEF] placeholder-[#8696A0] focus:outline-none"
                />
                <div className="max-h-36 overflow-y-auto space-y-1">
                  {searchCandidates
                    .filter((u) => !existingMemberIds.has(u.id))
                    .map((u) => (
                      <button
                        key={u.id}
                        type="button"
                        onClick={() => handleAddMember(u.id)}
                        className="w-full p-1.5 rounded-lg hover:bg-[#2A3942] flex items-center gap-2.5 text-left cursor-pointer"
                      >
                        <UserAvatar src={u.avatarUrl} name={u.fullName} size={28} />
                        <span className="text-xs text-[#E9EDEF] truncate flex-1">
                          {u.fullName}
                        </span>
                        <span className="text-[11px] text-[#00A884] font-medium">Add</span>
                      </button>
                    ))}
                  {searchCandidates.filter((u) => !existingMemberIds.has(u.id)).length === 0 && (
                    <p className="text-[11px] text-[#8696A0] py-1">No users to add.</p>
                  )}
                </div>
              </div>
            )}

            <div className="space-y-2">
              {groupDetail.members.map((member) => (
                <div
                  key={member.id}
                  className="flex items-center justify-between gap-2.5 py-1.5"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <UserAvatar
                      src={member.avatarUrl}
                      name={member.fullName}
                      size={36}
                      isOnline={member.isOnline}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="text-sm text-[#E9EDEF] truncate">
                          {member.id === currentUser.id ? 'You' : member.fullName}
                        </span>
                        {member.isVerified && <VerifiedBadge size={13} />}
                        {member.role === 'admin' && (
                          <span className="text-[11px] font-medium text-[#00A884]">
                            · Admin
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[#8696A0] truncate">{member.about}</p>
                    </div>
                  </div>

                  {isGroupAdmin && member.id !== currentUser.id && (
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleAdmin(member.id, member.role)}
                        title={member.role === 'admin' ? 'Dismiss as admin' : 'Make group admin'}
                        className="p-1.5 rounded-lg text-[#8696A0] hover:bg-[#202C33] hover:text-[#00A884] cursor-pointer"
                      >
                        <Shield size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveMember(member.id)}
                        title="Remove from group"
                        className="p-1.5 rounded-lg text-[#8696A0] hover:bg-red-500/10 hover:text-red-400 cursor-pointer"
                      >
                        <UserMinus size={15} />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Common Groups for Private Chats */}
        {conversation.type === 'private' && peerDetail && peerDetail.commonGroups.length > 0 && (
          <div className="p-5 bg-[#111B21]">
            <p className="text-xs font-medium text-[#8696A0] mb-2.5">
              Groups in common ({peerDetail.commonGroups.length})
            </p>
            <div className="space-y-2">
              {peerDetail.commonGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => onSelectConversation(g.conversationId)}
                  className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-[#202C33] text-left cursor-pointer"
                >
                  <UserAvatar src={g.avatarUrl} name={g.name} size={36} isGroup />
                  <span className="flex items-center gap-1.5 min-w-0">
                    <span className="text-sm text-[#E9EDEF] truncate">{g.name}</span>
                    {g.isVerified && <VerifiedBadge size={13} />}
                  </span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="p-3 bg-[#111B21] space-y-1">
          <button
            type="button"
            onClick={toggleMute}
            className="w-full px-3 py-2.5 rounded-xl hover:bg-[#202C33] flex items-center gap-3 text-sm text-[#E9EDEF] cursor-pointer"
          >
            {conversation.isMuted ? (
              <Volume2 size={18} className="text-[#00A884]" />
            ) : (
              <VolumeX size={18} className="text-[#8696A0]" />
            )}
            {conversation.isMuted ? 'Unmute notifications' : 'Mute notifications'}
          </button>

          {conversation.type === 'private' && conversation.peerUser && (
            <button
              type="button"
              onClick={toggleBlock}
              className="w-full px-3 py-2.5 rounded-xl hover:bg-red-500/10 flex items-center gap-3 text-sm text-red-400 cursor-pointer"
            >
              <Ban size={18} />
              {conversation.isBlockedByMe
                ? `Unblock ${conversation.peerUser.fullName}`
                : `Block ${conversation.peerUser.fullName}`}
            </button>
          )}

          {conversation.type === 'group' && (
            <>
              <button
                type="button"
                onClick={() => handleRemoveMember(currentUser.id)}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-red-500/10 flex items-center gap-3 text-sm text-red-400 cursor-pointer"
              >
                <LogOut size={18} />
                Leave group
              </button>
              {isGroupAdmin && (
                <button
                  type="button"
                  onClick={handleDeleteGroup}
                  className="w-full px-3 py-2.5 rounded-xl hover:bg-red-500/10 flex items-center gap-3 text-sm text-red-400 cursor-pointer"
                >
                  <Trash2 size={18} />
                  Delete group
                </button>
              )}
            </>
          )}
          {isChannelAdmin && (
            confirmDeleteChannel ? (
              <div className="p-3 rounded-xl bg-red-500/10 border border-red-500/30 space-y-2">
                <p className="text-xs text-red-200">
                  Permanently delete this channel and all its posts?
                </p>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={() => setConfirmDeleteChannel(false)}
                    className="px-2.5 py-1 rounded-lg bg-[#202C33] text-xs text-[#8696A0] cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={adminBusy}
                    onClick={handleDeleteChannel}
                    className="px-3 py-1 rounded-lg bg-red-500/25 border border-red-400/40 text-xs font-semibold text-red-200 cursor-pointer"
                  >
                    {adminBusy ? 'Deleting...' : 'Delete channel'}
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDeleteChannel(true)}
                className="w-full px-3 py-2.5 rounded-xl hover:bg-red-500/10 flex items-center gap-3 text-sm text-red-400 cursor-pointer"
              >
                <Trash2 size={18} />
                Delete channel
              </button>
            )
          )}
        </div>
      </div>
    </div>
  );
}
