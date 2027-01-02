import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { chromium, type Browser } from 'playwright';
import { z } from 'zod';
import { loadFromAgentRun, resolveSafeChildDir, validateTargetUrl } from '../core/inputLoader.js';
import { redactData, redactString } from '../core/redact.js';
import { TamperEvidentAuditLog } from '../core/auditLog.js';

export const ScreenReaderDiffResultSchema = z.object({
  routePath: z.string(),
  beforeSnapshot: z.string(),
  afterSnapshot: z.string(),
  addedLines: z.array(z.string()),
  removedLines: z.array(z.string()),
  regressionWarnings: z.array(z.string()),
});
export type ScreenReaderDiffResult = z.infer<typeof ScreenReaderDiffResultSchema>;

export const ScreenReaderDiffReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  scanId: z.string(),
  generatedAt: z.string(),
  beforeSource: z.string(),
  afterSource: z.string(),
  summary: z.object({
    routesCompared: z.number().int().min(0),
    totalAddedAnnouncements: z.number().int().min(0),
    totalRemovedAnnouncements: z.number().int().min(0),
    totalRegressionWarnings: z.number().int().min(0),
  }),
  routes: z.array(ScreenReaderDiffResultSchema),
  disclaimer: z.string(),
});
export type ScreenReaderDiffReport = z.infer<typeof ScreenReaderDiffReportSchema>;

const STATIC_MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
};

const NAME_SHIM = 'window.__name = window.__name || function(t) { return t; };';
const DISCLAIMER =
  'ariaSnapshot diffs approximate what assistive technologies announce, but do not replace manual testing with NVDA, VoiceOver, or JAWS.';

function normalizeSnapshot(raw: string): string {
  const redacted = redactString(raw).value;
  return redacted
    .replace(/http:\/\/127\.0\.0\.1:\d+/g, 'http://127.0.0.1:PORT')
    .replace(/http:\/\/localhost:\d+/g, 'http://localhost:PORT')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+$/, ''))
    .filter((line) => line.trim().length > 0)
    .join('\n');
}

function detectLostAnnouncements(removed: string[], added: string[]): string[] {
  const warnings: string[] = [];
  const addedJoined = added.join('\n');

  for (const line of removed) {
    // Match named accessibility roles like `- textbox "Coupon code"`, `- img "Logo"`, `- link "Guide"`
    const namedMatch = /^(\s*-\s*(?:textbox|button|link|img|heading|dialog|combobox|checkbox|radio)\s+)"([^"]+)"/.exec(line);
    if (!namedMatch) continue;
    const rolePrefix = namedMatch[1].trim();
    const name = namedMatch[2];
    const stillHasName = addedJoined.includes(`"${name}"`);
    const sameRoleWithoutName = added.some((a) => {
      const trimmed = a.trim();
      return trimmed === rolePrefix.replace(/^-\s*/, '- ') && !trimmed.includes('"');
    });
    if (!stillHasName && sameRoleWithoutName) {
      warnings.push(`Possible lost accessible name: "${name}" removed from ${rolePrefix.replace(/^-\s*/, '')}.`);
    } else if (!stillHasName && !added.some((a) => a.trim().startsWith(rolePrefix.replace(/^-\s*/, '- ')))) {
      warnings.push(`Removed named element: ${rolePrefix.replace(/^-\s*/, '')} "${name}".`);
    }
  }
  return warnings;
}

export function diffSnapshots(routePath: string, beforeRaw: string, afterRaw: string): ScreenReaderDiffResult {
  const beforeNorm = normalizeSnapshot(beforeRaw);
  const afterNorm = normalizeSnapshot(afterRaw);

  const beforeLines = beforeNorm ? beforeNorm.split('\n') : [];
  const afterLines = afterNorm ? afterNorm.split('\n') : [];

  const beforeCounts = new Map<string, number>();
  for (const l of beforeLines) beforeCounts.set(l, (beforeCounts.get(l) ?? 0) + 1);
  const afterCounts = new Map<string, number>();
  for (const l of afterLines) afterCounts.set(l, (afterCounts.get(l) ?? 0) + 1);

  const removedLines: string[] = [];
  for (const l of beforeLines) {
    const aCount = afterCounts.get(l) ?? 0;
    if (aCount > 0) {
      afterCounts.set(l, aCount - 1);
    } else {
      removedLines.push(l);
    }
  }

  const afterCounts2 = new Map<string, number>();
  for (const l of afterLines) afterCounts2.set(l, (afterCounts2.get(l) ?? 0) + 1);
  const addedLines: string[] = [];
  for (const l of afterLines) {
    const bCount = beforeCounts.get(l) ?? 0;
    if (bCount > 0) {
      beforeCounts.set(l, bCount - 1);
    } else {
      addedLines.push(l);
    }
  }

  const regressionWarnings = detectLostAnnouncements(removedLines, addedLines);

  return {
    routePath,
    beforeSnapshot: beforeNorm,
    afterSnapshot: afterNorm,
    addedLines,
    removedLines,
    regressionWarnings,
  };
}

async function startTempStaticServer(rootDir: string): Promise<{ origin: string; close: () => Promise<void> }> {
  const resolved = path.resolve(rootDir);
  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
      let pathname = decodeURIComponent(reqUrl.pathname);
      if (pathname === '/' || pathname.endsWith('/')) pathname += 'index.html';
      const filePath = path.resolve(resolved, pathname.replace(/^\/+/, ''));
      const rel = path.relative(resolved, filePath);
      if (rel.startsWith('..') || path.isAbsolute(rel)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }
      const data = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': STATIC_MIME[ext] ?? 'application/octet-stream' });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end('Not found');
    }
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    origin,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

async function captureAriaSnapshot(browser: Browser, url: string, timeoutMs: number): Promise<string> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  await context.addInitScript(NAME_SHIM);
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await page.waitForTimeout(150);
    return await page.locator('body').ariaSnapshot({ timeout: timeoutMs });
  } finally {
    await context.close().catch(() => {});
  }
}

export interface RunScreenReaderDiffOptions {
  scanId?: string;
  runsDir?: string;
  beforeUrl?: string;
  beforeDir?: string;
  afterUrl?: string;
  afterDir?: string;
  fromRunId?: string;
  agentRunsDir?: string;
  routes?: string[];
  timeoutMs?: number;
}

/**
 * Optional Phase 7 before/after screen-reader (ariaSnapshot) diff.
 * Accepts direct URLs/dirs or an optional read-only `--from-run <runId>`.
 */
export async function runScreenReaderDiff(
  options: RunScreenReaderDiffOptions
): Promise<ScreenReaderDiffReport> {
  const scanId = options.scanId ?? `sr-diff-${Date.now()}`;
  const runsDir = options.runsDir ?? path.resolve('runs');
  const scanDir = resolveSafeChildDir(runsDir, scanId);
  const timeoutMs = options.timeoutMs ?? 20000;

  await fs.mkdir(scanDir, { recursive: true });
  const auditLog = new TamperEvidentAuditLog(path.join(scanDir, 'audit.jsonl'));

  let beforeDir = options.beforeDir;
  let afterDir = options.afterDir;
  let beforeOrigin = options.beforeUrl ? validateTargetUrl(options.beforeUrl).origin : undefined;
  let afterOrigin = options.afterUrl ? validateTargetUrl(options.afterUrl).origin : undefined;
  const routes = options.routes && options.routes.length > 0 ? options.routes : ['/'];

  if (options.fromRunId && !afterOrigin && !afterDir) {
    const imported = await loadFromAgentRun(options.fromRunId, options.agentRunsDir);
    const repairs = imported.files.repairs as { sourceDir?: string; isolatedWorkspaceDir?: string } | null;
    if (repairs?.sourceDir && !beforeDir && !beforeOrigin) beforeDir = repairs.sourceDir;
    if (repairs?.isolatedWorkspaceDir) afterDir = repairs.isolatedWorkspaceDir;
  }

  let beforeSrv: Awaited<ReturnType<typeof startTempStaticServer>> | null = null;
  let afterSrv: Awaited<ReturnType<typeof startTempStaticServer>> | null = null;
  let browser: Browser | null = null;

  try {
    if (!beforeOrigin) {
      if (!beforeDir) throw new Error('Provide beforeUrl, beforeDir, or fromRunId with repair sourceDir.');
      beforeSrv = await startTempStaticServer(beforeDir);
      beforeOrigin = beforeSrv.origin;
    }
    if (!afterOrigin) {
      if (!afterDir) throw new Error('Provide afterUrl, afterDir, or fromRunId with isolatedWorkspaceDir.');
      afterSrv = await startTempStaticServer(afterDir);
      afterOrigin = afterSrv.origin;
    }

    await auditLog.append('screen-reader-diff-started', { scanId, routesCount: routes.length });

    browser = await chromium.launch({ headless: true });
    const results: ScreenReaderDiffResult[] = [];
    for (const rawPath of routes) {
      const routePath = rawPath.startsWith('/') ? rawPath : `/${rawPath}`;
      const beforeSnap = await captureAriaSnapshot(browser, `${beforeOrigin}${routePath}`, timeoutMs);
      const afterSnap = await captureAriaSnapshot(browser, `${afterOrigin}${routePath}`, timeoutMs);
      results.push(diffSnapshots(routePath, beforeSnap, afterSnap));
    }

    const report = redactData(
      ScreenReaderDiffReportSchema.parse({
        schemaVersion: '1.0',
        scanId,
        generatedAt: new Date().toISOString(),
        beforeSource: beforeDir ?? beforeOrigin,
        afterSource: afterDir ?? afterOrigin,
        summary: {
          routesCompared: results.length,
          totalAddedAnnouncements: results.reduce((s, r) => s + r.addedLines.length, 0),
          totalRemovedAnnouncements: results.reduce((s, r) => s + r.removedLines.length, 0),
          totalRegressionWarnings: results.reduce((s, r) => s + r.regressionWarnings.length, 0),
        },
        routes: results,
        disclaimer: DISCLAIMER,
      })
    ).value;

    await fs.writeFile(
      path.join(scanDir, 'a11y-screen-reader-diff.json'),
      JSON.stringify(report, null, 2),
      'utf8'
    );
    await auditLog.append('screen-reader-diff-finished', {
      scanId,
      routesCompared: report.summary.routesCompared,
      regressionWarnings: report.summary.totalRegressionWarnings,
    });

    return report;
  } finally {
    if (browser) await browser.close().catch(() => {});
    if (beforeSrv) await beforeSrv.close();
    if (afterSrv) await afterSrv.close();
  }
}
