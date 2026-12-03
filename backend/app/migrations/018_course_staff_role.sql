-- migration 018: add role column to course_staff to support per-course roles
ALTER TABLE course_staff ADD COLUMN IF NOT EXISTS role TEXT CHECK (role IN ('instructor', 'ta'));

-- backfill existing course_staff rows from staff table
UPDATE course_staff cs
SET role = s.role
FROM staff s
WHERE cs.directory_id = s.directory_id AND cs.role IS NULL;
