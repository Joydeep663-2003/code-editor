/**
 * In development, use relative URLs (/api/...) so Create React App's proxy
 * (package.json "proxy") forwards to localhost:5000. That avoids a stale
 * REACT_APP_BACKEND_URL pointing at an old deploy (404 on /api/problems).
 * Production builds still need REACT_APP_BACKEND_URL for the real API host.
 */
const getBaseUrl = () => {
  if (process.env.REACT_APP_BACKEND_URL) {
    return process.env.REACT_APP_BACKEND_URL.replace(/\/$/, "");
  }
  // In development (proxy configured) or production on Vercel (serverless/relative), use relative path
  if (process.env.NODE_ENV === "development" || (typeof window !== "undefined" && window.location.hostname.includes("vercel.app"))) {
    return "";
  }
  return "";
};

const BASE = getBaseUrl();

const getToken = () => localStorage.getItem("codesync_token");

async function request(method, path, body) {
  const headers = {
    "Content-Type": "application/json",
  };

  const token = getToken();
  if (token) {
    headers["Authorization"] = "Bearer " + token;
  }

  const url = (BASE ? BASE : "") + path;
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
        ? " Unable to connect to server. Please check your internet connection or backend URL."
        : "";
    throw new Error(`Network error: ${e.message}.${hint}`);
  }

  const text = await res.text();
  let data = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      if (!res.ok) {
        throw new Error(`Server returned status ${res.status}.`);
      }
      throw new Error(`Invalid JSON response from server.`);
    }
  }

  if (!res.ok) {
    const msg =
      (typeof data.error === "string" && data.error) ||
      (typeof data.message === "string" && data.message) ||
      (text && text.length < 200 ? text : "") ||
      "Server error";
    throw new Error(msg);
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

  demo: () =>
    request("POST", "/api/auth/demo"),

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

  /* ================= AI CHATBOT ================= */

  /**
   * Send a message to the AI deep-agent pipeline.
   * @param {object} opts
   * @param {string}  opts.message      — user's message (required)
   * @param {string}  [opts.code]       — current editor code
   * @param {string}  [opts.language]   — programming language
   * @param {string}  [opts.errorText]  — error output
   * @param {string}  [opts.problemSlug]— problem slug (competitive mode)
   * @param {Array}   [opts.history]    — conversation history
   */
  aiChat: ({ message, code = "", language = "javascript", errorText = "", problemSlug = "", history = [] }) =>
    request("POST", "/api/ai/chat", { message, code, language, errorText, problemSlug, history }),
};