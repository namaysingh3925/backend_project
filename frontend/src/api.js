import axios from 'axios';

export const API_URL = import.meta.env.VITE_API_URL ?? 'http://localhost:4000/api/v1';

// ---- token storage ------------------------------------------------------------
const ACCESS_KEY = 'ass.access_token';
const REFRESH_KEY = 'ass.refresh_token';

export const tokens = {
  get access() {
    return localStorage.getItem(ACCESS_KEY);
  },
  get refresh() {
    return localStorage.getItem(REFRESH_KEY);
  },
  save({ access_token, refresh_token }) {
    localStorage.setItem(ACCESS_KEY, access_token);
    localStorage.setItem(REFRESH_KEY, refresh_token);
  },
  clear() {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
  },
};

// ---- axios instance -----------------------------------------------------------
export const api = axios.create({ baseURL: API_URL });

// Attach the access token to every request.
api.interceptors.request.use((config) => {
  if (tokens.access) config.headers.Authorization = `Bearer ${tokens.access}`;
  return config;
});

// Refresh tokens rotate on the server, so only ONE refresh may be in flight at a time.
let refreshing = null;
function refreshTokens() {
  refreshing ??= axios
    .post(`${API_URL}/auth/refresh`, { refresh_token: tokens.refresh })
    .then((res) => {
      tokens.save(res.data.data);
      return res.data.data.access_token;
    })
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

const NO_REFRESH = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

// On 401: refresh once and retry the request; if that fails, sign the user out.
api.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    if (
      error.response?.status === 401 &&
      tokens.refresh &&
      original &&
      !original._retried &&
      !NO_REFRESH.includes(original.url)
    ) {
      original._retried = true;
      try {
        const access = await refreshTokens();
        original.headers.Authorization = `Bearer ${access}`;
        return api(original);
      } catch {
        tokens.clear();
        window.dispatchEvent(new Event('auth:logout'));
      }
    }
    return Promise.reject(error);
  },
);

// ---- error helpers ------------------------------------------------------------
/** Human-readable message from an API error (uses the server's error.message). */
export function errorMessage(err) {
  const apiError = err?.response?.data?.error;
  if (apiError?.message) return apiError.message;
  if (err?.response) return `Request failed (${err.response.status})`;
  return 'Cannot reach the server. Is the API running?';
}

/** Field-level validation errors: { email: 'Must be a valid email address', ... } */
export function fieldErrors(err) {
  const out = {};
  const details = err?.response?.data?.error?.details;
  // Only validation errors carry a list of field problems; other errors (e.g. 409) may carry an object.
  if (!Array.isArray(details)) return out;
  for (const d of details) {
    const key = String(d.path).replace(/^(body|query|params)\.?/, '') || '_';
    out[key] ??= d.message;
  }
  return out;
}

// ---- file download ------------------------------------------------------------
/** Downloads a submission file with the auth header and saves it under its original name. */
export async function downloadFile(submissionId, file) {
  try {
    const res = await api.get(`/submissions/${submissionId}/files/${file.id}`, { responseType: 'blob' });
    const url = URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.original_name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (err) {
    // Error bodies arrive as a Blob when responseType is 'blob': turn them back into JSON.
    const data = err?.response?.data;
    if (data instanceof Blob) {
      try {
        err.response.data = JSON.parse(await data.text());
      } catch {
        /* not JSON */
      }
    }
    throw err;
  }
}
