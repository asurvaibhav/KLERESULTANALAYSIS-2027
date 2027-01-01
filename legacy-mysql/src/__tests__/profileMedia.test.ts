import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import sharp from 'sharp';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

interface MockUserRecord {
  id: number;
  college_id: number | null;
  username: string;
  email: string;
  phone: string | null;
  full_name: string;
  designation: string;
  department: string;
  employee_code: string;
  account_status: 'invited' | 'active' | 'inactive' | 'locked';
  must_change_password: number;
  created_via: 'SELF_SIGNUP' | 'ADMIN' | 'SEED';
  activated_at: string | null;
  failed_login_count: number;
  locked_until: string | null;
  last_login_at: string | null;
  roles: string[];
  scopes: Array<{
    id: number;
    user_id: number;
    scope_type: 'course' | 'year' | 'semester' | 'division' | 'subject' | 'offering';
    scope_record_id: number;
    scope_label: string;
    access_level: 'READ' | 'WRITE';
    valid_from: string;
    valid_to: string | null;
    is_active: number;
  }>;
}

interface MockMediaRecord {
  user_id: number;
  kind: 'AVATAR' | 'BANNER';
  storage_key: string;
  mime_type: string;
  width: number;
  height: number;
  byte_size: number;
  content_hash: string;
  crop_json: string | null;
  updated_at: Date;
}

interface MockAuditRecord {
  actor_user_id: number;
  actor_name: string;
  actor_role: string;
  action_code: string;
  entity_name: string;
  entity_record_id: string;
  course_id: number | null;
  old_value_snapshot: string | null;
  new_value_snapshot: string | null;
  source: string;
  remarks: string;
}

const mockStore = vi.hoisted(() => ({
  users: [] as MockUserRecord[],
  media: new Map<string, MockMediaRecord>(),
  auditLogs: [] as MockAuditRecord[],
}));

vi.mock('../config/db.js', () => ({
  pingDatabase: vi.fn(async () => true),
  pool: {
    execute: vi.fn(async (sql: string, params: unknown[] = []) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();

      if (normalized.includes('FROM users WHERE id = ?')) {
        const userId = Number(params[0]);
        const u = mockStore.users.find((item) => item.id === userId);
        return [u ? [u] : [], []];
      }

      if (normalized.includes('FROM users u') && normalized.includes('WHERE u.id = ?')) {
        const userId = Number(params[0]);
        const u = mockStore.users.find((item) => item.id === userId);
        if (!u) return [[], []];
        return [[{ ...u, role_codes: u.roles.join(',') }], []];
      }

      if (normalized.includes('FROM user_roles ur INNER JOIN roles r')) {
        const userId = Number(params[0]);
        const u = mockStore.users.find((item) => item.id === userId);
        return [u ? u.roles.map((role_code) => ({ role_code })) : [], []];
      }

      if (normalized.includes('FROM user_roles ur INNER JOIN role_permissions rp')) {
        return [[], []];
      }

      if (normalized.includes('FROM user_data_scopes WHERE user_id = ?')) {
        const userId = Number(params[0]);
        const u = mockStore.users.find((item) => item.id === userId);
        return [u ? u.scopes : [], []];
      }

      if (normalized.includes('FROM faculty_offering_assignments foa')) {
        return [[], []];
      }

      if (
        normalized.startsWith(
          'SELECT user_id, kind, storage_key, mime_type, width, height, byte_size, content_hash, crop_json, updated_at FROM user_profile_media'
        )
      ) {
        const userId = Number(params[0]);
        const kind = String(params[1]) as 'AVATAR' | 'BANNER';
        const row = mockStore.media.get(`${userId}:${kind}`);
        return [row ? [row] : [], []];
      }

      if (
        normalized.startsWith(
          'SELECT kind, crop_json, updated_at FROM user_profile_media WHERE user_id = ?'
        )
      ) {
        const userId = Number(params[0]);
        const rows: MockMediaRecord[] = [];
        for (const row of mockStore.media.values()) {
          if (row.user_id === userId) rows.push(row);
        }
        return [rows, []];
      }

      if (normalized.startsWith('INSERT INTO user_profile_media')) {
        const [
          userId,
          kind,
          storageKey,
          mimeType,
          width,
          height,
          byteSize,
          contentHash,
          cropJson,
        ] = params as [
          number,
          'AVATAR' | 'BANNER',
          string,
          string,
          number,
          number,
          number,
          string,
          string | null,
        ];
        const record: MockMediaRecord = {
          user_id: Number(userId),
          kind,
          storage_key: storageKey,
          mime_type: mimeType,
          width: Number(width),
          height: Number(height),
          byte_size: Number(byteSize),
          content_hash: contentHash,
          crop_json: cropJson,
          updated_at: new Date(),
        };
        mockStore.media.set(`${userId}:${kind}`, record);
        return [{ affectedRows: 1 }, []];
      }

      if (normalized.startsWith('DELETE FROM user_profile_media')) {
        const userId = Number(params[0]);
        const kind = String(params[1]) as 'AVATAR' | 'BANNER';
        mockStore.media.delete(`${userId}:${kind}`);
        return [{ affectedRows: 1 }, []];
      }

      if (normalized.startsWith('INSERT INTO audit_logs')) {
        const [
          actor_user_id,
          actor_name,
          actor_role,
          action_code,
          entity_name,
          entity_record_id,
          course_id,
          old_value_snapshot,
          new_value_snapshot,
          source,
          remarks,
        ] = params as [
          number,
          string,
          string,
          string,
          string,
          string,
          number | null,
          string | null,
          string | null,
          string,
          string,
        ];
        mockStore.auditLogs.push({
          actor_user_id,
          actor_name,
          actor_role,
          action_code,
          entity_name,
          entity_record_id,
          course_id,
          old_value_snapshot,
          new_value_snapshot,
          source,
          remarks,
        });
        return [{ insertId: mockStore.auditLogs.length }, []];
      }

      return [[], []];
    }),
  },
}));

import { app } from '../app.js';
import { env } from '../config/env.js';

function seedUsers(): void {
  mockStore.users = [
    {
      id: 1,
      college_id: 1,
      username: 'superadmin',
      email: 'superadmin@kle.edu',
      phone: '+919845000001',
      full_name: 'Dr. Vishwanath Patil',
      designation: 'Trust Director',
      department: 'Administration',
      employee_code: 'KLE-001',
      account_status: 'active',
      must_change_password: 0,
      created_via: 'SEED',
      activated_at: null,
      failed_login_count: 0,
      locked_until: null,
      last_login_at: null,
      roles: ['SUPER_ADMIN'],
      scopes: [],
    },
    {
      id: 2,
      college_id: 1,
      username: 'admin.bca',
      email: 'admin@kle.edu',
      phone: '+919845000002',
      full_name: 'Dr. Sunita Kulkarni',
      designation: 'College Admin (BCA)',
      department: 'Computer Applications',
      employee_code: 'KLE-002',
      account_status: 'active',
      must_change_password: 0,
      created_via: 'SEED',
      activated_at: null,
      failed_login_count: 0,
      locked_until: null,
      last_login_at: null,
      roles: ['COLLEGE_ADMIN'],
      scopes: [
        {
          id: 1,
          user_id: 2,
          scope_type: 'course',
          scope_record_id: 1,
          scope_label: 'BCA',
          access_level: 'WRITE',
          valid_from: '2026-01-01',
          valid_to: null,
          is_active: 1,
        },
      ],
    },
    {
      id: 5,
      college_id: 1,
      username: 'faculty.bca',
      email: 'ravi.joshi@kle.edu',
      phone: '+919845000005',
      full_name: 'Prof. Ravi Joshi',
      designation: 'Assistant Professor',
      department: 'Computer Applications',
      employee_code: 'KLE-005',
      account_status: 'active',
      must_change_password: 0,
      created_via: 'SEED',
      activated_at: null,
      failed_login_count: 0,
      locked_until: null,
      last_login_at: null,
      roles: ['FACULTY'],
      scopes: [
        {
          id: 2,
          user_id: 5,
          scope_type: 'course',
          scope_record_id: 1,
          scope_label: 'BCA',
          access_level: 'WRITE',
          valid_from: '2026-01-01',
          valid_to: null,
          is_active: 1,
        },
      ],
    },
    {
      id: 7,
      college_id: 1,
      username: 'faculty.mba',
      email: 'kavita.hegde@kle.edu',
      phone: '+919845000007',
      full_name: 'Dr. Kavita Hegde',
      designation: 'Associate Professor',
      department: 'Management Studies',
      employee_code: 'KLE-007',
      account_status: 'active',
      must_change_password: 0,
      created_via: 'SEED',
      activated_at: null,
      failed_login_count: 0,
      locked_until: null,
      last_login_at: null,
      roles: ['FACULTY'],
      scopes: [
        {
          id: 3,
          user_id: 7,
          scope_type: 'course',
          scope_record_id: 4,
          scope_label: 'MBA',
          access_level: 'WRITE',
          valid_from: '2026-01-01',
          valid_to: null,
          is_active: 1,
        },
      ],
    },
    {
      id: 8,
      college_id: 1,
      username: 'faculty.invited',
      email: 'invited@kle.edu',
      phone: '+919845000008',
      full_name: 'Prof. Mahesh Kamat',
      designation: 'Lecturer',
      department: 'Computer Applications',
      employee_code: 'KLE-008',
      account_status: 'invited',
      must_change_password: 1,
      created_via: 'ADMIN',
      activated_at: null,
      failed_login_count: 0,
      locked_until: null,
      last_login_at: null,
      roles: ['FACULTY'],
      scopes: [
        {
          id: 4,
          user_id: 8,
          scope_type: 'course',
          scope_record_id: 1,
          scope_label: 'BCA',
          access_level: 'WRITE',
          valid_from: '2026-01-01',
          valid_to: null,
          is_active: 1,
        },
      ],
    },
    {
      id: 9,
      college_id: 1,
      username: 'faculty.pendingpwd',
      email: 'pending@kle.edu',
      phone: '+919845000009',
      full_name: 'Prof. Pending Password',
      designation: 'Lecturer',
      department: 'Computer Applications',
      employee_code: 'KLE-009',
      account_status: 'active',
      must_change_password: 1,
      created_via: 'ADMIN',
      activated_at: null,
      failed_login_count: 0,
      locked_until: null,
      last_login_at: null,
      roles: ['FACULTY'],
      scopes: [
        {
          id: 5,
          user_id: 9,
          scope_type: 'course',
          scope_record_id: 1,
          scope_label: 'BCA',
          access_level: 'WRITE',
          valid_from: '2026-01-01',
          valid_to: null,
          is_active: 1,
        },
      ],
    },
  ];
}

function signAccessToken(userId: number): string {
  const user = mockStore.users.find((u) => u.id === userId);
  return jwt.sign(
    {
      tokenType: 'ACCESS',
      userId,
      collegeId: user?.college_id ?? 1,
      username: user?.username ?? `user${userId}`,
      fullName: user?.full_name ?? `User ${userId}`,
      roles: user?.roles ?? ['FACULTY'],
      permissions: [],
      scopes: [],
    },
    env.jwt.accessSecret,
    { expiresIn: '15m' }
  );
}

describe('Profile Media API security & processing (Supertest)', () => {
  let tempUploadDir: string;

  beforeAll(async () => {
    tempUploadDir = await fs.mkdtemp(path.join(os.tmpdir(), 'kle-profile-media-'));
    process.env.UPLOAD_DIR = tempUploadDir;
  });

  afterAll(async () => {
    delete process.env.UPLOAD_DIR;
    if (tempUploadDir) {
      await fs.rm(tempUploadDir, { recursive: true, force: true });
    }
  });

  beforeEach(async () => {
    seedUsers();
    mockStore.media.clear();
    mockStore.auditLogs = [];
    const entries = await fs.readdir(tempUploadDir);
    await Promise.all(
      entries.map((entry) =>
        fs.rm(path.join(tempUploadDir, entry), { recursive: true, force: true })
      )
    );
  });

  it('1 & 7. Owner uploads valid JPEG -> saves 512x512 WebP with no EXIF and serves it with caching & security headers', async () => {
    const jpegWithExif = await sharp({
      create: {
        width: 900,
        height: 700,
        channels: 3,
        background: { r: 224, g: 122, b: 20 },
      },
    })
      .withExif({ IFD0: { Copyright: 'SECRET_EXIF_DATA', Make: 'ConfidentialCam' } })
      .jpeg({ quality: 90 })
      .toBuffer();

    const inputMeta = await sharp(jpegWithExif).metadata();
    expect(inputMeta.exif).toBeDefined();

    const token = signAccessToken(5);
    const putRes = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', jpegWithExif, {
        filename: '../../evil-path.jpg',
        contentType: 'image/jpeg',
      });

    expect(putRes.status).toBe(200);
    expect(putRes.body.success).toBe(true);
    expect(putRes.body.data.mimeType).toBe('image/webp');
    expect(putRes.body.data.width).toBe(512);
    expect(putRes.body.data.height).toBe(512);

    const savedRecord = mockStore.media.get('5:AVATAR');
    expect(savedRecord).toBeDefined();
    expect(savedRecord!.storage_key).toMatch(/^5\/avatar-[a-f0-9]{64}\.webp$/);

    const diskPath = path.join(tempUploadDir, savedRecord!.storage_key);
    const savedBytes = await fs.readFile(diskPath);
    const outputMeta = await sharp(savedBytes).metadata();

    expect(outputMeta.format).toBe('webp');
    expect(outputMeta.width).toBe(512);
    expect(outputMeta.height).toBe(512);
    expect(outputMeta.exif).toBeUndefined();
    expect(outputMeta.xmp).toBeUndefined();
    expect(outputMeta.iptc).toBeUndefined();

    // Verify GET /me/profile exposes hasAvatar and updatedAt
    const profileRes = await request(app)
      .get('/api/v1/users/me/profile')
      .set('Authorization', `Bearer ${token}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.data.hasAvatar).toBe(true);
    expect(profileRes.body.data.hasBanner).toBe(false);
    expect(profileRes.body.data.avatarUpdatedAt).toBeTruthy();

    // Verify GET /:id/avatar serves WebP with ETag, Cache-Control, nosniff, and 304 support
    const getRes = await request(app)
      .get('/api/v1/users/5/avatar')
      .set('Authorization', `Bearer ${token}`);
    expect(getRes.status).toBe(200);
    expect(getRes.headers['content-type']).toMatch(/^image\/webp/);
    expect(getRes.headers['cache-control']).toBe('private, max-age=86400');
    expect(getRes.headers['x-content-type-options']).toBe('nosniff');
    expect(getRes.headers['content-disposition']).toBe('inline; filename="profile.webp"');
    expect(getRes.headers['etag']).toBe(`"${savedRecord!.content_hash}"`);

    const notModifiedRes = await request(app)
      .get('/api/v1/users/5/avatar')
      .set('Authorization', `Bearer ${token}`)
      .set('If-None-Match', `"${savedRecord!.content_hash}"`);
    expect(notModifiedRes.status).toBe(304);

    // Verify audit event emitted without raw image data or filename
    expect(mockStore.auditLogs).toHaveLength(1);
    expect(mockStore.auditLogs[0].action_code).toBe('PROFILE_PICTURE_UPDATED');
    expect(mockStore.auditLogs[0].course_id).toBe(1);
    expect(JSON.stringify(mockStore.auditLogs[0])).not.toContain('evil-path');
  });

  it('2. Rejects renamed .svg and .exe files disguised as .jpg', async () => {
    const token = signAccessToken(5);
    const fakeSvgAsJpg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      'utf8'
    );
    const fakeExeAsJpg = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);

    const resSvg = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', fakeSvgAsJpg, { filename: 'avatar.jpg', contentType: 'image/jpeg' });
    expect(resSvg.status).toBe(400);
    expect(resSvg.body.success).toBe(false);

    const resExe = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', fakeExeAsJpg, { filename: 'malware.jpg', contentType: 'image/jpeg' });
    expect(resExe.status).toBe(400);
    expect(resExe.body.success).toBe(false);

    expect(mockStore.media.size).toBe(0);
  });

  it('3. Returns 413 when uploaded file exceeds size limit (2 MB avatar / 5 MB banner)', async () => {
    const token = signAccessToken(5);
    const oversizedAvatar = Buffer.alloc(2 * 1024 * 1024 + 512, 0xff);
    oversizedAvatar[0] = 0xff;
    oversizedAvatar[1] = 0xd8;
    oversizedAvatar[2] = 0xff;

    const avatarRes = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', oversizedAvatar, { filename: 'huge.jpg', contentType: 'image/jpeg' });
    expect(avatarRes.status).toBe(413);
    expect(avatarRes.body.error.code).toBe('PAYLOAD_TOO_LARGE');

    const oversizedBanner = Buffer.alloc(5 * 1024 * 1024 + 512, 0xff);
    oversizedBanner[0] = 0xff;
    oversizedBanner[1] = 0xd8;
    oversizedBanner[2] = 0xff;

    const bannerRes = await request(app)
      .put('/api/v1/users/me/banner')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', oversizedBanner, { filename: 'huge-banner.jpg', contentType: 'image/jpeg' });
    expect(bannerRes.status).toBe(413);
    expect(bannerRes.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('4. Prevents writing to another user ID (only me endpoints exist)', async () => {
    const token = signAccessToken(1); // even Super Admin cannot write to /users/2/avatar
    const validPng = await sharp({
      create: { width: 300, height: 300, channels: 3, background: { r: 10, g: 50, b: 90 } },
    })
      .png()
      .toBuffer();

    const putOther = await request(app)
      .put('/api/v1/users/2/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', validPng, { filename: 'pic.png', contentType: 'image/png' });
    expect(putOther.status).toBe(404);

    const deleteOther = await request(app)
      .delete('/api/v1/users/2/avatar')
      .set('Authorization', `Bearer ${token}`);
    expect(deleteOther.status).toBe(404);

    const putOtherBanner = await request(app)
      .put('/api/v1/users/2/banner')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', validPng, { filename: 'ban.png', contentType: 'image/png' });
    expect(putOtherBanner.status).toBe(404);
  });

  it('5. Refuses invited accounts and accounts with must_change_password = 1', async () => {
    const validPng = await sharp({
      create: { width: 256, height: 256, channels: 3, background: { r: 40, g: 120, b: 200 } },
    })
      .png()
      .toBuffer();

    const invitedToken = signAccessToken(8);
    const invitedRes = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${invitedToken}`)
      .attach('file', validPng, { filename: 'pic.png', contentType: 'image/png' });
    expect([401, 403]).toContain(invitedRes.status);

    const pendingPwdToken = signAccessToken(9);
    const pendingUploadRes = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${pendingPwdToken}`)
      .attach('file', validPng, { filename: 'pic.png', contentType: 'image/png' });
    expect(pendingUploadRes.status).toBe(403);
    expect(pendingUploadRes.body.error.code).toBe('PASSWORD_CHANGE_REQUIRED');

    const pendingDeleteRes = await request(app)
      .delete('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${pendingPwdToken}`);
    expect(pendingDeleteRes.status).toBe(403);
  });

  it('6. Returns 404 when viewer requests media of a user outside their course scope, while allowing in-scope & Super Admin', async () => {
    const mbaToken = signAccessToken(7); // MBA Faculty (courseId=4)
    const bcaAdminToken = signAccessToken(2); // BCA College Admin (courseId=1)
    const bcaFacultyToken = signAccessToken(5); // BCA Faculty (courseId=1)
    const superToken = signAccessToken(1); // Super Admin

    const validJpg = await sharp({
      create: { width: 1600, height: 400, channels: 3, background: { r: 20, g: 80, b: 140 } },
    })
      .jpeg()
      .toBuffer();

    const uploadRes = await request(app)
      .put('/api/v1/users/me/banner')
      .set('Authorization', `Bearer ${mbaToken}`)
      .field('crop', JSON.stringify({ objectPosition: '50% 30%', zoom: 1.4 }))
      .attach('file', validJpg, { filename: 'banner.jpg', contentType: 'image/jpeg' });
    expect(uploadRes.status).toBe(200);
    expect(uploadRes.body.data.width).toBe(1600);
    expect(uploadRes.body.data.height).toBe(400);

    // BCA Admin (course 1) & BCA Faculty (course 1) cannot see MBA Faculty (course 4) banner -> 404
    const crossCourseAdminRes = await request(app)
      .get('/api/v1/users/7/banner')
      .set('Authorization', `Bearer ${bcaAdminToken}`);
    expect(crossCourseAdminRes.status).toBe(404);

    const crossCourseFacultyRes = await request(app)
      .get('/api/v1/users/7/banner')
      .set('Authorization', `Bearer ${bcaFacultyToken}`);
    expect(crossCourseFacultyRes.status).toBe(404);

    // Super Admin sees all users
    const superRes = await request(app)
      .get('/api/v1/users/7/banner')
      .set('Authorization', `Bearer ${superToken}`);
    expect(superRes.status).toBe(200);

    // BCA Faculty CAN see another in-scope user (wait: BCA Faculty cannot see COLLEGE_ADMIN?
    // Wait: let's also verify BCA Admin CAN see BCA Faculty avatar when uploaded)
    const bcaAvatarUpload = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${bcaFacultyToken}`)
      .attach('file', validJpg, { filename: 'bca.jpg', contentType: 'image/jpeg' });
    expect(bcaAvatarUpload.status).toBe(200);

    const sameCourseAdminRes = await request(app)
      .get('/api/v1/users/5/avatar')
      .set('Authorization', `Bearer ${bcaAdminToken}`);
    expect(sameCourseAdminRes.status).toBe(200);
  });

  it('8 & 9. Replacing deletes previous disk file, and DELETE removes both disk file and DB row', async () => {
    const token = signAccessToken(2); // BCA Admin

    const img1 = await sharp({
      create: { width: 400, height: 400, channels: 3, background: { r: 255, g: 0, b: 0 } },
    })
      .png()
      .toBuffer();
    const img2 = await sharp({
      create: { width: 400, height: 400, channels: 3, background: { r: 0, g: 0, b: 255 } },
    })
      .png()
      .toBuffer();

    const firstRes = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', img1, { filename: 'first.png', contentType: 'image/png' });
    expect(firstRes.status).toBe(200);

    const firstRecord = mockStore.media.get('2:AVATAR')!;
    const firstDiskPath = path.join(tempUploadDir, firstRecord.storage_key);
    await expect(fs.stat(firstDiskPath)).resolves.toBeDefined();

    // Replace with second image
    const secondRes = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', img2, { filename: 'second.png', contentType: 'image/png' });
    expect(secondRes.status).toBe(200);

    const secondRecord = mockStore.media.get('2:AVATAR')!;
    expect(secondRecord.storage_key).not.toBe(firstRecord.storage_key);
    const secondDiskPath = path.join(tempUploadDir, secondRecord.storage_key);

    await expect(fs.stat(secondDiskPath)).resolves.toBeDefined();
    await expect(fs.stat(firstDiskPath)).rejects.toMatchObject({ code: 'ENOENT' });

    // Delete avatar -> removes both DB row and disk file
    const deleteRes = await request(app)
      .delete('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.body.data.removed).toBe(true);
    expect(mockStore.media.has('2:AVATAR')).toBe(false);
    await expect(fs.stat(secondDiskPath)).rejects.toMatchObject({ code: 'ENOENT' });

    const getAfterDelete = await request(app)
      .get('/api/v1/users/2/avatar')
      .set('Authorization', `Bearer ${token}`);
    expect(getAfterDelete.status).toBe(404);

    const deleteAudit = mockStore.auditLogs.find(
      (a) => a.action_code === 'PROFILE_PICTURE_REMOVED'
    );
    expect(deleteAudit).toBeDefined();
  });

  it('10. Uploads folder is never served statically', async () => {
    const token = signAccessToken(5);
    const validPng = await sharp({
      create: { width: 300, height: 300, channels: 3, background: { r: 20, g: 160, b: 80 } },
    })
      .png()
      .toBuffer();

    await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', validPng, { filename: 'static-check.png', contentType: 'image/png' });

    const savedKey = mockStore.media.get('5:AVATAR')!.storage_key;

    const directRootRes = await request(app).get(`/uploads/${savedKey}`);
    expect(directRootRes.status).toBe(404);

    const directProfilesRes = await request(app).get(`/uploads/profiles/${savedKey}`);
    expect(directProfilesRes.status).toBe(404);

    const apiStaticRes = await request(app)
      .get(`/api/v1/uploads/${savedKey}`)
      .set('Authorization', `Bearer ${token}`);
    expect(apiStaticRes.status).toBe(404);
  });

  it('11. Rejects truncated/corrupt JPEG and enforces 10/hour per-user upload rate limit', async () => {
    const token = signAccessToken(1); // dedicated user for rate-limit check
    const truncatedJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);

    const badRes = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', truncatedJpeg, { filename: 'broken.jpg', contentType: 'image/jpeg' });
    expect(badRes.status).toBe(400);

    const validPng = await sharp({
      create: { width: 256, height: 256, channels: 3, background: { r: 10, g: 20, b: 30 } },
    })
      .png()
      .toBuffer();

    // Note: badRes already counted as 1 request against user 1's upload limiter (or wait: user 1 had 0 uploads before)
    // Send 9 more valid uploads -> total 10 requests -> 11th must return 429 RATE_LIMITED
    for (let i = 0; i < 9; i += 1) {
      const okRes = await request(app)
        .put('/api/v1/users/me/avatar')
        .set('Authorization', `Bearer ${token}`)
        .attach('file', validPng, { filename: `ok-${i}.png`, contentType: 'image/png' });
      expect(okRes.status).toBe(200);
    }

    const limitedRes = await request(app)
      .put('/api/v1/users/me/avatar')
      .set('Authorization', `Bearer ${token}`)
      .attach('file', validPng, { filename: 'over-limit.png', contentType: 'image/png' });
    expect(limitedRes.status).toBe(429);
    expect(limitedRes.body.error.code).toBe('RATE_LIMITED');
  });
});
