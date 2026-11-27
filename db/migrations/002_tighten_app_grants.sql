-- The app never deletes users (pins cascade via the FK when the owner removes a user).
-- Final app grants: places SELECT; users SELECT, INSERT, UPDATE; user_pins SELECT, INSERT, UPDATE, DELETE.
-- Skipped when the role is absent (e.g. Supabase manages its own roles).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pincarta_app') THEN
        REVOKE DELETE ON users FROM pincarta_app;
    END IF;
END $$;
