"""FastAPI entrypoint for the CodeSync Python LangGraph AI Agent."""

from __future__ import annotations

import os
from typing import Any

import uvicorn
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

from graph import run_agent

app = FastAPI(title="CodeSync LangGraph AI Agent", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class ChatRequest(BaseModel):
    userMessage: str = Field(..., min_length=1)
    userId: str = "guest"
    language: str = "javascript"
    problemFaced: str = ""
    code: str = ""
    problemSlug: str = ""
    history: list[dict[str, str]] = Field(default_factory=list)
    availableProblems: list[dict[str, Any]] = Field(default_factory=list)
    solvedSlugs: list[str] = Field(default_factory=list)


@app.get("/health")
def health() -> dict[str, str]:
    return {"status": "ok", "engine": "python-langgraph"}


@app.post("/chat")
def chat(req: ChatRequest) -> dict[str, Any]:
    try:
        return run_agent(req.model_dump())
    except RuntimeError as exc:
        raise HTTPException(status_code=503, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"LangGraph agent error: {exc}") from exc


if __name__ == "__main__":
    port = int(os.getenv("AI_AGENT_PORT", "8000"))
    uvicorn.run("main:app", host="127.0.0.1", port=port, reload=False)
