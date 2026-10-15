CREATE TABLE IF NOT EXISTS public.public_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference_code TEXT NOT NULL UNIQUE,
  request_type TEXT NOT NULL CHECK (request_type IN ('contact', 'support', 'complaint', 'feedback')),
  category TEXT NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  organisation TEXT,
  phone TEXT,
  subject TEXT NOT NULL,
  message TEXT NOT NULL,
  related_reference TEXT,
  satisfaction SMALLINT CHECK (satisfaction BETWEEN 1 AND 5),
  submitter_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (char_length(category) BETWEEN 1 AND 80),
  CHECK (char_length(name) BETWEEN 1 AND 120),
  CHECK (char_length(email) BETWEEN 3 AND 254),
  CHECK (organisation IS NULL OR char_length(organisation) <= 160),
  CHECK (phone IS NULL OR char_length(phone) <= 40),
  CHECK (char_length(subject) BETWEEN 1 AND 180),
  CHECK (char_length(message) BETWEEN 1 AND 5000),
  CHECK (related_reference IS NULL OR char_length(related_reference) <= 80)
);

CREATE INDEX IF NOT EXISTS public_requests_created_at_idx ON public.public_requests(created_at DESC);
CREATE INDEX IF NOT EXISTS public_requests_status_created_at_idx ON public.public_requests(status, created_at DESC);
CREATE INDEX IF NOT EXISTS public_requests_submitter_idx ON public.public_requests(submitter_user_id);
ALTER TABLE public.public_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.public_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.public_requests TO service_role;
DROP TRIGGER IF EXISTS public_requests_set_updated_at ON public.public_requests;
CREATE TRIGGER public_requests_set_updated_at
BEFORE UPDATE ON public.public_requests
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.public_request_rate_limits (
  ip_hash TEXT NOT NULL,
  request_day DATE NOT NULL DEFAULT CURRENT_DATE,
  request_count INTEGER NOT NULL CHECK (request_count > 0),
  PRIMARY KEY (ip_hash, request_day)
);
ALTER TABLE public.public_request_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.public_request_rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON TABLE public.public_request_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.submit_public_request(
  p_ip_hash TEXT,
  p_request_type TEXT,
  p_category TEXT,
  p_name TEXT,
  p_email TEXT,
  p_organisation TEXT,
  p_phone TEXT,
  p_subject TEXT,
  p_message TEXT,
  p_related_reference TEXT,
  p_satisfaction SMALLINT,
  p_submitter_user_id UUID,
  p_daily_limit INTEGER DEFAULT 5
)
RETURNS TABLE(reference_code TEXT, rate_limited BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count INTEGER;
  v_id UUID := gen_random_uuid();
  v_reference TEXT;
BEGIN
  IF p_ip_hash IS NULL OR p_ip_hash !~ '^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invalid request.'; END IF;
  IF p_request_type NOT IN ('contact', 'support', 'complaint', 'feedback') THEN RAISE EXCEPTION 'Invalid request type.'; END IF;
  IF p_category IS NULL OR char_length(btrim(p_category)) NOT BETWEEN 1 AND 80 THEN RAISE EXCEPTION 'Invalid category.'; END IF;
  IF p_name IS NULL OR char_length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Invalid name.'; END IF;
  IF p_email IS NULL OR char_length(btrim(p_email)) NOT BETWEEN 3 AND 254 THEN RAISE EXCEPTION 'Invalid email.'; END IF;
  IF p_organisation IS NOT NULL AND char_length(p_organisation) > 160 THEN RAISE EXCEPTION 'Invalid organisation.'; END IF;
  IF p_phone IS NOT NULL AND char_length(p_phone) > 40 THEN RAISE EXCEPTION 'Invalid phone.'; END IF;
  IF p_subject IS NULL OR char_length(btrim(p_subject)) NOT BETWEEN 1 AND 180 THEN RAISE EXCEPTION 'Invalid subject.'; END IF;
  IF p_message IS NULL OR char_length(btrim(p_message)) NOT BETWEEN 1 AND 5000 THEN RAISE EXCEPTION 'Invalid message.'; END IF;
  IF p_related_reference IS NOT NULL AND char_length(p_related_reference) > 80 THEN RAISE EXCEPTION 'Invalid reference.'; END IF;
  IF p_satisfaction IS NOT NULL AND p_satisfaction NOT BETWEEN 1 AND 5 THEN RAISE EXCEPTION 'Invalid rating.'; END IF;

  INSERT INTO public.public_request_rate_limits (ip_hash, request_day, request_count)
  VALUES (p_ip_hash, CURRENT_DATE, 1)
  ON CONFLICT (ip_hash, request_day) DO UPDATE
    SET request_count = public.public_request_rate_limits.request_count + 1
    WHERE public.public_request_rate_limits.request_count < p_daily_limit
  RETURNING request_count INTO v_count;
  IF NOT FOUND THEN
    RETURN QUERY SELECT NULL::TEXT, TRUE;
    RETURN;
  END IF;

  v_reference := 'LX-' || to_char(NOW() AT TIME ZONE 'UTC', 'YYYYMMDD') || '-' || upper(substr(replace(v_id::TEXT, '-', ''), 1, 8));
  INSERT INTO public.public_requests (
    id, reference_code, request_type, category, name, email, organisation, phone, subject,
    message, related_reference, satisfaction, submitter_user_id
  ) VALUES (
    v_id, v_reference, p_request_type, btrim(p_category), btrim(p_name), lower(btrim(p_email)),
    NULLIF(btrim(p_organisation), ''), NULLIF(btrim(p_phone), ''), btrim(p_subject), btrim(p_message),
    NULLIF(btrim(p_related_reference), ''), p_satisfaction, p_submitter_user_id
  );
  RETURN QUERY SELECT v_reference, FALSE;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_request(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, SMALLINT, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_request(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, SMALLINT, UUID, INTEGER) TO service_role;
