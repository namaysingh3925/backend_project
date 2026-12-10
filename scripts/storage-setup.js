/** npm run storage:setup — create the private Supabase Storage bucket for submission files. */
import { config } from '../src/config/env.js';

if (!config.storage.supabaseUrl || !config.storage.serviceRoleKey) {
  console.error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env first.');
  process.exit(1);
}

const { createSupabaseStorage } = await import('../src/storage/supabase.js');
try {
  await createSupabaseStorage().ensureBucket();
  console.log(`✔ Private bucket "${config.storage.bucket}" is ready.`);
} catch (err) {
  console.error('Could not create the bucket:', err.message);
  process.exitCode = 1;
}
