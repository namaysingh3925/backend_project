# Written Plan — Assignment Submission System (Backend, Stage 1)

**Topic:** Assignment Submission System
**Stack:** Node.js · Express 5 · Supabase (Postgres + Storage) · React (Stage 2) · Vercel (Stage 3)

## 1. Goal
Build a REST API where teachers publish assignments, students submit work (text, links and files) and teachers
grade it, protected with bcrypt, JWT and role-based authorization, with every endpoint tested in Postman.

## 2. Roles and access

| Capability | Admin | Teacher | Student |
|---|:---:|:---:|:---:|
| Login / refresh / logout / profile / change password | ✔ | ✔ | ✔ |
| Self-register (creates a student only) | – | – | ✔ |
| Manage users (CRUD, roles, activate/deactivate) | ✔ | ✖ | ✖ |
| Create course | ✔ (any teacher) | ✔ (own) | ✖ |
| View courses | all | own | enrolled |
| Edit / archive / delete course | all | own | ✖ |
| Roster: view / enroll / remove students | all | own courses | ✖ |
| Assignments: create / edit / publish / close / delete | all | own courses | ✖ |
| View assignments | all | own (incl. drafts) | enrolled, published only |
| Submit / edit / manage files / withdraw | ✖ | ✖ | own, before the deadline (or late if allowed), until graded |
| View submissions, download files | all | own courses | own only |
| Grade and feedback | ✔ | own courses | ✖ |
| Gradebook / dashboard | all / system-wide | own courses | own |

Authorization is checked at two levels: the **role** (`authorize`) and **ownership/enrollment** (resource guards).

## 3. Data model (Supabase Postgres, 7 tables)

| Table | Key columns |
|---|---|
| `users` | name, email (unique), password_hash (bcrypt), role, roll_number, is_active, last_login_at |
| `refresh_tokens` | user_id, token_hash (SHA-256), expires_at, revoked_at |
| `courses` | code (unique), title, description, teacher_id, is_archived |
| `enrollments` | course_id + student_id (unique) |
| `assignments` | course_id, title, description, due_at, max_points, allow_late, status (draft / published / closed) |
| `submissions` | assignment_id + student_id (unique), content_text, link_url, status (submitted / graded), grade, feedback, graded_by, submitted_at |
| `submission_files` | submission_id, storage_path, original_name, mime_type, size_bytes |

Foreign keys protect history: records that others depend on return 409 instead of cascading. RLS is enabled on
every table, so Supabase's public REST API cannot expose data.

## 4. API (38 endpoints under `/api/v1`)

| Module | Endpoints |
|---|---|
| Auth (7) | register, login, refresh, logout, get/update profile, change password |
| Users (5) | CRUD (admin) |
| Courses (5) | CRUD |
| Roster (3) | list, bulk enroll, remove |
| Assignments (6) | create (in a course), list, get, update, delete, stats |
| Submissions (9) | submit (multipart), list, get, update, delete, add file, download file, remove file, grade |
| Reports (2) | course gradebook, role-aware dashboard |
| System (1) | health |

## 5. Planned middleware

1. `helmet`: security headers
2. `cors`: origin allow-list
3. `express.json` (100 KB) and `multer`: body parsing and file uploads with type and size limits
4. `requestId` and `morgan`: request tracing and logging
5. `rateLimit`: global limiter, plus a strict one on register, login and refresh
6. `authenticate`: verifies the JWT, loads the user, blocks deactivated accounts
7. `authorize(...roles)`: role-based access control
8. Resource guards (`courseAccess`, `assignmentAccess`, `submissionAccess`): ownership and enrollment checks
9. `validate`: Zod schemas for body, query and params; unknown fields rejected
10. `notFound` and `errorHandler`: uniform JSON errors

## 6. Architecture
Route → middleware → controller → service (business rules) → repository (parameterized SQL) → Supabase.

## 7. Testing
- **Automated:** 252 tests (Node test runner + Supertest) on an in-process Postgres with the real schema. They cover:
  - every endpoint's happy path, validation, 401, 403, 404 and 409 cases
  - ownership checks
  - a role matrix over all 38 endpoints
- **Postman:** a collection of 63 requests with 156 assertions, covering all 38 endpoints and run with Newman.
  The results are in `docs/TEST_REPORT.md`.

## 8. Stages
1. **Backend:** API, CRUD, bcrypt + JWT + RBAC, middleware, Postman tests ✔
2. **React integration:** frontend using Axios, with loading states, error handling and auth (refresh-token flow) ✔
3. **Deployment:** Vercel (frontend and backend) + Supabase Postgres ✔

| Requirement | Link / details |
|---|---|
| GitHub repository | https://github.com/namaysingh3925/backend_project |
| Frontend URL | https://assignment-portal-web-delta.vercel.app |
| Backend URL | https://assignment-portal-api.vercel.app/api/v1 (health: `/api/v1/health`) |
