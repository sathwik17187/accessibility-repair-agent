import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import type { AuditFindingsReport } from '../types/auditor.js';
import { resolveSafeRunDir } from '../types/auditor.js';
import type { CrawlManifest } from '../types/crawler.js';
import type { SimulationIssue, SimulationReport } from '../types/simulator.js';
import {
  EvaluationConfigSchema,
  EvaluationReportSchema,
  type EvaluationConfig,
  type EvaluationCounts,
  type EvaluationEvent,
  type EvaluationReport,
  type IssueDiffEntry,
} from '../types/evaluator.js';
import { loadAuditReport, loadManifestForRun, runAudit, writeJsonAtomic } from './auditor.js';
import { loadSimulationReport, runSimulation } from './simulator.js';
import { loadRepairReport } from './repair.js';

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

const DISCLAIMER =
  'Zero automated violations or regressions does not mean the application is fully accessible or WCAG compliant. Manual accessibility review and assistive-technology testing are still required.';

function routePathOf(rawUrl: string): string {
  try {
    const p = new URL(rawUrl).pathname || '/';
    return p.length > 1 && p.endsWith('/') ? p.slice(0, -1) : p;
  } catch {
    return rawUrl || '/';
  }
}

function simIssueKey(issue: SimulationIssue): string {
  return `${issue.category}\n${routePathOf(issue.routeUrl)}\n${issue.selector.trim()}`;
}

function countReport(
  audit: AuditFindingsReport | null,
  sim: SimulationReport | null
): EvaluationCounts {
  return {
    auditFindingsCount: audit?.findings.length ?? 0,
    auditViolationsCount: audit?.summary.byStatus.violation ?? 0,
    auditNeedsReviewCount: audit?.summary.byStatus['needs-review'] ?? 0,
    auditBestPracticeCount: audit?.summary.byStatus['best-practice'] ?? 0,
    simulationIssuesCount: sim?.issues.length ?? 0,
  };
}

/**
 * Deterministically compares baseline vs after audit & simulation reports.
 * Uses Agent 2's stable SHA-256 IDs for audit findings and (category + routePath + selector)
 * keys for simulation issues so port changes never cause false diffs.
 */
export function diffEvaluationReports(
  baselineAudit: AuditFindingsReport | null,
  afterAudit: AuditFindingsReport | null,
  baselineSim: SimulationReport | null,
  afterSim: SimulationReport | null
): {
  diff: EvaluationReport['diff'];
  metrics: EvaluationReport['metrics'];
  baseline: EvaluationCounts;
  after: EvaluationCounts;
} {
  const entries: IssueDiffEntry[] = [];

  const beforeAuditMap = new Map((baselineAudit?.findings ?? []).map((f) => [f.id, f]));
  const afterAuditMap = new Map((afterAudit?.findings ?? []).map((f) => [f.id, f]));

  const resolvedAuditIds: string[] = [];
  const persistentAuditIds: string[] = [];
  const regressedAuditIds: string[] = [];

  for (const [id, f] of beforeAuditMap) {
    if (afterAuditMap.has(id)) {
      persistentAuditIds.push(id);
      entries.push({
        id,
        source: 'audit',
        outcome: 'persistent',
        routePath: routePathOf(f.routeUrl),
        ruleOrCategory: f.ruleId,
        severity: f.severity,
        selector: f.selector,
        status: f.status,
        title: f.title,
      });
    } else {
      resolvedAuditIds.push(id);
      entries.push({
        id,
        source: 'audit',
        outcome: 'resolved',
        routePath: routePathOf(f.routeUrl),
        ruleOrCategory: f.ruleId,
        severity: f.severity,
        selector: f.selector,
        status: f.status,
        title: f.title,
      });
    }
  }

  for (const [id, f] of afterAuditMap) {
    if (!beforeAuditMap.has(id)) {
      regressedAuditIds.push(id);
      entries.push({
        id,
        source: 'audit',
        outcome: 'regressed',
        routePath: routePathOf(f.routeUrl),
        ruleOrCategory: f.ruleId,
        severity: f.severity,
        selector: f.selector,
        status: f.status,
        title: f.title,
      });
    }
  }

  const beforeSimMap = new Map((baselineSim?.issues ?? []).map((i) => [simIssueKey(i), i]));
  const afterSimMap = new Map((afterSim?.issues ?? []).map((i) => [simIssueKey(i), i]));

  const resolvedSimIds: string[] = [];
  const persistentSimIds: string[] = [];
  const regressedSimIds: string[] = [];

  for (const [key, issue] of beforeSimMap) {
    if (afterSimMap.has(key)) {
      persistentSimIds.push(issue.id);
      entries.push({
        id: issue.id,
        source: 'simulation',
        outcome: 'persistent',
        routePath: routePathOf(issue.routeUrl),
        ruleOrCategory: issue.category,
        severity: issue.severity,
        selector: issue.selector,
        status: null,
        title: issue.title,
      });
    } else {
      resolvedSimIds.push(issue.id);
      entries.push({
        id: issue.id,
        source: 'simulation',
        outcome: 'resolved',
        routePath: routePathOf(issue.routeUrl),
        ruleOrCategory: issue.category,
        severity: issue.severity,
        selector: issue.selector,
        status: null,
        title: issue.title,
      });
    }
  }

  for (const [key, issue] of afterSimMap) {
    if (!beforeSimMap.has(key)) {
      regressedSimIds.push(issue.id);
      entries.push({
        id: issue.id,
        source: 'simulation',
        outcome: 'regressed',
        routePath: routePathOf(issue.routeUrl),
        ruleOrCategory: issue.category,
        severity: issue.severity,
        selector: issue.selector,
        status: null,
        title: issue.title,
      });
    }
  }

  const baseline = countReport(baselineAudit, baselineSim);
  const after = countReport(afterAudit, afterSim);
  const totalBefore = baseline.auditFindingsCount + baseline.simulationIssuesCount;
  const totalAfter = after.auditFindingsCount + after.simulationIssuesCount;
  const totalResolved = resolvedAuditIds.length + resolvedSimIds.length;
  const resolutionRate =
    totalBefore > 0 ? Number((totalResolved / totalBefore).toFixed(4)) : 1;

  return {
    baseline,
    after,
    diff: {
      resolvedAuditIds: resolvedAuditIds.sort(),
      persistentAuditIds: persistentAuditIds.sort(),
      regressedAuditIds: regressedAuditIds.sort(),
      resolvedSimIds: resolvedSimIds.sort(),
      persistentSimIds: persistentSimIds.sort(),
      regressedSimIds: regressedSimIds.sort(),
      entries,
    },
    metrics: {
      auditResolvedCount: resolvedAuditIds.length,
      auditPersistentCount: persistentAuditIds.length,
      auditRegressedCount: regressedAuditIds.length,
      simResolvedCount: resolvedSimIds.length,
      simPersistentCount: persistentSimIds.length,
      simRegressedCount: regressedSimIds.length,
      netChange: totalAfter - totalBefore,
      resolutionRate,
    },
  };
}

export function renderEvaluationMarkdown(report: EvaluationReport): string {
  const lines: string[] = [
    `# Accessibility Evaluation Report — \`${report.runId}\``,
    '',
    `- **Status**: \`${report.status}\``,
    `- **Evaluated URL**: ${report.servedUrl ?? 'N/A'}`,
    `- **Net Change**: ${report.metrics.netChange > 0 ? '+' : ''}${report.metrics.netChange}`,
    `- **Resolution Rate**: ${(report.metrics.resolutionRate * 100).toFixed(1)}%`,
    '',
    '## Before vs After',
    '',
    '| Metric | Before | After |',
    '|---|---|---|',
    `| Audit findings (total) | ${report.baseline.auditFindingsCount} | ${report.after.auditFindingsCount} |`,
    `| Audit violations | ${report.baseline.auditViolationsCount} | ${report.after.auditViolationsCount} |`,
    `| Audit needs-review | ${report.baseline.auditNeedsReviewCount} | ${report.after.auditNeedsReviewCount} |`,
    `| Audit best-practice | ${report.baseline.auditBestPracticeCount} | ${report.after.auditBestPracticeCount} |`,
    `| Simulation issues | ${report.baseline.simulationIssuesCount} | ${report.after.simulationIssuesCount} |`,
    '',
    '## Diff Summary',
    '',
    `- **Resolved**: ${report.metrics.auditResolvedCount} audit, ${report.metrics.simResolvedCount} simulation`,
    `- **Persistent**: ${report.metrics.auditPersistentCount} audit, ${report.metrics.simPersistentCount} simulation`,
    `- **Regressed**: ${report.metrics.auditRegressedCount} audit, ${report.metrics.simRegressedCount} simulation`,
    '',
  ];

  if (report.diff.entries.length > 0) {
    lines.push('## Detailed Changes', '', '| Outcome | Source | Severity | Rule / Category | Route | Selector |', '|---|---|---|---|---|---|');
    for (const e of report.diff.entries) {
      lines.push(`| ${e.outcome} | ${e.source} | ${e.severity} | \`${e.ruleOrCategory}\` | \`${e.routePath}\` | \`${e.selector}\` |`);
    }
    lines.push('');
  }

  lines.push(`> ${report.disclaimer}`, '');
  return lines.join('\n');
}

function rebaseManifestToOrigin(manifest: CrawlManifest, newOrigin: string): CrawlManifest {
  const rewrite = (rawUrl: string): string => {
    try {
      const parsed = new URL(rawUrl);
      const target = new URL(newOrigin);
      parsed.protocol = target.protocol;
      parsed.host = target.host;
      return parsed.toString();
    } catch {
      return rawUrl;
    }
  };

  return {
    ...manifest,
    config: {
      ...manifest.config,
      targetUrl: rewrite(manifest.config.targetUrl),
    },
    routes: manifest.routes.map((r) => ({
      ...r,
      url: rewrite(r.url),
      links: {
        internal: r.links.internal.map(rewrite),
        external: r.links.external,
      },
      pageStates: r.pageStates.map((s) => ({
        ...s,
        urlAfter: rewrite(s.urlAfter),
      })),
    })),
    interactionPaths: manifest.interactionPaths.map((p) => ({
      ...p,
      routeUrl: rewrite(p.routeUrl),
    })),
  };
}

export async function startIsolatedStaticServer(rootDir: string): Promise<{
  server: http.Server;
  origin: string;
  close: () => Promise<void>;
}> {
  const resolvedRoot = path.resolve(rootDir);
  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(reqUrl.pathname);
      if (pathname === '/' || pathname.endsWith('/')) {
        pathname += 'index.html';
      }
      const rel = pathname.replace(/^\/+/, '');
      let filePath = path.resolve(resolvedRoot, rel);
      const relCheck = path.relative(resolvedRoot, filePath);
      if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Forbidden');
        return;
      }

      let data: Buffer;
      try {
        data = await fs.readFile(filePath);
      } catch {
        // Fallback to index.html for extension-less SPA routes
        if (!path.extname(filePath)) {
          filePath = path.join(resolvedRoot, 'index.html');
          data = await fs.readFile(filePath);
        } else {
          res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
          res.end('Not found');
          return;
        }
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': STATIC_MIME[ext] ?? 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal error');
    }
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const addr = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${addr.port}`;

  return {
    server,
    origin,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
      }),
  };
}

export async function loadEvaluationReport(
  runsDir: string,
  runId: string
): Promise<EvaluationReport | null> {
  const runDir = resolveSafeRunDir(runsDir, runId);
  const reportPath = path.join(runDir, '06-evaluation-report.json');
  try {
    const raw = await fs.readFile(reportPath, 'utf8');
    return EvaluationReportSchema.parse(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export interface RunEvaluatorOptions {
  runsDir?: string;
  config?: Partial<EvaluationConfig>;
  onEvent?: (event: EvaluationEvent) => void;
  manifest?: CrawlManifest;
  baselineAudit?: AuditFindingsReport | null;
  baselineSimulation?: SimulationReport | null;
}

export async function runEvaluator(
  runId: string,
  options: RunEvaluatorOptions = {}
): Promise<EvaluationReport> {
  const runsDir = options.runsDir ?? path.resolve('runs');
  const runDir = resolveSafeRunDir(runsDir, runId);
  const config = EvaluationConfigSchema.parse(options.config ?? {});
  const emit = options.onEvent ?? (() => {});
  const startedAt = new Date().toISOString();

  emit({ type: 'eval-started', runId, timestamp: startedAt });

  const manifest = options.manifest ?? (await loadManifestForRun(runsDir, runId)).manifest;
  const baselineAudit =
    options.baselineAudit !== undefined ? options.baselineAudit : await loadAuditReport(runsDir, runId);
  const baselineSim =
    options.baselineSimulation !== undefined
      ? options.baselineSimulation
      : await loadSimulationReport(runsDir, runId);

  if (!baselineAudit && !baselineSim) {
    const err = new Error(`No baseline audit or simulation report found for run "${runId}".`);
    (err as Error & { code?: string }).code = 'ENOENT';
    throw err;
  }

  let staticHandle: Awaited<ReturnType<typeof startIsolatedStaticServer>> | null = null;
  let servedOrigin: string;

  try {
    if (config.targetUrl) {
      servedOrigin = new URL(config.targetUrl).origin;
    } else {
      let staticDir = config.staticDir;
      if (!staticDir) {
        const repair = await loadRepairReport(runsDir, runId).catch(() => null);
        staticDir = repair?.isolatedWorkspaceDir;
      }
      if (!staticDir) {
        throw new Error(
          'No targetUrl, staticDir, or isolatedWorkspaceDir from 05-repairs.json available to evaluate.'
        );
      }
      staticHandle = await startIsolatedStaticServer(staticDir);
      servedOrigin = staticHandle.origin;
    }

    emit({ type: 'eval-serving', runId, servedUrl: servedOrigin, timestamp: new Date().toISOString() });

    const rebasedManifest = rebaseManifestToOrigin(manifest, servedOrigin);
    const evalRunsDir = path.join(runDir, 'evaluation');
    await fs.mkdir(path.join(evalRunsDir, runId), { recursive: true });
    await writeJsonAtomic(path.join(evalRunsDir, runId, '01-crawl-manifest.json'), rebasedManifest);

    // Re-run Auditor against the patched target into evaluation/ so baseline files stay intact
    emit({ type: 'eval-auditing', runId, timestamp: new Date().toISOString() });
    const afterAudit = baselineAudit
      ? await runAudit(runId, {
          runsDir: evalRunsDir,
          manifest: rebasedManifest,
          config: {
            captureScreenshots: config.captureScreenshots,
            pageTimeoutMs: config.pageTimeoutMs,
            enableAi: false,
          },
        })
      : null;

    // Re-run Simulator when enabled and baseline exists
    let afterSim: SimulationReport | null = null;
    if (config.runSimulation && baselineSim) {
      emit({ type: 'eval-simulating', runId, timestamp: new Date().toISOString() });
      afterSim = await runSimulation(runId, {
        runsDir: evalRunsDir,
        config: {
          captureScreenshots: config.captureScreenshots,
          pageTimeoutMs: config.pageTimeoutMs,
          enableAi: false,
        },
      });
    }

    const { baseline, after, diff, metrics } = diffEvaluationReports(
      baselineAudit,
      afterAudit,
      baselineSim,
      afterSim
    );

    const hasRegressions = metrics.auditRegressedCount > 0 || metrics.simRegressedCount > 0;
    const hasResolved = metrics.auditResolvedCount > 0 || metrics.simResolvedCount > 0;
    const hasFailedStage = afterAudit?.status === 'failed' || afterSim?.status === 'failed';
    const hasPartialStage = afterAudit?.status === 'partial' || afterSim?.status === 'partial';

    const status: EvaluationReport['status'] = hasFailedStage
      ? 'failed'
      : hasRegressions
        ? 'regressed'
        : hasPartialStage
          ? 'partial'
          : hasResolved
            ? 'improved'
            : 'unchanged';

    const report = EvaluationReportSchema.parse({
      schemaVersion: '1.0',
      runId,
      status,
      startedAt,
      finishedAt: new Date().toISOString(),
      servedUrl: servedOrigin,
      baseline,
      after,
      metrics,
      diff,
      disclaimer: DISCLAIMER,
    });

    await writeJsonAtomic(path.join(runDir, '06-evaluation-report.json'), report);
    await fs.writeFile(path.join(runDir, 'report.md'), renderEvaluationMarkdown(report), 'utf8');

    emit({
      type: 'eval-finished',
      runId,
      status: report.status,
      report,
      timestamp: report.finishedAt,
    });

    return report;
  } finally {
    if (staticHandle) {
      await staticHandle.close();
    }
  }
}
