# Multi-Agent Web Accessibility Auditing & Repair System — Implementation Plan

## Goal
Build an end-to-end, 6-agent pipeline in **Node.js + TypeScript** that explores a target web application, runs deterministic accessibility audits and realistic user-interaction simulations, groups findings by source-code root cause, generates minimal reviewable code patches, and verifies the fixes with before-and-after regression evaluation.

## Current Status

- [x] **1. Crawler Agent & Frontend Dashboard** — Implemented in `src/agents/crawler.ts`, `src/types/crawler.ts`, `src/server.ts`, `src/cli.ts`, and `public/` with live SSE progress streaming, a built-in `/demo-target` test app, and Vitest integration tests (`tests/crawler.test.ts`).
- [x] **2. Accessibility Auditor Agent** — Implemented in `src/agents/auditor.ts`, `src/agents/auditor/`, `src/types/auditor.ts`, `src/llm/ollamaClient.ts`, and `src/utils/browser.ts` with `@axe-core/playwright` (`wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa`, plus separate `best-practice`), deterministic state replay, stable SHA-256 finding IDs, custom checks (`custom-focus-visible`, `custom-placeholder-only-label`, `custom-generic-link-text`, `custom-suspicious-alt`), optional local Ollama explanation/review (off by default), CLI, HTTP/SSE API, and Audit Findings dashboard panel (`tests/auditor.unit.test.ts`, `tests/auditor.test.ts`).
  - **Corrections applied vs. original plan**: added `wcag22aa` tag; delegated heading order & landmark checks to axe's `best-practice` tag (classified as `best-practice`, not `violation`); preserved axe `incomplete` results as `needs-review`; omitted Lighthouse (duplicates axe); replayed recorded Crawler states after page reload.

### What Has To Be Done Next
- [ ] **3. User-Simulation Agent** (keyboard navigation, form validation, modal focus trap & return).
- [ ] **4. Execution Harness, Telemetry & Observatory Agent** (`events.jsonl`, stage spans, failure diagnosis).
- [ ] **5. Root-Cause Agent & Repair Agent** (clustering, source-code mapping, minimal unified diff patches).
- [ ] **6. Evaluator Agent** (before/after re-auditing, regression checks, final report).
- [ ] **7. MCP Servers** (`a11y-browser` and `a11y-observatory` over `stdio`).

*(Note: `src/llm/ollamaClient.ts` for local Ollama `http://127.0.0.1:11434` with structured JSON output and offline fallback is already implemented and shared across upcoming agents.)*

### How to Build the Next Agent (3. User-Simulation Agent)
1. **Define output contracts (`src/types/simulator.ts`)**:
   - Create `zod` schemas for `SimulationScenarioResult`, `SimulationIssue` (with stable IDs, `routeUrl`, `scenarioType`, `severity`, `wcagRef`, `selector`, `evidence`, `screenshotPath`), and `SimulationReport` (`03-simulation-report.json`).
   - Reuse `isValidRunId` and `resolveSafeRunDir` from `src/types/auditor.ts` so run paths stay safely inside `runs/`.
2. **Implement the User-Simulation Agent (`src/agents/simulator.ts`)**:
   - Read `CrawlManifest` (`runs/<runId>/01-crawl-manifest.json`) and reuse the shared Playwright helpers in `src/utils/browser.ts` (`launchBrowser`, `createConfiguredContext`, `waitForPageReady`, safe close helpers).
   - **Keyboard navigation**: Tab and Shift+Tab through each route to detect keyboard traps, illogical focus order, unreachable interactive controls, and skipped skip-links.
   - **Form completion & validation**: Submit empty and invalid forms (safe local/demo forms only or opt-in flag) and verify visible error messages, `aria-invalid`, `aria-describedby`, and `aria-live` announcements.
   - **Modal & dialog focus management**: Open recorded modal triggers from `pageStates`, verify focus moves into the dialog, stays trapped inside while open, closes on `Escape`, and returns to the trigger element on close.
   - Optionally use `src/llm/ollamaClient.ts` to suggest meaningful user flows with a full deterministic fallback when Ollama is off.
3. **Wire into CLI, Backend & Dashboard**:
   - Add `npm run simulate -- <runId>` in `src/cli.ts` and `package.json`.
   - Add `POST /api/simulate/:runId`, `GET /api/simulate/:runId`, and SSE progress streaming `GET /api/simulate/:runId/events` in `src/server.ts` (enforcing `400`/`404`/`409` like `/api/audit/:runId`).
   - Add a **User Simulation** tab/panel in `public/` using `textContent` (never `innerHTML`) for any untrusted page output.
4. **Verify (`tests/simulator.test.ts`)**:
   - Test keyboard traps, illogical focus order, form validation announcements, and modal focus trap + `Escape` focus return against dedicated `/sim-fixtures/*` routes (without modifying `/demo-target` so Crawler tests stay at 3 routes).
   - Confirm deterministic mode passes with Ollama offline and `03-simulation-report.json` validates against `SimulationReportSchema`.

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
