export interface RedactionSummary {
  redactedCount: number;
  byKind: Record<string, number>;
}

interface RedactionRule {
  kind: string;
  placeholder: string;
  regex: RegExp;
  replace?: (match: string, ...args: string[]) => string;
}

const REDACTION_RULES: readonly RedactionRule[] = [
  // JWT tokens (three base64url segments starting with eyJ)
  {
    kind: 'JWT',
    placeholder: '[REDACTED:JWT]',
    regex: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g,
  },
  // Bearer authorization tokens
  {
    kind: 'TOKEN',
    placeholder: '[REDACTED:TOKEN]',
    regex: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi,
    replace: (_m, prefix) => `${prefix}[REDACTED:TOKEN]`,
  },
  // Common provider API key prefixes (OpenAI, GitHub, AWS, Slack, Stripe, Google)
  {
    kind: 'API_KEY',
    placeholder: '[REDACTED:API_KEY]',
    regex: /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{16,}|AIza[0-9A-Za-z_-]{30,}|pk_(?:live|test)_[A-Za-z0-9]{16,}|sk_(?:live|test)_[A-Za-z0-9]{16,})\b/g,
  },
  // Cookie / Set-Cookie header values
  {
    kind: 'COOKIE',
    placeholder: '[REDACTED:COOKIE]',
    regex: /\b((?:set-)?cookie\s*[:=]\s*)([^\r\n;]+)/gi,
    replace: (_m, prefix) => `${prefix}[REDACTED:COOKIE]`,
  },
  // Secret/password/token/api_key query parameters
  {
    kind: 'SECRET',
    placeholder: '[REDACTED:SECRET]',
    regex: /([?&](?:token|access_token|api_?key|secret|password|passwd|auth|session(?:_id)?)=)([^&#\s]+)/gi,
    replace: (_m, prefix) => `${prefix}[REDACTED:SECRET]`,
  },
  // Generic key/value secret assignments in text/config lines
  {
    kind: 'SECRET',
    placeholder: '[REDACTED:SECRET]',
    regex: /\b((?:api_?key|client_secret|password|passwd|access_token|auth_token)\s*[:=]\s*["']?)([^"'\s,;}{]{6,})/gi,
    replace: (_m, prefix) => `${prefix}[REDACTED:SECRET]`,
  },
  // Email addresses
  {
    kind: 'EMAIL',
    placeholder: '[REDACTED:EMAIL]',
    regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  },
  // Credit-card-like 13-19 digit sequences (with optional spaces or hyphens)
  {
    kind: 'CARD',
    placeholder: '[REDACTED:CARD]',
    regex: /\b(?:\d[ -]*?){13,19}\b/g,
    replace: (match) => {
      const digits = match.replace(/\D/g, '');
      if (digits.length >= 13 && digits.length <= 19) {
        return '[REDACTED:CARD]';
      }
      return match;
    },
  },
  // International / formatted phone numbers (at least 10 digits with separators)
  {
    kind: 'PHONE',
    placeholder: '[REDACTED:PHONE]',
    regex: /(?<!\w)(?:\+\d{1,3}[\s.-]?)?(?:\(\d{3}\)|\d{3})[\s.-]\d{3}[\s.-]\d{4}\b/g,
  },
];

/**
 * Masks sensitive/private values inside a string while preserving surrounding context.
 */
export function redactString(input: string): { value: string; summary: RedactionSummary } {
  let value = input;
  const byKind: Record<string, number> = {};
  let redactedCount = 0;

  for (const rule of REDACTION_RULES) {
    rule.regex.lastIndex = 0;
    value = value.replace(rule.regex, (match, ...args) => {
      const replaced = rule.replace
        ? rule.replace(match, ...(args.slice(0, -2) as string[]))
        : rule.placeholder;
      if (replaced !== match) {
        redactedCount++;
        byKind[rule.kind] = (byKind[rule.kind] ?? 0) + 1;
      }
      return replaced;
    });
  }

  return { value, summary: { redactedCount, byKind } };
}

/**
 * Recursively masks sensitive strings inside any JSON-like value without mutating input.
 */
export function redactData<T>(input: T): { value: T; summary: RedactionSummary } {
  const totalByKind: Record<string, number> = {};
  let totalCount = 0;

  const merge = (s: RedactionSummary) => {
    totalCount += s.redactedCount;
    for (const [k, v] of Object.entries(s.byKind)) {
      totalByKind[k] = (totalByKind[k] ?? 0) + v;
    }
  };

  const walk = (node: unknown): unknown => {
    if (typeof node === 'string') {
      const res = redactString(node);
      merge(res.summary);
      return res.value;
    }
    if (Array.isArray(node)) {
      return node.map(walk);
    }
    if (node !== null && typeof node === 'object') {
      const out: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(node)) {
        out[k] = walk(v);
      }
      return out;
    }
    return node;
  };

  const value = walk(input) as T;
  return {
    value,
    summary: { redactedCount: totalCount, byKind: totalByKind },
  };
}
