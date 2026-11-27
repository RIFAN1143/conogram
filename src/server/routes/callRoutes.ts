import { Router } from 'express';
import { and, desc, eq, inArray, or } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  callLogs,
  callParticipants,
  conversationMembers,
  groups,
  conversations,
  users,
} from '../../db/schema.ts';
import { requireAuth, type AuthRequest } from '../auth.ts';
import { applyUserPrivacy, areUsersBlocked, getAliasMap } from '../helpers.ts';
import { emitToUser, isUserOnline } from '../realtime.ts';

const router = Router();

const VALID_CALL_STATUSES = new Set(['answered', 'missed', 'declined', 'ended']);

async function getFormattedParticipantsForViewer(callId: number, viewerId: number) {
  const rows = await db
    .select()
    .from(callParticipants)
    .where(eq(callParticipants.callId, callId));
  if (rows.length === 0) return [];

  const userIds = rows.map((r) => r.userId);
  const [userRows, aliasMap] = await Promise.all([
    db.select().from(users).where(inArray(users.id, userIds)),
    getAliasMap(viewerId, userIds),
  ]);
  const userMap = new Map(userRows.map((u) => [u.id, u]));

  return rows
    .map((r) => {
      const u = userMap.get(r.userId);
      if (!u) return null;
      const pub = applyUserPrivacy(u, r.userId === viewerId, false, aliasMap.get(r.userId));
      return {
        userId: r.userId,
        fullName: pub.fullName,
        avatarUrl: pub.avatarUrl,
        role: r.role as 'caller' | 'callee',
        status: r.status as 'ringing' | 'joined' | 'declined' | 'missed' | 'left',
        isOnline: pub.isOnline,
      };
    })
    .filter((p): p is NonNullable<typeof p> => p !== null);
}

router.get('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;

    const myParticipantEntries = await db
      .select({ callId: callParticipants.callId })
      .from(callParticipants)
      .where(eq(callParticipants.userId, me.id));
    const myGroupCallIds = myParticipantEntries.map((p) => p.callId);

    const rows = await db
      .select()
      .from(callLogs)
      .where(
        myGroupCallIds.length > 0
          ? or(
              eq(callLogs.callerId, me.id),
              eq(callLogs.calleeId, me.id),
              inArray(callLogs.id, myGroupCallIds)
            )
          : or(eq(callLogs.callerId, me.id), eq(callLogs.calleeId, me.id))
      )
      .orderBy(desc(callLogs.startedAt))
      .limit(60);

    if (rows.length === 0) {
      return res.json({ calls: [] });
    }

    const groupCallIds = rows.filter((r) => r.isGroup).map((r) => r.id);
    const groupConvIds = rows
      .filter((r) => r.isGroup && r.conversationId)
      .map((r) => r.conversationId as number);

    const [allGroupParticipants, groupRows] = await Promise.all([
      groupCallIds.length > 0
        ? db
            .select()
            .from(callParticipants)
            .where(inArray(callParticipants.callId, groupCallIds))
        : Promise.resolve([]),
      groupConvIds.length > 0
        ? db
            .select()
            .from(groups)
            .where(inArray(groups.conversationId, groupConvIds))
        : Promise.resolve([]),
    ]);

    const groupByConvId = new Map(groupRows.map((g) => [g.conversationId, g]));
    const participantsByCallId = new Map<number, typeof allGroupParticipants>();
    for (const p of allGroupParticipants) {
      const list = participantsByCallId.get(p.callId) || [];
      list.push(p);
      participantsByCallId.set(p.callId, list);
    }

    const peerIdSet = new Set<number>();
    for (const r of rows) {
      peerIdSet.add(r.callerId);
      if (r.calleeId) peerIdSet.add(r.calleeId);
    }
    for (const p of allGroupParticipants) {
      peerIdSet.add(p.userId);
    }

    const allUserIds = Array.from(peerIdSet);
    const [peerUsers, aliasMap] = await Promise.all([
      allUserIds.length > 0
        ? db.select().from(users).where(inArray(users.id, allUserIds))
        : Promise.resolve([]),
      allUserIds.length > 0
        ? getAliasMap(me.id, allUserIds)
        : Promise.resolve(new Map<number, string>()),
    ]);
    const userMap = new Map(peerUsers.map((u) => [u.id, u]));

    const calls = rows
      .map((r) => {
        const direction = r.callerId === me.id ? 'outgoing' : 'incoming';

        if (r.isGroup) {
          const caller = userMap.get(r.callerId);
          if (!caller) return null;
          const parts = participantsByCallId.get(r.id) || [];
          const myPart = parts.find((p) => p.userId === me.id);
          const grp = r.conversationId ? groupByConvId.get(r.conversationId) : undefined;
          const publicCaller = applyUserPrivacy(
            caller,
            r.callerId === me.id,
            false,
            aliasMap.get(r.callerId),
            me.isAdmin
          );

          const formattedParticipants = parts
            .map((p) => {
              const u = userMap.get(p.userId);
              if (!u) return null;
              const pub = applyUserPrivacy(
                u,
                p.userId === me.id,
                false,
                aliasMap.get(p.userId)
              );
              return {
                userId: p.userId,
                fullName: pub.fullName,
                avatarUrl: pub.avatarUrl,
                role: p.role as 'caller' | 'callee',
                status: p.status as 'ringing' | 'joined' | 'declined' | 'missed' | 'left',
                isOnline: pub.isOnline,
              };
            })
            .filter((p): p is NonNullable<typeof p> => p !== null);

          let effectiveStatus = r.status as
            | 'ringing'
            | 'answered'
            | 'missed'
            | 'declined'
            | 'ended';
          if (myPart) {
            if (myPart.status === 'declined') effectiveStatus = 'declined';
            else if (myPart.status === 'missed') effectiveStatus = 'missed';
            else if (myPart.status === 'joined' && r.status === 'ringing') {
              effectiveStatus = 'answered';
            }
          }

          return {
            id: r.id,
            direction,
            callType: r.callType as 'voice' | 'video',
            status: effectiveStatus,
            seenByCallee: myPart ? myPart.seenByUser : true,
            isGroup: true,
            conversationId: r.conversationId,
            groupName: grp?.name || 'Group Call',
            groupAvatarUrl: grp?.avatarUrl || null,
            participants: formattedParticipants,
            durationSec: r.durationSec,
            startedAt: r.startedAt.toISOString(),
            endedAt: r.endedAt ? r.endedAt.toISOString() : null,
            peer: publicCaller,
          };
        }

        const peerId = r.callerId === me.id ? r.calleeId : r.callerId;
        if (!peerId) return null;
        const peer = userMap.get(peerId);
        if (!peer) return null;
        const publicPeer = applyUserPrivacy(
          peer,
          false,
          false,
          aliasMap.get(peerId),
          me.isAdmin
        );
        return {
          id: r.id,
          direction,
          callType: r.callType as 'voice' | 'video',
          status: r.status as 'ringing' | 'answered' | 'missed' | 'declined' | 'ended',
          seenByCallee: r.seenByCallee,
          isGroup: false,
          conversationId: r.conversationId,
          durationSec: r.durationSec,
          startedAt: r.startedAt.toISOString(),
          endedAt: r.endedAt ? r.endedAt.toISOString() : null,
          peer: publicPeer,
        };
      })
      .filter((c): c is NonNullable<typeof c> => c !== null);

    res.json({ calls });
  } catch (error) {
    console.error('Fetch call logs error:', error);
    res.status(500).json({ error: 'Unable to load call history.' });
  }
});

router.post('/', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const callType = req.body.callType === 'video' ? 'video' : 'voice';
    const conversationId = req.body.conversationId ? Number(req.body.conversationId) : null;
    const isGroupRequest =
      Boolean(req.body.isGroup) || (!req.body.targetUserId && Boolean(conversationId));

    if (isGroupRequest) {
      if (!conversationId || !Number.isInteger(conversationId) || conversationId <= 0) {
        return res.status(400).json({ error: 'Valid group conversation is required.' });
      }

      const [conv] = await db
        .select()
        .from(conversations)
        .where(eq(conversations.id, conversationId))
        .limit(1);

      if (!conv || conv.type !== 'group') {
        return res.status(404).json({ error: 'Group conversation not found.' });
      }

      const members = await db
        .select()
        .from(conversationMembers)
        .where(eq(conversationMembers.conversationId, conversationId));

      if (!members.some((m) => m.userId === me.id)) {
        return res.status(403).json({ error: 'You are not a member of this group.' });
      }

      const otherMembers = members.filter((m) => m.userId !== me.id);
      if (otherMembers.length === 0) {
        return res.status(400).json({ error: 'Add at least one more member to start a group call.' });
      }

      const [grp] = await db
        .select()
        .from(groups)
        .where(eq(groups.conversationId, conversationId))
        .limit(1);

      const now = new Date();
      const [created] = await db
        .insert(callLogs)
        .values({
          callerId: me.id,
          calleeId: null,
          conversationId,
          isGroup: true,
          callType,
          status: 'ringing',
          seenByCallee: true,
        })
        .returning();

      await db.insert(callParticipants).values([
        {
          callId: created.id,
          userId: me.id,
          role: 'caller',
          status: 'joined',
          seenByUser: true,
          joinedAt: now,
        },
        ...otherMembers.map((m) => ({
          callId: created.id,
          userId: m.userId,
          role: 'callee',
          status: 'ringing',
          seenByUser: false,
        })),
      ]);

      let onlineCount = 0;
      for (const m of otherMembers) {
        if (!isUserOnline(m.userId)) continue;
        onlineCount++;
        const [recipientAliases, recipientParticipants] = await Promise.all([
          getAliasMap(m.userId, [me.id]),
          getFormattedParticipantsForViewer(created.id, m.userId),
        ]);
        const callerForRecipient = applyUserPrivacy(
          me,
          false,
          false,
          recipientAliases.get(me.id)
        );
        emitToUser(m.userId, 'call:incoming', {
          callId: created.id,
          callType,
          isGroup: true,
          conversationId,
          groupName: grp?.name || 'Group Call',
          groupAvatarUrl: grp?.avatarUrl || null,
          caller: callerForRecipient,
          participants: recipientParticipants,
          startedAt: created.startedAt.toISOString(),
        });
      }

      const callerParticipants = await getFormattedParticipantsForViewer(created.id, me.id);
      const callerSelf = applyUserPrivacy(me, true, false);

      return res.status(201).json({
        call: {
          id: created.id,
          direction: 'outgoing',
          callType: created.callType as 'voice' | 'video',
          status: created.status,
          seenByCallee: true,
          isGroup: true,
          conversationId,
          groupName: grp?.name || 'Group Call',
          groupAvatarUrl: grp?.avatarUrl || null,
          participants: callerParticipants,
          durationSec: created.durationSec,
          startedAt: created.startedAt.toISOString(),
          endedAt: null,
          peer: callerSelf,
        },
        peerOnline: onlineCount > 0,
        onlineCount,
      });
    }

    // 1-on-1 Private Call
    const targetUserId = Number(req.body.targetUserId);
    if (!Number.isInteger(targetUserId) || targetUserId <= 0 || targetUserId === me.id) {
      return res.status(400).json({ error: 'Valid recipient user is required.' });
    }

    const [target] = await db
      .select()
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);
    if (!target) {
      return res.status(404).json({ error: 'User not found.' });
    }

    if (target.isAdmin && !me.isAdmin) {
      return res.status(403).json({ error: 'This account cannot receive calls.' });
    }

    const blocked = await areUsersBlocked(me.id, targetUserId);
    if (blocked) {
      return res.status(403).json({ error: 'Cannot call this user because of a block.' });
    }

    const [created] = await db
      .insert(callLogs)
      .values({
        callerId: me.id,
        calleeId: targetUserId,
        conversationId:
          conversationId && Number.isInteger(conversationId) ? conversationId : null,
        isGroup: false,
        callType,
        status: 'ringing',
      })
      .returning();

    const [callerAliasMap, calleeAliasMap] = await Promise.all([
      getAliasMap(me.id, [targetUserId]),
      getAliasMap(targetUserId, [me.id]),
    ]);

    const peerForCaller = applyUserPrivacy(
      target,
      false,
      false,
      callerAliasMap.get(targetUserId),
      me.isAdmin
    );
    const callerForCallee = applyUserPrivacy(
      me,
      false,
      false,
      calleeAliasMap.get(me.id),
      target.isAdmin
    );

    const peerOnline = isUserOnline(targetUserId);
    if (peerOnline) {
      emitToUser(targetUserId, 'call:incoming', {
        callId: created.id,
        callType,
        isGroup: false,
        caller: callerForCallee,
        startedAt: created.startedAt.toISOString(),
      });
    }

    res.status(201).json({
      call: {
        id: created.id,
        direction: 'outgoing',
        callType: created.callType as 'voice' | 'video',
        status: created.status,
        seenByCallee: created.seenByCallee,
        isGroup: false,
        conversationId: created.conversationId,
        durationSec: created.durationSec,
        startedAt: created.startedAt.toISOString(),
        endedAt: null,
        peer: peerForCaller,
      },
      peerOnline,
    });
  } catch (error) {
    console.error('Initiate call error:', error);
    res.status(500).json({ error: 'Unable to initiate call.' });
  }
});

router.post('/mark-seen', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    await Promise.all([
      db
        .update(callLogs)
        .set({ seenByCallee: true })
        .where(and(eq(callLogs.calleeId, me.id), eq(callLogs.seenByCallee, false))),
      db
        .update(callParticipants)
        .set({ seenByUser: true })
        .where(
          and(
            eq(callParticipants.userId, me.id),
            eq(callParticipants.seenByUser, false)
          )
        ),
    ]);

    res.json({ ok: true });
  } catch (error) {
    console.error('Mark calls seen error:', error);
    res.status(500).json({ error: 'Unable to mark calls as seen.' });
  }
});

router.patch('/:id', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const callId = Number(req.params.id);
    const status = String(req.body.status || '');
    const durationSec = Math.max(0, Math.min(86400, Math.floor(Number(req.body.durationSec) || 0)));

    if (!Number.isInteger(callId) || callId <= 0 || !VALID_CALL_STATUSES.has(status)) {
      return res.status(400).json({ error: 'Invalid call update payload.' });
    }

    const [existing] = await db
      .select()
      .from(callLogs)
      .where(eq(callLogs.id, callId))
      .limit(1);

    if (!existing) {
      return res.status(404).json({ error: 'Call record not found.' });
    }

    if (existing.isGroup) {
      const allParts = await db
        .select()
        .from(callParticipants)
        .where(eq(callParticipants.callId, callId));
      const myPart = allParts.find((p) => p.userId === me.id);
      if (!myPart) {
        return res.status(403).json({ error: 'Access denied.' });
      }

      const now = new Date();

      if (status === 'answered') {
        await db
          .update(callParticipants)
          .set({
            status: 'joined',
            seenByUser: true,
            joinedAt: myPart.joinedAt || now,
          })
          .where(eq(callParticipants.id, myPart.id));

        if (existing.status === 'ringing') {
          await db
            .update(callLogs)
            .set({ status: 'answered' })
            .where(eq(callLogs.id, callId));
        }

        for (const p of allParts) {
          const localized = await getFormattedParticipantsForViewer(callId, p.userId);
          emitToUser(p.userId, 'call:participant', {
            callId,
            userId: me.id,
            participantStatus: 'joined',
            participants: localized,
          });
          emitToUser(p.userId, 'call:status', {
            callId,
            status: 'answered',
            seenByCallee: p.userId === me.id ? true : undefined,
            isGroup: true,
            byUserId: me.id,
          });
        }

        return res.json({
          call: {
            id: callId,
            status: 'answered',
            seenByCallee: true,
            isGroup: true,
            durationSec: existing.durationSec,
            endedAt: null,
          },
        });
      }

      if (status === 'declined') {
        await db
          .update(callParticipants)
          .set({ status: 'declined', seenByUser: true, leftAt: now })
          .where(eq(callParticipants.id, myPart.id));

        const otherNonCallers = allParts.filter(
          (p) => p.userId !== me.id && p.role !== 'caller'
        );
        const anyRemainingActiveOrRinging = otherNonCallers.some(
          (p) => p.status === 'ringing' || p.status === 'joined'
        );

        if (!anyRemainingActiveOrRinging) {
          await db
            .update(callLogs)
            .set({ status: 'declined', endedAt: now, durationSec: 0 })
            .where(eq(callLogs.id, callId));

          for (const p of allParts) {
            emitToUser(p.userId, 'call:status', {
              callId,
              status: 'declined',
              seenByCallee: p.userId === me.id ? true : undefined,
              isGroup: true,
              durationSec: 0,
              byUserId: me.id,
            });
          }

          return res.json({
            call: {
              id: callId,
              status: 'declined',
              seenByCallee: true,
              isGroup: true,
              durationSec: 0,
              endedAt: now.toISOString(),
            },
          });
        }

        for (const p of allParts) {
          const localized = await getFormattedParticipantsForViewer(callId, p.userId);
          emitToUser(p.userId, 'call:participant', {
            callId,
            userId: me.id,
            participantStatus: 'declined',
            participants: localized,
          });
        }

        return res.json({
          call: {
            id: callId,
            status: existing.status,
            seenByCallee: true,
            isGroup: true,
            durationSec: existing.durationSec,
            endedAt: null,
          },
        });
      }

      // status === 'ended' or 'missed'
      const nextPartStatus = status === 'missed' ? 'missed' : 'left';
      await db
        .update(callParticipants)
        .set({ status: nextPartStatus, seenByUser: true, leftAt: now })
        .where(eq(callParticipants.id, myPart.id));

      const others = allParts.filter((p) => p.userId !== me.id);
      const stillJoined = others.filter((p) => p.status === 'joined');
      const stillRinging = others.filter((p) => p.status === 'ringing');

      if (stillJoined.length === 0) {
        const callerCanceledEarly =
          me.id === existing.callerId &&
          existing.status === 'ringing' &&
          stillRinging.length > 0;
        const finalLogStatus = callerCanceledEarly ? 'missed' : status === 'missed' ? 'missed' : 'ended';

        if (stillRinging.length > 0) {
          await db
            .update(callParticipants)
            .set({ status: 'missed' })
            .where(
              and(
                eq(callParticipants.callId, callId),
                eq(callParticipants.status, 'ringing')
              )
            );
        }

        await db
          .update(callLogs)
          .set({
            status: finalLogStatus,
            durationSec,
            endedAt: now,
          })
          .where(eq(callLogs.id, callId));

        for (const p of allParts) {
          emitToUser(p.userId, 'call:status', {
            callId,
            status: finalLogStatus,
            seenByCallee: p.userId === me.id ? true : undefined,
            isGroup: true,
            durationSec,
            byUserId: me.id,
          });
        }

        return res.json({
          call: {
            id: callId,
            status: finalLogStatus,
            seenByCallee: true,
            isGroup: true,
            durationSec,
            endedAt: now.toISOString(),
          },
        });
      }

      // Other people are still in the group call
      for (const p of allParts) {
        const localized = await getFormattedParticipantsForViewer(callId, p.userId);
        emitToUser(p.userId, 'call:participant', {
          callId,
          userId: me.id,
          participantStatus: nextPartStatus,
          participants: localized,
        });
      }

      return res.json({
        call: {
          id: callId,
          status: existing.status,
          seenByCallee: true,
          isGroup: true,
          durationSec,
          endedAt: null,
        },
      });
    }

    // 1-on-1 Private Call
    if (existing.callerId !== me.id && existing.calleeId !== me.id) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    const ended = status === 'ended' || status === 'missed' || status === 'declined';
    const shouldMarkSeen =
      existing.seenByCallee ||
      status === 'answered' ||
      status === 'declined' ||
      (status === 'ended' && existing.calleeId === me.id);

    const [updated] = await db
      .update(callLogs)
      .set({
        status,
        seenByCallee: shouldMarkSeen,
        durationSec: ended ? durationSec : existing.durationSec,
        endedAt: ended ? new Date() : existing.endedAt,
      })
      .where(eq(callLogs.id, callId))
      .returning();

    const otherUserId = existing.callerId === me.id ? existing.calleeId : existing.callerId;
    if (otherUserId) {
      emitToUser(otherUserId, 'call:status', {
        callId: updated.id,
        status: updated.status,
        seenByCallee: updated.seenByCallee,
        durationSec: updated.durationSec,
        byUserId: me.id,
      });
    }
    emitToUser(me.id, 'call:status', {
      callId: updated.id,
      status: updated.status,
      seenByCallee: updated.seenByCallee,
      durationSec: updated.durationSec,
      byUserId: me.id,
    });

    res.json({
      call: {
        id: updated.id,
        status: updated.status,
        seenByCallee: updated.seenByCallee,
        isGroup: false,
        durationSec: updated.durationSec,
        endedAt: updated.endedAt ? updated.endedAt.toISOString() : null,
      },
    });
  } catch (error) {
    console.error('Update call error:', error);
    res.status(500).json({ error: 'Unable to update call.' });
  }
});

export default router;
