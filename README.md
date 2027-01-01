# Multi-Agent Web Accessibility Auditing & Repair System — Implementation Plan

## Goal
Build an end-to-end, 6-agent pipeline in **Node.js + TypeScript** that explores a target web application, runs deterministic accessibility audits and realistic user-interaction simulations, groups findings by source-code root cause, generates minimal reviewable code patches, and verifies the fixes with before-and-after regression evaluation.

## Current Status

- [x] **1. Crawler Agent & Frontend Dashboard** — Implemented in `src/agents/crawler.ts`, `src/types/crawler.ts`, `src/server.ts`, `src/cli.ts`, and `public/` with live SSE progress streaming, a built-in `/demo-target` test app, and Vitest integration tests (`tests/crawler.test.ts`).
- [x] **2. Accessibility Auditor Agent** — Implemented in `src/agents/auditor.ts`, `src/agents/auditor/`, `src/types/auditor.ts`, `src/llm/ollamaClient.ts`, and `src/utils/browser.ts` with `@axe-core/playwright` (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`, plus separate `best-practice`), deterministic state replay, stable SHA-256 finding IDs, custom checks (`custom-focus-visible`, `custom-placeholder-only-label`, `custom-generic-link-text`, `custom-suspicious-alt`), optional local Ollama explanation/review (off by default), CLI, HTTP/SSE API, and Audit Findings dashboard panel (`tests/auditor.unit.test.ts`, `tests/auditor.test.ts`).
  - **Corrections applied vs. original plan**: added `wcag22aa` tag; delegated heading order & landmark checks to axe's `best-practice` tag (classified as `best-practice`, not `violation`); preserved axe `incomplete` results as `needs-review`; omitted Lighthouse (duplicates axe); replayed recorded Crawler states after page reload.

- [x] **3. User-Simulation Agent** — Implemented in `src/agents/simulator.ts`, `src/types/simulator.ts`, `src/cli.ts`, `src/server.ts`, and `public/` with keyboard navigation (`Tab`/`Shift+Tab` trap & focus-visibility checks), form completion & unannounced-validation checks, modal focus-entry/`Escape`/focus-return checks, optional local Ollama observation summaries, `/sim-fixtures/*` test targets, and Vitest integration tests (`tests/simulator.test.ts`).

- [x] **4. Root-Cause Agent** — Implemented in `src/agents/rootCause.ts`, `src/utils/sourceIndex.ts`, `src/types/rootCause.ts`, `src/cli.ts`, `src/server.ts`, and `public/` with deterministic cross-route deduplication, cross-agent Auditor + Simulator merging (e.g. `custom-focus-visible` + `focus-invisible`, modal focus issues, missing labels), target source-code indexing (`.html`, `.jsx`, `.tsx`, `.css`, `.js`, `.ts`, etc. with line numbers and confidence), optional local Ollama `aiSummary` refinement (atomic save first, offline fallback), CLI (`npm run root-cause -- <runId> [targetSrcDir]`), HTTP/SSE API (`/api/root-cause/:runId`), Root Causes dashboard tab, and Vitest tests (`tests/rootCause.test.ts`).

- [x] **5. Execution Harness, Telemetry & Observatory Agent** — Implemented in `src/types/telemetry.ts`, `src/harness/telemetry.ts`, `src/harness/runner.ts`, `src/harness/orchestrator.ts`, `src/agents/observatory.ts`, `src/cli.ts`, `src/server.ts`, and `public/` with append-only `events.jsonl` logging, stage spans (`traces.json`), timeout/retry & Zod validation gates, automatic failure classification (`07-observatory-report.json` + `diagnosis.md`), optional local Ollama diagnosis, Observatory dashboard tab, and Vitest tests (`tests/harness.test.ts`).

- [x] **6. Repair Agent** — Implemented in `src/types/repair.ts`, `src/utils/diff.ts`, `src/agents/repair.ts`, `src/cli.ts`, `src/server.ts`, and `public/` with isolated workspace copying (never mutates original target source files), deterministic bounded accessibility patches (labels, CSS focus outline, `alt`, generic link `aria-label`, modal `aria-modal`), optional local Ollama coder model patch generation with verbatim-match verification, standard `.patch` unified diffs, optional build verification command, CLI (`npm run repair -- <runId> [targetSrcDir]`), HTTP/SSE API (`/api/repair/:runId`), Repairs dashboard tab, and Vitest tests (`tests/repair.test.ts`).

- [x] **7. Evaluator Agent** — Implemented in `src/types/evaluator.ts`, `src/agents/evaluator.ts`, `src/harness/orchestrator.ts`, `src/cli.ts`, `src/server.ts`, and `public/` with ephemeral static serving of `isolatedWorkspaceDir`, manifest origin rebasing, non-destructive re-auditing & re-simulation into `runs/<runId>/evaluation/`, deterministic before/after diffing (`resolved` / `persistent` / `regressed`), `06-evaluation-report.json` + `report.md`, CLI (`npm run evaluate -- <runId>`), HTTP/SSE API (`/api/evaluate/:runId`), Evaluation dashboard tab, full 6-agent LangGraph loop (when `--src` is supplied), and Vitest E2E tests (`tests/evaluator.test.ts`).

- [x] **8. MCP Servers** — Implemented in `src/mcp/a11yServer.ts` (`a11y-browser`: `crawl_site`, `audit_page_axe`, `run_keyboard_sim`, `test_modal_focus`, `run_pipeline`) and `src/mcp/observatoryServer.ts` (`a11y-observatory`: `list_runs`, `get_run_status`, `query_events`, `diagnose_failure`, `get_evaluation_report`) using `@modelcontextprotocol/sdk` over `stdio`, with `npm run mcp:a11y`, `npm run mcp:observatory`, and Vitest tests (`tests/mcp.test.ts`).

All 8 roadmap stages are implemented and verified!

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
  - Visits each discovered route and replays each recorded non-initial `pageState` in Playwright (reloading cleanly first).
  - Runs **`@axe-core/playwright`** with `wcag2a, wcag2aa, wcag21a, wcag21aa, wcag22aa` (`violations` → `violation`, `incomplete` → `needs-review`) and separately with `best-practice` (for heading order, landmarks, etc., with `wcagRef: []`).
  - Runs custom deterministic checks that axe does not cover: `custom-focus-visible`, `custom-placeholder-only-label`, `custom-generic-link-text`, and `custom-suspicious-alt`.
  - Optionally enriches findings with plain-language explanations and text reviews via local Ollama (`src/llm/ollamaClient.ts`) after saving deterministic results first.
- **Output (`02-audit-findings.json`)**:
  - Normalized findings with stable SHA-256 `id`, `status`, `routeUrl`, `stateId`, `alsoSeenIn`, `ruleId`, `wcagRef`, `severity`, `selector`, `htmlSnippet`, `sourceTool`, `screenshotPath`, and optional `aiExplanation`.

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

## How to Run & Test (Crawler Agent)

### 1. Prerequisites
```bash
npm install
npx playwright install chromium
```

### 2. Run the Crawler Frontend + API Server
```bash
npm run dev
```
Open `http://127.0.0.1:4173` in your browser.
- Click **Use Demo Target** (fills `http://127.0.0.1:4173/demo-target`) and click **Start Crawl** (or enter any target URL).
- Inspect discovered routes, screenshots, landmarks, headings, forms, interactive elements, probed page states, and interaction paths.
- Click **Export JSON** to download `01-crawl-manifest.json` (also saved under `runs/<runId>/01-crawl-manifest.json`).

### 3. Run via CLI
```bash
npm run crawl -- http://127.0.0.1:4173/demo-target 2 15
```

### 4. Run Automated Tests & Typecheck
```bash
npm run build
npm test
```

### What to Verify
1. **Route Discovery**: Crawling `/demo-target` discovers 3 routes (`/demo-target`, `/demo-target/checkout`, `/demo-target/settings`).
2. **Form & Label Extraction**: On `/demo-target/checkout`, the `coupon` input is flagged with **Missing label** while `fullName` and `shipping` show their labels.
3. **Interactive State Probing**: On `/demo-target`, clicking `Open Promo Modal` is recorded as a `modal-open` state (`revealedDialogs: 1`).
4. **Live Stream & Export**: The **Live Crawler Stream** logs `visit` and `discovered` events in real time, and **Export JSON** downloads a valid `CrawlManifest`.

---

## How to Run & Test (Accessibility Auditor Agent)

### 1. Run via CLI
After running a crawl (which outputs `runs/<runId>/01-crawl-manifest.json`):
```bash
npm run audit -- <runId>
```
Optional flags:
- `--ai` — Enable optional local Ollama explanation & text review (off by default).
- `--no-screenshots` — Skip element/page evidence screenshots.
- `--timeout <ms>` — Per-page navigation timeout (default `30000`).
- `--state-timeout <ms>` — Per-state replay timeout (default `15000`).
- `--host <url>` / `--model <name>` / `--max-ai <n>` — Override `.env.example` Ollama settings.

### 2. Run via Dashboard & HTTP API
Start the server with `npm run dev` and open `http://127.0.0.1:4173`:
- Run a crawl (e.g. **Use Demo Target** → **Start Crawl**), then click **Run Audit**.
- Optional: check **Explain with local AI (Ollama, optional)** before clicking **Run Audit**.
- API endpoints:
  - `POST /api/audit/:runId` (`202` started, `400` invalid run ID, `404` missing manifest, `409` audit already running)
  - `GET /api/audit/:runId` (status and `AuditFindingsReport`)
  - `GET /api/audit/:runId/events` (SSE stream: `audit-started`, `page-audited`, `state-audited`, `page-skipped`, `audit-finished`)
  - `GET /api/audit/:runId/screenshots/:filename` (evidence PNG screenshots)

### 3. Output Format & Limitations
- Saved atomically to `runs/<runId>/02-audit-findings.json` (schema version `1.0`), validated by `AuditFindingsReportSchema`.
- Saved **before** optional Ollama review starts so slow/offline models never lose deterministic findings.
- Findings are separated into `violation`, `needs-review`, and `best-practice`. Best-practice rules (e.g. `heading-order`, `landmark-one-main`) carry `wcagRef: []`.
- Finding IDs are stable SHA-256 hashes of `ruleId + routePath + normalizedSelector` (independent of state, timestamp, run ID, port, screenshot path, or AI text).
- **Important limitation**: Automated checks detect only a subset of accessibility barriers. Zero automated violations does **not** mean a page is fully accessible or WCAG compliant; keyboard traps, focus order, form submission, and modal focus return are out of scope for Agent 2 (covered by Agent 3 and manual testing).
- Test fixtures for Agent 2 are served separately at `/audit-fixtures` (not linked from `/demo-target`).

### 4. Optional Local Ollama Settings (`.env.example`)
```dotenv
OLLAMA_HOST=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3.5:4b
AUDIT_AI_REVIEW=false
AUDIT_AI_MAX_ITEMS=25
```

---

## How to Run & Test (User-Simulation Agent)

### 1. Run via CLI
After running a crawl (which outputs `runs/<runId>/01-crawl-manifest.json`):
```bash
npm run simulate -- <runId>
```
Optional flags:
- `--ai` — Summarize interaction issues with local Ollama (off by default).
- `--no-screenshots` — Skip failure PNG screenshots.
- `--max-tabs <n>` — Maximum `Tab` steps per page (default `30`).
- `--timeout <ms>` — Per-page navigation timeout (default `30000`).

### 2. Run via Dashboard & HTTP API
Start the server with `npm run dev` and open `http://127.0.0.1:4173`:
- Run a crawl (e.g. **Use Demo Target** → **Start Crawl**), then click **Run Simulation**.
- Switch to the **User Simulation** tab to inspect executed scenarios, step logs, and detected issues.
- Click **Export Sim JSON** to download `03-simulation-report.json` (also saved to `runs/<runId>/03-simulation-report.json`).
- API endpoints:
  - `POST /api/simulate/:runId` (`202` started, `400` invalid run ID, `404` missing manifest, `409` simulation already running)
  - `GET /api/simulate/:runId` (status and `SimulationReport`)
  - `GET /api/simulate/:runId/events` (SSE stream: `sim-started`, `route-sim-started`, `scenario-finished`, `route-skipped`, `sim-finished`)

### 3. Built-in Simulation Fixtures
You can also crawl and simulate these dedicated fixture URLs to see Agent 3 catch specific interaction failures:
- `http://127.0.0.1:4173/sim-fixtures/keyboard-trap` — detects `keyboard-trap`
- `http://127.0.0.1:4173/sim-fixtures/broken-modal` — detects `modal-focus-not-entered` and `modal-escape-failed`
- `http://127.0.0.1:4173/sim-fixtures/unannounced-form` — detects `form-validation-unannounced`

---

## How to Run & Test (Root-Cause Agent)

### 1. Run via CLI
After running an audit (`02-audit-findings.json`) and/or simulation (`03-simulation-report.json`):
```bash
npm run root-cause -- <runId> [targetSrcDir]
```
Optional flags:
- `--ai` — Add concise local Ollama `aiSummary` descriptions (off by default; deterministic report is saved first).
- `--host <url>` / `--model <name>` / `--max-ai <n>` — Override Ollama settings.

### 2. Run via Dashboard & HTTP API
Start the server with `npm run dev` and open `http://127.0.0.1:4173`:
- Run an audit and/or simulation, optionally enter a **Target Source Directory** in the **Root Causes** tab, then click **Run Root Cause**.
- Click **Export Root Causes JSON** to download `04-root-causes.json` (also saved atomically to `runs/<runId>/04-root-causes.json`).
- API endpoints:
  - `POST /api/root-cause/:runId` (`202` started, `400` invalid ID/config, `404` missing audit & sim reports, `409` already running)
  - `GET /api/root-cause/:runId` (status and `RootCauseReport`)
  - `GET /api/root-cause/:runId/events` (SSE stream: `rc-started`, `rc-indexed`, `rc-clustered`, `rc-finished`)

---

## How to Run & Test (Repair Agent)

### 1. Run via CLI
After running Root-Cause Analysis (`runs/<runId>/04-root-causes.json`):
```bash
npm run repair -- <runId> [targetSrcDir]
```
Optional flags:
- `--build "<cmd>"` — Run a build/typecheck command inside the isolated workspace after patching.
- `--ai` — Enable local Ollama patch proposals (`OLLAMA_CODER_MODEL` or `OLLAMA_MODEL`) with deterministic fallback.
- `--host <url>` / `--model <name>` / `--max-groups <n>` — Override defaults.

### 2. Run via Dashboard & HTTP API
- After running Root-Cause Analysis, open the **Repairs** tab, optionally set a **Target Source Directory** and **Build Check Command**, and click **Run Repair**.
- Patches are written strictly to `runs/<runId>/isolated-workspace/` and `runs/<runId>/patches/*.patch` — your original source directory is never modified.
- API endpoints: `POST /api/repair/:runId` (`202`/`400`/`404`/`409`), `GET /api/repair/:runId`, `GET /api/repair/:runId/events`.

---

## How to Run & Test (Evaluator Agent)

### 1. Run via CLI
After running Repair (`runs/<runId>/05-repairs.json`):
```bash
npm run evaluate -- <runId>
```
Optional flags:
- `--url <targetUrl>` — Evaluate against an already-running server instead of serving `isolated-workspace/`.
- `--src <dir>` — Serve a custom static directory.
- `--no-sim` — Skip re-running User-Simulation Agent.
- `--screenshots` — Capture post-repair screenshots.

### 2. Full 6-Agent LangGraph Loop
```bash
npm run pipeline -- http://127.0.0.1:4173/demo-target --src ./examples/demo-app
```
When `--src` is supplied, LangGraph runs `crawler → auditor → simulator → rootCause → repair → evaluator → observatory` and outputs `06-evaluation-report.json` + `report.md`.

---

## How to Run & Test (MCP Servers)

Start either MCP server over `stdio` for integration with Antigravity, Claude Desktop, or Cursor:
```bash
npm run mcp:a11y
npm run mcp:observatory
```
- **`a11y-browser`** exposes: `crawl_site`, `audit_page_axe`, `run_keyboard_sim`, `test_modal_focus`, `run_pipeline`.
- **`a11y-observatory`** exposes: `list_runs`, `get_run_status`, `query_events`, `diagnose_failure`, `get_evaluation_report`.

---

## How to Run & Test (Harness, Pipeline & Observatory Agent)

### 1. Run the Full Orchestrated Pipeline via CLI
Runs `crawl → audit → simulate → root-cause` inside the execution harness (with `events.jsonl`, `traces.json`, and automatic Observatory diagnosis):
```bash
npm run pipeline -- http://127.0.0.1:4173/demo-target --max-depth 1 --max-pages 5
```

### 2. Run Observatory Diagnostics on Any Existing Run
```bash
npm run observe -- <runId>
```
Optional `--ai` flag uses local Ollama to add an `aiDiagnosis` summary. Outputs `runs/<runId>/07-observatory-report.json` and `runs/<runId>/diagnosis.md`.

### 3. Inspect via Dashboard & HTTP API
Start `npm run dev`, open `http://127.0.0.1:4173`, run a crawl (and any agents), then click **Run Observatory** to view run health, failing stage, failure classification, recovery steps, stage metrics, and `events.jsonl` logs.
- `POST /api/observe/:runId` / `GET /api/observe/:runId`
- `GET /api/telemetry/:runId` (`events` from `events.jsonl` and `traces` from `traces.json`)
