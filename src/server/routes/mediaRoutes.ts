import crypto from 'node:crypto';
import fs from 'node:fs';
import { performance } from 'node:perf_hooks';
import { Router } from 'express';
import { and, eq, gt, sql } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import {
  conversationMembers,
  conversations,
  mediaFiles,
  messageReceipts,
  messages,
  stories,
} from '../../db/schema.ts';
import { requireAuth, requireMediaAuth, type AuthRequest } from '../auth.ts';
import {
  areUsersBlocked,
  buildMediaThumbUrl,
  mediaMetadataColumns,
} from '../helpers.ts';
import { emitToConversation } from '../realtime.ts';
import {
  generateThumbnailForFile,
  hasUploadOnDisk,
  readUploadAsBase64,
  resolveUploadBuffer,
  resolveUploadPath,
  uploadMiddleware,
} from '../storage.ts';

const router = Router();

function parseByteRange(
  rangeHeader: string | undefined,
  totalSize: number
): { start: number; end: number } | 'unsatisfiable' | null {
  if (!rangeHeader || !rangeHeader.startsWith('bytes=')) return null;
  const spec = rangeHeader.slice(6).split(',')[0]?.trim();
  if (!spec) return null;
  const dashIdx = spec.indexOf('-');
  if (dashIdx === -1) return 'unsatisfiable';

  const startStr = spec.slice(0, dashIdx).trim();
  const endStr = spec.slice(dashIdx + 1).trim();

  if (!startStr && !endStr) return 'unsatisfiable';
  if (totalSize <= 0) return 'unsatisfiable';

  if (!startStr) {
    const suffixLen = Number(endStr);
    if (!Number.isInteger(suffixLen) || suffixLen <= 0) return 'unsatisfiable';
    const start = Math.max(0, totalSize - suffixLen);
    return { start, end: totalSize - 1 };
  }

  const start = Number(startStr);
  const end = endStr ? Number(endStr) : totalSize - 1;
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end < start ||
    start >= totalSize
  ) {
    return 'unsatisfiable';
  }
  return { start, end: Math.min(end, totalSize - 1) };
}

function cleanupTempFiles(files: Express.Multer.File[]) {
  for (const f of files) {
    try {
      const p = resolveUploadPath(f.filename);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch {
      // ignore cleanup errors
    }
  }
}

router.post(
  '/upload',
  requireAuth,
  uploadMiddleware.fields([
    { name: 'file', maxCount: 1 },
    { name: 'thumbnail', maxCount: 1 },
  ]),
  async (req: AuthRequest, res) => {
    const fileMap = (req.files as Record<string, Express.Multer.File[]> | undefined) || {};
    const file = fileMap.file?.[0];
    const thumbFile = fileMap.thumbnail?.[0];
    const allUploaded = [file, thumbFile].filter((f): f is Express.Multer.File => Boolean(f));

    try {
      const me = req.authUser!;
      if (!file) {
        cleanupTempFiles(allUploaded);
        return res.status(400).json({ error: 'No file provided.' });
      }

      const scope =
        req.body.scope === 'avatar' ||
        req.body.scope === 'group_avatar' ||
        req.body.scope === 'channel_avatar' ||
        req.body.scope === 'story'
          ? String(req.body.scope)
          : 'message';

      let conversationId: number | null = null;
      if (req.body.conversationId) {
        conversationId = Number(req.body.conversationId);
        if (!Number.isInteger(conversationId) || conversationId <= 0) {
          cleanupTempFiles(allUploaded);
          return res.status(400).json({ error: 'Invalid conversation ID.' });
        }

        const [conv] = await db
          .select({ id: conversations.id, type: conversations.type })
          .from(conversations)
          .where(eq(conversations.id, conversationId))
          .limit(1);

        if (!conv) {
          cleanupTempFiles(allUploaded);
          return res.status(404).json({ error: 'Conversation not found.' });
        }

        if (conv.type === 'channel') {
          if (!me.isAdmin) {
            cleanupTempFiles(allUploaded);
            return res.status(403).json({ error: 'Only Conogram can upload media to channels.' });
          }
        } else {
          const [membership] = await db
            .select({
              id: conversationMembers.id,
              isLocked: conversationMembers.isLocked,
            })
            .from(conversationMembers)
            .where(
              and(
                eq(conversationMembers.conversationId, conversationId),
                eq(conversationMembers.userId, me.id)
              )
            )
            .limit(1);

          if (!membership) {
            cleanupTempFiles(allUploaded);
            return res.status(403).json({ error: 'You are not a member of this conversation.' });
          }
          if (membership.isLocked && !req.chatsUnlocked) {
            cleanupTempFiles(allUploaded);
            return res.status(423).json({
              error: 'This chat is locked. Unlock it to upload media.',
              code: 'CHAT_LOCKED',
            });
          }
        }
      }

      const durationMs = req.body.durationMs ? Number(req.body.durationMs) : null;
      const rawWidth = req.body.width ? Number(req.body.width) : null;
      const rawHeight = req.body.height ? Number(req.body.height) : null;
      const width =
        rawWidth && Number.isInteger(rawWidth) && rawWidth > 0 && rawWidth <= 16384
          ? rawWidth
          : null;
      const height =
        rawHeight && Number.isInteger(rawHeight) && rawHeight > 0 && rawHeight <= 16384
          ? rawHeight
          : null;

      let waveform: number[] | null = null;
      if (typeof req.body.waveform === 'string' && req.body.waveform.trim()) {
        try {
          const parsed = JSON.parse(req.body.waveform) as unknown;
          if (Array.isArray(parsed)) {
            waveform = parsed
              .slice(0, 64)
              .map((v) => Math.max(0.05, Math.min(1, Number(v) || 0.1)));
          }
        } catch {
          waveform = null;
        }
      }

      const isHd =
        req.body.isHd === 'true' ||
        req.body.isHd === true ||
        req.body.isHd === '1';

      const validThumb =
        thumbFile &&
        thumbFile.mimetype.startsWith('image/') &&
        thumbFile.size > 0 &&
        thumbFile.size <= 1024 * 1024
          ? thumbFile
          : null;
      if (thumbFile && !validThumb) {
        cleanupTempFiles([thumbFile]);
      }

      const uuid = crypto.randomUUID();
      const [inserted] = await db
        .insert(mediaFiles)
        .values({
          uuid,
          uploaderId: me.id,
          conversationId,
          scope,
          storageFilename: file.filename,
          originalName: file.originalname,
          mimeType: file.mimetype,
          sizeBytes: file.size,
          durationMs: Number.isFinite(durationMs) ? durationMs : null,
          waveform,
          isHd,
          width,
          height,
          thumbStorageFilename: validThumb ? validThumb.filename : null,
          thumbMimeType: validThumb ? validThumb.mimetype : null,
          thumbSizeBytes: validThumb ? validThumb.size : null,
          thumbDataBase64: validThumb ? readUploadAsBase64(validThumb.filename, 1024 * 1024) : null,
          dataBase64: readUploadAsBase64(file.filename),
        })
        .returning(mediaMetadataColumns);

      // Non-blocking background thumbnail pre-generation if client did not provide one
      if (
        !validThumb &&
        (file.mimetype.startsWith('image/') || file.mimetype.startsWith('video/'))
      ) {
        const sourcePath = resolveUploadPath(file.filename);
        void generateThumbnailForFile(inserted.uuid, sourcePath, inserted.mimeType)
          .then(async (generated) => {
            if (!generated) return;
            await db
              .update(mediaFiles)
              .set({
                thumbStorageFilename: generated.thumbFilename,
                thumbMimeType: generated.mimeType,
                thumbSizeBytes: generated.sizeBytes,
                thumbDataBase64: readUploadAsBase64(generated.thumbFilename, 1024 * 1024),
              })
              .where(eq(mediaFiles.id, inserted.id));
          })
          .catch(() => {});
      }

      res.json({
        media: {
          id: inserted.id,
          uuid: inserted.uuid,
          url: `/api/media/${inserted.uuid}`,
          thumbUrl: buildMediaThumbUrl(inserted.uuid, inserted.mimeType, false),
          width: inserted.width ?? null,
          height: inserted.height ?? null,
          originalName: inserted.originalName,
          mimeType: inserted.mimeType,
          sizeBytes: inserted.sizeBytes,
          durationMs: inserted.durationMs,
          waveform: inserted.waveform,
          isHd: Boolean(inserted.isHd),
        },
      });
    } catch (error) {
      cleanupTempFiles(allUploaded);
      console.error('Media upload error:', error);
      res.status(500).json({ error: 'Unable to upload file.' });
    }
  }
);

router.get('/:uuid', requireMediaAuth, async (req: AuthRequest, res) => {
  const tStart = performance.now();
  try {
    const me = req.authUser!;
    const uuid = String(req.params.uuid || '').trim();
    if (!uuid) {
      return res.status(400).json({ error: 'Invalid media identifier.' });
    }

    const [media] = await db
      .select(mediaMetadataColumns)
      .from(mediaFiles)
      .where(eq(mediaFiles.uuid, uuid))
      .limit(1);

    if (!media) {
      return res.status(404).json({ error: 'Media not found.' });
    }

    // Block direct access to any View Once media!
    const [viewOnceMsg] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.mediaId, media.id), eq(messages.isViewOnce, true)))
      .limit(1);

    if (viewOnceMsg) {
      return res.status(403).json({
        error: 'View Once media cannot be accessed through the standard media endpoint.',
      });
    }

    let belongsToLockedChat = false;

    if (media.scope === 'message' && media.conversationId) {
      const [conv] = await db
        .select({ type: conversations.type })
        .from(conversations)
        .where(eq(conversations.id, media.conversationId))
        .limit(1);

      if (conv?.type !== 'channel') {
        const [membership] = await db
          .select({
            id: conversationMembers.id,
            isLocked: conversationMembers.isLocked,
          })
          .from(conversationMembers)
          .where(
            and(
              eq(conversationMembers.conversationId, media.conversationId),
              eq(conversationMembers.userId, me.id)
            )
          )
          .limit(1);

        if (!membership) {
          const forwardedMsgs = await db
            .select({
              conversationId: messages.conversationId,
              convType: conversations.type,
              isLocked: conversationMembers.isLocked,
            })
            .from(messages)
            .innerJoin(conversations, eq(messages.conversationId, conversations.id))
            .leftJoin(
              conversationMembers,
              and(
                eq(conversationMembers.conversationId, messages.conversationId),
                eq(conversationMembers.userId, me.id)
              )
            )
            .where(eq(messages.mediaId, media.id));

          const accessible = forwardedMsgs.filter(
            (m) => m.convType === 'channel' || m.isLocked !== null
          );
          if (accessible.length === 0) {
            return res.status(403).json({ error: 'Access denied.' });
          }
          const hasAccessibleMsg = accessible.some(
            (m) => m.convType === 'channel' || !m.isLocked || Boolean(req.chatsUnlocked)
          );
          if (!hasAccessibleMsg) {
            return res.status(423).json({
              error: 'This attachment belongs to a locked chat.',
              code: 'CHAT_LOCKED',
            });
          }
          belongsToLockedChat = accessible.every((m) => m.convType !== 'channel' && Boolean(m.isLocked));
        } else if (membership.isLocked) {
          belongsToLockedChat = true;
          if (!req.chatsUnlocked) {
            const otherRefs = await db
              .select({
                convType: conversations.type,
                isLocked: conversationMembers.isLocked,
              })
              .from(messages)
              .innerJoin(conversations, eq(messages.conversationId, conversations.id))
              .leftJoin(
                conversationMembers,
                and(
                  eq(conversationMembers.conversationId, messages.conversationId),
                  eq(conversationMembers.userId, me.id)
                )
              )
              .where(eq(messages.mediaId, media.id));

            const hasUnlockedRef = otherRefs.some(
              (r) => r.convType === 'channel' || (r.isLocked !== null && !r.isLocked)
            );
            if (!hasUnlockedRef) {
              return res.status(423).json({
                error: 'This attachment belongs to a locked chat.',
                code: 'CHAT_LOCKED',
              });
            }
            belongsToLockedChat = false;
          }
        }
      }
    }

    if (media.scope === 'group_avatar' && media.conversationId) {
      const [membership] = await db
        .select({ isLocked: conversationMembers.isLocked })
        .from(conversationMembers)
        .where(
          and(
            eq(conversationMembers.conversationId, media.conversationId),
            eq(conversationMembers.userId, me.id)
          )
        )
        .limit(1);
      if (membership?.isLocked) {
        belongsToLockedChat = true;
        if (!req.chatsUnlocked) {
          return res.status(423).json({
            error: 'This attachment belongs to a locked chat.',
            code: 'CHAT_LOCKED',
          });
        }
      }
    }

    if (media.scope === 'wallpaper' && media.uploaderId !== me.id) {
      return res.status(403).json({ error: 'Access denied.' });
    }

    if (media.scope === 'story' && media.uploaderId !== me.id) {
      const blocked = await areUsersBlocked(me.id, media.uploaderId);
      if (blocked) {
        return res.status(403).json({ error: 'Access denied.' });
      }
      const [activeStory] = await db
        .select({ id: stories.id })
        .from(stories)
        .where(and(eq(stories.mediaId, media.id), gt(stories.expiresAt, new Date())))
        .limit(1);
      if (!activeStory) {
        return res.status(410).json({ error: 'This story has expired.' });
      }
    }

    const tAuthDone = performance.now();

    const isThumbRequested =
      req.query.variant === 'thumb' &&
      (media.mimeType.startsWith('image/') || media.mimeType.startsWith('video/'));

    let serveFilePath: string | null = null;
    let serveBuffer: Buffer | null = null;
    let serveMimeType = media.mimeType;
    let serveSizeBytes = media.sizeBytes;
    let servingThumb = false;

    if (isThumbRequested) {
      if (media.thumbStorageFilename) {
        const diskThumb = hasUploadOnDisk(media.thumbStorageFilename);
        if (diskThumb) {
          serveFilePath = diskThumb;
          serveMimeType = media.thumbMimeType || 'image/jpeg';
          serveSizeBytes = media.thumbSizeBytes || fs.statSync(diskThumb).size;
          servingThumb = true;
        } else {
          const [thumbRow] = await db
            .select({ thumbDataBase64: mediaFiles.thumbDataBase64 })
            .from(mediaFiles)
            .where(eq(mediaFiles.id, media.id))
            .limit(1);
          const resolvedThumb = resolveUploadBuffer(
            media.thumbStorageFilename,
            thumbRow?.thumbDataBase64
          );
          if (resolvedThumb.buffer || fs.existsSync(resolvedThumb.filePath)) {
            serveFilePath = fs.existsSync(resolvedThumb.filePath) ? resolvedThumb.filePath : null;
            serveBuffer = serveFilePath ? null : resolvedThumb.buffer;
            serveMimeType = media.thumbMimeType || 'image/jpeg';
            serveSizeBytes =
              media.thumbSizeBytes ||
              (serveFilePath ? fs.statSync(serveFilePath).size : serveBuffer?.byteLength || 0);
            servingThumb = true;
          }
        }
      }

      // Lazily generate thumbnail for legacy un-thumbnailed image/video if missing
      if (!servingThumb) {
        let sourcePath = hasUploadOnDisk(media.storageFilename);
        if (!sourcePath) {
          const [srcRow] = await db
            .select({ dataBase64: mediaFiles.dataBase64 })
            .from(mediaFiles)
            .where(eq(mediaFiles.id, media.id))
            .limit(1);
          const resolvedSrc = resolveUploadBuffer(media.storageFilename, srcRow?.dataBase64);
          if (fs.existsSync(resolvedSrc.filePath)) {
            sourcePath = resolvedSrc.filePath;
          }
        }
        if (sourcePath) {
          const generated = await generateThumbnailForFile(
            media.uuid,
            sourcePath,
            media.mimeType
          );
          if (generated) {
            serveFilePath = generated.thumbPath;
            serveMimeType = generated.mimeType;
            serveSizeBytes = generated.sizeBytes;
            servingThumb = true;
            void db
              .update(mediaFiles)
              .set({
                thumbStorageFilename: generated.thumbFilename,
                thumbMimeType: generated.mimeType,
                thumbSizeBytes: generated.sizeBytes,
                thumbDataBase64: readUploadAsBase64(generated.thumbFilename, 1024 * 1024),
              })
              .where(eq(mediaFiles.id, media.id))
              .catch(() => {});
          }
        }
      }
    }

    // Serve full media (either not thumb variant, or thumb generation couldn't run e.g. synthetic bytes)
    if (!servingThumb) {
      const diskPath = hasUploadOnDisk(media.storageFilename);
      if (diskPath) {
        serveFilePath = diskPath;
        serveSizeBytes = fs.statSync(diskPath).size;
      } else {
        const [dataRow] = await db
          .select({ dataBase64: mediaFiles.dataBase64 })
          .from(mediaFiles)
          .where(eq(mediaFiles.id, media.id))
          .limit(1);
        const resolved = resolveUploadBuffer(media.storageFilename, dataRow?.dataBase64);
        if (fs.existsSync(resolved.filePath)) {
          serveFilePath = resolved.filePath;
          serveSizeBytes = fs.statSync(resolved.filePath).size;
        } else if (resolved.buffer) {
          serveBuffer = resolved.buffer;
          serveSizeBytes = resolved.buffer.byteLength;
        } else {
          return res.status(404).json({ error: 'Media file missing from storage.' });
        }
      }
    }

    const etag = `"${media.uuid}-${servingThumb ? 'thumb' : 'full'}-${serveSizeBytes}"`;
    const cacheControl = belongsToLockedChat
      ? 'private, no-store'
      : 'private, max-age=86400, immutable';
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', cacheControl);
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader(
      'Server-Timing',
      `auth;dur=${(tAuthDone - tStart).toFixed(1)}, total;dur=${(performance.now() - tStart).toFixed(1)}`
    );

    const ifNoneMatch = req.headers['if-none-match'];
    if (
      !belongsToLockedChat &&
      typeof ifNoneMatch === 'string' &&
      ifNoneMatch.includes(etag) &&
      !req.headers.range
    ) {
      return res.status(304).end();
    }

    res.setHeader('Content-Type', serveMimeType);
    const disposition =
      req.query.download === '1'
        ? `attachment; filename="${encodeURIComponent(media.originalName)}"`
        : `inline; filename="${encodeURIComponent(media.originalName)}"`;
    res.setHeader('Content-Disposition', disposition);

    const parsedRange = parseByteRange(req.headers.range, serveSizeBytes);
    if (parsedRange === 'unsatisfiable') {
      res.setHeader('Content-Range', `bytes */${serveSizeBytes}`);
      return res.status(416).end();
    }

    if (parsedRange) {
      const { start, end } = parsedRange;
      const chunkLength = end - start + 1;
      res.status(206);
      res.setHeader('Content-Range', `bytes ${start}-${end}/${serveSizeBytes}`);
      res.setHeader('Content-Length', String(chunkLength));

      if (serveBuffer) {
        return res.send(serveBuffer.subarray(start, end + 1));
      }
      const stream = fs.createReadStream(serveFilePath!, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(500).end();
        } else {
          res.destroy();
        }
      });
      return stream.pipe(res);
    }

    res.setHeader('Content-Length', String(serveSizeBytes));
    if (serveBuffer) {
      return res.send(serveBuffer);
    }
    const stream = fs.createReadStream(serveFilePath!);
    stream.on('error', () => {
      if (!res.headersSent) {
        res.status(500).end();
      } else {
        res.destroy();
      }
    });
    return stream.pipe(res);
  } catch (error) {
    console.error('Serve media error:', error);
    res.status(500).json({ error: 'Unable to retrieve media.' });
  }
});

router.post('/view-once/:messageId', requireAuth, async (req: AuthRequest, res) => {
  try {
    const me = req.authUser!;
    const messageId = Number(req.params.messageId);
    if (!Number.isInteger(messageId) || messageId <= 0) {
      return res.status(400).json({ error: 'Invalid message ID.' });
    }

    const [msg] = await db
      .select()
      .from(messages)
      .where(eq(messages.id, messageId))
      .limit(1);

    if (!msg || msg.deletedForEveryone || !msg.isViewOnce || !msg.mediaId) {
      return res.status(404).json({ error: 'View Once media not found.' });
    }

    const [membership] = await db
      .select({
        id: conversationMembers.id,
        isLocked: conversationMembers.isLocked,
      })
      .from(conversationMembers)
      .where(
        and(
          eq(conversationMembers.conversationId, msg.conversationId),
          eq(conversationMembers.userId, me.id)
        )
      )
      .limit(1);

    if (!membership) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    if (membership.isLocked && !req.chatsUnlocked) {
      return res.status(423).json({
        error: 'This chat is locked. Unlock it to view this media.',
        code: 'CHAT_LOCKED',
      });
    }

    if (msg.senderId === me.id) {
      return res.status(403).json({
        error: 'Senders cannot re-open View Once media after sending.',
      });
    }

    const openedNow = await db.transaction(async (tx) => {
      await tx
        .insert(messageReceipts)
        .values({
          messageId: msg.id,
          userId: me.id,
          deliveredAt: new Date(),
          readAt: new Date(),
        })
        .onConflictDoNothing();

      const updated = await tx
        .update(messageReceipts)
        .set({
          viewOnceOpenedAt: new Date(),
          readAt: sql`COALESCE(${messageReceipts.readAt}, NOW())`,
          deliveredAt: sql`COALESCE(${messageReceipts.deliveredAt}, NOW())`,
        })
        .where(
          and(
            eq(messageReceipts.messageId, msg.id),
            eq(messageReceipts.userId, me.id),
            sql`${messageReceipts.viewOnceOpenedAt} IS NULL`
          )
        )
        .returning({ id: messageReceipts.id });

      return updated.length > 0;
    });

    if (!openedNow) {
      return res.status(410).json({
        error: 'This View Once media has already been opened and is no longer available.',
      });
    }

    const [media] = await db
      .select(mediaMetadataColumns)
      .from(mediaFiles)
      .where(eq(mediaFiles.id, msg.mediaId))
      .limit(1);

    if (!media) {
      return res.status(404).json({ error: 'Media file not found.' });
    }

    let diskPath = hasUploadOnDisk(media.storageFilename);
    let fallbackBuffer: Buffer | null = null;
    if (!diskPath) {
      const [dataRow] = await db
        .select({ dataBase64: mediaFiles.dataBase64 })
        .from(mediaFiles)
        .where(eq(mediaFiles.id, media.id))
        .limit(1);
      const resolved = resolveUploadBuffer(media.storageFilename, dataRow?.dataBase64);
      if (fs.existsSync(resolved.filePath)) {
        diskPath = resolved.filePath;
      } else {
        fallbackBuffer = resolved.buffer;
      }
    }

    if (!fallbackBuffer && !diskPath) {
      return res.status(404).json({ error: 'Media file missing from storage.' });
    }

    await emitToConversation(msg.conversationId, 'view_once:opened', {
      conversationId: msg.conversationId,
      messageId: msg.id,
      openedByUserId: me.id,
      openedAt: new Date().toISOString(),
    });

    res.setHeader('Content-Type', media.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('Pragma', 'no-cache');
    if (fallbackBuffer) {
      return res.send(fallbackBuffer);
    }
    res.sendFile(diskPath!);
  } catch (error) {
    console.error('View Once open error:', error);
    res.status(500).json({ error: 'Unable to open View Once media.' });
  }
});

export default router;
