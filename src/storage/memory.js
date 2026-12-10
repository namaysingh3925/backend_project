/** In-memory storage: used by the automated tests (and `npm run dev:local`). */
export class MemoryStorage {
  constructor() {
    this.files = new Map();
  }

  async upload(path, buffer) {
    this.files.set(path, Buffer.from(buffer));
  }

  async download(path) {
    const file = this.files.get(path);
    if (!file) throw Object.assign(new Error('Object not found'), { notFound: true });
    return file;
  }

  async remove(paths) {
    for (const p of paths) this.files.delete(p);
  }

  has(path) {
    return this.files.has(path);
  }

  get size() {
    return this.files.size;
  }
}
