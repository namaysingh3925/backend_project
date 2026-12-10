import fs from 'node:fs/promises';
import path from 'node:path';

/** Writes files under a local folder (default .uploads). Handy for local development. */
export function createLocalStorage(baseDir) {
  const root = path.resolve(baseDir);

  const resolveSafe = (relative) => {
    const full = path.resolve(root, relative);
    if (full !== root && !full.startsWith(root + path.sep)) throw new Error('Invalid storage path');
    return full;
  };

  return {
    async upload(relative, buffer) {
      const full = resolveSafe(relative);
      await fs.mkdir(path.dirname(full), { recursive: true });
      await fs.writeFile(full, buffer);
    },
    async download(relative) {
      try {
        return await fs.readFile(resolveSafe(relative));
      } catch (err) {
        if (err.code === 'ENOENT') throw Object.assign(new Error('Object not found'), { notFound: true });
        throw err;
      }
    },
    async remove(paths) {
      await Promise.all(paths.map((p) => fs.rm(resolveSafe(p), { force: true })));
    },
  };
}
