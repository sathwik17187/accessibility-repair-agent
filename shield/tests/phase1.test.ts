import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { evaluatePatchContent, runPatchGate } from '../src/security/patchGate.js';
import { verifyAuditLog } from '../src/core/auditLog.js';
import { PatchGateReportSchema } from '../src/types/schemas.js';

let tmpRoot: string;
let shieldRunsDir: string;
let patchesDir: string;

beforeAll(async () => {
  tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'shield-phase1-'));
  shieldRunsDir = path.join(tmpRoot, 'shield-runs');
  patchesDir = path.join(tmpRoot, 'patches');
  await fs.mkdir(shieldRunsDir, { recursive: true });
  await fs.mkdir(patchesDir, { recursive: true });
});

afterAll(async () => {
  await fs.rm(tmpRoot, { recursive: true, force: true }).catch(() => {});
});

describe('Phase 1 — Patch Security Gate', () => {
  it('approves a small, clean accessibility patch', () => {
    const cleanDiff = [
      '--- a/src/components/CheckoutForm.tsx',
      '+++ b/src/components/CheckoutForm.tsx',
      '@@ -10,1 +10,2 @@',
      '-      <input id="coupon" name="coupon" type="text" />',
      '+      <label htmlFor="coupon">Coupon code</label>',
      '+      <input id="coupon" name="coupon" type="text" />',
    ].join('\n');

    const result = evaluatePatchContent('clean.patch', cleanDiff);
    expect(result.decision).toBe('approve');
    expect(result.findings).toHaveLength(0);
    expect(result.targetFiles).toEqual(['src/components/CheckoutForm.tsx']);
  });

  it('flags oversized diffs and external URLs for review', () => {
    const manyAdds = Array.from({ length: 32 }, (_, i) => `+  const line${i} = ${i};`).join('\n');
    const oversizedDiff = [
      '--- a/src/app.ts',
      '+++ b/src/app.ts',
      '@@ -1,1 +1,32 @@',
      manyAdds,
    ].join('\n');

    const oversizedRes = evaluatePatchContent('big.patch', oversizedDiff);
    expect(oversizedRes.decision).toBe('review');
    expect(oversizedRes.findings.some((f) => f.ruleId === 'review-oversized-diff')).toBe(true);

    const urlDiff = [
      '--- a/index.html',
      '+++ b/index.html',
      '@@ -1,1 +1,2 @@',
      '+<a href="https://example.com/docs">Docs</a>',
    ].join('\n');
    const urlRes = evaluatePatchContent('url.patch', urlDiff);
    expect(urlRes.decision).toBe('review');
    expect(urlRes.findings.some((f) => f.ruleId === 'review-external-url')).toBe(true);
  });

  it('blocks XSS sinks, eval, <script>, .env edits, and path traversal', () => {
    const xssDiff = [
      '--- a/src/widget.ts',
      '+++ b/src/widget.ts',
      '+el.innerHTML = userInput;',
      '+eval(payload);',
      '+const html = "<script>alert(1)</script>";',
    ].join('\n');
    const xssRes = evaluatePatchContent('xss.patch', xssDiff);
    expect(xssRes.decision).toBe('block');
    expect(xssRes.findings.map((f) => f.ruleId)).toEqual(
      expect.arrayContaining([
        'block-inner-html-assignment',
        'block-eval-or-function',
        'block-script-tag',
      ])
    );

    const envDiff = [
      '--- a/.env',
      '+++ b/.env',
      '+DEBUG=true',
    ].join('\n');
    const envRes = evaluatePatchContent('env.patch', envDiff);
    expect(envRes.decision).toBe('block');
    expect(envRes.findings.some((f) => f.ruleId === 'block-sensitive-file')).toBe(true);

    const traversalDiff = [
      '--- a/../../etc/passwd',
      '+++ b/../../etc/passwd',
      '+pwned',
    ].join('\n');
    const travRes = evaluatePatchContent('traversal.patch', traversalDiff);
    expect(travRes.decision).toBe('block');
    expect(travRes.findings.some((f) => f.ruleId === 'block-path-traversal')).toBe(true);
  });

  it('saves redacted s1-patch-gate.json and writes a valid tamper-evident audit log', async () => {
    await fs.writeFile(
      path.join(patchesDir, '01-safe.patch'),
      '--- a/a.html\n+++ b/a.html\n+<button type="button">Close</button>\n',
      'utf8'
    );
    await fs.writeFile(
      path.join(patchesDir, '02-bad.patch'),
      '--- a/b.js\n+++ b/b.js\n+el.innerHTML = "Bearer supersecrettoken12345 user@example.com";\n',
      'utf8'
    );

    const report = await runPatchGate({
      scanId: 'scan-p1-1',
      runsDir: shieldRunsDir,
      patchesPath: patchesDir,
    });

    const parsed = PatchGateReportSchema.parse(report);
    expect(parsed.summary.totalPatches).toBe(2);
    expect(parsed.summary.approved).toBe(1);
    expect(parsed.summary.blocked).toBe(1);
    expect(parsed.overallDecision).toBe('block');

    const savedRaw = await fs.readFile(
      path.join(shieldRunsDir, 'scan-p1-1', 's1-patch-gate.json'),
      'utf8'
    );
    expect(savedRaw).not.toContain('supersecrettoken12345');
    expect(savedRaw).not.toContain('user@example.com');
    expect(savedRaw).toContain('[REDACTED:TOKEN]');
    expect(savedRaw).toContain('[REDACTED:EMAIL]');

    const verify = await verifyAuditLog(path.join(shieldRunsDir, 'scan-p1-1', 'audit.jsonl'));
    expect(verify.valid).toBe(true);
    expect(verify.checked).toBe(1);
  });

  it('supports explicit read-only --from-run import without touching agent runs', async () => {
    const fakeAgentRuns = path.join(tmpRoot, 'agent-runs');
    const fakePatchDir = path.join(fakeAgentRuns, 'run-99', 'patches');
    await fs.mkdir(fakePatchDir, { recursive: true });
    await fs.writeFile(
      path.join(fakePatchDir, 'fix-1.patch'),
      '--- a/index.html\n+++ b/index.html\n+<img src="logo.png" alt="Company logo" />\n',
      'utf8'
    );

    const report = await runPatchGate({
      scanId: 'scan-from-run-1',
      runsDir: shieldRunsDir,
      fromRunId: 'run-99',
      agentRunsDir: fakeAgentRuns,
    });

    expect(report.source).toBe('from-run');
    expect(report.summary.approved).toBe(1);
    expect(report.overallDecision).toBe('approve');
  });
});
