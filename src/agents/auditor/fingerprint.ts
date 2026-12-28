import crypto from 'node:crypto';
import type { AuditFinding, FindingSeverity } from '../../types/auditor.js';

const SEVERITY_ORDER: Record<FindingSeverity, number> = {
  critical: 0,
  serious: 1,
  moderate: 2,
  minor: 3,
};

export type AxeTarget = string | readonly (string | readonly string[])[];

/**
 * Flattens axe selector targets (which may be nested arrays for shadow DOM
 * and iframes) into a stable, normalized selector string.
 */
export function normalizeSelector(raw: unknown): string {
  const flatten = (value: unknown): string[] => {
    if (typeof value === 'string') return [value.trim()];
    if (Array.isArray(value)) return value.flatMap(flatten);
    if (value == null) return [];
    return [String(value).trim()];
  };

  const parts = flatten(raw)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  return parts.join(' >>> ');
}

/**
 * Extracts only the route pathname + search query so finding IDs stay stable
 * across ports, hosts, and protocols.
 */
export function extractRoutePath(routeUrl: string): string {
  try {
    const parsed = new URL(routeUrl);
    let pathname = parsed.pathname || '/';
    if (pathname.length > 1 && pathname.endsWith('/')) {
      pathname = pathname.slice(0, -1);
    }
    return pathname + parsed.search;
  } catch {
    const cleaned = routeUrl.split('#')[0].trim() || '/';
    return cleaned.length > 1 && cleaned.endsWith('/') ? cleaned.slice(0, -1) : cleaned;
  }
}

/**
 * Stable finding ID based solely on ruleId + routePath + normalized selector.
 * Excludes state, time, runId, list position, port, screenshot path, and AI text.
 */
export function computeFindingId(input: {
  ruleId: string;
  routeUrl: string;
  selector: string;
}): string {
  const routePath = extractRoutePath(input.routeUrl);
  const normSelector = normalizeSelector(input.selector);
  const payload = `${input.ruleId.trim()}\n${routePath}\n${normSelector}`;
  const digest = crypto.createHash('sha256').update(payload, 'utf8').digest('hex').slice(0, 16);
  return `a11y-${digest}`;
}

/**
 * Parses axe WCAG criterion tags such as "wcag412" -> "4.1.2" and
 * "wcag1410" -> "1.4.10". Ignores level/version tags like "wcag2aa", "wcag21a".
 */
export function parseWcagRefs(tags: readonly string[]): string[] {
  const refs = new Set<string>();
  for (const rawTag of tags) {
    const tag = rawTag.trim().toLowerCase();
    // Criterion tags are strictly wcag + 3 or 4 digits (e.g. wcag111, wcag412, wcag1410, wcag258).
    // Level/version tags always end with 'a', 'aa', or 'aaa' (e.g. wcag2a, wcag21aa, wcag22aa).
    const match = /^wcag(\d)(\d)(\d{1,2})$/.exec(tag);
    if (!match) continue;
    refs.add(`${match[1]}.${match[2]}.${match[3]}`);
  }
  return Array.from(refs).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
}

export function truncateHtmlSnippet(html: string, maxLength = 1000): string {
  const value = String(html ?? '');
  if (value.length <= maxLength) return value;
  return `${value.slice(0, maxLength - 1)}…`;
}

/**
 * Merges duplicate findings (same rule + route path + normalized selector) across
 * states. If present in 'initial', 'initial' is always kept as stateId; otherwise
 * the first seen state is kept and all other states go in alsoSeenIn.
 * Findings are sorted deterministically by severity, route path, ruleId, selector.
 */
export function deduplicateAndSortFindings(findings: AuditFinding[]): AuditFinding[] {
  const merged = new Map<string, AuditFinding>();

  for (const finding of findings) {
    const normSelector = normalizeSelector(finding.selector);
    const id = computeFindingId({
      ruleId: finding.ruleId,
      routeUrl: finding.routeUrl,
      selector: normSelector,
    });

    const normalized: AuditFinding = {
      ...finding,
      id,
      selector: normSelector,
      htmlSnippet: truncateHtmlSnippet(finding.htmlSnippet, 1000),
      alsoSeenIn: [...finding.alsoSeenIn],
    };

    const existing = merged.get(id);
    if (!existing) {
      merged.set(id, normalized);
      continue;
    }

    const states = new Set<string>([
      existing.stateId,
      ...existing.alsoSeenIn,
      normalized.stateId,
      ...normalized.alsoSeenIn,
    ]);

    let primaryState = existing.stateId;
    if (states.has('initial')) {
      primaryState = 'initial';
    }
    states.delete(primaryState);

    // Upgrade status only if existing was best-practice and a real WCAG violation was seen
    const status =
      existing.status === 'best-practice' && normalized.status === 'violation'
        ? 'violation'
        : existing.status;

    const wcagRef = Array.from(new Set([...existing.wcagRef, ...normalized.wcagRef])).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true })
    );

    merged.set(id, {
      ...existing,
      status,
      stateId: primaryState,
      alsoSeenIn: Array.from(states).sort(),
      wcagRef,
      screenshotPath: existing.screenshotPath ?? normalized.screenshotPath,
      aiExplanation: existing.aiExplanation ?? normalized.aiExplanation,
    });
  }

  return Array.from(merged.values()).sort((a, b) => {
    const sevDiff = SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity];
    if (sevDiff !== 0) return sevDiff;

    const routeDiff = extractRoutePath(a.routeUrl).localeCompare(extractRoutePath(b.routeUrl));
    if (routeDiff !== 0) return routeDiff;

    const ruleDiff = a.ruleId.localeCompare(b.ruleId);
    if (ruleDiff !== 0) return ruleDiff;

    return a.selector.localeCompare(b.selector);
  });
}

export function computeSummary(findings: readonly AuditFinding[]): {
  byStatus: Record<string, number>;
  bySeverity: Record<string, number>;
  byRule: Record<string, number>;
} {
  const byStatus: Record<string, number> = {
    violation: 0,
    'needs-review': 0,
    'best-practice': 0,
  };
  const bySeverity: Record<string, number> = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
  };
  const byRule: Record<string, number> = {};

  for (const f of findings) {
    byStatus[f.status] = (byStatus[f.status] ?? 0) + 1;
    bySeverity[f.severity] = (bySeverity[f.severity] ?? 0) + 1;
    byRule[f.ruleId] = (byRule[f.ruleId] ?? 0) + 1;
  }

  return { byStatus, bySeverity, byRule };
}
