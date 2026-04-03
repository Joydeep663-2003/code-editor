/**
 * In development, use relative URLs (/api/...) so Create React App's proxy
 * (package.json "proxy") forwards to localhost:5000. That avoids a stale
 * REACT_APP_BACKEND_URL pointing at an old deploy (404 on /api/problems).
 * Production builds still need REACT_APP_BACKEND_URL for the real API host.
 */
const BASE =
  process.env.NODE_ENV === "development"
    ? ""
    : (process.env.REACT_APP_BACKEND_URL || "http://localhost:5000");

const getToken = () => localStorage.getItem("codesync_token");

async function request(method, path, body) {
  const headers = {
    "Content-Type": "application/json",
  };

  const token = getToken();
  if (token) {
    headers["Authorization"] = "Bearer " + token;
  }

  const url = BASE.replace(/\/$/, "") + path;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch (e) {
    const hint =
      e.message === "Failed to fetch"
        ? " Browser could not reach the server. Start codesync-backend (port 5000) and check REACT_APP_BACKEND_URL in .env, then restart npm start."
        : "";
    throw new Error(`Network: ${e.message} → ${url}${hint}`);
  }

  const text = await res.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} — non-JSON body: ${text.slice(0, 120)}`);
      }
      throw new Error(`Invalid JSON from API: ${text.slice(0, 120)}`);
    }
  }

  if (!res.ok) {
    const msg =
      (typeof data.error === "string" && data.error) ||
      (typeof data.message === "string" && data.message) ||
      (text && text.length < 200 ? text : "") ||
      "(empty body)";
    throw new Error(`HTTP ${res.status} ${res.statusText} — ${msg}`);
  }

  return data;
}

export const api = {
  /* ================= AUTH ================= */

  register: (username, email, password) =>
    request("POST", "/api/auth/register", {
      username,
      email,
      password,
    }),

  login: (username, password) =>
    request("POST", "/api/auth/login", {
      username,
      password,
    }),

  me: () =>
    request("GET", "/api/me"),

  /* ================= ROOMS ================= */

  listRooms: () =>
    request("GET", "/api/rooms"),

  createRoom: () =>
    request("POST", "/api/rooms"),

  getRoom: (roomId) =>
    request("GET", `/api/rooms/${roomId}`),

  saveCode: (roomId, lang, code) =>
    request("POST", `/api/rooms/${roomId}/code`, {
      lang,
      code,
    }),

  /* ================= PROBLEMS (competitive) ================= */

  listProblems: () =>
    request("GET", "/api/problems"),

  getProblem: (slug) =>
    request("GET", `/api/problems/${encodeURIComponent(slug)}`),

  submitProblem: (slug, { code, language, sessionElapsedMs }) =>
    request("POST", `/api/problems/${encodeURIComponent(slug)}/submit`, {
      code,
      language,
      sessionElapsedMs,
    }),

  getSolved: () =>
    request("GET", "/api/me/solved"),

  /* ================= HEALTH ================= */

  health: () =>
    request("GET", "/api/health"),
};