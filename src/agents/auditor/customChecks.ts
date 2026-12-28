import type { Page } from 'playwright';
import type { AuditFinding, FindingStatus } from '../../types/auditor.js';
import { computeFindingId, truncateHtmlSnippet } from './fingerprint.js';

const MAX_FOCUS_TABS = 100;
const FOCUS_CLIP_PADDING = 8;

interface FocusSnapshot {
  selector: string;
  htmlSnippet: string;
  isTextField: boolean;
  styleSignature: string;
  scrollX: number;
  scrollY: number;
  clip: { x: number; y: number; width: number; height: number } | null;
  beforeBuf: Buffer | null;
}

interface RawTextCheckFinding {
  ruleId: string;
  title: string;
  description: string;
  wcagRef: string[];
  severity: 'critical' | 'serious' | 'moderate' | 'minor';
  selector: string;
  htmlSnippet: string;
  failureSummary: string;
  remediationHint: string;
}

/**
 * Checks that axe-core does not reliably cover:
 * - custom-focus-visible (WCAG 2.4.7)
 * - custom-placeholder-only-label (WCAG 3.3.2)
 * - custom-generic-link-text (WCAG 2.4.4)
 * - custom-suspicious-alt (WCAG 1.1.1)
 */
export async function runCustomChecks(
  page: Page,
  routeUrl: string,
  stateId: string
): Promise<AuditFinding[]> {
  const textFindings = await runDomTextChecks(page, routeUrl, stateId);
  const focusFindings = await runFocusVisibilityCheck(page, routeUrl, stateId);
  return [...textFindings, ...focusFindings];
}

async function runDomTextChecks(
  page: Page,
  routeUrl: string,
  stateId: string
): Promise<AuditFinding[]> {
  const raw = await page.evaluate((): RawTextCheckFinding[] => {
    const buildSelector = (el: Element): string => {
      if (el.id) return `#${CSS.escape(el.id)}`;
      const testId = el.getAttribute('data-testid');
      if (testId) return `[data-testid="${CSS.escape(testId)}"]`;
      const name = el.getAttribute('name');
      if (name && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) {
        const byName = `${el.tagName.toLowerCase()}[name="${CSS.escape(name)}"]`;
        if (document.querySelectorAll(byName).length === 1) return byName;
      }
      const parts: string[] = [];
      let curr: Element | null = el;
      let depth = 0;
      while (curr && curr.nodeType === 1 && depth < 5) {
        let seg = curr.tagName.toLowerCase();
        if (curr.id) {
          parts.unshift(`#${CSS.escape(curr.id)}`);
          break;
        }
        const parentEl: Element | null = curr.parentElement;
        if (parentEl) {
          const siblings = Array.from(parentEl.children).filter(
            (c) => c.tagName === curr!.tagName
          );
          if (siblings.length > 1) {
            seg += `:nth-of-type(${siblings.indexOf(curr) + 1})`;
          }
        }
        parts.unshift(seg);
        curr = parentEl;
        depth++;
      }
      return parts.join(' > ');
    };

    const isVisible = (el: Element): boolean => {
      const htmlEl = el as HTMLElement;
      const style = window.getComputedStyle(htmlEl);
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') {
        return false;
      }
      const rect = htmlEl.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };

    const getLabelledByText = (el: Element): string => {
      const ids = (el.getAttribute('aria-labelledby') || '').trim().split(/\s+/).filter(Boolean);
      const texts: string[] = [];
      for (const id of ids) {
        const ref = document.getElementById(id);
        const text = (ref?.textContent || '').trim();
        if (text) texts.push(text);
      }
      return texts.join(' ').trim();
    };

    const getAccessibleLinkName = (el: Element): string => {
      const ariaLabel = (el.getAttribute('aria-label') || '').trim();
      if (ariaLabel) return ariaLabel;
      const labelledBy = getLabelledByText(el);
      if (labelledBy) return labelledBy;
      const imgAlts = Array.from(el.querySelectorAll('img[alt]'))
        .map((img) => (img.getAttribute('alt') || '').trim())
        .filter(Boolean);
      const text = (el.textContent || '').trim().replace(/\s+/g, ' ');
      return [text, ...imgAlts].filter(Boolean).join(' ').trim();
    };

    const findings: RawTextCheckFinding[] = [];

    // 1. custom-placeholder-only-label (WCAG 3.3.2)
    const excludedInputTypes = new Set([
      'hidden',
      'button',
      'submit',
      'reset',
      'image',
      'checkbox',
      'radio',
      'range',
      'color',
      'file',
    ]);
    document.querySelectorAll('input, textarea').forEach((el) => {
      if (!isVisible(el)) return;
      const tag = el.tagName.toLowerCase();
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (tag === 'input' && excludedInputTypes.has(type)) return;

      const placeholder = (el.getAttribute('placeholder') || '').trim();
      if (!placeholder) return;

      const id = el.getAttribute('id');
      const hasExplicitLabel = Boolean(
        id && document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent?.trim()
      );
      const hasParentLabel = Boolean(el.closest('label')?.textContent?.trim());
      const hasAriaLabel = Boolean((el.getAttribute('aria-label') || '').trim());
      const hasAriaLabelledBy = Boolean(getLabelledByText(el));
      const hasTitle = Boolean((el.getAttribute('title') || '').trim());

      if (hasExplicitLabel || hasParentLabel || hasAriaLabel || hasAriaLabelledBy || hasTitle) {
        return;
      }

      findings.push({
        ruleId: 'custom-placeholder-only-label',
        title: 'Form field relies only on placeholder text as its label',
        description:
          'Placeholder text disappears when users type and is not a reliable accessible label across browsers and assistive technologies.',
        wcagRef: ['3.3.2'],
        severity: 'moderate',
        selector: buildSelector(el),
        htmlSnippet: el.outerHTML.slice(0, 1000),
        failureSummary: `Field uses placeholder="${placeholder}" without a persistent <label>, aria-label, or aria-labelledby.`,
        remediationHint:
          'Add a visible <label for="..."> element associated with this field and keep placeholder only for example input formats.',
      });
    });

    // 2. custom-generic-link-text (WCAG 2.4.4)
    const genericPhrases = new Set([
      'click here',
      'here',
      'read more',
      'learn more',
      'more',
      'more info',
      'more information',
      'details',
      'view more',
      'see more',
      'continue',
      'link',
      'go',
      'this link',
    ]);

    document.querySelectorAll('a[href]').forEach((el) => {
      if (!isVisible(el)) return;
      const accessibleName = getAccessibleLinkName(el);
      if (!accessibleName) return;

      const normalized = accessibleName
        .toLowerCase()
        .replace(/[.,!?:;'"()\[\]{}…]+/g, '')
        .replace(/\s+/g, ' ')
        .trim();

      if (!genericPhrases.has(normalized)) return;

      // If aria-describedby provides extra context, skip flagging
      const describedBy = (el.getAttribute('aria-describedby') || '').trim();
      if (describedBy) {
        const descText = describedBy
          .split(/\s+/)
          .map((id) => (document.getElementById(id)?.textContent || '').trim())
          .join(' ')
          .trim();
        if (descText) return;
      }

      findings.push({
        ruleId: 'custom-generic-link-text',
        title: 'Link uses generic text without descriptive context',
        description:
          'Generic link phrases like "click here" or "read more" do not tell screen reader users navigating by links where the link goes.',
        wcagRef: ['2.4.4'],
        severity: 'moderate',
        selector: buildSelector(el),
        htmlSnippet: el.outerHTML.slice(0, 1000),
        failureSummary: `Link text "${accessibleName}" is too generic to describe its destination.`,
        remediationHint:
          'Replace the link text with a clear description of its destination, or add descriptive context via aria-label or aria-describedby.',
      });
    });

    // 3. custom-suspicious-alt (WCAG 1.1.1)
    const genericAltWords = new Set([
      'image',
      'img',
      'photo',
      'picture',
      'pic',
      'graphic',
      'icon',
      'logo',
      'banner',
      'untitled',
      'placeholder',
      'photograph',
      'thumbnail',
    ]);
    const filenamePattern =
      /^[\w\-./\s]+\.(png|jpe?g|gif|webp|svg|bmp|avif|tiff?|ico)$/i;
    const cameraNamePattern = /^(img|dsc|pxl|pic|photo|image|screenshot|screen[\s_-]?shot)[_\-\s]?\d+/i;

    document.querySelectorAll('img[alt]').forEach((el) => {
      if (!isVisible(el)) return;
      const alt = (el.getAttribute('alt') || '').trim();
      // Empty alt="" marks a decorative image intentionally; skip it
      if (!alt) return;

      const lower = alt.toLowerCase().replace(/\s+/g, ' ').trim();
      const isFilename = filenamePattern.test(alt) || cameraNamePattern.test(alt);
      const isGeneric = genericAltWords.has(lower);

      if (!isFilename && !isGeneric) return;

      findings.push({
        ruleId: 'custom-suspicious-alt',
        title: 'Image alt text appears unhelpful or like a filename',
        description:
          'Automated checks can verify that an alt attribute exists, but filenames and generic words like "image" or "photo" do not describe the image content.',
        wcagRef: ['1.1.1'],
        severity: 'moderate',
        selector: buildSelector(el),
        htmlSnippet: el.outerHTML.slice(0, 1000),
        failureSummary: isFilename
          ? `Image alt="${alt}" looks like a file name rather than a meaningful description.`
          : `Image alt="${alt}" is a generic word that does not convey the image's meaning.`,
        remediationHint:
          'Provide concise, descriptive alt text explaining what the image conveys, or use alt="" if the image is purely decorative.',
      });
    });

    return findings;
  });

  return raw.map((item) => ({
    id: computeFindingId({
      ruleId: item.ruleId,
      routeUrl,
      selector: item.selector,
    }),
    status: 'needs-review' as const,
    routeUrl,
    stateId,
    alsoSeenIn: [],
    ruleId: item.ruleId,
    title: item.title,
    description: item.description,
    wcagRef: item.wcagRef,
    severity: item.severity,
    selector: item.selector,
    htmlSnippet: truncateHtmlSnippet(item.htmlSnippet, 1000),
    failureSummary: item.failureSummary,
    remediationHint: item.remediationHint,
    helpUrl: null,
    sourceTool: 'custom' as const,
    screenshotPath: null,
    aiExplanation: null,
  }));
}

async function runFocusVisibilityCheck(
  page: Page,
  routeUrl: string,
  stateId: string
): Promise<AuditFinding[]> {
  const findings: AuditFinding[] = [];

  // Record initial scroll & blur any active element
  await page.evaluate(() => {
    const active = document.activeElement as HTMLElement | null;
    if (active && active !== document.body && typeof active.blur === 'function') {
      active.blur();
    }
    window.scrollTo(0, 0);
  });
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
  );

  // Discover visible focusable elements and snapshot their unfocused styles & rects
  const candidates = await page.evaluate((padding: number) => {
    const buildSelector = (el: Element): string => {
      if (el.id) return `#${CSS.escape(el.id)}`;
      const testId = el.getAttribute('data-testid');
      if (testId) return `[data-testid="${CSS.escape(testId)}"]`;
      const name = el.getAttribute('name');
      if (name && ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) {
        const byName = `${el.tagName.toLowerCase()}[name="${CSS.escape(name)}"]`;
        if (document.querySelectorAll(byName).length === 1) return byName;
      }
      const parts: string[] = [];
      let curr: Element | null = el;
      let depth = 0;
      while (curr && curr.nodeType === 1 && depth < 5) {
        let seg = curr.tagName.toLowerCase();
        if (curr.id) {
          parts.unshift(`#${CSS.escape(curr.id)}`);
          break;
        }
        const parentEl: Element | null = curr.parentElement;
        if (parentEl) {
          const siblings = Array.from(parentEl.children).filter(
            (c) => c.tagName === curr!.tagName
          );
          if (siblings.length > 1) {
            seg += `:nth-of-type(${siblings.indexOf(curr) + 1})`;
          }
        }
        parts.unshift(seg);
        curr = parentEl;
        depth++;
      }
      return parts.join(' > ');
    };

    const readStyleSig = (el: Element, pseudo?: string): string => {
      const s = window.getComputedStyle(el, pseudo);
      return [
        s.outlineStyle,
        s.outlineWidth,
        s.outlineColor,
        s.outlineOffset,
        s.boxShadow,
        s.borderTopWidth,
        s.borderTopStyle,
        s.borderTopColor,
        s.borderRightWidth,
        s.borderRightStyle,
        s.borderRightColor,
        s.borderBottomWidth,
        s.borderBottomStyle,
        s.borderBottomColor,
        s.borderLeftWidth,
        s.borderLeftStyle,
        s.borderLeftColor,
        s.backgroundColor,
        s.color,
        s.textDecorationLine,
        s.textDecorationColor,
        s.textDecorationThickness,
        s.transform,
        s.opacity,
        s.filter,
        s.visibility,
        s.content,
      ].join('|');
    };

    const readFullSig = (el: Element): string => {
      const parts = [
        `self:${readStyleSig(el)}`,
        `before:${readStyleSig(el, '::before')}`,
        `after:${readStyleSig(el, '::after')}`,
      ];
      let parent = el.parentElement;
      for (let i = 0; i < 2 && parent; i++) {
        parts.push(`p${i}:${readStyleSig(parent)}`);
        parts.push(`p${i}b:${readStyleSig(parent, '::before')}`);
        parts.push(`p${i}a:${readStyleSig(parent, '::after')}`);
        parent = parent.parentElement;
      }
      return parts.join(';;');
    };

    const focusableQuery = [
      'a[href]',
      'button:not([disabled])',
      'input:not([disabled]):not([type="hidden"])',
      'select:not([disabled])',
      'textarea:not([disabled])',
      'summary',
      '[tabindex]:not([tabindex="-1"])',
    ].join(', ');

    const nodes = Array.from(document.querySelectorAll(focusableQuery)).filter((el) => {
      const htmlEl = el as HTMLElement;
      const tabIndexAttr = el.getAttribute('tabindex');
      if (tabIndexAttr === '-1') return false;
      const style = window.getComputedStyle(htmlEl);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
      const rect = htmlEl.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    });

    (window as unknown as Record<string, unknown>).__a11yFocusNodes = nodes;
    (window as unknown as Record<string, unknown>).__a11yReadFocusSig = readFullSig;

    const textInputTypes = new Set([
      '',
      'text',
      'search',
      'email',
      'url',
      'tel',
      'password',
      'number',
    ]);

    const vpW = window.innerWidth;
    const vpH = window.innerHeight;

    return nodes.slice(0, 100).map((el) => {
      const rect = el.getBoundingClientRect();
      const x = Math.max(0, Math.floor(rect.left - padding));
      const y = Math.max(0, Math.floor(rect.top - padding));
      const right = Math.min(vpW, Math.ceil(rect.right + padding));
      const bottom = Math.min(vpH, Math.ceil(rect.bottom + padding));
      const width = right - x;
      const height = bottom - y;

      const tag = el.tagName.toLowerCase();
      const inputType = (el.getAttribute('type') || '').toLowerCase();
      const isTextField =
        tag === 'textarea' ||
        (el as HTMLElement).isContentEditable ||
        (tag === 'input' && textInputTypes.has(inputType));

      return {
        selector: buildSelector(el),
        htmlSnippet: el.outerHTML.slice(0, 1000),
        isTextField,
        styleSignature: readFullSig(el),
        scrollX: window.scrollX,
        scrollY: window.scrollY,
        clip: width > 1 && height > 1 && x < vpW && y < vpH ? { x, y, width, height } : null,
      };
    });
  }, FOCUS_CLIP_PADDING);

  // Capture unfocused baseline screenshots for in-viewport elements
  const snapshots: FocusSnapshot[] = [];
  for (const cand of candidates) {
    let beforeBuf: Buffer | null = null;
    if (cand.clip) {
      beforeBuf = await page
        .screenshot({
          clip: cand.clip,
          animations: 'disabled',
          caret: 'hide',
        })
        .catch(() => null);
    }
    snapshots.push({ ...cand, beforeBuf });
  }

  // Detect active continuous animations that might make screenshot comparisons noisy
  const hasRunningAnimations = await page
    .evaluate(() => {
      if (typeof document.getAnimations !== 'function') return false;
      return document.getAnimations().some((a) => a.playState === 'running');
    })
    .catch(() => false);

  const seenIndices = new Set<number>();

  try {
    for (let step = 0; step < MAX_FOCUS_TABS; step++) {
      await page.keyboard.press('Tab');
      await page.evaluate(
        () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
      );

      const focused = await page.evaluate(() => {
        const active = document.activeElement;
        if (!active || active === document.body || active === document.documentElement) {
          return { done: true as const };
        }
        const win = window as unknown as Record<string, unknown>;
        const nodes = (win.__a11yFocusNodes as Element[] | undefined) || [];
        const readSig = win.__a11yReadFocusSig as ((el: Element) => string) | undefined;
        const index = nodes.indexOf(active);
        return {
          done: false as const,
          index,
          scrollX: window.scrollX,
          scrollY: window.scrollY,
          styleSignature: readSig ? readSig(active) : '',
        };
      });

      if (focused.done) break;
      if (focused.index < 0 || focused.index >= snapshots.length) continue;
      if (seenIndices.has(focused.index)) break;
      seenIndices.add(focused.index);

      const snap = snapshots[focused.index];
      const styleChanged = focused.styleSignature !== snap.styleSignature;
      const scrollChanged =
        Math.abs(focused.scrollX - snap.scrollX) >= 1 ||
        Math.abs(focused.scrollY - snap.scrollY) >= 1;

      if (styleChanged) {
        // Focus visibly updated computed styles on self, ::before, ::after, or parent (:focus-within)
        continue;
      }

      let imageChanged = false;
      let comparedPixels = false;

      if (snap.beforeBuf && snap.clip && !scrollChanged) {
        const afterBuf = await page
          .screenshot({
            clip: snap.clip,
            animations: 'disabled',
            caret: 'hide',
          })
          .catch(() => null);
        if (afterBuf) {
          comparedPixels = true;
          imageChanged = Buffer.compare(snap.beforeBuf, afterBuf) !== 0;
        }
      }

      if (imageChanged) {
        continue;
      }

      let status: FindingStatus;
      let failureSummary: string;

      if (snap.isTextField) {
        status = 'needs-review';
        failureSummary =
          'Text field shows no visible focus style or pixel change when caret is hidden; a text cursor or selection may be the only indicator.';
      } else if (!comparedPixels || scrollChanged || hasRunningAnimations) {
        status = 'needs-review';
        failureSummary = scrollChanged
          ? 'Element scrolled when focused and showed no computed focus style change; visual comparison could not be confirmed reliably.'
          : hasRunningAnimations
            ? 'Element showed no computed focus style change while page animations were running; please verify focus visibility manually.'
            : 'Element was outside the initial viewport snapshot and showed no computed focus style change; please verify focus visibility manually.';
      } else {
        status = 'violation';
        failureSummary =
          'Element receives keyboard focus via Tab with no visible pixel change and no computed style change (including ::before, ::after, and parent :focus-within).';
      }

      findings.push({
        id: computeFindingId({
          ruleId: 'custom-focus-visible',
          routeUrl,
          selector: snap.selector,
        }),
        status,
        routeUrl,
        stateId,
        alsoSeenIn: [],
        ruleId: 'custom-focus-visible',
        title: 'Keyboard focus indicator is not clearly visible',
        description:
          'Keyboard-only users need a clear visible indicator to know which element currently has focus.',
        wcagRef: ['2.4.7'],
        severity: status === 'violation' ? 'serious' : 'moderate',
        selector: snap.selector,
        htmlSnippet: truncateHtmlSnippet(snap.htmlSnippet, 1000),
        failureSummary,
        remediationHint:
          'Ensure focusable elements display a clear :focus-visible indicator (such as outline, box-shadow ring, or high-contrast border/background change). Do not remove outlines without an accessible replacement.',
        helpUrl: null,
        sourceTool: 'custom',
        screenshotPath: null,
        aiExplanation: null,
      });
    }
  } finally {
    await page
      .evaluate(() => {
        const win = window as unknown as Record<string, unknown>;
        delete win.__a11yFocusNodes;
        delete win.__a11yReadFocusSig;
        window.scrollTo(0, 0);
      })
      .catch(() => {});
  }

  return findings;
}
