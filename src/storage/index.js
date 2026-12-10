import { config } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';
import { createLocalStorage } from './local.js';
import { MemoryStorage } from './memory.js';

let impl = null;

/** Tests inject a MemoryStorage with setStorage(). */
export function setStorage(next) {
  impl = next;
}

async function current() {
  if (impl) return impl;

  const { driver, supabaseUrl, serviceRoleKey, localDir } = config.storage;
  const chosen = driver ?? (supabaseUrl && serviceRoleKey ? 'supabase' : 'local');

  if (chosen === 'supabase') {
    if (!supabaseUrl || !serviceRoleKey) {
      throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required when STORAGE_DRIVER=supabase');
    }
    const { createSupabaseStorage } = await import('./supabase.js');
    impl = createSupabaseStorage();
  } else if (chosen === 'memory') {
    impl = new MemoryStorage();
  } else {
    impl = createLocalStorage(localDir);
  }
  return impl;
}

/** Translate storage failures into clean API errors. */
async function run(action, fn) {
  try {
    return await fn(await current());
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err.notFound) throw ApiError.notFound('The file content was not found in storage', 'FILE_NOT_FOUND');
    logger.error(`storage ${action} failed:`, err.message);
    throw new ApiError(502, 'STORAGE_ERROR', 'File storage is currently unavailable');
  }
}

export const storage = {
  upload: (path, buffer, contentType) => run('upload', (s) => s.upload(path, buffer, contentType)),
  download: (path) => run('download', (s) => s.download(path)),
  remove: (paths) => run('remove', (s) => s.remove(paths)),
};
