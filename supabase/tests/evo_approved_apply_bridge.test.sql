-- Isolated PostgreSQL integration tests for the approved apply bridge.
-- Reuse the owner/task fixture suite to avoid duplicating Supabase Auth setup.
\i supabase/tests/evo_owner_task_access.test.sql
