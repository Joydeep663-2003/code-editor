/** Client-side runners — align with backend judge where possible */

export function runJS(code, stdin = "") {
  const logs = [];
  const inputLines = stdin.split("\n").filter(Boolean);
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
    const fn = new Function("console", "input", code);
    const r = fn(sc, inputFn);
    if (r !== undefined) logs.push("→ " + String(r));
    return { output: logs.join("\n").trim() || "✓ Done (no output)", error: null };
  } catch (e) {
    return { output: "", error: e.message };
  }
}

export function runTS(code, stdin = "") {
  const stripped = code
    .replace(/:\s*[\w|&<>[\]]+(?=[,)\s=;{])/g, "")
    .replace(/interface\s+\w+\s*{[^}]*}/g, "")
    .replace(/<[\w,\s]+>/g, "")
    .replace(/as\s+\w+/g, "");
  return runJS(stripped, stdin);
}

/** Limited browser simulation (same idea as App.jsx) — full logic runs on submit via server Python. */
export function runPython(code, stdin = "") {
  const logs = [];
  const inputLines = stdin.split("\n").filter(Boolean);
  let inputIdx = 0;
  const lines = code.split("\n");
  const vars = {};

  for (const line of lines) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;

    const inputAssign = t.match(/^(\w+)\s*=\s*input\s*\(([^)]*)\)$/);
    if (inputAssign) {
      const varName = inputAssign[1];
      const prompt = inputAssign[2].replace(/^["']|["']$/g, "");
      if (prompt) logs.push(prompt);
      vars[varName] = inputLines[inputIdx] ?? "";
      inputIdx++;
      continue;
    }

    const intInputAssign = t.match(/^(\w+)\s*=\s*int\s*\(\s*input\s*\(([^)]*)\)\s*\)$/);
    if (intInputAssign) {
      const varName = intInputAssign[1];
      const prompt = intInputAssign[2].replace(/^["']|["']$/g, "");
      if (prompt) logs.push(prompt);
      vars[varName] = parseInt(inputLines[inputIdx] ?? "0", 10) || 0;
      inputIdx++;
      continue;
    }

    const floatInputAssign = t.match(/^(\w+)\s*=\s*float\s*\(\s*input\s*\(([^)]*)\)\s*\)$/);
    if (floatInputAssign) {
      const varName = floatInputAssign[1];
      const prompt = floatInputAssign[2].replace(/^["']|["']$/g, "");
      if (prompt) logs.push(prompt);
      vars[varName] = parseFloat(inputLines[inputIdx] ?? "0") || 0;
      inputIdx++;
      continue;
    }

    if (t.startsWith("print(")) {
      let inner = t.slice(6, -1).trim();
      for (const [k, v] of Object.entries(vars)) {
        inner = inner.replace(new RegExp(`\\b${k}\\b`, "g"), JSON.stringify(v));
      }
      inner = inner.replace(/^f?"([^"]*)"/, (_, s) => s);
      inner = inner.replace(/^f?'([^']*)'/, (_, s) => s);
      inner = inner.replace(/\{(\w+)\}/g, (_, k) =>
        vars[k] !== undefined ? String(vars[k]) : k
      );
      logs.push(inner);
    }
  }
  return {
    output: logs.join("\n") || "✓ Python preview (limited; submit uses real Python on server)",
    error: null,
  };
}

export function runLocal(lang, code, stdin) {
  const l = (lang || "javascript").toLowerCase();
  if (l === "typescript") return runTS(code, stdin);
  if (l === "python") return runPython(code, stdin);
  return runJS(code, stdin);
}
