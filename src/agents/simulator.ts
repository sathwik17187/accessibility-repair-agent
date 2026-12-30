import fs from 'node:fs/promises';
import path from 'node:path';
import type { Browser, Page } from 'playwright';
import { type DiscoveredRoute } from '../types/crawler.js';
import {
  AiSimObservationSchema,
  SimulationConfigSchema,
  SimulationReportSchema,
  type SimulationConfig,
  type SimulationEvent,
  type SimulationIssue,
  type SimulationReport,
  type SimulationScenarioResult,
  type SkippedSimulationTarget,
} from '../types/simulator.js';
import { resolveSafeRunDir } from '../types/auditor.js';
import { loadManifestForRun, writeJsonAtomic } from './auditor.js';
import {
  createConfiguredContext,
  launchBrowser,
  safeCloseBrowser,
  safeCloseContext,
  safeClosePage,
  waitForPageReady,
} from '../utils/browser.js';
import { OllamaClient } from '../llm/ollamaClient.js';

export interface RunSimulationOptions {
  runsDir?: string;
  config?: Partial<SimulationConfig>;
  onEvent?: (event: SimulationEvent) => void;
}

export async function loadSimulationReport(
  runsDir: string,
  runId: string
): Promise<SimulationReport | null> {
  const runDir = resolveSafeRunDir(runsDir, runId);
  const reportPath = path.join(runDir, '03-simulation-report.json');
  try {
    const raw = await fs.readFile(reportPath, 'utf8');
    return SimulationReportSchema.parse(JSON.parse(raw));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

async function captureSimScreenshot(
  page: Page,
  issueId: string,
  screenshotsDir: string
): Promise<string | null> {
  const filename = `${issueId}.png`;
  const targetPath = path.join(screenshotsDir, filename);
  try {
    await fs.mkdir(screenshotsDir, { recursive: true });
    await page.screenshot({ path: targetPath, fullPage: false });
    return `screenshots/${filename}`;
  } catch {
    return null;
  }
}

export async function runSimulation(
  runId: string,
  options: RunSimulationOptions = {}
): Promise<SimulationReport> {
  const runsDir = options.runsDir ?? path.resolve('runs');
  const config = SimulationConfigSchema.parse(options.config ?? {});
  const emit = options.onEvent ?? (() => {});
  const startedAt = new Date().toISOString();

  const { runDir, manifest } = await loadManifestForRun(runsDir, runId);
  const screenshotsDir = path.join(runDir, 'screenshots');

  const routes = manifest.routes.filter((r) => !r.error);
  const skipped: SkippedSimulationTarget[] = manifest.routes
    .filter((r) => Boolean(r.error))
    .map((r) => ({ routeUrl: r.url, reason: r.error ?? 'Crawl failed' }));

  emit({
    type: 'sim-started',
    runId,
    routesPlanned: routes.length,
    timestamp: startedAt,
  });

  const scenarios: SimulationScenarioResult[] = [];
  const issues: SimulationIssue[] = [];
  let issueCounter = 0;
  let routesSimulated = 0;

  const nextIssueId = () => `sim-${++issueCounter}`;

  let browser: Browser | null = null;
  try {
    browser = await launchBrowser();
    const context = await createConfiguredContext(browser);

    try {
      for (const route of routes) {
        emit({
          type: 'route-sim-started',
          runId,
          routeUrl: route.url,
          timestamp: new Date().toISOString(),
        });

        const page = await context.newPage();
        try {
          const response = await page.goto(route.url, {
            waitUntil: 'domcontentloaded',
            timeout: config.pageTimeoutMs,
          });
          if (response && response.status() >= 400) {
            const reason = `HTTP ${response.status()}`;
            skipped.push({ routeUrl: route.url, reason });
            emit({
              type: 'route-skipped',
              runId,
              routeUrl: route.url,
              reason,
              timestamp: new Date().toISOString(),
            });
            continue;
          }
          await waitForPageReady(page);
          routesSimulated++;

          // 1. Keyboard-only navigation scenario
          const kbResult = await runKeyboardNavigationScenario(
            page,
            route,
            config,
            screenshotsDir,
            nextIssueId
          );
          scenarios.push(kbResult.scenario);
          issues.push(...kbResult.issues);
          emit({
            type: 'scenario-finished',
            runId,
            scenario: kbResult.scenario,
            timestamp: new Date().toISOString(),
          });

          // 2. Form completion & validation scenarios
          for (let fIdx = 0; fIdx < route.forms.length; fIdx++) {
            await page.goto(route.url, {
              waitUntil: 'domcontentloaded',
              timeout: config.pageTimeoutMs,
            });
            await waitForPageReady(page);

            const formResult = await runFormValidationScenario(
              page,
              route,
              fIdx,
              config,
              screenshotsDir,
              nextIssueId
            );
            scenarios.push(formResult.scenario);
            issues.push(...formResult.issues);
            emit({
              type: 'scenario-finished',
              runId,
              scenario: formResult.scenario,
              timestamp: new Date().toISOString(),
            });
          }

          // 3. Modal & dialog operation scenarios
          const modalTriggers = route.interactiveElements
            .filter((el) => el.kind === 'modal-trigger')
            .slice(0, 3);
          for (let mIdx = 0; mIdx < modalTriggers.length; mIdx++) {
            await page.goto(route.url, {
              waitUntil: 'domcontentloaded',
              timeout: config.pageTimeoutMs,
            });
            await waitForPageReady(page);

            const modalResult = await runModalOperationScenario(
              page,
              route,
              modalTriggers[mIdx],
              mIdx,
              config,
              screenshotsDir,
              nextIssueId
            );
            scenarios.push(modalResult.scenario);
            issues.push(...modalResult.issues);
            emit({
              type: 'scenario-finished',
              runId,
              scenario: modalResult.scenario,
              timestamp: new Date().toISOString(),
            });
          }
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          skipped.push({ routeUrl: route.url, reason });
          emit({
            type: 'route-skipped',
            runId,
            routeUrl: route.url,
            reason,
            timestamp: new Date().toISOString(),
          });
        } finally {
          await safeClosePage(page);
        }
      }
    } finally {
      await safeCloseContext(context);
    }
  } finally {
    await safeCloseBrowser(browser);
  }

  // Optional local Ollama AI usability observation enrichment
  const aiReview = await enrichIssuesWithOllama(issues, config);

  const byCategory: Record<string, number> = {};
  const bySeverity: Record<string, number> = {};
  for (const issue of issues) {
    byCategory[issue.category] = (byCategory[issue.category] ?? 0) + 1;
    bySeverity[issue.severity] = (bySeverity[issue.severity] ?? 0) + 1;
  }

  const scenariosFailed = scenarios.filter((s) => s.status === 'failed').length;
  const status: SimulationReport['status'] =
    routesSimulated === 0 && routes.length > 0
      ? 'failed'
      : skipped.length > 0
        ? 'partial'
        : 'complete';

  const report = SimulationReportSchema.parse({
    schemaVersion: '1.0',
    runId,
    status,
    startedAt,
    finishedAt: new Date().toISOString(),
    coverage: {
      routesPlanned: routes.length,
      routesSimulated,
      scenariosExecuted: scenarios.length,
      scenariosFailed,
      skipped,
    },
    summary: {
      totalIssues: issues.length,
      byCategory,
      bySeverity,
    },
    aiReview,
    scenarios,
    issues,
  });

  await writeJsonAtomic(path.join(runDir, '03-simulation-report.json'), report);

  emit({
    type: 'sim-finished',
    runId,
    status: report.status,
    report,
    timestamp: report.finishedAt,
  });

  return report;
}

async function runKeyboardNavigationScenario(
  page: Page,
  route: DiscoveredRoute,
  config: SimulationConfig,
  screenshotsDir: string,
  nextIssueId: () => string
): Promise<{ scenario: SimulationScenarioResult; issues: SimulationIssue[] }> {
  const startMs = Date.now();
  const scenarioId = `kb-${Buffer.from(route.path).toString('base64url').slice(0, 12)}`;
  const logs: string[] = [];
  const issues: SimulationIssue[] = [];

  const focusableCount = await page.evaluate(() => {
    const els = document.querySelectorAll(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
    );
    return Array.from(els).filter((el) => {
      if (el.closest('dialog:not([open]), [hidden], [aria-hidden="true"]')) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }).length;
  });

  logs.push(`Detected ${focusableCount} visible focusable elements.`);
  const maxSteps = Math.min(config.maxTabSteps, Math.max(focusableCount + 4, 8));

  await page.evaluate(() => {
    (window as unknown as Record<string, unknown>).__simPrevEl = null;
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  });

  let sameElementStreak = 0;
  let trapReported = false;
  const invisibleReportedFor = new Set<string>();
  const visitedSelectors = new Set<string>();
  let stepsExecuted = 0;

  for (let step = 0; step < maxSteps; step++) {
    await page.keyboard.press('Tab');
    await page.waitForTimeout(40);
    stepsExecuted++;

    const active = await page.evaluate(() => {
      const el = document.activeElement;
      const win = window as unknown as Record<string, unknown>;
      if (!el || el === document.body || el === document.documentElement) {
        win.__simPrevEl = null;
        return { isBody: true, sameAsPrev: false, selector: 'body', tag: 'body', hasFocusIndicator: true };
      }

      const buildUniqueSelector = (node: Element): string => {
        if (node.id) return `#${CSS.escape(node.id)}`;
        const parts: string[] = [];
        let curr: Element | null = node;
        let depth = 0;
        while (curr && curr.nodeType === 1 && depth < 5) {
          if (curr.id) {
            parts.unshift(`#${CSS.escape(curr.id)}`);
            break;
          }
          let seg = curr.tagName.toLowerCase();
          const parent: Element | null = curr.parentElement;
          if (parent) {
            const sibs = Array.from(parent.children).filter((c) => c.tagName === curr!.tagName);
            if (sibs.length > 1) seg += `:nth-of-type(${sibs.indexOf(curr) + 1})`;
          }
          parts.unshift(seg);
          curr = parent;
          depth++;
        }
        return parts.join(' > ');
      };

      const sameAsPrev = win.__simPrevEl === el;
      win.__simPrevEl = el;

      const selector = buildUniqueSelector(el);
      const style = window.getComputedStyle(el);
      const outlineWidth = parseFloat(style.outlineWidth || '0');
      const hasOutline = style.outlineStyle !== 'none' && outlineWidth > 0;
      const hasShadow = style.boxShadow !== 'none' && style.boxShadow.trim() !== '';
      const afterStyle = window.getComputedStyle(el, '::after');
      const beforeStyle = window.getComputedStyle(el, '::before');
      const hasPseudoRing =
        (afterStyle.content !== 'none' && afterStyle.opacity !== '0' && (parseFloat(afterStyle.borderTopWidth || '0') > 0 || parseFloat(afterStyle.outlineWidth || '0') > 0)) ||
        (beforeStyle.content !== 'none' && beforeStyle.opacity !== '0' && (parseFloat(beforeStyle.borderTopWidth || '0') > 0 || parseFloat(beforeStyle.outlineWidth || '0') > 0));

      return {
        isBody: false,
        sameAsPrev,
        selector,
        tag: el.tagName.toLowerCase(),
        hasFocusIndicator: hasOutline || hasShadow || hasPseudoRing,
      };
    });

    if (active.isBody) {
      if (focusableCount > 0 && step === 0) {
        const id = nextIssueId();
        const screenshotPath = config.captureScreenshots
          ? await captureSimScreenshot(page, id, screenshotsDir)
          : null;
        issues.push({
          id,
          routeUrl: route.url,
          scenarioId,
          category: 'focus-lost',
          severity: 'serious',
          title: 'Initial Tab did not move focus to any interactive element',
          description: `Page has ${focusableCount} focusable controls, but pressing Tab left focus on <body>.`,
          selector: 'body',
          stepIndex: step,
          evidence: `focusableCount=${focusableCount}, activeElement=body`,
          screenshotPath,
          aiObservation: null,
        });
        logs.push(`Step ${step + 1}: Focus remained on <body> despite ${focusableCount} focusable controls.`);
      }
      sameElementStreak = 0;
      continue;
    }

    visitedSelectors.add(active.selector);

    if (!active.hasFocusIndicator && !invisibleReportedFor.has(active.selector)) {
      invisibleReportedFor.add(active.selector);
      const id = nextIssueId();
      const screenshotPath = config.captureScreenshots
        ? await captureSimScreenshot(page, id, screenshotsDir)
        : null;
      issues.push({
        id,
        routeUrl: route.url,
        scenarioId,
        category: 'focus-invisible',
        severity: 'serious',
        title: `Missing visible focus indicator on ${active.selector}`,
        description: `Focused element ${active.selector} has outline: none and no box-shadow focus ring.`,
        selector: active.selector,
        stepIndex: step,
        evidence: `Tab step ${step + 1} focused ${active.selector} with no outline or box-shadow`,
        screenshotPath,
        aiObservation: null,
      });
      logs.push(`Step ${step + 1}: Focus on ${active.selector} has no visible outline/box-shadow.`);
    }

    if (active.sameAsPrev) {
      sameElementStreak++;
    } else {
      sameElementStreak = 1;
    }

    if (!trapReported && focusableCount >= 2 && sameElementStreak >= 3) {
      // Confirm with Shift+Tab using exact DOM node identity
      await page.keyboard.press('Shift+Tab');
      await page.waitForTimeout(40);
      const stillSameNode = await page.evaluate(() => {
        const win = window as unknown as Record<string, unknown>;
        return win.__simPrevEl === document.activeElement;
      });
      if (stillSameNode) {
        trapReported = true;
        const id = nextIssueId();
        const screenshotPath = config.captureScreenshots
          ? await captureSimScreenshot(page, id, screenshotsDir)
          : null;
        issues.push({
          id,
          routeUrl: route.url,
          scenarioId,
          category: 'keyboard-trap',
          severity: 'critical',
          title: `Keyboard trap detected at ${active.selector}`,
          description: `Focus remained trapped on ${active.selector} across repeated Tab and Shift+Tab presses.`,
          selector: active.selector,
          stepIndex: step,
          evidence: `Stuck on ${active.selector} for ${sameElementStreak} Tab presses and Shift+Tab`,
          screenshotPath,
          aiObservation: null,
        });
        logs.push(`Step ${step + 1}: Keyboard trap confirmed on ${active.selector}.`);
        break;
      }
    }
  }

  logs.push(`Visited ${visitedSelectors.size} unique focusable selectors in ${stepsExecuted} Tab steps.`);

  return {
    scenario: {
      scenarioId,
      routeUrl: route.url,
      type: 'keyboard-navigation',
      name: `Keyboard navigation (${route.path || '/'})`,
      status: issues.length > 0 ? 'failed' : 'passed',
      stepsExecuted,
      durationMs: Date.now() - startMs,
      logs,
      issuesCount: issues.length,
    },
    issues,
  };
}

async function runFormValidationScenario(
  page: Page,
  route: DiscoveredRoute,
  formIndex: number,
  config: SimulationConfig,
  screenshotsDir: string,
  nextIssueId: () => string
): Promise<{ scenario: SimulationScenarioResult; issues: SimulationIssue[] }> {
  const startMs = Date.now();
  const form = route.forms[formIndex];
  const scenarioId = `form-${formIndex + 1}-${Buffer.from(route.path).toString('base64url').slice(0, 8)}`;
  const logs: string[] = [];
  const issues: SimulationIssue[] = [];
  let stepsExecuted = 0;

  try {
    const formCheck = await page.evaluate((selector) => {
      const formEl = document.querySelector(selector);
      if (!formEl) return { found: false, noValidate: false };
      return {
        found: true,
        noValidate: formEl.hasAttribute('novalidate'),
      };
    }, form.selector);

    if (!formCheck.found) {
      return {
        scenario: {
          scenarioId,
          routeUrl: route.url,
          type: 'form-validation',
          name: `Form validation (${form.selector})`,
          status: 'skipped',
          stepsExecuted: 0,
          durationMs: Date.now() - startMs,
          logs: [`Form ${form.selector} was not found on reload.`],
          issuesCount: 0,
        },
        issues: [],
      };
    }

    const submitSelector = form.submitButtons[0]?.selector;
    if (submitSelector) {
      stepsExecuted++;
      // Intercept navigation so empty submit doesn't navigate away mid-check if form has no required constraints
      await page.evaluate((sel) => {
        const f = document.querySelector(sel);
        if (f) {
          f.addEventListener('submit', (e) => {
            if (!f.hasAttribute('data-sim-allow-submit')) {
              e.preventDefault();
            }
          }, { once: true });
        }
      }, form.selector);

      await page.locator(submitSelector).first().click({ timeout: config.actionTimeoutMs });
      await page.waitForTimeout(150);
      logs.push(`Clicked submit button ${submitSelector} with empty fields.`);

      const validationState = await page.evaluate((sel) => {
        const f = document.querySelector(sel);
        if (!f) return null;
        const fields = Array.from(f.querySelectorAll('input, select, textarea'));
        const invalidCount = fields.filter((el) => (el as HTMLInputElement).validity && !(el as HTMLInputElement).validity.valid).length;
        const ariaInvalidCount = fields.filter((el) => el.getAttribute('aria-invalid') === 'true').length;
        const hasLiveOrAlert = Boolean(
          document.querySelector('[role="alert"], [aria-live="assertive"], [aria-live="polite"]')
        );
        const visibleErrorText = Array.from(f.querySelectorAll('.error, .error-message, .invalid-feedback, [data-error]'))
          .some((el) => {
            const st = window.getComputedStyle(el);
            return st.display !== 'none' && st.visibility !== 'hidden' && (el.textContent || '').trim().length > 0;
          });
        return {
          noValidate: f.hasAttribute('novalidate'),
          invalidCount,
          ariaInvalidCount,
          hasLiveOrAlert,
          visibleErrorText,
        };
      }, form.selector);

      if (
        validationState &&
        validationState.noValidate &&
        validationState.visibleErrorText &&
        !validationState.hasLiveOrAlert &&
        validationState.ariaInvalidCount === 0
      ) {
        const id = nextIssueId();
        const screenshotPath = config.captureScreenshots
          ? await captureSimScreenshot(page, id, screenshotsDir)
          : null;
        issues.push({
          id,
          routeUrl: route.url,
          scenarioId,
          category: 'form-validation-unannounced',
          severity: 'serious',
          title: `Form validation error is not announced to assistive technology (${form.selector})`,
          description: 'Custom validation rendered a visible error message without aria-invalid="true", role="alert", or aria-live.',
          selector: form.selector,
          stepIndex: stepsExecuted,
          evidence: JSON.stringify(validationState),
          screenshotPath,
          aiObservation: null,
        });
        logs.push('Custom validation rendered visual errors without aria-invalid or live-region announcement.');
      }
    }

    // Fill sample values into inputs to verify interactive completion
    for (const field of form.fields.slice(0, 6)) {
      const loc = page.locator(field.selector).first();
      if (!(await loc.isVisible({ timeout: 500 }).catch(() => false))) continue;
      stepsExecuted++;
      if (field.tag === 'select') {
        await loc.selectOption({ index: 0 }).catch(() => {});
        logs.push(`Selected option in ${field.selector}`);
      } else if (field.type === 'checkbox' || field.type === 'radio') {
        await loc.check({ timeout: 1000 }).catch(() => {});
        logs.push(`Checked ${field.selector}`);
      } else {
        const sample = field.type === 'email' ? 'test@example.com' : field.type === 'number' ? '42' : 'Test Value';
        await loc.fill(sample, { timeout: 1000 }).catch(() => {});
        logs.push(`Filled ${field.selector} with sample "${sample}"`);
      }
    }
  } catch (err) {
    const id = nextIssueId();
    issues.push({
      id,
      routeUrl: route.url,
      scenarioId,
      category: 'form-submission-error',
      severity: 'moderate',
      title: `Form interaction failed on ${form.selector}`,
      description: err instanceof Error ? err.message : String(err),
      selector: form.selector,
      stepIndex: stepsExecuted,
      evidence: 'Exception during form interaction simulation',
      screenshotPath: null,
      aiObservation: null,
    });
    logs.push(`Error during form simulation: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    scenario: {
      scenarioId,
      routeUrl: route.url,
      type: 'form-validation',
      name: `Form validation (${form.selector})`,
      status: issues.length > 0 ? 'failed' : 'passed',
      stepsExecuted,
      durationMs: Date.now() - startMs,
      logs,
      issuesCount: issues.length,
    },
    issues,
  };
}

async function runModalOperationScenario(
  page: Page,
  route: DiscoveredRoute,
  trigger: { selector: string; accessibleName: string },
  modalIndex: number,
  config: SimulationConfig,
  screenshotsDir: string,
  nextIssueId: () => string
): Promise<{ scenario: SimulationScenarioResult; issues: SimulationIssue[] }> {
  const startMs = Date.now();
  const scenarioId = `modal-${modalIndex + 1}-${Buffer.from(route.path).toString('base64url').slice(0, 8)}`;
  const logs: string[] = [];
  const issues: SimulationIssue[] = [];
  let stepsExecuted = 0;

  try {
    const triggerLoc = page.locator(trigger.selector).first();
    if (!(await triggerLoc.isVisible({ timeout: 1000 }).catch(() => false))) {
      return {
        scenario: {
          scenarioId,
          routeUrl: route.url,
          type: 'modal-operation',
          name: `Modal operation (${trigger.accessibleName})`,
          status: 'skipped',
          stepsExecuted: 0,
          durationMs: Date.now() - startMs,
          logs: [`Trigger ${trigger.selector} is not visible.`],
          issuesCount: 0,
        },
        issues: [],
      };
    }

    await triggerLoc.focus();
    stepsExecuted++;
    await page.keyboard.press('Enter');
    await page.waitForTimeout(200);
    logs.push(`Focused ${trigger.selector} and pressed Enter.`);

    let openDialogs = await page.locator('[role="dialog"]:visible, dialog[open]').count();
    if (openDialogs === 0) {
      await triggerLoc.click({ timeout: config.actionTimeoutMs }).catch(() => {});
      await page.waitForTimeout(200);
      openDialogs = await page.locator('[role="dialog"]:visible, dialog[open]').count();
    }

    if (openDialogs === 0) {
      const id = nextIssueId();
      const screenshotPath = config.captureScreenshots
        ? await captureSimScreenshot(page, id, screenshotsDir)
        : null;
      issues.push({
        id,
        routeUrl: route.url,
        scenarioId,
        category: 'interactive-unresponsive',
        severity: 'serious',
        title: `Modal trigger "${trigger.accessibleName}" did not open a visible dialog`,
        description: `Activating ${trigger.selector} did not reveal any [role="dialog"] or <dialog open>.`,
        selector: trigger.selector,
        stepIndex: stepsExecuted,
        evidence: 'openDialogs=0 after Enter and click',
        screenshotPath,
        aiObservation: null,
      });
      return {
        scenario: {
          scenarioId,
          routeUrl: route.url,
          type: 'modal-operation',
          name: `Modal operation (${trigger.accessibleName})`,
          status: 'failed',
          stepsExecuted,
          durationMs: Date.now() - startMs,
          logs,
          issuesCount: issues.length,
        },
        issues,
      };
    }

    // Check if focus moved inside the dialog
    const focusInsideDialog = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"]:not([hidden]), dialog[open]');
      const active = document.activeElement;
      if (!dialog || !active) return false;
      return dialog === active || dialog.contains(active);
    });

    if (!focusInsideDialog) {
      const id = nextIssueId();
      const screenshotPath = config.captureScreenshots
        ? await captureSimScreenshot(page, id, screenshotsDir)
        : null;
      issues.push({
        id,
        routeUrl: route.url,
        scenarioId,
        category: 'modal-focus-not-entered',
        severity: 'serious',
        title: `Focus did not move into modal opened by "${trigger.accessibleName}"`,
        description: `After activating ${trigger.selector}, keyboard focus remained outside the opened dialog.`,
        selector: trigger.selector,
        stepIndex: stepsExecuted,
        evidence: 'dialog.contains(document.activeElement) === false',
        screenshotPath,
        aiObservation: null,
      });
      logs.push('Modal opened, but focus stayed outside the dialog.');
    } else {
      logs.push('Modal opened and focus moved inside the dialog.');
    }

    // Press Escape to close
    stepsExecuted++;
    await page.keyboard.press('Escape');
    await page.waitForTimeout(200);
    logs.push('Pressed Escape to close modal.');

    const dialogsAfterEscape = await page.locator('[role="dialog"]:visible, dialog[open]').count();
    if (dialogsAfterEscape > 0) {
      const id = nextIssueId();
      const screenshotPath = config.captureScreenshots
        ? await captureSimScreenshot(page, id, screenshotsDir)
        : null;
      issues.push({
        id,
        routeUrl: route.url,
        scenarioId,
        category: 'modal-escape-failed',
        severity: 'serious',
        title: `Modal opened by "${trigger.accessibleName}" did not close on Escape`,
        description: `Pressing Escape left ${dialogsAfterEscape} dialog(s) open.`,
        selector: trigger.selector,
        stepIndex: stepsExecuted,
        evidence: `dialogsAfterEscape=${dialogsAfterEscape}`,
        screenshotPath,
        aiObservation: null,
      });
      logs.push('Escape key did not close the modal.');
    } else {
      const focusReturned = await page.evaluate((sel) => {
        const trig = document.querySelector(sel);
        const active = document.activeElement;
        if (!trig || !active) return false;
        return trig === active || trig.contains(active);
      }, trigger.selector);

      if (!focusReturned) {
        const id = nextIssueId();
        const screenshotPath = config.captureScreenshots
          ? await captureSimScreenshot(page, id, screenshotsDir)
          : null;
        issues.push({
          id,
          routeUrl: route.url,
          scenarioId,
          category: 'modal-focus-not-returned',
          severity: 'moderate',
          title: `Focus did not return to "${trigger.accessibleName}" after closing modal`,
          description: `After closing the modal with Escape, focus did not return to ${trigger.selector}.`,
          selector: trigger.selector,
          stepIndex: stepsExecuted,
          evidence: 'trigger.contains(document.activeElement) === false after Escape',
          screenshotPath,
          aiObservation: null,
        });
        logs.push('Modal closed, but focus did not return to the trigger button.');
      } else {
        logs.push('Modal closed on Escape and focus returned to the trigger.');
      }
    }
  } catch (err) {
    logs.push(`Modal simulation error: ${err instanceof Error ? err.message : String(err)}`);
  }

  return {
    scenario: {
      scenarioId,
      routeUrl: route.url,
      type: 'modal-operation',
      name: `Modal operation (${trigger.accessibleName})`,
      status: issues.length > 0 ? 'failed' : 'passed',
      stepsExecuted,
      durationMs: Date.now() - startMs,
      logs,
      issuesCount: issues.length,
    },
    issues,
  };
}

async function enrichIssuesWithOllama(
  issues: SimulationIssue[],
  config: SimulationConfig
): Promise<{ enabled: boolean; available: boolean; summarized: number; message: string | null }> {
  if (!config.enableAi) {
    return { enabled: false, available: false, summarized: 0, message: null };
  }
  if (issues.length === 0) {
    return { enabled: true, available: true, summarized: 0, message: 'No issues to summarize.' };
  }

  const client = new OllamaClient({
    host: config.ollamaHost,
    model: config.ollamaModel,
  });
  const health = await client.checkHealth();
  if (!health.available || !health.modelInstalled) {
    return {
      enabled: true,
      available: false,
      summarized: 0,
      message: health.message ?? 'Ollama unavailable.',
    };
  }

  let summarized = 0;
  for (const issue of issues.slice(0, 10)) {
    try {
      const res = await client.chatStructured({
        schema: AiSimObservationSchema,
        schemaName: 'SimUsabilityObservation',
        system: 'You are an accessibility UX specialist. Explain the user impact of an interaction failure in 1-2 concise sentences.',
        prompt: `Category: ${issue.category}\nTitle: ${issue.title}\nDescription: ${issue.description}\nSelector: ${issue.selector}`,
      });
      issue.aiObservation = res.observation;
      summarized++;
    } catch {
      // Skip individual AI failures gracefully
    }
  }

  return {
    enabled: true,
    available: true,
    summarized,
    message: null,
  };
}
