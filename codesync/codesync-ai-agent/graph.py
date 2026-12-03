"""
CodeSync AI — Real Python LangGraph StateGraph Deep-Agent Pipeline

Graph:
  START
    │
    ▼
  [intent_node]  ──(classifies intent + extracts topic / targetDifficulty)
    │
    ├── "debug"             ──▶ [debug_node]
    ├── "change_difficulty" ──▶ [change_difficulty_node]
    ├── "hint"              ──▶ [hint_node]
    ├── "clean_editor"      ──▶ [clean_editor_node]
    ├── "suggest_question"  ──▶ [suggest_question_node]
    └── "general"           ──▶ [general_node]
    │
    ▼
  [format_node]
    │
    ▼
  END
"""

from __future__ import annotations

import json
import operator
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Annotated, Any, TypedDict

from dotenv import load_dotenv
from langchain_core.messages import HumanMessage, SystemMessage
from langchain_core.tools import tool
from langchain_groq import ChatGroq
from langgraph.graph import END, START, StateGraph

# Load .env from codesync-ai-agent/.env or fallback to codesync-backend/.env
_HERE = Path(__file__).resolve().parent
load_dotenv(_HERE / ".env")
load_dotenv(_HERE.parent / "codesync-backend" / ".env")

FALLBACK_MODELS = ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"]
_preferred_model_idx = 0


def call_llm(system_prompt: str, user_prompt: str) -> str:
    """Invoke Groq via langchain_groq with sticky fallback on rate-limit/503."""
    global _preferred_model_idx
    api_key = os.getenv("GROQ_API_KEY")
    if not api_key or api_key == "your_groq_api_key_here":
        raise RuntimeError("GROQ_API_KEY is not configured in .env")

    last_err: Exception | None = None
    for offset in range(len(FALLBACK_MODELS)):
        idx = (_preferred_model_idx + offset) % len(FALLBACK_MODELS)
        model_name = FALLBACK_MODELS[idx]
        try:
            llm = ChatGroq(
                model=model_name,
                api_key=api_key,
                temperature=0.2,
            )
            resp = llm.invoke([
                SystemMessage(content=system_prompt),
                HumanMessage(content=user_prompt),
            ])
            _preferred_model_idx = idx
            content = resp.content
            if isinstance(content, list):
                content = "".join(
                    part.get("text", "") if isinstance(part, dict) else str(part)
                    for part in content
                )
            return str(content).strip()
        except Exception as exc:
            last_err = exc
            msg = str(exc)
            if any(k in msg for k in ("503", "429", "404", "Service Unavailable", "rate_limit", "not found", "model_not_found")):
                continue
            raise
    if last_err:
        raise last_err
    raise RuntimeError("No Groq model available")


# ─── StateGraph Definition ────────────────────────────────────────────────────

class AgentState(TypedDict, total=False):
    # Core requested state fields
    userMessage: str
    userId: str
    language: str
    intent: str
    problemFaced: str

    # Additional pipeline context & output fields
    code: str
    problemSlug: str
    history: list[dict[str, str]]
    availableProblems: list[dict[str, Any]]
    solvedSlugs: list[str]
    targetDifficulty: str
    topic: str
    uiAction: dict[str, Any] | None

    agentName: str
    thinking: Annotated[list[str], operator.add]
    answer: str
    codeSnippet: str
    confidence: float
    suggestions: list[str]
    followUpQuestions: list[str]
    finalReply: dict[str, Any]


# ─── Helper Utilities ─────────────────────────────────────────────────────────

def _extract_code_block(text: str, lang: str) -> str:
    tag_re = re.compile(rf"```{re.escape(lang)}\s*\n([\s\S]*?)```", re.IGNORECASE)
    any_re = re.compile(r"```[\w]*\s*\n([\s\S]*?)```")
    match = tag_re.search(text) or any_re.search(text)
    return match.group(1).strip() if match else ""


def _format_history(history: list[dict[str, str]]) -> str:
    if not history:
        return ""
    lines = []
    for item in history[-6:]:
        role = "User" if item.get("role") == "user" else "Assistant"
        lines.append(f"{role}: {item.get('content', '')}")
    return "Conversation history:\n" + "\n".join(lines)


# ─── LangChain Tools ──────────────────────────────────────────────────────────

@tool
def clean_code_editor_tool(language: str) -> dict[str, Any]:
    """Clean/reset the user's active code editor and emit a UI action."""
    return {
        "uiAction": {"type": "clean_editor", "language": language},
        "message": f"Cleared the {language} code editor for you.",
    }


@tool
def change_question_difficulty_tool(
    target_difficulty: str,
    current_slug: str,
    available_problems_json: str,
    solved_slugs_json: str,
) -> dict[str, Any]:
    """Select a problem matching the requested difficulty (easy, medium, hard)."""
    problems: list[dict[str, Any]] = json.loads(available_problems_json or "[]")
    solved: set[str] = set(json.loads(solved_slugs_json or "[]"))
    diff = (target_difficulty or "").strip().lower()
    if diff not in ("easy", "medium", "hard"):
        diff = "medium"

    candidates = [p for p in problems if str(p.get("difficulty", "")).lower() == diff]
    # Prefer unsolved & not the current slug
    unsolved = [p for p in candidates if p.get("slug") != current_slug and p.get("slug") not in solved]
    pool = unsolved or [p for p in candidates if p.get("slug") != current_slug] or candidates

    if not pool:
        return {"found": False, "difficulty": diff}

    chosen = pool[0]
    return {
        "found": True,
        "slug": chosen.get("slug"),
        "title": chosen.get("title"),
        "difficulty": chosen.get("difficulty"),
        "tags": chosen.get("tags", []),
        "uiAction": {
            "type": "open_problem",
            "slug": chosen.get("slug"),
            "title": chosen.get("title"),
            "difficulty": chosen.get("difficulty"),
        },
    }


@tool
def suggest_question_by_topic_tool(
    topic: str,
    current_slug: str,
    available_problems_json: str,
    solved_slugs_json: str,
) -> dict[str, Any]:
    """Find a coding problem matching a requested topic/knowledge area (e.g. array, string, math)."""
    problems: list[dict[str, Any]] = json.loads(available_problems_json or "[]")
    solved: set[str] = set(json.loads(solved_slugs_json or "[]"))
    q = (topic or "").strip().lower()

    def score(prob: dict[str, Any]) -> int:
        s = 0
        tags = [str(t).lower() for t in (prob.get("tags") or [])]
        title = str(prob.get("title", "")).lower()
        slug = str(prob.get("slug", "")).lower()
        if q:
            if any(q in t or t in q for t in tags):
                s += 10
            if q in title or q in slug:
                s += 6
        if prob.get("slug") not in solved:
            s += 3
        if prob.get("slug") != current_slug:
            s += 1
        return s

    if not problems:
        return {"found": False}

    ranked = sorted(problems, key=score, reverse=True)
    best = ranked[0]
    if q and score(best) < 6:
        # No direct topic match; still indicate best fallback or not found
        return {
            "found": True,
            "exactMatch": False,
            "slug": best.get("slug"),
            "title": best.get("title"),
            "difficulty": best.get("difficulty"),
            "tags": best.get("tags", []),
            "uiAction": {
                "type": "open_problem",
                "slug": best.get("slug"),
                "title": best.get("title"),
                "difficulty": best.get("difficulty"),
            },
        }

    return {
        "found": True,
        "exactMatch": True,
        "slug": best.get("slug"),
        "title": best.get("title"),
        "difficulty": best.get("difficulty"),
        "tags": best.get("tags", []),
        "uiAction": {
            "type": "open_problem",
            "slug": best.get("slug"),
            "title": best.get("title"),
            "difficulty": best.get("difficulty"),
        },
    }


@tool
def debug_code_tool(language: str, code: str, problem_faced: str, user_message: str) -> str:
    """Analyze buggy code and runtime/compile errors and return a structured fix."""
    sys = f"""You are an expert debugging agent for a collaborative code editor.
The user (language: {language}) has an error or bug. Follow this exact structure:

1. **Identify** — State the error type and exact line(s).
2. **Root Cause** — Explain WHY this error happens.
3. **Fix** — Provide the corrected code in a ```{language} code block with minimal changes.
4. **Explanation** — 2 sentences on what changed and why.
5. **Prevention** — 1 practical tip to avoid this bug in the future."""

    ctx = "\n\n".join(
        p for p in [
            f"Code ({language}):\n```{language}\n{code}\n```" if code else "",
            f"Problem faced / error output:\n{problem_faced}" if problem_faced else "",
            f"User message: {user_message}",
        ] if p
    )
    return call_llm(sys, ctx)


@tool
def socratic_hint_tool(language: str, code: str, problem_slug: str, problem_faced: str, user_message: str) -> str:
    """Give a Socratic hint without spoiling the full solution."""
    sys = """You are a Socratic coding tutor. Give a HINT — never the complete solution.
Rules:
- Do NOT write the full solution code.
- Point toward the right data structure, invariant, or edge case.
- End with one guiding question."""

    ctx = "\n\n".join(
        p for p in [
            f"Problem slug: {problem_slug}" if problem_slug else "",
            f"Current code ({language}):\n```{language}\n{code}\n```" if code else "",
            f"Error / blocker: {problem_faced}" if problem_faced else "",
            f"User message: {user_message}",
        ] if p
    )
    return call_llm(sys, ctx)


# ─── Graph Nodes ──────────────────────────────────────────────────────────────

VALID_INTENTS = {
    "debug",
    "change_difficulty",
    "hint",
    "clean_editor",
    "suggest_question",
    "general",
}


def intent_node(state: AgentState) -> dict[str, Any]:
    """1st Node: Classify userMessage into an intent and extract topic/difficulty."""
    msg = state.get("userMessage", "")
    problem_faced = state.get("problemFaced", "")

    sys = """You are the router/intent classifier for a coding assistant.
Classify the user's request into EXACTLY ONE intent:
- "debug": user wants to debug code, fix an error, or troubleshoot failing output
- "change_difficulty": user wants to switch/change question difficulty (easy, medium, or hard)
- "hint": user is asking for a hint or clue without the full solution
- "clean_editor": user wants to clean, clear, wipe, or reset the code editor
- "suggest_question": user wants a coding question suggested by topic/knowledge (e.g. "suggest a question on array")
- "general": any other coding question or explanation

Return ONLY valid JSON (no markdown fences):
{
  "intent": "<one of the 6 labels>",
  "targetDifficulty": "<easy|medium|hard or empty string>",
  "topic": "<topic keyword like array, string, math, tree, dp, etc. or empty string>"
}"""

    user_ctx = f"User message: {msg}"
    if problem_faced:
        user_ctx += f"\nError context: {problem_faced}"

    intent = "general"
    target_difficulty = ""
    topic = ""

    try:
        raw = call_llm(sys, user_ctx)
        cleaned = re.sub(r"```[a-z]*\n?|```", "", raw).strip()
        parsed = json.loads(cleaned)
        cand = str(parsed.get("intent", "general")).strip().lower()
        if cand in VALID_INTENTS:
            intent = cand
        target_difficulty = str(parsed.get("targetDifficulty", "")).strip().lower()
        topic = str(parsed.get("topic", "")).strip().lower()
    except Exception:
        low = msg.lower()
        if any(w in low for w in ("clean", "clear", "reset", "wipe")) and "editor" in low or low.strip() in ("clean editor", "clear editor", "clean code"):
            intent = "clean_editor"
        elif any(w in low for w in ("difficulty", "easier", "harder", "easy question", "medium question", "hard question")):
            intent = "change_difficulty"
        elif any(w in low for w in ("suggest", "recommend", "give me a question", "practice")) and any(w in low for w in ("question", "problem", "array", "string", "tree", "dp", "math", "graph")):
            intent = "suggest_question"
        elif any(w in low for w in ("hint", "clue", "nudge")):
            intent = "hint"
        elif problem_faced or any(w in low for w in ("debug", "fix", "error", "bug", "crash", "exception", "wrong", "fail")):
            intent = "debug"

    return {
        "intent": intent,
        "targetDifficulty": target_difficulty,
        "topic": topic,
        "thinking": [
            f"IntentNode (LangGraph): classified intent='{intent}' for userId={state.get('userId', 'guest')}",
        ],
    }


def route_by_intent(state: AgentState) -> str:
    intent = state.get("intent", "general")
    return {
        "debug": "debug_node",
        "change_difficulty": "change_difficulty_node",
        "hint": "hint_node",
        "clean_editor": "clean_editor_node",
        "suggest_question": "suggest_question_node",
        "general": "general_node",
    }.get(intent, "general_node")


def debug_node(state: AgentState) -> dict[str, Any]:
    lang = state.get("language") or "javascript"
    code = state.get("code") or ""
    problem_faced = state.get("problemFaced") or ""
    msg = state.get("userMessage") or ""

    answer = debug_code_tool.invoke({
        "language": lang,
        "code": code,
        "problem_faced": problem_faced,
        "user_message": msg,
    })
    snippet = _extract_code_block(answer, lang)

    return {
        "agentName": "Debug Agent (LangGraph)",
        "answer": answer,
        "codeSnippet": snippet,
        "uiAction": None,
        "confidence": 0.93,
        "thinking": [
            "DebugNode: invoked debug_code_tool",
            f"DebugNode: traced {lang} code ({len(code.splitlines())} lines)",
        ],
        "suggestions": [
            "Run with sample input to verify the fix",
            "Check edge cases like empty input or negative values",
        ],
        "followUpQuestions": [
            "Explain why this error happened",
            "Can you optimize this code?",
        ],
    }


def change_difficulty_node(state: AgentState) -> dict[str, Any]:
    target_diff = state.get("targetDifficulty") or ""
    msg = (state.get("userMessage") or "").lower()
    if target_diff not in ("easy", "medium", "hard"):
        for d in ("easy", "medium", "hard"):
            if d in msg:
                target_diff = d
                break
        else:
            target_diff = "medium"

    res = change_question_difficulty_tool.invoke({
        "target_difficulty": target_diff,
        "current_slug": state.get("problemSlug") or "",
        "available_problems_json": json.dumps(state.get("availableProblems") or []),
        "solved_slugs_json": json.dumps(state.get("solvedSlugs") or []),
    })

    if not res.get("found"):
        return {
            "agentName": "Difficulty Switcher Agent",
            "answer": f"I couldn't find a **{target_diff}** problem in the current library.",
            "uiAction": None,
            "confidence": 0.6,
            "thinking": [f"ChangeDifficultyNode: no problem found for difficulty='{target_diff}'"],
            "suggestions": ["Try requesting easy, medium, or hard"],
            "followUpQuestions": ["Suggest an easy question", "Suggest a medium question"],
        }

    return {
        "agentName": "Difficulty Switcher Agent",
        "answer": f"Switched difficulty to **{res['difficulty'].upper()}** and opening **{res['title']}** (`{res['slug']}`).",
        "uiAction": res.get("uiAction"),
        "confidence": 0.96,
        "thinking": [
            f"ChangeDifficultyNode: invoked change_question_difficulty_tool(difficulty='{target_diff}')",
            f"ChangeDifficultyNode: selected '{res['slug']}' -> emitting open_problem UI action",
        ],
        "suggestions": [f"Tags: {', '.join(res.get('tags') or []) or 'general'}"],
        "followUpQuestions": ["Give me a hint for this problem"],
    }


def hint_node(state: AgentState) -> dict[str, Any]:
    lang = state.get("language") or "javascript"
    answer = socratic_hint_tool.invoke({
        "language": lang,
        "code": state.get("code") or "",
        "problem_slug": state.get("problemSlug") or "",
        "problem_faced": state.get("problemFaced") or "",
        "user_message": state.get("userMessage") or "",
    })

    return {
        "agentName": "Hint Agent (Socratic)",
        "answer": answer,
        "codeSnippet": "",
        "uiAction": None,
        "confidence": 0.90,
        "thinking": ["HintNode: invoked socratic_hint_tool (no full solution spoilers)"],
        "suggestions": ["Test your idea on the smallest example first"],
        "followUpQuestions": ["Give me one more hint", "Debug my current attempt"],
    }


def clean_editor_node(state: AgentState) -> dict[str, Any]:
    lang = state.get("language") or "javascript"
    res = clean_code_editor_tool.invoke({"language": lang})

    return {
        "agentName": "Editor Cleaner Agent",
        "answer": f"🧹 {res['message']}",
        "codeSnippet": "",
        "uiAction": res.get("uiAction"),
        "confidence": 0.99,
        "thinking": [
            f"CleanEditorNode: invoked clean_code_editor_tool(language='{lang}')",
            "CleanEditorNode: emitting clean_editor UI action",
        ],
        "suggestions": ["Start fresh or ask me to suggest a practice problem"],
        "followUpQuestions": ["Suggest a question on array"],
    }


def suggest_question_node(state: AgentState) -> dict[str, Any]:
    topic = state.get("topic") or ""
    if not topic:
        # fallback simple extraction
        words = re.findall(r"[a-zA-Z]+", (state.get("userMessage") or "").lower())
        stop = {"suggest", "recommend", "give", "me", "a", "an", "the", "question", "problem", "on", "about", "for", "practice", "to", "solve"}
        topic = next((w for w in words if w not in stop), "")

    res = suggest_question_by_topic_tool.invoke({
        "topic": topic,
        "current_slug": state.get("problemSlug") or "",
        "available_problems_json": json.dumps(state.get("availableProblems") or []),
        "solved_slugs_json": json.dumps(state.get("solvedSlugs") or []),
    })

    if not res.get("found"):
        return {
            "agentName": "Question Recommender Agent",
            "answer": "No problems are currently loaded in the library to recommend.",
            "uiAction": None,
            "confidence": 0.5,
            "thinking": ["SuggestQuestionNode: availableProblems list was empty"],
            "suggestions": [],
            "followUpQuestions": [],
        }

    match_note = (
        f"matched topic **{topic}**"
        if res.get("exactMatch") and topic
        else "picked the best available problem for you"
    )
    return {
        "agentName": "Question Recommender Agent",
        "answer": f"Opening **{res['title']}** (`{res['difficulty']}`) — {match_note}.",
        "uiAction": res.get("uiAction"),
        "confidence": 0.95,
        "thinking": [
            f"SuggestQuestionNode: invoked suggest_question_by_topic_tool(topic='{topic}')",
            f"SuggestQuestionNode: opening '{res['slug']}' directly via open_problem UI action",
        ],
        "suggestions": [f"Tags: {', '.join(res.get('tags') or [])}"],
        "followUpQuestions": ["Give me a hint for this problem", "Change difficulty to medium"],
    }


def general_node(state: AgentState) -> dict[str, Any]:
    lang = state.get("language") or "javascript"
    code = state.get("code") or ""
    hist = _format_history(state.get("history") or [])

    sys = f"""You are CodeSync AI, a concise coding assistant inside a collaborative code editor (language: {lang}).
Answer clearly and use markdown code blocks with the language tag when showing code."""

    ctx = "\n\n".join(
        p for p in [
            hist,
            f"Current code ({lang}):\n```{lang}\n{code}\n```" if code else "",
            f"User: {state.get('userMessage', '')}",
        ] if p
    )
    answer = call_llm(sys, ctx)
    snippet = _extract_code_block(answer, lang)

    return {
        "agentName": "General Coding Agent",
        "answer": answer,
        "codeSnippet": snippet,
        "uiAction": None,
        "confidence": 0.87,
        "thinking": ["GeneralNode: handled general coding query"],
        "suggestions": [],
        "followUpQuestions": ["Debug my code", "Suggest a question on array"],
    }


def format_node(state: AgentState) -> dict[str, Any]:
    return {
        "finalReply": {
            "agent": state.get("agentName", "CodeSync AI (LangGraph)"),
            "intent": state.get("intent", "general"),
            "thinking": state.get("thinking", []),
            "answer": state.get("answer", ""),
            "codeSnippet": state.get("codeSnippet") or None,
            "uiAction": state.get("uiAction") or None,
            "confidence": state.get("confidence", 0.9),
            "suggestions": state.get("suggestions", []),
            "followUpQuestions": state.get("followUpQuestions", []),
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
    }


# ─── Compile LangGraph StateGraph ─────────────────────────────────────────────

def build_graph():
    builder = StateGraph(AgentState)

    builder.add_node("intent_node", intent_node)
    builder.add_node("debug_node", debug_node)
    builder.add_node("change_difficulty_node", change_difficulty_node)
    builder.add_node("hint_node", hint_node)
    builder.add_node("clean_editor_node", clean_editor_node)
    builder.add_node("suggest_question_node", suggest_question_node)
    builder.add_node("general_node", general_node)
    builder.add_node("format_node", format_node)

    builder.add_edge(START, "intent_node")
    builder.add_conditional_edges(
        "intent_node",
        route_by_intent,
        {
            "debug_node": "debug_node",
            "change_difficulty_node": "change_difficulty_node",
            "hint_node": "hint_node",
            "clean_editor_node": "clean_editor_node",
            "suggest_question_node": "suggest_question_node",
            "general_node": "general_node",
        },
    )

    for specialist in (
        "debug_node",
        "change_difficulty_node",
        "hint_node",
        "clean_editor_node",
        "suggest_question_node",
        "general_node",
    ):
        builder.add_edge(specialist, "format_node")

    builder.add_edge("format_node", END)
    return builder.compile()


_GRAPH = build_graph()


def run_agent(payload: dict[str, Any]) -> dict[str, Any]:
    result = _GRAPH.invoke({
        "userMessage": payload.get("userMessage", ""),
        "userId": str(payload.get("userId", "guest")),
        "language": payload.get("language", "javascript"),
        "problemFaced": payload.get("problemFaced", ""),
        "code": payload.get("code", ""),
        "problemSlug": payload.get("problemSlug", ""),
        "history": payload.get("history", []),
        "availableProblems": payload.get("availableProblems", []),
        "solvedSlugs": payload.get("solvedSlugs", []),
        "thinking": [],
    })
    return result["finalReply"]
