import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from 'playwright';
import type { Result as AxeResult } from 'axe-core';
import type { AuditFinding, FindingSeverity, FindingStatus } from '../../types/auditor.js';
import {
  computeFindingId,
  normalizeSelector,
  parseWcagRefs,
  truncateHtmlSnippet,
} from './fingerprint.js';

export const WCAG_AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const;
export const BEST_PRACTICE_AXE_TAGS = ['best-practice'] as const;

export interface AxeRunOutput {
  findings: AuditFinding[];
  axeVersion: string;
}

function mapImpact(impact: AxeResult['impact']): FindingSeverity {
  if (impact === 'critical' || impact === 'serious' || impact === 'moderate' || impact === 'minor') {
    return impact;
  }
  return 'moderate';
}

function convertAxeResults(
  results: readonly AxeResult[],
  options: {
    routeUrl: string;
    stateId: string;
    status: FindingStatus;
    forceEmptyWcag?: boolean;
  }
): AuditFinding[] {
  const out: AuditFinding[] = [];

  for (const rule of results) {
    const wcagRef = options.forceEmptyWcag ? [] : parseWcagRefs(rule.tags ?? []);
    const baseSeverity = mapImpact(rule.impact);

    for (const node of rule.nodes ?? []) {
      const selector = normalizeSelector(node.target);
      if (!selector) continue;

      const severity = mapImpact(node.impact ?? rule.impact ?? baseSeverity);
      const failureSummary = (node.failureSummary || rule.help || rule.description || '').trim();
      const remediationHint = (node.failureSummary || rule.help || 'Review and fix this accessibility issue.').trim();

      out.push({
        id: computeFindingId({
          ruleId: rule.id,
          routeUrl: options.routeUrl,
          selector,
        }),
        status: options.status,
        routeUrl: options.routeUrl,
        stateId: options.stateId,
        alsoSeenIn: [],
        ruleId: rule.id,
        title: rule.help || rule.id,
        description: rule.description || rule.help || '',
        wcagRef,
        severity,
        selector,
        htmlSnippet: truncateHtmlSnippet(node.html || '', 1000),
        failureSummary,
        remediationHint,
        helpUrl: rule.helpUrl || null,
        sourceTool: 'axe-core',
        screenshotPath: null,
        aiExplanation: null,
      });
    }
  }

  return out;
}

/**
 * Runs axe-core twice per page/state:
 * 1) WCAG 2.0/2.1/2.2 A & AA rules (violations -> 'violation', incomplete -> 'needs-review')
 * 2) Best-practice rules such as heading-order and landmark-one-main
 *    (violations -> 'best-practice', wcagRef: []).
 */
export async function runAxeChecks(
  page: Page,
  routeUrl: string,
  stateId: string
): Promise<AxeRunOutput> {
  const wcagResults = await new AxeBuilder({ page })
    .withTags([...WCAG_AXE_TAGS])
    .analyze();

  const wcagViolations = convertAxeResults(wcagResults.violations, {
    routeUrl,
    stateId,
    status: 'violation',
  });

  const wcagIncomplete = convertAxeResults(wcagResults.incomplete, {
    routeUrl,
    stateId,
    status: 'needs-review',
  });

  const bestPracticeResults = await new AxeBuilder({ page })
    .withTags([...BEST_PRACTICE_AXE_TAGS])
    .analyze();

  // Keep best-practice findings separate and never re-classify a WCAG finding as best-practice
  const wcagIds = new Set([...wcagViolations, ...wcagIncomplete].map((f) => f.id));
  const bestPracticeFindings = convertAxeResults(bestPracticeResults.violations, {
    routeUrl,
    stateId,
    status: 'best-practice',
    forceEmptyWcag: true,
  }).filter((f) => !wcagIds.has(f.id));

  const axeVersion =
    wcagResults.testEngine?.version || bestPracticeResults.testEngine?.version || 'unknown';

  return {
    findings: [...wcagViolations, ...wcagIncomplete, ...bestPracticeFindings],
    axeVersion,
  };
}
