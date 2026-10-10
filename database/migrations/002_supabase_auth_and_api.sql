ALTER TABLE users
  ADD COLUMN IF NOT EXISTS auth_user_id UUID UNIQUE REFERENCES auth.users(id) ON DELETE SET NULL;

ALTER TABLE users
  ALTER COLUMN password_hash DROP NOT NULL;

ALTER TABLE counting_records
  ADD COLUMN IF NOT EXISTS part_number TEXT,
  ADD COLUMN IF NOT EXISTS part_description TEXT,
  ADD COLUMN IF NOT EXISTS counted_by_name TEXT;

UPDATE counting_records AS record
SET part_number = part.part_number,
    part_description = part.description
FROM parts AS part
WHERE record.part_id = part.id
  AND (record.part_number IS NULL OR record.part_description IS NULL);

UPDATE counting_records AS record
SET counted_by_name = app_user.name
FROM users AS app_user
WHERE record.counted_by = app_user.id
  AND record.counted_by_name IS NULL;

ALTER TABLE counting_records
  ALTER COLUMN part_id DROP NOT NULL,
  ALTER COLUMN part_number SET NOT NULL,
  ALTER COLUMN part_description SET NOT NULL,
  ALTER COLUMN counted_by_name SET NOT NULL;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE parts ENABLE ROW LEVEL SECURITY;
ALTER TABLE locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE counting_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION restore_inventory(
  backup_parts JSONB,
  backup_records JSONB,
  actor_id UUID
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF jsonb_typeof(backup_parts) <> 'array' OR jsonb_typeof(backup_records) <> 'array' THEN
    RAISE EXCEPTION 'Backup parts and records must be arrays.';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM users WHERE id = actor_id) THEN
    RAISE EXCEPTION 'Backup actor profile does not exist.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(backup_parts) AS item
    WHERE NULLIF(trim(item->>'partNumber'), '') IS NULL
       OR NULLIF(trim(item->>'description'), '') IS NULL
       OR COALESCE(NULLIF(item->>'price', '')::NUMERIC, 0) < 0
  ) THEN
    RAISE EXCEPTION 'Backup contains invalid parts.';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_array_elements(backup_records) AS item
    WHERE NULLIF(trim(item->>'part'), '') IS NULL
       OR NULLIF(trim(item->>'location'), '') IS NULL
       OR NULLIF(item->>'qty', '') IS NULL
       OR COALESCE(NULLIF(item->>'qty', '')::NUMERIC, -1) < 0
       OR COALESCE(NULLIF(item->>'price', '')::NUMERIC, 0) < 0
  ) THEN
    RAISE EXCEPTION 'Backup contains invalid counting entries.';
  END IF;

  DELETE FROM counting_records;
  DELETE FROM parts;
  DELETE FROM locations;

  INSERT INTO parts (part_number, description, unit_price, created_by)
  SELECT DISTINCT ON (upper(item->>'partNumber'))
    upper(item->>'partNumber'),
    item->>'description',
    COALESCE(NULLIF(item->>'price', '')::NUMERIC, 0),
    actor_id
  FROM jsonb_array_elements(backup_parts) AS item
  WHERE NULLIF(trim(item->>'partNumber'), '') IS NOT NULL
    AND NULLIF(trim(item->>'description'), '') IS NOT NULL
  ORDER BY upper(item->>'partNumber');

  INSERT INTO locations (code, name)
  SELECT DISTINCT upper(trim(item->>'location')), upper(trim(item->>'location'))
  FROM jsonb_array_elements(backup_records) AS item
  WHERE NULLIF(trim(item->>'location'), '') IS NOT NULL;

  INSERT INTO counting_records (
    part_id,
    part_number,
    part_description,
    location_id,
    quantity,
    unit_price,
    remarks,
    counted_by,
    counted_by_name
  )
  SELECT
    part.id,
    upper(trim(item->>'part')),
    COALESCE(NULLIF(item->>'description', ''), part.description, 'PART NOT IN MASTER'),
    location.id,
    COALESCE(NULLIF(item->>'qty', '')::NUMERIC, 0),
    COALESCE(NULLIF(item->>'price', '')::NUMERIC, part.unit_price, 0),
    COALESCE(item->>'remarks', ''),
    actor_id,
    COALESCE(NULLIF(item->>'user', ''), (SELECT name FROM users WHERE id = actor_id))
  FROM jsonb_array_elements(backup_records) AS item
  JOIN locations AS location ON location.code = upper(trim(item->>'location'))
  LEFT JOIN parts AS part ON upper(part.part_number) = upper(trim(item->>'part'))
  WHERE NULLIF(trim(item->>'part'), '') IS NOT NULL
    AND COALESCE(NULLIF(item->>'qty', '')::NUMERIC, 0) >= 0;
END;
$$;

REVOKE ALL ON FUNCTION restore_inventory(JSONB, JSONB, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION restore_inventory(JSONB, JSONB, UUID) TO service_role;
