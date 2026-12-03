/**
 * CodeSync AI Chatbot — Error-fixing assistant with Deep Agent UI
 *
 * Shows:
 *  • Floating toggle button (bottom-right)
 *  • Sliding chat panel
 *  • Per-message agent badge + intent tag
 *  • Thinking-trace accordion (shows LangGraph nodes)
 *  • Syntax-highlighted code snippets
 *  • Follow-up question chips
 *  • Confidence meter
 */

import { useState, useRef, useEffect, useCallback } from "react";
import { api } from "./api";

/* ─── Colour palette (matches the app's dark theme) ─────────────────────── */
const C = {
  bg:        "#0d0d14",
  panel:     "#12121e",
  border:    "#1e1e32",
  accent:    "#6c63ff",
  accent2:   "#2d5be3",
  green:     "#2ecc71",
  red:       "#e74c3c",
  yellow:    "#f1c40f",
  text:      "#e0e0ff",
  muted:     "#555577",
  codeBg:    "#1a1a2e",
  user:      "#4f46e5",
};

/* ─── Intent pill colours ───────────────────────────────────────────────── */
const intentColors = {
  debug:             { bg: "#3d1515", border: "#c0392b", label: "🐛 Debug"      },
  change_difficulty: { bg: "#2d2a10", border: "#f39c12", label: "🎚️ Difficulty" },
  hint:              { bg: "#1a2d1a", border: "#27ae60", label: "💡 Hint"       },
  clean_editor:      { bg: "#1a2a3a", border: "#2980b9", label: "🧹 Clean"      },
  suggest_question:  { bg: "#241a3a", border: "#8e44ad", label: "🎯 Question"   },
  general:           { bg: "#1e1e32", border: "#6c63ff", label: "🤖 General"    },
};

/* ─── Quick suggestions shown before first message ──────────────────────── */
const QUICK_PROMPTS = [
  "Debug the error in my code",
  "Suggest a question on array",
  "Change difficulty to medium",
  "Give me a hint for this problem",
  "Clean the code editor",
];

/* ─── Code block renderer ───────────────────────────────────────────────── */
function CodeBlock({ code, language }) {
  const [copied, setCopied] = useState(false);
  const copy = () => {
    navigator.clipboard.writeText(code).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    });
  };
  if (!code) return null;
  return (
    <div style={{
      position: "relative",
      marginTop: 10,
      borderRadius: 10,
      overflow: "hidden",
      border: `1px solid ${C.border}`,
    }}>
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "5px 12px",
        background: "#1a1a2e",
        borderBottom: `1px solid ${C.border}`,
      }}>
        <span style={{ color: C.muted, fontSize: 11, fontFamily: "'Fira Code', monospace" }}>
          {language || "code"}
        </span>
        <button
          onClick={copy}
          style={{
            background: "transparent", border: "none",
            color: copied ? C.green : C.muted,
            cursor: "pointer", fontSize: 11, fontFamily: "inherit",
          }}
        >
          {copied ? "✓ Copied" : "Copy"}
        </button>
      </div>
      <pre style={{
        margin: 0,
        padding: "12px 14px",
        background: C.codeBg,
        color: "#f8f8f2",
        fontSize: 12,
        fontFamily: "'Fira Code', monospace",
        overflowX: "auto",
        lineHeight: 1.6,
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
      }}>
        {code}
      </pre>
    </div>
  );
}

/* ─── Thinking trace accordion ──────────────────────────────────────────── */
function ThinkingTrace({ steps }) {
  const [open, setOpen] = useState(false);
  if (!steps || steps.length === 0) return null;
  return (
    <div style={{ marginTop: 8 }}>
      <button
        onClick={() => setOpen(o => !o)}
        style={{
          background: "transparent",
          border: `1px solid ${C.border}`,
          color: C.muted,
          padding: "4px 10px",
          borderRadius: 6,
          cursor: "pointer",
          fontSize: 11,
          fontFamily: "inherit",
          display: "flex",
          alignItems: "center",
          gap: 5,
        }}
      >
        {open ? "▾" : "▸"} Agent thinking ({steps.length} steps)
      </button>
      {open && (
        <div style={{
          marginTop: 6,
          padding: "10px 12px",
          background: "rgba(108,99,255,0.05)",
          border: `1px solid rgba(108,99,255,0.15)`,
          borderRadius: 8,
          fontSize: 11,
          fontFamily: "'Fira Code', monospace",
          color: "#8888aa",
          lineHeight: 1.8,
        }}>
          {steps.map((s, i) => (
            <div key={i} style={{ display: "flex", gap: 8, alignItems: "flex-start" }}>
              <span style={{ color: C.accent, opacity: 0.5, flexShrink: 0 }}>{i + 1}.</span>
              <span>{s}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── Confidence meter ──────────────────────────────────────────────────── */
function ConfidenceMeter({ value }) {
  const pct = Math.round((value || 0) * 100);
  const color = pct >= 85 ? C.green : pct >= 65 ? C.yellow : C.red;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 6 }}>
      <span style={{ color: C.muted, fontSize: 10 }}>Confidence</span>
      <div style={{ flex: 1, height: 4, background: C.border, borderRadius: 4, overflow: "hidden" }}>
        <div style={{ width: `${pct}%`, height: "100%", background: color, borderRadius: 4, transition: "width 0.6s ease" }} />
      </div>
      <span style={{ color, fontSize: 10, fontWeight: 700 }}>{pct}%</span>
    </div>
  );
}

/* ─── Markdown-lite renderer (bold, inline code, newlines) ──────────────── */
function RichText({ text }) {
  if (!text) return null;
  // Split by code fences first so we don't process code content
  const parts = text.split(/(```[\w]*\n[\s\S]*?```)/g);
  return (
    <div style={{ color: C.text, fontSize: 13, lineHeight: 1.75 }}>
      {parts.map((part, i) => {
        const fenceMatch = part.match(/^```([\w]*)\n([\s\S]*?)```$/);
        if (fenceMatch) {
          return <CodeBlock key={i} language={fenceMatch[1]} code={fenceMatch[2].trim()} />;
        }
        // Inline rendering for the text part
        return (
          <span key={i} style={{ display: "block" }}>
            {part.split("\n").map((line, j) => {
              const spans = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((seg, k) => {
                if (seg.startsWith("**") && seg.endsWith("**"))
                  return <strong key={k} style={{ color: "#fff" }}>{seg.slice(2, -2)}</strong>;
                if (seg.startsWith("`") && seg.endsWith("`"))
                  return (
                    <code key={k} style={{
                      background: "rgba(108,99,255,0.18)",
                      padding: "1px 5px", borderRadius: 4,
                      fontSize: 12, fontFamily: "'Fira Code', monospace",
                      color: "#c0b4ff",
                    }}>{seg.slice(1, -1)}</code>
                  );
                return seg;
              });
              return <span key={j} style={{ display: "block" }}>{spans}</span>;
            })}
          </span>
        );
      })}
    </div>
  );
}

/* ─── Single chat message bubble ────────────────────────────────────────── */
function Message({ msg }) {
  const isUser = msg.role === "user";

  if (isUser) {
    return (
      <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 14 }}>
        <div style={{
          maxWidth: "80%",
          background: `linear-gradient(135deg, ${C.user}, ${C.accent})`,
          color: "#fff",
          padding: "10px 14px",
          borderRadius: "16px 16px 4px 16px",
          fontSize: 13,
          lineHeight: 1.6,
          boxShadow: "0 2px 12px rgba(108,99,255,0.3)",
        }}>
          {msg.content}
        </div>
      </div>
    );
  }

  // Assistant message
  const reply = msg.reply || {};
  const ic = intentColors[reply.intent] || intentColors.general;

  return (
    <div style={{ marginBottom: 18 }}>
      {/* Agent header */}
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <div style={{
          width: 28, height: 28, borderRadius: "50%",
          background: `linear-gradient(135deg, ${C.accent}, ${C.accent2})`,
          display: "flex", alignItems: "center", justifyContent: "center",
          fontSize: 14, flexShrink: 0,
        }}>🤖</div>
        <div>
          <div style={{ color: "#fff", fontSize: 12, fontWeight: 700 }}>
            {reply.agent || "CodeSync AI"}
          </div>
          {reply.intent && (
            <span style={{
              fontSize: 10, fontWeight: 700,
              padding: "1px 7px", borderRadius: 10,
              background: ic.bg, border: `1px solid ${ic.border}`,
              color: ic.border,
            }}>
              {ic.label}
            </span>
          )}
        </div>
        {msg.loading && (
          <span style={{ color: C.muted, fontSize: 11, marginLeft: "auto" }}>
            thinking…
          </span>
        )}
      </div>

      {/* Answer body */}
      <div style={{
        background: C.panel,
        border: `1px solid ${C.border}`,
        borderRadius: "4px 16px 16px 16px",
        padding: "12px 14px",
      }}>
        {msg.loading ? (
          <TypingDots />
        ) : (
          <>
            <RichText text={reply.answer || msg.content} />

            {reply.codeSnippet && (
              <CodeBlock code={reply.codeSnippet} language={reply.intent === "explain" ? "" : "code"} />
            )}

            {reply.confidence != null && <ConfidenceMeter value={reply.confidence} />}

            <ThinkingTrace steps={reply.thinking} />

            {/* Suggestions */}
            {reply.suggestions?.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <div style={{ color: C.muted, fontSize: 10, fontWeight: 700, marginBottom: 5, textTransform: "uppercase", letterSpacing: 0.8 }}>
                  💡 Tips
                </div>
                {reply.suggestions.map((s, i) => (
                  <div key={i} style={{ color: "#8888aa", fontSize: 11, lineHeight: 1.6, paddingLeft: 8, borderLeft: `2px solid ${C.border}`, marginBottom: 3 }}>
                    {s}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Follow-up chips */}
      {!msg.loading && reply.followUpQuestions?.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
          {reply.followUpQuestions.map((q, i) => (
            <button
              key={i}
              onClick={() => msg.onFollowUp && msg.onFollowUp(q)}
              style={{
                background: "rgba(108,99,255,0.08)",
                border: `1px solid rgba(108,99,255,0.25)`,
                color: "#9999cc",
                padding: "4px 10px",
                borderRadius: 20,
                cursor: "pointer",
                fontSize: 11,
                fontFamily: "inherit",
                transition: "all 0.15s",
              }}
              onMouseEnter={e => { e.currentTarget.style.borderColor = C.accent; e.currentTarget.style.color = C.text; }}
              onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(108,99,255,0.25)"; e.currentTarget.style.color = "#9999cc"; }}
            >
              {q}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

function TypingDots() {
  return (
    <div style={{ display: "flex", gap: 5, padding: "4px 0", alignItems: "center" }}>
      {[0, 1, 2].map(i => (
        <div key={i} style={{
          width: 7, height: 7, borderRadius: "50%",
          background: C.accent,
          animation: `bounce 1.2s ease-in-out ${i * 0.2}s infinite`,
        }} />
      ))}
      <style>{`@keyframes bounce { 0%,100%{opacity:.3;transform:translateY(0)} 50%{opacity:1;transform:translateY(-4px)} }`}</style>
    </div>
  );
}

/* ─── Main ChatBot component ─────────────────────────────────────────────── */
export default function ChatBot({
  code = "",
  language = "javascript",
  errorText = "",
  problemSlug = "",
  onOpenProblem,
  onCleanEditor,
}) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [hasError, setHasError] = useState(false);
  const bottomRef = useRef(null);
  const inputRef = useRef(null);
  const historyRef = useRef([]);

  // Auto-scroll
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  // If there's an error, pulse the button to draw attention
  useEffect(() => {
    if (errorText) setHasError(true);
  }, [errorText]);

  // Focus input when panel opens
  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 150);
  }, [open]);

  const sendMessage = useCallback(async (text) => {
    const msg = text || input.trim();
    if (!msg || loading) return;
    setLoading(true);
    setInput("");
    setHasError(false);

    // Add user message
    const userMsg = { role: "user", content: msg, id: Date.now() };
    const loadingMsg = {
      role: "assistant",
      content: "",
      reply: {},
      loading: true,
      id: Date.now() + 1,
    };

    setMessages(prev => [...prev, userMsg, loadingMsg]);

    // Build history for context (last 10 turns)
    const history = historyRef.current.slice(-10);

    try {
      const reply = await api.aiChat({
        message: msg,
        code,
        language,
        errorText,
        problemSlug,
        history,
      });

      // Update history
      historyRef.current.push({ role: "user", content: msg });
      historyRef.current.push({ role: "assistant", content: reply.answer || "" });

      // Execute any UI action returned by the Python LangGraph agent
      if (reply.uiAction?.type === "open_problem" && reply.uiAction.slug) {
        onOpenProblem?.(reply.uiAction.slug);
      } else if (reply.uiAction?.type === "clean_editor") {
        onCleanEditor?.();
      }

      setMessages(prev =>
        prev.map(m =>
          m.id === loadingMsg.id
            ? { ...m, loading: false, reply, onFollowUp: (q) => sendMessage(q) }
            : m
        )
      );
    } catch (err) {
      setMessages(prev =>
        prev.map(m =>
          m.id === loadingMsg.id
            ? {
                ...m, loading: false,
                reply: {
                  agent: "CodeSync AI",
                  answer: `❌ ${err.message || "Failed to reach the AI agent. Make sure your GROQ_API_KEY is set in the backend .env."}`,
                  intent: "general",
                  confidence: 0,
                  thinking: [],
                  suggestions: ["Check that the backend & Python LangGraph servers are running", "Verify GROQ_API_KEY is set in codesync-backend/.env"],
                  followUpQuestions: [],
                }
              }
            : m
        )
      );
    } finally {
      setLoading(false);
    }
  }, [input, loading, code, language, errorText, problemSlug, onOpenProblem, onCleanEditor]);

  const clearChat = () => {
    setMessages([]);
    historyRef.current = [];
  };

  /* ── Error auto-prompt ──────────────────────────────────────────────────── */
  const handleAutoErrorFix = useCallback(() => {
    if (!errorText) return;
    sendMessage(`Please fix this error:\n${errorText}`);
  }, [errorText, sendMessage]);

  const panelW = 400;

  return (
    <>
      {/* ── Global styles ── */}
      <style>{`
        @keyframes pulseRing {
          0%  { box-shadow: 0 0 0 0 rgba(108,99,255,0.6); }
          70% { box-shadow: 0 0 0 10px rgba(108,99,255,0); }
          100%{ box-shadow: 0 0 0 0 rgba(108,99,255,0); }
        }
        @keyframes slideInPanel {
          from { opacity: 0; transform: translateX(30px); }
          to   { opacity: 1; transform: translateX(0); }
        }
        @keyframes fadeInMsg {
          from { opacity: 0; transform: translateY(8px); }
          to   { opacity: 1; transform: translateY(0); }
        }
        .chat-msg { animation: fadeInMsg 0.25s ease; }
        .chat-panel { animation: slideInPanel 0.25s cubic-bezier(0.4,0,0.2,1); }
      `}</style>

      {/* ── Floating toggle button ── */}
      <button
        onClick={() => setOpen(o => !o)}
        title="Open AI Assistant"
        style={{
          position: "fixed",
          bottom: 24,
          right: 24,
          width: 54,
          height: 54,
          borderRadius: "50%",
          background: `linear-gradient(135deg, ${C.accent}, ${C.accent2})`,
          border: "none",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 22,
          boxShadow: "0 4px 20px rgba(108,99,255,0.5)",
          zIndex: 9000,
          animation: hasError ? "pulseRing 1.5s ease-in-out 3" : "none",
          transition: "transform 0.2s ease",
        }}
        onMouseEnter={e => { e.currentTarget.style.transform = "scale(1.1)"; }}
        onMouseLeave={e => { e.currentTarget.style.transform = "scale(1)"; }}
      >
        {open ? "✕" : "🤖"}
        {hasError && !open && (
          <span style={{
            position: "absolute", top: 2, right: 2,
            width: 12, height: 12, borderRadius: "50%",
            background: C.red, border: "2px solid #0d0d14",
          }} />
        )}
      </button>

      {/* ── Chat panel ── */}
      {open && (
        <div
          className="chat-panel"
          style={{
            position: "fixed",
            bottom: 90,
            right: 24,
            width: panelW,
            height: "calc(100vh - 120px)",
            maxHeight: 680,
            background: C.bg,
            border: `1px solid ${C.border}`,
            borderRadius: 20,
            display: "flex",
            flexDirection: "column",
            boxShadow: "0 24px 64px rgba(0,0,0,0.6)",
            zIndex: 8999,
            overflow: "hidden",
          }}
        >
          {/* Header */}
          <div style={{
            padding: "14px 16px",
            borderBottom: `1px solid ${C.border}`,
            display: "flex",
            alignItems: "center",
            gap: 10,
            flexShrink: 0,
          }}>
            <div style={{
              width: 36, height: 36, borderRadius: "50%",
              background: `linear-gradient(135deg, ${C.accent}, ${C.accent2})`,
              display: "flex", alignItems: "center", justifyContent: "center",
              fontSize: 18,
            }}>🤖</div>
            <div style={{ flex: 1 }}>
              <div style={{ color: "#fff", fontWeight: 700, fontSize: 14 }}>CodeSync AI</div>
              <div style={{ color: C.muted, fontSize: 11 }}>Deep Agent · LangGraph Pipeline</div>
            </div>
            <div style={{ display: "flex", gap: 6 }}>
              {messages.length > 0 && (
                <button onClick={clearChat} title="Clear chat" style={iconBtn}>🗑</button>
              )}
              <button onClick={() => setOpen(false)} title="Close" style={iconBtn}>✕</button>
            </div>
          </div>

          {/* Context strip */}
          <div style={{
            padding: "6px 14px",
            borderBottom: `1px solid ${C.border}`,
            display: "flex",
            gap: 6,
            flexWrap: "wrap",
            flexShrink: 0,
            background: "rgba(108,99,255,0.03)",
          }}>
            {language && (
              <span style={contextPill}>{language}</span>
            )}
            {problemSlug && (
              <span style={{ ...contextPill, background: "rgba(46,204,113,0.1)", borderColor: "rgba(46,204,113,0.3)", color: "#2ecc71" }}>
                📋 {problemSlug}
              </span>
            )}
            {errorText && (
              <button
                onClick={handleAutoErrorFix}
                style={{ ...contextPill, background: "rgba(231,76,60,0.12)", borderColor: "rgba(231,76,60,0.35)", color: "#e74c3c", cursor: "pointer" }}
              >
                ⚠️ Fix error
              </button>
            )}
          </div>

          {/* Messages area */}
          <div style={{ flex: 1, overflowY: "auto", padding: "14px 14px 0", scrollbarWidth: "thin", scrollbarColor: `${C.border} transparent` }}>

            {/* Welcome / quick prompts */}
            {messages.length === 0 && (
              <div style={{ textAlign: "center", paddingTop: 20 }}>
                <div style={{ fontSize: 36, marginBottom: 10 }}>🤖</div>
                <div style={{ color: "#fff", fontWeight: 700, fontSize: 15, marginBottom: 6 }}>
                  CodeSync AI Assistant
                </div>
                <div style={{ color: C.muted, fontSize: 12, marginBottom: 20, lineHeight: 1.6 }}>
                  Powered by a LangGraph deep-agent pipeline.<br />
                  Ask me to fix errors, explain code, or give hints.
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 7 }}>
                  {QUICK_PROMPTS.map((p, i) => (
                    <button
                      key={i}
                      onClick={() => sendMessage(p)}
                      style={{
                        background: "rgba(108,99,255,0.07)",
                        border: `1px solid rgba(108,99,255,0.2)`,
                        color: "#9999cc",
                        padding: "8px 14px",
                        borderRadius: 10,
                        cursor: "pointer",
                        fontSize: 12,
                        fontFamily: "inherit",
                        textAlign: "left",
                        transition: "all 0.15s",
                      }}
                      onMouseEnter={e => { e.currentTarget.style.borderColor = C.accent; e.currentTarget.style.color = C.text; }}
                      onMouseLeave={e => { e.currentTarget.style.borderColor = "rgba(108,99,255,0.2)"; e.currentTarget.style.color = "#9999cc"; }}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Chat messages */}
            {messages.map(msg => (
              <div key={msg.id} className="chat-msg">
                <Message msg={msg} />
              </div>
            ))}

            <div ref={bottomRef} style={{ height: 1 }} />
          </div>

          {/* Input bar */}
          <div style={{
            padding: "10px 14px",
            borderTop: `1px solid ${C.border}`,
            flexShrink: 0,
          }}>
            <div style={{
              display: "flex",
              gap: 8,
              alignItems: "flex-end",
              background: C.panel,
              border: `1px solid ${C.border}`,
              borderRadius: 14,
              padding: "8px 10px",
            }}>
              <textarea
                ref={inputRef}
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    sendMessage();
                  }
                }}
                placeholder="Ask about errors, code, hints… (Enter to send)"
                rows={1}
                style={{
                  flex: 1,
                  background: "transparent",
                  border: "none",
                  outline: "none",
                  color: C.text,
                  fontSize: 13,
                  fontFamily: "inherit",
                  resize: "none",
                  lineHeight: 1.5,
                  maxHeight: 100,
                  overflowY: "auto",
                }}
                onInput={e => {
                  e.target.style.height = "auto";
                  e.target.style.height = Math.min(e.target.scrollHeight, 100) + "px";
                }}
              />
              <button
                onClick={() => sendMessage()}
                disabled={!input.trim() || loading}
                style={{
                  width: 32, height: 32,
                  borderRadius: "50%",
                  background: !input.trim() || loading
                    ? "rgba(108,99,255,0.2)"
                    : `linear-gradient(135deg, ${C.accent}, ${C.accent2})`,
                  border: "none",
                  cursor: !input.trim() || loading ? "not-allowed" : "pointer",
                  color: "#fff",
                  fontSize: 14,
                  display: "flex", alignItems: "center", justifyContent: "center",
                  flexShrink: 0,
                  transition: "all 0.2s",
                }}
              >
                ↑
              </button>
            </div>
            <div style={{ color: C.muted, fontSize: 10, textAlign: "center", marginTop: 5 }}>
              Shift+Enter for newline · Python LangGraph + Groq
            </div>
          </div>
        </div>
      )}
    </>
  );
}

/* ─── Shared micro-styles ───────────────────────────────────────────────── */
const iconBtn = {
  background: "transparent",
  border: `1px solid ${C.border}`,
  color: C.muted,
  width: 28, height: 28,
  borderRadius: 8,
  cursor: "pointer",
  display: "flex", alignItems: "center", justifyContent: "center",
  fontSize: 12,
  fontFamily: "inherit",
};

const contextPill = {
  fontSize: 10,
  fontWeight: 700,
  padding: "2px 8px",
  borderRadius: 20,
  background: "rgba(108,99,255,0.1)",
  border: "1px solid rgba(108,99,255,0.25)",
  color: "#9999cc",
  fontFamily: "inherit",
  letterSpacing: 0.5,
};
