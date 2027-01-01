import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import {
  SecurityAuditReportSchema,
  type SecurityAuditReport,
  type SecurityCategory,
  type SecurityFinding,
  type SecuritySeverity,
} from '../types/schemas.js';
import { resolveSafeChildDir, validateTargetUrl } from '../core/inputLoader.js';
import { redactData, redactString } from '../core/redact.js';
import { TamperEvidentAuditLog } from '../core/auditLog.js';

const SECURITY_DISCLAIMER =
  'Read-only passive security checks detect common misconfigurations but do not replace penetration testing or full security audits.';

const SEVERITY_RANK: Record<SecuritySeverity, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  info: 4,
};

function computeFindingId(ruleId: string, rawUrl: string, discriminator: string): string {
  let routePath = rawUrl;
  try {
    routePath = new URL(rawUrl).pathname || '/';
  } catch {
    // keep rawUrl
  }
  const digest = crypto
    .createHash('sha256')
    .update(`${ruleId}\n${routePath}\n${discriminator}`, 'utf8')
    .digest('hex')
    .slice(0, 16);
  return `sec-${digest}`;
}

function getSetCookies(headers: Headers): string[] {
  const maybeGetSetCookie = (headers as unknown as { getSetCookie?: () => string[] }).getSetCookie;
  if (typeof maybeGetSetCookie === 'function') {
    return maybeGetSetCookie.call(headers);
  }
  const single = headers.get('set-cookie');
  return single ? [single] : [];
}

function pushFinding(
  out: SecurityFinding[],
  input: {
    url: string;
    ruleId: string;
    category: SecurityCategory;
    severity: SecuritySeverity;
    title: string;
    evidence: string;
    remediation: string;
    discriminator?: string;
  }
) {
  const safeEvidence = redactString(input.evidence).value.slice(0, 499);
  out.push({
    id: computeFindingId(input.ruleId, input.url, input.discriminator ?? safeEvidence),
    url: redactString(input.url).value,
    ruleId: input.ruleId,
    category: input.category,
    severity: input.severity,
    title: input.title,
    evidence: safeEvidence,
    remediation: input.remediation,
  });
}

function analyzeHeaders(parsedUrl: URL, headers: Headers, out: SecurityFinding[]) {
  const url = parsedUrl.toString();
  const isHttps = parsedUrl.protocol === 'https:';

  const csp = headers.get('content-security-policy');
  if (!csp) {
    pushFinding(out, {
      url,
      ruleId: 'missing-csp',
      category: 'headers',
      severity: 'high',
      title: 'Missing Content-Security-Policy header',
      evidence: 'Response does not include a Content-Security-Policy header.',
      remediation: 'Add a restrictive Content-Security-Policy header limiting script, style, and frame sources.',
    });
  } else if (/\bunsafe-eval\b/i.test(csp) || /\bunsafe-inline\b/i.test(csp)) {
    pushFinding(out, {
      url,
      ruleId: 'weak-csp',
      category: 'headers',
      severity: 'medium',
      title: 'Content-Security-Policy allows unsafe-inline or unsafe-eval',
      evidence: csp,
      remediation: 'Remove unsafe-inline and unsafe-eval; use nonces or hashes for required scripts.',
    });
  }

  const xcto = headers.get('x-content-type-options');
  if (!xcto || xcto.trim().toLowerCase() !== 'nosniff') {
    pushFinding(out, {
      url,
      ruleId: 'missing-x-content-type-options',
      category: 'headers',
      severity: 'low',
      title: 'Missing or invalid X-Content-Type-Options header',
      evidence: xcto ? `X-Content-Type-Options: ${xcto}` : 'Header not set.',
      remediation: 'Set X-Content-Type-Options: nosniff.',
    });
  }

  if (!headers.get('referrer-policy')) {
    pushFinding(out, {
      url,
      ruleId: 'missing-referrer-policy',
      category: 'headers',
      severity: 'low',
      title: 'Missing Referrer-Policy header',
      evidence: 'Header not set.',
      remediation: 'Set Referrer-Policy: strict-origin-when-cross-origin or no-referrer.',
    });
  }

  const hasFrameAncestors = Boolean(csp && /\bframe-ancestors\b/i.test(csp));
  if (!headers.get('x-frame-options') && !hasFrameAncestors) {
    pushFinding(out, {
      url,
      ruleId: 'missing-clickjacking-protection',
      category: 'headers',
      severity: 'medium',
      title: 'Missing X-Frame-Options or CSP frame-ancestors',
      evidence: 'Neither X-Frame-Options nor CSP frame-ancestors is configured.',
      remediation: 'Set X-Frame-Options: DENY (or SAMEORIGIN) or CSP frame-ancestors \'none\'.',
    });
  }

  if (isHttps && !headers.get('strict-transport-security')) {
    pushFinding(out, {
      url,
      ruleId: 'missing-hsts',
      category: 'headers',
      severity: 'medium',
      title: 'Missing Strict-Transport-Security header on HTTPS response',
      evidence: 'HSTS header not set on HTTPS endpoint.',
      remediation: 'Set Strict-Transport-Security: max-age=31536000; includeSubDomains.',
    });
  }

  // Cookie security flags (always mask cookie value)
  for (const rawCookie of getSetCookies(headers)) {
    const cookieName = rawCookie.split('=')[0]?.trim() || 'cookie';
    const lower = rawCookie.toLowerCase();
    const maskedCookie = `${cookieName}=[REDACTED:COOKIE]`;

    if (!lower.includes('httponly')) {
      pushFinding(out, {
        url,
        ruleId: 'cookie-missing-httponly',
        category: 'cookies',
        severity: 'medium',
        title: `Cookie "${cookieName}" is missing HttpOnly flag`,
        evidence: maskedCookie,
        remediation: 'Add HttpOnly so client-side scripts cannot read the cookie.',
        discriminator: cookieName,
      });
    }
    if (isHttps && !lower.includes('secure')) {
      pushFinding(out, {
        url,
        ruleId: 'cookie-missing-secure',
        category: 'cookies',
        severity: 'medium',
        title: `Cookie "${cookieName}" is missing Secure flag over HTTPS`,
        evidence: maskedCookie,
        remediation: 'Add Secure so the cookie is sent only over HTTPS.',
        discriminator: cookieName,
      });
    }
    if (!lower.includes('samesite=')) {
      pushFinding(out, {
        url,
        ruleId: 'cookie-missing-samesite',
        category: 'cookies',
        severity: 'low',
        title: `Cookie "${cookieName}" is missing SameSite attribute`,
        evidence: maskedCookie,
        remediation: 'Add SameSite=Lax or SameSite=Strict to reduce CSRF risk.',
        discriminator: cookieName,
      });
    } else if (/samesite\s*=\s*none/i.test(rawCookie) && !lower.includes('secure')) {
      pushFinding(out, {
        url,
        ruleId: 'cookie-samesite-none-insecure',
        category: 'cookies',
        severity: 'medium',
        title: `Cookie "${cookieName}" uses SameSite=None without Secure`,
        evidence: maskedCookie,
        remediation: 'Always pair SameSite=None with Secure.',
        discriminator: cookieName,
      });
    }
  }
}

function analyzeHtml(parsedUrl: URL, html: string, out: SecurityFinding[]) {
  const url = parsedUrl.toString();
  const isHttps = parsedUrl.protocol === 'https:';

  // Mixed content (http:// subresources on https:// page)
  if (isHttps) {
    for (const m of html.matchAll(/<(script|iframe|img|link)\b[^>]*\b(?:src|href)=["'](http:\/\/[^"']+)["'][^>]*>/gi)) {
      const tag = m[1].toLowerCase();
      const target = m[2];
      const active = tag === 'script' || tag === 'iframe';
      pushFinding(out, {
        url,
        ruleId: 'mixed-content',
        category: 'mixed-content',
        severity: active ? 'high' : 'medium',
        title: `Insecure HTTP ${tag} subresource on HTTPS page`,
        evidence: `${tag}: ${target}`,
        remediation: 'Load all subresources over HTTPS.',
        discriminator: `${tag}:${target}`,
      });
    }
  }

  // External scripts missing SRI integrity attribute
  for (const m of html.matchAll(/<script\b([^>]*\bsrc=["'](https?:\/\/[^"']+)["'][^>]*)>/gi)) {
    const attrs = m[1];
    const src = m[2];
    try {
      const scriptOrigin = new URL(src).origin;
      if (scriptOrigin !== parsedUrl.origin && !/\bintegrity\s*=/i.test(attrs)) {
        pushFinding(out, {
          url,
          ruleId: 'missing-sri',
          category: 'sri',
          severity: 'medium',
          title: 'External script is missing Subresource Integrity (SRI)',
          evidence: `<script src="${src}">`,
          remediation: 'Add integrity="sha384-..." and crossorigin="anonymous" to third-party scripts.',
          discriminator: src,
        });
      }
    } catch {
      // ignore malformed script URL
    }
  }

  // target="_blank" without rel="noopener" / noreferrer
  for (const m of html.matchAll(/<a\b([^>]*\btarget=["']_blank["'][^>]*)>/gi)) {
    const attrs = m[1];
    const relMatch = /\brel=["']([^"']*)["']/i.exec(attrs);
    const rel = (relMatch?.[1] ?? '').toLowerCase();
    if (!rel.includes('noopener') && !rel.includes('noreferrer')) {
      const hrefMatch = /\bhref=["']([^"']*)["']/i.exec(attrs);
      pushFinding(out, {
        url,
        ruleId: 'unsafe-target-blank',
        category: 'unsafe-link',
        severity: 'medium',
        title: 'Link with target="_blank" is missing rel="noopener noreferrer"',
        evidence: m[0].slice(0, 200),
        remediation: 'Add rel="noopener noreferrer" to links that open in a new tab.',
        discriminator: hrefMatch?.[1] ?? m[0].slice(0, 80),
      });
    }
  }

  // javascript: URIs in href/src/action
  for (const m of html.matchAll(/\b(href|src|action)=["']\s*(javascript:[^"']*)["']/gi)) {
    pushFinding(out, {
      url,
      ruleId: 'javascript-uri-sink',
      category: 'inline-sink',
      severity: 'high',
      title: `Dangerous javascript: URI found in ${m[1]} attribute`,
      evidence: `${m[1]}="${m[2].slice(0, 120)}"`,
      remediation: 'Replace javascript: links with real buttons and addEventListener handlers.',
      discriminator: `${m[1]}:${m[2].slice(0, 60)}`,
    });
  }

  // Passive inline event handlers (onclick, onerror, onload, etc.)
  for (const m of html.matchAll(/<([a-z0-9-]+)\b[^>]*\b(on(?:click|error|load|mouseover|focus|input|submit))=["']([^"']*)["']/gi)) {
    pushFinding(out, {
      url,
      ruleId: 'inline-event-handler',
      category: 'inline-sink',
      severity: 'low',
      title: `Inline event handler "${m[2]}" found on <${m[1].toLowerCase()}>`,
      evidence: `<${m[1]} ${m[2]}="${m[3].slice(0, 120)}">`,
      remediation: 'Move inline event handlers into external scripts and enforce a strict CSP.',
      discriminator: `${m[1]}:${m[2]}:${m[3].slice(0, 40)}`,
    });
  }

  // Secret/credential exposure detection — NEVER persists the raw secret
  const redacted = redactString(html);
  for (const [kind, count] of Object.entries(redacted.summary.byKind)) {
    if (count <= 0) continue;
    const isSensitiveSecret = ['JWT', 'TOKEN', 'API_KEY', 'COOKIE', 'SECRET', 'CARD'].includes(kind);
    pushFinding(out, {
      url,
      ruleId: `exposed-${kind.toLowerCase()}`,
      category: 'exposed-secret',
      severity: isSensitiveSecret ? 'high' : 'low',
      title: `Potential ${kind} value detected in HTML response (${count} match${count === 1 ? '' : 'es'})`,
      evidence: `Detected ${count} redacted [REDACTED:${kind}] occurrence(s) in response body.`,
      remediation: `Remove raw ${kind} values from client-visible HTML and rotate credentials if exposed.`,
      discriminator: kind,
    });
  }
}

export interface RunSecurityAuditOptions {
  scanId?: string;
  runsDir?: string;
  urls: string[];
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

/**
 * Standalone read-only Web Security Auditor.
 * Accepts direct URLs and NEVER imports, starts, or depends on any Accessibility Agent.
 */
export async function runSecurityAudit(
  options: RunSecurityAuditOptions
): Promise<SecurityAuditReport> {
  const scanId = options.scanId ?? `sec-${Date.now()}`;
  const runsDir = options.runsDir ?? path.resolve('runs');
  const scanDir = resolveSafeChildDir(runsDir, scanId);
  const timeoutMs = options.timeoutMs ?? 15000;
  const fetchFn = options.fetchFn ?? fetch;

  await fs.mkdir(scanDir, { recursive: true });
  const auditLog = new TamperEvidentAuditLog(path.join(scanDir, 'audit.jsonl'));
  await auditLog.append('security-audit-started', { scanId, urlCount: options.urls.length });

  const uniqueUrls = Array.from(new Set(options.urls.map((u) => u.trim()).filter(Boolean)));
  const rawFindings: SecurityFinding[] = [];
  const skipped: Array<{ url: string; reason: string }> = [];
  let urlsScanned = 0;

  for (const rawUrl of uniqueUrls) {
    let parsedUrl: URL;
    try {
      parsedUrl = validateTargetUrl(rawUrl);
    } catch (err) {
      skipped.push({
        url: redactString(rawUrl).value,
        reason: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(parsedUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
      });

      urlsScanned++;
      analyzeHeaders(parsedUrl, res.headers, rawFindings);

      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (contentType.includes('text/html') || contentType.includes('application/xhtml+xml')) {
        const html = await res.text();
        analyzeHtml(parsedUrl, html.slice(0, 2 * 1024 * 1024), rawFindings);
      }
    } catch (err) {
      skipped.push({
        url: redactString(rawUrl).value,
        reason: err instanceof Error ? err.message : String(err),
      });
    } finally {
      clearTimeout(timer);
    }
  }

  // Deduplicate by stable ID and sort by severity
  const byId = new Map<string, SecurityFinding>();
  for (const f of rawFindings) {
    if (!byId.has(f.id)) byId.set(f.id, f);
  }
  const findings = Array.from(byId.values()).sort(
    (a, b) => SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity] || a.ruleId.localeCompare(b.ruleId)
  );

  const bySeverity: Record<string, number> = { critical: 0, high: 0, medium: 0, low: 0, info: 0 };
  const byCategory: Record<string, number> = {};
  for (const f of findings) {
    bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
    byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
  }

  const report = redactData(
    SecurityAuditReportSchema.parse({
      schemaVersion: '1.0',
      scanId,
      generatedAt: new Date().toISOString(),
      urlsPlanned: uniqueUrls.length,
      urlsScanned,
      skipped,
      summary: {
        totalFindings: findings.length,
        bySeverity,
        byCategory,
      },
      findings,
      disclaimer: SECURITY_DISCLAIMER,
    })
  ).value;

  const outPath = path.join(scanDir, 's2-security-findings.json');
  const tmpPath = `${outPath}.tmp-${process.pid}-${Date.now()}`;
  await fs.writeFile(tmpPath, JSON.stringify(report, null, 2), 'utf8');
  await fs.rename(tmpPath, outPath);

  await auditLog.append('security-audit-finished', {
    scanId,
    urlsScanned,
    totalFindings: report.summary.totalFindings,
    skippedCount: skipped.length,
  });

  return report;
}
