-- ============================================================================
-- KLE College Result Analysis System — Database Inspection Script
-- File: database/updated query/00_inspect_existing.sql
-- Purpose: Read-only inspection of schema 'public', tables, columns,
--          constraints, indexes, RLS status, policies, enums, triggers & functions.
-- Safe to execute at any time; produces zero side effects.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Tables Overview (Schema, Table Name, Row Estimate, RLS Status)
-- ----------------------------------------------------------------------------
SELECT
  c.relname AS table_name,
  c.reltuples::bigint AS approximate_row_count,
  c.relrowsecurity AS rls_enabled,
  c.relforcerowsecurity AS rls_enforced,
  pg_size_pretty(pg_total_relation_size(c.oid)) AS total_size
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relkind = 'r'
ORDER BY c.relname;

-- ----------------------------------------------------------------------------
-- 2. Column Definitions across Public Schema
-- ----------------------------------------------------------------------------
SELECT
  table_name,
  ordinal_position,
  column_name,
  data_type,
  udt_name,
  character_maximum_length,
  is_nullable,
  column_default
FROM information_schema.columns
WHERE table_schema = 'public'
ORDER BY table_name, ordinal_position;

-- ----------------------------------------------------------------------------
-- 3. Primary Keys & Unique Constraints
-- ----------------------------------------------------------------------------
SELECT
  tc.table_name,
  tc.constraint_name,
  tc.constraint_type,
  kcu.column_name
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
  AND tc.table_schema = kcu.table_schema
WHERE tc.table_schema = 'public'
  AND tc.constraint_type IN ('PRIMARY KEY', 'UNIQUE')
ORDER BY tc.table_name, tc.constraint_type DESC, kcu.ordinal_position;

-- ----------------------------------------------------------------------------
-- 4. Foreign Key Relationships
-- ----------------------------------------------------------------------------
SELECT
  tc.table_name AS source_table,
  kcu.column_name AS source_column,
  ccu.table_name AS referenced_table,
  ccu.column_name AS referenced_column,
  rc.update_rule,
  rc.delete_rule,
  tc.constraint_name
FROM information_schema.table_constraints tc
JOIN information_schema.key_column_usage kcu
  ON tc.constraint_name = kcu.constraint_name
  AND tc.table_schema = kcu.table_schema
JOIN information_schema.referential_constraints rc
  ON tc.constraint_name = rc.constraint_name
JOIN information_schema.constraint_column_usage ccu
  ON ccu.constraint_name = tc.constraint_name
  AND ccu.table_schema = tc.table_schema
WHERE tc.table_schema = 'public'
  AND tc.constraint_type = 'FOREIGN KEY'
ORDER BY tc.table_name, kcu.column_name;

-- ----------------------------------------------------------------------------
-- 5. Indexes Defined in Schema
-- ----------------------------------------------------------------------------
SELECT
  schemaname,
  tablename,
  indexname,
  indexdef
FROM pg_indexes
WHERE schemaname = 'public'
ORDER BY tablename, indexname;

-- ----------------------------------------------------------------------------
-- 6. Row Level Security (RLS) Policies
-- ----------------------------------------------------------------------------
SELECT
  schemaname,
  tablename,
  policyname,
  permissive,
  roles,
  cmd,
  qual AS using_expression,
  with_check AS with_check_expression
FROM pg_policies
WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- ----------------------------------------------------------------------------
-- 7. User-Defined ENUM Types & Values
-- ----------------------------------------------------------------------------
SELECT
  t.typname AS enum_name,
  e.enumlabel AS enum_value,
  e.enumsortorder AS sort_order
FROM pg_type t
JOIN pg_enum e ON t.oid = e.enumtypid
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE n.nspname = 'public'
ORDER BY t.typname, e.enumsortorder;

-- ----------------------------------------------------------------------------
-- 8. Triggers in Public Schema
-- ----------------------------------------------------------------------------
SELECT
  trigger_schema,
  event_object_table AS table_name,
  trigger_name,
  event_manipulation AS event,
  action_timing AS timing,
  action_statement AS statement
FROM information_schema.triggers
WHERE trigger_schema = 'public'
ORDER BY event_object_table, trigger_name;

-- ----------------------------------------------------------------------------
-- 9. Functions & Stored Procedures (Security Definer & Search Path)
-- ----------------------------------------------------------------------------
SELECT
  n.nspname AS schema_name,
  p.proname AS function_name,
  pg_get_function_arguments(p.oid) AS argument_list,
  t.typname AS return_type,
  p.prosecdef AS is_security_definer,
  p.proconfig AS configuration_settings
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
JOIN pg_type t ON t.oid = p.prorettype
WHERE n.nspname = 'public'
ORDER BY p.proname;

-- ----------------------------------------------------------------------------
-- 10. Actual Table Row Counts (Safe Aggregation)
-- ----------------------------------------------------------------------------
DO $$
DECLARE
  r RECORD;
  v_count BIGINT;
BEGIN
  RAISE NOTICE '==================================================';
  RAISE NOTICE 'KLE SYSTEM — ACTUAL ROW COUNTS IN PUBLIC SCHEMA:';
  RAISE NOTICE '==================================================';
  FOR r IN (
    SELECT table_name
    FROM information_schema.tables
    WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
    ORDER BY table_name
  ) LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', r.table_name) INTO v_count;
    RAISE NOTICE 'Table %: % row(s)', r.table_name, v_count;
  END LOOP;
END $$;
