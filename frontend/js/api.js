// The ONLY place the frontend talks to the backend. Every page uses these helpers,
// so headers, error handling and the "session expired" redirect are handled once.
//
//   const { data, meta } = await api.get('/transactions', { page: 2, type: 'expense' });
//   await api.post('/accounts', { name: 'Cash', type: 'cash', currency: 'UZS' });

export class ApiError extends Error {
  constructor(status, code, message, details = []) {
    super(message);
    this.name = 'ApiError';
    this.status = status; // HTTP status (0 = network failure)
    this.code = code; // e.g. VALIDATION_ERROR, EMAIL_TAKEN
    this.details = details; // [{ field, message }] for 400 validation errors
    this.redirecting = false; // true when we are already leaving the page (401)
  }
}

function buildUrl(path, query) {
  const url = new URL(`/api${path}`, window.location.origin);
  if (query) {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
    }
  }
  return url.pathname + url.search;
}

function redirectToLogin() {
  const next = window.location.pathname + window.location.search;
  window.location.assign(`/login?next=${encodeURIComponent(next)}`);
}

async function request(method, path, { body, query, redirectOn401 = true } = {}) {
  const options = {
    method,
    credentials: 'same-origin', // send the session cookie (same origin as the API)
    headers: { Accept: 'application/json' },
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json'; // the API only accepts JSON bodies
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(buildUrl(path, query), options);
  } catch {
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }

  if (response.status === 204) return { data: null };

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null; // e.g. a proxy error page that isn't JSON
  }

  if (response.ok) return payload ?? { data: null };

  const err = (payload && payload.error) || {};
  const error = new ApiError(
    response.status,
    err.code || `HTTP_${response.status}`,
    err.message || 'Something went wrong. Please try again.',
    err.details || [],
  );

  // Session expired or user logged out in another tab -> back to the login page.
  if (response.status === 401 && redirectOn401) {
    error.redirecting = true;
    redirectToLogin();
  }
  throw error;
}

export const api = {
  get: (path, query, opts) => request('GET', path, { query, ...opts }),
  post: (path, body, opts) => request('POST', path, { body, ...opts }),
  patch: (path, body, opts) => request('PATCH', path, { body, ...opts }),
  put: (path, body, opts) => request('PUT', path, { body, ...opts }),
  delete: (path, body, opts) => request('DELETE', path, { body, ...opts }),
};
