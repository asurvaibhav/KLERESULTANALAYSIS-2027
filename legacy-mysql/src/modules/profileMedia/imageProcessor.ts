import crypto from 'node:crypto';
import sharp, { type Metadata } from 'sharp';
import { AppError } from '../../utils/response.js';
import type { MediaKind } from './storage.js';

export type AllowedImageMime = 'image/jpeg' | 'image/png' | 'image/webp';

export const MAX_IMAGE_DIMENSION = 8000;
export const MAX_IMAGE_MEGAPIXELS = 40_000_000;

export const OUTPUT_DIMENSIONS: Record<MediaKind, { width: number; height: number }> = {
  avatar: { width: 512, height: 512 },
  banner: { width: 1600, height: 400 },
};

export interface ProcessedProfileImage {
  buffer: Buffer;
  mimeType: 'image/webp';
  width: number;
  height: number;
  byteSize: number;
  contentHash: string;
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

export function detectImageMimeFromMagicBytes(buffer: Buffer): AllowedImageMime | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_MAGIC)) {
    return 'image/png';
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export async function processProfileImage(
  rawBuffer: Buffer,
  kind: MediaKind,
  maxBytes: number
): Promise<ProcessedProfileImage> {
  if (!Buffer.isBuffer(rawBuffer) || rawBuffer.length === 0) {
    throw new AppError(400, 'INVALID_IMAGE', 'Image file is required.');
  }

  if (rawBuffer.length > maxBytes) {
    const label = kind === 'avatar' ? '2 MB' : '5 MB';
    throw new AppError(
      413,
      'PAYLOAD_TOO_LARGE',
      `This image is too large (max ${label}).`
    );
  }

  const detectedMime = detectImageMimeFromMagicBytes(rawBuffer);
  if (!detectedMime) {
    throw new AppError(400, 'INVALID_IMAGE_TYPE', 'Use a JPG, PNG or WebP image.');
  }

  let metadata: Metadata;
  try {
    metadata = await sharp(rawBuffer, {
      limitInputPixels: MAX_IMAGE_MEGAPIXELS,
      failOn: 'error',
    }).metadata();
  } catch {
    throw new AppError(400, 'INVALID_IMAGE', 'Use a JPG, PNG or WebP image.');
  }

  const expectedFormat =
    detectedMime === 'image/jpeg'
      ? 'jpeg'
      : detectedMime === 'image/png'
      ? 'png'
      : 'webp';

  if (metadata.format !== expectedFormat) {
    throw new AppError(400, 'INVALID_IMAGE_TYPE', 'Use a JPG, PNG or WebP image.');
  }

  const width = metadata.width ?? 0;
  const height = metadata.height ?? 0;
  if (width <= 0 || height <= 0) {
    throw new AppError(400, 'INVALID_IMAGE', 'Use a JPG, PNG or WebP image.');
  }

  if (
    width > MAX_IMAGE_DIMENSION ||
    height > MAX_IMAGE_DIMENSION ||
    width * height > MAX_IMAGE_MEGAPIXELS
  ) {
    throw new AppError(
      422,
      'IMAGE_DIMENSIONS_EXCEEDED',
      'Image dimensions exceed the maximum allowed size (8000 x 8000 / 40 megapixels).'
    );
  }

  const target = OUTPUT_DIMENSIONS[kind];

  // Re-encode unconditionally with sharp: auto-orient via .rotate(), omit .keepMetadata()
  // so all EXIF/ICC/XMP/IPTC metadata is stripped, resize cover to exact canonical dimensions,
  // and encode to WebP quality 85. Never store or serve raw uploaded bytes.
  let outputBuffer: Buffer;
  try {
    outputBuffer = await sharp(rawBuffer, {
      limitInputPixels: MAX_IMAGE_MEGAPIXELS,
      failOn: 'error',
    })
      .rotate()
      .resize(target.width, target.height, {
        fit: 'cover',
        position: 'centre',
      })
      .webp({ quality: 85 })
      .toBuffer();
  } catch {
    throw new AppError(400, 'INVALID_IMAGE', 'Could not decode uploaded image.');
  }

  const contentHash = crypto.createHash('sha256').update(outputBuffer).digest('hex');

  return {
    buffer: outputBuffer,
    mimeType: 'image/webp',
    width: target.width,
    height: target.height,
    byteSize: outputBuffer.length,
    contentHash,
  };
}
