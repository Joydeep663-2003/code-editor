import { useState, useEffect, useRef, useCallback } from "react";
import { api } from "./api";
import { runLocal as runCodeLocally } from "./runner";
import ChatBot from "./ChatBot";

const T = {
  bg: "#282a36",
  line: "#44475a",
  text: "#f8f8f2",
  keyword: "#ff79c6",
  string: "#f1fa8c",
  comment: "#6272a4",
  number: "#bd93f9",
  func: "#50fa7b",
  accent: "#bd93f9",
  border: "#44475a",
};

const KW_JS = [
  "const", "let", "var", "function", "return", "if", "else", "for", "while",
  "class", "new", "this", "async", "await", "try", "catch", "true", "false",
  "null", "undefined", "break", "continue", "switch", "case", "default",
];

const KW_PY = [
  "def", "class", "if", "elif", "else", "for", "while", "in", "not", "and", "or", "return",
  "import", "from", "as", "with", "try", "except", "finally", "pass", "break", "continue",
  "True", "False", "None", "lambda", "yield", "async", "await", "print", "range", "len",
  "int", "float", "str", "input",
];

/** Judge + editor languages */
export const PROBLEM_LANGS = [
  { id: "javascript", label: "JavaScript" },
  { id: "typescript", label: "TypeScript" },
  { id: "python", label: "Python 3" },
];

function escapeHtml(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function highlightJs(code) {
  if (!code) return "";
  let h = escapeHtml(code);
  return h
    .replace(/(\/\/[^\n]*)/g, `<span style="color:${T.comment}">$1</span>`)
    .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)/g, `<span style="color:${T.string}">$1</span>`)
    .replace(/\b(-?\d+\.?\d*)\b/g, `<span style="color:${T.number}">$1</span>`)
    .replace(new RegExp(`\\b(${KW_JS.join("|")})\\b`, "g"), `<span style="color:${T.keyword}">$1</span>`)
    .replace(/\b([a-zA-Z_$][\w$]*)\s*(?=\()/g, `<span style="color:${T.func}">$1</span>`);
}

function highlightPython(code) {
  if (!code) return "";
  let h = escapeHtml(code);
  return h
    .replace(/(#.*$)/gm, `<span style="color:${T.comment}">$1</span>`)
    .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g, `<span style="color:${T.string}">$1</span>`)
    .replace(/\b(-?\d+\.?\d*)\b/g, `<span style="color:${T.number}">$1</span>`)
    .replace(new RegExp(`\\b(${KW_PY.join("|")})\\b`, "g"), `<span style="color:${T.keyword}">$1</span>`)
    .replace(/\b([a-zA-Z_][\w_]*)\s*(?=\()/g, `<span style="color:${T.func}">$1</span>`);
}

function highlightForLang(code, lang) {
  const l = (lang || "javascript").toLowerCase();
  if (l === "python") return highlightPython(code);
  return highlightJs(code);
}

function pickStarter(problem, langId) {
  const sc = problem?.starterCode || {};
  if (sc[langId]) return sc[langId];
  if (sc.javascript) return sc.javascript;
  if (langId === "python") {
    return `# Python 3 — input() reads each line of stdin\nn = int(input())\nprint(n)\n`;
  }
  if (langId === "typescript") {
    return `// TypeScript — types are stripped for the judge (same as JS)\nconst n: number = parseInt(input(), 10);\nconsole.log(n);\n`;
  }
  return `// JavaScript\nconst n = parseInt(input(), 10);\nconsole.log(n);\n`;
}

function DescLine({ line }) {
  const parts = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return (
    <span>
      {parts.map((b, j) => {
        if (b.startsWith("**") && b.endsWith("**"))
          return <strong key={j} style={{ color: "#e0e0ff" }}>{b.slice(2, -2)}</strong>;
        if (b.startsWith("`") && b.endsWith("`"))
          return (
            <code key={j} style={{ background: "rgba(108,99,255,0.15)", padding: "1px 6px", borderRadius: 4, fontSize: 12 }}>
              {b.slice(1, -1)}
            </code>
          );
        return <span key={j}>{b}</span>;
      })}
    </span>
  );
}

function StdinModal({ onSubmit, onCancel }) {
  const [value, setValue] = useState("");
  const taRef = useRef(null);
  useEffect(() => {
    taRef.current?.focus();
  }, []);
  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.75)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 2000,
      }}
    >
      <div
        style={{
          background: "#12121e",
          border: "1px solid #2a2a4a",
          borderRadius: 16,
          padding: 24,
          width: 460,
        }}
      >
        <h3 style={{ color: "#e0e0ff", fontSize: 15, marginBottom: 12 }}>Custom stdin (try your solution)</h3>
        <textarea
          ref={taRef}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={"One line per input() call..."}
          style={{
            width: "100%",
            height: 120,
            background: "#1a1a2e",
            border: "1px solid #2a2a4a",
            color: "#e0e0ff",
            padding: 12,
            borderRadius: 10,
            fontFamily: "'Fira Code',monospace",
            fontSize: 13,
          }}
        />
        <div style={{ display: "flex", gap: 10, justifyContent: "flex-end", marginTop: 14 }}>
          <button type="button" onClick={onCancel} style={btnGhost}>Cancel</button>
          <button type="button" onClick={() => onSubmit(value)} style={btnPrimary}>
            Run
          </button>
        </div>
      </div>
    </div>
  );
}

const btnGhost = {
  background: "transparent",
  border: "1px solid #333",
  color: "#888",
  padding: "8px 16px",
  borderRadius: 8,
  cursor: "pointer",
  fontFamily: "inherit",
};

const btnPrimary = {
  background: "linear-gradient(135deg,#6c63ff,#2d5be3)",
  color: "#fff",
  border: "none",
  padding: "8px 18px",
  borderRadius: 8,
  cursor: "pointer",
  fontWeight: 700,
  fontFamily: "inherit",
};

const kbdStyle = {
  background: "#2a2a3a",
  padding: "2px 8px",
  borderRadius: 4,
  fontSize: 12,
  color: "#ccc",
};

const diffColors = {
  easy: "#2ecc71",
  medium: "#f1c40f",
  hard: "#e74c3c",
};

/** Problem library — embedded in lobby */
export function ProblemsSection({ onSelectProblem }) {
  const [problems, setProblems] = useState([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [hintDismissed, setHintDismissed] = useState(false);

  useEffect(() => {
    setLoadError("");
    api
      .listProblems()
      .then((d) => setProblems(d.problems || []))
      .catch((e) => {
        setProblems([]);
        setLoadError(e.message || "Could not load problems");
      })
      .finally(() => setLoading(false));
  }, []);

  const filtered = problems.filter(
    (p) => filter === "all" || p.difficulty === filter
  );

  return (
    <div style={{ marginBottom: 36 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 16, flexWrap: "wrap", gap: 12 }}>
        <div>
          <p style={{ color: "#666", fontSize: 11, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", marginBottom: 6 }}>
            Competitive library
          </p>
          <h3 style={{ color: "#fff", fontSize: 22, fontWeight: 700, margin: 0 }}>Practice & timed challenges</h3>
          <p style={{ color: "#555", fontSize: 13, marginTop: 6 }}>
            Static tasks · server-side judge · session timer · focus mode
          </p>
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          {["all", "easy", "medium", "hard"].map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              style={{
                ...btnGhost,
                borderColor: filter === f ? "#6c63ff" : "#333",
                color: filter === f ? "#6c63ff" : "#666",
                textTransform: "capitalize",
                fontSize: 12,
              }}
            >
              {f}
            </button>
          ))}
        </div>
      </div>

      {loading && (
        <p style={{ color: "#444", fontSize: 14 }}>Loading problems…</p>
      )}

      {loadError && (
        <div
          style={{
            background: "rgba(255,71,87,0.12)",
            border: "1px solid rgba(255,71,87,0.35)",
            color: "#ff8a8a",
            padding: "12px 14px",
            borderRadius: 10,
            fontSize: 13,
            marginBottom: 14,
            lineHeight: 1.5,
          }}
        >
          <strong>Could not load problems.</strong> {loadError}
          <div style={{ color: "#aa6666", fontSize: 12, marginTop: 8 }}>
            Is the backend running on port 5000? If the frontend uses a custom API URL, set{" "}
            <code style={{ color: "#ccc" }}>REACT_APP_BACKEND_URL</code> in your env.
          </div>
        </div>
      )}

      {!loading && !loadError && problems.length === 0 && (
        <div
          style={{
            background: "rgba(108,99,255,0.08)",
            border: "1px solid rgba(108,99,255,0.25)",
            color: "#aaa",
            padding: "14px 16px",
            borderRadius: 12,
            fontSize: 13,
            marginBottom: 14,
            lineHeight: 1.6,
          }}
        >
          <strong style={{ color: "#ccc" }}>No problems in the database yet.</strong>
          <p style={{ margin: "8px 0 0", color: "#777" }}>
            Problems are stored in MongoDB in a collection named <code style={{ color: "#9d9" }}>problems</code> (not{" "}
            <code>questions</code>). Start the backend once so it can seed, or run{" "}
            <code style={{ color: "#9d9" }}>npm run seed</code> inside <code style={{ color: "#9d9" }}>codesync-backend</code>.
          </p>
          <p style={{ margin: "10px 0 0", color: "#666", fontSize: 12 }}>
            <strong style={{ color: "#888" }}>Compass vs your app:</strong> if <code>.env</code> uses MongoDB Atlas (
            <code>mongodb+srv://…</code>) but Compass is connected only to <code>localhost:27017</code>, you are looking at
            two different databases — connect Compass with the same URI as <code>MONGODB_URI</code>, or point{" "}
            <code>MONGODB_URI</code> at local and run <code>npm run seed</code> there.
          </p>
        </div>
      )}

      {!hintDismissed && !loadError && problems.length > 0 && (
        <button
          type="button"
          onClick={() => setHintDismissed(true)}
          style={{
            width: "100%",
            textAlign: "left",
            background: "rgba(255,255,255,0.03)",
            border: "1px solid rgba(255,255,255,0.06)",
            color: "#555",
            fontSize: 11,
            padding: "8px 12px",
            borderRadius: 8,
            cursor: "pointer",
            marginBottom: 12,
            fontFamily: "inherit",
          }}
        >
          Tip: DB name is <code>codesync</code>, collection <code>problems</code> — dismiss
        </button>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 12 }}>
        {filtered.map((p) => (
          <button
            key={p.slug}
            type="button"
            onClick={() => onSelectProblem(p.slug)}
            style={{
              textAlign: "left",
              background: "rgba(255,255,255,0.04)",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 14,
              padding: "16px 18px",
              cursor: "pointer",
              transition: "all 0.2s",
              fontFamily: "inherit",
            }}
            onMouseEnter={(e) => {
              e.currentTarget.style.borderColor = "rgba(108,99,255,0.4)";
              e.currentTarget.style.background = "rgba(108,99,255,0.08)";
            }}
            onMouseLeave={(e) => {
              e.currentTarget.style.borderColor = "rgba(255,255,255,0.08)";
              e.currentTarget.style.background = "rgba(255,255,255,0.04)";
            }}
          >
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
              <span style={{ color: diffColors[p.difficulty] || "#888", fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>
                {p.difficulty}
              </span>
              {p.solved && (
                <span style={{ color: "#2ecc71", fontSize: 11, fontWeight: 700 }}>✓ Solved</span>
              )}
            </div>
            <div style={{ color: "#e0e0ff", fontSize: 15, fontWeight: 700, marginBottom: 8 }}>{p.title}</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {(p.tags || []).slice(0, 3).map((t) => (
                <span key={t} style={{ fontSize: 10, color: "#555", background: "rgba(255,255,255,0.06)", padding: "2px 8px", borderRadius: 6 }}>
                  {t}
                </span>
              ))}
            </div>
            <div style={{ color: "#333", fontSize: 11, marginTop: 10 }}>⏱ {p.timeLimitMinutes || 30} min suggested</div>
          </button>
        ))}
      </div>
    </div>
  );
}

let toastFn = () => {};
export function registerProblemToast(fn) {
  toastFn = fn;
}

export function ProblemSolvePage({ slug, onBack, onOpenProblem }) {
  const [problem, setProblem] = useState(null);
  const [lang, setLang] = useState(() => localStorage.getItem("codesync_problem_lang") || "javascript");
  const [code, setCode] = useState("");
  const [output, setOutput] = useState(null);
  const [running, setRunning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [showStdin, setShowStdin] = useState(false);
  const [focusMode, setFocusMode] = useState(false);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [celebrate, setCelebrate] = useState(false);
  const [lastResult, setLastResult] = useState(null);
  const [resultTab, setResultTab] = useState("console");

  const sessionStart = useRef(Date.now());
  const [elapsedSec, setElapsedSec] = useState(0);
  const [pulse, setPulse] = useState(0);
  const textareaRef = useRef(null);
  const codeRef = useRef("");

  const load = useCallback(() => {
    api
      .getProblem(slug)
      .then((d) => {
        setProblem(d.problem);
      })
      .catch((e) => toastFn(e.message, "error"));
  }, [slug]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!problem) return;
    const next = pickStarter(problem, lang);
    setCode(next);
    codeRef.current = next;
  }, [problem, lang]);

  useEffect(() => {
    const id = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - sessionStart.current) / 1000));
    }, 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const onKey = (e) => {
      const tag = e.target?.tagName;
      if (e.key === "?" && tag !== "TEXTAREA" && tag !== "INPUT") {
        e.preventDefault();
        setShowShortcuts((v) => !v);
      }
      setPulse((p) => Math.min(100, p + 4));
    };
    window.addEventListener("keydown", onKey);
    const fade = setInterval(() => setPulse((p) => Math.max(0, p - 3)), 120);
    return () => {
      window.removeEventListener("keydown", onKey);
      clearInterval(fade);
    };
  }, []);

  const limitSec = (problem?.timeLimitMinutes || 30) * 60;
  const remaining = Math.max(0, limitSec - elapsedSec);
  const urgent = remaining > 0 && remaining <= 120;
  const overLimit = elapsedSec > limitSec;

  const fmt = (s) => {
    const m = Math.floor(s / 60);
    const sec = s % 60;
    return `${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`;
  };

  const runLocal = (stdin) => {
    setShowStdin(false);
    setRunning(true);
    setTimeout(() => {
      const r = runCodeLocally(lang, codeRef.current, stdin);
      setOutput(r);
      setResultTab("console");
      setRunning(false);
      toastFn(r.error ? r.error : "Ran locally", r.error ? "error" : "success");
    }, 120);
  };

  const changeLang = (next) => {
    setLang(next);
    localStorage.setItem("codesync_problem_lang", next);
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setLastResult(null);
    try {
      const sessionElapsedMs = Date.now() - sessionStart.current;
      const data = await api.submitProblem(slug, {
        code: codeRef.current,
        language: lang,
        sessionElapsedMs,
      });
      setLastResult(data);
      setResultTab("submission");
      if (data.status === "accepted") {
        toastFn("All tests passed!", "success");
        setCelebrate(true);
        setTimeout(() => setCelebrate(false), 2800);
      } else if (data.status === "wrong_answer") {
        toastFn(data.message || "Wrong answer", "error");
      } else {
        toastFn(data.message || "Error", "error");
      }
    } catch (e) {
      toastFn(e.message, "error");
    }
    setSubmitting(false);
  };

  const onCode = (e) => {
    const v = e.target.value;
    setCode(v);
    codeRef.current = v;
  };

  const onKeyDown = (e) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = textareaRef.current;
      const s = ta.selectionStart;
      const en = ta.selectionEnd;
      const nc = codeRef.current.substring(0, s) + "  " + codeRef.current.substring(en);
      setCode(nc);
      codeRef.current = nc;
      setTimeout(() => {
        ta.selectionStart = ta.selectionEnd = s + 2;
      }, 0);
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
      e.preventDefault();
      setShowStdin(true);
    }
    if ((e.ctrlKey || e.metaKey) && e.key === "s") {
      e.preventDefault();
      handleSubmit();
    }
  };

  const lineNums = code.split("\n").map((_, i) => i + 1);
  const hl = highlightForLang(code, lang);
  const fontSize = 14;

  if (!problem) {
    return (
      <div style={{ minHeight: "100vh", background: "#0d0d14", display: "flex", alignItems: "center", justifyContent: "center", color: "#6c63ff" }}>
        Loading…
      </div>
    );
  }

  return (
    <div
      style={{
        height: "100vh",
        background: focusMode ? "#08080c" : "#0d0d14",
        display: "flex",
        flexDirection: "column",
        fontFamily: "'Space Grotesk',sans-serif",
        overflow: "hidden",
        transition: "background 0.4s",
      }}
    >
      {showStdin && <StdinModal onSubmit={runLocal} onCancel={() => setShowStdin(false)} />}

      {celebrate && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 3000,
            pointerEvents: "none",
            background: "radial-gradient(circle at 50% 40%, rgba(46,204,113,0.25), transparent 55%)",
            animation: "fadeOut 2.8s ease forwards",
          }}
        />
      )}

      {showShortcuts && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 2500,
            background: "rgba(0,0,0,0.75)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
          onClick={() => setShowShortcuts(false)}
        >
          <div
            style={{ background: "#151520", border: "1px solid #2a2a4a", borderRadius: 16, padding: 28, maxWidth: 400 }}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 style={{ color: "#fff", marginBottom: 16 }}>Shortcuts</h3>
            <ul style={{ color: "#aaa", fontSize: 14, lineHeight: 2, listStyle: "none", padding: 0 }}>
              <li><kbd style={kbdStyle}>Ctrl</kbd> + <kbd style={kbdStyle}>Enter</kbd> — Run with stdin</li>
              <li><kbd style={kbdStyle}>Ctrl</kbd> + <kbd style={kbdStyle}>S</kbd> — Submit to judge</li>
              <li><kbd style={kbdStyle}>Tab</kbd> — Insert 2 spaces</li>
              <li>Press <kbd style={kbdStyle}>?</kbd> outside the editor — Toggle this panel</li>
            </ul>
            <button type="button" onClick={() => setShowShortcuts(false)} style={{ ...btnPrimary, marginTop: 16 }}>
              Got it
            </button>
          </div>
        </div>
      )}

      <style>{`
        @keyframes fadeOut { 0% { opacity: 1; } 100% { opacity: 0; } }
        @import url('https://fonts.googleapis.com/css2?family=Fira+Code:wght@400;600&family=Space+Grotesk:wght@400;600;700&display=swap');
      `}</style>

      <header
        style={{
          flexShrink: 0,
          padding: "10px 16px",
          borderBottom: "1px solid #1a1a2a",
          display: "flex",
          alignItems: "center",
          gap: 12,
          flexWrap: "wrap",
        }}
      >
        <button type="button" onClick={onBack} style={btnGhost}>
          ← Back
        </button>
        <span style={{ color: "#fff", fontWeight: 700, fontSize: 15 }}>{problem.title}</span>
        <span style={{ color: diffColors[problem.difficulty], fontSize: 11, fontWeight: 700, textTransform: "uppercase" }}>
          {problem.difficulty}
        </span>

        <div style={{ flex: 1 }} />

        {/* Session timer + suggested limit ring */}
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <div
            title="Session elapsed"
            style={{
              width: 44,
              height: 44,
              borderRadius: "50%",
              border: `3px solid ${urgent ? "#e74c3c" : "#2a2a4a"}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 10,
              fontWeight: 700,
              color: urgent ? "#e74c3c" : "#888",
              background: `conic-gradient(#6c63ff ${Math.min(100, (elapsedSec / limitSec) * 100)}%, #1a1a2a 0)`,
            }}
          >
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: "50%",
                background: "#0d0d14",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 9,
              }}
            >
              {fmt(elapsedSec).slice(0, 5)}
            </div>
          </div>
          <div>
            <div style={{ color: "#888", fontSize: 11 }}>Session</div>
            <div style={{ color: overLimit ? "#e74c3c" : "#ccc", fontSize: 13, fontFamily: "'Fira Code',monospace" }}>
              {fmt(elapsedSec)} elapsed
            </div>
            <div style={{ color: "#444", fontSize: 10 }}>
              Suggested cap {problem.timeLimitMinutes}m · {overLimit ? "over" : fmt(remaining)} left
            </div>
          </div>
        </div>

        {/* Typing pulse — unique feedback */}
        <div style={{ width: 120 }}>
          <div style={{ color: "#444", fontSize: 10, marginBottom: 4 }}>Focus pulse</div>
          <div style={{ height: 6, background: "#1a1a2a", borderRadius: 4, overflow: "hidden" }}>
            <div
              style={{
                height: "100%",
                width: `${pulse}%`,
                background: "linear-gradient(90deg,#6c63ff,#2ecc71)",
                borderRadius: 4,
                transition: "width 0.08s ease",
              }}
            />
          </div>
        </div>

        <label style={{ color: "#666", fontSize: 12, display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
          <input type="checkbox" checked={focusMode} onChange={(e) => setFocusMode(e.target.checked)} />
          Focus
        </label>

        <button type="button" style={{ ...btnGhost, color: "#555", fontSize: 12 }} onClick={() => setShowShortcuts(true)}>
          ?
        </button>
      </header>

      <div style={{ flex: 1, display: "flex", overflow: "hidden" }}>
        <div
          style={{
            flex: "0 0 42%",
            maxWidth: 520,
            borderRight: "1px solid #1a1a2a",
            overflow: "auto",
            padding: 20,
            background: focusMode ? "#0a0a0f" : "#0a0a12",
          }}
        >
          <p style={{ color: "#444", fontSize: 11, fontWeight: 700, letterSpacing: 1, textTransform: "uppercase", marginBottom: 12 }}>
            Statement
          </p>
          <div style={{ color: "#bbb", fontSize: 14, lineHeight: 1.65, marginBottom: 20 }}>
            {problem.description.split("\n").map((line, i) => (
              <p key={i} style={{ margin: "0 0 8px" }}>
                <DescLine line={line} />
              </p>
            ))}
          </div>
          {problem.constraints?.length > 0 && (
            <>
              <p style={{ color: "#444", fontSize: 11, fontWeight: 700, marginBottom: 8 }}>Constraints</p>
              <ul style={{ color: "#777", fontSize: 13, paddingLeft: 18, marginBottom: 20 }}>
                {problem.constraints.map((c, i) => (
                  <li key={i} style={{ marginBottom: 4 }}>{c}</li>
                ))}
              </ul>
            </>
          )}
          <p style={{ color: "#444", fontSize: 11, fontWeight: 700, marginBottom: 8 }}>Examples</p>
          {problem.examples.map((ex, i) => (
            <div
              key={i}
              style={{
                background: "rgba(108,99,255,0.06)",
                border: "1px solid rgba(108,99,255,0.15)",
                borderRadius: 10,
                padding: 12,
                marginBottom: 10,
                fontSize: 12,
                fontFamily: "'Fira Code',monospace",
              }}
            >
              <div style={{ color: "#6272a4", marginBottom: 6 }}>In</div>
              <pre style={{ color: "#e0e0ff", margin: 0, whiteSpace: "pre-wrap" }}>{ex.input}</pre>
              <div style={{ color: "#6272a4", margin: "8px 0 6px" }}>Out</div>
              <pre style={{ color: "#50fa7b", margin: 0, whiteSpace: "pre-wrap" }}>{ex.output}</pre>
              {ex.explanation && <p style={{ color: "#555", marginTop: 8, fontFamily: "'Space Grotesk',sans-serif" }}>{ex.explanation}</p>}
            </div>
          ))}
        </div>

        <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
          <div style={{ padding: "8px 16px", borderBottom: "1px solid #1a1a2a", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <label style={{ color: "#888", fontSize: 11, display: "flex", alignItems: "center", gap: 8 }}>
              Language
              <select
                value={lang}
                onChange={(e) => changeLang(e.target.value)}
                style={{
                  background: "#1a1a2e",
                  border: "1px solid #2a2a4a",
                  color: "#e0e0ff",
                  padding: "6px 10px",
                  borderRadius: 8,
                  fontSize: 12,
                  fontFamily: "'Fira Code',monospace",
                  cursor: "pointer",
                  minWidth: 140,
                }}
              >
                {PROBLEM_LANGS.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>
            <span style={{ color: "#444", fontSize: 11 }}>
              stdin via <code style={{ color: "#666" }}>input()</code> · Run = local preview · Submit = server judge
            </span>
            <div style={{ flex: 1 }} />
            <button type="button" style={{ ...btnGhost, fontSize: 12 }} onClick={() => setShowStdin(true)} disabled={running}>
              ▶ Run (stdin)
            </button>
            <button type="button" style={{ ...btnPrimary, fontSize: 12, opacity: submitting ? 0.7 : 1 }} onClick={handleSubmit} disabled={submitting}>
              {submitting ? "…" : "Submit"}
            </button>
          </div>

          <div style={{ flex: 1, position: "relative", background: T.bg, overflow: "auto" }}>
            <div style={{ display: "flex", minHeight: "100%" }}>
              <div
                style={{
                  flexShrink: 0,
                  padding: "14px 0",
                  borderRight: `1px solid ${T.border}`,
                  color: T.comment,
                  fontSize: fontSize - 1,
                  fontFamily: "'Fira Code',monospace",
                  opacity: 0.45,
                  userSelect: "none",
                }}
              >
                {lineNums.map((n) => (
                  <div key={n} style={{ lineHeight: 1.6, padding: "0 12px", textAlign: "right" }}>
                    {n}
                  </div>
                ))}
              </div>
              <div style={{ flex: 1, position: "relative", minWidth: 0 }}>
                <pre
                  style={{
                    position: "absolute",
                    inset: 0,
                    padding: "14px 16px",
                    margin: 0,
                    fontSize,
                    lineHeight: 1.6,
                    fontFamily: "'Fira Code',monospace",
                    color: T.text,
                    pointerEvents: "none",
                    whiteSpace: "pre",
                    overflow: "hidden",
                  }}
                  dangerouslySetInnerHTML={{ __html: hl + "\n" }}
                />
                <textarea
                  ref={textareaRef}
                  value={code}
                  onChange={onCode}
                  onKeyDown={onKeyDown}
                  spellCheck={false}
                  style={{
                    position: "absolute",
                    inset: 0,
                    width: "100%",
                    height: "100%",
                    padding: "14px 16px",
                    fontSize,
                    lineHeight: 1.6,
                    fontFamily: "'Fira Code',monospace",
                    color: "transparent",
                    background: "transparent",
                    border: "none",
                    outline: "none",
                    resize: "none",
                    caretColor: T.accent,
                    whiteSpace: "pre",
                    zIndex: 1,
                  }}
                />
              </div>
            </div>
          </div>

          <div style={{ height: 190, borderTop: "1px solid #1a1a2a", background: "#080810", display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 12px", borderBottom: "1px solid #141422", background: "#0b0b14" }}>
              {[
                { id: "submission", label: "Test Result" },
                { id: "console", label: "Console" },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setResultTab(t.id)}
                  style={{
                    background: resultTab === t.id ? "rgba(108,99,255,0.14)" : "transparent",
                    border: "none",
                    borderBottom: resultTab === t.id ? "2px solid #6c63ff" : "2px solid transparent",
                    color: resultTab === t.id ? "#e0e0ff" : "#666",
                    padding: "4px 12px",
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: "pointer",
                    fontFamily: "inherit",
                    borderRadius: "6px 6px 0 0",
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div style={{ flex: 1, padding: "12px 16px", overflow: "auto" }}>
              {resultTab === "console" && (
                output?.error ? (
                  <div style={{ background: "rgba(255,71,87,0.08)", border: "1px solid rgba(255,71,87,0.25)", borderRadius: 8, padding: "10px 12px" }}>
                    <div style={{ color: "#ff6b6b", fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Runtime / Compile Error</div>
                    <pre style={{ color: "#ff8a8a", margin: 0, fontSize: 12, fontFamily: "'Fira Code',monospace", whiteSpace: "pre-wrap" }}>{output.error}</pre>
                  </div>
                ) : output?.output ? (
                  <pre style={{ color: "#a0ffa0", margin: 0, fontSize: 12, fontFamily: "'Fira Code',monospace", whiteSpace: "pre-wrap" }}>{output.output}</pre>
                ) : (
                  <div style={{ color: "#444", fontSize: 12 }}>Run your code locally to see stdout here.</div>
                )
              )}

              {resultTab === "submission" && !lastResult && (
                <div style={{ color: "#444", fontSize: 12 }}>Click Submit to run all judge test cases.</div>
              )}

              {resultTab === "submission" && lastResult && (() => {
                const isAccepted = lastResult.status === "accepted";
                const statusLabel = isAccepted
                  ? "Accepted"
                  : lastResult.status === "wrong_answer"
                  ? "Wrong Answer"
                  : "Runtime Error";
                const statusColor = isAccepted ? "#2ecc71" : "#ff4757";
                const total = lastResult.totalTests || 0;
                const passed = lastResult.passedTests || 0;

                return (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                      <span style={{ color: statusColor, fontSize: 17, fontWeight: 700 }}>
                        {isAccepted ? "✓" : "✕"} {statusLabel}
                      </span>
                      <span style={{ color: "#888", fontSize: 12 }}>
                        {passed} / {total} testcases passed
                      </span>
                      {lastResult.judgeTimeMs != null && (
                        <span style={{
                          background: "rgba(255,255,255,0.05)",
                          border: "1px solid #1e1e32",
                          color: "#bbb",
                          fontSize: 11,
                          padding: "2px 10px",
                          borderRadius: 20,
                          fontFamily: "'Fira Code',monospace",
                        }}>
                          Runtime: {lastResult.judgeTimeMs} ms
                        </span>
                      )}
                    </div>

                    {total > 0 && (
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {Array.from({ length: total }, (_, idx) => {
                          const casePassed = idx < passed;
                          const caseFailed = !isAccepted && idx === (lastResult.firstFailIndex ?? passed);
                          return (
                            <span
                              key={idx}
                              style={{
                                fontSize: 11,
                                fontWeight: 600,
                                padding: "3px 10px",
                                borderRadius: 6,
                                background: casePassed
                                  ? "rgba(46,204,113,0.12)"
                                  : caseFailed
                                  ? "rgba(255,71,87,0.12)"
                                  : "rgba(255,255,255,0.04)",
                                border: `1px solid ${
                                  casePassed
                                    ? "rgba(46,204,113,0.35)"
                                    : caseFailed
                                    ? "rgba(255,71,87,0.35)"
                                    : "#1e1e32"
                                }`,
                                color: casePassed ? "#2ecc71" : caseFailed ? "#ff6b6b" : "#555",
                              }}
                            >
                              {casePassed ? "✓" : caseFailed ? "✕" : "•"} Case {idx + 1}
                            </span>
                          );
                        })}
                      </div>
                    )}

                    {!isAccepted && lastResult.message && (
                      <div style={{
                        background: "rgba(255,71,87,0.08)",
                        border: "1px solid rgba(255,71,87,0.25)",
                        borderRadius: 8,
                        padding: "8px 12px",
                        color: "#ff8a8a",
                        fontSize: 12,
                        fontFamily: "'Fira Code',monospace",
                        whiteSpace: "pre-wrap",
                      }}>
                        {lastResult.message}
                      </div>
                    )}
                  </div>
                );
              })()}
            </div>
          </div>
        </div>
      </div>

      <ChatBot
        code={code}
        language={lang}
        errorText={output?.error || (lastResult?.status && lastResult.status !== "accepted" ? lastResult.message : "") || ""}
        problemSlug={slug}
        onOpenProblem={onOpenProblem}
        onCleanEditor={() => {
          setCode("");
          codeRef.current = "";
          setOutput(null);
        }}
      />
    </div>
  );
}
