/** Uniform success envelope: { success: true, data, meta? } */
const body = (data, meta) => ({ success: true, data, ...(meta ? { meta } : {}) });

export const ok = (res, data, meta) => res.status(200).json(body(data, meta));
export const created = (res, data, meta) => res.status(201).json(body(data, meta));
export const noContent = (res) => res.status(204).end();

export const pageMeta = ({ page, limit }, total) => ({
  pagination: { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) },
});
