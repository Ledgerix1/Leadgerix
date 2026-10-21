-- Link public requests to the verified Supabase identity and record actual
-- Leadgerix Admin status transitions for the user-facing history view.

ALTER TABLE public.public_requests
  ADD COLUMN IF NOT EXISTS submitter_auth_user_id UUID
    REFERENCES auth.users(id) ON DELETE SET NULL;

-- Older authenticated submissions stored the tenant-local users.id. Preserve
-- those ownership links where the initial Ledgerix organisation still maps it.
UPDATE public.public_requests r
SET submitter_auth_user_id = m.auth_user_id
FROM platform.organisation_memberships m
JOIN platform.organisations o ON o.id = m.organisation_id
WHERE o.slug = 'ledgerix'
  AND r.submitter_user_id = m.user_id
  AND r.submitter_auth_user_id IS NULL;

CREATE INDEX IF NOT EXISTS public_requests_submitter_auth_created_idx
  ON public.public_requests (submitter_auth_user_id, request_type, created_at DESC, id DESC)
  WHERE submitter_auth_user_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.public_request_status_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  public_request_id UUID NOT NULL REFERENCES public.public_requests(id) ON DELETE CASCADE,
  previous_status TEXT NOT NULL CHECK (previous_status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
  new_status TEXT NOT NULL CHECK (new_status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
  changed_by_auth_user_id UUID REFERENCES auth.users(id) ON DELETE SET NULL,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (previous_status <> new_status)
);

CREATE INDEX IF NOT EXISTS public_request_status_history_request_idx
  ON public.public_request_status_history (public_request_id, changed_at, id);

ALTER TABLE public.public_request_status_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.public_request_status_history FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.public_request_status_history TO service_role;

CREATE OR REPLACE FUNCTION public.submit_public_request_with_identity(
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
  p_submitter_auth_user_id UUID,
  p_daily_limit INTEGER DEFAULT 5
)
RETURNS TABLE(reference_code TEXT, rate_limited BOOLEAN)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_submission RECORD;
BEGIN
  SELECT * INTO v_submission
  FROM public.submit_public_request(
    p_ip_hash, p_request_type, p_category, p_name, p_email,
    p_organisation, p_phone, p_subject, p_message, p_related_reference,
    p_satisfaction, p_submitter_user_id, p_daily_limit
  );

  IF v_submission.reference_code IS NOT NULL AND p_submitter_auth_user_id IS NOT NULL THEN
    UPDATE public.public_requests AS request_row
    SET submitter_auth_user_id = p_submitter_auth_user_id
    WHERE request_row.reference_code = v_submission.reference_code;
  END IF;

  RETURN QUERY SELECT v_submission.reference_code, v_submission.rate_limited;
END;
$$;

REVOKE ALL ON FUNCTION public.submit_public_request_with_identity(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, SMALLINT, UUID, UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_public_request_with_identity(TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, SMALLINT, UUID, UUID, INTEGER) TO service_role;

CREATE OR REPLACE FUNCTION public.update_public_request_status(
  p_request_id UUID,
  p_status TEXT,
  p_actor_auth_user_id UUID
)
RETURNS UUID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public, platform
AS $$
DECLARE
  v_previous_status TEXT;
BEGIN
  IF p_status NOT IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED') THEN
    RAISE EXCEPTION 'Invalid request status.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM platform.platform_admins
    WHERE auth_user_id = p_actor_auth_user_id AND status = 'ACTIVE'
  ) THEN
    RAISE EXCEPTION 'Leadgerix Admin access is required.';
  END IF;

  SELECT status INTO v_previous_status
  FROM public.public_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  IF v_previous_status = p_status THEN
    RETURN p_request_id;
  END IF;

  UPDATE public.public_requests SET status = p_status WHERE id = p_request_id;
  INSERT INTO public.public_request_status_history (
    public_request_id, previous_status, new_status, changed_by_auth_user_id
  ) VALUES (
    p_request_id, v_previous_status, p_status, p_actor_auth_user_id
  );

  RETURN p_request_id;
END;
$$;

REVOKE ALL ON FUNCTION public.update_public_request_status(UUID, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.update_public_request_status(UUID, TEXT, UUID) TO service_role;
