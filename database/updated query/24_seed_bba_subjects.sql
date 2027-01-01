-- ============================================================================
-- KLE College Result Analysis System — Seed BBA Subjects (Sem I, III & V)
-- File: database/updated query/24_seed_bba_subjects.sql
--
-- PURPOSE:
--   Inserts all 29 BBA subjects across Semesters I, III, and V (including
--   the 16 specialisation electives for Semester V) from the BBA Subject
--   Directory & Subject Codes PDF (Academic Year 2026-2027).
--
-- SAFE TO RE-RUN: Yes (idempotent ON CONFLICT (course_id, subject_code) DO NOTHING).
-- DANGEROUS: No (does not alter tables, RLS policies, or existing rows).
-- ============================================================================

DO $$
DECLARE
  v_bba_course_id UUID;
BEGIN
  SELECT id
  INTO v_bba_course_id
  FROM public.courses
  WHERE upper(btrim(course_code)) = 'BBA'
  ORDER BY is_active DESC, created_at ASC
  LIMIT 1;

  IF v_bba_course_id IS NULL THEN
    RAISE EXCEPTION 'BBA course not found in public.courses (expected course_code = BBA). Create the BBA course first.';
  END IF;

  INSERT INTO public.subjects (
    course_id,
    subject_code,
    subject_name,
    subject_category,
    is_special_subject,
    credits,
    is_active
  )
  VALUES
    -- BBA I Semester (Divisions A, B, C, D — Total Max 210)
    (v_bba_course_id, 'BBA101', 'Business Accounting - I', 'core'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA102', 'Management Principles & Applications', 'core'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA103', 'Corporate / Commercial Intelligence', 'core'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA104', 'Personality Development & Life Skills', 'core'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA105', 'Information Technology for Managers', 'core'::public.subject_category_enum, false, 2, true),
    (v_bba_course_id, 'BBA106', 'English (General / Business Communication)', 'core'::public.subject_category_enum, false, 2, true),

    -- BBA III Semester (Divisions A, B, C, D — Total Max 160)
    (v_bba_course_id, 'BBA301', 'Financial Management', 'core'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA302', 'Principles of Economics & Indian Economy', 'core'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA303', 'Human Resource Management', 'core'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA304', 'Quantitative Techniques', 'core'::public.subject_category_enum, false, 2, true),
    (v_bba_course_id, 'BBA305', 'English', 'core'::public.subject_category_enum, false, 2, true),

    -- BBA V Semester — Core Subjects (Max 40 each)
    (v_bba_course_id, 'BBA501', 'Business Taxation', 'core'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA502', 'Business Law', 'core'::public.subject_category_enum, false, 4, true),

    -- BBA V Semester — Specialisation Electives: Business Analytics
    (v_bba_course_id, 'BBA5BA1', 'Python Programming (for Analytics)', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5BA2', 'Structured Query Language (SQL)', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5BA3', 'Power BI', 'elective'::public.subject_category_enum, false, 4, true),

    -- BBA V Semester — Specialisation Electives: Digital Marketing
    (v_bba_course_id, 'BBA5DM1', 'Introduction to Digital & Social Media Optimization', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5DM2', 'Content Production / Content Planning', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5DM3', 'Brand Engagement / Brand Essentials', 'elective'::public.subject_category_enum, false, 4, true),

    -- BBA V Semester — Specialisation Electives: Event Management
    (v_bba_course_id, 'BBA5EM1', 'Special Events Planning & Financial Management', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5EM2', 'Designing & Coordinating Events', 'elective'::public.subject_category_enum, false, 4, true),

    -- BBA V Semester — Specialisation Electives: Financial Markets
    (v_bba_course_id, 'BBA5FM1', 'Derivatives Market', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5FM2', 'Security Analysis & Portfolio Management', 'elective'::public.subject_category_enum, false, 4, true),

    -- BBA V Semester — Specialisation Electives: Financial Services
    (v_bba_course_id, 'BBA5FS1', 'Insurance & Risk Management', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5FS2', 'Derivatives & Options', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5FS3', 'Mutual Funds', 'elective'::public.subject_category_enum, false, 4, true),

    -- BBA V Semester — Specialisation Electives: Supply Chain & Logistics
    (v_bba_course_id, 'BBA5SC1', 'Logistics Management & Warehousing', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5SC2', 'Supply & Operations Chain Management', 'elective'::public.subject_category_enum, false, 4, true),
    (v_bba_course_id, 'BBA5SC3', 'Sustainable & Green Supply Chain Management', 'elective'::public.subject_category_enum, false, 4, true)
  ON CONFLICT (course_id, subject_code) DO NOTHING;

  RAISE NOTICE 'BBA subject seed complete for course_id = %', v_bba_course_id;
END;
$$;

-- Verify inserted BBA subjects
SELECT
  s.subject_code,
  s.subject_name,
  s.subject_category,
  s.credits,
  s.is_active
FROM public.subjects s
JOIN public.courses c ON c.id = s.course_id
WHERE upper(btrim(c.course_code)) = 'BBA'
ORDER BY s.subject_code;
