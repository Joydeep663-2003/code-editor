const express = require("express");
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { spawnSync } = require("child_process");
const vm = require("vm");
const cors = require("cors");
const { Server } = require("socket.io");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const mongoose = require("mongoose");
require("dotenv").config();

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;

/* =========================
   ENV CHECK
========================= */

const JWT_SECRET = process.env.JWT_SECRET || "codesync_secret_key_change_in_production";
if (!process.env.MONGODB_URI) {
  console.warn("⚠️ MONGODB_URI not set. Will attempt local MongoDB connection.");
}

/* =========================
   CORS (PRODUCTION SAFE)
========================= */

app.use(cors({
  origin: true,
  credentials: true
}));

app.options("*", cors());
app.use(express.json());

/* =========================
   MODELS
========================= */

const UserSchema = new mongoose.Schema({
  username: { type: String, unique: true, lowercase: true, trim: true },
  email:    { type: String, unique: true, lowercase: true, trim: true },
  password: { type: String, required: true },
  color:    { type: String, default: "#6c63ff" }
});

UserSchema.pre("save", async function () {
  if (this.isModified("password")) {
    this.password = await bcrypt.hash(this.password, 10);
  }
});

const User = mongoose.model("User", UserSchema);

const RoomSchema = new mongoose.Schema({
  roomId:    { type: String, unique: true },
  owner:     { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  name:      { type: String, default: "" },
  code:      { type: Object, default: {} },
  updatedAt: { type: Date, default: Date.now }
});

const Room = mongoose.model("Room", RoomSchema);

const ProblemSchema = new mongoose.Schema({
  slug:        { type: String, unique: true, required: true, lowercase: true, trim: true },
  title:       { type: String, required: true },
  difficulty:  { type: String, enum: ["easy", "medium", "hard"], default: "easy" },
  description: { type: String, required: true },
  tags:        [{ type: String }],
  constraints: [{ type: String }],
  examples:    [{
    input:       { type: String, default: "" },
    output:      { type: String, default: "" },
    explanation: { type: String, default: "" },
  }],
  testCases:   [{
    input:    { type: String, required: true },
    output:   { type: String, required: true },
  }],
  starterCode: { type: Object, default: {} },
  timeLimitMinutes: { type: Number, default: 30 },
  order:       { type: Number, default: 0 },
});

const Problem = mongoose.model("Problem", ProblemSchema);

const SubmissionSchema = new mongoose.Schema({
  user:        { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  problem:     { type: mongoose.Schema.Types.ObjectId, ref: "Problem", required: true },
  language:    { type: String, default: "javascript" },
  status:      { type: String, enum: ["accepted", "wrong_answer", "error", "time_limit"], default: "wrong_answer" },
  passedTests: { type: Number, default: 0 },
  totalTests:  { type: Number, default: 0 },
  errorMessage:{ type: String, default: "" },
  elapsedMs:   { type: Number, default: null },
  createdAt:   { type: Date, default: Date.now },
});

SubmissionSchema.index({ user: 1, problem: 1, createdAt: -1 });

const Submission = mongoose.model("Submission", SubmissionSchema);

/* =========================
   DATABASE SEED + CONNECT
========================= */

const { SEED_PROBLEMS } = require("./seedProblemsData");
const AI_AGENT_URL = process.env.AI_AGENT_URL || "http://127.0.0.1:8000";

let dbConnectionPromise = null;
let isDbConnected = false;

// Fallback in-memory DB when MongoDB instance is unreachable
const memoryStore = {
  users: [],
  rooms: [],
  problems: (SEED_PROBLEMS || []).map((p, idx) => ({
    _id: "mem_prob_" + (idx + 1),
    id: "mem_prob_" + (idx + 1),
    slug: p.slug,
    title: p.title,
    difficulty: p.difficulty || "easy",
    description: p.description,
    tags: p.tags || [],
    constraints: p.constraints || [],
    examples: p.examples || [],
    testCases: p.testCases || [],
    starterCode: p.starterCode || {},
    timeLimitMinutes: p.timeLimitMinutes || 30,
    order: p.order || idx + 1
  })),
  submissions: []
};

async function seedProblems() {
  try {
    const count = await Problem.countDocuments();
    if (count > 0) return;
    await Problem.insertMany(SEED_PROBLEMS);
    console.log("✅ Seeded", SEED_PROBLEMS.length, "problems to MongoDB");
  } catch (e) {
    console.error("Seed problems error:", e.message);
  }
}

async function ensureDbConnected() {
  if (isDbConnected && mongoose.connection.readyState === 1) return true;
  if (dbConnectionPromise) return dbConnectionPromise;

  dbConnectionPromise = (async () => {
    const targets = [];
    if (process.env.MONGODB_URI) {
      targets.push({ name: "Configured MONGODB_URI", uri: process.env.MONGODB_URI });
    }
    targets.push({ name: "Local MongoDB", uri: "mongodb://127.0.0.1:27017/codesync" });

    for (const target of targets) {
      try {
        console.log(`Connecting to ${target.name}...`);
        await mongoose.connect(target.uri, {
          serverSelectionTimeoutMS: 3000,
        });
        console.log(`✅ MongoDB connected successfully via ${target.name}`);
        isDbConnected = true;
        await seedProblems();
        return true;
      } catch (err) {
        console.warn(`⚠️ Connection to ${target.name} failed: ${err.message}`);
      }
    }
    console.warn("⚠️ All MongoDB connections failed. Running in Fallback Memory Mode.");
    isDbConnected = false;
    return false;
  })();

  const result = await dbConnectionPromise;
  dbConnectionPromise = null;
  return result;
}

ensureDbConnected().catch(err => console.error("Initial DB connect error:", err.message));

app.use(async (req, res, next) => {
  if (req.path.startsWith("/api")) {
    await ensureDbConnected();
  }
  next();
});

/* =========================
   HELPERS
========================= */

const signToken = (payload) =>
  jwt.sign(payload, JWT_SECRET, { expiresIn: "7d" });

// Returns a plain safe user object (no password)
const safeUser = (user) => ({
  _id:      user._id,
  id:       user._id,
  username: user.username,
  email:    user.email,
  color:    user.color,
});

/** Mirrors frontend `runJS` — stdin lines, capture console + return value */
function runJSSandbox(code, stdin = "", timeoutMs = 4000) {
  const logs = [];
  const inputLines = stdin.split(/\r?\n/).filter(Boolean);
  let inputIdx = 0;
  const sc = {
    log: (...a) =>
      logs.push(
        a
          .map((x) =>
            typeof x === "object" ? JSON.stringify(x, null, 2) : String(x)
          )
          .join(" ")
      ),
    error: (...a) => logs.push("❌ " + a.join(" ")),
    warn: (...a) => logs.push("⚠️ " + a.join(" ")),
    info: (...a) => logs.push("ℹ️ " + a.join(" ")),
  };
  const inputFn = () => {
    const val = inputLines[inputIdx] ?? "";
    inputIdx++;
    return val;
  };
  try {
    const wrapped = `(function(console, input) {\n${code}\n})(console, input);`;
    const __r = vm.runInNewContext(
      wrapped,
      { console: sc, input: inputFn },
      { timeout: timeoutMs }
    );
    if (__r !== undefined) logs.push("→ " + String(__r));
    const out = logs.join("\n").trim();
    return { output: out, error: null };
  } catch (e) {
    return { output: "", error: e.message || String(e) };
  }
}

function runTSSandbox(code, stdin = "", timeoutMs = 4000) {
  const stripped = code
    .replace(/:\s*[\w|&<>[\]]+(?=[,)\s=;{])/g, "")
    .replace(/interface\s+\w+\s*{[^}]*}/g, "")
    .replace(/<[\w,\s]+>/g, "")
    .replace(/as\s+\w+/g, "");
  return runJSSandbox(stripped, stdin, timeoutMs);
}

function pythonExecutable() {
  if (process.env.PYTHON_CMD) return process.env.PYTHON_CMD;
  return process.platform === "win32" ? "python" : "python3";
}

function runPythonSandbox(code, stdin = "", timeoutMs = 4000) {
  const py = pythonExecutable();
  let dir;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "cs-py-"));
    const body =
      "import sys\n" +
      "_data = sys.stdin.read().splitlines()\n" +
      "_i = 0\n" +
      "def input():\n" +
      "    global _i\n" +
      "    if _i < len(_data):\n" +
      "        r = _data[_i]; _i += 1\n" +
      "        return r\n" +
      "    return ''\n" +
      code;
    const file = path.join(dir, "sol.py");
    fs.writeFileSync(file, body, "utf8");
    const r = spawnSync(py, [file], {
      input: stdin,
      timeout: timeoutMs,
      encoding: "utf8",
      maxBuffer: 10 * 1024 * 1024,
    });
    if (r.error) {
      return {
        output: "",
        error:
          r.error.message +
          " — Install Python 3 or set PYTHON_CMD in .env to your python executable.",
      };
    }
    if (r.signal) {
      return { output: "", error: "Time limit exceeded" };
    }
    const stderr = (r.stderr || "").trim();
    const stdout = (r.stdout || "").trim();
    if (r.status !== 0 && r.status != null) {
      return { output: "", error: stderr || stdout || `Python exited with code ${r.status}` };
    }
    return { output: stdout, error: null };
  } catch (e) {
    return { output: "", error: e.message || String(e) };
  } finally {
    if (dir) {
      try {
        fs.rmSync(dir, { recursive: true, force: true });
      } catch {
        /* ignore */
      }
    }
  }
}

function runJudge(lang, code, stdin, timeoutMs) {
  const l = (lang || "javascript").toLowerCase();
  if (l === "python") return runPythonSandbox(code, stdin, timeoutMs);
  if (l === "typescript") return runTSSandbox(code, stdin, timeoutMs);
  return runJSSandbox(code, stdin, timeoutMs);
}

function normalizeOutput(s) {
  return String(s || "")
    .trim()
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
}

function outputsMatch(actual, expected) {
  return normalizeOutput(actual) === normalizeOutput(expected);
}

async function requireAuth(req, res, next) {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ error: "Unauthorized" });
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.id).select("-password");
    if (!user) return res.status(401).json({ error: "User not found" });
    req.user = user;
    next();
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
}

const problemPublicFields = (p) => ({
  _id: p._id,
  id: p._id,
  slug: p.slug,
  title: p.title,
  difficulty: p.difficulty,
  description: p.description,
  tags: p.tags || [],
  constraints: p.constraints || [],
  examples: p.examples || [],
  starterCode: p.starterCode || {},
  timeLimitMinutes: p.timeLimitMinutes ?? 30,
  order: p.order ?? 0,
});

/* =========================
   ROUTES
========================= */

app.get("/", (_, res) => {
  res.send("🚀 CodeSync Backend Running");
});

app.get("/api/health", (_, res) => {
  res.json({ status: "ok" });
});

/* ---------- AUTH DATA HELPERS ---------- */

async function findUserById(id) {
  if (mongoose.connection.readyState === 1) {
    try {
      return await User.findById(id).select("-password");
    } catch { /* fallback below */ }
  }
  const memUser = memoryStore.users.find(u => String(u._id) === String(id));
  if (!memUser) return null;
  const { password, ...safe } = memUser;
  return safe;
}

async function findUserByUsername(username) {
  const uname = (username || "").toLowerCase().trim();
  if (mongoose.connection.readyState === 1) {
    try {
      return await User.findOne({ username: uname });
    } catch { /* fallback below */ }
  }
  return memoryStore.users.find(u => u.username.toLowerCase() === uname);
}

async function findUserByEmail(email) {
  const em = (email || "").toLowerCase().trim();
  if (mongoose.connection.readyState === 1) {
    try {
      return await User.findOne({ email: em });
    } catch { /* fallback below */ }
  }
  return memoryStore.users.find(u => u.email.toLowerCase() === em);
}

/* ---------- GET CURRENT USER ---------- */

app.get("/api/me", async (req, res) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ error: "No token" });

    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await findUserById(decoded.id);
    if (!user) return res.status(401).json({ error: "User not found" });

    res.json({ user: safeUser(user) });
  } catch {
    res.status(401).json({ error: "Invalid token" });
  }
});

/* ---------- REGISTER ---------- */

app.post("/api/auth/register", async (req, res) => {
  try {
    const { username, email, password } = req.body || {};

    if (!username || !email || !password)
      return res.status(400).json({ error: "All fields required" });

    if (String(username).trim().length < 3)
      return res.status(400).json({ error: "Username must be at least 3 characters" });

    if (String(password).length < 6)
      return res.status(400).json({ error: "Password must be at least 6 characters" });

    const cleanUsername = String(username).trim();
    const cleanEmail = String(email).trim();

    // Check if user or email already exists
    const existingUser = await findUserByUsername(cleanUsername);
    if (existingUser) {
      return res.status(409).json({ error: "That username is already taken" });
    }

    const existingEmail = await findUserByEmail(cleanEmail);
    if (existingEmail) {
      return res.status(409).json({ error: "That email is already registered" });
    }

    let savedUser;

    if (mongoose.connection.readyState === 1) {
      const user = await User.create({ username: cleanUsername, email: cleanEmail, password });
      savedUser = await User.findById(user._id).select("-password");
    } else {
      const hashedPassword = await bcrypt.hash(password, 10);
      savedUser = {
        _id: "mem_u_" + Date.now() + "_" + Math.floor(Math.random() * 10000),
        username: cleanUsername,
        email: cleanEmail,
        password: hashedPassword,
        color: "#6c63ff"
      };
      memoryStore.users.push(savedUser);
    }

    const token = signToken({ id: savedUser._id });
    res.status(201).json({ token, user: safeUser(savedUser) });

  } catch (err) {
    if (err.code === 11000) {
      const field = Object.keys(err.keyPattern || {})[0] || "field";
      return res.status(409).json({ error: `That ${field} is already taken` });
    }
    console.error("Register error:", err.message);
    res.status(500).json({ error: "Could not create account. Please try again." });
  }
});

/* ---------- LOGIN ---------- */

app.post("/api/auth/login", async (req, res) => {
  try {
    const { username, password } = req.body || {};

    if (!username || !password)
      return res.status(400).json({ error: "Username and password required" });

    const cleanUsername = String(username).trim();
    let user;

    if (mongoose.connection.readyState === 1) {
      user = await User.findOne({ username: cleanUsername.toLowerCase() });
    } else {
      user = memoryStore.users.find(u => u.username.toLowerCase() === cleanUsername.toLowerCase());
    }

    if (!user) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    const passwordMatch = await bcrypt.compare(password, user.password);
    if (!passwordMatch) {
      return res.status(401).json({ error: "Invalid username or password" });
    }

    const token = signToken({ id: user._id });
    res.json({ token, user: safeUser(user) });

  } catch (err) {
    console.error("Login error:", err.message);
    res.status(500).json({ error: "Could not log in. Please try again." });
  }
});

/* ---------- DEMO GUEST LOGIN ---------- */

app.post("/api/auth/demo", async (req, res) => {
  try {
    const demoUsername = "demo_developer";
    const demoEmail = "demo@codesync.dev";
    let user;

    if (mongoose.connection.readyState === 1) {
      user = await User.findOne({ username: demoUsername });
      if (!user) {
        user = await User.create({
          username: demoUsername,
          email: demoEmail,
          password: "demo_password_123",
          color: "#6c63ff"
        });
      }
    } else {
      user = memoryStore.users.find(u => u.username === demoUsername);
      if (!user) {
        user = {
          _id: "demo_user_id_999",
          username: demoUsername,
          email: demoEmail,
          password: "hashed_demo",
          color: "#6c63ff"
        };
        memoryStore.users.push(user);
      }
    }

    const token = signToken({ id: user._id });
    res.json({ token, user: safeUser(user) });
  } catch (err) {
    const demoUser = {
      _id: "demo_guest_999",
      username: "demo_developer",
      email: "demo@codesync.dev",
      color: "#6c63ff"
    };
    const token = signToken({ id: demoUser._id });
    res.json({ token, user: demoUser });
  }
});

/* ---------- ROOMS ---------- */

app.get("/api/rooms", async (req, res) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.json({ rooms: [] });

    const decoded = jwt.verify(token, JWT_SECRET);
    let rooms = [];
    if (mongoose.connection.readyState === 1) {
      try {
        rooms = await Room.find({ owner: decoded.id }).sort({ updatedAt: -1 });
      } catch {
        rooms = memoryStore.rooms.filter(r => String(r.owner) === String(decoded.id));
      }
    } else {
      rooms = memoryStore.rooms.filter(r => String(r.owner) === String(decoded.id));
    }
    res.json({ rooms });
  } catch {
    res.json({ rooms: [] });
  }
});

app.post("/api/rooms", async (req, res) => {
  try {
    const token = req.headers.authorization?.split(" ")[1];
    if (!token) return res.status(401).json({ error: "Unauthorized" });

    const decoded = jwt.verify(token, JWT_SECRET);
    const roomId = Math.random().toString(36).substring(2, 8).toUpperCase();
    let room;
    if (mongoose.connection.readyState === 1) {
      try {
        room = await Room.create({ roomId, owner: decoded.id, code: {} });
      } catch {
        room = { roomId, owner: decoded.id, code: {}, updatedAt: new Date() };
        memoryStore.rooms.push(room);
      }
    } else {
      room = { roomId, owner: decoded.id, code: {}, updatedAt: new Date() };
      memoryStore.rooms.push(room);
    }
    res.status(201).json({ room });
  } catch (err) {
    if (err.name === "JsonWebTokenError" || err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Unauthorized" });
    }
    console.error("Create room error:", err.message);
    res.status(500).json({ error: "Could not create room" });
  }
});

app.get("/api/rooms/:roomId", async (req, res) => {
  const rid = String(req.params.roomId || "").trim().toUpperCase();
  let room;
  if (mongoose.connection.readyState === 1) {
    try {
      room = await Room.findOne({ roomId: rid });
    } catch { /* fallback */ }
  }
  if (!room) {
    room = memoryStore.rooms.find(r => r.roomId === rid);
  }
  if (!room) return res.status(404).json({ error: "Room not found" });
  res.json({ room });
});

app.post("/api/rooms/:roomId/code", async (req, res) => {
  const { lang, code } = req.body || {};
  const rid = String(req.params.roomId || "").trim().toUpperCase();

  let room;
  if (mongoose.connection.readyState === 1) {
    try {
      room = await Room.findOne({ roomId: rid });
    } catch { /* fallback */ }
  }
  if (!room) {
    room = memoryStore.rooms.find(r => r.roomId === rid);
  }
  if (!room) return res.status(404).json({ error: "Room not found" });

  if (!room.code) room.code = {};
  room.code[lang] = code;
  room.updatedAt = new Date();
  if (typeof room.save === "function") {
    await room.save();
  }

  res.json({ success: true });
});

/* ---------- COMPETITIVE / PROBLEMS ---------- */

app.get("/api/problems", async (req, res) => {
  try {
    let rows = [];
    if (mongoose.connection.readyState === 1) {
      try {
        rows = await Problem.find().sort({ order: 1 }).lean();
      } catch {
        rows = memoryStore.problems;
      }
    } else {
      rows = memoryStore.problems;
    }

    if (!rows || rows.length === 0) {
      rows = memoryStore.problems;
    }

    let solvedIds = new Set();
    const token = req.headers.authorization?.split(" ")[1];
    if (token) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET);
        if (mongoose.connection.readyState === 1) {
          const accepted = await Submission.find({
            user: decoded.id,
            status: "accepted",
          }).distinct("problem");
          solvedIds = new Set(accepted.map(String));
        } else {
          const accepted = memoryStore.submissions
            .filter(s => String(s.user) === String(decoded.id) && s.status === "accepted")
            .map(s => String(s.problem));
          solvedIds = new Set(accepted);
        }
      } catch {
        /* optional auth */
      }
    }
    const problems = rows.map((p) => ({
      slug: p.slug,
      title: p.title,
      difficulty: p.difficulty,
      tags: p.tags || [],
      order: p.order ?? 0,
      timeLimitMinutes: p.timeLimitMinutes ?? 30,
      solved: solvedIds.has(String(p._id)),
    }));
    res.json({ problems });
  } catch (e) {
    console.error("List problems error:", e.message);
    const problems = memoryStore.problems.map((p) => ({
      slug: p.slug,
      title: p.title,
      difficulty: p.difficulty,
      tags: p.tags || [],
      order: p.order ?? 0,
      timeLimitMinutes: p.timeLimitMinutes ?? 30,
      solved: false,
    }));
    res.json({ problems });
  }
});

app.get("/api/problems/:slug", async (req, res) => {
  try {
    const slug = String(req.params.slug || "").toLowerCase().trim();
    let p;
    if (mongoose.connection.readyState === 1) {
      try {
        p = await Problem.findOne({ slug });
      } catch { /* fallback */ }
    }
    if (!p) {
      p = memoryStore.problems.find(prob => prob.slug === slug);
    }
    if (!p) return res.status(404).json({ error: "Problem not found" });
    res.json({ problem: problemPublicFields(p) });
  } catch (e) {
    const slug = String(req.params.slug || "").toLowerCase().trim();
    const p = memoryStore.problems.find(prob => prob.slug === slug);
    if (!p) return res.status(404).json({ error: "Problem not found" });
    res.json({ problem: problemPublicFields(p) });
  }
});

async function recordSubmission(doc) {
  if (mongoose.connection.readyState === 1) {
    try {
      return await Submission.create(doc);
    } catch (e) {
      console.warn("Submission create error:", e.message);
    }
  }
  memoryStore.submissions.push({ ...doc, createdAt: new Date() });
}

app.post("/api/problems/:slug/submit", requireAuth, async (req, res) => {
  try {
    const slug = String(req.params.slug || "").toLowerCase().trim();
    const { code, language, sessionElapsedMs } = req.body || {};
    if (!code || typeof code !== "string") {
      return res.status(400).json({ error: "Code is required" });
    }
    const lang = (language || "javascript").toLowerCase();
    const supported = ["javascript", "typescript", "python"];
    if (!supported.includes(lang)) {
      return res.status(400).json({
        error: `Judge supports: ${supported.join(", ")}`,
      });
    }

    let problem;
    if (mongoose.connection.readyState === 1) {
      try {
        problem = await Problem.findOne({ slug });
      } catch { /* fallback */ }
    }
    if (!problem) {
      problem = memoryStore.problems.find(prob => prob.slug === slug);
    }
    if (!problem) return res.status(404).json({ error: "Problem not found" });

    const tests = problem.testCases || [];
    if (!tests.length) {
      return res.status(500).json({ error: "No tests configured" });
    }

    let passed = 0;
    let lastErr = "";
    const t0 = Date.now();

    for (let i = 0; i < tests.length; i++) {
      const tc = tests[i];
      const r = runJudge(lang, code, tc.input, 4000);
      if (r.error) {
        lastErr = r.error;
        await recordSubmission({
          user: req.user._id,
          problem: problem._id,
          language: lang,
          status: "error",
          passedTests: passed,
          totalTests: tests.length,
          errorMessage: r.error,
          elapsedMs: typeof sessionElapsedMs === "number" ? sessionElapsedMs : null,
        });
        return res.json({
          status: "error",
          passedTests: passed,
          totalTests: tests.length,
          message: r.error,
          firstFailIndex: i,
        });
      }
      if (!outputsMatch(r.output, tc.output)) {
        await recordSubmission({
          user: req.user._id,
          problem: problem._id,
          language: lang,
          status: "wrong_answer",
          passedTests: passed,
          totalTests: tests.length,
          errorMessage: `Expected different output on hidden test ${i + 1}`,
          elapsedMs: typeof sessionElapsedMs === "number" ? sessionElapsedMs : null,
        });
        return res.json({
          status: "wrong_answer",
          passedTests: passed,
          totalTests: tests.length,
          message: `Wrong answer on test ${i + 1}`,
          firstFailIndex: i,
        });
      }
      passed++;
    }

    const runMs = Date.now() - t0;
    await recordSubmission({
      user: req.user._id,
      problem: problem._id,
      language: lang,
      status: "accepted",
      passedTests: tests.length,
      totalTests: tests.length,
      errorMessage: "",
      elapsedMs: typeof sessionElapsedMs === "number" ? sessionElapsedMs : null,
    });

    res.json({
      status: "accepted",
      passedTests: tests.length,
      totalTests: tests.length,
      judgeTimeMs: runMs,
    });
  } catch (e) {
    console.error("Submit problem:", e.message);
    res.status(500).json({ error: "Server error" });
  }
});

app.get("/api/me/solved", requireAuth, async (req, res) => {
  try {
    const agg = await Submission.aggregate([
      { $match: { user: req.user._id, status: "accepted" } },
      { $sort: { elapsedMs: 1 } },
      {
        $group: {
          _id: "$problem",
          bestElapsedMs: { $first: "$elapsedMs" },
          solvedAt: { $first: "$createdAt" },
        },
      },
    ]);
    const ids = agg.map((a) => a._id);
    const probs = await Problem.find({ _id: { $in: ids } }).select("slug title").lean();
    const byId = Object.fromEntries(probs.map((p) => [String(p._id), p]));
    res.json({
      solved: agg.map((a) => ({
        slug: byId[String(a._id)]?.slug,
        title: byId[String(a._id)]?.title,
        bestElapsedMs: a.bestElapsedMs,
        solvedAt: a.solvedAt,
      })),
    });
  } catch (e) {
    console.error("me/solved:", e.message);
    res.status(500).json({ error: "Server error" });
  }
});

/* =========================
   AI CHATBOT (Python LangGraph Microservice)
========================= */

async function getProblemsAndSolvedForUser(userId) {
  let rows = [];
  if (mongoose.connection.readyState === 1) {
    try {
      rows = await Problem.find().select("slug title difficulty tags order").sort({ order: 1 }).lean();
    } catch {
      rows = memoryStore.problems;
    }
  } else {
    rows = memoryStore.problems;
  }
  if (!rows || rows.length === 0) rows = memoryStore.problems;

  const availableProblems = rows.map((p) => ({
    slug: p.slug,
    title: p.title,
    difficulty: p.difficulty,
    tags: p.tags || [],
  }));

  let solvedSlugs = [];
  if (userId && userId !== "guest") {
    try {
      let solvedIds = new Set();
      if (mongoose.connection.readyState === 1) {
        const accepted = await Submission.find({ user: userId, status: "accepted" }).distinct("problem");
        solvedIds = new Set(accepted.map(String));
      } else {
        solvedIds = new Set(
          memoryStore.submissions
            .filter((s) => String(s.user) === String(userId) && s.status === "accepted")
            .map((s) => String(s.problem))
        );
      }
      solvedSlugs = rows.filter((p) => solvedIds.has(String(p._id))).map((p) => p.slug);
    } catch { /* ignore */ }
  }

  return { availableProblems, solvedSlugs };
}

/**
 * POST /api/ai/chat
 * Proxies to the Python LangGraph FastAPI agent at AI_AGENT_URL/chat.
 */
app.post("/api/ai/chat", async (req, res) => {
  try {
    const {
      message,
      code        = "",
      language    = "javascript",
      errorText   = "",
      problemSlug = "",
      history     = [],
    } = req.body || {};

    if (!message || typeof message !== "string" || !message.trim()) {
      return res.status(400).json({ error: "message is required" });
    }

    let userId = "guest";
    let username = "guest";
    try {
      const token = req.headers.authorization?.split(" ")[1];
      if (token) {
        const decoded = jwt.verify(token, JWT_SECRET);
        const user = await findUserById(decoded.id);
        if (user) {
          userId = String(user._id || user.id || decoded.id);
          username = user.username;
        }
      }
    } catch { /* guest — continue */ }

    const { availableProblems, solvedSlugs } = await getProblemsAndSolvedForUser(userId);

    console.log(`🤖 AI Chat [${username}] -> Python LangGraph (${AI_AGENT_URL}/chat)`);

    const pyRes = await fetch(`${AI_AGENT_URL}/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userMessage: message.trim(),
        userId,
        language,
        problemFaced: errorText || "",
        code,
        problemSlug,
        history: Array.isArray(history) ? history.slice(-12) : [],
        availableProblems,
        solvedSlugs,
      }),
    });

    const data = await pyRes.json().catch(() => ({}));
    if (!pyRes.ok) {
      return res.status(pyRes.status).json({
        error: data.detail || "Python LangGraph agent error",
        agent: "CodeSync AI (Python LangGraph)",
        answer: `❌ ${data.detail || "Python LangGraph agent error"}`,
        intent: "general",
        thinking: [],
        suggestions: [],
        followUpQuestions: [],
        confidence: 0,
      });
    }

    console.log(`✅ AI Chat [${username}] intent=${data.intent} agent="${data.agent}"`);
    res.json(data);
  } catch (err) {
    console.error("AI chat proxy error:", err.message);
    res.status(503).json({
      error: "Python LangGraph agent unreachable",
      agent: "CodeSync AI (Python LangGraph)",
      answer: `⚠️ Could not reach the Python LangGraph service at ${AI_AGENT_URL}. Make sure python main.py is running.`,
      intent: "general",
      thinking: [],
      suggestions: ["Start the Python LangGraph service on port 8000"],
      followUpQuestions: [],
      confidence: 0,
    });
  }
});

/* =========================
   SOCKET.IO (real-time collab)
========================= */

/** roomId -> Map(socketId -> { socketId, username, color }) */
const roomMembers = new Map();

function roomUsersList(roomId) {
  const m = roomMembers.get(roomId);
  if (!m) return [];
  return [...m.values()];
}

function addMember(roomId, socket, user) {
  if (!roomMembers.has(roomId)) roomMembers.set(roomId, new Map());
  roomMembers.get(roomId).set(socket.id, {
    socketId: socket.id,
    username: user.username,
    color: user.color || "#6c63ff",
  });
  return roomUsersList(roomId);
}

function removeMember(roomId, socketId) {
  const m = roomMembers.get(roomId);
  if (!m) return [];
  m.delete(socketId);
  if (m.size === 0) roomMembers.delete(roomId);
  return roomUsersList(roomId);
}

function pickSavedCodeAndLang(roomDoc, joinLang) {
  const lang = joinLang && typeof joinLang === "string" ? joinLang : "javascript";
  const codeObj = roomDoc?.code && typeof roomDoc.code === "object" ? roomDoc.code : {};
  if (codeObj[lang]) return { lang, code: codeObj[lang] };
  const keys = Object.keys(codeObj).filter((k) => codeObj[k]);
  if (keys.length) {
    const k = keys[0];
    return { lang: k, code: codeObj[k] };
  }
  return { lang, code: null };
}

const io = new Server(server, {
  cors: {
    origin: true,
    credentials: true
  }
});

function leaveSocketRoom(socket, roomId, username) {
  if (!roomId) return;
  const users = removeMember(roomId, socket.id);
  socket.to(roomId).emit("user_left", { username, users });
  io.to(roomId).emit("room_users", { users });
  socket.leave(roomId);
}

io.use(async (socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    if (!token) return next(new Error("Missing token"));
    const decoded = jwt.verify(token, JWT_SECRET);
    const user = await User.findById(decoded.id).select("-password");
    if (!user) return next(new Error("Invalid user"));
    socket.user = user;
    next();
  } catch (e) {
    next(new Error("Unauthorized"));
  }
});

io.on("connection", (socket) => {
  console.log("🟢 Connected:", socket.id);

  socket.on("join", async ({ roomId, lang: joinLang }) => {
    try {
      if (!roomId || typeof roomId !== "string") {
        return socket.emit("error", { message: "Invalid room" });
      }

      const rid = roomId.trim().toUpperCase();
      const prev = socket.data.roomId;
      if (prev && prev !== rid) {
        leaveSocketRoom(socket, prev, socket.user.username);
      }

      socket.join(rid);
      socket.data.roomId = rid;

      const roomDoc = await Room.findOne({ roomId: rid });
      const { lang: serverLang, code: serverCode } = pickSavedCodeAndLang(roomDoc, joinLang);

      const users = addMember(rid, socket, socket.user);

      socket.emit("joined", { users, code: serverCode, lang: serverLang });
      io.to(rid).emit("room_users", { users });
    } catch (err) {
      console.error("join error:", err.message);
      socket.emit("error", { message: "Could not join room" });
    }
  });

  socket.on("code_change", ({ roomId, lang, code }) => {
    const rid = typeof roomId === "string" ? roomId.trim().toUpperCase() : "";
    if (!rid || socket.data.roomId !== rid) return;
    socket.to(rid).emit("code_change", { lang, code });
  });

  socket.on("lang_change", ({ roomId, lang, code }) => {
    const rid = typeof roomId === "string" ? roomId.trim().toUpperCase() : "";
    if (!rid || socket.data.roomId !== rid) return;
    socket.to(rid).emit("lang_change", { lang, code });
  });

  socket.on("disconnect", () => {
    const roomId = socket.data.roomId;
    const username = socket.user?.username;
    if (roomId && username) {
      const users = removeMember(roomId, socket.id);
      socket.to(roomId).emit("user_left", { username, users });
      io.to(roomId).emit("room_users", { users });
    }
    console.log("🔴 Disconnected:", socket.id);
  });
});

/* =========================
   START SERVER
========================= */

server.listen(PORT, () => {
  console.log(`🚀 Server running on port ${PORT}`);
});

module.exports = app;
