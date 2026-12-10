import dotenv from 'dotenv';
import { z } from 'zod';

// Tests inject their own environment; never let a developer's .env leak into them.
if (process.env.NODE_ENV !== 'test') {
  dotenv.config({ quiet: true });
}

const toBool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  LOG_LEVEL: z.string().default('info'),

  DATABASE_URL: z.string().optional(),
  POSTGRES_URL: z.string().optional(), // set automatically by the Vercel + Supabase integration
  ADMIN_NAME: z.string().optional(),
  ADMIN_EMAIL: z.string().optional(),
  ADMIN_PASSWORD: z.string().optional(),
  DATABASE_SSL: toBool.optional(),

  // Optional here so DB scripts (migrate/seed/check) run without it; the API refuses to start without it.
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters').optional(),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),

  CORS_ORIGINS: z.string().default('http://localhost:5173,http://localhost:3000'),
  RATE_LIMIT_ENABLED: toBool.default(true),
  RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(300),
  AUTH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).default(30),

  MAX_FILE_SIZE_MB: z.coerce.number().min(0.1).max(50).default(4),
  MAX_FILES_PER_SUBMISSION: z.coerce.number().int().min(1).max(10).default(3),

  STORAGE_DRIVER: z.enum(['supabase', 'local', 'memory']).optional(),
  SUPABASE_URL: z.string().optional(),
  SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
  SUPABASE_BUCKET: z.string().default('submissions'),
  LOCAL_UPLOAD_DIR: z.string().default('.uploads'),
});

// Treat empty strings (e.g. "STORAGE_DRIVER=" copied from .env.example) as "not set".
const raw = Object.fromEntries(
  Object.entries(process.env).filter(([, value]) => value !== undefined && value !== ''),
);

const parsed = schema.safeParse(raw);
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  - ${i.path.join('.') || 'env'}: ${i.message}`);
  throw new Error(`Invalid environment configuration:\n${lines.join('\n')}`);
}
const env = parsed.data;

export const config = Object.freeze({
  env: env.NODE_ENV,
  isProd: env.NODE_ENV === 'production',
  isTest: env.NODE_ENV === 'test',
  port: env.PORT,
  logLevel: env.LOG_LEVEL,

  databaseUrl: env.DATABASE_URL ?? env.POSTGRES_URL,
  admin: Object.freeze({ name: env.ADMIN_NAME, email: env.ADMIN_EMAIL, password: env.ADMIN_PASSWORD }),
  databaseSsl: env.DATABASE_SSL,

  jwt: Object.freeze({
    secret: env.JWT_ACCESS_SECRET,
    accessTtl: env.ACCESS_TOKEN_TTL,
    refreshTtlDays: env.REFRESH_TOKEN_TTL_DAYS,
    issuer: 'assignment-submission-api',
  }),
  bcryptRounds: env.BCRYPT_ROUNDS,

  cors: Object.freeze({
    origins: env.CORS_ORIGINS.split(',').map((o) => o.trim()).filter(Boolean),
  }),
  rateLimit: Object.freeze({
    enabled: env.RATE_LIMIT_ENABLED,
    windowMs: 15 * 60 * 1000,
    max: env.RATE_LIMIT_MAX,
    authMax: env.AUTH_RATE_LIMIT_MAX,
  }),

  uploads: Object.freeze({
    maxFileBytes: Math.floor(env.MAX_FILE_SIZE_MB * 1024 * 1024),
    maxFiles: env.MAX_FILES_PER_SUBMISSION,
    allowedExtensions: Object.freeze([
      'pdf', 'doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'txt', 'md', 'csv', 'zip',
      'png', 'jpg', 'jpeg', 'ipynb', 'py', 'js', 'java', 'c', 'cpp', 'html', 'css', 'json',
    ]),
  }),

  storage: Object.freeze({
    driver: env.STORAGE_DRIVER,
    supabaseUrl: env.SUPABASE_URL,
    serviceRoleKey: env.SUPABASE_SERVICE_ROLE_KEY,
    bucket: env.SUPABASE_BUCKET,
    localDir: env.LOCAL_UPLOAD_DIR,
  }),
});
