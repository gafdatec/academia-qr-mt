-- =============================================================================
-- B6 · students, guardians and their links (raw SQL only: Prisma ignores these when diffing).
-- =============================================================================

-- At most one primary guardian per student (the API promotes/demotes inside one transaction).
CREATE UNIQUE INDEX student_guardians_one_primary_key
  ON public.student_guardians (student_id) WHERE is_primary;

-- Document numbers are stored normalized (trimmed, uppercased, letters/digits only).
ALTER TABLE public.students
  ADD CONSTRAINT students_document_format_chk CHECK (document_number ~ '^[A-Z0-9]{4,20}$'),
  ADD CONSTRAINT students_birth_date_chk CHECK (birth_date >= DATE '1950-01-01'),
  -- Object key inside the private bucket: students/<studentId>/<uuid>.<ext> (never a URL).
  ADD CONSTRAINT students_photo_path_chk CHECK (
    photo_path IS NULL
    OR photo_path ~ '^students/[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$'
  );

ALTER TABLE public.guardians
  ADD CONSTRAINT guardians_document_format_chk CHECK (document_number ~ '^[A-Z0-9]{4,20}$');
