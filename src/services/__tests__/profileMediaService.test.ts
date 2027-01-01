// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  canOwnerEditProfileMedia,
  detectImageMimeFromBytes,
  profileMediaService,
  validateProfileMediaFile,
} from '@/src/services/profileMediaService';
import type { AuthUser } from '@/src/types';

function makeFileFromBytes(bytes: number[], name: string, type: string): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

function makeLargeFileFromBytes(
  header: number[],
  totalSize: number,
  name: string,
  type: string
): File {
  const arr = new Uint8Array(totalSize);
  arr.set(header, 0);
  return new File([arr], name, { type });
}

const JPEG_HEADER = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10];
const PNG_HEADER = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const WEBP_HEADER = [
  0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50,
];
const GIF_HEADER = [0x47, 0x49, 0x46, 0x38, 0x39, 0x61];
const SVG_BYTES = Array.from(
  new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>')
);
const EXE_HEADER = [0x4d, 0x5a, 0x90, 0x00];

const ownerUser: AuthUser = {
  id: 1,
  authId: '11111111-1111-4111-8111-111111111111',
  collegeId: 1,
  username: 'owner.user',
  email: 'owner@example.edu',
  fullName: 'Owner User',
  designation: 'Professor',
  department: 'Computer Applications',
  employeeCode: 'EMP-1',
  accountStatus: 'active',
  mustChangePassword: false,
  roles: ['FACULTY'],
  effectiveRoles: ['FACULTY'],
  permissions: [],
  scopes: [],
  lastLoginAt: null,
};

describe('profileMediaService validation & ownership', () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    profileMediaService.clearMemoryCache();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('detects valid JPEG, PNG, and WebP headers accurately', () => {
    expect(detectImageMimeFromBytes(new Uint8Array(JPEG_HEADER))).toBe('image/jpeg');
    expect(detectImageMimeFromBytes(new Uint8Array(PNG_HEADER))).toBe('image/png');
    expect(detectImageMimeFromBytes(new Uint8Array(WEBP_HEADER))).toBe('image/webp');
    expect(detectImageMimeFromBytes(new Uint8Array(GIF_HEADER))).toBeNull();
    expect(detectImageMimeFromBytes(new Uint8Array(SVG_BYTES))).toBeNull();
    expect(detectImageMimeFromBytes(new Uint8Array(EXE_HEADER))).toBeNull();
  });

  it('accepts valid JPEG, PNG, and WebP files with sufficient dimensions', async () => {
    const jpeg = makeFileFromBytes(JPEG_HEADER, 'photo.jpg', 'image/jpeg');
    const png = makeFileFromBytes(PNG_HEADER, 'photo.png', 'image/png');
    const webp = makeFileFromBytes(WEBP_HEADER, 'banner.webp', 'image/webp');

    expect(
      await validateProfileMediaFile(jpeg, 'avatar', async () => ({ width: 400, height: 400 }))
    ).toEqual({ valid: true, mimeType: 'image/jpeg', width: 400, height: 400 });

    expect(
      await validateProfileMediaFile(png, 'avatar', async () => ({ width: 200, height: 200 }))
    ).toEqual({ valid: true, mimeType: 'image/png', width: 200, height: 200 });

    expect(
      await validateProfileMediaFile(webp, 'banner', async () => ({ width: 1600, height: 400 }))
    ).toEqual({ valid: true, mimeType: 'image/webp', width: 1600, height: 400 });
  });

  it('rejects disallowed formats and oversized images', async () => {
    const renamedSvg = makeFileFromBytes(SVG_BYTES, 'avatar.jpg', 'image/jpeg');
    const svgRes = await validateProfileMediaFile(renamedSvg, 'avatar', async () => ({
      width: 400,
      height: 400,
    }));
    expect(svgRes.valid).toBe(false);

    const oversized = makeLargeFileFromBytes(
      JPEG_HEADER,
      6 * 1024 * 1024,
      'huge.jpg',
      'image/jpeg'
    );
    const sizeRes = await validateProfileMediaFile(oversized, 'avatar', async () => ({
      width: 800,
      height: 800,
    }));
    expect(sizeRes.valid).toBe(false);
  });

  it('enforces owner-only edit permission', () => {
    expect(canOwnerEditProfileMedia(ownerUser, ownerUser.id)).toBe(true);
    expect(canOwnerEditProfileMedia(ownerUser, 2)).toBe(false);
    expect(canOwnerEditProfileMedia(null, ownerUser.id)).toBe(false);
  });
});
