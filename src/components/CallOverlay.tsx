import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Phone, PhoneOff, Users, Video, VideoOff } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { wsClient } from '../lib/ws';
import type { CallParticipantInfo, PublicUser } from '../types';
import { UserAvatar } from './ConogramLogo';

export interface ActiveCallSession {
  callId: number;
  direction: 'outgoing' | 'incoming';
  callType: 'voice' | 'video';
  peer: PublicUser;
  status: 'ringing' | 'connected';
  isGroup?: boolean;
  conversationId?: number | null;
  groupName?: string | null;
  groupAvatarUrl?: string | null;
  participants?: CallParticipantInfo[];
}

interface CallOverlayProps {
  currentUserId: number;
  currentUserName: string;
  currentUserAvatar: string | null;
  session: ActiveCallSession;
  onUpdateStatus: (status: 'connected') => void;
  onUpdateParticipants?: (participants: CallParticipantInfo[]) => void;
  onClose: () => void;
}

function RemoteStreamVideo({
  stream,
  participant,
  callType,
}: {
  stream?: MediaStream;
  participant: CallParticipantInfo;
  callType: 'voice' | 'video';
}) {
  const mediaRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (!stream) return;
    if (callType === 'video' && mediaRef.current) {
      mediaRef.current.srcObject = stream;
    } else if (audioRef.current) {
      audioRef.current.srcObject = stream;
    }
  }, [stream, callType]);

  const hasVideo =
    callType === 'video' && Boolean(stream && stream.getVideoTracks().length > 0);

  return (
    <div className="relative rounded-2xl overflow-hidden bg-[#111B21] border border-[#2A3942] flex flex-col items-center justify-center min-h-[150px] sm:min-h-[190px]">
      {callType === 'voice' && <audio ref={audioRef} autoPlay className="hidden" />}
      {hasVideo ? (
        <video
          ref={mediaRef}
          autoPlay
          playsInline
          className="w-full h-full object-cover"
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-2 p-4">
          <div
            className={`p-1.5 rounded-full ${
              participant.status === 'joined'
                ? 'ring-3 ring-[#00A884]/60'
                : 'ring-2 ring-[#2A3942]'
            }`}
          >
            <UserAvatar
              src={participant.avatarUrl}
              name={participant.fullName}
              size={64}
            />
          </div>
          <span className="text-[11px] text-[#8696A0]">
            {participant.status === 'joined'
              ? stream
                ? 'Connected'
                : 'Connecting...'
              : participant.status === 'ringing'
              ? 'Ringing...'
              : participant.status === 'declined'
              ? 'Declined'
              : participant.status === 'left'
              ? 'Left call'
              : 'Missed'}
          </span>
        </div>
      )}

      <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/65 text-xs text-[#E9EDEF] font-medium max-w-[85%] truncate flex items-center gap-1.5">
        <span
          className={`w-2 h-2 rounded-full shrink-0 ${
            participant.status === 'joined'
              ? 'bg-[#00A884]'
              : participant.status === 'ringing'
              ? 'bg-amber-400 animate-pulse'
              : 'bg-[#8696A0]'
          }`}
        />
        <span className="truncate">{participant.fullName}</span>
      </div>
    </div>
  );
}

export function CallOverlay({
  currentUserId,
  currentUserName,
  currentUserAvatar,
  session,
  onUpdateStatus,
  onUpdateParticipants,
  onClose,
}: CallOverlayProps) {
  const [muted, setMuted] = useState(false);
  const [videoOff, setVideoOff] = useState(session.callType === 'voice');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [localReady, setLocalReady] = useState(false);
  const [remoteStreams, setRemoteStreams] = useState<Record<number, MediaStream>>({});

  // 1-on-1 refs
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  // Group call mesh refs
  const pcMapRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const elapsedRef = useRef(0);
  elapsedRef.current = elapsedSec;

  const cleanupMedia = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    if (pcRef.current) {
      pcRef.current.close();
      pcRef.current = null;
    }
    for (const pc of pcMapRef.current.values()) {
      pc.close();
    }
    pcMapRef.current.clear();
  }, []);

  const ensureLocalMedia = useCallback(async () => {
    if (localStreamRef.current) {
      setLocalReady(true);
      return localStreamRef.current;
    }
    try {
      if (navigator.mediaDevices?.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: true,
          video: session.callType === 'video',
        });
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
        }
        setLocalReady(true);
        return stream;
      }
      setMediaNotice('Microphone/camera not supported in this browser context.');
    } catch {
      setMediaNotice('Audio/video device permission unavailable; connected without local media.');
    }
    setLocalReady(true);
    return null;
  }, [session.callType]);

  // Keep localVideoRef attached when UI switches to video grid
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }
  }, [localReady, session.status, session.participants?.length]);

  const setupSinglePeerConnection = useCallback(async () => {
    if (pcRef.current) return pcRef.current;

    const pc = new RTCPeerConnection({
      iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    });
    pcRef.current = pc;

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        wsClient.send('call:ice', {
          callId: session.callId,
          targetUserId: session.peer.id,
          candidate: e.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (e) => {
      const [stream] = e.streams;
      if (!stream) return;
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = stream;
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = stream;
      }
    };

    const stream = await ensureLocalMedia();
    if (stream) {
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));
    }

    return pc;
  }, [ensureLocalMedia, session.callId, session.peer.id]);

  const getOrCreateGroupPeerConnection = useCallback(
    async (targetUserId: number) => {
      const existing = pcMapRef.current.get(targetUserId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });
      pcMapRef.current.set(targetUserId, pc);

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          wsClient.send('call:ice', {
            callId: session.callId,
            targetUserId,
            candidate: e.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (e) => {
        const [stream] = e.streams;
        if (!stream) return;
        setRemoteStreams((prev) => ({ ...prev, [targetUserId]: stream }));
      };

      const stream = await ensureLocalMedia();
      if (stream) {
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));
      }

      return pc;
    },
    [ensureLocalMedia, session.callId]
  );

  // Start outgoing media/offer automatically
  useEffect(() => {
    let active = true;

    async function initOutgoing() {
      if (session.direction !== 'outgoing') return;
      if (session.isGroup) {
        await ensureLocalMedia();
        return;
      }
      const pc = await setupSinglePeerConnection();
      if (!active) return;
      try {
        const offer = await pc.createOffer({
          offerToReceiveAudio: true,
          offerToReceiveVideo: session.callType === 'video',
        });
        await pc.setLocalDescription(offer);
        wsClient.send('call:offer', {
          callId: session.callId,
          targetUserId: session.peer.id,
          sdp: offer,
        });
      } catch {
        // ignore WebRTC SDP failure if device unavailable
      }
    }

    initOutgoing();

    return () => {
      active = false;
    };
  }, [session.callId]);

  // For Group Calls: maintain mesh peer connections as participants join/leave
  useEffect(() => {
    if (!session.isGroup || session.status !== 'connected') return;
    const parts = session.participants || [];
    const activeOthers = parts.filter(
      (p) => p.userId !== currentUserId && p.status === 'joined'
    );
    const activeIds = new Set(activeOthers.map((p) => p.userId));

    // Close connections for peers who left/declined
    for (const [uid, pc] of pcMapRef.current.entries()) {
      if (!activeIds.has(uid)) {
        pc.close();
        pcMapRef.current.delete(uid);
        setRemoteStreams((prev) => {
          const next = { ...prev };
          delete next[uid];
          return next;
        });
      }
    }

    // Establish connections with newly joined peers (lower userId creates offer)
    activeOthers.forEach(async (p) => {
      if (!pcMapRef.current.has(p.userId) && currentUserId < p.userId) {
        const pc = await getOrCreateGroupPeerConnection(p.userId);
        try {
          const offer = await pc.createOffer({
            offerToReceiveAudio: true,
            offerToReceiveVideo: session.callType === 'video',
          });
          await pc.setLocalDescription(offer);
          wsClient.send('call:offer', {
            callId: session.callId,
            targetUserId: p.userId,
            sdp: offer,
          });
        } catch {
          // ignore
        }
      }
    });
  }, [
    session.isGroup,
    session.status,
    session.participants,
    session.callId,
    session.callType,
    currentUserId,
    getOrCreateGroupPeerConnection,
  ]);

  // Listen for WebRTC signaling & participant updates
  useEffect(() => {
    const unsubs = [
      wsClient.on('call:offer', async (raw) => {
        const p = raw as {
          callId: number;
          fromUserId: number;
          sdp: RTCSessionDescriptionInit;
        };
        if (p.callId !== session.callId) return;

        if (session.isGroup) {
          const pc = await getOrCreateGroupPeerConnection(p.fromUserId);
          await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          wsClient.send('call:answer', {
            callId: session.callId,
            targetUserId: p.fromUserId,
            sdp: answer,
          });
          return;
        }

        const pc = await setupSinglePeerConnection();
        await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
        if (session.status === 'connected') {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          wsClient.send('call:answer', {
            callId: session.callId,
            targetUserId: session.peer.id,
            sdp: answer,
          });
        }
      }),

      wsClient.on('call:answer', async (raw) => {
        const p = raw as {
          callId: number;
          fromUserId: number;
          sdp: RTCSessionDescriptionInit;
        };
        if (p.callId !== session.callId) return;

        if (session.isGroup) {
          const pc = pcMapRef.current.get(p.fromUserId);
          if (!pc) return;
          await pc.setRemoteDescription(new RTCSessionDescription(p.sdp));
          return;
        }

        if (!pcRef.current) return;
        await pcRef.current.setRemoteDescription(new RTCSessionDescription(p.sdp));
        onUpdateStatus('connected');
      }),

      wsClient.on('call:ice', async (raw) => {
        const p = raw as {
          callId: number;
          fromUserId: number;
          candidate: RTCIceCandidateInit;
        };
        if (p.callId !== session.callId) return;

        const targetPc = session.isGroup
          ? pcMapRef.current.get(p.fromUserId)
          : pcRef.current;
        if (!targetPc) return;
        try {
          await targetPc.addIceCandidate(new RTCIceCandidate(p.candidate));
        } catch {
          // ignore
        }
      }),

      wsClient.on('call:participant', (raw) => {
        const p = raw as {
          callId: number;
          participants: CallParticipantInfo[];
        };
        if (p.callId !== session.callId) return;
        onUpdateParticipants?.(p.participants);
      }),

      wsClient.on('call:status', (raw) => {
        const p = raw as { callId: number; status: string };
        if (p.callId !== session.callId) return;
        if (p.status === 'answered') {
          onUpdateStatus('connected');
        } else if (p.status === 'ended' || p.status === 'declined' || p.status === 'missed') {
          cleanupMedia();
          onClose();
        }
      }),
    ];

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [
    session.callId,
    session.status,
    session.isGroup,
    session.peer.id,
    setupSinglePeerConnection,
    getOrCreateGroupPeerConnection,
    cleanupMedia,
    onClose,
    onUpdateStatus,
    onUpdateParticipants,
  ]);

  // Timer when connected
  useEffect(() => {
    if (session.status !== 'connected') return;
    const t = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(t);
  }, [session.status]);

  // Cleanup on unmount
  useEffect(() => {
    return () => cleanupMedia();
  }, [cleanupMedia]);

  const handleAccept = async () => {
    onUpdateStatus('connected');
    if (session.isGroup) {
      await ensureLocalMedia();
      await apiFetch(`/api/calls/${session.callId}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'answered' }),
      }).catch(() => {});
      return;
    }

    await apiFetch(`/api/calls/${session.callId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'answered' }),
    }).catch(() => {});

    const pc = await setupSinglePeerConnection();
    if (pc.remoteDescription) {
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      wsClient.send('call:answer', {
        callId: session.callId,
        targetUserId: session.peer.id,
        sdp: answer,
      });
    } else {
      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: session.callType === 'video',
      });
      await pc.setLocalDescription(offer);
      wsClient.send('call:offer', {
        callId: session.callId,
        targetUserId: session.peer.id,
        sdp: offer,
      });
    }
  };

  const handleEndOrDecline = async () => {
    const finalStatus =
      session.direction === 'incoming' && session.status === 'ringing'
        ? 'declined'
        : session.status === 'ringing' && !session.isGroup
        ? 'missed'
        : 'ended';

    await apiFetch(`/api/calls/${session.callId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        status: finalStatus,
        durationSec: elapsedRef.current,
      }),
    }).catch(() => {});

    cleanupMedia();
    onClose();
  };

  const toggleMute = () => {
    const next = !muted;
    setMuted(next);
    localStreamRef.current?.getAudioTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const toggleVideo = () => {
    const next = !videoOff;
    setVideoOff(next);
    localStreamRef.current?.getVideoTracks().forEach((t) => {
      t.enabled = !next;
    });
  };

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const secs = String(elapsedSec % 60).padStart(2, '0');

  const otherParticipants = (session.participants || []).filter(
    (p) => p.userId !== currentUserId
  );
  const joinedCount = (session.participants || []).filter(
    (p) => p.status === 'joined'
  ).length;

  return (
    <div className="fixed inset-0 z-50 bg-[#0B141A]/95 backdrop-blur-md flex flex-col items-center justify-between p-5 sm:p-6 select-none">
      {!session.isGroup && <audio ref={remoteAudioRef} autoPlay className="hidden" />}

      <div className="text-center pt-2">
        <p className="text-xs uppercase tracking-wider text-[#00A884] font-semibold flex items-center justify-center gap-1.5">
          {session.isGroup && <Users size={13} />}
          Conogram {session.isGroup ? 'Group ' : ''}
          {session.callType === 'video' ? 'Video' : 'Voice'} Call
        </p>
        <h2 className="font-display text-2xl font-bold text-[#E9EDEF] mt-1">
          {session.isGroup ? session.groupName || 'Group Call' : session.peer.fullName}
        </h2>
        <p className="text-sm text-[#8696A0] mt-1 tabular-nums">
          {session.status === 'ringing'
            ? session.direction === 'incoming'
              ? session.isGroup
                ? `${session.peer.fullName} invited you to join...`
                : 'Incoming call...'
              : session.isGroup
              ? 'Calling group members...'
              : 'Ringing...'
            : session.isGroup
            ? `${joinedCount} in call · ${mins}:${secs}`
            : `${mins}:${secs}`}
        </p>
        {mediaNotice && (
          <p className="text-xs text-amber-300/90 mt-2 max-w-xs mx-auto">
            {mediaNotice}
          </p>
        )}
      </div>

      {/* Center Stage */}
      <div className="relative flex-1 w-full max-w-4xl my-4 flex items-center justify-center min-h-0">
        {session.isGroup ? (
          session.direction === 'incoming' && session.status === 'ringing' ? (
            <div className="flex flex-col items-center gap-4">
              <div className="p-2 rounded-full ring-4 ring-[#00A884]/30">
                <UserAvatar
                  src={session.groupAvatarUrl || session.peer.avatarUrl}
                  name={session.groupName || session.peer.fullName}
                  size={120}
                  isGroup
                />
              </div>
              <p className="text-xs text-[#8696A0]">
                {(session.participants || []).length} group members
              </p>
            </div>
          ) : (
            <div className="w-full h-full max-h-[64vh] overflow-y-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 content-center">
              {/* Self Tile */}
              <div className="relative rounded-2xl overflow-hidden bg-[#111B21] border border-[#00A884]/40 flex flex-col items-center justify-center min-h-[150px] sm:min-h-[190px]">
                {session.callType === 'video' && !videoOff ? (
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center gap-2 p-4">
                    <div className="p-1.5 rounded-full ring-3 ring-[#00A884]/60">
                      <UserAvatar
                        src={currentUserAvatar}
                        name={currentUserName}
                        size={64}
                      />
                    </div>
                    <span className="text-[11px] text-[#00A884]">
                      {muted ? 'Muted' : 'Connected'}
                    </span>
                  </div>
                )}
                <div className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-lg bg-black/65 text-xs text-[#E9EDEF] font-medium">
                  You
                </div>
              </div>

              {/* Other Group Participants */}
              {otherParticipants.map((part) => (
                <RemoteStreamVideo
                  key={part.userId}
                  stream={remoteStreams[part.userId]}
                  participant={part}
                  callType={session.callType}
                />
              ))}
            </div>
          )
        ) : session.callType === 'video' && session.status === 'connected' ? (
          <div className="relative w-full h-full max-h-[60vh] rounded-3xl overflow-hidden bg-[#111B21] border border-[#2A3942] flex items-center justify-center">
            <video
              ref={remoteVideoRef}
              autoPlay
              playsInline
              className="w-full h-full object-cover"
            />
            <video
              ref={localVideoRef}
              autoPlay
              muted
              playsInline
              className="absolute bottom-4 right-4 w-28 sm:w-36 aspect-video rounded-xl object-cover border-2 border-[#2A3942] bg-[#202C33]"
            />
          </div>
        ) : (
          <div className="flex flex-col items-center">
            <div className="p-2 rounded-full ring-4 ring-[#00A884]/30">
              <UserAvatar
                src={session.peer.avatarUrl}
                name={session.peer.fullName}
                size={132}
              />
            </div>
          </div>
        )}
      </div>

      {/* Bottom Controls */}
      <div className="flex items-center gap-4 pb-3">
        {session.direction === 'incoming' && session.status === 'ringing' ? (
          <>
            <button
              type="button"
              onClick={handleEndOrDecline}
              className="w-16 h-16 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-xl cursor-pointer"
              aria-label="Decline call"
            >
              <PhoneOff size={26} />
            </button>
            <button
              type="button"
              onClick={handleAccept}
              className="w-16 h-16 rounded-full bg-[#00A884] hover:bg-[#029475] text-[#111B21] flex items-center justify-center shadow-xl cursor-pointer"
              aria-label={session.isGroup ? 'Join group call' : 'Accept call'}
            >
              <Phone size={26} />
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute microphone' : 'Mute microphone'}
              className={`w-13 h-13 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                muted
                  ? 'bg-[#E9EDEF] text-[#111B21]'
                  : 'bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF]'
              }`}
            >
              {muted ? <MicOff size={22} /> : <Mic size={22} />}
            </button>

            {session.callType === 'video' && (
              <button
                type="button"
                onClick={toggleVideo}
                aria-label={videoOff ? 'Turn camera on' : 'Turn camera off'}
                className={`w-13 h-13 rounded-full flex items-center justify-center cursor-pointer transition-colors ${
                  videoOff
                    ? 'bg-[#E9EDEF] text-[#111B21]'
                    : 'bg-[#202C33] hover:bg-[#2A3942] text-[#E9EDEF]'
                }`}
              >
                {videoOff ? <VideoOff size={22} /> : <Video size={22} />}
              </button>
            )}

            <button
              type="button"
              onClick={handleEndOrDecline}
              aria-label={session.isGroup ? 'Leave group call' : 'End call'}
              className="w-14 h-14 rounded-full bg-red-600 hover:bg-red-500 text-white flex items-center justify-center shadow-xl cursor-pointer"
            >
              <PhoneOff size={24} />
            </button>
          </>
        )}
      </div>
    </div>
  );
}
