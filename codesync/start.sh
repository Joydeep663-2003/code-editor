#!/usr/bin/env bash
set -e

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

echo "Starting CodeSync services from: $ROOT_DIR"

# Pick python executable (python on Windows/Git Bash, python3 fallback on Unix)
if command -v python >/dev/null 2>&1; then
  PYTHON_BIN="python"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON_BIN="python3"
else
  echo "Error: Python is not installed or not in PATH."
  exit 1
fi

PIDS=()

cleanup() {
  echo ""
  echo "Stopping all CodeSync services..."
  for pid in "${PIDS[@]}"; do
    if kill -0 "$pid" 2>/dev/null; then
      kill "$pid" 2>/dev/null || true
    fi
  done
  exit 0
}

trap cleanup INT TERM

# 1. Python LangGraph AI Agent (port 8000)
echo "[1/3] Starting Python LangGraph AI Agent (http://127.0.0.1:8000)..."
(
  cd "$ROOT_DIR/codesync-ai-agent"
  exec "$PYTHON_BIN" main.py
) &
PIDS+=($!)

# 2. Node/Express Backend (port 5000)
echo "[2/3] Starting Express Backend (http://localhost:5000)..."
(
  cd "$ROOT_DIR/codesync-backend"
  exec npm run dev
) &
PIDS+=($!)

# 3. React Frontend (port 3000)
echo "[3/3] Starting React Frontend (http://localhost:3000)..."
(
  cd "$ROOT_DIR/codesync-frontend"
  exec npm start
) &
PIDS+=($!)

echo ""
echo "All services launched! Press Ctrl+C to stop all of them."
echo "  - AI Agent : http://127.0.0.1:8000"
echo "  - Backend  : http://localhost:5000"
echo "  - Frontend : http://localhost:3000"
echo ""

wait
