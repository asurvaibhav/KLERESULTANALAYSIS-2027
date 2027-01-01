-- ============================================================================
-- 21_result_calculation_and_import.sql
-- KLE College Result Analysis System
--
-- PURPOSE:
--   Single source of truth for internal-assessment result calculation,
--   digital mark-sheet & analytics functions, staging/preview/commit import
--   RPCs, and expired staging row purge in purge_expired_security_rows().
--
-- PREREQUISITES:
--   1. Run 19_add_attendance_enum_values.sql ALONE first.
--   2. Run 20_result_schema_and_staging.sql.
--
-- SAFE TO RE-RUN: Yes (CREATE OR REPLACE).
-- DANGEROUS: No (additive only; no drops, no data deletion).
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. Pure Calculation & Normalisation Helpers (IMMUTABLE, SECURITY INVOKER)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.normalize_subject_alias(p_raw TEXT)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_clean TEXT;
BEGIN
  IF p_raw IS NULL THEN
    RETURN '';
  END IF;
  -- Collapse whitespace/newlines to single spaces and strip trailing "(40)" / "(40 marks)"
  v_clean := regexp_replace(btrim(p_raw), '[\r\n\t]+', ' ', 'g');
  v_clean := regexp_replace(v_clean, '\s*\(\s*\d+(\.\d+)?\s*(marks?)?\s*\)\s*$', '', 'i');
  v_clean := upper(v_clean);
  -- Remove spaces and hyphens; keep '&'
  v_clean := regexp_replace(v_clean, '[\s\-–—]+', '', 'g');
  RETURN v_clean;
END;
$$;

CREATE OR REPLACE FUNCTION public.calc_default_passing_marks(
  p_max_marks    NUMERIC,
  p_pass_percent NUMERIC DEFAULT 50
)
RETURNS NUMERIC
LANGUAGE sql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT CASE
    WHEN p_max_marks IS NULL OR p_max_marks <= 0 THEN NULL::NUMERIC
    ELSE ceil((p_max_marks * coalesce(p_pass_percent, 50.0) / 100.0) * 2.0) / 2.0
  END;
$$;

CREATE OR REPLACE FUNCTION public.calc_subject_status(
  p_marks      NUMERIC,
  p_attendance TEXT,
  p_passing    NUMERIC
)
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_att TEXT := lower(btrim(coalesce(p_attendance, 'present')));
BEGIN
  CASE v_att
    WHEN 'absent'         THEN RETURN 'ABSENT';
    WHEN 'not_eligible'   THEN RETURN 'NOT_ELIGIBLE';
    WHEN 'malpractice'    THEN RETURN 'MALPRACTICE';
    WHEN 'withheld'       THEN RETURN 'WITHHELD';
    WHEN 'exempt'         THEN RETURN 'EXEMPT';
    WHEN 'not_applicable' THEN RETURN 'NOT_APPLICABLE';
    WHEN 'present' THEN
      IF p_marks IS NULL THEN
        RETURN 'PENDING';
      ELSIF p_marks >= coalesce(p_passing, 0) THEN
        RETURN 'PASS';
      ELSE
        RETURN 'FAIL';
      END IF;
    ELSE
      RAISE EXCEPTION 'Invalid attendance status: %', p_attendance
        USING ERRCODE = '22023';
  END CASE;
END;
$$;

CREATE OR REPLACE FUNCTION public.calc_overall_result(p_statuses TEXT[])
RETURNS TEXT
LANGUAGE plpgsql
IMMUTABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_has_pending  BOOLEAN := false;
  v_has_withheld BOOLEAN := false;
  v_has_fail     BOOLEAN := false;
  v_has_pass     BOOLEAN := false;
  v_s            TEXT;
BEGIN
  IF p_statuses IS NULL OR coalesce(array_length(p_statuses, 1), 0) = 0 THEN
    RETURN 'INCOMPLETE';
  END IF;

  FOREACH v_s IN ARRAY p_statuses LOOP
    CASE upper(btrim(coalesce(v_s, 'PENDING')))
      WHEN 'PENDING' THEN
        v_has_pending := true;
      WHEN 'WITHHELD' THEN
        v_has_withheld := true;
      WHEN 'FAIL', 'ABSENT', 'NOT_ELIGIBLE', 'MALPRACTICE' THEN
        v_has_fail := true;
      WHEN 'PASS' THEN
        v_has_pass := true;
      WHEN 'EXEMPT', 'NOT_APPLICABLE' THEN
        NULL;
      ELSE
        v_has_pending := true;
    END CASE;
  END LOOP;

  IF v_has_pending THEN
    RETURN 'INCOMPLETE';
  ELSIF v_has_withheld AND NOT v_has_fail THEN
    RETURN 'WITHHELD';
  ELSIF v_has_fail THEN
    RETURN 'FAIL';
  ELSIF v_has_pass THEN
    RETURN 'PASS';
  ELSE
    RETURN 'INCOMPLETE';
  END IF;
END;
$$;

-- Uses pg_trgm similarity() when available; falls back to normalised token overlap
CREATE OR REPLACE FUNCTION public.calc_name_similarity(p_a TEXT, p_b TEXT)
RETURNS NUMERIC
LANGUAGE plpgsql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
DECLARE
  v_a          TEXT := upper(regexp_replace(btrim(coalesce(p_a, '')), '[^a-zA-Z0-9\s]+', ' ', 'g'));
  v_b          TEXT := upper(regexp_replace(btrim(coalesce(p_b, '')), '[^a-zA-Z0-9\s]+', ' ', 'g'));
  v_sim        NUMERIC;
  v_trgm_nsp   TEXT;
  v_inter      INTEGER;
  v_union      INTEGER;
BEGIN
  v_a := regexp_replace(v_a, '\s+', ' ', 'g');
  v_b := regexp_replace(v_b, '\s+', ' ', 'g');

  IF v_a = '' OR v_b = '' THEN
    RETURN 0;
  END IF;
  IF v_a = v_b THEN
    RETURN 1;
  END IF;

  SELECT n.nspname
  INTO v_trgm_nsp
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE p.proname = 'similarity'
    AND p.pronargs = 2
  ORDER BY CASE WHEN n.nspname = 'extensions' THEN 1 WHEN n.nspname = 'public' THEN 2 ELSE 3 END
  LIMIT 1;

  IF v_trgm_nsp IS NOT NULL THEN
    EXECUTE format('SELECT %I.similarity($1, $2)::NUMERIC', v_trgm_nsp)
      INTO v_sim
      USING v_a, v_b;
    RETURN coalesce(v_sim, 0);
  END IF;

  WITH ta AS (
    SELECT DISTINCT tok FROM unnest(string_to_array(v_a, ' ')) AS tok WHERE tok <> ''
  ),
  tb AS (
    SELECT DISTINCT tok FROM unnest(string_to_array(v_b, ' ')) AS tok WHERE tok <> ''
  )
  SELECT
    (SELECT count(*) FROM ta JOIN tb ON tb.tok = ta.tok),
    (SELECT count(*) FROM (SELECT tok FROM ta UNION SELECT tok FROM tb) u)
  INTO v_inter, v_union;

  IF coalesce(v_union, 0) = 0 THEN
    RETURN 0;
  END IF;
  RETURN v_inter::NUMERIC / v_union::NUMERIC;
END;
$$;

-- Effective result_rules lookup (course override > college default > 50/appeared)
CREATE OR REPLACE FUNCTION public.get_effective_result_rule(p_course_id UUID)
RETURNS TABLE (
  rule_id                  UUID,
  pass_percent_per_subject NUMERIC,
  class_pass_basis         TEXT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    rr.id,
    rr.pass_percent_per_subject,
    rr.class_pass_basis
  FROM public.courses c
  JOIN public.result_rules rr
    ON rr.college_id = c.college_id
   AND rr.is_active = true
   AND (rr.course_id = c.id OR rr.course_id IS NULL)
  WHERE c.id = p_course_id
  ORDER BY (rr.course_id IS NOT NULL) DESC, rr.effective_from DESC, rr.version DESC
  LIMIT 1;
$$;

-- ----------------------------------------------------------------------------
-- 2. View: public.v_student_subject_result (security_invoker = true)
--    One row per enrolment x applicable active assessment config.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_student_subject_result
WITH (security_invoker = true) AS
SELECT
  se.id AS enrolment_id,
  se.student_id,
  st.full_name AS student_name,
  st.university_register_number,
  st.admission_number,
  se.roll_number,
  se.academic_year_id,
  ay.year_label,
  se.course_id,
  c.course_code,
  c.course_name,
  se.semester_id,
  sem.semester_number,
  sem.semester_name,
  se.division_id,
  d.division_code,
  d.division_name,
  se.specialisation_id,
  sp.name AS specialisation_name,
  se.enrolment_status,
  ac.exam_id,
  ei.exam_name,
  ao.id AS offering_id,
  ac.id AS assessment_config_id,
  subj.id AS subject_id,
  subj.subject_code,
  subj.subject_name,
  subj.subject_category,
  ac.max_marks,
  ac.passing_marks,
  ac.allow_decimal,
  me.id AS marks_entry_id,
  me.marks_obtained,
  coalesce(me.attendance_status, 'present'::public.attendance_status_enum) AS attendance_status,
  public.calc_subject_status(
    me.marks_obtained,
    coalesce(me.attendance_status, 'present'::public.attendance_status_enum)::TEXT,
    ac.passing_marks
  ) AS status,
  ms.id AS submission_id,
  coalesce(ms.status, 'draft'::public.submission_status_enum) AS submission_status,
  (coalesce(ms.status, 'draft'::public.submission_status_enum) = 'approved'::public.submission_status_enum) AS is_approved
FROM public.student_enrolments se
JOIN public.students st ON st.id = se.student_id
JOIN public.academic_years ay ON ay.id = se.academic_year_id
JOIN public.courses c ON c.id = se.course_id
JOIN public.semesters sem ON sem.id = se.semester_id
JOIN public.divisions d ON d.id = se.division_id
LEFT JOIN public.specialisations sp ON sp.id = se.specialisation_id
JOIN public.academic_offerings ao
  ON ao.academic_year_id = se.academic_year_id
 AND ao.course_id = se.course_id
 AND ao.semester_id = se.semester_id
 AND ao.division_id = se.division_id
 AND ao.status = 'ACTIVE'::public.offering_status_enum
JOIN public.subjects subj ON subj.id = ao.subject_id
JOIN public.assessment_configs ac
  ON ac.offering_id = ao.id
 AND ac.is_active = true
JOIN public.exam_instances ei ON ei.id = ac.exam_id
LEFT JOIN public.marks_entries me
  ON me.enrolment_id = se.id
 AND me.assessment_config_id = ac.id
LEFT JOIN public.marks_submissions ms
  ON ms.offering_id = ao.id
 AND ms.exam_id = ac.exam_id
WHERE (
  subj.subject_category <> 'elective'::public.subject_category_enum
  OR (
    se.specialisation_id IS NOT NULL
    AND EXISTS (
      SELECT 1
      FROM public.specialisation_electives spe
      WHERE spe.specialisation_id = se.specialisation_id
        AND spe.subject_id = subj.id
    )
  )
);

-- ----------------------------------------------------------------------------
-- 3. Core Calculation Function (single source of truth for views & analytics)
--    Computes full division & class ranks before optional specialisation filter.
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_student_exam_results_core(
  p_exam_id             UUID DEFAULT NULL,
  p_course_id           UUID DEFAULT NULL,
  p_semester_id         UUID DEFAULT NULL,
  p_division_id         UUID DEFAULT NULL,
  p_specialisation_id   UUID DEFAULT NULL,
  p_include_unapproved  BOOLEAN DEFAULT false
)
RETURNS TABLE (
  enrolment_id          UUID,
  student_id            UUID,
  student_name          TEXT,
  roll_number           TEXT,
  academic_year_id      UUID,
  year_label            TEXT,
  course_id             UUID,
  course_code           TEXT,
  semester_id           UUID,
  semester_number       SMALLINT,
  division_id           UUID,
  division_code         TEXT,
  division_name         TEXT,
  specialisation_id     UUID,
  specialisation_name   TEXT,
  exam_id               UUID,
  exam_name             TEXT,
  subject_count         BIGINT,
  total_obtained        NUMERIC,
  total_max             NUMERIC,
  percentage            NUMERIC,
  overall_result        TEXT,
  pass_count            BIGINT,
  fail_count            BIGINT,
  absent_count          BIGINT,
  not_eligible_count    BIGINT,
  malpractice_count     BIGINT,
  withheld_count        BIGINT,
  exempt_count          BIGINT,
  not_applicable_count  BIGINT,
  pending_count         BIGINT,
  failed_subject_count  BIGINT,
  shortfall             NUMERIC,
  appeared              BOOLEAN,
  fully_absent          BOOLEAN,
  fully_not_eligible    BOOLEAN,
  near_miss             BOOLEAN,
  rank_in_division      BIGINT,
  rank_in_class         BIGINT,
  submission_status     TEXT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH effective_rows AS (
    SELECT
      ssr.enrolment_id,
      ssr.student_id,
      ssr.student_name::TEXT AS student_name,
      ssr.roll_number::TEXT AS roll_number,
      ssr.academic_year_id,
      ssr.year_label::TEXT AS year_label,
      ssr.course_id,
      ssr.course_code::TEXT AS course_code,
      ssr.semester_id,
      ssr.semester_number,
      ssr.division_id,
      ssr.division_code::TEXT AS division_code,
      ssr.division_name::TEXT AS division_name,
      ssr.specialisation_id,
      ssr.specialisation_name::TEXT AS specialisation_name,
      ssr.exam_id,
      ssr.exam_name::TEXT AS exam_name,
      ssr.max_marks,
      ssr.passing_marks,
      ssr.submission_status::TEXT AS row_submission_status,
      ssr.is_approved,
      CASE
        WHEN p_include_unapproved OR ssr.is_approved THEN ssr.marks_obtained
        ELSE NULL::NUMERIC
      END AS eff_marks,
      CASE
        WHEN p_include_unapproved OR ssr.is_approved THEN ssr.status
        ELSE 'PENDING'::TEXT
      END AS eff_status
    FROM public.v_student_subject_result ssr
    WHERE (p_exam_id IS NULL OR ssr.exam_id = p_exam_id)
      AND (p_course_id IS NULL OR ssr.course_id = p_course_id)
      AND (p_semester_id IS NULL OR ssr.semester_id = p_semester_id)
      AND (p_division_id IS NULL OR ssr.division_id = p_division_id)
  ),
  aggregated AS (
    SELECT
      e.enrolment_id,
      e.student_id,
      e.student_name,
      e.roll_number,
      e.academic_year_id,
      e.year_label,
      e.course_id,
      e.course_code,
      e.semester_id,
      e.semester_number,
      e.division_id,
      e.division_code,
      e.division_name,
      e.specialisation_id,
      e.specialisation_name,
      e.exam_id,
      e.exam_name,
      count(*)::BIGINT AS subject_count,
      coalesce(sum(e.eff_marks) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL')), 0)::NUMERIC AS total_obtained,
      coalesce(sum(e.max_marks) FILTER (WHERE e.eff_status NOT IN ('EXEMPT', 'NOT_APPLICABLE')), 0)::NUMERIC AS total_max,
      public.calc_overall_result(array_agg(e.eff_status)) AS overall_result,
      count(*) FILTER (WHERE e.eff_status = 'PASS')::BIGINT AS pass_count,
      count(*) FILTER (WHERE e.eff_status = 'FAIL')::BIGINT AS fail_count,
      count(*) FILTER (WHERE e.eff_status = 'ABSENT')::BIGINT AS absent_count,
      count(*) FILTER (WHERE e.eff_status = 'NOT_ELIGIBLE')::BIGINT AS not_eligible_count,
      count(*) FILTER (WHERE e.eff_status = 'MALPRACTICE')::BIGINT AS malpractice_count,
      count(*) FILTER (WHERE e.eff_status = 'WITHHELD')::BIGINT AS withheld_count,
      count(*) FILTER (WHERE e.eff_status = 'EXEMPT')::BIGINT AS exempt_count,
      count(*) FILTER (WHERE e.eff_status = 'NOT_APPLICABLE')::BIGINT AS not_applicable_count,
      count(*) FILTER (WHERE e.eff_status = 'PENDING')::BIGINT AS pending_count,
      count(*) FILTER (WHERE e.eff_status NOT IN ('EXEMPT', 'NOT_APPLICABLE'))::BIGINT AS counted_count,
      coalesce(sum(e.passing_marks - e.eff_marks) FILTER (WHERE e.eff_status = 'FAIL'), 0)::NUMERIC AS shortfall,
      coalesce(bool_or(e.eff_status IN ('PASS', 'FAIL')), false) AS appeared,
      CASE
        WHEN bool_and(e.is_approved) THEN 'approved'
        WHEN bool_or(e.row_submission_status = 'returned') THEN 'returned'
        WHEN bool_or(e.row_submission_status = 'reopened') THEN 'reopened'
        WHEN bool_or(e.row_submission_status = 'draft') THEN 'draft'
        WHEN bool_or(e.row_submission_status = 'submitted') THEN 'submitted'
        ELSE 'draft'
      END AS submission_status
    FROM effective_rows e
    GROUP BY
      e.enrolment_id, e.student_id, e.student_name, e.roll_number,
      e.academic_year_id, e.year_label, e.course_id, e.course_code,
      e.semester_id, e.semester_number, e.division_id, e.division_code,
      e.division_name, e.specialisation_id, e.specialisation_name,
      e.exam_id, e.exam_name
  ),
  with_flags AS (
    SELECT
      a.*,
      CASE
        WHEN a.total_max = 0 THEN NULL::NUMERIC
        ELSE (a.total_obtained / a.total_max) * 100.0
      END AS percentage,
      (a.fail_count + a.absent_count + a.not_eligible_count + a.malpractice_count)::BIGINT AS failed_subject_count,
      (a.counted_count > 0 AND a.absent_count = a.counted_count) AS fully_absent,
      (a.counted_count > 0 AND a.not_eligible_count = a.counted_count) AS fully_not_eligible,
      (
        a.overall_result = 'FAIL'
        AND a.absent_count = 0
        AND a.not_eligible_count = 0
        AND a.malpractice_count = 0
        AND a.withheld_count = 0
        AND a.shortfall > 0
        AND a.shortfall <= 2
      ) AS near_miss,
      (a.appeared AND a.overall_result <> 'INCOMPLETE') AS is_rankable
    FROM aggregated a
  ),
  ranked AS (
    SELECT
      wf.*,
      CASE
        WHEN wf.is_rankable THEN
          rank() OVER (
            PARTITION BY wf.exam_id, wf.course_id, wf.semester_id, wf.division_id, wf.is_rankable
            ORDER BY wf.total_obtained DESC
          )
        ELSE NULL::BIGINT
      END AS rank_in_division,
      CASE
        WHEN wf.is_rankable THEN
          rank() OVER (
            PARTITION BY wf.exam_id, wf.course_id, wf.semester_id, wf.is_rankable
            ORDER BY wf.total_obtained DESC
          )
        ELSE NULL::BIGINT
      END AS rank_in_class
    FROM with_flags wf
  )
  SELECT
    r.enrolment_id,
    r.student_id,
    r.student_name,
    r.roll_number,
    r.academic_year_id,
    r.year_label,
    r.course_id,
    r.course_code,
    r.semester_id,
    r.semester_number,
    r.division_id,
    r.division_code,
    r.division_name,
    r.specialisation_id,
    r.specialisation_name,
    r.exam_id,
    r.exam_name,
    r.subject_count,
    r.total_obtained,
    r.total_max,
    r.percentage,
    r.overall_result,
    r.pass_count,
    r.fail_count,
    r.absent_count,
    r.not_eligible_count,
    r.malpractice_count,
    r.withheld_count,
    r.exempt_count,
    r.not_applicable_count,
    r.pending_count,
    r.failed_subject_count,
    r.shortfall,
    r.appeared,
    r.fully_absent,
    r.fully_not_eligible,
    r.near_miss,
    r.rank_in_division,
    r.rank_in_class,
    r.submission_status
  FROM ranked r
  WHERE (p_specialisation_id IS NULL OR r.specialisation_id = p_specialisation_id);
$$;

-- ----------------------------------------------------------------------------
-- 4. View: public.v_student_exam_result (official approved marks, security_invoker)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE VIEW public.v_student_exam_result
WITH (security_invoker = true) AS
SELECT *
FROM public.get_student_exam_results_core(NULL, NULL, NULL, NULL, NULL, false);

-- ----------------------------------------------------------------------------
-- 5. Digital Sheet & Analytics Functions (SECURITY INVOKER, RLS-scoped)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_exam_sheet(
  p_exam               UUID,
  p_division           UUID,
  p_include_unapproved BOOLEAN DEFAULT false
)
RETURNS TABLE (
  enrolment_id         UUID,
  student_id           UUID,
  roll_number          TEXT,
  student_name         TEXT,
  specialisation_id    UUID,
  specialisation_name  TEXT,
  rank_in_division     BIGINT,
  rank_in_class        BIGINT,
  subjects             JSONB,
  total_obtained       NUMERIC,
  total_max            NUMERIC,
  percentage           NUMERIC,
  overall_result       TEXT,
  appeared             BOOLEAN,
  fully_absent         BOOLEAN,
  fully_not_eligible   BOOLEAN,
  near_miss            BOOLEAN,
  failed_subject_count BIGINT,
  submission_status    TEXT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH subj_json AS (
    SELECT
      ssr.enrolment_id,
      jsonb_agg(
        jsonb_build_object(
          'code', ssr.subject_code,
          'name', ssr.subject_name,
          'marks', CASE WHEN p_include_unapproved OR ssr.is_approved THEN ssr.marks_obtained ELSE NULL END,
          'attendance', CASE WHEN p_include_unapproved OR ssr.is_approved THEN ssr.attendance_status::TEXT ELSE 'present' END,
          'status', CASE WHEN p_include_unapproved OR ssr.is_approved THEN ssr.status ELSE 'PENDING' END,
          'max', ssr.max_marks,
          'passing', ssr.passing_marks,
          'is_approved', ssr.is_approved
        )
        ORDER BY (ssr.subject_category = 'elective'), ssr.subject_code
      ) AS subjects
    FROM public.v_student_subject_result ssr
    WHERE ssr.exam_id = p_exam
      AND ssr.division_id = p_division
    GROUP BY ssr.enrolment_id
  )
  SELECT
    res.enrolment_id,
    res.student_id,
    res.roll_number,
    res.student_name,
    res.specialisation_id,
    res.specialisation_name,
    res.rank_in_division,
    res.rank_in_class,
    coalesce(sj.subjects, '[]'::jsonb) AS subjects,
    res.total_obtained,
    res.total_max,
    res.percentage,
    res.overall_result,
    res.appeared,
    res.fully_absent,
    res.fully_not_eligible,
    res.near_miss,
    res.failed_subject_count,
    res.submission_status
  FROM public.get_student_exam_results_core(p_exam, NULL, NULL, p_division, NULL, p_include_unapproved) res
  LEFT JOIN subj_json sj ON sj.enrolment_id = res.enrolment_id
  ORDER BY res.roll_number ASC, res.student_name ASC;
$$;

CREATE OR REPLACE FUNCTION public.get_exam_summary(
  p_exam               UUID,
  p_course             UUID DEFAULT NULL,
  p_semester           UUID DEFAULT NULL,
  p_division           UUID DEFAULT NULL,
  p_specialisation     UUID DEFAULT NULL,
  p_include_unapproved BOOLEAN DEFAULT false
)
RETURNS TABLE (
  enrolled             BIGINT,
  appeared             BIGINT,
  passed               BIGINT,
  failed               BIGINT,
  incomplete           BIGINT,
  withheld             BIGINT,
  fully_absent         BIGINT,
  fully_not_eligible   BIGINT,
  pass_pct_of_appeared NUMERIC,
  pass_pct_of_enrolled NUMERIC,
  kpi_pass_basis       TEXT,
  kpi_pass_pct         NUMERIC,
  avg_pct              NUMERIC,
  highest_pct          NUMERIC,
  lowest_pct           NUMERIC,
  band_below_25        BIGINT,
  band_25_to_50        BIGINT,
  band_50_to_75        BIGINT,
  band_75_plus         BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH res_rows AS (
    SELECT *
    FROM public.get_student_exam_results_core(
      p_exam, p_course, p_semester, p_division, p_specialisation, p_include_unapproved
    )
  ),
  basis AS (
    SELECT coalesce(
      (
        SELECT er.class_pass_basis
        FROM public.get_effective_result_rule(
          coalesce(p_course, (SELECT r.course_id FROM res_rows r LIMIT 1))
        ) er
      ),
      'appeared'
    ) AS class_pass_basis
  ),
  stats AS (
    SELECT
      count(*)::BIGINT AS enrolled,
      count(*) FILTER (WHERE r.appeared)::BIGINT AS appeared,
      count(*) FILTER (WHERE r.overall_result = 'PASS')::BIGINT AS passed,
      count(*) FILTER (WHERE r.overall_result = 'FAIL')::BIGINT AS failed,
      count(*) FILTER (WHERE r.overall_result = 'INCOMPLETE')::BIGINT AS incomplete,
      count(*) FILTER (WHERE r.overall_result = 'WITHHELD')::BIGINT AS withheld,
      count(*) FILTER (WHERE r.fully_absent)::BIGINT AS fully_absent,
      count(*) FILTER (WHERE r.fully_not_eligible)::BIGINT AS fully_not_eligible,
      avg(r.percentage) FILTER (WHERE r.appeared) AS avg_pct,
      max(r.percentage) FILTER (WHERE r.appeared) AS highest_pct,
      min(r.percentage) FILTER (WHERE r.appeared) AS lowest_pct,
      count(*) FILTER (WHERE r.appeared AND r.percentage < 25)::BIGINT AS band_below_25,
      count(*) FILTER (WHERE r.appeared AND r.percentage >= 25 AND r.percentage < 50)::BIGINT AS band_25_to_50,
      count(*) FILTER (WHERE r.appeared AND r.percentage >= 50 AND r.percentage < 75)::BIGINT AS band_50_to_75,
      count(*) FILTER (WHERE r.appeared AND r.percentage >= 75)::BIGINT AS band_75_plus
    FROM res_rows r
  )
  SELECT
    s.enrolled,
    s.appeared,
    s.passed,
    s.failed,
    s.incomplete,
    s.withheld,
    s.fully_absent,
    s.fully_not_eligible,
    CASE WHEN s.appeared = 0 THEN NULL::NUMERIC ELSE (s.passed::NUMERIC / s.appeared::NUMERIC) * 100.0 END AS pass_pct_of_appeared,
    CASE WHEN s.enrolled = 0 THEN NULL::NUMERIC ELSE (s.passed::NUMERIC / s.enrolled::NUMERIC) * 100.0 END AS pass_pct_of_enrolled,
    b.class_pass_basis AS kpi_pass_basis,
    CASE
      WHEN b.class_pass_basis = 'enrolled' THEN
        CASE WHEN s.enrolled = 0 THEN NULL::NUMERIC ELSE (s.passed::NUMERIC / s.enrolled::NUMERIC) * 100.0 END
      ELSE
        CASE WHEN s.appeared = 0 THEN NULL::NUMERIC ELSE (s.passed::NUMERIC / s.appeared::NUMERIC) * 100.0 END
    END AS kpi_pass_pct,
    s.avg_pct,
    s.highest_pct,
    s.lowest_pct,
    s.band_below_25,
    s.band_25_to_50,
    s.band_50_to_75,
    s.band_75_plus
  FROM stats s
  CROSS JOIN basis b;
$$;

CREATE OR REPLACE FUNCTION public.get_subject_exam_summary(
  p_exam               UUID,
  p_course             UUID DEFAULT NULL,
  p_semester           UUID DEFAULT NULL,
  p_division           UUID DEFAULT NULL,
  p_specialisation     UUID DEFAULT NULL,
  p_include_unapproved BOOLEAN DEFAULT false
)
RETURNS TABLE (
  subject_id       UUID,
  subject_code     TEXT,
  subject_name     TEXT,
  subject_category TEXT,
  max_marks        NUMERIC,
  passing_marks    NUMERIC,
  applicable       BIGINT,
  appeared         BIGINT,
  absent           BIGINT,
  not_eligible     BIGINT,
  malpractice      BIGINT,
  withheld         BIGINT,
  exempt           BIGINT,
  pending          BIGINT,
  passed           BIGINT,
  failed           BIGINT,
  pass_pct         NUMERIC,
  avg_marks        NUMERIC,
  highest_marks    NUMERIC,
  lowest_marks     NUMERIC,
  band_below_25    BIGINT,
  band_25_to_50    BIGINT,
  band_50_to_75    BIGINT,
  band_75_plus     BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH eff AS (
    SELECT
      ssr.subject_id,
      ssr.subject_code::TEXT AS subject_code,
      ssr.subject_name::TEXT AS subject_name,
      ssr.subject_category::TEXT AS subject_category,
      ssr.max_marks,
      ssr.passing_marks,
      CASE WHEN p_include_unapproved OR ssr.is_approved THEN ssr.marks_obtained ELSE NULL::NUMERIC END AS eff_marks,
      CASE WHEN p_include_unapproved OR ssr.is_approved THEN ssr.status ELSE 'PENDING'::TEXT END AS eff_status
    FROM public.v_student_subject_result ssr
    WHERE ssr.exam_id = p_exam
      AND (p_course IS NULL OR ssr.course_id = p_course)
      AND (p_semester IS NULL OR ssr.semester_id = p_semester)
      AND (p_division IS NULL OR ssr.division_id = p_division)
      AND (p_specialisation IS NULL OR ssr.specialisation_id = p_specialisation)
  )
  SELECT
    e.subject_id,
    e.subject_code,
    e.subject_name,
    e.subject_category,
    max(e.max_marks) AS max_marks,
    max(e.passing_marks) AS passing_marks,
    count(*)::BIGINT AS applicable,
    count(*) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL'))::BIGINT AS appeared,
    count(*) FILTER (WHERE e.eff_status = 'ABSENT')::BIGINT AS absent,
    count(*) FILTER (WHERE e.eff_status = 'NOT_ELIGIBLE')::BIGINT AS not_eligible,
    count(*) FILTER (WHERE e.eff_status = 'MALPRACTICE')::BIGINT AS malpractice,
    count(*) FILTER (WHERE e.eff_status = 'WITHHELD')::BIGINT AS withheld,
    count(*) FILTER (WHERE e.eff_status IN ('EXEMPT', 'NOT_APPLICABLE'))::BIGINT AS exempt,
    count(*) FILTER (WHERE e.eff_status = 'PENDING')::BIGINT AS pending,
    count(*) FILTER (WHERE e.eff_status = 'PASS')::BIGINT AS passed,
    count(*) FILTER (WHERE e.eff_status = 'FAIL')::BIGINT AS failed,
    CASE
      WHEN count(*) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL')) = 0 THEN NULL::NUMERIC
      ELSE (
        count(*) FILTER (WHERE e.eff_status = 'PASS')::NUMERIC
        / count(*) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL'))::NUMERIC
      ) * 100.0
    END AS pass_pct,
    avg(e.eff_marks) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL')) AS avg_marks,
    max(e.eff_marks) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL')) AS highest_marks,
    min(e.eff_marks) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL')) AS lowest_marks,
    count(*) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL') AND e.max_marks > 0 AND (e.eff_marks / e.max_marks) * 100.0 < 25)::BIGINT AS band_below_25,
    count(*) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL') AND e.max_marks > 0 AND (e.eff_marks / e.max_marks) * 100.0 >= 25 AND (e.eff_marks / e.max_marks) * 100.0 < 50)::BIGINT AS band_25_to_50,
    count(*) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL') AND e.max_marks > 0 AND (e.eff_marks / e.max_marks) * 100.0 >= 50 AND (e.eff_marks / e.max_marks) * 100.0 < 75)::BIGINT AS band_50_to_75,
    count(*) FILTER (WHERE e.eff_status IN ('PASS', 'FAIL') AND e.max_marks > 0 AND (e.eff_marks / e.max_marks) * 100.0 >= 75)::BIGINT AS band_75_plus
  FROM eff e
  GROUP BY e.subject_id, e.subject_code, e.subject_name, e.subject_category
  ORDER BY (e.subject_category = 'elective'), e.subject_code;
$$;

CREATE OR REPLACE FUNCTION public.get_at_risk_students(
  p_exam               UUID,
  p_course             UUID DEFAULT NULL,
  p_semester           UUID DEFAULT NULL,
  p_division           UUID DEFAULT NULL,
  p_specialisation     UUID DEFAULT NULL,
  p_include_unapproved BOOLEAN DEFAULT false
)
RETURNS TABLE (
  enrolment_id         UUID,
  student_id           UUID,
  roll_number          TEXT,
  student_name         TEXT,
  division_code        TEXT,
  specialisation_name  TEXT,
  total_obtained       NUMERIC,
  total_max            NUMERIC,
  percentage           NUMERIC,
  overall_result       TEXT,
  failed_subjects      JSONB,
  failed_subject_count BIGINT,
  absent_count         BIGINT,
  not_eligible_count   BIGINT,
  malpractice_count    BIGINT,
  fully_absent         BOOLEAN,
  fully_not_eligible   BOOLEAN,
  near_miss            BOOLEAN,
  shortfall            NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH fail_list AS (
    SELECT
      ssr.enrolment_id,
      jsonb_agg(
        jsonb_build_object(
          'code', ssr.subject_code,
          'name', ssr.subject_name,
          'status', ssr.status,
          'marks', ssr.marks_obtained,
          'passing', ssr.passing_marks,
          'max', ssr.max_marks
        )
        ORDER BY ssr.subject_code
      ) AS failed_subjects
    FROM public.v_student_subject_result ssr
    WHERE ssr.exam_id = p_exam
      AND (p_include_unapproved OR ssr.is_approved)
      AND ssr.status IN ('FAIL', 'ABSENT', 'NOT_ELIGIBLE', 'MALPRACTICE')
    GROUP BY ssr.enrolment_id
  )
  SELECT
    r.enrolment_id,
    r.student_id,
    r.roll_number,
    r.student_name,
    r.division_code,
    r.specialisation_name,
    r.total_obtained,
    r.total_max,
    r.percentage,
    r.overall_result,
    coalesce(fl.failed_subjects, '[]'::jsonb) AS failed_subjects,
    r.failed_subject_count,
    r.absent_count,
    r.not_eligible_count,
    r.malpractice_count,
    r.fully_absent,
    r.fully_not_eligible,
    r.near_miss,
    r.shortfall
  FROM public.get_student_exam_results_core(
    p_exam, p_course, p_semester, p_division, p_specialisation, p_include_unapproved
  ) r
  LEFT JOIN fail_list fl ON fl.enrolment_id = r.enrolment_id
  WHERE r.overall_result = 'FAIL'
     OR r.absent_count > 0
     OR r.not_eligible_count > 0
     OR r.malpractice_count > 0
  ORDER BY r.near_miss DESC, r.failed_subject_count DESC, r.percentage ASC NULLS FIRST, r.roll_number ASC;
$$;

CREATE OR REPLACE FUNCTION public.get_student_progress(
  p_student            UUID,
  p_include_unapproved BOOLEAN DEFAULT false
)
RETURNS TABLE (
  exam_id          UUID,
  exam_name        TEXT,
  academic_year_id UUID,
  year_label       TEXT,
  semester_id      UUID,
  semester_number  SMALLINT,
  division_code    TEXT,
  total_obtained   NUMERIC,
  total_max        NUMERIC,
  percentage       NUMERIC,
  overall_result   TEXT,
  appeared         BOOLEAN,
  rank_in_division BIGINT,
  rank_in_class    BIGINT
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    r.exam_id,
    r.exam_name,
    r.academic_year_id,
    r.year_label,
    r.semester_id,
    r.semester_number,
    r.division_code,
    r.total_obtained,
    r.total_max,
    r.percentage,
    r.overall_result,
    r.appeared,
    r.rank_in_division,
    r.rank_in_class
  FROM public.get_student_exam_results_core(NULL, NULL, NULL, NULL, NULL, p_include_unapproved) r
  JOIN public.exam_instances ei ON ei.id = r.exam_id
  WHERE r.student_id = p_student
  ORDER BY ei.start_date ASC, ei.exam_sequence ASC, r.semester_number ASC;
$$;

CREATE OR REPLACE FUNCTION public.get_division_comparison(
  p_exam               UUID,
  p_course             UUID DEFAULT NULL,
  p_semester           UUID DEFAULT NULL,
  p_include_unapproved BOOLEAN DEFAULT false
)
RETURNS TABLE (
  division_id          UUID,
  division_code        TEXT,
  division_name        TEXT,
  enrolled             BIGINT,
  appeared             BIGINT,
  passed               BIGINT,
  failed               BIGINT,
  incomplete           BIGINT,
  fully_absent         BIGINT,
  fully_not_eligible   BIGINT,
  pass_pct_of_appeared NUMERIC,
  pass_pct_of_enrolled NUMERIC,
  avg_pct              NUMERIC,
  highest_pct          NUMERIC,
  lowest_pct           NUMERIC
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  SELECT
    r.division_id,
    r.division_code,
    r.division_name,
    count(*)::BIGINT AS enrolled,
    count(*) FILTER (WHERE r.appeared)::BIGINT AS appeared,
    count(*) FILTER (WHERE r.overall_result = 'PASS')::BIGINT AS passed,
    count(*) FILTER (WHERE r.overall_result = 'FAIL')::BIGINT AS failed,
    count(*) FILTER (WHERE r.overall_result = 'INCOMPLETE')::BIGINT AS incomplete,
    count(*) FILTER (WHERE r.fully_absent)::BIGINT AS fully_absent,
    count(*) FILTER (WHERE r.fully_not_eligible)::BIGINT AS fully_not_eligible,
    CASE
      WHEN count(*) FILTER (WHERE r.appeared) = 0 THEN NULL::NUMERIC
      ELSE (count(*) FILTER (WHERE r.overall_result = 'PASS')::NUMERIC / count(*) FILTER (WHERE r.appeared)::NUMERIC) * 100.0
    END AS pass_pct_of_appeared,
    CASE
      WHEN count(*) = 0 THEN NULL::NUMERIC
      ELSE (count(*) FILTER (WHERE r.overall_result = 'PASS')::NUMERIC / count(*)::NUMERIC) * 100.0
    END AS pass_pct_of_enrolled,
    avg(r.percentage) FILTER (WHERE r.appeared) AS avg_pct,
    max(r.percentage) FILTER (WHERE r.appeared) AS highest_pct,
    min(r.percentage) FILTER (WHERE r.appeared) AS lowest_pct
  FROM public.get_student_exam_results_core(
    p_exam, p_course, p_semester, NULL, NULL, p_include_unapproved
  ) r
  GROUP BY r.division_id, r.division_code, r.division_name
  ORDER BY r.division_code ASC;
$$;

-- ----------------------------------------------------------------------------
-- 6. Staging, Preview & Commit Import Functions (SECURITY DEFINER)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.create_import_batch(
  p_context   JSONB,
  p_file_hash TEXT
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_actor_name TEXT;
  v_course_id  UUID;
  v_year_id    UUID;
  v_sem_id     UUID;
  v_div_id     UUID;
  v_exam_id    UUID;
  v_file_name  TEXT;
  v_batch_id   UUID;
  v_is_admin   BOOLEAN := false;
  v_is_fac     BOOLEAN := false;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'An active session is required.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_super_admin() OR public.has_permission('MARKS_IMPORT')) THEN
    RAISE EXCEPTION 'You do not have permission to import marks.'
      USING ERRCODE = '42501';
  END IF;

  v_course_id := nullif(btrim(coalesce(p_context->>'course_id', '')), '')::UUID;
  v_year_id   := nullif(btrim(coalesce(p_context->>'academic_year_id', '')), '')::UUID;
  v_sem_id    := nullif(btrim(coalesce(p_context->>'semester_id', '')), '')::UUID;
  v_div_id    := nullif(btrim(coalesce(p_context->>'division_id', '')), '')::UUID;
  v_exam_id   := nullif(btrim(coalesce(p_context->>'exam_id', '')), '')::UUID;
  v_file_name := left(coalesce(nullif(btrim(p_context->>'file_name'), ''), 'marks-import.xlsx'), 260);

  IF v_course_id IS NULL OR v_year_id IS NULL OR v_sem_id IS NULL OR v_exam_id IS NULL THEN
    RAISE EXCEPTION 'context must include academic_year_id, course_id, semester_id, and exam_id.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM public.exam_instances ei
    WHERE ei.id = v_exam_id
      AND ei.course_id = v_course_id
      AND ei.academic_year_id = v_year_id
  ) THEN
    RAISE EXCEPTION 'Exam instance does not match the specified course and academic year.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT public.is_super_admin() THEN
    v_is_admin := public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
      AND v_course_id = ANY(public.get_my_admin_course_ids());

    SELECT EXISTS (
      SELECT 1
      FROM public.faculty_offering_assignments foa
      JOIN public.academic_offerings ao ON ao.id = foa.offering_id
      WHERE foa.faculty_user_id = v_uid
        AND foa.is_faculty = true
        AND foa.is_active = true
        AND foa.valid_from <= CURRENT_DATE
        AND (foa.valid_to IS NULL OR foa.valid_to >= CURRENT_DATE)
        AND ao.academic_year_id = v_year_id
        AND ao.course_id = v_course_id
        AND ao.semester_id = v_sem_id
        AND (v_div_id IS NULL OR ao.division_id = v_div_id)
    ) INTO v_is_fac;

    IF NOT v_is_admin AND NOT v_is_fac THEN
      RAISE EXCEPTION 'You do not have access to import marks for this scope.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  SELECT p.full_name INTO v_actor_name
  FROM public.profiles p
  WHERE p.id = v_uid;

  INSERT INTO public.import_batches (
    file_name,
    academic_year_id,
    course_id,
    semester_id,
    division_id,
    status,
    context,
    file_hash,
    staged_at,
    expires_at,
    imported_by,
    imported_by_name
  ) VALUES (
    v_file_name,
    v_year_id,
    v_course_id,
    v_sem_id,
    v_div_id,
    'staged',
    coalesce(p_context, '{}'::jsonb),
    nullif(btrim(coalesce(p_file_hash, '')), ''),
    now(),
    now() + interval '24 hours',
    v_uid,
    coalesce(nullif(v_actor_name, ''), 'User')
  )
  RETURNING id INTO v_batch_id;

  RETURN v_batch_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.stage_marks_import(
  p_batch_id UUID,
  p_rows     JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_batch         RECORD;
  v_exam_id       UUID;
  v_is_admin      BOOLEAN := false;
  v_row           JSONB;
  v_row_no        INTEGER;
  v_roll          TEXT;
  v_div_code      TEXT;
  v_row_div_id    UUID;
  v_stu_name      TEXT;
  v_spec_name     TEXT;
  v_spec_id       UUID;
  v_enr_id        UUID;
  v_enr_name      TEXT;
  v_dup_key       TEXT;
  v_seen_keys     TEXT[] := ARRAY[]::TEXT[];
  v_seen_enrs     UUID[] := ARRAY[]::UUID[];
  v_cells         JSONB;
  v_cell          JSONB;
  v_code_raw      TEXT;
  v_code_norm     TEXT;
  v_val_raw       TEXT;
  v_val_up        TEXT;
  v_sheet_max     NUMERIC;
  v_subj_id       UUID;
  v_subj_cat      public.subject_category_enum;
  v_cfg_max       NUMERIC;
  v_cfg_pass      NUMERIC;
  v_off_id        UUID;
  v_allow_dec     BOOLEAN;
  v_att           TEXT;
  v_marks         NUMERIC;
  v_status        TEXT;
  v_parsed        JSONB;
  v_issues        JSONB;
  v_statuses      TEXT[];
  v_total         NUMERIC;
  v_max_total     NUMERIC;
  v_pct           NUMERIC;
  v_overall       TEXT;
  v_sim           NUMERIC;
  v_sheet_total   NUMERIC;
  v_sheet_pct     NUMERIC;
  v_sheet_res     TEXT;
  v_rule_pct      NUMERIC := 50;
  v_total_rows    INTEGER := 0;
  v_valid_rows    INTEGER := 0;
  v_error_rows    INTEGER := 0;
  v_has_error     BOOLEAN;
  v_missing_rec   RECORD;
  v_missing_count INTEGER := 0;
  v_is_fac_off    BOOLEAN;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'An active session is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_batch
  FROM public.import_batches ib
  WHERE ib.id = p_batch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import batch not found.'
      USING ERRCODE = '23503';
  END IF;

  IF v_batch.status NOT IN ('staged', 'validated') THEN
    RAISE EXCEPTION 'Import batch % is in status % and cannot be re-staged.', p_batch_id, v_batch.status
      USING ERRCODE = '55006';
  END IF;

  IF v_batch.expires_at < now() THEN
    RAISE EXCEPTION 'Import batch has expired. Create a new import batch.'
      USING ERRCODE = '55000';
  END IF;

  v_is_admin := public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
    AND v_batch.course_id = ANY(public.get_my_admin_course_ids());

  IF NOT (public.is_super_admin() OR v_is_admin OR v_batch.imported_by = v_uid) THEN
    RAISE EXCEPTION 'You do not have access to stage rows for this batch.'
      USING ERRCODE = '42501';
  END IF;

  v_exam_id := nullif(btrim(coalesce(v_batch.context->>'exam_id', '')), '')::UUID;

  SELECT coalesce(er.pass_percent_per_subject, 50)
  INTO v_rule_pct
  FROM public.get_effective_result_rule(v_batch.course_id) er;
  v_rule_pct := coalesce(v_rule_pct, 50);

  DELETE FROM public.marks_import_rows WHERE import_batch_id = p_batch_id;
  DELETE FROM public.import_row_errors WHERE import_batch_id = p_batch_id;

  FOR v_row IN SELECT * FROM jsonb_array_elements(coalesce(p_rows, '[]'::jsonb))
  LOOP
    v_total_rows := v_total_rows + 1;
    v_row_no := coalesce(nullif(v_row->>'row_number', '')::INTEGER, v_total_rows);
    v_roll := upper(btrim(coalesce(v_row->>'roll_number', '')));
    v_div_code := upper(btrim(coalesce(v_row->>'division_code', '')));
    v_stu_name := btrim(coalesce(v_row->>'student_name', ''));
    v_spec_name := btrim(coalesce(v_row->>'specialisation_name', ''));
    v_sheet_total := CASE WHEN nullif(btrim(coalesce(v_row->>'sheet_total', '')), '') ~ '^-?\d+(\.\d+)?$' THEN (v_row->>'sheet_total')::NUMERIC ELSE NULL END;
    v_sheet_pct := CASE WHEN nullif(btrim(coalesce(v_row->>'sheet_percent', '')), '') ~ '^-?\d+(\.\d+)?$' THEN (v_row->>'sheet_percent')::NUMERIC ELSE NULL END;
    v_sheet_res := nullif(upper(btrim(coalesce(v_row->>'sheet_result', ''))), '');

    v_issues := '[]'::jsonb;
    v_parsed := '[]'::jsonb;
    v_statuses := ARRAY[]::TEXT[];
    v_total := 0;
    v_max_total := 0;
    v_has_error := false;
    v_enr_id := NULL;
    v_enr_name := NULL;
    v_spec_id := NULL;
    v_row_div_id := v_batch.division_id;

    -- Resolve division per row if supplied
    IF v_div_code <> '' THEN
      SELECT d.id INTO v_row_div_id
      FROM public.divisions d
      WHERE d.semester_id = v_batch.semester_id
        AND upper(d.division_code) = v_div_code
      LIMIT 1;

      IF v_row_div_id IS NULL THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'error', 'code', 'UNKNOWN_DIVISION',
          'message', format('Division "%s" was not found in this semester.', v_div_code),
          'field', 'division_code'
        ));
        v_has_error := true;
      END IF;
    END IF;

    -- Duplicate check inside sheet
    v_dup_key := coalesce(v_row_div_id::TEXT, '') || '|' || v_roll;
    IF v_roll = '' THEN
      v_issues := v_issues || jsonb_build_array(jsonb_build_object(
        'level', 'error', 'code', 'MISSING_ROLL',
        'message', 'Roll number is required.',
        'field', 'roll_number'
      ));
      v_has_error := true;
    ELSIF v_dup_key = ANY(v_seen_keys) THEN
      v_issues := v_issues || jsonb_build_array(jsonb_build_object(
        'level', 'error', 'code', 'DUPLICATE_ROLL',
        'message', format('Duplicate roll number "%s" in sheet.', v_roll),
        'field', 'roll_number'
      ));
      v_has_error := true;
    ELSE
      v_seen_keys := array_append(v_seen_keys, v_dup_key);
    END IF;

    -- Resolve specialisation
    IF v_spec_name <> '' THEN
      SELECT sp.id INTO v_spec_id
      FROM public.specialisations sp
      WHERE sp.course_id = v_batch.course_id
        AND lower(btrim(sp.name)) = lower(v_spec_name)
      LIMIT 1;

      IF v_spec_id IS NULL THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'warning', 'code', 'UNKNOWN_SPECIALISATION',
          'message', format('Specialisation "%s" was not found for this course.', v_spec_name),
          'field', 'specialisation_name'
        ));
      END IF;
    END IF;

    -- Match enrolment by roll number inside batch context
    IF v_roll <> '' AND v_row_div_id IS NOT NULL THEN
      DECLARE
        v_matched_spec_id UUID;
      BEGIN
        SELECT se.id, st.full_name, se.specialisation_id
        INTO v_enr_id, v_enr_name, v_matched_spec_id
        FROM public.student_enrolments se
        JOIN public.students st ON st.id = se.student_id
        WHERE se.academic_year_id = v_batch.academic_year_id
          AND se.course_id = v_batch.course_id
          AND se.semester_id = v_batch.semester_id
          AND se.division_id = v_row_div_id
          AND upper(btrim(se.roll_number)) = v_roll
        LIMIT 1;

        IF v_enr_id IS NOT NULL AND v_spec_id IS NULL THEN
          v_spec_id := v_matched_spec_id;
        END IF;
      END;

      IF v_enr_id IS NULL THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'error', 'code', 'UNKNOWN_ROLL',
          'message', format('No student enrolment found for roll number "%s".', v_roll),
          'field', 'roll_number'
        ));
        v_has_error := true;
      ELSE
        v_seen_enrs := array_append(v_seen_enrs, v_enr_id);
        IF v_stu_name <> '' THEN
          v_sim := public.calc_name_similarity(v_stu_name, v_enr_name);
          IF v_sim < 0.5 THEN
            v_issues := v_issues || jsonb_build_array(jsonb_build_object(
              'level', 'warning', 'code', 'NAME_MISMATCH',
              'message', format('Sheet name "%s" differs from enrolled name "%s" (similarity %s).', v_stu_name, v_enr_name, round(v_sim, 2)),
              'field', 'student_name'
            ));
          END IF;
        END IF;
      END IF;
    END IF;

    -- Parse cells (accepts "cells", "subjects", or "parsed")
    v_cells := coalesce(v_row->'cells', v_row->'subjects', v_row->'parsed', '[]'::jsonb);

    FOR v_cell IN SELECT * FROM jsonb_array_elements(v_cells)
    LOOP
      v_code_raw := btrim(coalesce(v_cell->>'code', v_cell->>'subject_code', ''));
      v_code_norm := public.normalize_subject_alias(v_code_raw);
      v_val_raw := btrim(coalesce(v_cell->>'value', v_cell->>'marks', ''));
      v_val_up := upper(v_val_raw);
      v_sheet_max := CASE WHEN nullif(btrim(coalesce(v_cell->>'max_marks', v_cell->>'max', '')), '') ~ '^\d+(\.\d+)?$' THEN coalesce(v_cell->>'max_marks', v_cell->>'max')::NUMERIC ELSE NULL END;

      v_subj_id := NULL;
      v_subj_cat := NULL;
      v_off_id := NULL;
      v_cfg_max := NULL;
      v_cfg_pass := NULL;
      v_allow_dec := true;
      v_att := 'present';
      v_marks := NULL;

      -- Resolve subject by code/name or subject_aliases
      SELECT s.id, s.subject_category
      INTO v_subj_id, v_subj_cat
      FROM public.subjects s
      WHERE s.course_id = v_batch.course_id
        AND (
          public.normalize_subject_alias(s.subject_code) = v_code_norm
          OR public.normalize_subject_alias(s.subject_name) = v_code_norm
        )
      LIMIT 1;

      IF v_subj_id IS NULL THEN
        SELECT s.id, s.subject_category
        INTO v_subj_id, v_subj_cat
        FROM public.subject_aliases sa
        JOIN public.subjects s ON s.id = sa.subject_id
        WHERE sa.course_id = v_batch.course_id
          AND sa.alias_normalised = v_code_norm
        LIMIT 1;
      END IF;

      IF v_subj_id IS NULL THEN
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'error', 'code', 'UNKNOWN_SUBJECT',
          'message', format('Subject "%s" could not be matched in this course.', v_code_raw),
          'field', v_code_raw
        ));
        v_has_error := true;
        CONTINUE;
      END IF;

      -- Look up offering + config if present
      IF v_row_div_id IS NOT NULL AND v_exam_id IS NOT NULL THEN
        SELECT ao.id, ac.max_marks, ac.passing_marks, ac.allow_decimal
        INTO v_off_id, v_cfg_max, v_cfg_pass, v_allow_dec
        FROM public.academic_offerings ao
        LEFT JOIN public.assessment_configs ac
          ON ac.offering_id = ao.id
         AND ac.exam_id = v_exam_id
         AND ac.is_active = true
        WHERE ao.academic_year_id = v_batch.academic_year_id
          AND ao.course_id = v_batch.course_id
          AND ao.semester_id = v_batch.semester_id
          AND ao.division_id = v_row_div_id
          AND ao.subject_id = v_subj_id
        LIMIT 1;
      END IF;

      -- Faculty assignment scope check
      IF NOT public.is_super_admin() AND NOT v_is_admin THEN
        IF v_off_id IS NULL THEN
          v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'level', 'error', 'code', 'NOT_ASSIGNED_OFFERING',
            'message', format('Faculty may only import marks for assigned offerings (%s).', v_code_raw),
            'field', v_code_raw
          ));
          v_has_error := true;
        ELSE
          SELECT EXISTS (
            SELECT 1
            FROM public.faculty_offering_assignments foa
            WHERE foa.faculty_user_id = v_uid
              AND foa.offering_id = v_off_id
              AND foa.is_faculty = true
              AND foa.is_active = true
              AND foa.valid_from <= CURRENT_DATE
              AND (foa.valid_to IS NULL OR foa.valid_to >= CURRENT_DATE)
          ) INTO v_is_fac_off;

          IF NOT v_is_fac_off THEN
            v_issues := v_issues || jsonb_build_array(jsonb_build_object(
              'level', 'error', 'code', 'NOT_ASSIGNED_OFFERING',
              'message', format('You are not assigned as faculty for offering "%s".', v_code_raw),
              'field', v_code_raw
            ));
            v_has_error := true;
          END IF;
        END IF;
      END IF;

      v_cfg_max := coalesce(v_cfg_max, v_sheet_max);
      v_cfg_pass := coalesce(v_cfg_pass, public.calc_default_passing_marks(v_cfg_max, v_rule_pct));

      -- Parse cell value
      IF v_val_raw = '' OR v_val_up = '-' OR v_val_up = 'NA' THEN
        v_att := 'present';
        v_marks := NULL;
      ELSIF v_val_up = 'AB' THEN
        v_att := 'absent';
        v_marks := NULL;
      ELSIF v_val_up = 'NE' THEN
        v_att := 'not_eligible';
        v_marks := NULL;
      ELSIF v_val_up = 'MPC' THEN
        v_att := 'malpractice';
        v_marks := NULL;
      ELSIF v_val_raw ~ '^-?\d+(\.\d+)?$' THEN
        v_att := 'present';
        v_marks := v_val_raw::NUMERIC;
        IF v_marks < 0 THEN
          v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'level', 'error', 'code', 'NEGATIVE_MARKS',
            'message', format('Negative marks (%s) are not allowed for %s.', v_marks, v_code_raw),
            'field', v_code_raw
          ));
          v_has_error := true;
        ELSIF mod(v_marks * 2, 1) <> 0 THEN
          v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'level', 'error', 'code', 'INVALID_DECIMAL_STEP',
            'message', format('Marks (%s) for %s must be in multiples of 0.5.', v_marks, v_code_raw),
            'field', v_code_raw
          ));
          v_has_error := true;
        ELSIF v_cfg_max IS NOT NULL AND v_marks > v_cfg_max THEN
          v_issues := v_issues || jsonb_build_array(jsonb_build_object(
            'level', 'error', 'code', 'ABOVE_MAX',
            'message', format('Marks (%s) for %s exceed maximum (%s).', v_marks, v_code_raw, v_cfg_max),
            'field', v_code_raw
          ));
          v_has_error := true;
        END IF;
      ELSE
        v_issues := v_issues || jsonb_build_array(jsonb_build_object(
          'level', 'error', 'code', 'INVALID_MARKER',
          'message', format('Unknown cell value "%s" for %s. Allowed: number, AB, NE, MPC.', v_val_raw, v_code_raw),
          'field', v_code_raw
        ));
        v_has_error := true;
        v_att := 'present';
        v_marks := NULL;
      END IF;

      -- Elective applicability check
      IF v_subj_cat = 'elective'::public.subject_category_enum THEN
        IF v_spec_id IS NULL OR NOT EXISTS (
          SELECT 1
          FROM public.specialisation_electives spe
          WHERE spe.specialisation_id = v_spec_id
            AND spe.subject_id = v_subj_id
        ) THEN
          IF v_att <> 'present' OR v_marks IS NOT NULL THEN
            v_issues := v_issues || jsonb_build_array(jsonb_build_object(
              'level', 'error', 'code', 'ELECTIVE_NOT_APPLICABLE',
              'message', format('Elective subject "%s" does not belong to the student''s specialisation.', v_code_raw),
              'field', v_code_raw
            ));
            v_has_error := true;
          END IF;
          CONTINUE;
        END IF;
      END IF;

      v_status := public.calc_subject_status(v_marks, v_att, v_cfg_pass);
      v_statuses := array_append(v_statuses, v_status);

      IF v_status IN ('PASS', 'FAIL') THEN
        v_total := v_total + v_marks;
      END IF;
      IF v_status NOT IN ('EXEMPT', 'NOT_APPLICABLE') AND v_cfg_max IS NOT NULL THEN
        v_max_total := v_max_total + v_cfg_max;
      END IF;

      v_parsed := v_parsed || jsonb_build_array(jsonb_build_object(
        'code', v_code_raw,
        'subject_id', v_subj_id,
        'status', v_att,
        'result_status', v_status,
        'marks', v_marks,
        'max_marks', v_cfg_max,
        'passing_marks', v_cfg_pass
      ));
    END LOOP;

    v_pct := CASE WHEN v_max_total = 0 THEN NULL::NUMERIC ELSE (v_total / v_max_total) * 100.0 END;
    v_overall := public.calc_overall_result(v_statuses);

    INSERT INTO public.marks_import_rows (
      import_batch_id,
      row_number,
      roll_number,
      division_code,
      student_name,
      specialisation_name,
      raw,
      parsed,
      enrolment_id,
      issues,
      sheet_total,
      sheet_percent,
      sheet_result,
      computed_total,
      computed_max,
      computed_percent,
      computed_result
    ) VALUES (
      p_batch_id,
      v_row_no,
      v_roll,
      v_div_code,
      v_stu_name,
      v_spec_name,
      coalesce(v_row->'raw', v_row),
      v_parsed,
      v_enr_id,
      v_issues,
      v_sheet_total,
      v_sheet_pct,
      v_sheet_res,
      v_total,
      v_max_total,
      v_pct,
      v_overall
    );

    IF v_has_error THEN
      v_error_rows := v_error_rows + 1;
      INSERT INTO public.import_row_errors (import_batch_id, row_number, field_name, error_message, raw_row_json)
      SELECT
        p_batch_id,
        v_row_no,
        coalesce(iss->>'field', ''),
        coalesce(iss->>'message', 'Validation error'),
        v_row
      FROM jsonb_array_elements(v_issues) iss
      WHERE iss->>'level' = 'error';
    ELSE
      v_valid_rows := v_valid_rows + 1;
    END IF;
  END LOOP;

  -- Flag enrolled students in scope missing from the sheet
  FOR v_missing_rec IN
    SELECT se.id, se.roll_number, st.full_name, d.division_code
    FROM public.student_enrolments se
    JOIN public.students st ON st.id = se.student_id
    JOIN public.divisions d ON d.id = se.division_id
    WHERE se.academic_year_id = v_batch.academic_year_id
      AND se.course_id = v_batch.course_id
      AND se.semester_id = v_batch.semester_id
      AND (v_batch.division_id IS NULL OR se.division_id = v_batch.division_id)
      AND se.enrolment_status = 'ACTIVE'::public.enrolment_status_enum
      AND NOT (se.id = ANY(v_seen_enrs))
  LOOP
    v_missing_count := v_missing_count + 1;
    INSERT INTO public.import_row_errors (import_batch_id, row_number, field_name, error_message, raw_row_json)
    VALUES (
      p_batch_id,
      0,
      'missing_student',
      format('Enrolled student missing from sheet: %s (%s, Div %s).', v_missing_rec.full_name, v_missing_rec.roll_number, v_missing_rec.division_code),
      jsonb_build_object('enrolment_id', v_missing_rec.id, 'roll_number', v_missing_rec.roll_number, 'student_name', v_missing_rec.full_name, 'division_code', v_missing_rec.division_code)
    );
  END LOOP;

  UPDATE public.import_batches
  SET
    total_rows = v_total_rows,
    valid_rows = v_valid_rows,
    error_rows = v_error_rows,
    status = 'validated',
    staged_at = now()
  WHERE id = p_batch_id;

  RETURN jsonb_build_object(
    'batch_id', p_batch_id,
    'total_rows', v_total_rows,
    'valid_rows', v_valid_rows,
    'error_rows', v_error_rows,
    'missing_students', v_missing_count,
    'status', 'validated'
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.preview_marks_import(p_batch_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid        UUID := auth.uid();
  v_batch      RECORD;
  v_is_admin   BOOLEAN := false;
  v_rows_json  JSONB := '[]'::jsonb;
  v_reconcile  JSONB := '[]'::jsonb;
  v_missing    JSONB := '[]'::jsonb;
  v_r          RECORD;
  v_tot_diff   BOOLEAN;
  v_pct_diff   BOOLEAN;
  v_res_diff   BOOLEAN;
  v_enrolled   INTEGER := 0;
  v_appeared   INTEGER := 0;
  v_passed     INTEGER := 0;
  v_failed     INTEGER := 0;
  v_incomplete INTEGER := 0;
  v_full_abs   INTEGER := 0;
  v_full_ne    INTEGER := 0;
  v_statuses   TEXT[];
  v_cell       JSONB;
  v_comp_tot   NUMERIC;
  v_comp_max   NUMERIC;
  v_comp_pct   NUMERIC;
  v_comp_res   TEXT;
  v_has_num    BOOLEAN;
  v_cnt_all    INTEGER;
  v_cnt_ab     INTEGER;
  v_cnt_ne     INTEGER;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'An active session is required.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_batch
  FROM public.import_batches ib
  WHERE ib.id = p_batch_id;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import batch not found.'
      USING ERRCODE = '23503';
  END IF;

  v_is_admin := public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
    AND v_batch.course_id = ANY(public.get_my_admin_course_ids());

  IF NOT (public.is_super_admin() OR v_is_admin OR v_batch.imported_by = v_uid) THEN
    RAISE EXCEPTION 'You do not have access to preview this import batch.'
      USING ERRCODE = '42501';
  END IF;

  FOR v_r IN
    SELECT *
    FROM public.marks_import_rows mir
    WHERE mir.import_batch_id = p_batch_id
    ORDER BY mir.row_number ASC
  LOOP
    v_enrolled := v_enrolled + 1;
    v_statuses := ARRAY[]::TEXT[];
    v_comp_tot := 0;
    v_comp_max := 0;
    v_has_num := false;
    v_cnt_all := 0;
    v_cnt_ab := 0;
    v_cnt_ne := 0;

    FOR v_cell IN SELECT * FROM jsonb_array_elements(v_r.parsed)
    LOOP
      DECLARE
        c_att   TEXT := coalesce(v_cell->>'status', 'present');
        c_marks NUMERIC := CASE WHEN v_cell->>'marks' IS NULL THEN NULL ELSE (v_cell->>'marks')::NUMERIC END;
        c_pass  NUMERIC := CASE WHEN v_cell->>'passing_marks' IS NULL THEN 0 ELSE (v_cell->>'passing_marks')::NUMERIC END;
        c_max   NUMERIC := CASE WHEN v_cell->>'max_marks' IS NULL THEN 0 ELSE (v_cell->>'max_marks')::NUMERIC END;
        c_st    TEXT;
      BEGIN
        c_st := public.calc_subject_status(c_marks, c_att, c_pass);
        v_statuses := array_append(v_statuses, c_st);
        IF c_st IN ('PASS', 'FAIL') THEN
          v_comp_tot := v_comp_tot + coalesce(c_marks, 0);
          v_has_num := true;
        END IF;
        IF c_st NOT IN ('EXEMPT', 'NOT_APPLICABLE') THEN
          v_comp_max := v_comp_max + c_max;
          v_cnt_all := v_cnt_all + 1;
        END IF;
        IF c_st = 'ABSENT' THEN v_cnt_ab := v_cnt_ab + 1; END IF;
        IF c_st = 'NOT_ELIGIBLE' THEN v_cnt_ne := v_cnt_ne + 1; END IF;
      END;
    END LOOP;

    v_comp_pct := CASE WHEN v_comp_max = 0 THEN NULL::NUMERIC ELSE (v_comp_tot / v_comp_max) * 100.0 END;
    v_comp_res := public.calc_overall_result(v_statuses);

    IF v_has_num THEN v_appeared := v_appeared + 1; END IF;
    IF v_comp_res = 'PASS' THEN v_passed := v_passed + 1;
    ELSIF v_comp_res = 'FAIL' THEN v_failed := v_failed + 1;
    ELSIF v_comp_res = 'INCOMPLETE' THEN v_incomplete := v_incomplete + 1;
    END IF;
    IF v_cnt_all > 0 AND v_cnt_ab = v_cnt_all THEN v_full_abs := v_full_abs + 1; END IF;
    IF v_cnt_all > 0 AND v_cnt_ne = v_cnt_all THEN v_full_ne := v_full_ne + 1; END IF;

    v_tot_diff := (v_r.sheet_total IS NOT NULL AND v_r.sheet_total <> v_comp_tot);
    v_pct_diff := (
      v_r.sheet_percent IS NOT NULL
      AND v_comp_pct IS NOT NULL
      AND NOT (
        v_r.sheet_percent = round(v_comp_pct, 0)
        OR v_r.sheet_percent = floor(v_comp_pct)
        OR v_r.sheet_percent = round(v_comp_pct, 1)
        OR v_r.sheet_percent = round(v_comp_pct, 2)
        OR v_r.sheet_percent = trunc(v_comp_pct, 1)
        OR v_r.sheet_percent = trunc(v_comp_pct, 2)
        OR abs(v_r.sheet_percent - v_comp_pct) <= 0.01
      )
    );
    v_res_diff := (v_r.sheet_result IS NOT NULL AND upper(btrim(v_r.sheet_result)) <> v_comp_res);

    IF v_tot_diff OR v_pct_diff OR v_res_diff THEN
      v_reconcile := v_reconcile || jsonb_build_array(jsonb_build_object(
        'row_number', v_r.row_number,
        'roll_number', v_r.roll_number,
        'student_name', v_r.student_name,
        'sheet_total', v_r.sheet_total,
        'computed_total', v_comp_tot,
        'sheet_percent', v_r.sheet_percent,
        'computed_percent', v_comp_pct,
        'sheet_result', v_r.sheet_result,
        'computed_result', v_comp_res,
        'total_mismatch', v_tot_diff,
        'percent_mismatch', v_pct_diff,
        'result_mismatch', v_res_diff
      ));
    END IF;

    v_rows_json := v_rows_json || jsonb_build_array(jsonb_build_object(
      'row_number', v_r.row_number,
      'roll_number', v_r.roll_number,
      'division_code', v_r.division_code,
      'student_name', v_r.student_name,
      'specialisation_name', v_r.specialisation_name,
      'enrolment_id', v_r.enrolment_id,
      'computed_total', v_comp_tot,
      'computed_max', v_comp_max,
      'computed_percent', v_comp_pct,
      'computed_result', v_comp_res,
      'sheet_total', v_r.sheet_total,
      'sheet_percent', v_r.sheet_percent,
      'sheet_result', v_r.sheet_result,
      'issues', v_r.issues
    ));
  END LOOP;

  SELECT coalesce(jsonb_agg(e.raw_row_json), '[]'::jsonb)
  INTO v_missing
  FROM public.import_row_errors e
  WHERE e.import_batch_id = p_batch_id
    AND e.row_number = 0
    AND e.field_name = 'missing_student';

  RETURN jsonb_build_object(
    'batch_id', p_batch_id,
    'status', v_batch.status,
    'expires_at', v_batch.expires_at,
    'summary', jsonb_build_object(
      'enrolled', v_enrolled,
      'appeared', v_appeared,
      'passed', v_passed,
      'failed', v_failed,
      'incomplete', v_incomplete,
      'fully_absent', v_full_abs,
      'fully_not_eligible', v_full_ne,
      'pass_pct_of_appeared', CASE WHEN v_appeared = 0 THEN NULL ELSE (v_passed::NUMERIC / v_appeared::NUMERIC) * 100.0 END,
      'pass_pct_of_enrolled', CASE WHEN v_enrolled = 0 THEN NULL ELSE (v_passed::NUMERIC / v_enrolled::NUMERIC) * 100.0 END
    ),
    'reconciliation', v_reconcile,
    'missing_enrolments', v_missing,
    'rows', v_rows_json
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.commit_marks_import(
  p_batch_id         UUID,
  p_approve          BOOLEAN DEFAULT false,
  p_create_students  BOOLEAN DEFAULT false,
  p_overwrite_drafts BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_uid              UUID := auth.uid();
  v_actor_name       TEXT;
  v_actor_role       TEXT := 'SYSTEM';
  v_batch            RECORD;
  v_exam_id          UUID;
  v_college_id       UUID;
  v_is_admin         BOOLEAN := false;
  v_can_create_stu   BOOLEAN := false;
  v_allow_cfg        BOOLEAN := false;
  v_rule_pct         NUMERIC := 50;
  v_row              RECORD;
  v_cell             JSONB;
  v_iss              JSONB;
  v_row_div_id       UUID;
  v_spec_id          UUID;
  v_enr_id           UUID;
  v_new_stu_id       UUID;
  v_subj_id          UUID;
  v_off_id           UUID;
  v_cfg_id           UUID;
  v_cfg_max          NUMERIC;
  v_sheet_max        NUMERIC;
  v_sub_id           UUID;
  v_sub_status       public.submission_status_enum;
  v_att              public.attendance_status_enum;
  v_marks            NUMERIC;
  v_touched_subs     UUID[] := ARRAY[]::UUID[];
  v_touched_offs     UUID[] := ARRAY[]::UUID[];
  v_created_students INTEGER := 0;
  v_created_configs  INTEGER := 0;
  v_upserted_marks   INTEGER := 0;
  v_skipped_marks    INTEGER := 0;
  v_approved_subs    INTEGER := 0;
  v_is_fac_off       BOOLEAN;
  v_tag              TEXT;
BEGIN
  IF v_uid IS NULL OR NOT public.is_active_user() THEN
    RAISE EXCEPTION 'An active session is required.'
      USING ERRCODE = '42501';
  END IF;

  IF NOT (public.is_super_admin() OR public.has_permission('MARKS_IMPORT')) THEN
    RAISE EXCEPTION 'You do not have permission to commit marks imports.'
      USING ERRCODE = '42501';
  END IF;

  SELECT * INTO v_batch
  FROM public.import_batches ib
  WHERE ib.id = p_batch_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Import batch not found.'
      USING ERRCODE = '23503';
  END IF;

  IF v_batch.status NOT IN ('staged', 'validated') THEN
    RAISE EXCEPTION 'Import batch % cannot be committed from status %.', p_batch_id, v_batch.status
      USING ERRCODE = '55006';
  END IF;

  IF v_batch.expires_at < now() THEN
    RAISE EXCEPTION 'Import batch has expired. Re-stage the sheet before committing.'
      USING ERRCODE = '55000';
  END IF;

  v_is_admin := public.has_role('COLLEGE_ADMIN'::public.role_code_enum)
    AND v_batch.course_id = ANY(public.get_my_admin_course_ids());

  IF NOT (public.is_super_admin() OR v_is_admin OR v_batch.imported_by = v_uid) THEN
    RAISE EXCEPTION 'You do not have access to commit this import batch.'
      USING ERRCODE = '42501';
  END IF;

  IF p_approve THEN
    IF NOT (
      public.is_super_admin()
      OR (
        public.has_permission('MARKS_IMPORT_APPROVE')
        AND v_batch.course_id = ANY(public.get_my_admin_course_ids())
      )
    ) THEN
      RAISE EXCEPTION 'You do not have permission to approve imported marks.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  IF p_create_students THEN
    v_can_create_stu := public.is_super_admin()
      OR (public.has_permission('STUDENT_CREATE') AND v_batch.course_id = ANY(public.get_my_admin_course_ids()));
    IF NOT v_can_create_stu THEN
      RAISE EXCEPTION 'You do not have permission (STUDENT_CREATE) to create provisional students.'
        USING ERRCODE = '42501';
    END IF;
  END IF;

  v_exam_id := nullif(btrim(coalesce(v_batch.context->>'exam_id', '')), '')::UUID;
  v_allow_cfg := coalesce((v_batch.context->>'allow_create_configs')::BOOLEAN, false)
    AND coalesce((v_batch.context->>'confirmed_create_configs')::BOOLEAN, false);

  SELECT c.college_id INTO v_college_id FROM public.courses c WHERE c.id = v_batch.course_id;
  SELECT coalesce(er.pass_percent_per_subject, 50) INTO v_rule_pct
  FROM public.get_effective_result_rule(v_batch.course_id) er;
  v_rule_pct := coalesce(v_rule_pct, 50);

  SELECT p.full_name INTO v_actor_name FROM public.profiles p WHERE p.id = v_uid;
  SELECT ur.role_code::TEXT INTO v_actor_role
  FROM public.user_roles ur
  WHERE ur.user_id = v_uid
  ORDER BY CASE ur.role_code
    WHEN 'SUPER_ADMIN'          THEN 1
    WHEN 'COLLEGE_ADMIN'        THEN 2
    WHEN 'ACADEMIC_COORDINATOR' THEN 3
    WHEN 'SUBJECT_INCHARGE'     THEN 4
    ELSE 5
  END
  LIMIT 1;

  -- Check for blocking staging errors
  FOR v_row IN
    SELECT * FROM public.marks_import_rows WHERE import_batch_id = p_batch_id ORDER BY row_number ASC
  LOOP
    FOR v_iss IN SELECT * FROM jsonb_array_elements(v_row.issues)
    LOOP
      IF v_iss->>'level' = 'error' THEN
        IF v_iss->>'code' = 'UNKNOWN_ROLL' AND p_create_students THEN
          CONTINUE;
        END IF;
        RAISE EXCEPTION 'Cannot commit batch: row % has blocking error (%) — %',
          v_row.row_number, v_iss->>'code', v_iss->>'message'
          USING ERRCODE = '22023';
      END IF;
    END LOOP;
  END LOOP;

  -- Process each staged row inside ONE transaction
  FOR v_row IN
    SELECT * FROM public.marks_import_rows WHERE import_batch_id = p_batch_id ORDER BY row_number ASC
  LOOP
    v_row_div_id := v_batch.division_id;
    IF v_row.division_code <> '' THEN
      SELECT d.id INTO v_row_div_id
      FROM public.divisions d
      WHERE d.semester_id = v_batch.semester_id
        AND upper(d.division_code) = upper(v_row.division_code)
      LIMIT 1;
    END IF;

    v_spec_id := NULL;
    IF v_row.specialisation_name <> '' THEN
      SELECT sp.id INTO v_spec_id
      FROM public.specialisations sp
      WHERE sp.course_id = v_batch.course_id
        AND lower(btrim(sp.name)) = lower(btrim(v_row.specialisation_name))
      LIMIT 1;
    END IF;

    v_enr_id := v_row.enrolment_id;
    IF v_enr_id IS NULL AND p_create_students THEN
      v_tag := replace(gen_random_uuid()::TEXT, '-', '');
      INSERT INTO public.students (
        college_id,
        admission_number,
        university_register_number,
        full_name,
        is_provisional,
        status
      ) VALUES (
        v_college_id,
        'PROV-ADM-' || upper(left(v_tag, 10)),
        'PROV-USN-' || upper(left(v_tag, 10)),
        coalesce(nullif(btrim(v_row.student_name), ''), 'Provisional ' || v_row.roll_number),
        true,
        'ACTIVE'::public.student_status_enum
      )
      RETURNING id INTO v_new_stu_id;

      INSERT INTO public.student_enrolments (
        student_id,
        academic_year_id,
        course_id,
        semester_id,
        division_id,
        roll_number,
        specialisation_id,
        enrolment_status
      ) VALUES (
        v_new_stu_id,
        v_batch.academic_year_id,
        v_batch.course_id,
        v_batch.semester_id,
        v_row_div_id,
        v_row.roll_number,
        v_spec_id,
        'ACTIVE'::public.enrolment_status_enum
      )
      RETURNING id INTO v_enr_id;

      v_created_students := v_created_students + 1;
    END IF;

    IF v_enr_id IS NULL THEN
      RAISE EXCEPTION 'Missing enrolment for roll number % at row %.', v_row.roll_number, v_row.row_number
        USING ERRCODE = '23503';
    END IF;

    FOR v_cell IN SELECT * FROM jsonb_array_elements(v_row.parsed)
    LOOP
      v_subj_id := nullif(v_cell->>'subject_id', '')::UUID;
      v_sheet_max := CASE WHEN v_cell->>'max_marks' IS NULL THEN NULL ELSE (v_cell->>'max_marks')::NUMERIC END;
      v_att := coalesce((v_cell->>'status')::public.attendance_status_enum, 'present'::public.attendance_status_enum);
      v_marks := CASE WHEN v_cell->>'marks' IS NULL THEN NULL ELSE (v_cell->>'marks')::NUMERIC END;

      -- Skip blank cells (no marks entered yet)
      IF v_att = 'present'::public.attendance_status_enum AND v_marks IS NULL THEN
        v_skipped_marks := v_skipped_marks + 1;
        CONTINUE;
      END IF;

      -- Locate or optionally create offering
      SELECT ao.id INTO v_off_id
      FROM public.academic_offerings ao
      WHERE ao.academic_year_id = v_batch.academic_year_id
        AND ao.course_id = v_batch.course_id
        AND ao.semester_id = v_batch.semester_id
        AND ao.division_id = v_row_div_id
        AND ao.subject_id = v_subj_id
      LIMIT 1;

      IF v_off_id IS NULL THEN
        IF NOT v_allow_cfg THEN
          RAISE EXCEPTION 'Offering missing for subject % in this division. Enable and confirm config creation first.', coalesce(v_cell->>'code', v_subj_id::TEXT)
            USING ERRCODE = '23503';
        END IF;
        INSERT INTO public.academic_offerings (
          academic_year_id, course_id, semester_id, division_id, subject_id
        ) VALUES (
          v_batch.academic_year_id, v_batch.course_id, v_batch.semester_id, v_row_div_id, v_subj_id
        )
        RETURNING id INTO v_off_id;
      END IF;

      -- Enforce faculty-only offering scope at commit time too
      IF NOT public.is_super_admin() AND NOT v_is_admin THEN
        SELECT EXISTS (
          SELECT 1
          FROM public.faculty_offering_assignments foa
          WHERE foa.faculty_user_id = v_uid
            AND foa.offering_id = v_off_id
            AND foa.is_faculty = true
            AND foa.is_active = true
            AND foa.valid_from <= CURRENT_DATE
            AND (foa.valid_to IS NULL OR foa.valid_to >= CURRENT_DATE)
        ) INTO v_is_fac_off;

        IF NOT v_is_fac_off THEN
          RAISE EXCEPTION 'Faculty may only import marks for offerings where they are assigned as faculty.'
            USING ERRCODE = '42501';
        END IF;
      END IF;

      -- Locate or optionally create assessment config
      SELECT ac.id, ac.max_marks INTO v_cfg_id, v_cfg_max
      FROM public.assessment_configs ac
      WHERE ac.offering_id = v_off_id
        AND ac.exam_id = v_exam_id
      LIMIT 1;

      IF v_cfg_id IS NULL THEN
        IF NOT v_allow_cfg OR v_sheet_max IS NULL OR v_sheet_max <= 0 THEN
          RAISE EXCEPTION 'Assessment config missing for subject % and config creation is not confirmed.', coalesce(v_cell->>'code', v_subj_id::TEXT)
            USING ERRCODE = '23503';
        END IF;
        INSERT INTO public.assessment_configs (
          offering_id, exam_id, max_marks, passing_marks, allow_decimal
        ) VALUES (
          v_off_id, v_exam_id, v_sheet_max,
          public.calc_default_passing_marks(v_sheet_max, v_rule_pct),
          true
        )
        RETURNING id, max_marks INTO v_cfg_id, v_cfg_max;
        v_created_configs := v_created_configs + 1;
      ELSIF v_sheet_max IS NOT NULL AND v_cfg_max <> v_sheet_max THEN
        RAISE EXCEPTION 'Existing assessment config for % has max_marks %, which differs from sheet max_marks %.',
          coalesce(v_cell->>'code', v_subj_id::TEXT), v_cfg_max, v_sheet_max
          USING ERRCODE = '22023';
      END IF;

      -- Check submission lock status
      SELECT ms.id, ms.status INTO v_sub_id, v_sub_status
      FROM public.marks_submissions ms
      WHERE ms.offering_id = v_off_id
        AND ms.exam_id = v_exam_id;

      IF v_sub_status IN ('submitted'::public.submission_status_enum, 'approved'::public.submission_status_enum) THEN
        RAISE EXCEPTION 'Marks submission for % is already %. Return or reopen it before importing.',
          coalesce(v_cell->>'code', v_subj_id::TEXT), v_sub_status
          USING ERRCODE = '55006';
      END IF;

      IF v_sub_id IS NULL THEN
        INSERT INTO public.marks_submissions (offering_id, exam_id, status)
        VALUES (v_off_id, v_exam_id, 'draft'::public.submission_status_enum)
        ON CONFLICT (offering_id, exam_id) DO NOTHING;

        SELECT ms.id INTO v_sub_id
        FROM public.marks_submissions ms
        WHERE ms.offering_id = v_off_id AND ms.exam_id = v_exam_id;
      END IF;

      IF NOT (v_sub_id = ANY(v_touched_subs)) THEN
        v_touched_subs := array_append(v_touched_subs, v_sub_id);
        v_touched_offs := array_append(v_touched_offs, v_off_id);
      END IF;

      IF p_overwrite_drafts THEN
        INSERT INTO public.marks_entries (
          enrolment_id,
          assessment_config_id,
          marks_obtained,
          attendance_status,
          entered_by,
          updated_by,
          submission_id
        ) VALUES (
          v_enr_id,
          v_cfg_id,
          v_marks,
          v_att,
          v_uid,
          v_uid,
          v_sub_id
        )
        ON CONFLICT (enrolment_id, assessment_config_id) DO UPDATE SET
          marks_obtained    = EXCLUDED.marks_obtained,
          attendance_status = EXCLUDED.attendance_status,
          updated_by        = v_uid,
          submission_id     = v_sub_id;
        v_upserted_marks := v_upserted_marks + 1;
      ELSE
        INSERT INTO public.marks_entries (
          enrolment_id,
          assessment_config_id,
          marks_obtained,
          attendance_status,
          entered_by,
          updated_by,
          submission_id
        ) VALUES (
          v_enr_id,
          v_cfg_id,
          v_marks,
          v_att,
          v_uid,
          v_uid,
          v_sub_id
        )
        ON CONFLICT (enrolment_id, assessment_config_id) DO NOTHING;
        IF FOUND THEN
          v_upserted_marks := v_upserted_marks + 1;
        ELSE
          v_skipped_marks := v_skipped_marks + 1;
        END IF;
      END IF;
    END LOOP;
  END LOOP;

  -- Approve touched submissions when requested and authorized
  IF p_approve AND coalesce(array_length(v_touched_subs, 1), 0) > 0 THEN
    UPDATE public.marks_submissions
    SET
      status            = 'approved'::public.submission_status_enum,
      submitted_by      = coalesce(submitted_by, v_uid),
      submitted_by_name = coalesce(nullif(submitted_by_name, ''), coalesce(v_actor_name, 'Admin')),
      submitted_at      = coalesce(submitted_at, now()),
      reviewed_by       = v_uid,
      reviewed_by_name  = coalesce(v_actor_name, 'Admin'),
      reviewed_at       = now(),
      reviewer_comments = 'Imported from official sheet ' || p_batch_id::TEXT,
      updated_at        = now()
    WHERE id = ANY(v_touched_subs);

    GET DIAGNOSTICS v_approved_subs = ROW_COUNT;

    INSERT INTO public.audit_logs (
      actor_user_id,
      actor_name,
      actor_role,
      action_code,
      entity_name,
      entity_record_id,
      course_id,
      new_value_snapshot,
      source,
      remarks
    ) VALUES (
      v_uid,
      coalesce(v_actor_name, 'Admin'),
      coalesce(v_actor_role, 'COLLEGE_ADMIN'),
      'MARKS_APPROVED',
      'import_batches',
      p_batch_id::TEXT,
      v_batch.course_id,
      jsonb_build_object(
        'batch_id', p_batch_id,
        'approved_submissions', v_approved_subs,
        'upserted_marks', v_upserted_marks,
        'created_students', v_created_students
      ),
      'ADMIN_IMPORT_APPROVED',
      'Imported from official sheet ' || p_batch_id::TEXT
    );
  END IF;

  UPDATE public.import_batches
  SET status = 'committed'
  WHERE id = p_batch_id;

  RETURN jsonb_build_object(
    'batch_id', p_batch_id,
    'status', 'committed',
    'created_students', v_created_students,
    'created_configs', v_created_configs,
    'upserted_marks', v_upserted_marks,
    'skipped_marks', v_skipped_marks,
    'approved_submissions', v_approved_subs
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 7. Maintenance purge function (includes expired staging rows purge)
--    Called by supabase/functions/maintenance/handler.ts (service_role).
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.purge_expired_security_rows()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_jwt_role       TEXT := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb->>'role', '');
  v_otp_deleted    INTEGER := 0;
  v_tok_deleted    INTEGER := 0;
  v_rl_deleted     INTEGER := 0;
  v_stage_deleted  INTEGER := 0;
  v_batch_expired  INTEGER := 0;
BEGIN
  IF v_jwt_role <> 'service_role' AND current_user NOT IN ('postgres', 'service_role') THEN
    RAISE EXCEPTION 'Only service_role may purge expired security and staging rows.'
      USING ERRCODE = '42501';
  END IF;

  DELETE FROM public.otp_challenges
  WHERE expires_at < now() - interval '1 day';
  GET DIAGNOSTICS v_otp_deleted = ROW_COUNT;

  DELETE FROM public.onboarding_tokens
  WHERE expires_at < now() - interval '1 day';
  GET DIAGNOSTICS v_tok_deleted = ROW_COUNT;

  DELETE FROM public.rate_limits
  WHERE updated_at < now() - interval '2 days';
  GET DIAGNOSTICS v_rl_deleted = ROW_COUNT;

  DELETE FROM public.marks_import_rows mir
  USING public.import_batches ib
  WHERE mir.import_batch_id = ib.id
    AND ib.status IN ('staged', 'validated')
    AND ib.expires_at < now();
  GET DIAGNOSTICS v_stage_deleted = ROW_COUNT;

  UPDATE public.import_batches
  SET status = 'cancelled'
  WHERE status IN ('staged', 'validated')
    AND expires_at < now();
  GET DIAGNOSTICS v_batch_expired = ROW_COUNT;

  RETURN jsonb_build_object(
    'otp_challenges_deleted', v_otp_deleted,
    'onboarding_tokens_deleted', v_tok_deleted,
    'rate_limits_deleted', v_rl_deleted,
    'marks_import_rows_deleted', v_stage_deleted,
    'import_batches_expired', v_batch_expired
  );
END;
$$;

-- ----------------------------------------------------------------------------
-- 8. Explicit Privileges (authenticated & service_role; nothing to anon)
-- ----------------------------------------------------------------------------
REVOKE ALL ON TABLE public.v_student_subject_result FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.v_student_exam_result    FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.v_student_subject_result TO authenticated, service_role;
GRANT SELECT ON TABLE public.v_student_exam_result    TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.normalize_subject_alias(TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.calc_default_passing_marks(NUMERIC, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.calc_subject_status(NUMERIC, TEXT, NUMERIC) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.calc_overall_result(TEXT[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.calc_name_similarity(TEXT, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_effective_result_rule(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_student_exam_results_core(UUID, UUID, UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_exam_sheet(UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_exam_summary(UUID, UUID, UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_subject_exam_summary(UUID, UUID, UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_at_risk_students(UUID, UUID, UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_student_progress(UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.get_division_comparison(UUID, UUID, UUID, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_import_batch(JSONB, TEXT) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.stage_marks_import(UUID, JSONB) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.preview_marks_import(UUID) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.commit_marks_import(UUID, BOOLEAN, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.purge_expired_security_rows() FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.normalize_subject_alias(TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.calc_default_passing_marks(NUMERIC, NUMERIC) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.calc_subject_status(NUMERIC, TEXT, NUMERIC) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.calc_overall_result(TEXT[]) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.calc_name_similarity(TEXT, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_effective_result_rule(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_student_exam_results_core(UUID, UUID, UUID, UUID, UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_exam_sheet(UUID, UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_exam_summary(UUID, UUID, UUID, UUID, UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_subject_exam_summary(UUID, UUID, UUID, UUID, UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_at_risk_students(UUID, UUID, UUID, UUID, UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_student_progress(UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.get_division_comparison(UUID, UUID, UUID, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.create_import_batch(JSONB, TEXT) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.stage_marks_import(UUID, JSONB) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.preview_marks_import(UUID) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.commit_marks_import(UUID, BOOLEAN, BOOLEAN, BOOLEAN) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.purge_expired_security_rows() TO service_role;

COMMIT;
