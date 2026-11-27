// Thin wrapper around fetch() for talking to the server.
// Every call returns the parsed JSON or throws an Error with a readable message.
const api = (() => {
  class ApiError extends Error {
    constructor(message, status, details) {
      super(message);
      this.status = status;
      this.details = details || [];
    }
  }

  async function request(method, url, body, { raw = false, contentType } = {}) {
    const options = { method, credentials: 'same-origin', headers: {} };
    if (body !== undefined) {
      if (raw) {
        options.body = body;
        options.headers['Content-Type'] = contentType;
      } else {
        options.body = JSON.stringify(body);
        options.headers['Content-Type'] = 'application/json';
      }
    }

    let res;
    try {
      res = await fetch(url, options);
    } catch {
      throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
    }

    let data = null;
    try { data = await res.json(); } catch { /* empty body */ }

    if (!res.ok) {
      if (res.status === 401 && !url.startsWith('/api/auth/login')) {
        window.dispatchEvent(new CustomEvent('auth:expired'));
      }
      throw new ApiError(data?.error || `Request failed (${res.status}).`, res.status, data?.errors);
    }
    return data;
  }

  return {
    ApiError,
    get: (url) => request('GET', url),
    post: (url, body) => request('POST', url, body ?? {}),
    put: (url, body) => request('PUT', url, body),
    patch: (url, body) => request('PATCH', url, body),
    del: (url) => request('DELETE', url),
    upload: (url, file) => request('POST', url, file, { raw: true, contentType: file.type }),
  };
})();
