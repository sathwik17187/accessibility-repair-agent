# Multi-Agent Web Accessibility Auditing & Repair System — Implementation Plan

## Goal
Build an end-to-end, 6-agent pipeline in **Node.js + TypeScript** that explores a target web application, runs deterministic accessibility audits and realistic user-interaction simulations, groups findings by source-code root cause, generates minimal reviewable code patches, and verifies the fixes with before-and-after regression evaluation.

> [!NOTE]
> The workspace is currently empty, and **Node.js v22.14.0** and **Git 2.49.0** are available. Building the orchestrator and agents in TypeScript/Node.js lets us use **Playwright**, **`@axe-core/playwright`**, and **Lighthouse** natively in one runtime.

---

## High-Level Architecture

```mermaid
flowchart LR
    A["1. Crawler Agent"] --> B["2. Accessibility Auditor Agent"]
    A --> C["3. User-Simulation Agent"]
    B --> D["4. Root-Cause Agent"]
    C --> D
    D --> E["5. Repair Agent"]
    E --> F["6. Evaluator Agent"]
    F -.->|Before/After Diff & Report| Out["Final Report & Patches"]
```

### Core Design Principles
- **Local-First LLM via Ollama (No API Keys)**: All LLM-assisted reasoning (User-Simulation planning, Root-Cause clustering, Repair patch generation, Observatory diagnostics) runs locally against **Ollama** (`http://127.0.0.1:11434`) using structured JSON outputs (`format` schema) and role-specific models (e.g. a general reasoning model + a coding model like `qwen2.5-coder`), with a deterministic fallback mode if Ollama is unavailable.
- **Observable Execution Harness + Observatory Agent**: Every agent, tool call, and Ollama request runs inside a structured harness that records OpenTelemetry-style spans, timings, token/latency metrics, and an append-only `events.jsonl` log. If any stage fails, times out, produces invalid schemas, or introduces regressions, the **Observatory Agent** diagnoses *where* and *why* the pipeline went wrong.
- **MCP-Native Tooling (`@modelcontextprotocol/sdk`)**: Core capabilities (browser/a11y tools and harness/observatory telemetry) are exposed as **MCP Servers** over `stdio`, allowing the pipeline agents and external MCP clients to invoke tools and inspect run diagnostics uniformly.
- **Typed Pipeline Contracts**: Every agent reads and writes validated JSON artifacts (`zod` schemas) under `runs/<run-id>/` so each stage is inspectable, cacheable, and resumable.
- **Safe Patch Verification**: The **Repair Agent** and **Evaluator Agent** operate on an isolated git branch/worktree (or temporary copy) of the target app so unreviewed patches never touch the user's working tree directly.

---

## Proposed Project Structure

```text
agentic_ai project/
├── package.json
├── tsconfig.json
├── .env.example                  # Ollama host & model config (no API keys needed)
├── src/
│   ├── cli.ts                    # CLI entry point (run full pipeline, single stage, or MCP servers)
│   ├── harness/
│   │   ├── runner.ts             # Execution harness (timeouts, retries, schema gates, hooks)
│   │   ├── telemetry.ts          # Append-only events.jsonl, stage spans, artifact indexing
│   │   └── orchestrator.ts       # Coordinates stages 1→6 + triggers Observatory on failure
│   ├── types/
│   │   └── schemas.ts            # Zod schemas & TS types for all 6 agents + telemetry + observatory
│   ├── llm/
│   │   └── ollamaClient.ts       # Local Ollama REST client (/api/chat, JSON schema, health check)
│   ├── mcp/
│   │   ├── a11yServer.ts         # MCP Server: crawl, axe-core audit, keyboard/modal simulation tools
│   │   └── observatoryServer.ts  # MCP Server: run status, events.jsonl query, Observatory diagnosis
│   ├── agents/
│   │   ├── crawler.ts            # 1. Crawler Agent
│   │   ├── auditor.ts            # 2. Accessibility Auditor Agent
│   │   ├── simulator.ts          # 3. User-Simulation Agent
│   │   ├── rootCause.ts          # 4. Root-Cause Agent
│   │   ├── repair.ts             # 5. Repair Agent
│   │   ├── evaluator.ts          # 6. Evaluator Agent
│   │   └── observatory.ts        # 7. Observatory Agent (failure & bottleneck diagnostics)
│   └── utils/
│       ├── browser.ts            # Shared Playwright browser/context helpers
│       ├── sourceIndex.ts        # Scans target repo files & maps selectors/components
│       └── diff.ts               # Unified diff generation, application, and rollback
├── examples/
│   └── demo-app/                 # Intentionally inaccessible sample web app for E2E testing
└── tests/
    ├── schemas.test.ts
    ├── harness.test.ts           # Harness retry/timeout + Observatory failure diagnosis tests
    ├── mcp.test.ts               # MCP server tool registration & invocation tests
    ├── rootCause.test.ts
    ├── evaluator.test.ts
    └── e2e.test.ts               # Runs full 6-agent pipeline against examples/demo-app
```

---

## Agent-by-Agent Design

### 1. Crawler Agent (`src/agents/crawler.ts`)
- **Input**: Target URL, crawl config (`maxDepth`, `maxPages`, `sameOriginOnly`, optional auth state/headers).
- **Behavior**:
  - Launches headless Chromium via Playwright.
  - Performs breadth-first discovery of routes (`<a href>`, client-side navigation triggers) and page states.
  - Extracts interactive surfaces per page: forms (inputs, labels, submit buttons), modals/dialogs, tabs, dropdowns, and landmarks.
- **Output (`01-crawl-manifest.json`)**:
  - List of discovered routes, page titles, interactive element inventories, and interaction paths.

### 2. Accessibility Auditor Agent (`src/agents/auditor.ts`)
- **Input**: `01-crawl-manifest.json`.
- **Behavior**:
  - Visits each discovered route/state in Playwright.
  - Runs **`@axe-core/playwright`** (WCAG 2.0/2.1/2.2 A & AA rules).
  - Runs **Lighthouse** accessibility category audit (optional flag for speed vs. depth).
  - Runs custom deterministic Playwright checks: heading hierarchy skips, missing `<main>`/`<nav>` landmarks, unassociated form controls, and basic `Tab` focus-visibility checks.
- **Output (`02-audit-findings.json`)**:
  - Normalized findings with `id`, `route`, `ruleId`, `wcagRef`, `severity`, `selector`, `htmlSnippet`, `sourceTool`, and screenshot paths.

### 3. User-Simulation Agent (`src/agents/simulator.ts`)
- **Input**: `01-crawl-manifest.json`.
- **Behavior**:
  - Executes realistic interactive workflows in Playwright:
    - **Keyboard-only navigation**: Tabbing through interactive elements, checking for keyboard traps, illogical focus order, and missing focus indicators.
    - **Form completion & validation**: Submitting empty/invalid forms, checking error visibility, `aria-invalid`, and `aria-describedby` / `aria-live` announcements.
    - **Modal & overlay operation**: Opening dialogs, testing `Escape` to close, verifying focus moves into the modal and returns to the trigger element on close.
  - Uses LLM planning (or fallback deterministic heuristics) to choose meaningful flows per page.
- **Output (`03-simulation-report.json`)**:
  - Scenario execution logs, interaction failures, keyboard/focus issues, usability observations, and failure screenshots.

### 4. Root-Cause Agent (`src/agents/rootCause.ts`)
- **Input**: `02-audit-findings.json`, `03-simulation-report.json`, and target app source directory.
- **Behavior**:
  - Indexes the target app's source files (`.html`, `.jsx`, `.tsx`, `.css`, etc.) to locate components, class names, test IDs, and text/ARIA strings matching affected selectors.
  - Deduplicates and clusters related issues across pages (e.g., 15 button-contrast or missing-label errors from one shared component become 1 root-cause group).
  - Ranks groups by severity, user impact, and confidence of source mapping.
- **Output (`04-root-causes.json`)**:
  - Prioritized root-cause groups with linked finding IDs, affected routes, suspected source file(s)/line ranges, and remediation strategy.

### 5. Repair Agent (`src/agents/repair.ts`)
- **Input**: `04-root-causes.json` and target app source directory.
- **Behavior**:
  - For each supported root-cause group (semantic HTML, ARIA attributes, form labels, `alt` text, focus management, CSS contrast/focus-ring), reads the relevant source files.
  - Generates minimal, bounded patches (unified diff format) with strict constraints: preserve existing behavior/layout and avoid unrelated refactors.
  - Runs the target app's build/typecheck (if configured) in an isolated copy/worktree to ensure patches compile cleanly.
- **Output (`05-repairs.json` + `.patch` files)**:
  - Bounded source-code patches, patch applicability status, build check results, and a concise summary of proposed changes.

### 6. Evaluator Agent (`src/agents/evaluator.ts`)
- **Input**: Original `02-audit-findings.json` & `03-simulation-report.json`, plus `05-repairs.json`.
- **Behavior**:
  - Starts the patched target application from the isolated workspace.
  - Re-runs the exact same **Auditor Agent** and **User-Simulation Agent** checks on the same routes and flows.
  - Compares before-and-after results: calculates resolved issues, persistent issues, and any newly introduced regressions.
- **Output (`06-evaluation-report.json` & `report.md`)**:
  - Before/after metrics, resolved vs. remaining vs. regressed issue lists, test evidence, and final accessibility report.

---

### 7. Observatory Agent & Execution Harness (`src/harness/` + `src/agents/observatory.ts`)
- **Execution Harness (`runner.ts`, `telemetry.ts`)**:
  - Wraps every agent stage with configurable timeouts, retry policies, and strict `zod` input/output gates.
  - Emits structured, append-only telemetry to `runs/<run-id>/telemetry/events.jsonl` and `traces.json` (stage durations, Ollama prompt/response metadata, tool call counts, browser console/network errors, and exit codes).
- **Observatory Agent (`observatory.ts`)**:
  - Automatically invoked when any stage fails, times out, hits a schema validation error, or when the Evaluator detects regressions—or run on demand (`cli observe <run-id>`).
  - Inspects `events.jsonl`, failed stage payloads, Ollama responses, build logs, and screenshots to pinpoint **exact failure location, root cause of the pipeline error** (e.g., target server unreachable, Ollama malformed JSON, selector drift, unbuildable patch), **and concrete recovery steps**.
- **Output (`07-observatory-report.json` & `diagnosis.md`)**:
  - Failing stage/step, error classification, evidence pointers, and recommended fix or retry action.

---

## MCP Server Architecture (`src/mcp/`)

Using `@modelcontextprotocol/sdk` over `stdio`:
1. **`a11y-browser` MCP Server (`src/mcp/a11yServer.ts`)**:
   - Exposes tools: `crawl_site`, `audit_page_axe`, `run_keyboard_sim`, `test_modal_focus`, `capture_dom_snapshot`.
   - Allows both internal agents and external MCP clients (e.g., Antigravity, Claude Desktop, Cursor) to run targeted accessibility checks.
2. **`a11y-observatory` MCP Server (`src/mcp/observatoryServer.ts`)**:
   - Exposes tools & resources: `list_runs`, `get_run_status`, `query_events`, `diagnose_failure` (invokes Observatory Agent), `get_evaluation_report`.
   - Lets you or an external supervisor agent inspect live or failed runs and immediately see where the process went wrong.

---

## Phased Implementation Roadmap

1. **Phase 1 — Foundation, Harness & Local Ollama**: Initialize `package.json`, `tsconfig.json`, `zod` schemas, `ollamaClient.ts` (with health check & JSON-schema output), `telemetry.ts` (`events.jsonl`), and `runner.ts`.
2. **Phase 2 — Discovery & Deterministic Auditing**: Implement **Crawler Agent** and **Accessibility Auditor Agent** (`playwright` + `@axe-core/playwright` + custom checks).
3. **Phase 3 — User Simulation**: Implement **User-Simulation Agent** for keyboard, form, and modal workflows (Ollama-planned flows + deterministic fallback).
4. **Phase 4 — Analysis, Repair & Observatory**: Implement **Root-Cause Agent**, **Repair Agent** (bounded patch generation via Ollama + build verification), and **Observatory Agent** (telemetry-backed failure diagnostics).
5. **Phase 5 — Evaluator, MCP Servers & Demo Testbed**: Implement **Evaluator Agent**, wire up `a11yServer.ts` and `observatoryServer.ts` MCP servers, create `examples/demo-app`, and verify the full loop end-to-end.

---

## Verification Plan
- **Unit Tests**: Validate `zod` schemas, harness timeout/retry + `events.jsonl` emission, Observatory failure diagnosis on synthetic broken runs, MCP tool registration, root-cause deduplication, and evaluator before/after diffing.
- **End-to-End Test**: Run the CLI against `examples/demo-app` (served locally) and verify:
  1. Crawler discovers all routes and forms.
  2. Auditor + Simulator detect the seeded accessibility defects.
  3. Root-Cause groups them accurately to `demo-app` source files.
  4. Repair generates clean patches via local Ollama (or deterministic fallback) that build/serve without errors.
  5. Evaluator confirms defect count drops with zero regressions, while `events.jsonl` captures full stage traces.

---

## Open Questions for Alignment
Before I start implementing, please confirm:
1. **Default Ollama Models**: Do you already have specific Ollama models pulled locally (e.g., `qwen2.5-coder`, `llama3.1`, `deepseek-coder-v2`), or should I default to `qwen2.5-coder:7b` for code/repair and `llama3.1:8b` for reasoning/observatory (configurable via `.env`)?
2. **Target Application Type**: Should the Repair Agent focus on **React/TSX + CSS** and **plain HTML/CSS/JS** first?
3. **Lighthouse Inclusion**: Should **Lighthouse** be opt-in via a `--lighthouse` flag alongside `axe-core` + Playwright for faster default runs?
