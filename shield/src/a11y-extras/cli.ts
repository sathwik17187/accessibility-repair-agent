import path from 'node:path';
import { runDeepA11yChecks } from './deepA11y.js';
import { evaluateBlockedJourneys } from './blockedJourneys.js';
import { runScreenReaderDiff } from './screenReaderDiff.js';

async function main() {
  const args = process.argv.slice(2);
  const mode = args[0] && !args[0].startsWith('--') ? args.shift()! : 'deep';
  const runsDir = path.resolve('runs');

  if (mode === 'deep') {
    const urls: string[] = [];
    let scanId: string | undefined;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--url' && args[i + 1]) urls.push(args[++i]);
      else if (args[i] === '--scan-id' && args[i + 1]) scanId = args[++i];
    }
    if (urls.length === 0) {
      console.error('Usage: npm run a11y-extras -- deep --url <url> [--scan-id <id>]');
      process.exit(1);
    }
    const report = await runDeepA11yChecks({ scanId, runsDir, urls });
    console.log(`Deep A11y "${report.scanId}": ${report.summary.totalFindings} finding(s)`);
    console.log(`Saved: ${path.join(runsDir, report.scanId, 'a11y-deep.json')}`);
    return;
  }

  if (mode === 'journeys') {
    let fromRunId: string | undefined;
    let scanId: string | undefined;
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--from-run' && args[i + 1]) fromRunId = args[++i];
      else if (args[i] === '--scan-id' && args[i + 1]) scanId = args[++i];
    }
    const report = await evaluateBlockedJourneys({ scanId, runsDir, fromRunId });
    console.log(`Blocked Journeys "${report.scanId}": blocked=${report.summary.blocked}, degraded=${report.summary.degraded}, clear=${report.summary.clear}`);
    console.log(`Saved: ${path.join(runsDir, report.scanId, 'a11y-blocked-journeys.json')}`);
    return;
  }

  if (mode === 'sr-diff') {
    let beforeDir: string | undefined;
    let afterDir: string | undefined;
    let beforeUrl: string | undefined;
    let afterUrl: string | undefined;
    let fromRunId: string | undefined;
    let scanId: string | undefined;
    const routes: string[] = [];
    for (let i = 0; i < args.length; i++) {
      if (args[i] === '--before-dir' && args[i + 1]) beforeDir = args[++i];
      else if (args[i] === '--after-dir' && args[i + 1]) afterDir = args[++i];
      else if (args[i] === '--before-url' && args[i + 1]) beforeUrl = args[++i];
      else if (args[i] === '--after-url' && args[i + 1]) afterUrl = args[++i];
      else if (args[i] === '--from-run' && args[i + 1]) fromRunId = args[++i];
      else if (args[i] === '--route' && args[i + 1]) routes.push(args[++i]);
      else if (args[i] === '--scan-id' && args[i + 1]) scanId = args[++i];
    }
    const report = await runScreenReaderDiff({
      scanId,
      runsDir,
      beforeDir,
      afterDir,
      beforeUrl,
      afterUrl,
      fromRunId,
      routes: routes.length ? routes : undefined,
    });
    console.log(`Screen-Reader Diff "${report.scanId}": routes=${report.summary.routesCompared}, +${report.summary.totalAddedAnnouncements}/-${report.summary.totalRemovedAnnouncements}, warnings=${report.summary.totalRegressionWarnings}`);
    console.log(`Saved: ${path.join(runsDir, report.scanId, 'a11y-screen-reader-diff.json')}`);
    return;
  }

  console.error(`Unknown mode "${mode}". Use: deep | journeys | sr-diff`);
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
