import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { AxeBuilder } from '@axe-core/playwright';
import { z } from 'zod';
import { resolveSafeChildDir, validateTargetUrl } from '../core/inputLoader.js';
import { redactData, redactString } from '../core/redact.js';
import { TamperEvidentAuditLog } from '../core/auditLog.js';

export const DeepA11yFindingSchema = z.object({
  id: z.string(),
  url: z.string(),
  ruleId: z.string(),
  status: z.enum(['violation', 'needs-review']),
  severity: z.enum(['critical', 'serious', 'moderate', 'minor']),
  wcagRef: z.array(z.string()),
  viewportOrTheme: z.string(),
  selector: z.string(),
  evidence: z.string().max(500),
  remediation: z.string(),
});
export type DeepA11yFinding = z.infer<typeof DeepA11yFindingSchema>;

export const DeepA11yReportSchema = z.object({
  schemaVersion: z.literal('1.0'),
  scanId: z.string(),
  generatedAt: z.string(),
  urlsPlanned: z.number().int().min(0),
  urlsChecked: z.number().int().min(0),
  skipped: z.array(z.object({ url: z.string(), reason: z.string() })),
  summary: z.object({
    totalFindings: z.number().int().min(0),
    violations: z.number().int().min(0),
    needsReview: z.number().int().min(0),
    byRule: z.record(z.string(), z.number().int().min(0)),
  }),
  findings: z.array(DeepA11yFindingSchema),
  disclaimer: z.string(),
});
export type DeepA11yReport = z.infer<typeof DeepA11yReportSchema>;

const NAME_SHIM = 'window.__name = window.__name || function(t) { return t; };';

const DISCLAIMER =
  'Deep automated checks cover additional viewports, themes, media, and motion signals, but zero findings does not mean full WCAG compliance. Manual review is still required.';

function computeId(ruleId: string, rawUrl: string, context: string, selector: string): string {
  let routePath = rawUrl;
  try {
    routePath = new URL(rawUrl).pathname || '/';
  } catch {
    // keep rawUrl
  }
  const digest = crypto
    .createHash('sha256')
    .update(`${ruleId}\n${routePath}\n${context}\n${selector}`, 'utf8')
    .digest('hex')
    .slice(0, 16);
  return `deep-${digest}`;
}

function flattenTarget(target: unknown): string {
  if (typeof target === 'string') return target.trim();
  if (Array.isArray(target)) return target.map(flattenTarget).filter(Boolean).join(' >>> ');
  return String(target ?? '').trim();
}

async function waitReady(page: Page, timeoutMs: number): Promise<void> {
  await page.waitForLoadState('domcontentloaded', { timeout: timeoutMs }).catch(() => {});
  await page.waitForTimeout(150);
}

async function runContrastForScheme(
  browser: Browser,
  url: string,
  colorScheme: 'light' | 'dark',
  timeoutMs: number
): Promise<DeepA11yFinding[]> {
  const findings: DeepA11yFinding[] = [];
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    colorScheme,
  });
  await context.addInitScript(NAME_SHIM);
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await waitReady(page, timeoutMs);

    const axe = await new AxeBuilder({ page }).withRules(['color-contrast']).analyze();
    for (const rule of axe.violations) {
      for (const node of rule.nodes) {
        const selector = flattenTarget(node.target) || 'document';
        findings.push({
          id: computeId(`deep-contrast-${colorScheme}`, url, colorScheme, selector),
          url,
          ruleId: `deep-contrast-${colorScheme}`,
          status: 'violation',
          severity: 'serious',
          wcagRef: ['1.4.3'],
          viewportOrTheme: `color-scheme:${colorScheme}`,
          selector,
          evidence: redactString(node.failureSummary || node.html || '').value.slice(0, 499),
          remediation: `Adjust foreground/background contrast in ${colorScheme} mode to meet at least 4.5:1 (3:1 for large text).`,
        });
      }
    }
  } finally {
    await context.close().catch(() => {});
  }
  return findings;
}

async function runReflowCheck(
  browser: Browser,
  url: string,
  timeoutMs: number
): Promise<DeepA11yFinding[]> {
  const findings: DeepA11yFinding[] = [];
  const context = await browser.newContext({ viewport: { width: 320, height: 640 } });
  await context.addInitScript(NAME_SHIM);
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await waitReady(page, timeoutMs);

    const overflow = await page.evaluate(() => {
      const doc = document.documentElement;
      const scrollW = Math.max(doc.scrollWidth, document.body?.scrollWidth ?? 0);
      const innerW = window.innerWidth;
      const culprits: string[] = [];
      if (scrollW > innerW + 1) {
        document.querySelectorAll('body *').forEach((el) => {
          const rect = el.getBoundingClientRect();
          if (rect.right > innerW + 2 && culprits.length < 3) {
            const id = el.id ? `#${el.id}` : el.tagName.toLowerCase();
            culprits.push(`${id} (right=${Math.round(rect.right)}px)`);
          }
        });
      }
      return { scrollW, innerW, culprits };
    });

    if (overflow.scrollW > overflow.innerW + 1) {
      findings.push({
        id: computeId('deep-reflow-overflow', url, '320x640', 'document'),
        url,
        ruleId: 'deep-reflow-overflow',
        status: 'violation',
        severity: 'serious',
        wcagRef: ['1.4.10'],
        viewportOrTheme: '320x640',
        selector: overflow.culprits[0] ?? 'document',
        evidence: `Horizontal overflow at 320px viewport: scrollWidth=${overflow.scrollW}px > innerWidth=${overflow.innerW}px. Culprits: ${overflow.culprits.join(', ') || 'none'}`,
        remediation: 'Use responsive widths (max-width: 100%, flex/grid wrapping) so content reflows at 320px without horizontal scrolling.',
      });
    }
  } finally {
    await context.close().catch(() => {});
  }
  return findings;
}

async function runMobileTargetSizeCheck(
  browser: Browser,
  url: string,
  timeoutMs: number
): Promise<DeepA11yFinding[]> {
  const findings: DeepA11yFinding[] = [];
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  await context.addInitScript(NAME_SHIM);
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await waitReady(page, timeoutMs);

    const smallTargets = await page.evaluate(() => {
      const results: Array<{ selector: string; width: number; height: number }> = [];
      document.querySelectorAll('a[href], button, input, select, textarea, [role="button"]').forEach((el) => {
        const htmlEl = el as HTMLElement;
        const style = window.getComputedStyle(htmlEl);
        if (style.display === 'none' || style.visibility === 'hidden') return;
        const rect = htmlEl.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;
        if (rect.width < 24 || rect.height < 24) {
          const sel = htmlEl.id ? `#${htmlEl.id}` : htmlEl.tagName.toLowerCase();
          results.push({
            selector: sel,
            width: Math.round(rect.width),
            height: Math.round(rect.height),
          });
        }
      });
      return results.slice(0, 20);
    });

    for (const t of smallTargets) {
      findings.push({
        id: computeId('deep-mobile-target-size', url, '390x844', t.selector),
        url,
        ruleId: 'deep-mobile-target-size',
        status: 'needs-review',
        severity: 'moderate',
        wcagRef: ['2.5.8'],
        viewportOrTheme: '390x844',
        selector: t.selector,
        evidence: `Interactive control renders at ${t.width}x${t.height}px (< 24x24px minimum target size).`,
        remediation: 'Increase padding or min-width/min-height to at least 24x24 CSS px (44x44 recommended on touch).',
      });
    }
  } finally {
    await context.close().catch(() => {});
  }
  return findings;
}

async function runMediaAndMotionChecks(
  browser: Browser,
  url: string,
  timeoutMs: number
): Promise<DeepA11yFinding[]> {
  const findings: DeepA11yFinding[] = [];
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    reducedMotion: 'reduce',
  });
  await context.addInitScript(NAME_SHIM);
  const page = await context.newPage();
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
    await waitReady(page, timeoutMs);

    const mediaIssues = await page.evaluate(() => {
      const items: Array<{ ruleId: string; status: 'violation' | 'needs-review'; selector: string; evidence: string; wcagRef: string[]; severity: 'serious' | 'moderate'; remediation: string }> = [];

      document.querySelectorAll('video').forEach((v) => {
        const sel = v.id ? `#${v.id}` : 'video';
        const hasCaptions = Boolean(v.querySelector('track[kind="captions"], track[kind="subtitles"]'));
        if (!hasCaptions) {
          items.push({
            ruleId: 'deep-video-missing-captions',
            status: 'violation',
            selector: sel,
            evidence: '<video> element has no <track kind="captions"> child.',
            wcagRef: ['1.2.2'],
            severity: 'serious',
            remediation: 'Add a <track kind="captions" src="..." srclang="en"> element for prerecorded video.',
          });
        }
        if (v.hasAttribute('autoplay') && !v.hasAttribute('muted') && !v.hasAttribute('controls')) {
          items.push({
            ruleId: 'deep-media-autoplay-uncontrolled',
            status: 'violation',
            selector: sel,
            evidence: '<video> has autoplay without muted or controls.',
            wcagRef: ['1.4.2'],
            severity: 'serious',
            remediation: 'Remove autoplay, or add muted and visible pause/stop controls.',
          });
        }
      });

      document.querySelectorAll('audio[autoplay]').forEach((a) => {
        if (!a.hasAttribute('controls')) {
          const sel = a.id ? `#${a.id}` : 'audio';
          items.push({
            ruleId: 'deep-media-autoplay-uncontrolled',
            status: 'violation',
            selector: sel,
            evidence: '<audio> has autoplay without controls.',
            wcagRef: ['1.4.2'],
            severity: 'serious',
            remediation: 'Remove autoplay or provide visible pause/mute controls.',
          });
        }
      });

      // Check running infinite/long animations under prefers-reduced-motion: reduce
      if (typeof document.getAnimations === 'function') {
        const running = document.getAnimations().filter((anim) => {
          if (anim.playState !== 'running') return false;
          const timing = anim.effect?.getComputedTiming?.();
          if (!timing) return false;
          return timing.iterations === Infinity || Number(timing.endTime ?? 0) > 5000;
        });
        for (const anim of running.slice(0, 5)) {
          const target = (anim.effect as KeyframeEffect | null)?.target as Element | null;
          const sel = target?.id ? `#${target.id}` : target?.tagName?.toLowerCase() ?? 'document';
          items.push({
            ruleId: 'deep-reduced-motion-ignored',
            status: 'needs-review',
            selector: sel,
            evidence: 'Long or infinite animation continues running when prefers-reduced-motion: reduce is active.',
            wcagRef: ['2.3.3', '2.2.2'],
            severity: 'moderate',
            remediation: 'Wrap non-essential animations inside @media (prefers-reduced-motion: no-preference) or disable them under reduce.',
          });
        }
      }

      return items;
    });

    for (const m of mediaIssues) {
      findings.push({
        id: computeId(m.ruleId, url, 'reduced-motion', m.selector),
        url,
        ruleId: m.ruleId,
        status: m.status,
        severity: m.severity,
        wcagRef: m.wcagRef,
        viewportOrTheme: 'reduced-motion:reduce',
        selector: m.selector,
        evidence: m.evidence,
        remediation: m.remediation,
      });
    }
  } finally {
    await context.close().catch(() => {});
  }
  return findings;
}

export interface RunDeepA11yOptions {
  scanId?: string;
  runsDir?: string;
  urls: string[];
  timeoutMs?: number;
}

/**
 * Optional Phase 5 deeper accessibility checks (kept separate from the Cybersecurity UI).
 */
export async function runDeepA11yChecks(
  options: RunDeepA11yOptions
): Promise<DeepA11yReport> {
  const scanId = options.scanId ?? `a11y-deep-${Date.now()}`;
  const runsDir = options.runsDir ?? path.resolve('runs');
  const scanDir = resolveSafeChildDir(runsDir, scanId);
  const timeoutMs = options.timeoutMs ?? 20000;

  await fs.mkdir(scanDir, { recursive: true });
  const auditLog = new TamperEvidentAuditLog(path.join(scanDir, 'audit.jsonl'));
  await auditLog.append('deep-a11y-started', { scanId, urlCount: options.urls.length });

  const uniqueUrls = Array.from(new Set(options.urls.map((u) => u.trim()).filter(Boolean)));
  const findings: DeepA11yFinding[] = [];
  const skipped: Array<{ url: string; reason: string }> = [];
  let urlsChecked = 0;

  let browser: Browser | null = null;
  try {
    browser = await chromium.launch({ headless: true });

    for (const rawUrl of uniqueUrls) {
      let parsed: URL;
      try {
        parsed = validateTargetUrl(rawUrl);
      } catch (err) {
        skipped.push({ url: rawUrl, reason: err instanceof Error ? err.message : String(err) });
        continue;
      }

      try {
        const cleanUrl = parsed.toString();
        const [light, dark, reflow, mobile, media] = await Promise.all([
          runContrastForScheme(browser, cleanUrl, 'light', timeoutMs),
          runContrastForScheme(browser, cleanUrl, 'dark', timeoutMs),
          runReflowCheck(browser, cleanUrl, timeoutMs),
          runMobileTargetSizeCheck(browser, cleanUrl, timeoutMs),
          runMediaAndMotionChecks(browser, cleanUrl, timeoutMs),
        ]);
        findings.push(...light, ...dark, ...reflow, ...mobile, ...media);
        urlsChecked++;
      } catch (err) {
        skipped.push({ url: rawUrl, reason: err instanceof Error ? err.message : String(err) });
      }
    }
  } finally {
    if (browser) await browser.close().catch(() => {});
  }

  const byId = new Map<string, DeepA11yFinding>();
  for (const f of findings) {
    if (!byId.has(f.id)) byId.set(f.id, f);
  }
  const deduped = Array.from(byId.values());

  const byRule: Record<string, number> = {};
  for (const f of deduped) byRule[f.ruleId] = (byRule[f.ruleId] ?? 0) + 1;

  const report = redactData(
    DeepA11yReportSchema.parse({
      schemaVersion: '1.0',
      scanId,
      generatedAt: new Date().toISOString(),
      urlsPlanned: uniqueUrls.length,
      urlsChecked,
      skipped,
      summary: {
        totalFindings: deduped.length,
        violations: deduped.filter((f) => f.status === 'violation').length,
        needsReview: deduped.filter((f) => f.status === 'needs-review').length,
        byRule,
      },
      findings: deduped,
      disclaimer: DISCLAIMER,
    })
  ).value;

  const outPath = path.join(scanDir, 'a11y-deep.json');
  await fs.writeFile(outPath, JSON.stringify(report, null, 2), 'utf8');
  await auditLog.append('deep-a11y-finished', {
    scanId,
    urlsChecked,
    totalFindings: report.summary.totalFindings,
  });

  return report;
}
