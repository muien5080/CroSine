-- Enforce browser upload limits at the storage and database layers.

-- 1. Configure Supabase Storage bucket
UPDATE storage.buckets
SET
  file_size_limit = 20971520, -- 20 MB
  allowed_mime_types = ARRAY[
    'application/pdf',
    'text/csv',
    'application/csv',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'image/png',
    'image/jpeg'
  ]::text[]
WHERE id = 'documents';


-- 2. Prevent duplicate documents
CREATE UNIQUE INDEX IF NOT EXISTS documents_batch_storage_path_uidx
ON public.documents (batch_id, storage_path);


-- 3. Create validation function
CREATE OR REPLACE FUNCTION public.validate_document_insert()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  batch_user_id uuid;
  document_count integer;
BEGIN

  -- Validate authenticated user
  IF auth.uid() IS NULL
    OR NEW.user_id IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'Document user must match the signed-in user';
  END IF;


  -- Validate filename
  IF NEW.file_name IS NULL
    OR NEW.file_name = ''
    OR position('/' IN NEW.file_name) > 0 THEN
    RAISE EXCEPTION 'Invalid document filename';
  END IF;


  -- Lock batch row and validate ownership
  SELECT b.user_id
  INTO batch_user_id
  FROM public.batches AS b
  WHERE b.id = NEW.batch_id
  FOR UPDATE;

  IF batch_user_id IS NULL
    OR batch_user_id <> NEW.user_id THEN
    RAISE EXCEPTION 'Document batch does not belong to the signed-in user';
  END IF;


  -- Validate storage path
  IF NEW.storage_path IS DISTINCT FROM (
    NEW.user_id::text || '/' ||
    NEW.batch_id::text || '/' ||
    NEW.file_name
  ) THEN
    RAISE EXCEPTION 'Document storage path is invalid';
  END IF;


  -- Enforce maximum 20 documents per batch
  SELECT COUNT(*)
  INTO document_count
  FROM public.documents AS d
  WHERE d.batch_id = NEW.batch_id;

  IF document_count >= 20 THEN
    RAISE EXCEPTION 'A batch can contain at most 20 documents';
  END IF;


  RETURN NEW;

END;
$$;


-- 4. Restrict direct execution
REVOKE ALL ON FUNCTION public.validate_document_insert()
FROM PUBLIC;


-- 5. Recreate trigger safely
DROP TRIGGER IF EXISTS validate_document_insert
ON public.documents;

CREATE TRIGGER validate_document_insert
BEFORE INSERT ON public.documents
FOR EACH ROW
EXECUTE FUNCTION public.validate_document_insert();
