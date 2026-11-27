import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import multer from 'multer';

export const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');

if (!fs.existsSync(UPLOADS_ROOT)) {
  fs.mkdirSync(UPLOADS_ROOT, { recursive: true });
}

const ALLOWED_MIME_PREFIXES = ['image/', 'video/', 'audio/'];
const ALLOWED_EXACT_MIMES = new Set([
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/zip',
  'application/x-zip-compressed',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/json',
]);

export function isAllowedMime(mime: string): boolean {
  const normalized = mime.toLowerCase().split(';')[0].trim();
  if (ALLOWED_MIME_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return true;
  }
  return ALLOWED_EXACT_MIMES.has(normalized);
}

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/quicktime': '.mov',
  'audio/webm': '.webm',
  'audio/ogg': '.ogg',
  'audio/mp4': '.m4a',
  'audio/mpeg': '.mp3',
  'audio/wav': '.wav',
  'application/pdf': '.pdf',
  'text/plain': '.txt',
  'application/zip': '.zip',
};

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, UPLOADS_ROOT);
  },
  filename: (_req, file, cb) => {
    const cleanMime = file.mimetype.toLowerCase().split(';')[0].trim();
    const fallbackExt = path.extname(file.originalname || '').replace(/[^a-zA-Z0-9.]/g, '').slice(0, 10);
    const ext = MIME_TO_EXT[cleanMime] || fallbackExt || '.bin';
    const randomName = `${Date.now()}-${crypto.randomUUID()}${ext}`;
    cb(null, randomName);
  },
});

export const uploadMiddleware = multer({
  storage,
  limits: {
    fileSize: 25 * 1024 * 1024, // 25 MB limit
  },
  fileFilter: (_req, file, cb) => {
    if (isAllowedMime(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Unsupported file type.'));
    }
  },
});

export function resolveUploadPath(storageFilename: string): string {
  const baseName = path.basename(storageFilename);
  const resolved = path.resolve(UPLOADS_ROOT, baseName);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep)) {
    throw new Error('Invalid file path.');
  }
  return resolved;
}

export function readUploadAsBase64(
  storageFilename: string,
  maxBytes = 15 * 1024 * 1024
): string | null {
  try {
    const filePath = resolveUploadPath(storageFilename);
    if (!fs.existsSync(filePath)) return null;
    const stat = fs.statSync(filePath);
    if (stat.size > maxBytes) return null;
    return fs.readFileSync(filePath).toString('base64');
  } catch {
    return null;
  }
}

export function hasUploadOnDisk(storageFilename: string): string | null {
  try {
    const filePath = resolveUploadPath(storageFilename);
    return fs.existsSync(filePath) ? filePath : null;
  } catch {
    return null;
  }
}

export function resolveUploadBuffer(
  storageFilename: string,
  dataBase64: string | null | undefined
): { filePath: string; buffer: Buffer | null } {
  const filePath = resolveUploadPath(storageFilename);
  if (fs.existsSync(filePath)) {
    return { filePath, buffer: null };
  }
  if (!dataBase64) {
    return { filePath, buffer: null };
  }
  try {
    const buffer = Buffer.from(dataBase64, 'base64');
    try {
      if (!fs.existsSync(UPLOADS_ROOT)) {
        fs.mkdirSync(UPLOADS_ROOT, { recursive: true });
      }
      fs.writeFileSync(filePath, buffer);
    } catch {
      // Ignore write-back error if filesystem is read-only; buffer is still returned
    }
    return { filePath, buffer };
  } catch {
    return { filePath, buffer: null };
  }
}

const execFileAsync = promisify(execFile);
const thumbInFlight = new Map<string, Promise<GeneratedThumbResult | null>>();

export interface GeneratedThumbResult {
  thumbFilename: string;
  thumbPath: string;
  mimeType: string;
  sizeBytes: number;
}

export async function generateThumbnailForFile(
  uuid: string,
  sourcePath: string,
  mimeType: string
): Promise<GeneratedThumbResult | null> {
  const cleanMime = mimeType.toLowerCase().split(';')[0].trim();
  const isImage = cleanMime.startsWith('image/');
  const isVideo = cleanMime.startsWith('video/');
  if (!isImage && !isVideo) return null;

  const key = `${uuid}:${sourcePath}`;
  const existing = thumbInFlight.get(key);
  if (existing) return existing;

  const task = (async (): Promise<GeneratedThumbResult | null> => {
    try {
      if (!fs.existsSync(sourcePath)) return null;
      const thumbFilename = `thumb-${uuid}.jpg`;
      const thumbPath = resolveUploadPath(thumbFilename);

      if (fs.existsSync(thumbPath)) {
        const stat = fs.statSync(thumbPath);
        if (stat.size > 0) {
          return {
            thumbFilename,
            thumbPath,
            mimeType: 'image/jpeg',
            sizeBytes: stat.size,
          };
        }
      }

      if (isVideo) {
        try {
          await execFileAsync(
            'ffmpeg',
            [
              '-y',
              '-ss',
              '0.5',
              '-i',
              sourcePath,
              '-vframes',
              '1',
              '-vf',
              'scale=480:-2',
              '-q:v',
              '6',
              thumbPath,
            ],
            { timeout: 12000 }
          );
        } catch {
          // Retry at 0s if video is shorter than 0.5s
          await execFileAsync(
            'ffmpeg',
            [
              '-y',
              '-i',
              sourcePath,
              '-vframes',
              '1',
              '-vf',
              'scale=480:-2',
              '-q:v',
              '6',
              thumbPath,
            ],
            { timeout: 12000 }
          );
        }
      } else {
        await execFileAsync(
          'convert',
          [
            `${sourcePath}[0]`,
            '-auto-orient',
            '-thumbnail',
            '360x360>',
            '-strip',
            '-quality',
            '78',
            thumbPath,
          ],
          { timeout: 10000 }
        );
      }

      if (!fs.existsSync(thumbPath)) return null;
      const stat = fs.statSync(thumbPath);
      if (stat.size <= 0) return null;

      return {
        thumbFilename,
        thumbPath,
        mimeType: 'image/jpeg',
        sizeBytes: stat.size,
      };
    } catch {
      return null;
    } finally {
      thumbInFlight.delete(key);
    }
  })();

  thumbInFlight.set(key, task);
  return task;
}
