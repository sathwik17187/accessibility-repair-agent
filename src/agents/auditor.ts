import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { CrawlManifestSchema, type CrawlManifest, type DiscoveredRoute } from '../types/crawler.js';
import {
  AuditConfigSchema,
  AuditFindingsReportSchema,
  resolveSafeRunDir,
  type AuditConfig,
  type AuditEvent,
  type AuditFinding,
  type AuditFindingsReport,
  type SkippedAuditTarget,
} from '../types/auditor.js';
import {
  createConfiguredContext,
  launchBrowser,
  safeCloseBrowser,
  safeCloseContext,
  safeClosePage,
  waitForPageReady,
} from '../utils/browser.js';
import { runAxeChecks } from './auditor/axeRunner.js';
import { runCustomChecks } from './auditor/customChecks.js';
import { replayPageState } from './auditor/stateReplay.js';
import { computeSummary, deduplicateAndSortFindings } from './auditor/fingerprint.js';
import { applyAiReview } from './auditor/aiReview.js';

const require = createRequire(import.meta.url);

function getPlaywrightVersion(): string {
  try {
    const pkg = require('playwright/package.json') as { version?: string };
    return pkg.version ?? 'unknown';
  } catch {
    return 'unknown';
  }
}

export async function writeJsonAtomic(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  await fs.writeFile(tmpPath, JSON.stringify(data, null, 2), 'utf8');
  await fs.rename(tmpPath, filePath);
}

export async function loadManifestForRun(runsDir: string, runId: string): Promise<{
  runDir: string;
  manifest: CrawlManifest;
}> {
  const runDir = resolveSafeRunDir(runsDir, runId);
  const manifestPath = path.join(runDir, '01-crawl-manifest.json');
  let raw: string;
  try {
    raw = await fs.readFile(manifestPath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      const notFound = new Error(`Crawl manifest not found for run "${runId}".`);
      (notFound as Error & { code?: string }).code = 'ENOENT';
      throw notFound;
    }
    throw err;
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Crawl manifest for run "${runId}" is not valid JSON: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  const manifest = CrawlManifestSchema.parse(parsedJson);
  return { runDir, manifest };
}

export async function loadAuditReport(
  runsDir: string,
  runId: string
): Promise<AuditFindingsReport | null> {
  const runDir = resolveSafeRunDir(runsDir, runId);
  const reportPath = path.join(runDir, '02-audit-findings.json');
  try {
    const raw = await fs.readFile(reportPath, 'utf8');
    return AuditFindingsReportSchema.parse(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

async function captureFindingScreenshot(
  page: Page,
  finding: AuditFinding,
  screenshotsDir: string
): Promise<string | null> {
  const filename = `${finding.id}.png`;
  const targetPath = path.join(screenshotsDir, filename);

  // Skip re-capturing if already taken for this finding ID in another state
  try {
    await fs.access(targetPath);
    return `screenshots/${filename}`;
  } catch {
    // file doesn't exist yet
  }

  await fs.mkdir(screenshotsDir, { recursive: true });

  // Try element screenshot if visible and reasonably sized; fall back to viewport screenshot
  try {
    if (!finding.selector.includes(' >>> ')) {
      const locator = page.locator(finding.selector).first();
      const visible = await locator.isVisible({ timeout: 500 }).catch(() => false);
      if (visible) {
        const box = await locator.boundingBox().catch(() => null);
        const vp = page.viewportSize() ?? { width: 1280, height: 800 };
        if (box && box.width > 1 && box.height > 1 && box.width <= vp.width && box.height <= vp.height) {
          await locator.scrollIntoViewIfNeeded({ timeout: 1000 }).catch(() => {});
          await locator.screenshot({ path: targetPath, timeout: 2500, animations: 'disabled' });
          return `screenshots/${filename}`;
        }
      }
    }
  } catch {
    // fall through to page screenshot
  }

  try {
    await page.screenshot({ path: targetPath, fullPage: false, timeout: 3000, animations: 'disabled' });
    return `screenshots/${filename}`;
  } catch {
    return null;
  }
}

export interface RunAuditOptions {
  runsDir?: string;
  config?: Partial<AuditConfig>;
  onEvent?: (event: AuditEvent) => void;
  /** Optional custom manifest override (e.g. for unit tests). */
  manifest?: CrawlManifest;
  /** Optional fetch implementation for mocking Ollama in tests. */
  ollamaFetch?: typeof fetch;
}

export async function runAudit(
  runId: string,
  options: RunAuditOptions = {}
): Promise<AuditFindingsReport> {
  const runsDir = options.runsDir ?? path.resolve('runs');
  const runDir = resolveSafeRunDir(runsDir, runId);
  const config = AuditConfigSchema.parse({
    enableAi: process.env.AUDIT_AI_REVIEW === 'true',
    aiMaxItems: process.env.AUDIT_AI_MAX_ITEMS ? Number(process.env.AUDIT_AI_MAX_ITEMS) : 25,
    ...options.config,
  });

  const emit = options.onEvent ?? (() => {});
  const startedAt = new Date().toISOString();

  const manifest = options.manifest ?? (await loadManifestForRun(runsDir, runId)).manifest;
  const targetOrigin = new URL(manifest.config.targetUrl).origin;

  const routesPlanned = manifest.routes.length;
  const nonInitialStatesPlanned = (route: DiscoveredRoute) =>
    route.pageStates.filter((s) => s.stateId !== 'initial');
  const statesPlanned = manifest.routes.reduce(
    (sum, r) => sum + Math.max(1, r.pageStates.length),
    0
  );

  emit({
    type: 'audit-started',
    runId,
    routesPlanned,
    statesPlanned,
    timestamp: startedAt,
  });

  const rawFindings: AuditFinding[] = [];
  const skipped: SkippedAuditTarget[] = [];
  const screenshotsDir = path.join(runDir, 'screenshots');

  let routesAudited = 0;
  let statesAudited = 0;
  let axeVersion = 'unknown';

  let browser: Browser | null = null;
  let context: Awaited<ReturnType<typeof createConfiguredContext>> | null = null;

  try {
    browser = await launchBrowser(true);
    context = await createConfiguredContext(browser, {
      viewport: { width: 1280, height: 800 },
      reducedMotion: 'reduce',
    });

    for (const route of manifest.routes) {
      let routeOrigin: string;
      try {
        routeOrigin = new URL(route.url).origin;
      } catch {
        const reason = `Invalid route URL: ${route.url}`;
        skipped.push({ routeUrl: route.url, stateId: 'initial', reason });
        emit({
          type: 'page-skipped',
          runId,
          routeUrl: route.url,
          stateId: 'initial',
          reason,
          timestamp: new Date().toISOString(),
        });
        continue;
      }

      // Safety: visit only routes on the same origin as the crawl target
      if (routeOrigin !== targetOrigin) {
        const reason = `Skipped cross-origin route (${routeOrigin} !== ${targetOrigin}).`;
        skipped.push({ routeUrl: route.url, stateId: 'initial', reason });
        emit({
          type: 'page-skipped',
          runId,
          routeUrl: route.url,
          stateId: 'initial',
          reason,
          timestamp: new Date().toISOString(),
        });
        continue;
      }

      if (route.error) {
        const reason = `Crawler failed on this route: ${route.error}`;
        skipped.push({ routeUrl: route.url, stateId: 'initial', reason });
        emit({
          type: 'page-skipped',
          runId,
          routeUrl: route.url,
          stateId: 'initial',
          reason,
          timestamp: new Date().toISOString(),
        });
        continue;
      }

      const page = await context.newPage();
      try {
        const response = await page.goto(route.url, {
          waitUntil: 'domcontentloaded',
          timeout: config.pageTimeoutMs,
        });
        if (response && response.status() >= 400) {
          throw new Error(`HTTP ${response.status()} returned for ${route.url}`);
        }
        await waitForPageReady(page, config.pageTimeoutMs);

        // Initial state: axe-core + custom checks
        const axeOut = await runAxeChecks(page, route.url, 'initial');
        if (axeOut.axeVersion !== 'unknown') axeVersion = axeOut.axeVersion;

        const customOut = config.runCustomChecks
          ? await runCustomChecks(page, route.url, 'initial')
          : [];

        const initialFindings = [...axeOut.findings, ...customOut];

        if (config.captureScreenshots) {
          for (const f of initialFindings) {
            f.screenshotPath = await captureFindingScreenshot(page, f, screenshotsDir);
          }
        }

        rawFindings.push(...initialFindings);
        routesAudited++;
        statesAudited++;

        emit({
          type: 'page-audited',
          runId,
          routeUrl: route.url,
          findingsCount: initialFindings.length,
          timestamp: new Date().toISOString(),
        });

        // Replay each recorded non-initial state cleanly from reload
        for (const state of nonInitialStatesPlanned(route)) {
          const replay = await replayPageState(
            page,
            route.url,
            state,
            targetOrigin,
            config.stateTimeoutMs
          );
          if (!replay.replayed) {
            const reason = replay.reason ?? `Could not replay state "${state.stateId}".`;
            skipped.push({ routeUrl: route.url, stateId: state.stateId, reason });
            emit({
              type: 'page-skipped',
              runId,
              routeUrl: route.url,
              stateId: state.stateId,
              reason,
              timestamp: new Date().toISOString(),
            });
            continue;
          }

          const stateAxe = await runAxeChecks(page, route.url, state.stateId);
          if (stateAxe.axeVersion !== 'unknown') axeVersion = stateAxe.axeVersion;

          if (config.captureScreenshots) {
            for (const f of stateAxe.findings) {
              f.screenshotPath = await captureFindingScreenshot(page, f, screenshotsDir);
            }
          }

          rawFindings.push(...stateAxe.findings);
          statesAudited++;

          emit({
            type: 'state-audited',
            runId,
            routeUrl: route.url,
            stateId: state.stateId,
            findingsCount: stateAxe.findings.length,
            timestamp: new Date().toISOString(),
          });
        }
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err);
        skipped.push({ routeUrl: route.url, stateId: 'initial', reason });
        emit({
          type: 'page-skipped',
          runId,
          routeUrl: route.url,
          stateId: 'initial',
          reason,
          timestamp: new Date().toISOString(),
        });
      } finally {
        await safeClosePage(page);
      }
    }
  } finally {
    await safeCloseContext(context);
    await safeCloseBrowser(browser);
  }

  const deduped = deduplicateAndSortFindings(rawFindings);
  const summary = computeSummary(deduped);
  const reportStatus: AuditFindingsReport['status'] =
    routesAudited === 0 ? 'failed' : skipped.length > 0 ? 'partial' : 'complete';

  const baseReport: AuditFindingsReport = AuditFindingsReportSchema.parse({
    schemaVersion: '1.0',
    runId,
    status: reportStatus,
    startedAt,
    finishedAt: new Date().toISOString(),
    tools: {
      axeVersion,
      playwrightVersion: getPlaywrightVersion(),
      ollamaModel: null,
    },
    coverage: {
      routesPlanned,
      routesAudited,
      statesPlanned,
      statesAudited,
      skipped,
    },
    summary,
    aiReview: {
      enabled: config.enableAi,
      available: false,
      reviewed: 0,
      failed: 0,
      message: config.enableAi ? 'Pending Ollama review.' : 'AI review disabled.',
    },
    findings: deduped,
  });

  // Always save deterministic findings BEFORE starting Ollama so a slow/failing model never loses results
  const reportPath = path.join(runDir, '02-audit-findings.json');
  await writeJsonAtomic(reportPath, baseReport);

  let finalReport = baseReport;
  if (config.enableAi && deduped.length > 0) {
    const enriched = await applyAiReview(baseReport, {
      enabled: true,
      host: config.ollamaHost,
      model: config.ollamaModel,
      maxItems: config.aiMaxItems,
      fetchFn: options.ollamaFetch,
    });
    finalReport = AuditFindingsReportSchema.parse({
      ...enriched,
      finishedAt: new Date().toISOString(),
    });
    await writeJsonAtomic(reportPath, finalReport);
  } else if (config.enableAi) {
    finalReport = AuditFindingsReportSchema.parse({
      ...baseReport,
      aiReview: {
        enabled: true,
        available: false,
        reviewed: 0,
        failed: 0,
        message: 'No findings to review with AI.',
      },
      finishedAt: new Date().toISOString(),
    });
    await writeJsonAtomic(reportPath, finalReport);
  }

  emit({
    type: 'audit-finished',
    runId,
    status: finalReport.status,
    report: finalReport,
    timestamp: finalReport.finishedAt,
  });

  return finalReport;
}
