-- =============================================================================
-- Assignment Submission System: initial schema
-- Works on Supabase Postgres (paste into the SQL editor or run `npm run db:migrate`)
-- and on plain Postgres / PGlite (used by the automated tests).
-- =============================================================================

-- ---------- users ------------------------------------------------------------
CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name          text        NOT NULL CHECK (char_length(name) BETWEEN 2 AND 100),
  email         text        NOT NULL CHECK (char_length(email) <= 254),
  password_hash text        NOT NULL,
  role          text        NOT NULL DEFAULT 'student' CHECK (role IN ('admin', 'teacher', 'student')),
  roll_number   text        CHECK (roll_number IS NULL OR char_length(roll_number) BETWEEN 1 AND 30),
  is_active     boolean     NOT NULL DEFAULT true,
  last_login_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_uq  ON users (lower(email));
CREATE UNIQUE INDEX users_roll_number_uq  ON users (lower(roll_number)) WHERE roll_number IS NOT NULL;
CREATE INDEX        users_role_idx        ON users (role);

-- ---------- refresh_tokens ---------------------------------------------------
CREATE TABLE refresh_tokens (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash text        NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_tokens_user_idx ON refresh_tokens (user_id);

-- ---------- courses ----------------------------------------------------------
CREATE TABLE courses (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text        NOT NULL CHECK (char_length(code) BETWEEN 2 AND 20),
  title       text        NOT NULL CHECK (char_length(title) BETWEEN 3 AND 150),
  description text        NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  teacher_id  uuid        NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  is_archived boolean     NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX courses_code_upper_uq ON courses (upper(code));
CREATE INDEX        courses_teacher_idx   ON courses (teacher_id);

-- ---------- enrollments ------------------------------------------------------
CREATE TABLE enrollments (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id   uuid        NOT NULL REFERENCES courses (id) ON DELETE CASCADE,
  student_id  uuid        NOT NULL REFERENCES users (id)   ON DELETE CASCADE,
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, student_id)
);
CREATE INDEX enrollments_student_idx ON enrollments (student_id);

-- ---------- assignments ------------------------------------------------------
CREATE TABLE assignments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id    uuid          NOT NULL REFERENCES courses (id) ON DELETE RESTRICT,
  title        text          NOT NULL CHECK (char_length(title) BETWEEN 3 AND 150),
  description  text          NOT NULL DEFAULT '' CHECK (char_length(description) <= 10000),
  due_at       timestamptz   NOT NULL,
  max_points   numeric(6, 2) NOT NULL DEFAULT 100 CHECK (max_points > 0 AND max_points <= 1000),
  allow_late   boolean       NOT NULL DEFAULT false,
  status       text          NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'closed')),
  created_by   uuid          NOT NULL REFERENCES users (id) ON DELETE RESTRICT,
  published_at timestamptz,
  created_at   timestamptz   NOT NULL DEFAULT now(),
  updated_at   timestamptz   NOT NULL DEFAULT now()
);
CREATE INDEX assignments_course_idx ON assignments (course_id);
CREATE INDEX assignments_due_idx    ON assignments (due_at);
CREATE INDEX assignments_status_idx ON assignments (status);

-- ---------- submissions ------------------------------------------------------
CREATE TABLE submissions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid          NOT NULL REFERENCES assignments (id) ON DELETE RESTRICT,
  student_id    uuid          NOT NULL REFERENCES users (id)       ON DELETE RESTRICT,
  content_text  text          CHECK (content_text IS NULL OR char_length(content_text) <= 20000),
  link_url      text          CHECK (link_url IS NULL OR char_length(link_url) <= 2000),
  status        text          NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted', 'graded')),
  grade         numeric(6, 2) CHECK (grade IS NULL OR grade >= 0),
  feedback      text          CHECK (feedback IS NULL OR char_length(feedback) <= 5000),
  graded_by     uuid          REFERENCES users (id) ON DELETE SET NULL,
  graded_at     timestamptz,
  submitted_at  timestamptz   NOT NULL DEFAULT now(),
  created_at    timestamptz   NOT NULL DEFAULT now(),
  updated_at    timestamptz   NOT NULL DEFAULT now(),
  UNIQUE (assignment_id, student_id)
);
CREATE INDEX submissions_student_idx ON submissions (student_id);
CREATE INDEX submissions_status_idx  ON submissions (status);

-- ---------- submission_files -------------------------------------------------
CREATE TABLE submission_files (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  seq           bigint      GENERATED ALWAYS AS IDENTITY, -- keeps files in upload order
  submission_id uuid        NOT NULL REFERENCES submissions (id) ON DELETE CASCADE,
  storage_path  text        NOT NULL UNIQUE,
  original_name text        NOT NULL,
  mime_type     text        NOT NULL,
  size_bytes    integer     NOT NULL CHECK (size_bytes >= 0),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX submission_files_submission_idx ON submission_files (submission_id);

-- ---------- updated_at maintenance ------------------------------------------
CREATE FUNCTION set_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_set_updated_at       BEFORE UPDATE ON users       FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER courses_set_updated_at     BEFORE UPDATE ON courses     FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER assignments_set_updated_at BEFORE UPDATE ON assignments FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER submissions_set_updated_at BEFORE UPDATE ON submissions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------- Row Level Security ----------------------------------------------
-- The API connects with a privileged server-side role (which bypasses RLS) and enforces
-- access in Express. Enabling RLS with NO policies means Supabase's public REST API
-- (anon / authenticated keys) cannot read or write any of these tables.
ALTER TABLE users            ENABLE ROW LEVEL SECURITY;
ALTER TABLE refresh_tokens   ENABLE ROW LEVEL SECURITY;
ALTER TABLE courses          ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments      ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignments      ENABLE ROW LEVEL SECURITY;
ALTER TABLE submissions      ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission_files ENABLE ROW LEVEL SECURITY;
