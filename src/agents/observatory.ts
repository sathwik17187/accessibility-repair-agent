import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveSafeRunDir } from '../types/auditor.js';
import {
  AiObservatoryDiagnosisSchema,
  ObservatoryConfigSchema,
  ObservatoryReportSchema,
  type FailureClassification,
  type ObservatoryConfig,
  type ObservatoryReport,
  type PipelineStage,
  type StageMetric,
  type StageSpan,
  type TelemetryEvent,
} from '../types/telemetry.js';
import { loadAuditReport, writeJsonAtomic } from './auditor.js';
import { loadSimulationReport } from './simulator.js';
import { loadRootCauseReport } from './rootCause.js';
import { TelemetryLogger } from '../harness/telemetry.js';
import { OllamaClient } from '../llm/ollamaClient.js';

export interface RunObservatoryOptions {
  runsDir?: string;
  config?: Partial<ObservatoryConfig>;
}

const TRACKED_STAGES: PipelineStage[] = ['crawl', 'audit', 'simulate', 'root-cause'];

function classifyErrorText(text: string, eventType?: string): FailureClassification {
  const lower = text.toLowerCase();
  if (eventType === 'schema-error' || lower.includes('zoderror')) return 'schema-validation';
  if (lower.includes('timed out') || lower.includes('timeout')) return 'timeout';
  if (
    lower.includes('econnrefused') ||
    lower.includes('err_connection_refused') ||
    lower.includes('err_connection_timed_out') ||
    lower.includes('err_name_not_resolved')
  ) {
    return 'target-unreachable';
  }
  if (lower.includes('ollama') || lower.includes('11434')) {
    if (lower.includes('json')) return 'ollama-invalid-json';
    return 'ollama-unavailable';
  }
  if (lower.includes('enoent') || lower.includes('not found')) return 'missing-prerequisite';
  if (
    lower.includes('browsertype.launch') ||
    lower.includes('target page, context or browser has been closed')
  ) {
    return 'browser-error';
  }
  return 'unknown';
}

function buildRecoverySteps(classification: FailureClassification, failingStage: PipelineStage | null): string[] {
  switch (classification) {
    case 'target-unreachable':
      return [
        'Verify the target web application is running and reachable from this machine.',
        'Check the URL, port, and firewall/VPN settings, then retry the failed stage.',
      ];
    case 'timeout':
      return [
        `Increase the stage timeout for "${failingStage ?? 'the failing stage'}" or reduce maxPages/maxDepth.`,
        'Check if the target app has slow network requests or infinite client-side loading states.',
      ];
    case 'schema-validation':
      return [
        'Inspect the malformed artifact or LLM output against its Zod schema in src/types/.',
        'Re-run the failing stage and check if an older manifest format is in runs/<runId>/.',
      ];
    case 'ollama-unavailable':
      return [
        'Start local Ollama (`ollama serve`) or verify OLLAMA_HOST in .env (default http://127.0.0.1:11434).',
        'Alternatively, run the stage without --ai to use deterministic offline mode.',
      ];
    case 'ollama-invalid-json':
      return [
        'Switch OLLAMA_MODEL to a stronger JSON-following model (e.g. qwen2.5-coder:7b or llama3.1:8b).',
        'Or disable --ai for deterministic output.',
      ];
    case 'missing-prerequisite':
      return [
        'Ensure prior pipeline stages completed and produced their artifacts in runs/<runId>/.',
        'For example, run Crawler (01-crawl-manifest.json) before Audit/Simulate, and Audit/Simulate before Root-Cause.',
      ];
    case 'browser-error':
      return [
        'Ensure Playwright Chromium is installed (`npx playwright install chromium`).',
        'Verify no other process is locking browser resources and retry.',
      ];
    case 'partial-coverage':
      return [
        'Inspect skipped routes/states in the stage report and check if specific URLs returned HTTP 4xx/5xx.',
        'Re-run the affected stage after fixing or excluding broken routes.',
      ];
    case 'healthy':
      return ['No recovery needed — all executed pipeline stages completed cleanly.'];
    default:
      return [
        `Inspect runs/<runId>/telemetry/events.jsonl for detailed error messages in stage "${failingStage ?? 'unknown'}".`,
        'Fix the underlying error and re-run the failing stage.',
      ];
  }
}

function buildStageMetrics(events: TelemetryEvent[], spans: StageSpan[]): StageMetric[] {
  return TRACKED_STAGES.map((stage) => {
    const stageSpans = spans.filter((s) => s.stage === stage);
    const stageEvents = events.filter((e) => e.stage === stage);
    const errors = stageEvents
      .filter((e) => e.eventType === 'stage-error' || e.eventType === 'schema-error')
      .map((e) => e.message);

    if (stageSpans.length === 0 && stageEvents.length === 0) {
      return { stage, attempts: 0, durationMs: 0, status: 'not-run', errors: [] };
    }

    const lastSpan = stageSpans[stageSpans.length - 1];
    const totalDuration = stageSpans.reduce((sum, s) => sum + s.durationMs, 0);
    return {
      stage,
      attempts: stageSpans.length || stageEvents.filter((e) => e.eventType === 'stage-start').length || 1,
      durationMs: totalDuration,
      status: lastSpan?.status ?? (errors.length > 0 ? 'error' : 'ok'),
      errors,
    };
  });
}

function formatDiagnosisMarkdown(report: ObservatoryReport): string {
  const lines = [
    `# Observatory Diagnosis — ${report.runId}`,
    '',
    `- **Generated At:** ${report.generatedAt}`,
    `- **Overall Health:** \`${report.overallHealth}\``,
    `- **Failing Stage:** ${report.failingStage ? `\`${report.failingStage}\`` : 'None'}`,
    `- **Classification:** \`${report.classification}\``,
    `- **Root Cause:** ${report.rootCause}`,
    '',
    '## Stage Metrics',
    '| Stage | Status | Attempts | Duration (ms) | Errors |',
    '| --- | --- | ---: | ---: | ---: |',
    ...report.stageMetrics.map(
      (m) => `| ${m.stage} | ${m.status} | ${m.attempts} | ${m.durationMs} | ${m.errors.length} |`
    ),
    '',
    '## Evidence',
    ...(report.evidence.length > 0 ? report.evidence.map((e) => `- ${e}`) : ['- No errors recorded.']),
    '',
    '## Recovery Steps',
    ...report.recoverySteps.map((s, idx) => `${idx + 1}. ${s}`),
  ];

  if (report.aiDiagnosis) {
    lines.push('', '## AI Diagnosis (Local Ollama)', report.aiDiagnosis);
  }

  return `${lines.join('\n')}\n`;
}

export async function runObservatory(
  runId: string,
  options: RunObservatoryOptions = {}
): Promise<ObservatoryReport> {
  const runsDir = options.runsDir ?? path.resolve('runs');
  const config = ObservatoryConfigSchema.parse(options.config ?? {});
  const runDir = resolveSafeRunDir(runsDir, runId);

  const events = await TelemetryLogger.readEvents(runsDir, runId);
  const traces = await TelemetryLogger.readTraces(runsDir, runId);
  const spans = traces?.spans ?? [];

  const auditReport = await loadAuditReport(runsDir, runId).catch(() => null);
  const simReport = await loadSimulationReport(runsDir, runId).catch(() => null);
  const rcReport = await loadRootCauseReport(runsDir, runId).catch(() => null);

  let crawlErrors = 0;
  try {
    const rawCrawl = await fs.readFile(path.join(runDir, '01-crawl-manifest.json'), 'utf8');
    const parsed = JSON.parse(rawCrawl) as { summary?: { errorsCount?: number } };
    crawlErrors = parsed.summary?.errorsCount ?? 0;
  } catch {
    // crawl manifest may not exist yet
  }

  const stageMetrics = buildStageMetrics(events, spans);
  const evidence: string[] = [];

  // Identify failing span/event
  const failedSpans = spans.filter((s) => s.status === 'error' || s.status === 'timeout');
  const errorEvents = events.filter((e) => e.eventType === 'stage-error' || e.eventType === 'schema-error');

  let overallHealth: ObservatoryReport['overallHealth'] = 'healthy';
  let failingStage: PipelineStage | null = null;
  let classification: FailureClassification = 'healthy';
  let rootCause = 'All executed pipeline stages completed without errors.';

  if (failedSpans.length > 0 || errorEvents.length > 0) {
    const lastFail = failedSpans[failedSpans.length - 1];
    const lastErrEv = errorEvents[errorEvents.length - 1];
    failingStage = lastFail?.stage ?? lastErrEv?.stage ?? null;
    const errMsg = lastFail?.errorMessage ?? lastErrEv?.message ?? 'Unknown stage failure';

    overallHealth = 'failed';
    classification = classifyErrorText(errMsg, lastErrEv?.eventType);
    rootCause = `Stage "${failingStage}" failed (${classification}): ${errMsg}`;
    for (const ev of errorEvents.slice(-5)) {
      evidence.push(`[${ev.stage} attempt ${ev.attempt}] ${ev.eventType}: ${ev.message}`);
    }
  } else if (
    crawlErrors > 0 ||
    auditReport?.status === 'partial' ||
    simReport?.status === 'partial' ||
    rcReport?.status === 'partial'
  ) {
    overallHealth = 'degraded';
    classification = 'partial-coverage';
    failingStage =
      crawlErrors > 0
        ? 'crawl'
        : auditReport?.status === 'partial'
          ? 'audit'
          : simReport?.status === 'partial'
            ? 'simulate'
            : 'root-cause';
    rootCause = `Pipeline completed with partial coverage in "${failingStage}".`;
    if (crawlErrors > 0) evidence.push(`Crawler recorded ${crawlErrors} route load error(s).`);
    if (auditReport?.coverage.skipped.length) {
      evidence.push(`Auditor skipped ${auditReport.coverage.skipped.length} route/state target(s).`);
    }
    if (simReport?.coverage.skipped.length) {
      evidence.push(`Simulator skipped ${simReport.coverage.skipped.length} route(s).`);
    }
  }

  const recoverySteps = buildRecoverySteps(classification, failingStage);

  let aiDiagnosis: string | null = null;
  const aiReview = { enabled: config.enableAi, available: false, message: null as string | null };

  if (config.enableAi) {
    const client = new OllamaClient({ host: config.ollamaHost, model: config.ollamaModel });
    const health = await client.checkHealth();
    if (!health.available || !health.modelInstalled) {
      aiReview.message = health.message ?? 'Ollama unavailable.';
    } else {
      aiReview.available = true;
      try {
        const res = await client.chatStructured({
          schema: AiObservatoryDiagnosisSchema,
          schemaName: 'ObservatoryDiagnosis',
          system: 'You are a pipeline reliability engineer. Summarize the pipeline health, failing stage, and best next step in 2-3 concise sentences.',
          prompt: `Health: ${overallHealth}\nFailingStage: ${failingStage ?? 'none'}\nClassification: ${classification}\nRootCause: ${rootCause}\nEvidence:\n${evidence.join('\n')}`,
        });
        aiDiagnosis = res.diagnosis;
      } catch (err) {
        aiReview.message = err instanceof Error ? err.message : 'AI diagnosis failed';
      }
    }
  }

  const report = ObservatoryReportSchema.parse({
    schemaVersion: '1.0',
    runId,
    generatedAt: new Date().toISOString(),
    overallHealth,
    failingStage,
    classification,
    rootCause,
    evidence,
    recoverySteps,
    stageMetrics,
    aiDiagnosis,
    aiReview,
  });

  await writeJsonAtomic(path.join(runDir, '07-observatory-report.json'), report);
  await fs.writeFile(path.join(runDir, 'diagnosis.md'), formatDiagnosisMarkdown(report), 'utf8');

  return report;
}

export async function loadObservatoryReport(
  runsDir: string,
  runId: string
): Promise<ObservatoryReport | null> {
  const runDir = resolveSafeRunDir(runsDir, runId);
  try {
    const raw = await fs.readFile(path.join(runDir, '07-observatory-report.json'), 'utf8');
    return ObservatoryReportSchema.parse(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
}
