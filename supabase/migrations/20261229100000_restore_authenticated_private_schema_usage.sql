-- Restore schema name resolution for the invoker-rights public.create_tenant RPC.
-- This does not grant table access; private table privileges remain explicitly revoked.
GRANT USAGE ON SCHEMA private TO authenticated;
