// The ONLY place the frontend talks to the backend. Every page uses these helpers,
// so headers, error handling and the "session expired" redirect are handled once.
//
//   const { data, meta } = await api.get('/transactions', { page: 2, type: 'expense' });
//   await api.post('/accounts', { name: 'Cash', type: 'cash', currency: 'UZS' });
//   const { blob, fileName } = await api.download('/transactions/export', { type: 'expense' });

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

// Firefox (unlike Chrome) rejects requests that are still running when the user leaves the page
// (a link, a reload, a redirect). That is not a connection problem: the page is closing, so no
// "Cannot reach the server" message and no uncaught error should come from it (D-09).
let leavingPage = false;
window.addEventListener('beforeunload', () => { leavingPage = true; });
// Still here and using the page (e.g. the navigation was stopped): errors count again.
for (const type of ['pageshow', 'pointerdown', 'keydown']) window.addEventListener(type, () => { leavingPage = false; });

function redirectToLogin() {
  const next = window.location.pathname + window.location.search;
  window.location.assign(`/login?next=${encodeURIComponent(next)}`);
}

// 'attachment; filename="fintrack-transactions-2026-12-16.csv"' -> the file name
function fileNameFrom(contentDisposition, fallback) {
  const match = /filename="([^"]+)"/.exec(contentDisposition || '');
  return match ? match[1] : fallback;
}

// asFile: the response is a file (e.g. CSV) -> { blob, fileName } instead of parsed JSON.
// Errors are JSON for every endpoint, so they are handled the same way in both cases.
async function request(method, path, { body, query, redirectOn401 = true, asFile = false } = {}) {
  const options = {
    method,
    credentials: 'same-origin', // send the session cookie (same origin as the API)
    headers: { Accept: asFile ? '*/*' : 'application/json' },
  };
  if (body !== undefined) {
    options.headers['Content-Type'] = 'application/json'; // the API only accepts JSON bodies
    options.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(buildUrl(path, query), options);
  } catch {
    if (leavingPage) return new Promise(() => {}); // never settles: the page is going away
    throw new ApiError(0, 'NETWORK_ERROR', 'Cannot reach the server. Check your connection and try again.');
  }

  if (response.status === 204) return { data: null };

  if (asFile && response.ok) {
    return { blob: await response.blob(), fileName: fileNameFrom(response.headers.get('Content-Disposition'), 'download') };
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    // WebKit can stop reading the body when the page is being left; that is not "no data" (D-09)
    if (leavingPage) return new Promise(() => {});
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
  download: (path, query, opts) => request('GET', path, { query, asFile: true, ...opts }),
};
