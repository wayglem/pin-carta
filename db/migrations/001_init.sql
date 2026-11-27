CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE places (
    osm_id text PRIMARY KEY,
    type text NOT NULL,
    lng double precision NOT NULL,
    lat double precision NOT NULL,
    name text,
    brand text,
    operator text,
    address text,
    postal_code text,
    com_insee text,
    com_nom text,
    opening_hours text,
    wheelchair text,
    level text,
    siret text,
    profession_ref text,
    wikidata text,
    website text,
    phone text,
    email text,
    facebook text,
    last_update text
);

CREATE INDEX places_name_trgm ON places USING gin (name gin_trgm_ops);
CREATE INDEX places_brand_trgm ON places USING gin (brand gin_trgm_ops);
CREATE INDEX places_operator_trgm ON places USING gin (operator gin_trgm_ops);

CREATE TABLE users (
    email text PRIMARY KEY,
    name text,
    image text,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE user_pins (
    id text PRIMARY KEY,
    user_email text NOT NULL REFERENCES users (email) ON DELETE CASCADE,
    osm_id text NOT NULL, -- place osm_id or 'custom_<id>'
    status text NOT NULL CHECK (status IN ('deja-essaye', 'a-essayer')),
    notes text NOT NULL DEFAULT '',
    tags text[] NOT NULL DEFAULT '{}',
    custom_name text,
    custom_lat double precision,
    custom_lng double precision,
    custom_address text,
    custom_com_nom text,
    custom_postal_code text,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (user_email, osm_id)
);

CREATE INDEX user_pins_user_email_idx ON user_pins (user_email);

-- Skipped when the role is absent (e.g. Supabase manages its own roles).
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'pincarta_app') THEN
        GRANT SELECT ON places TO pincarta_app;
        GRANT SELECT, INSERT, UPDATE, DELETE ON users, user_pins TO pincarta_app;
    END IF;
END $$;
