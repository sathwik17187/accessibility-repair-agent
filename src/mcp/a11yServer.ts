import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CrawlerAgent } from '../agents/crawler.js';
import { writeJsonAtomic } from '../agents/auditor.js';
import { runAxeChecks } from '../agents/auditor/axeRunner.js';
import { runCustomChecks } from '../agents/auditor/customChecks.js';
import { runSimulation } from '../agents/simulator.js';
import { runPipeline } from '../harness/orchestrator.js';
import { isValidRunId, resolveSafeRunDir } from '../types/auditor.js';
import {
  createConfiguredContext,
  launchBrowser,
  safeCloseBrowser,
  safeCloseContext,
  waitForPageReady,
} from '../utils/browser.js';

export interface McpServerFactoryOptions {
  runsDir?: string;
}

function jsonText(data: unknown) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify(data, null, 2) }],
  };
}

function errorResult(err: unknown) {
  return {
    isError: true,
    content: [
      {
        type: 'text' as const,
        text: err instanceof Error ? err.message : String(err),
      },
    ],
  };
}

export function createA11yMcpServer(options: McpServerFactoryOptions = {}): McpServer {
  const runsDir = options.runsDir ?? path.resolve('runs');

  const server = new McpServer({
    name: 'a11y-browser',
    version: '1.0.0',
  });

  server.registerTool(
    'crawl_site',
    {
      description: 'Crawl a target web application URL and save 01-crawl-manifest.json under runs/<runId>/.',
      inputSchema: {
        targetUrl: z.string().url(),
        maxDepth: z.number().int().min(0).max(5).optional(),
        maxPages: z.number().int().min(1).max(100).optional(),
        sameOriginOnly: z.boolean().optional(),
        probeInteractiveStates: z.boolean().optional(),
        captureScreenshots: z.boolean().optional(),
        runId: z.string().optional(),
      },
    },
    async (args) => {
      try {
        const runId = args.runId ?? `crawl-${Date.now()}`;
        if (!isValidRunId(runId)) {
          throw new Error(`Invalid run ID "${runId}".`);
        }
        const runDir = resolveSafeRunDir(runsDir, runId);
        const crawler = new CrawlerAgent();
        const manifest = await crawler.run(
          {
            targetUrl: args.targetUrl,
            maxDepth: args.maxDepth ?? 2,
            maxPages: args.maxPages ?? 15,
            sameOriginOnly: args.sameOriginOnly ?? true,
            probeInteractiveStates: args.probeInteractiveStates ?? true,
            captureScreenshots: args.captureScreenshots ?? false,
          },
          { runId }
        );
        await writeJsonAtomic(path.join(runDir, '01-crawl-manifest.json'), manifest);
        return jsonText({
          runId: manifest.runId,
          status: manifest.status,
          summary: manifest.summary,
          routes: manifest.routes.map((r) => ({ url: r.url, title: r.title, states: r.pageStates.length })),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'audit_page_axe',
    {
      description:
        'Audit a single URL with @axe-core/playwright (WCAG 2.0/2.1/2.2 A/AA + separate best-practice) and optional custom checks.',
      inputSchema: {
        url: z.string().url(),
        includeCustomChecks: z.boolean().optional(),
        timeoutMs: z.number().int().min(1000).max(60000).optional(),
      },
    },
    async (args) => {
      let browser: Awaited<ReturnType<typeof launchBrowser>> | null = null;
      let context: Awaited<ReturnType<typeof createConfiguredContext>> | null = null;
      try {
        browser = await launchBrowser(true);
        context = await createConfiguredContext(browser);
        const page = await context.newPage();
        await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: args.timeoutMs ?? 30000 });
        await waitForPageReady(page, args.timeoutMs ?? 30000);

        const axeOut = await runAxeChecks(page, args.url, 'initial');
        const customOut =
          args.includeCustomChecks !== false ? await runCustomChecks(page, args.url, 'initial') : [];
        const findings = [...axeOut.findings, ...customOut];

        return jsonText({
          url: args.url,
          axeVersion: axeOut.axeVersion,
          counts: {
            violation: findings.filter((f) => f.status === 'violation').length,
            needsReview: findings.filter((f) => f.status === 'needs-review').length,
            bestPractice: findings.filter((f) => f.status === 'best-practice').length,
          },
          findings,
        });
      } catch (err) {
        return errorResult(err);
      } finally {
        await safeCloseContext(context);
        await safeCloseBrowser(browser);
      }
    }
  );

  server.registerTool(
    'run_keyboard_sim',
    {
      description: 'Run the User-Simulation Agent (keyboard traps, focus visibility, form validation, modal focus) on an existing crawl runId.',
      inputSchema: {
        runId: z.string(),
        maxTabSteps: z.number().int().min(3).max(100).optional(),
        enableAi: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        if (!isValidRunId(args.runId)) {
          throw new Error(`Invalid run ID "${args.runId}".`);
        }
        const report = await runSimulation(args.runId, {
          runsDir,
          config: {
            maxTabSteps: args.maxTabSteps ?? 30,
            captureScreenshots: false,
            enableAi: Boolean(args.enableAi),
          },
        });
        return jsonText({
          runId: report.runId,
          status: report.status,
          coverage: report.coverage,
          summary: report.summary,
          issues: report.issues,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'test_modal_focus',
    {
      description: 'Open a modal/dialog trigger on a URL and test focus entry, Escape close, and focus return.',
      inputSchema: {
        url: z.string().url(),
        triggerSelector: z.string().min(1),
        timeoutMs: z.number().int().min(1000).max(30000).optional(),
      },
    },
    async (args) => {
      let browser: Awaited<ReturnType<typeof launchBrowser>> | null = null;
      let context: Awaited<ReturnType<typeof createConfiguredContext>> | null = null;
      try {
        browser = await launchBrowser(true);
        context = await createConfiguredContext(browser);
        const page = await context.newPage();
        await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: args.timeoutMs ?? 15000 });
        await waitForPageReady(page, args.timeoutMs ?? 15000);

        const trigger = page.locator(args.triggerSelector).first();
        await trigger.focus();
        await trigger.click({ timeout: 3000 });
        await page.waitForTimeout(200);

        const openState = await page.evaluate(() => {
          const dialog = document.querySelector('dialog[open], [role="dialog"]:not([hidden])');
          const active = document.activeElement;
          return {
            dialogOpened: Boolean(dialog),
            focusInsideDialog: Boolean(dialog && active && dialog.contains(active)),
          };
        });

        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);

        const afterEscape = await page.evaluate((sel) => {
          const dialog = document.querySelector('dialog[open], [role="dialog"]:not([hidden])');
          const triggerEl = document.querySelector(sel);
          return {
            dialogClosed: !dialog,
            focusReturnedToTrigger: Boolean(triggerEl && document.activeElement === triggerEl),
          };
        }, args.triggerSelector);

        return jsonText({
          url: args.url,
          triggerSelector: args.triggerSelector,
          ...openState,
          ...afterEscape,
        });
      } catch (err) {
        return errorResult(err);
      } finally {
        await safeCloseContext(context);
        await safeCloseBrowser(browser);
      }
    }
  );

  server.registerTool(
    'run_pipeline',
    {
      description: 'Run the LangGraph pipeline (crawl -> audit -> simulate -> root-cause -> optional repair & evaluate -> observatory).',
      inputSchema: {
        targetUrl: z.string().url(),
        targetSrcDir: z.string().optional(),
        maxDepth: z.number().int().min(0).max(5).optional(),
        maxPages: z.number().int().min(1).max(100).optional(),
        enableAi: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        const result = await runPipeline({
          runsDir,
          targetUrl: args.targetUrl,
          targetSrcDir: args.targetSrcDir,
          maxDepth: args.maxDepth ?? 2,
          maxPages: args.maxPages ?? 15,
          enableAi: Boolean(args.enableAi),
        });
        return jsonText({
          runId: result.runId,
          status: result.status,
          observatoryHealth: result.observatory.overallHealth,
          auditFindings: result.auditReport?.findings.length ?? 0,
          simIssues: result.simulationReport?.issues.length ?? 0,
          rootCauseGroups: result.rootCauseReport?.summary.totalGroups ?? 0,
          patchesApplied: result.repairReport?.summary.patchesApplied ?? null,
          evaluationStatus: result.evaluationReport?.status ?? null,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const server = createA11yMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
