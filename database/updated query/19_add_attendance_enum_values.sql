-- ============================================================================
-- 19_add_attendance_enum_values.sql
-- KLE College Result Analysis System
--
-- PURPOSE:
--   Adds the new enum values required by real internal-assessment mark sheets:
--     - public.attendance_status_enum: 'not_eligible', 'malpractice'
--     - public.result_status_enum: 'NOT_ELIGIBLE', 'MALPRACTICE', 'NOT_APPLICABLE'
--
-- IMPORTANT:
--   Run THIS FILE ALONE FIRST in the Supabase SQL Editor before running 20..23.
--   PostgreSQL does not allow newly added enum values to be used inside the
--   same transaction in which they are added.
--
-- SAFE TO RE-RUN: Yes (ADD VALUE IF NOT EXISTS).
-- DANGEROUS: No (additive only; does not drop tables or delete data).
-- ============================================================================

ALTER TYPE public.attendance_status_enum ADD VALUE IF NOT EXISTS 'not_eligible';
ALTER TYPE public.attendance_status_enum ADD VALUE IF NOT EXISTS 'malpractice';

ALTER TYPE public.result_status_enum ADD VALUE IF NOT EXISTS 'NOT_ELIGIBLE';
ALTER TYPE public.result_status_enum ADD VALUE IF NOT EXISTS 'MALPRACTICE';
ALTER TYPE public.result_status_enum ADD VALUE IF NOT EXISTS 'NOT_APPLICABLE';
