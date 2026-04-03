import { io } from "socket.io-client";

/** In dev, always hit local server so collab matches the API (ignore stale .env). */
const BACKEND =
  process.env.NODE_ENV === "development"
    ? "http://localhost:5000"
    : (process.env.REACT_APP_BACKEND_URL || "http://localhost:5000");

let socket = null;

export function initSocket(token) {
  if (socket) {
    socket.disconnect();
  }

  socket = io(BACKEND, {
    auth: { token },
    transports: ["websocket", "polling"], // allow fallback
    withCredentials: true,
    reconnection: true,
    reconnectionAttempts: 10,
  });

  return socket;
}

export function disconnectSocket() {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
}

export const EVENTS = {
  JOIN: "join",
  JOINED: "joined",
  USER_LEFT: "user_left",
  CODE_CHANGE: "code_change",
  LANG_CHANGE: "lang_change",
  ROOM_USERS: "room_users",
  ERROR: "error",
};