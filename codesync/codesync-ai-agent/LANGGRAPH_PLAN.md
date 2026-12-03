# LangGraph Deep-Agent Plan (Python)

## 1. Overview
The AI assistant runs as a dedicated **Python FastAPI + LangGraph** microservice (`codesync-ai-agent/`) on port `8000`.  
The Node/Express backend (`codesync-backend/server.js`) forwards `POST /api/ai/chat` requests to `http://127.0.0.1:8000/chat` along with the user's code, error output, language, and live problem catalog.

---

## 2. `StateGraph` Definition (`AgentState`)
```python
class AgentState(TypedDict):
    # Required core fields
    userMessage: str
    userId: str
    language: str
    intent: str           # debug | change_difficulty | hint | clean_editor | suggest_question | general
    problemFaced: str     # error output / runtime or compile issue

    # Context & tool/output fields
    code: str
    problemSlug: str
    history: list[dict]
    availableProblems: list[dict]
    solvedSlugs: list[str]
    targetDifficulty: str
    topic: str
    uiAction: dict | None
    agentName: str
    thinking: Annotated[list[str], operator.add]
    answer: str
    codeSnippet: str
    confidence: float
    suggestions: list[str]
    followUpQuestions: list[str]
    finalReply: dict
```

---

## 3. Graph Topology

```
START
  │
  ▼
[intent_node]  ──(classifies userMessage into one of 6 intents + extracts topic/difficulty)
  │
  ├── intent == "debug"             ──▶ [debug_node]             (Debug & Error-Fix Tool)
  ├── intent == "change_difficulty" ──▶ [change_difficulty_node] (Difficulty Switcher Tool)
  ├── intent == "hint"              ──▶ [hint_node]              (Socratic Hint Tool)
  ├── intent == "clean_editor"      ──▶ [clean_editor_node]      (Clean Code Editor Tool)
  ├── intent == "suggest_question"  ──▶ [suggest_question_node]  (Topic Question Recommender Tool)
  └── intent == "general"           ──▶ [general_node]           (General Coding Q&A)
  │
  ▼
[format_node]  ──(builds unified JSON response + uiAction for frontend)
  │
  ▼
END
```

---

## 4. Node & Tool Responsibilities

| Node | Tool / Action | Output & Side Effect |
|------|---------------|----------------------|
| `intent_node` | LLM intent classifier + parameter extractor | Sets `intent`, `targetDifficulty`, `topic`, appends thinking trace |
| `debug_node` | `debug_code_tool` | Traces `problemFaced` + `code` in `language`, returns root cause, minimal fix (`codeSnippet`), and prevention tip |
| `change_difficulty_node` | `change_question_difficulty_tool` | Picks a problem from `availableProblems` matching `targetDifficulty` (`easy`/`medium`/`hard`), emits `uiAction: { type: "open_problem", slug, title, difficulty }` |
| `hint_node` | `socratic_hint_tool` | Gives a non-spoiler hint based on `problemSlug`, `code`, and `problemFaced` |
| `clean_editor_node` | `clean_code_editor_tool` | Emits `uiAction: { type: "clean_editor" }` so the frontend resets/clears the active editor |
| `suggest_question_node` | `suggest_question_by_topic_tool` | Matches `topic` (e.g. `array`, `string`, `math`, `dp`, etc.) and user's `solvedSlugs` to recommend an unsolved problem and emits `uiAction: { type: "open_problem", slug, title, difficulty }` so the frontend opens it directly |
| `general_node` | General LLM response | Handles general coding questions |
| `format_node` | Response assembler | Packages `finalReply` for Express & React `ChatBot.jsx` |

---

## 5. Frontend `uiAction` Contract
- `{"type": "open_problem", "slug": "<slug>", "title": "<title>", "difficulty": "<diff>"}` → Frontend navigates directly to `ProblemSolvePage` for that problem.
- `{"type": "clean_editor"}` → Frontend clears/resets the active code editor.
