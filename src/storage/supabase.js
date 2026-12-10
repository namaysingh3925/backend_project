import { createClient } from '@supabase/supabase-js';
import { config } from '../config/env.js';

/**
 * Supabase Storage (private bucket). The service-role key stays on the server; clients never get
 * direct bucket access — downloads are streamed by the API after an access check.
 */
export function createSupabaseStorage({
  url = config.storage.supabaseUrl,
  key = config.storage.serviceRoleKey,
  bucket = config.storage.bucket,
} = {}) {
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const files = () => client.storage.from(bucket);

  async function ensureBucket() {
    const { error } = await client.storage.createBucket(bucket, {
      public: false,
      fileSizeLimit: config.uploads.maxFileBytes,
    });
    if (error && !/already exists/i.test(error.message)) throw error;
  }

  const fail = (action, error) => {
    const wrapped = new Error(`Supabase Storage ${action} failed: ${error.message}`);
    wrapped.notFound = /not found/i.test(error.message) || error.statusCode === '404' || error.status === 404;
    return wrapped;
  };

  return {
    ensureBucket,

    async upload(path, buffer, contentType) {
      let { error } = await files().upload(path, buffer, { contentType, upsert: false });
      if (error && /bucket not found/i.test(error.message)) {
        await ensureBucket();
        ({ error } = await files().upload(path, buffer, { contentType, upsert: false }));
      }
      if (error) throw fail('upload', error);
    },

    async download(path) {
      const { data, error } = await files().download(path);
      if (error) throw fail('download', error);
      return Buffer.from(await data.arrayBuffer());
    },

    async remove(paths) {
      const { error } = await files().remove(paths);
      if (error) throw fail('remove', error);
    },
  };
}
