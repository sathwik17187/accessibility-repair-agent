import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { isValidSafeId, resolveSafeChildDir } from './core/inputLoader.js';
import { verifyAuditLog } from './core/auditLog.js';
import { runPatchGate } from './security/patchGate.js';
import { runSecurityAudit } from './security/securityAuditor.js';
import { runInjectionScan } from './security/injectionGuard.js';
import { generateSecurityReport } from './report/securityReport.js';
import { FinalSecurityReportSchema } from './types/schemas.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SHIELD_ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(SHIELD_ROOT, 'public');
const DEFAULT_RUNS_DIR = path.join(SHIELD_ROOT, 'runs');
const DEFAULT_AGENT_RUNS_DIR = path.resolve(SHIELD_ROOT, '..', 'runs');

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.sarif': 'application/sarif+json; charset=utf-8',
  '.svg': 'image/svg+xml',
};

const ScanRequestSchema = z.object({
  urls: z.array(z.string().min(1)).optional(),
  patchesPath: z.string().min(1).optional(),
  fromRunId: z.string().min(1).optional(),
  injectionText: z.string().optional(),
  scanId: z.string().optional(),
});

const EXPORT_FILES: Record<string, { file: string; contentType: string }> = {
  json: { file: 's4-security-report.json', contentType: 'application/json; charset=utf-8' },
  md: { file: 'security-report.md', contentType: 'text/markdown; charset=utf-8' },
  html: { file: 'security-report.html', contentType: 'text/html; charset=utf-8' },
  sarif: { file: 'security-report.sarif', contentType: 'application/sarif+json; charset=utf-8' },
};

function sendJson(res: http.ServerResponse, status: number, data: unknown) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
  });
  res.end(JSON.stringify(data, null, 2));
}

async function readBody(req: http.IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export interface CreateShieldServerOptions {
  runsDir?: string;
  agentRunsDir?: string;
}

/**
 * Standalone Cybersecurity HTTP server (default port 4174).
 * Never launches, calls, or embeds any Accessibility Agent.
 */
export function createShieldServer(options: CreateShieldServerOptions = {}) {
  const runsDir = options.runsDir ?? DEFAULT_RUNS_DIR;
  const agentRunsDir = options.agentRunsDir ?? DEFAULT_AGENT_RUNS_DIR;

  return http.createServer(async (req, res) => {
    const reqUrl = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = reqUrl.pathname;

    // Optional read-only listing of existing agent runs for manual patch import dropdown
    if (req.method === 'GET' && pathname === '/api/shield/agent-runs') {
      const entries = await fs.readdir(agentRunsDir, { withFileTypes: true }).catch(() => []);
      const available: string[] = [];
      for (const entry of entries) {
        if (!entry.isDirectory() || !isValidSafeId(entry.name)) continue;
        const patchesDir = path.join(agentRunsDir, entry.name, 'patches');
        const hasPatches = await fs
          .access(patchesDir)
          .then(() => true)
          .catch(() => false);
        if (hasPatches) available.push(entry.name);
      }
      sendJson(res, 200, { runs: available.sort().reverse() });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/shield/scans') {
      const entries = await fs.readdir(runsDir, { withFileTypes: true }).catch(() => []);
      const scans: Array<{ scanId: string; overallStatus: string; generatedAt: string; validLog: boolean }> = [];
      for (const entry of entries) {
        if (!entry.isDirectory() || !isValidSafeId(entry.name)) continue;
        const reportPath = path.join(runsDir, entry.name, 's4-security-report.json');
        const raw = await fs.readFile(reportPath, 'utf8').catch(() => null);
        if (!raw) continue;
        try {
          const parsed = FinalSecurityReportSchema.parse(JSON.parse(raw));
          const logCheck = await verifyAuditLog(path.join(runsDir, entry.name, 'audit.jsonl'));
          scans.push({
            scanId: parsed.scanId,
            overallStatus: parsed.overallStatus,
            generatedAt: parsed.generatedAt,
            validLog: logCheck.valid,
          });
        } catch {
          // ignore corrupted historical folder
        }
      }
      sendJson(res, 200, { scans: scans.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt)) });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/shield/scan') {
      try {
        const rawBody = await readBody(req);
        const input = ScanRequestSchema.parse(JSON.parse(rawBody || '{}'));
        const scanId = input.scanId ?? `shield-${Date.now()}`;
        if (!isValidSafeId(scanId)) {
          sendJson(res, 400, { error: `Invalid scan ID "${scanId}"` });
          return;
        }
        if (input.fromRunId && !isValidSafeId(input.fromRunId)) {
          sendJson(res, 400, { error: `Invalid fromRunId "${input.fromRunId}"` });
          return;
        }

        const urls = (input.urls ?? []).map((u) => u.trim()).filter(Boolean);
        const injectionText = (input.injectionText ?? '').trim();
        const hasAnyInput =
          urls.length > 0 || Boolean(input.patchesPath) || Boolean(input.fromRunId) || Boolean(injectionText);
        if (!hasAnyInput) {
          sendJson(res, 400, {
            error: 'Provide at least one target URL, patch path, imported run ID, or prompt-injection snippet.',
          });
          return;
        }

        const patchGate =
          input.patchesPath || input.fromRunId
            ? await runPatchGate({
                scanId,
                runsDir,
                patchesPath: input.patchesPath,
                fromRunId: input.fromRunId,
                agentRunsDir,
              })
            : null;

        const securityAudit =
          urls.length > 0 ? await runSecurityAudit({ scanId, runsDir, urls }) : null;

        const injectionReport =
          urls.length > 0 || injectionText
            ? await runInjectionScan({
                scanId,
                runsDir,
                urls,
                items: injectionText
                  ? [{ label: 'dashboard-input', content: injectionText }]
                  : undefined,
              })
            : null;

        const report = await generateSecurityReport({
          scanId,
          runsDir,
          patchGate,
          securityAudit,
          injectionReport,
        });

        sendJson(res, 200, { scanId, report });
      } catch (err) {
        sendJson(res, 400, {
          error: err instanceof Error ? err.message : 'Shield scan failed',
        });
      }
      return;
    }

    const exportMatch = pathname.match(/^\/api\/shield\/scans\/([^/]+)\/export\/([^/]+)$/);
    if (req.method === 'GET' && exportMatch) {
      const scanId = decodeURIComponent(exportMatch[1]);
      const format = decodeURIComponent(exportMatch[2]).toLowerCase();
      if (!isValidSafeId(scanId)) {
        sendJson(res, 400, { error: `Invalid scan ID "${scanId}"` });
        return;
      }
      const spec = EXPORT_FILES[format];
      if (!spec) {
        sendJson(res, 400, { error: `Unsupported export format "${format}". Use json, md, html, or sarif.` });
        return;
      }
      try {
        const scanDir = resolveSafeChildDir(runsDir, scanId);
        const content = await fs.readFile(path.join(scanDir, spec.file));
        res.writeHead(200, {
          'Content-Type': spec.contentType,
          'Content-Disposition': `attachment; filename="${scanId}-${spec.file}"`,
          'X-Content-Type-Options': 'nosniff',
        });
        res.end(content);
      } catch {
        sendJson(res, 404, { error: 'Export file not found.' });
      }
      return;
    }

    const scanMatch = pathname.match(/^\/api\/shield\/scans\/(.+)$/);
    if (req.method === 'GET' && scanMatch) {
      const scanId = decodeURIComponent(scanMatch[1]);
      if (!isValidSafeId(scanId)) {
        sendJson(res, 400, { error: `Invalid scan ID "${scanId}"` });
        return;
      }
      try {
        const scanDir = resolveSafeChildDir(runsDir, scanId);
        const raw = await fs.readFile(path.join(scanDir, 's4-security-report.json'), 'utf8');
        const report = FinalSecurityReportSchema.parse(JSON.parse(raw));
        // Always re-verify the hash-chained audit log live on read!
        const liveIntegrity = await verifyAuditLog(path.join(scanDir, 'audit.jsonl'));
        sendJson(res, 200, {
          scanId,
          report: {
            ...report,
            auditLogIntegrity: liveIntegrity,
          },
        });
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          sendJson(res, 404, { error: `Scan "${scanId}" not found.` });
          return;
        }
        sendJson(res, 500, { error: err instanceof Error ? err.message : 'Failed to load scan' });
      }
      return;
    }

    // Serve static Cybersecurity dashboard from shield/public/
    const safePath = pathname === '/' ? '/index.html' : pathname;
    const filePath = path.join(PUBLIC_DIR, path.normalize(safePath).replace(/^(\.\.[/\\])+/, ''));
    try {
      const content = await fs.readFile(filePath);
      const ext = path.extname(filePath);
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'X-Frame-Options': 'DENY',
        'Referrer-Policy': 'no-referrer',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; frame-ancestors 'none'",
      });
      res.end(content);
    } catch {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not found');
    }
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.SHIELD_PORT || 4174);
  const server = createShieldServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`Shield Cybersecurity Dashboard running at http://127.0.0.1:${port}`);
  });
}
