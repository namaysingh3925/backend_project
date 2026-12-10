# API Reference

Base URL: `http://localhost:4000/api/v1`. All request and response bodies are JSON, except file uploads
(`multipart/form-data`) and file downloads (binary).

Authenticated endpoints need an `Authorization: Bearer <access_token>` header.

## Conventions

**Success**

```json
{ "success": true, "data": { "...": "..." }, "meta": { "pagination": { "page": 1, "limit": 20, "total": 57, "totalPages": 3 } } }
```

`meta` is only present on list endpoints. `DELETE` and logout return **204 No Content**.

**Error**

```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Validation failed",
    "details": [{ "path": "body.email", "message": "Must be a valid email address" }],
    "requestId": "8f0c..."
  }
}
```

| Status | Meaning | Example codes |
|---|---|---|
| 400 | Bad input | `VALIDATION_ERROR`, `INVALID_JSON`, `FILE_LIMIT_EXCEEDED`, `NO_FILES` |
| 401 | Not logged in or bad token | `UNAUTHENTICATED`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `INVALID_CREDENTIALS`, `REFRESH_TOKEN_REUSED` |
| 403 | Logged in but not allowed | `INSUFFICIENT_ROLE`, `NOT_COURSE_TEACHER`, `NOT_ENROLLED`, `NOT_SUBMISSION_OWNER`, `ACCOUNT_DISABLED` |
| 404 | Not found | `ROUTE_NOT_FOUND`, `USER_NOT_FOUND`, `COURSE_NOT_FOUND`, `ASSIGNMENT_NOT_FOUND`, `SUBMISSION_NOT_FOUND`, `FILE_NOT_FOUND` |
| 409 | Business rule or conflict | `EMAIL_TAKEN`, `COURSE_CODE_EXISTS`, `ALREADY_SUBMITTED`, `DEADLINE_PASSED`, `ASSIGNMENT_CLOSED`, `SUBMISSION_GRADED`, `COURSE_ARCHIVED`, `HAS_DEPENDENCIES`, `INVALID_STATUS_TRANSITION`, `EMPTY_SUBMISSION`, `CANNOT_MODIFY_SELF` |
| 413 / 415 | Upload too large or wrong type | `FILE_TOO_LARGE`, `PAYLOAD_TOO_LARGE`, `UNSUPPORTED_FILE_TYPE` |
| 429 | Rate limited | `RATE_LIMITED` |

**Lists** accept `page` (default 1), `limit` (default 20, max 100), `sort`, `order` (`asc`/`desc`) and `search`.
Unknown body fields are rejected with 400.

---

## System

### `GET /health` (public)
Returns `200 { status: "ok", database: "up", version, uptime_seconds, timestamp }`, or `503` with `database: "down"`.

---

## Auth

### `POST /auth/register` (public)
Body: `{ name, email, password, roll_number? }`. The password must be 8–72 characters with at least one letter and one number.
Always creates a **student**. Sending `role` is rejected.
**201** → `{ user, access_token, refresh_token, token_type: "Bearer", expires_in: 900 }` · 409 `EMAIL_TAKEN` / `ROLL_NUMBER_TAKEN`

### `POST /auth/login` (public)
Body: `{ email, password }` → **200** with the same shape as register. Returns 401 `INVALID_CREDENTIALS`, the same message for a wrong email or a wrong password. Returns 403 `ACCOUNT_DISABLED` for a deactivated account.

### `POST /auth/refresh` (public)
Body: `{ refresh_token }` → **200** with a new token pair. The old refresh token is revoked (rotation).
Replaying a used token returns 401 `REFRESH_TOKEN_REUSED` and signs out every session of that user.

### `POST /auth/logout` (public)
Body: `{ refresh_token }` → **204**. Idempotent.

### `GET /auth/me` (any role)
Returns the current user.

### `PATCH /auth/me` (any role)
Body: `{ name?, roll_number? }`. Send `roll_number: null` to clear it. Role, email and active status cannot be changed here.

### `PATCH /auth/password` (any role)
Body: `{ current_password, new_password }` → **200** with a new token pair. All other sessions are revoked.

---

## Users (admin only)

| Endpoint | Body / query | Result |
|---|---|---|
| `POST /users` | `{ name, email, password, role: admin\|teacher\|student, roll_number?, is_active? }` | **201** user |
| `GET /users` | `?search=&role=&is_active=true\|false&sort=created_at\|name\|email\|role&order=&page=&limit=` | **200** list |
| `GET /users/:id` | – | **200** user · 404 `USER_NOT_FOUND` |
| `PATCH /users/:id` | any of `{ name, email, password, role, roll_number, is_active }` | **200** user |
| `DELETE /users/:id` | – | **204** |

Rules:
- An admin cannot change their own role, deactivate their own account or delete themselves (409 `CANNOT_MODIFY_SELF`).
- Role changes and deletion are blocked while the user owns courses, enrollments, assignments or submissions (409 `HAS_DEPENDENCIES`). Deactivate the account instead.
- A new password or deactivation revokes the user's refresh tokens. Deactivation also blocks their current access token immediately.

---

## Courses

| Endpoint | Roles | Notes |
|---|---|---|
| `POST /courses` | admin, teacher | `{ code, title, description?, teacher_id? }`. The code is upper-cased and unique. A teacher always creates for themselves. An admin must pass an active `teacher_id`. |
| `GET /courses` | all | Admin sees all, teacher sees own, student sees enrolled. `?search=&is_archived=&teacher_id=` (admin) `&sort=created_at\|title\|code`. |
| `GET /courses/:id` | all | Includes `teacher`, `student_count` and `assignment_count` (drafts are not counted for students). |
| `PATCH /courses/:id` | admin, course teacher | `{ code?, title?, description?, is_archived?, teacher_id? }`. Only an admin can change `teacher_id`. |
| `DELETE /courses/:id` | admin, course teacher | Only when the course has no assignments (409 `HAS_DEPENDENCIES`). Archive it otherwise. |

### Roster

| Endpoint | Roles | Notes |
|---|---|---|
| `GET /courses/:id/students` | admin, course teacher | `?search=&page=&limit=` |
| `POST /courses/:id/students` | admin, course teacher | `{ student_ids?: uuid[], emails?: string[] }` (max 100). **201** if anyone was enrolled, otherwise 200. Returns `{ enrolled, already_enrolled, not_found }`. 409 `COURSE_ARCHIVED`. |
| `DELETE /courses/:id/students/:studentId` | admin, course teacher | **204** · 404 `ENROLLMENT_NOT_FOUND` |

---

## Assignments

| Endpoint | Roles | Notes |
|---|---|---|
| `POST /courses/:id/assignments` | admin, course teacher | `{ title, description?, due_at (ISO, future), max_points? = 100, allow_late? = false, status? = draft\|published }` |
| `GET /assignments` | all | Teacher sees own courses, including drafts. Student sees published and closed assignments in enrolled courses, with `my_submission`. `?course_id=&status=&due=upcoming\|past&search=&sort=due_at\|created_at\|title` |
| `GET /assignments/:id` | all | Staff get `submission_count`. Students get `my_submission`. A draft returns 404 for students. |
| `PATCH /assignments/:id` | admin, course teacher | Any field plus `status`. Allowed status changes: draft → published, published → closed, closed → published, and published → draft only if there are no submissions. |
| `DELETE /assignments/:id` | admin, course teacher | Only if there are no submissions (close it instead). |
| `GET /assignments/:id/stats` | admin, course teacher | `{ enrolled, submitted, graded, pending_grading, late, average_grade, highest_grade, lowest_grade, missing, missing_students[] }` |

Rules:
- `due_at` must be in the future.
- `max_points` cannot drop below an existing grade (409 `GRADE_EXCEEDS_MAX_POINTS`).
- New assignments cannot be added to an archived course.

---

## Submissions

### `POST /assignments/:id/submissions` (student, enrolled)
Send JSON `{ content_text?, link_url? }`, or `multipart/form-data` with those fields plus up to 3 files in the field
**`files`** (4 MB each). At least one of text, link or file is required. `link_url` must be http(s).

**201** returns the full submission, including `files[]` and `is_late`.

Rules:
- 409 `DEADLINE_PASSED` after `due_at`, unless `allow_late` is on. Late work is then flagged `is_late: true`.
- 409 `ASSIGNMENT_CLOSED`, 409 `COURSE_ARCHIVED`.
- 409 `ALREADY_SUBMITTED`. `details.submission_id` points to the existing submission; use PATCH to update it.

| Endpoint | Roles | Notes |
|---|---|---|
| `GET /submissions` | all | Student sees own, teacher sees own courses, admin sees all. `?assignment_id=&course_id=&student_id=&status=submitted\|graded&is_late=&sort=submitted_at\|grade\|created_at` |
| `GET /submissions/:id` | owner, course teacher, admin | Full details, including `content_text` and `files[]` |
| `PATCH /submissions/:id` | owner (student) | `{ content_text?, link_url? }`. `null` clears a field. Updates `submitted_at`. |
| `DELETE /submissions/:id` | owner (student), admin | Students can delete only while ungraded and still open. Stored files are deleted too. |
| `POST /submissions/:id/files` | owner (student) | Multipart `files`. No more than 3 files in total. |
| `GET /submissions/:id/files/:fileId` | owner, course teacher, admin | Streams the file with `Content-Disposition: attachment` |
| `DELETE /submissions/:id/files/:fileId` | owner (student) | Cannot remove the only content (409 `EMPTY_SUBMISSION`) |
| `PATCH /submissions/:id/grade` | admin, course teacher | `{ grade: 0..max_points (2 decimals), feedback?: string\|null }`. Re-grading is allowed. Omitting `feedback` keeps the existing feedback. |

Once a submission is graded, the student can no longer change it (409 `SUBMISSION_GRADED`).

---

## Reports

### `GET /courses/:id/gradebook` (admin, course teacher, enrolled student)
```json
{
  "course": { "id": "...", "code": "CS301", "title": "...", "teacher": { "...": "..." } },
  "assignments": [{ "id": "...", "title": "...", "due_at": "...", "max_points": 100, "status": "published" }],
  "students": [{
    "student": { "id": "...", "name": "...", "email": "...", "roll_number": "..." },
    "grades": { "<assignmentId>": { "submission_id": "...", "status": "graded", "grade": 92.5, "is_late": false } },
    "summary": { "submitted": 1, "graded": 1, "not_submitted": 0, "points_earned": 92.5, "points_possible": 100, "percentage": 92.5 }
  }]
}
```
Students get only their own row. Drafts are never included.

### `GET /dashboard` (any role)
- **admin**: users by role and inactive count, courses, assignments by status, submissions (graded and pending).
- **teacher**: courses, distinct students, assignments, `pending_grading`, the next 5 `upcoming_deadlines` and the oldest 5 submissions in `to_grade`.
- **student**: courses, assignments (total, submitted, graded, pending, overdue), `average_percentage`, `upcoming` (not yet submitted) and `recent_grades`.
