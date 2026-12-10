import path from 'node:path';

export const extensionOf = (name) => path.extname(name ?? '').slice(1).toLowerCase();

/** multer decodes multipart filenames as latin1; recover UTF-8 names (e.g. "résumé.pdf"). */
export function normalizeOriginalName(name) {
  const decoded = Buffer.from(name ?? '', 'latin1').toString('utf8');
  const best = decoded.includes('\uFFFD') ? name : decoded;
  const cleaned = String(best ?? '').replace(/[\\/\u0000-\u001f]/g, '_').trim().slice(0, 200);
  return cleaned || 'file';
}

/** ASCII-only name used inside the storage path. */
export function safeStorageName(name) {
  const ascii = name.normalize('NFKD').replace(/[^\w.-]+/g, '_').replace(/_+/g, '_');
  return ascii.slice(-80) || 'file';
}

/** RFC 5987 Content-Disposition header value that survives non-ASCII filenames. */
export function contentDisposition(filename) {
  const fallback = filename.normalize('NFKD').replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`;
}
