import fs from 'node:fs/promises';
import path from 'node:path';
import { CrawlerAgent } from './agents/crawler.js';
import { runAudit } from './agents/auditor.js';
import { runSimulation } from './agents/simulator.js';
import { runRootCauseAnalysis } from './agents/rootCause.js';
import { runObservatory } from './agents/observatory.js';
import { runPipeline } from './harness/orchestrator.js';
import { isValidRunId } from './types/auditor.js';

async function runCrawlCommand(args: string[]) {
  const targetUrl = args[0];
  if (!targetUrl) {
    console.error('Usage: npm run crawl -- <targetUrl> [maxDepth] [maxPages]');
    process.exit(1);
  }

  const maxDepth = args[1] ? Number(args[1]) : 2;
  const maxPages = args[2] ? Number(args[2]) : 15;

  const agent = new CrawlerAgent();
  const manifest = await agent.run(
    { targetUrl, maxDepth, maxPages },
    {
      onEvent: (event) => {
        if (event.type === 'crawl:visit') {
          console.log(`[visit depth=${event.depth}] ${event.url}`);
        } else if (event.type === 'crawl:error') {
          console.error(`[error] ${event.url}: ${event.message}`);
        }
      },
    }
  );

  const outDir = path.resolve('runs', manifest.runId);
  await fs.mkdir(outDir, { recursive: true });
  const outPath = path.join(outDir, '01-crawl-manifest.json');
  await fs.writeFile(outPath, JSON.stringify(manifest, null, 2), 'utf8');

  console.log(`\nCrawl completed in ${manifest.durationMs}ms`);
  console.log(
    `Routes: ${manifest.summary.totalRoutes}, Forms: ${manifest.summary.totalForms}, Paths: ${manifest.summary.totalInteractionPaths}`
  );
  console.log(`Manifest written to: ${outPath}`);
}

async function runAuditCommand(args: string[]) {
  const runId = args[0];
  if (!runId) {
    console.error(
      'Usage: npm run audit -- <runId> [--ai] [--no-screenshots] [--timeout <ms>] [--state-timeout <ms>] [--model <name>] [--host <url>] [--max-ai <n>]'
    );
    process.exit(1);
  }

  if (!isValidRunId(runId)) {
    console.error(`Invalid run ID "${runId}".`);
    process.exit(1);
  }

  let enableAi = process.env.AUDIT_AI_REVIEW === 'true';
  let captureScreenshots = true;
  let pageTimeoutMs: number | undefined;
  let stateTimeoutMs: number | undefined;
  let ollamaModel: string | undefined;
  let ollamaHost: string | undefined;
  let aiMaxItems: number | undefined;

  for (let i = 1; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--ai') {
      enableAi = true;
    } else if (flag === '--no-ai') {
      enableAi = false;
    } else if (flag === '--no-screenshots') {
      captureScreenshots = false;
    } else if (flag === '--timeout' && args[i + 1]) {
      pageTimeoutMs = Number(args[++i]);
    } else if (flag === '--state-timeout' && args[i + 1]) {
      stateTimeoutMs = Number(args[++i]);
    } else if (flag === '--model' && args[i + 1]) {
      ollamaModel = args[++i];
    } else if (flag === '--host' && args[i + 1]) {
      ollamaHost = args[++i];
    } else if (flag === '--max-ai' && args[i + 1]) {
      aiMaxItems = Number(args[++i]);
    } else {
      console.error(`Unknown flag: ${flag}`);
      process.exit(1);
    }
  }

  const report = await runAudit(runId, {
    config: {
      enableAi,
      captureScreenshots,
      ...(pageTimeoutMs !== undefined ? { pageTimeoutMs } : {}),
      ...(stateTimeoutMs !== undefined ? { stateTimeoutMs } : {}),
      ...(ollamaModel !== undefined ? { ollamaModel } : {}),
      ...(ollamaHost !== undefined ? { ollamaHost } : {}),
      ...(aiMaxItems !== undefined ? { aiMaxItems } : {}),
    },
    onEvent: (event) => {
      if (event.type === 'audit-started') {
        console.log(
          `[audit-started] runId=${event.runId} routes=${event.routesPlanned} states=${event.statesPlanned}`
        );
      } else if (event.type === 'page-audited') {
        console.log(`[page-audited] ${event.routeUrl} (${event.findingsCount} raw findings)`);
      } else if (event.type === 'state-audited') {
        console.log(
          `[state-audited] ${event.routeUrl} state=${event.stateId} (${event.findingsCount} raw findings)`
        );
      } else if (event.type === 'page-skipped') {
        console.warn(`[page-skipped] ${event.routeUrl} state=${event.stateId}: ${event.reason}`);
      } else if (event.type === 'audit-finished') {
        console.log(`[audit-finished] status=${event.status}`);
      }
    },
  });

  const outPath = path.resolve('runs', runId, '02-audit-findings.json');
  console.log(`\nAudit finished with status: ${report.status}`);
  console.log(
    `Coverage: routes ${report.coverage.routesAudited}/${report.coverage.routesPlanned}, states ${report.coverage.statesAudited}/${report.coverage.statesPlanned}, skipped ${report.coverage.skipped.length}`
  );
  console.log(
    `Counts: violations=${report.summary.byStatus.violation ?? 0}, needs-review=${report.summary.byStatus['needs-review'] ?? 0}, best-practice=${report.summary.byStatus['best-practice'] ?? 0}`
  );
  console.log(
    `AI review: enabled=${report.aiReview.enabled}, available=${report.aiReview.available}, reviewed=${report.aiReview.reviewed}, failed=${report.aiReview.failed}`
  );
  if (report.aiReview.message) {
    console.log(`AI note: ${report.aiReview.message}`);
  }
  console.log(`Report written to: ${outPath}`);
  console.log(
    'Note: Zero automated violations does not mean a site is fully accessible or WCAG compliant.'
  );
}

async function runSimulateCommand(args: string[]) {
  const runId = args[0];
  if (!runId) {
    console.error(
      'Usage: npm run simulate -- <runId> [--ai] [--no-screenshots] [--max-tabs <n>] [--timeout <ms>] [--model <name>] [--host <url>]'
    );
    process.exit(1);
  }

  if (!isValidRunId(runId)) {
    console.error(`Invalid run ID "${runId}".`);
    process.exit(1);
  }

  let enableAi = process.env.SIM_AI_REVIEW === 'true';
  let captureScreenshots = true;
  let maxTabSteps: number | undefined;
  let pageTimeoutMs: number | undefined;
  let ollamaModel: string | undefined;
  let ollamaHost: string | undefined;

  for (let i = 1; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--ai') {
      enableAi = true;
    } else if (flag === '--no-ai') {
      enableAi = false;
    } else if (flag === '--no-screenshots') {
      captureScreenshots = false;
    } else if (flag === '--max-tabs' && args[i + 1]) {
      maxTabSteps = Number(args[++i]);
    } else if (flag === '--timeout' && args[i + 1]) {
      pageTimeoutMs = Number(args[++i]);
    } else if (flag === '--model' && args[i + 1]) {
      ollamaModel = args[++i];
    } else if (flag === '--host' && args[i + 1]) {
      ollamaHost = args[++i];
    } else {
      console.error(`Unknown flag: ${flag}`);
      process.exit(1);
    }
  }

  const report = await runSimulation(runId, {
    config: {
      enableAi,
      captureScreenshots,
      ...(maxTabSteps !== undefined ? { maxTabSteps } : {}),
      ...(pageTimeoutMs !== undefined ? { pageTimeoutMs } : {}),
      ...(ollamaModel !== undefined ? { ollamaModel } : {}),
      ...(ollamaHost !== undefined ? { ollamaHost } : {}),
    },
    onEvent: (event) => {
      if (event.type === 'sim-started') {
        console.log(`[sim-started] runId=${event.runId} routes=${event.routesPlanned}`);
      } else if (event.type === 'route-sim-started') {
        console.log(`[route-sim-started] ${event.routeUrl}`);
      } else if (event.type === 'scenario-finished') {
        console.log(
          `[scenario-${event.scenario.status}] ${event.scenario.name} (steps=${event.scenario.stepsExecuted}, issues=${event.scenario.issuesCount})`
        );
      } else if (event.type === 'route-skipped') {
        console.warn(`[route-skipped] ${event.routeUrl}: ${event.reason}`);
      } else if (event.type === 'sim-finished') {
        console.log(`[sim-finished] status=${event.status}`);
      }
    },
  });

  const outPath = path.resolve('runs', runId, '03-simulation-report.json');
  console.log(`\nSimulation finished with status: ${report.status}`);
  console.log(
    `Coverage: routes ${report.coverage.routesSimulated}/${report.coverage.routesPlanned}, scenarios=${report.coverage.scenariosExecuted} (failed=${report.coverage.scenariosFailed})`
  );
  console.log(`Issues found: ${report.summary.totalIssues}`);
  console.log(`Report written to: ${outPath}`);
}

async function runRootCauseCommand(args: string[]) {
  const runId = args[0];
  if (!runId) {
    console.error(
      'Usage: npm run root-cause -- <runId> [targetSrcDir] [--ai] [--host <url>] [--model <name>] [--max-ai <n>]'
    );
    process.exit(1);
  }

  if (!isValidRunId(runId)) {
    console.error(`Invalid run ID "${runId}".`);
    process.exit(1);
  }

  let targetSrcDir: string | undefined;
  let enableAi = process.env.RC_AI_REVIEW === 'true';
  let ollamaHost: string | undefined;
  let ollamaModel: string | undefined;
  let aiMaxGroups: number | undefined;

  for (let i = 1; i < args.length; i++) {
    const token = args[i];
    if (token === '--ai') {
      enableAi = true;
    } else if (token === '--no-ai') {
      enableAi = false;
    } else if (token === '--host' && args[i + 1]) {
      ollamaHost = args[++i];
    } else if (token === '--model' && args[i + 1]) {
      ollamaModel = args[++i];
    } else if (token === '--max-ai' && args[i + 1]) {
      aiMaxGroups = Number(args[++i]);
    } else if (!token.startsWith('--') && !targetSrcDir) {
      targetSrcDir = token;
    } else {
      console.error(`Unknown argument: ${token}`);
      process.exit(1);
    }
  }

  const report = await runRootCauseAnalysis(runId, {
    config: {
      enableAi,
      ...(targetSrcDir ? { targetSrcDir } : {}),
      ...(ollamaHost ? { ollamaHost } : {}),
      ...(ollamaModel ? { ollamaModel } : {}),
      ...(aiMaxGroups !== undefined ? { aiMaxGroups } : {}),
    },
    onEvent: (event) => {
      if (event.type === 'rc-started') {
        console.log(`[rc-started] runId=${event.runId}`);
      } else if (event.type === 'rc-indexed') {
        console.log(
          `[rc-indexed] files=${event.filesIndexed}${event.sourceDir ? ` dir=${event.sourceDir}` : ' (no source dir)'}`
        );
      } else if (event.type === 'rc-clustered') {
        console.log(`[rc-clustered] groups=${event.groupsCount}`);
      } else if (event.type === 'rc-finished') {
        console.log(`[rc-finished] status=${event.status}`);
      }
    },
  });

  const outPath = path.resolve('runs', runId, '04-root-causes.json');
  console.log(`\nRoot-cause analysis finished with status: ${report.status}`);
  console.log(
    `Groups: ${report.summary.totalGroups} (audit linked=${report.summary.totalAuditFindingsLinked}, sim linked=${report.summary.totalSimulationIssuesLinked}, source matched=${report.summary.groupsWithSourceMatch})`
  );
  console.log(`Report written to: ${outPath}`);
}

async function runObserveCommand(args: string[]) {
  const runId = args[0];
  if (!runId) {
    console.error('Usage: npm run observe -- <runId> [--ai] [--host <url>] [--model <name>]');
    process.exit(1);
  }
  if (!isValidRunId(runId)) {
    console.error(`Invalid run ID "${runId}".`);
    process.exit(1);
  }

  let enableAi = false;
  let ollamaHost: string | undefined;
  let ollamaModel: string | undefined;
  for (let i = 1; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--ai') enableAi = true;
    else if (flag === '--host' && args[i + 1]) ollamaHost = args[++i];
    else if (flag === '--model' && args[i + 1]) ollamaModel = args[++i];
    else {
      console.error(`Unknown flag: ${flag}`);
      process.exit(1);
    }
  }

  const report = await runObservatory(runId, {
    config: {
      enableAi,
      ...(ollamaHost ? { ollamaHost } : {}),
      ...(ollamaModel ? { ollamaModel } : {}),
    },
  });

  console.log(`\nObservatory Diagnosis for ${runId}`);
  console.log(`Health: ${report.overallHealth} | Classification: ${report.classification}`);
  console.log(`Root Cause: ${report.rootCause}`);
  if (report.recoverySteps.length > 0) {
    console.log('Recovery Steps:');
    report.recoverySteps.forEach((step, idx) => console.log(`  ${idx + 1}. ${step}`));
  }
  console.log(`Report written to: ${path.resolve('runs', runId, '07-observatory-report.json')}`);
}

async function runPipelineCommand(args: string[]) {
  const targetUrl = args[0];
  if (!targetUrl) {
    console.error('Usage: npm run pipeline -- <targetUrl> [--src <dir>] [--max-depth <n>] [--max-pages <n>] [--ai]');
    process.exit(1);
  }

  let targetSrcDir: string | undefined;
  let maxDepth = 2;
  let maxPages = 15;
  let enableAi = false;

  for (let i = 1; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--ai') enableAi = true;
    else if (flag === '--src' && args[i + 1]) targetSrcDir = args[++i];
    else if (flag === '--max-depth' && args[i + 1]) maxDepth = Number(args[++i]);
    else if (flag === '--max-pages' && args[i + 1]) maxPages = Number(args[++i]);
    else {
      console.error(`Unknown flag: ${flag}`);
      process.exit(1);
    }
  }

  const result = await runPipeline({
    targetUrl,
    targetSrcDir,
    maxDepth,
    maxPages,
    enableAi,
  });

  console.log(`\nPipeline ${result.runId} finished with status: ${result.status}`);
  console.log(`Observatory health: ${result.observatory.overallHealth} (${result.observatory.classification})`);
  console.log(`Telemetry: ${path.resolve('runs', result.runId, 'telemetry', 'events.jsonl')}`);
  console.log(`Diagnosis: ${path.resolve('runs', result.runId, 'diagnosis.md')}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args[0] === 'audit') {
    await runAuditCommand(args.slice(1));
  } else if (args[0] === 'simulate') {
    await runSimulateCommand(args.slice(1));
  } else if (args[0] === 'root-cause') {
    await runRootCauseCommand(args.slice(1));
  } else if (args[0] === 'observe') {
    await runObserveCommand(args.slice(1));
  } else if (args[0] === 'pipeline') {
    await runPipelineCommand(args.slice(1));
  } else if (args[0] === 'crawl') {
    await runCrawlCommand(args.slice(1));
  } else {
    await runCrawlCommand(args);
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
