import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createServer } from '../src/server.js';
import { CrawlerAgent } from '../src/agents/crawler.js';
import { runAudit, writeJsonAtomic } from '../src/agents/auditor.js';
import { AuditFindingsReportSchema } from '../src/types/auditor.js';
import { CrawlManifestSchema, type CrawlManifest } from '../src/types/crawler.js';
import { runAxeChecks } from '../src/agents/auditor/axeRunner.js';
import { createConfiguredContext, launchBrowser, safeCloseBrowser, safeCloseContext } from '../src/utils/browser.js';

let serverA: http.Server;
let baseUrlA: string;
let serverB: http.Server;
let baseUrlB: string;
let tmpRunsDir: string;

beforeAll(async () => {
  tmpRunsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'a11y-audit-tests-'));

  serverA = createServer();
  await new Promise<void>((resolve) => serverA.listen(0, '127.0.0.1', () => resolve()));
  baseUrlA = `http://127.0.0.1:${(serverA.address() as AddressInfo).port}`;

  serverB = createServer();
  await new Promise<void>((resolve) => serverB.listen(0, '127.0.0.1', () => resolve()));
  baseUrlB = `http://127.0.0.1:${(serverB.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await Promise.all([
    new Promise<void>((resolve, reject) => serverA.close((e) => (e ? reject(e) : resolve()))),
    new Promise<void>((resolve, reject) => serverB.close((e) => (e ? reject(e) : resolve()))),
  ]);
  await fs.rm(tmpRunsDir, { recursive: true, force: true }).catch(() => {});
});

async function makeSingleRouteManifest(runId: string, routeUrl: string): Promise<CrawlManifest> {
  const parsed = new URL(routeUrl);
  return CrawlManifestSchema.parse({
    runId,
    status: 'completed',
    startedAt: new Date().toISOString(),
    completedAt: new Date().toISOString(),
    durationMs: 10,
    config: {
      targetUrl: routeUrl,
      maxDepth: 0,
      maxPages: 1,
      sameOriginOnly: true,
      probeInteractiveStates: false,
      timeoutMs: 15000,
      captureScreenshots: false,
    },
    summary: {
      totalRoutes: 1,
      totalForms: 0,
      totalInteractiveElements: 0,
      totalPageStates: 1,
      totalInteractionPaths: 0,
      errorsCount: 0,
    },
    routes: [
      {
        url: routeUrl,
        path: parsed.pathname,
        title: 'Fixture',
        depth: 0,
        statusCode: 200,
        landmarks: [],
        headings: [],
        links: { internal: [], external: [] },
        forms: [],
        interactiveElements: [],
        pageStates: [
          {
            stateId: 'initial',
            label: 'Initial page load',
            triggerSelector: null,
            urlAfter: routeUrl,
            revealedDialogs: 0,
            revealedElements: 0,
          },
        ],
        screenshotDataUrl: null,
        error: null,
      },
    ],
    interactionPaths: [],
  });
}

describe('AuditorAgent integration', () => {
  it('detects unlabeled coupon input, skips fullName/shipping, audits promo modal state, and writes valid report', async () => {
    const crawler = new CrawlerAgent();
    const runId = 'crawl-demo-audit-1';
    const manifest = await crawler.run(
      {
        targetUrl: `${baseUrlA}/demo-target`,
        maxDepth: 2,
        maxPages: 10,
        probeInteractiveStates: true,
        captureScreenshots: false,
      },
      { runId }
    );

    const runDir = path.join(tmpRunsDir, runId);
    await writeJsonAtomic(path.join(runDir, '01-crawl-manifest.json'), manifest);

    const events: string[] = [];
    const report = await runAudit(runId, {
      runsDir: tmpRunsDir,
      config: { captureScreenshots: true },
      onEvent: (ev) => events.push(ev.type),
    });

    // Validate on-disk report with Zod
    const diskRaw = JSON.parse(await fs.readFile(path.join(runDir, '02-audit-findings.json'), 'utf8'));
    const validated = AuditFindingsReportSchema.parse(diskRaw);

    expect(validated.status).toBe('complete');
    expect(validated.coverage.routesAudited).toBe(3);
    expect(validated.coverage.statesAudited).toBeGreaterThanOrEqual(4);

    // On /demo-target/checkout, coupon has a placeholder attribute so axe-core 4.14.1
    // passes it on its `label` rule (brief Trap 3). Our custom-placeholder-only-label
    // check catches it as needs-review (WCAG 3.3.2).
    const couponFinding = validated.findings.find(
      (f) =>
        f.routeUrl.endsWith('/demo-target/checkout') &&
        f.ruleId === 'custom-placeholder-only-label' &&
        f.selector.includes('coupon')
    );
    expect(couponFinding).toBeDefined();
    expect(couponFinding!.status).toBe('needs-review');
    expect(couponFinding!.wcagRef).toContain('3.3.2');
    expect(couponFinding!.sourceTool).toBe('custom');
    expect(couponFinding!.screenshotPath).toBeTruthy();

    // Does NOT report fullName or shipping for missing label
    const badLabeled = validated.findings.filter(
      (f) =>
        f.routeUrl.endsWith('/demo-target/checkout') &&
        (f.ruleId === 'label' || f.ruleId === 'custom-placeholder-only-label') &&
        (f.selector.includes('full-name') ||
          f.selector.includes('fullName') ||
          f.selector.includes('shipping'))
    );
    expect(badLabeled).toHaveLength(0);

    // needs-review and best-practice are never counted as violations
    const actualViolations = validated.findings.filter((f) => f.status === 'violation').length;
    expect(validated.summary.byStatus.violation).toBe(actualViolations);
    expect(validated.findings.filter((f) => f.status === 'best-practice').every((f) => f.wcagRef.length === 0)).toBe(true);

    expect(events[0]).toBe('audit-started');
    expect(events).toContain('state-audited');
    expect(events[events.length - 1]).toBe('audit-finished');

    // Second run gives identical finding IDs
    const run2 = await runAudit(runId, {
      runsDir: tmpRunsDir,
      config: { captureScreenshots: false },
    });
    expect(run2.findings.map((f) => f.id)).toEqual(report.findings.map((f) => f.id));
  }, 60000);

  it('keeps finding IDs identical when the server port changes', async () => {
    const manifestA = await makeSingleRouteManifest(
      'crawl-port-a',
      `${baseUrlA}/demo-target/checkout`
    );
    const manifestB = await makeSingleRouteManifest(
      'crawl-port-b',
      `${baseUrlB}/demo-target/checkout`
    );

    const reportA = await runAudit('crawl-port-a', {
      runsDir: tmpRunsDir,
      manifest: manifestA,
      config: { captureScreenshots: false },
    });
    const reportB = await runAudit('crawl-port-b', {
      runsDir: tmpRunsDir,
      manifest: manifestB,
      config: { captureScreenshots: false },
    });

    expect(reportA.findings.length).toBeGreaterThan(0);
    expect(reportA.findings.map((f) => f.id)).toEqual(reportB.findings.map((f) => f.id));
  }, 45000);

  it('replays a closed modal state and finds an unlabeled input hidden inside it', async () => {
    const crawler = new CrawlerAgent();
    const runId = 'crawl-modal-fixture';
    const manifest = await crawler.run(
      {
        targetUrl: `${baseUrlA}/audit-fixtures/modal-hidden-input`,
        maxDepth: 0,
        maxPages: 1,
        probeInteractiveStates: true,
        captureScreenshots: false,
      },
      { runId }
    );

    const report = await runAudit(runId, {
      runsDir: tmpRunsDir,
      manifest,
      config: { captureScreenshots: false },
    });

    const modalFinding = report.findings.find(
      (f) => f.ruleId === 'label' && f.selector.includes('modal-unlabeled-code')
    );
    expect(modalFinding).toBeDefined();
    expect(modalFinding!.status).toBe('violation');
    expect(modalFinding!.wcagRef).toContain('4.1.2');
    expect(modalFinding!.severity).toBe('critical');
    expect(modalFinding!.stateId).not.toBe('initial');
  }, 45000);

  it('detects a truly unlabeled coupon input with axe rule label, WCAG 4.1.2, severity critical', async () => {
    const runId = 'crawl-axe-label-fixture';
    const url = `${baseUrlA}/audit-fixtures/unlabeled-no-placeholder`;
    const manifest = await makeSingleRouteManifest(runId, url);
    const report = await runAudit(runId, {
      runsDir: tmpRunsDir,
      manifest,
      config: { captureScreenshots: false },
    });

    const finding = report.findings.find(
      (f) => f.ruleId === 'label' && f.selector.includes('coupon-bare')
    );
    expect(finding).toBeDefined();
    expect(finding!.status).toBe('violation');
    expect(finding!.wcagRef).toContain('4.1.2');
    expect(finding!.severity).toBe('critical');

    expect(
      report.findings.filter(
        (f) =>
          f.ruleId === 'label' &&
          (f.selector.includes('full-name') || f.selector.includes('shipping'))
      )
    ).toHaveLength(0);
  }, 45000);

  it('marks report as partial when one page fails and still audits other pages', async () => {
    const runId = 'crawl-partial-test';
    const okUrl = `${baseUrlA}/demo-target/checkout`;
    const badUrl = `${baseUrlA}/audit-fixtures/broken-page`;
    const manifest = await makeSingleRouteManifest(runId, okUrl);
    manifest.routes.push({
      ...manifest.routes[0],
      url: badUrl,
      path: '/audit-fixtures/broken-page',
      pageStates: [
        {
          stateId: 'initial',
          label: 'Initial page load',
          triggerSelector: null,
          urlAfter: badUrl,
          revealedDialogs: 0,
          revealedElements: 0,
        },
      ],
    });
    manifest.summary.totalRoutes = 2;

    const report = await runAudit(runId, {
      runsDir: tmpRunsDir,
      manifest,
      config: { captureScreenshots: false },
    });

    expect(report.status).toBe('partial');
    expect(report.coverage.routesPlanned).toBe(2);
    expect(report.coverage.routesAudited).toBe(1);
    expect(report.coverage.skipped).toHaveLength(1);
    expect(report.coverage.skipped[0].routeUrl).toBe(badUrl);
    expect(report.findings.some((f) => f.ruleId === 'custom-placeholder-only-label' && f.selector.includes('coupon'))).toBe(true);
  }, 45000);

  it('handles all custom check fixtures accurately with zero false positives on good focus cases', async () => {
    const checkRoute = async (routePath: string) => {
      const url = `${baseUrlA}${routePath}`;
      const runId = `crawl-fx-${routePath.replace(/[^a-z0-9]/gi, '-')}`;
      const manifest = await makeSingleRouteManifest(runId, url);
      return runAudit(runId, {
        runsDir: tmpRunsDir,
        manifest,
        config: { captureScreenshots: false },
      });
    };

    const focusRemoved = await checkRoute('/audit-fixtures/focus-no-outline');
    expect(
      focusRemoved.findings.some((f) => f.ruleId === 'custom-focus-visible' && f.status === 'violation')
    ).toBe(true);

    const focusTextInput = await checkRoute('/audit-fixtures/focus-text-input');
    expect(
      focusTextInput.findings.some((f) => f.ruleId === 'custom-focus-visible' && f.status === 'needs-review')
    ).toBe(true);

    for (const goodFocusPath of [
      '/audit-fixtures/focus-box-shadow',
      '/audit-fixtures/focus-within-parent',
      '/audit-fixtures/focus-after',
      '/audit-fixtures/focus-default',
    ]) {
      const res = await checkRoute(goodFocusPath);
      expect(
        res.findings.filter((f) => f.ruleId === 'custom-focus-visible'),
        `Expected no focus finding on ${goodFocusPath}`
      ).toHaveLength(0);
    }

    const phBad = await checkRoute('/audit-fixtures/placeholder-bad');
    expect(phBad.findings.some((f) => f.ruleId === 'custom-placeholder-only-label' && f.status === 'needs-review')).toBe(true);
    const phGood = await checkRoute('/audit-fixtures/placeholder-good');
    expect(phGood.findings.filter((f) => f.ruleId === 'custom-placeholder-only-label')).toHaveLength(0);

    const linkBad = await checkRoute('/audit-fixtures/generic-link-bad');
    expect(linkBad.findings.some((f) => f.ruleId === 'custom-generic-link-text' && f.status === 'needs-review')).toBe(true);
    const linkGood = await checkRoute('/audit-fixtures/generic-link-good');
    expect(linkGood.findings.filter((f) => f.ruleId === 'custom-generic-link-text')).toHaveLength(0);

    const altBad = await checkRoute('/audit-fixtures/alt-bad');
    expect(altBad.findings.some((f) => f.ruleId === 'custom-suspicious-alt' && f.status === 'needs-review')).toBe(true);
    const altGood = await checkRoute('/audit-fixtures/alt-good');
    expect(altGood.findings.filter((f) => f.ruleId === 'custom-suspicious-alt')).toHaveLength(0);
  }, 120000);

  it('rejects path traversal and missing manifests on audit HTTP endpoints', async () => {
    const badRes = await fetch(`${baseUrlA}/api/audit/..%2Fsecret`, { method: 'POST' });
    expect(badRes.status).toBe(400);

    const missingRes = await fetch(`${baseUrlA}/api/audit/nonexistent-run-id`, { method: 'POST' });
    expect(missingRes.status).toBe(404);

    const getBad = await fetch(`${baseUrlA}/api/audit/..%2Fsecret`);
    expect(getBad.status).toBe(400);
  });

  it('closes the browser cleanly even if an error is thrown mid-audit', async () => {
    const browserModule = await import('../src/utils/browser.js');
    const closeSpy = vi.spyOn(browserModule, 'safeCloseBrowser');

    const badManifest = await makeSingleRouteManifest(
      'crawl-error-close',
      'http://127.0.0.1:4173/demo-target'
    );
    // Force an error right after context launch by using an invalid origin route
    badManifest.config.targetUrl = 'http://127.0.0.1:1/unreachable';
    badManifest.routes[0].url = 'http://127.0.0.1:1/unreachable';

    const report = await runAudit('crawl-error-close', {
      runsDir: tmpRunsDir,
      manifest: badManifest,
      config: { captureScreenshots: false, pageTimeoutMs: 2000 },
    });

    expect(report.status).toBe('failed');
    expect(closeSpy).toHaveBeenCalledTimes(1);
    closeSpy.mockRestore();
  }, 30000);

  it('audits our own dashboard with zero WCAG axe violations', async () => {
    const browser = await launchBrowser(true);
    let context: Awaited<ReturnType<typeof createConfiguredContext>> | null = null;
    try {
      context = await createConfiguredContext(browser);
      const page = await context.newPage();
      await page.goto(`${baseUrlA}/`, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(200);

      const crawlTabAudit = await runAxeChecks(page, `${baseUrlA}/`, 'initial');
      const crawlViolations = crawlTabAudit.findings.filter((f) => f.status === 'violation');
      expect(crawlViolations, JSON.stringify(crawlViolations, null, 2)).toHaveLength(0);

      // Switch to Audit Findings tab and verify zero violations there too
      await page.click('#mode-tab-audit');
      await page.waitForTimeout(100);
      const auditTabAudit = await runAxeChecks(page, `${baseUrlA}/`, 'audit-tab');
      const auditViolations = auditTabAudit.findings.filter((f) => f.status === 'violation');
      expect(auditViolations, JSON.stringify(auditViolations, null, 2)).toHaveLength(0);
    } finally {
      await safeCloseContext(context);
      await safeCloseBrowser(browser);
    }
  }, 45000);
});
