-- Least-privilege application role. Dev-only credentials: use a real secret outside local development.
-- Table grants live in db/migrations.
CREATE ROLE pincarta_app LOGIN PASSWORD 'pincarta_app';
GRANT CONNECT ON DATABASE pincarta TO pincarta_app;
GRANT USAGE ON SCHEMA public TO pincarta_app;
