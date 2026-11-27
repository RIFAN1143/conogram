export interface PhotoDimensions {
  width: number;
  height: number;
}

function loadImageFromFile(file: File): Promise<{
  img: HTMLImageElement;
  cleanup: () => void;
}> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        img,
        cleanup: () => URL.revokeObjectURL(objectUrl),
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Unable to read image file.'));
    };
    img.src = objectUrl;
  });
}

export async function getPhotoDimensions(file: File): Promise<PhotoDimensions | null> {
  if (!file.type.startsWith('image/')) return null;
  try {
    const { img, cleanup } = await loadImageFromFile(file);
    const dims = { width: img.naturalWidth, height: img.naturalHeight };
    cleanup();
    return dims.width > 0 && dims.height > 0 ? dims : null;
  } catch {
    return null;
  }
}

export function getEstimatedHdDimensions(
  dims: PhotoDimensions | null
): PhotoDimensions | null {
  if (!dims) return null;
  const maxDim = Math.max(dims.width, dims.height);
  if (maxDim <= 0) return dims;

  if (maxDim < 1920) {
    const targetMax = Math.min(2160, Math.round(maxDim * 2));
    const scale = targetMax / maxDim;
    return {
      width: Math.round(dims.width * scale),
      height: Math.round(dims.height * scale),
    };
  }

  if (maxDim > 3840) {
    const scale = 3840 / maxDim;
    return {
      width: Math.round(dims.width * scale),
      height: Math.round(dims.height * scale),
    };
  }

  return dims;
}

function applySubtleSharpen(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  strength = 0.22
): void {
  if (width * height > 3840 * 3840) return;
  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const src = new Uint8ClampedArray(imgData.data);
    const dst = imgData.data;

    for (let y = 1; y < height - 1; y++) {
      const row = y * width;
      for (let x = 1; x < width - 1; x++) {
        const idx = (row + x) * 4;
        const up = ((row - width) + x) * 4;
        const down = ((row + width) + x) * 4;
        const left = (row + x - 1) * 4;
        const right = (row + x + 1) * 4;

        for (let c = 0; c < 3; c++) {
          const blur =
            (src[up + c] + src[down + c] + src[left + c] + src[right + c]) * 0.25;
          const sharpened = src[idx + c] + (src[idx + c] - blur) * strength;
          dst[idx + c] = sharpened < 0 ? 0 : sharpened > 255 ? 255 : sharpened;
        }
      }
    }

    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Ignore pixel-buffer restrictions if any
  }
}

export async function processPhotoForSend(file: File, isHd: boolean): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') {
    return file;
  }

  let loaded: { img: HTMLImageElement; cleanup: () => void } | null = null;
  try {
    loaded = await loadImageFromFile(file);
    const { img } = loaded;
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;
    if (!srcW || !srcH) return file;

    const maxSrc = Math.max(srcW, srcH);
    let targetW = srcW;
    let targetH = srcH;

    if (isHd) {
      if (maxSrc < 1920) {
        const targetMax = Math.min(2160, Math.round(maxSrc * 2));
        const scale = targetMax / maxSrc;
        targetW = Math.round(srcW * scale);
        targetH = Math.round(srcH * scale);
      } else if (maxSrc > 3840) {
        const scale = 3840 / maxSrc;
        targetW = Math.round(srcW * scale);
        targetH = Math.round(srcH * scale);
      }
    } else {
      if (maxSrc > 1280) {
        const scale = 1280 / maxSrc;
        targetW = Math.round(srcW * scale);
        targetH = Math.round(srcH * scale);
      } else if (file.size <= 450 * 1024) {
        return file;
      }
    }

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = isHd ? 'high' : 'medium';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    if (isHd) {
      applySubtleSharpen(ctx, targetW, targetH, 0.24);
    }

    const preservePng = file.type === 'image/png' && isHd && targetW * targetH <= 2500000;
    const outputMime = preservePng ? 'image/png' : 'image/jpeg';
    const quality = isHd ? 0.95 : 0.8;

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), outputMime, quality)
    );
    if (!blob) return file;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    const ext = preservePng ? 'png' : 'jpg';
    const filename = isHd ? `${baseName}-hd.${ext}` : `${baseName}.${ext}`;
    return new File([blob], filename, { type: outputMime });
  } catch {
    return file;
  } finally {
    loaded?.cleanup();
  }
}

export async function generateImageThumbnail(
  file: File,
  maxDim = 360
): Promise<File | null> {
  if (!file.type.startsWith('image/')) return null;
  let loaded: { img: HTMLImageElement; cleanup: () => void } | null = null;
  try {
    loaded = await loadImageFromFile(file);
    const { img } = loaded;
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight;
    if (!srcW || !srcH) return null;

    const maxSrc = Math.max(srcW, srcH);
    const scale = maxSrc > maxDim ? maxDim / maxSrc : 1;
    const targetW = Math.max(1, Math.round(srcW * scale));
    const targetH = Math.max(1, Math.round(srcH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'medium';
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.76)
    );
    if (!blob) return null;

    const baseName = file.name.replace(/\.[^.]+$/, '') || 'thumb';
    return new File([blob], `${baseName}-thumb.jpg`, { type: 'image/jpeg' });
  } catch {
    return null;
  } finally {
    loaded?.cleanup();
  }
}

export function generateVideoThumbnail(
  file: File,
  maxDim = 480
): Promise<{ thumbFile: File; width: number; height: number } | null> {
  if (!file.type.startsWith('video/')) return Promise.resolve(null);
  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    let settled = false;

    const finish = (
      result: { thumbFile: File; width: number; height: number } | null
    ) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.onloadedmetadata = null;
      video.onseeked = null;
      video.onerror = null;
      try {
        video.pause();
        video.removeAttribute('src');
        video.load();
      } catch {
        // ignore
      }
      URL.revokeObjectURL(objectUrl);
      resolve(result);
    };

    const timer = window.setTimeout(() => finish(null), 5000);

    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    video.onerror = () => finish(null);

    video.onloadedmetadata = () => {
      const dur = Number.isFinite(video.duration) ? video.duration : 0;
      const seekTime = dur > 0 ? Math.min(0.5, dur * 0.25) : 0;
      try {
        video.currentTime = seekTime;
      } catch {
        finish(null);
      }
    };

    video.onseeked = () => {
      try {
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) {
          finish(null);
          return;
        }
        const maxSrc = Math.max(vw, vh);
        const scale = maxSrc > maxDim ? maxDim / maxSrc : 1;
        const tw = Math.max(1, Math.round(vw * scale));
        const th = Math.max(1, Math.round(vh * scale));

        const canvas = document.createElement('canvas');
        canvas.width = tw;
        canvas.height = th;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          finish(null);
          return;
        }
        ctx.drawImage(video, 0, 0, tw, th);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              finish(null);
              return;
            }
            const baseName = file.name.replace(/\.[^.]+$/, '') || 'video';
            const thumbFile = new File([blob], `${baseName}-thumb.jpg`, {
              type: 'image/jpeg',
            });
            finish({ thumbFile, width: vw, height: vh });
          },
          'image/jpeg',
          0.76
        );
      } catch {
        finish(null);
      }
    };

    video.src = objectUrl;
  });
}

export async function prepareMediaForUpload(
  file: File,
  kind: 'image' | 'video',
  isHd = false
): Promise<{
  file: File;
  thumbnail: File | null;
  width?: number;
  height?: number;
}> {
  if (kind === 'image') {
    const processed = await processPhotoForSend(file, isHd);
    const [dims, thumbnail] = await Promise.all([
      getPhotoDimensions(processed),
      generateImageThumbnail(processed, 360),
    ]);
    return {
      file: processed,
      thumbnail,
      width: dims?.width,
      height: dims?.height,
    };
  }

  const videoThumb = await generateVideoThumbnail(file, 480);
  return {
    file,
    thumbnail: videoThumb?.thumbFile ?? null,
    width: videoThumb?.width,
    height: videoThumb?.height,
  };
}
