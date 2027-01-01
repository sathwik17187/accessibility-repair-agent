import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { isValidRunId, resolveSafeRunDir } from '../types/auditor.js';
import { loadAuditReport, loadManifestForRun } from '../agents/auditor.js';
import { loadSimulationReport } from '../agents/simulator.js';
import { loadRootCauseReport } from '../agents/rootCause.js';
import { loadRepairReport } from '../agents/repair.js';
import { loadEvaluationReport } from '../agents/evaluator.js';
import { loadObservatoryReport, runObservatory } from '../agents/observatory.js';
import { TelemetryLogger } from '../harness/telemetry.js';

export interface ObservatoryMcpOptions {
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

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export function createObservatoryMcpServer(options: ObservatoryMcpOptions = {}): McpServer {
  const runsDir = options.runsDir ?? path.resolve('runs');

  const server = new McpServer({
    name: 'a11y-observatory',
    version: '1.0.0',
  });

  server.registerTool(
    'list_runs',
    {
      description: 'List pipeline runs stored under runs/ and which JSON artifacts exist for each run.',
    },
    async () => {
      try {
        const entries = await fs.readdir(runsDir, { withFileTypes: true }).catch(() => []);
        const runs = [];
        for (const entry of entries) {
          if (!entry.isDirectory() || !isValidRunId(entry.name)) continue;
          const runDir = path.join(runsDir, entry.name);
          runs.push({
            runId: entry.name,
            artifacts: {
              manifest: await fileExists(path.join(runDir, '01-crawl-manifest.json')),
              audit: await fileExists(path.join(runDir, '02-audit-findings.json')),
              simulation: await fileExists(path.join(runDir, '03-simulation-report.json')),
              rootCause: await fileExists(path.join(runDir, '04-root-causes.json')),
              repairs: await fileExists(path.join(runDir, '05-repairs.json')),
              evaluation: await fileExists(path.join(runDir, '06-evaluation-report.json')),
              observatory: await fileExists(path.join(runDir, '07-observatory-report.json')),
              telemetry: await fileExists(path.join(runDir, 'telemetry', 'events.jsonl')),
            },
          });
        }
        return jsonText({ runs: runs.sort((a, b) => b.runId.localeCompare(a.runId)) });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'get_run_status',
    {
      description: 'Return compact status summaries of all artifacts produced for a given runId.',
      inputSchema: {
        runId: z.string(),
      },
    },
    async (args) => {
      try {
        // Validates runId and prevents directory traversal
        resolveSafeRunDir(runsDir, args.runId);
        const [manifestWrap, audit, sim, rc, repair, evaluation, observatory] = await Promise.all([
          loadManifestForRun(runsDir, args.runId).catch(() => null),
          loadAuditReport(runsDir, args.runId).catch(() => null),
          loadSimulationReport(runsDir, args.runId).catch(() => null),
          loadRootCauseReport(runsDir, args.runId).catch(() => null),
          loadRepairReport(runsDir, args.runId).catch(() => null),
          loadEvaluationReport(runsDir, args.runId).catch(() => null),
          loadObservatoryReport(runsDir, args.runId).catch(() => null),
        ]);

        return jsonText({
          runId: args.runId,
          crawl: manifestWrap ? { status: manifestWrap.manifest.status, routes: manifestWrap.manifest.summary.totalRoutes } : null,
          audit: audit ? { status: audit.status, byStatus: audit.summary.byStatus } : null,
          simulation: sim ? { status: sim.status, totalIssues: sim.summary.totalIssues } : null,
          rootCause: rc ? { status: rc.status, totalGroups: rc.summary.totalGroups } : null,
          repair: repair ? { status: repair.status, patchesApplied: repair.summary.patchesApplied } : null,
          evaluation: evaluation ? { status: evaluation.status, resolutionRate: evaluation.metrics.resolutionRate } : null,
          observatory: observatory ? { overallHealth: observatory.overallHealth, classification: observatory.classification } : null,
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'query_events',
    {
      description: 'Query append-only telemetry events (events.jsonl) for a runId with optional stage, eventType, and limit filters.',
      inputSchema: {
        runId: z.string(),
        stage: z.string().optional(),
        eventType: z.string().optional(),
        limit: z.number().int().min(1).max(500).optional(),
      },
    },
    async (args) => {
      try {
        resolveSafeRunDir(runsDir, args.runId);
        let events = await TelemetryLogger.readEvents(runsDir, args.runId);
        if (args.stage) events = events.filter((e) => e.stage === args.stage);
        if (args.eventType) events = events.filter((e) => e.eventType === args.eventType);
        const limit = args.limit ?? 100;
        return jsonText({
          runId: args.runId,
          totalMatched: events.length,
          events: events.slice(-limit),
        });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'diagnose_failure',
    {
      description: 'Invoke the Observatory Agent on a runId to diagnose failures, bottlenecks, and recovery steps.',
      inputSchema: {
        runId: z.string(),
        enableAi: z.boolean().optional(),
      },
    },
    async (args) => {
      try {
        resolveSafeRunDir(runsDir, args.runId);
        const report = await runObservatory(args.runId, {
          runsDir,
          config: { enableAi: Boolean(args.enableAi) },
        });
        return jsonText(report);
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  server.registerTool(
    'get_evaluation_report',
    {
      description: 'Retrieve 06-evaluation-report.json and report.md for a completed runId.',
      inputSchema: {
        runId: z.string(),
      },
    },
    async (args) => {
      try {
        const runDir = resolveSafeRunDir(runsDir, args.runId);
        const report = await loadEvaluationReport(runsDir, args.runId);
        if (!report) {
          throw new Error(`Evaluation report not found for run "${args.runId}".`);
        }
        const markdown = await fs.readFile(path.join(runDir, 'report.md'), 'utf8').catch(() => null);
        return jsonText({ report, markdown });
      } catch (err) {
        return errorResult(err);
      }
    }
  );

  return server;
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const server = createObservatoryMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
