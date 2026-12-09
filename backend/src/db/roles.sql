-- =====================================================================
--  Application role + grants
--  Run this ONCE as a superuser/owner, AFTER the schema is created.
--  The API connects as this role so Row-Level Security is enforced
--  (RLS is bypassed by the table owner/superuser).
--
--  Change the password to match DATABASE_URL in your .env.
-- =====================================================================

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'erp_app') THEN
        CREATE ROLE erp_app LOGIN PASSWORD 'erp_app_password';
    END IF;
END $$;

-- Let the role connect to this database and use the schema.
GRANT USAGE ON SCHEMA public TO erp_app;

-- Table / view privileges.
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO erp_app;

-- Sequences (bigserial columns).
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO erp_app;

-- Functions (post_purchase, complete_order, cancel_order, post_stock_count ...).
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO erp_app;

-- Apply the same defaults to anything created later.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO erp_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO erp_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO erp_app;
