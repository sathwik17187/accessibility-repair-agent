import path from 'node:path';
import { runPatchGate } from './security/patchGate.js';
import { runSecurityAudit } from './security/securityAuditor.js';
import { runInjectionScan } from './security/injectionGuard.js';
import { generateSecurityReport } from './report/securityReport.js';
import { isValidSafeId } from './core/inputLoader.js';

async function main() {
  const args = process.argv.slice(2);
  let scanId = `shield-${Date.now()}`;
  const urls: string[] = [];
  let patchesPath: string | undefined;
  let fromRunId: string | undefined;
  let htmlFile: string | undefined;
  let inlineText: string | undefined;

  for (let i = 0; i < args.length; i++) {
    const flag = args[i];
    if (flag === '--scan-id' && args[i + 1]) scanId = args[++i];
    else if (flag === '--url' && args[i + 1]) urls.push(args[++i]);
    else if (flag === '--patches' && args[i + 1]) patchesPath = args[++i];
    else if (flag === '--from-run' && args[i + 1]) fromRunId = args[++i];
    else if (flag === '--html' && args[i + 1]) htmlFile = args[++i];
    else if (flag === '--text' && args[i + 1]) inlineText = args[++i];
    else {
      console.error(`Unknown argument: ${flag}`);
      console.error(
        'Usage: npm run shield -- [--scan-id <id>] [--url <url>] [--patches <dirOrFile>] [--from-run <runId>] [--html <file>] [--text <snippet>]'
      );
      process.exit(1);
    }
  }

  if (!isValidSafeId(scanId)) {
    console.error(`Invalid scan ID "${scanId}".`);
    process.exit(1);
  }

  const runsDir = path.resolve('runs');
  const patchGate =
    patchesPath || fromRunId
      ? await runPatchGate({ scanId, runsDir, patchesPath, fromRunId })
      : null;

  const securityAudit =
    urls.length > 0 ? await runSecurityAudit({ scanId, runsDir, urls }) : null;

  const injectionReport =
    urls.length > 0 || htmlFile || inlineText
      ? await runInjectionScan({
          scanId,
          runsDir,
          urls,
          filePaths: htmlFile ? [htmlFile] : undefined,
          items: inlineText ? [{ label: 'cli-input', content: inlineText }] : undefined,
        })
      : null;

  const finalReport = await generateSecurityReport({
    scanId,
    runsDir,
    patchGate,
    securityAudit,
    injectionReport,
  });

  console.log(`\nShield Cybersecurity Scan "${scanId}" finished: ${finalReport.overallStatus}`);
  console.log(`Audit Log Integrity: ${finalReport.auditLogIntegrity.valid ? 'VERIFIED' : 'TAMPERED'} (${finalReport.auditLogIntegrity.checked} entries)`);
  console.log(`Outputs saved in: ${path.join(runsDir, scanId)}`);
  console.log(finalReport.disclaimer);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
