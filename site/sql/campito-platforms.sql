BEGIN;
CREATE SCHEMA IF NOT EXISTS campus_growth;
CREATE TABLE IF NOT EXISTS campus_growth.platform_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  platforms text[] NOT NULL,
  other_platform text,
  school text NOT NULL,
  access_method text NOT NULL,
  source text NOT NULL,
  consent text NOT NULL,
  encrypted_email text
);
-- Contadores independientes de las respuestas, compartidos entre instancias.
CREATE TABLE IF NOT EXISTS campus_growth.platform_limits (
  bucket text PRIMARY KEY,
  created_on date NOT NULL DEFAULT (now() AT TIME ZONE 'UTC')::date,
  hits integer NOT NULL
);
REVOKE ALL ON campus_growth.platform_requests, campus_growth.platform_limits FROM PUBLIC;

CREATE OR REPLACE FUNCTION campus_growth.request_platform(
  p_platforms text[], p_other text, p_school text, p_access text, p_source text,
  p_consent text, p_email text, p_bucket text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog AS $$
DECLARE receipt uuid;
BEGIN
  DELETE FROM campus_growth.platform_limits WHERE created_on < (now() AT TIME ZONE 'UTC')::date;
  INSERT INTO campus_growth.platform_limits AS limits (bucket, hits) VALUES (p_bucket, 1)
    ON CONFLICT (bucket) DO UPDATE SET hits = limits.hits + 1 WHERE limits.hits < 5;
  IF NOT FOUND THEN RETURN NULL; END IF;
  INSERT INTO campus_growth.platform_requests
    (platforms, other_platform, school, access_method, source, consent, encrypted_email)
    VALUES (p_platforms, p_other, p_school, p_access, p_source, p_consent, p_email)
    RETURNING id INTO receipt;
  RETURN receipt;
END;
$$;
REVOKE ALL ON FUNCTION campus_growth.request_platform(text[],text,text,text,text,text,text,text) FROM PUBLIC;
COMMIT;
