import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../../config/env.js';
import { AppError } from '../../utils/response.js';

export type MediaKind = 'avatar' | 'banner';

/**
 * StorageDriver abstraction so profile media persistence can switch cleanly
 * from LocalStorageDriver (disk under UPLOAD_DIR) to an S3/GCS object driver
 * without changing controller or service logic.
 */
export interface StorageDriver {
  putObject(storageKey: string, buffer: Buffer): Promise<void>;
  readObject(storageKey: string): Promise<Buffer | null>;
  deleteObject(storageKey: string): Promise<void>;
}

const VALID_STORAGE_KEY_REGEX = /^\d+\/(avatar|banner)-[a-f0-9]{64}\.webp$/;
const VALID_CONTENT_HASH_REGEX = /^[a-f0-9]{64}$/;

/**
 * Builds an immutable, server-controlled relative storage key.
 * User-supplied filenames are never accepted.
 */
export function buildProfileStorageKey(
  userId: number,
  kind: MediaKind,
  contentHash: string
): string {
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new AppError(400, 'INVALID_USER_ID', 'Invalid user identifier.');
  }
  if (kind !== 'avatar' && kind !== 'banner') {
    throw new AppError(400, 'INVALID_MEDIA_KIND', 'Invalid media kind.');
  }
  if (!VALID_CONTENT_HASH_REGEX.test(contentHash)) {
    throw new AppError(500, 'INVALID_HASH', 'Invalid content digest.');
  }
  return `${userId}/${kind}-${contentHash}.webp`;
}

export class LocalStorageDriver implements StorageDriver {
  private readonly getRootDir: () => string;

  constructor(rootDirProvider?: string | (() => string)) {
    if (typeof rootDirProvider === 'function') {
      this.getRootDir = rootDirProvider;
    } else if (typeof rootDirProvider === 'string') {
      const fixed = path.resolve(rootDirProvider);
      this.getRootDir = () => fixed;
    } else {
      this.getRootDir = () =>
        process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : env.media.uploadDir;
    }
  }

  public resolveSafePath(storageKey: string): string {
    if (!VALID_STORAGE_KEY_REGEX.test(storageKey)) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Invalid profile media key.');
    }
    const root = path.resolve(this.getRootDir());
    const resolved = path.resolve(root, storageKey);
    if (!resolved.startsWith(root + path.sep)) {
      throw new AppError(400, 'INVALID_STORAGE_KEY', 'Storage key escapes upload root.');
    }
    return resolved;
  }

  async putObject(storageKey: string, buffer: Buffer): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    const parentDir = path.dirname(targetPath);
    await fs.mkdir(parentDir, { recursive: true });
    const tmpPath = path.join(parentDir, `.tmp-${crypto.randomUUID()}.webp`);
    try {
      await fs.writeFile(tmpPath, buffer, { mode: 0o640 });
      await fs.rename(tmpPath, targetPath);
    } catch (err) {
      await fs.unlink(tmpPath).catch(() => undefined);
      throw err;
    }
  }

  async readObject(storageKey: string): Promise<Buffer | null> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      return await fs.readFile(targetPath);
    } catch (err) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr?.code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  async deleteObject(storageKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(storageKey);
    try {
      await fs.unlink(targetPath);
    } catch (err) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr?.code !== 'ENOENT') {
        throw err;
      }
    }
  }
}

export const defaultStorageDriver: StorageDriver = new LocalStorageDriver();
