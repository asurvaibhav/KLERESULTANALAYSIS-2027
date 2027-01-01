import type { RowDataPacket } from 'mysql2';
import { pool } from '../../config/db.js';
import { usersRepository } from '../users/repository.js';

export type DbMediaKind = 'AVATAR' | 'BANNER';

export interface ProfileMediaRow {
  user_id: number;
  kind: DbMediaKind;
  storage_key: string;
  mime_type: string;
  width: number;
  height: number;
  byte_size: number;
  content_hash: string;
  crop_json: Record<string, unknown> | null;
  updated_at: Date | string;
}

interface DbProfileMediaPacket extends RowDataPacket {
  user_id: number;
  kind: DbMediaKind;
  storage_key: string;
  mime_type: string;
  width: number;
  height: number;
  byte_size: number;
  content_hash: string;
  crop_json: string | Record<string, unknown> | null;
  updated_at: Date | string;
}

interface DbMediaSummaryPacket extends RowDataPacket {
  kind: DbMediaKind;
  crop_json: string | Record<string, unknown> | null;
  updated_at: Date | string;
}

function parseCropJson(
  raw: string | Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export interface ProfileMediaRepository {
  findMedia(userId: number, kind: DbMediaKind): Promise<ProfileMediaRow | null>;
  findMediaSummary(
    userId: number
  ): Promise<Array<{ kind: DbMediaKind; crop_json: Record<string, unknown> | null; updated_at: Date | string }>>;
  upsertMedia(params: {
    userId: number;
    kind: DbMediaKind;
    storageKey: string;
    mimeType: string;
    width: number;
    height: number;
    byteSize: number;
    contentHash: string;
    cropJson: Record<string, unknown> | null;
  }): Promise<ProfileMediaRow>;
  deleteMedia(userId: number, kind: DbMediaKind): Promise<void>;
  findUserProfileById(userId: number): Promise<Awaited<ReturnType<typeof usersRepository.findById>>>;
}

export const profileMediaRepository: ProfileMediaRepository = {
  async findMedia(userId: number, kind: DbMediaKind): Promise<ProfileMediaRow | null> {
    const [rows] = await pool.execute<DbProfileMediaPacket[]>(
      `SELECT user_id, kind, storage_key, mime_type, width, height, byte_size, content_hash, crop_json, updated_at
       FROM user_profile_media
       WHERE user_id = ? AND kind = ?
       LIMIT 1`,
      [userId, kind]
    );
    const row = rows[0];
    if (!row) return null;
    return {
      user_id: Number(row.user_id),
      kind: row.kind,
      storage_key: row.storage_key,
      mime_type: row.mime_type,
      width: Number(row.width),
      height: Number(row.height),
      byte_size: Number(row.byte_size),
      content_hash: row.content_hash,
      crop_json: parseCropJson(row.crop_json),
      updated_at: row.updated_at,
    };
  },

  async findMediaSummary(userId: number) {
    const [rows] = await pool.execute<DbMediaSummaryPacket[]>(
      `SELECT kind, crop_json, updated_at
       FROM user_profile_media
       WHERE user_id = ?`,
      [userId]
    );
    return rows.map((r) => ({
      kind: r.kind,
      crop_json: parseCropJson(r.crop_json),
      updated_at: r.updated_at,
    }));
  },

  async upsertMedia(params): Promise<ProfileMediaRow> {
    await pool.execute(
      `INSERT INTO user_profile_media
         (user_id, kind, storage_key, mime_type, width, height, byte_size, content_hash, crop_json)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         storage_key = VALUES(storage_key),
         mime_type = VALUES(mime_type),
         width = VALUES(width),
         height = VALUES(height),
         byte_size = VALUES(byte_size),
         content_hash = VALUES(content_hash),
         crop_json = VALUES(crop_json),
         updated_at = CURRENT_TIMESTAMP`,
      [
        params.userId,
        params.kind,
        params.storageKey,
        params.mimeType,
        params.width,
        params.height,
        params.byteSize,
        params.contentHash,
        params.cropJson ? JSON.stringify(params.cropJson) : null,
      ]
    );
    const saved = await this.findMedia(params.userId, params.kind);
    if (!saved) {
      throw new Error('Failed to load saved profile media record.');
    }
    return saved;
  },

  async deleteMedia(userId: number, kind: DbMediaKind): Promise<void> {
    await pool.execute(
      `DELETE FROM user_profile_media WHERE user_id = ? AND kind = ?`,
      [userId, kind]
    );
  },

  async findUserProfileById(userId: number) {
    return usersRepository.findById(userId);
  },
};
