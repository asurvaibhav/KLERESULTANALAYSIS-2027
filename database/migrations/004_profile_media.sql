-- ============================================================================
-- Migration 004: User Profile Media (Avatar & Banner)
-- Safe/idempotent upgrade to match /database/schema.sql. Seed nothing.
-- Audit action codes:
--   PROFILE_PICTURE_UPDATED, PROFILE_PICTURE_REMOVED,
--   PROFILE_BANNER_UPDATED, PROFILE_BANNER_REMOVED
-- ============================================================================

USE college_result_analysis;

CREATE TABLE IF NOT EXISTS user_profile_media (
  user_id BIGINT UNSIGNED NOT NULL,
  kind ENUM('AVATAR', 'BANNER') NOT NULL,
  storage_key VARCHAR(255) NOT NULL,
  mime_type VARCHAR(40) NOT NULL,
  width SMALLINT UNSIGNED NOT NULL,
  height SMALLINT UNSIGNED NOT NULL,
  byte_size INT UNSIGNED NOT NULL,
  content_hash CHAR(64) NOT NULL,
  crop_json JSON NULL,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (user_id, kind),
  CONSTRAINT fk_upm_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
