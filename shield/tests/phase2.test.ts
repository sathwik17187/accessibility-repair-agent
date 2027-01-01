import fs from 'node:fs/promises';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runSecurityAudit } from '../src/security/securityAuditor.js';
import { SecurityAuditReportSchema } from '../src/types/schemas.js';
import { verifyAuditLog } from '../src/core/auditLog.js';

let server: http.Server;
let baseUrl: string;
let tmpRunsDir: string;

const FAKE_API_KEY = 'sk-ABCDEF1234567890abcdef';
const FAKE_EMAIL = 'leak-test@example.org';

beforeAll(async () => {
  tmpRunsDir = await fs.mkdtemp(path.join(os.tmpdir(), 'shield-phase2-'));

  server = http.createServer((req, res) => {
    if (req.url === '/insecure') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': 'sid=supersecretcookie123',
      });
      res.end(`<!doctype html>
<html>
<head><title>Insecure</title></head>
<body>
  <a href="https://example.com" target="_blank">External</a>
  <a href="javascript:alert(1)">Bad link</a>
  <button onclick="doThing()">Inline handler</button>
  <script src="https://cdn.example.net/lib.js"></script>
  <p>Debug key: ${FAKE_API_KEY} contact: ${FAKE_EMAIL}</p>
</body>
</html>`);
      return;
    }

    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'Set-Cookie': 'sid=abc; HttpOnly; SameSite=Lax',
    });
    res.end(`<!doctype html>
<html>
<head><title>Clean</title></head>
<body>
  <a href="https://example.com" target="_blank" rel="noopener noreferrer">Safe external</a>
</body>
</html>`);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await fs.rm(tmpRunsDir, { recursive: true, force: true }).catch(() => {});
});

describe('Phase 2: Standalone Web Security Auditor', () => {
  it('detects missing headers, insecure cookies, unsafe links, SRI, sinks, and redacts exposed secrets', async () => {
    const scanId = 'sec-insecure-1';
    const report = await runSecurityAudit({
      scanId,
      runsDir: tmpRunsDir,
      urls: [`${baseUrl}/insecure`],
    });

    const parsed = SecurityAuditReportSchema.parse(report);
    expect(parsed.urlsScanned).toBe(1);
    const rules = parsed.findings.map((f) => f.ruleId);

    expect(rules).toContain('missing-csp');
    expect(rules).toContain('missing-x-content-type-options');
    expect(rules).toContain('missing-referrer-policy');
    expect(rules).toContain('missing-clickjacking-protection');
    expect(rules).toContain('cookie-missing-httponly');
    expect(rules).toContain('cookie-missing-samesite');
    expect(rules).toContain('unsafe-target-blank');
    expect(rules).toContain('missing-sri');
    expect(rules).toContain('javascript-uri-sink');
    expect(rules).toContain('inline-event-handler');
    expect(rules).toContain('exposed-api_key');
    expect(rules).toContain('exposed-email');

    // CRITICAL: raw secrets and cookies must NEVER be written to disk
    const rawJson = await fs.readFile(
      path.join(tmpRunsDir, scanId, 's2-security-findings.json'),
      'utf8'
    );
    expect(rawJson).not.toContain(FAKE_API_KEY);
    expect(rawJson).not.toContain(FAKE_EMAIL);
    expect(rawJson).not.toContain('supersecretcookie123');

    // Audit log chain must be intact
    const logCheck = await verifyAuditLog(path.join(tmpRunsDir, scanId, 'audit.jsonl'));
    expect(logCheck.valid).toBe(true);
    expect(logCheck.checked).toBe(2);
  });

  it('reports zero findings on a properly hardened page', async () => {
    const report = await runSecurityAudit({
      scanId: 'sec-clean-1',
      runsDir: tmpRunsDir,
      urls: [`${baseUrl}/clean`],
    });

    expect(report.summary.totalFindings).toBe(0);
  });

  it('detects mixed content and missing HSTS on HTTPS pages via mocked fetch', async () => {
    const mockFetch: typeof fetch = async () =>
      new Response(
        '<html><body><script src="http://insecure.example/x.js"></script></body></html>',
        {
          status: 200,
          headers: {
            'Content-Type': 'text/html; charset=utf-8',
            'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
            'X-Content-Type-Options': 'nosniff',
            'Referrer-Policy': 'no-referrer',
          },
        }
      );

    const report = await runSecurityAudit({
      scanId: 'sec-https-1',
      runsDir: tmpRunsDir,
      urls: ['https://example.test/page'],
      fetchFn: mockFetch,
    });

    const rules = report.findings.map((f) => f.ruleId);
    expect(rules).toContain('missing-hsts');
    expect(rules).toContain('mixed-content');
  });

  it('skips unsafe URL schemes cleanly without throwing', async () => {
    const report = await runSecurityAudit({
      scanId: 'sec-skip-1',
      runsDir: tmpRunsDir,
      urls: ['javascript:alert(1)', `${baseUrl}/clean`],
    });
    expect(report.urlsPlanned).toBe(2);
    expect(report.urlsScanned).toBe(1);
    expect(report.skipped).toHaveLength(1);
  });
});
