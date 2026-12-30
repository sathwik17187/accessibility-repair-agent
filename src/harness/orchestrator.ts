import fs from 'node:fs/promises';
import path from 'node:path';
import { Annotation, END, START, StateGraph } from '@langchain/langgraph';
import { CrawlerAgent } from '../agents/crawler.js';
import { runAudit, writeJsonAtomic } from '../agents/auditor.js';
import { runSimulation } from '../agents/simulator.js';
import { runRootCauseAnalysis } from '../agents/rootCause.js';
import { runObservatory } from '../agents/observatory.js';
import { CrawlManifestSchema, type CrawlManifest } from '../types/crawler.js';
import { AuditFindingsReportSchema, type AuditFindingsReport } from '../types/auditor.js';
import { SimulationReportSchema, type SimulationReport } from '../types/simulator.js';
import { RootCauseReportSchema, type RootCauseReport } from '../types/rootCause.js';
import type { ObservatoryReport } from '../types/telemetry.js';
import { TelemetryLogger } from './telemetry.js';
import { runStageWithHarness } from './runner.js';

export interface PipelineOptions {
  runId?: string;
  runsDir?: string;
  targetUrl: string;
  maxDepth?: number;
  maxPages?: number;
  targetSrcDir?: string;
  enableAi?: boolean;
  stageTimeoutMs?: number;
  maxRetries?: number;
}

export interface PipelineResult {
  runId: string;
  status: 'complete' | 'partial' | 'failed';
  crawlManifest: CrawlManifest | null;
  auditReport: AuditFindingsReport | null;
  simulationReport: SimulationReport | null;
  rootCauseReport: RootCauseReport | null;
  observatory: ObservatoryReport;
}

const PipelineState = Annotation.Root({
  runId: Annotation<string>(),
  runsDir: Annotation<string>(),
  targetUrl: Annotation<string>(),
  maxDepth: Annotation<number>(),
  maxPages: Annotation<number>(),
  targetSrcDir: Annotation<string | undefined>(),
  enableAi: Annotation<boolean>(),
  stageTimeoutMs: Annotation<number>(),
  maxRetries: Annotation<number>(),
  status: Annotation<'complete' | 'partial' | 'failed'>(),
  crawlManifest: Annotation<CrawlManifest | null>(),
  auditReport: Annotation<AuditFindingsReport | null>(),
  simulationReport: Annotation<SimulationReport | null>(),
  rootCauseReport: Annotation<RootCauseReport | null>(),
  observatoryReport: Annotation<ObservatoryReport | null>(),
  error: Annotation<string | null>(),
});

type GraphState = typeof PipelineState.State;

export async function runPipeline(options: PipelineOptions): Promise<PipelineResult> {
  const runsDir = options.runsDir ?? path.resolve('runs');
  const runId = options.runId ?? `run-${Date.now()}`;
  const telemetry = new TelemetryLogger(runsDir, runId);
  await telemetry.init();

  const routeOrObserve = (state: GraphState, nextNode: string) =>
    state.status === 'failed' ? 'observatory' : nextNode;

  const graph = new StateGraph(PipelineState)
    .addNode('crawler', async (state): Promise<Partial<GraphState>> => {
      try {
        const manifest = await runStageWithHarness({
          stage: 'crawl',
          telemetry,
          timeoutMs: state.stageTimeoutMs,
          maxRetries: state.maxRetries,
          artifactPath: '01-crawl-manifest.json',
          outputSchema: CrawlManifestSchema,
          fn: async () => {
            const crawler = new CrawlerAgent();
            const m = await crawler.run(
              {
                targetUrl: state.targetUrl,
                maxDepth: state.maxDepth,
                maxPages: state.maxPages,
                captureScreenshots: false,
              },
              { runId: state.runId }
            );
            const runDir = path.join(state.runsDir, state.runId);
            await fs.mkdir(runDir, { recursive: true });
            await writeJsonAtomic(path.join(runDir, '01-crawl-manifest.json'), m);
            return m;
          },
        });
        return {
          crawlManifest: manifest,
          status: manifest.summary.errorsCount > 0 ? 'partial' : state.status,
        };
      } catch (err) {
        return {
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
    .addNode('auditor', async (state): Promise<Partial<GraphState>> => {
      try {
        const auditReport = await runStageWithHarness({
          stage: 'audit',
          telemetry,
          timeoutMs: state.stageTimeoutMs,
          maxRetries: state.maxRetries,
          artifactPath: '02-audit-findings.json',
          outputSchema: AuditFindingsReportSchema,
          fn: () =>
            runAudit(state.runId, {
              runsDir: state.runsDir,
              config: { enableAi: state.enableAi, captureScreenshots: false },
            }),
        });
        return {
          auditReport,
          status: auditReport.status === 'partial' && state.status !== 'failed' ? 'partial' : state.status,
        };
      } catch (err) {
        return {
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
    .addNode('simulator', async (state): Promise<Partial<GraphState>> => {
      try {
        const simReport = await runStageWithHarness({
          stage: 'simulate',
          telemetry,
          timeoutMs: state.stageTimeoutMs,
          maxRetries: state.maxRetries,
          artifactPath: '03-simulation-report.json',
          outputSchema: SimulationReportSchema,
          fn: () =>
            runSimulation(state.runId, {
              runsDir: state.runsDir,
              config: { enableAi: state.enableAi, captureScreenshots: false },
            }),
        });
        return {
          simulationReport: simReport,
          status: simReport.status === 'partial' && state.status !== 'failed' ? 'partial' : state.status,
        };
      } catch (err) {
        return {
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
    .addNode('rootCause', async (state): Promise<Partial<GraphState>> => {
      try {
        const rcReport = await runStageWithHarness({
          stage: 'root-cause',
          telemetry,
          timeoutMs: state.stageTimeoutMs,
          maxRetries: state.maxRetries,
          artifactPath: '04-root-causes.json',
          outputSchema: RootCauseReportSchema,
          fn: () =>
            runRootCauseAnalysis(state.runId, {
              runsDir: state.runsDir,
              auditReport: state.auditReport,
              simulationReport: state.simulationReport,
              config: {
                targetSrcDir: state.targetSrcDir,
                enableAi: state.enableAi,
              },
            }),
        });
        return {
          rootCauseReport: rcReport,
          status: rcReport.status === 'partial' && state.status !== 'failed' ? 'partial' : state.status,
        };
      } catch (err) {
        return {
          status: 'failed',
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
    .addNode('observatory', async (state): Promise<Partial<GraphState>> => {
      await telemetry.finalize(state.status);
      const observatoryReport = await runObservatory(state.runId, {
        runsDir: state.runsDir,
        config: { enableAi: state.enableAi },
      });
      return { observatoryReport };
    })
    .addEdge(START, 'crawler')
    .addConditionalEdges('crawler', (s) => routeOrObserve(s, 'auditor'), ['auditor', 'observatory'])
    .addConditionalEdges('auditor', (s) => routeOrObserve(s, 'simulator'), ['simulator', 'observatory'])
    .addConditionalEdges('simulator', (s) => routeOrObserve(s, 'rootCause'), ['rootCause', 'observatory'])
    .addEdge('rootCause', 'observatory')
    .addEdge('observatory', END);

  const app = graph.compile();
  const finalState = await app.invoke({
    runId,
    runsDir,
    targetUrl: options.targetUrl,
    maxDepth: options.maxDepth ?? 2,
    maxPages: options.maxPages ?? 15,
    targetSrcDir: options.targetSrcDir,
    enableAi: Boolean(options.enableAi),
    stageTimeoutMs: options.stageTimeoutMs ?? 120000,
    maxRetries: options.maxRetries ?? 0,
    status: 'complete',
    crawlManifest: null,
    auditReport: null,
    simulationReport: null,
    rootCauseReport: null,
    observatoryReport: null,
    error: null,
  });

  return {
    runId,
    status: finalState.status,
    crawlManifest: finalState.crawlManifest,
    auditReport: finalState.auditReport,
    simulationReport: finalState.simulationReport,
    rootCauseReport: finalState.rootCauseReport,
    observatory: finalState.observatoryReport!,
  };
}
