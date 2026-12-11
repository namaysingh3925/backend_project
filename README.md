# Assignment Submission System — Backend API

REST API for submitting and grading assignments, built with **Node.js, Express 5 and Supabase (Postgres)**.
Three roles — **Admin, Teacher, Student** — with bcrypt password hashing, JWT authentication,
role-based authorization, request validation and a full test suite.

- 38 REST endpoints with full CRUD on users, courses, assignments and submissions
- bcrypt + JWT access tokens + rotating refresh tokens (logout, reuse detection)
- Two-layer authorization: **role** (`authorize`) and **ownership / enrollment** (resource guards)
- Zod validation on every body, query string and URL parameter
- File submissions (multipart) stored in Supabase Storage (or a local folder in development)
- 252 automated tests + a Postman collection that exercises all 38 endpoints

> CIA practical: **Stage 1** is the backend in this folder. **Stage 2** is the React frontend in [`frontend/`](frontend/), which talks to this API with Axios.

---

## Quick start (no Supabase needed)

```bash
npm install
npm run dev:local
```

This starts the real API on an **embedded Postgres** (PGlite), loads demo data and prints:

```
API:     http://localhost:4000/api/v1
Health:  http://localhost:4000/api/v1/health
```

### Demo accounts (local demo data only)

| Role | Email | Password |
|---|---|---|
| Admin | `admin@demo.test` | `Admin@12345` |
| Teacher | `teacher@demo.test` | `Teacher@12345` |
| Student | `arjun@demo.test` (also `diya@`, `kabir@`) | `Student@12345` |

The demo data includes course **CS301** with 3 students, a published and a draft assignment, and one submission.
Data persists in `.pglite-data/` (delete the folder to reset, or run `npm run dev:local -- --memory`).

---

## Frontend (React)

A small React app in `frontend/` built with React 19, React Router and Axios, using plain CSS. Run it alongside the API in a second terminal:

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173  (the API must be running on :4000)
npm run build      # production build -> frontend/dist
```

What each role can do:

| Role | Pages |
|---|---|
| Student | Dashboard (due soon, grades, average), my courses, assignments, submit text/link/files, edit / add or remove files / withdraw, see grade and feedback, my grades |
| Teacher | Dashboard (deadlines, grading queue), create courses, enroll students by email, create, publish, close or reopen assignments, review submissions, download files, grade with feedback, gradebook |
| Admin | Everything a teacher can do on any course, plus Users: create, search and filter, activate or deactivate, delete |

How it handles auth, loading and errors:
- Login, register and logout. The session survives a page reload.
- The access token is refreshed automatically when it expires. Only one refresh runs at a time, because the API detects refresh-token reuse.
- Every page shows a loading spinner.
- The server's error messages appear as banners, and validation errors appear under the field they belong to.

To use a different API address, set `VITE_API_URL` (see `frontend/.env.example`).

> **Windows note:** this PC's Application Control blocks the native binaries that Vite normally uses. `frontend/package.json` therefore uses npm `overrides` to swap esbuild and Rollup for their official WebAssembly builds (`esbuild-wasm`, `@rollup/wasm-node`), so the frontend builds without any native code.

---

## Deployment (Vercel)

| | URL | Vercel project |
|---|---|---|
| Frontend | https://assignment-portal-web-delta.vercel.app | `assignment-portal-web` (root directory `frontend`) |
| Backend | https://assignment-portal-api.vercel.app/api/v1 | `assignment-portal-api` (repo root, `api/index.js` + `vercel.json`) |

Every push to `main` redeploys both. On a cold start the API applies pending migrations and creates the
admin from `ADMIN_EMAIL` / `ADMIN_PASSWORD` if that account does not exist yet (`src/db/bootstrap.js`).

The live database has the demo course **CS301** (teacher `teacher@demo.test`, students `arjun@`, `diya@`, `kabir@demo.test`).
On the live site these accounts use `DEMO_PASSWORD` from your `.env`, **not** the README demo passwords, which are for
`npm run dev:local` only. `npm run db:seed:demo` refuses to seed a remote database without `DEMO_PASSWORD`.

Backend environment variables: `DATABASE_URL` (or `POSTGRES_URL` from the Vercel + Supabase integration),
`JWT_ACCESS_SECRET`, `CORS_ORIGINS`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `SUPABASE_URL` +
`SUPABASE_SERVICE_ROLE_KEY` for file uploads. Frontend: `VITE_API_URL`.

---

## Connect to Supabase

1. Create a project at [supabase.com](https://supabase.com).
2. Copy `.env.example` to `.env` and fill in:
   - `DATABASE_URL`: in Supabase, click **Connect** and copy the **Transaction pooler** (or Session pooler) string. URL-encode special characters in the password.
   - `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`: from **Project Settings → API**. These are used for file storage. Keep the service role key secret.
   - `JWT_ACCESS_SECRET`: generate one with `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`.
   - `ADMIN_EMAIL` and `ADMIN_PASSWORD`: the first admin account.
3. Run:

```bash
npm run db:migrate      # create the tables (do not paste the SQL by hand: the API tracks applied migrations)
npm run db:seed         # create the first admin (add --demo for sample data: npm run db:seed:demo)
npm run storage:setup   # create the private "submissions" bucket
npm run db:check        # verify connection, tables, RLS and storage
npm run dev             # start the API against Supabase (auto-restarts on file changes)
```

Row Level Security is **enabled on every table with no policies**, so Supabase's public REST API cannot read
or write anything; all access goes through this Express API, which connects with a server-side role.

---

## Testing

| Command | What it does |
|---|---|
| `npm test` | 252 automated tests (Node test runner + Supertest) on a fresh in-process Postgres per file |
| `npm run test:postman` | Starts the API, runs the Postman collection with **Newman**, writes `docs/TEST_REPORT.md` |

`npm test` covers every endpoint: happy paths, validation (400), authentication (401), roles (403), not found (404),
business rules (409) and ownership/enrollment isolation. A **route-coverage guard** fails the build if any route
is missing from the access matrix (`tests/access-matrix.js`) or has no dedicated tests, and it calls all 38 endpoints
as anonymous, admin, teacher and student to prove the role rules.

### Testing in Postman

1. `npm run dev:local`
2. In Postman, **Import** `postman/Assignment-Submission-API.postman_collection.json` and `postman/local.postman_environment.json`, and select the **Assignment API - Local** environment.
3. Set **Settings → General → Working directory** to this project's `postman` folder, so the two upload requests find `fixtures/answer.pdf` and `fixtures/notes.txt`.
4. Run the collection with the **Collection Runner**. It logs in, creates data, saves tokens and IDs automatically, and asserts every response.

**Against the live API:** import `postman/production.postman_environment.json` too, select **Assignment API - Production (Vercel)**,
and type the admin password (from your `.env`) into `adminPassword`. It is left empty in the file so it is never committed.
Running the whole collection there creates real data (users and a course named after the run id) in the live database.

---

## Roles and access

| Capability | Admin | Teacher | Student |
|---|:---:|:---:|:---:|
| Login / refresh / logout / profile / change password | ✔ | ✔ | ✔ |
| Self-register (public; always creates a **student**) | – | – | ✔ |
| Manage users (create, list, view, edit, deactivate, delete) | ✔ | ✖ | ✖ |
| Create course | ✔ (for any teacher) | ✔ (own) | ✖ |
| View courses | all | own | enrolled |
| Edit / archive / delete course | all | own | ✖ |
| Roster: view, enroll, remove students | all | own courses | ✖ |
| Assignments: create, edit, publish, close, delete | all | own courses | ✖ |
| View assignments | all | own courses (incl. drafts) | enrolled, published only |
| Submit, edit, add or remove files, withdraw | ✖ | ✖ | own, before the deadline (or late if allowed), until graded |
| View submissions and download files | all | own courses | own only |
| Delete a submission | ✔ | ✖ | own, ungraded |
| Grade and give feedback | ✔ | own courses | ✖ |
| Gradebook | all | own courses | own row only |
| Dashboard | system-wide | own courses | own progress |

---

## API overview

Base URL: `/api/v1`. Full reference: [docs/API.md](docs/API.md).

| Module | Endpoints |
|---|---|
| Auth | `POST /auth/register` · `POST /auth/login` · `POST /auth/refresh` · `POST /auth/logout` · `GET /auth/me` · `PATCH /auth/me` · `PATCH /auth/password` |
| Users (admin) | `POST /users` · `GET /users` · `GET /users/:id` · `PATCH /users/:id` · `DELETE /users/:id` |
| Courses | `POST /courses` · `GET /courses` · `GET /courses/:id` · `PATCH /courses/:id` · `DELETE /courses/:id` |
| Roster | `GET /courses/:id/students` · `POST /courses/:id/students` · `DELETE /courses/:id/students/:studentId` |
| Assignments | `POST /courses/:id/assignments` · `GET /assignments` · `GET /assignments/:id` · `PATCH /assignments/:id` · `DELETE /assignments/:id` · `GET /assignments/:id/stats` |
| Submissions | `POST /assignments/:id/submissions` · `GET /submissions` · `GET /submissions/:id` · `PATCH /submissions/:id` · `DELETE /submissions/:id` · `POST /submissions/:id/files` · `GET /submissions/:id/files/:fileId` · `DELETE /submissions/:id/files/:fileId` · `PATCH /submissions/:id/grade` |
| Reports | `GET /courses/:id/gradebook` · `GET /dashboard` |
| System | `GET /health` |

Success responses use the shape `{ "success": true, "data": ..., "meta": { "pagination": ... } }`.
Errors use the shape `{ "success": false, "error": { "code", "message", "details"?, "requestId" } }`.

---

## Middleware

| # | Middleware | Purpose |
|---|---|---|
| 1 | `helmet` | Security headers |
| 2 | `cors` | Allow-list of frontend origins (`CORS_ORIGINS`) |
| 3 | `express.json` (100 KB) + `multer` | Body parsing and file uploads (type and size limits) |
| 4 | `requestId` + `morgan` | Request tracing (`X-Request-Id`) and access logs |
| 5 | `rateLimit` | Global limiter, plus a strict limiter on register / login / refresh |
| 6 | `authenticate` | Verifies the JWT, loads the user, rejects deactivated accounts |
| 7 | `authorize(...roles)` | Role-based access control |
| 8 | `courseAccess` / `assignmentAccess` / `submissionAccess` | Ownership and enrollment guards |
| 9 | `validate({ params, query, body })` | Zod validation; unknown fields rejected (no mass assignment) |
| 10 | `notFound` + `errorHandler` | One consistent JSON error format (maps Zod, Postgres, Multer and JWT errors) |

Request flow: **route → middleware → controller → service (business rules) → repository (parameterized SQL)**.

---

## Project structure

```
frontend/             React app (Stage 2): src/api.js (Axios + token refresh), src/auth.jsx, src/pages/*
db/migrations/        SQL schema (7 tables, triggers, RLS)
postman/              Postman collection, environment, upload fixtures
scripts/              dev-local, migrate, seed, db-check, storage-setup, Postman generator and runner
src/
  app.js server.js    Express app and HTTP server
  config/             Environment validation (Zod)
  db/                 pg pool for Supabase + swappable adapter + migration runner
  middleware/         All middleware listed above
  validators/         Zod schemas per module
  routes/             Routers (each route is recorded in a registry)
  controllers/        Thin HTTP layer
  services/           Business rules (deadlines, lifecycle, ownership, grading)
  repositories/       SQL queries
  storage/            supabase | local | memory file storage
  utils/              ApiError, JWT, bcrypt, SQL helpers, responses
tests/                Test suites, access matrix, helpers
docs/                 API reference, written plan, test report
```

## Notes

- Tests use Node's built-in test runner instead of Vitest. Windows Application Control on the development
  machine blocks unsigned native Node add-ons, and Vitest 5 depends on one. Every dependency here is plain
  JavaScript or WebAssembly.
- Files are limited to 3 per submission and 4 MB each, with allowed types pdf, doc(x), ppt(x), xls(x), txt, md,
  csv, zip, images, ipynb and common source files. Change these in `.env`.
