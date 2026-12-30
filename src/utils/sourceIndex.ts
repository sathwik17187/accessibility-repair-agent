import fs from 'node:fs/promises';
import path from 'node:path';
import type { RootCauseConfidence, SuspectedFile } from '../types/rootCause.js';

const INDEXABLE_EXTENSIONS = new Set([
  '.html',
  '.htm',
  '.jsx',
  '.tsx',
  '.vue',
  '.svelte',
  '.css',
  '.scss',
  '.js',
  '.mjs',
  '.ts',
  '.mts',
]);

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  'runs',
  'coverage',
  '.next',
  'build',
  'out',
]);

const MAX_FILES = 500;
const MAX_FILE_BYTES = 512 * 1024;

interface IndexedFile {
  relPath: string;
  lines: string[];
  lowerContent: string;
}

export interface SearchToken {
  value: string;
  kind: SuspectedFile['matchKind'];
  weight: number;
}

export function extractSearchTokens(selectors: string[], htmlSnippets: string[]): SearchToken[] {
  const map = new Map<string, SearchToken>();
  const add = (value: string, kind: SearchToken['kind'], weight: number) => {
    const cleaned = value.trim();
    if (!cleaned || cleaned.length < 2 || cleaned.length > 120) return;
    const key = `${kind}:${cleaned}`;
    const existing = map.get(key);
    if (!existing || weight > existing.weight) {
      map.set(key, { value: cleaned, kind, weight });
    }
  };

  for (const sel of selectors) {
    for (const m of sel.matchAll(/#([a-zA-Z0-9_-]+)/g)) {
      add(m[1], 'id', 100);
    }
    for (const m of sel.matchAll(/\[data-testid\s*=\s*["']?([^"'\]\s]+)["']?\]/g)) {
      add(m[1], 'testid', 100);
    }
    for (const m of sel.matchAll(/\[name\s*=\s*["']?([^"'\]\s]+)["']?\]/g)) {
      add(m[1], 'name', 85);
    }
    for (const m of sel.matchAll(/\[aria-label\s*=\s*["']([^"']+)["']\]/g)) {
      add(m[1], 'aria-label', 75);
    }
    for (const m of sel.matchAll(/\.([a-zA-Z_-][a-zA-Z0-9_-]{2,})/g)) {
      add(m[1], 'class', 45);
    }
  }

  for (const html of htmlSnippets) {
    for (const m of html.matchAll(/\bid=["']([^"']+)["']/gi)) {
      add(m[1], 'id', 100);
    }
    for (const m of html.matchAll(/\bdata-testid=["']([^"']+)["']/gi)) {
      add(m[1], 'testid', 100);
    }
    for (const m of html.matchAll(/\bname=["']([^"']+)["']/gi)) {
      add(m[1], 'name', 85);
    }
    for (const m of html.matchAll(/\baria-label=["']([^"']+)["']/gi)) {
      add(m[1], 'aria-label', 75);
    }
    for (const m of html.matchAll(/\bplaceholder=["']([^"']+)["']/gi)) {
      add(m[1], 'placeholder', 65);
    }
    for (const m of html.matchAll(/\bclass=["']([^"']+)["']/gi)) {
      for (const cls of m[1].split(/\s+/)) {
        if (cls.length >= 3) add(cls, 'class', 40);
      }
    }
  }

  return Array.from(map.values()).sort((a, b) => b.weight - a.weight);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildTokenRegex(token: SearchToken): RegExp {
  const esc = escapeRegex(token.value);
  if (token.kind === 'id') {
    return new RegExp(`(?:id\\s*=\\s*["'\`{]*${esc}\\b|#${esc}\\b)`, 'i');
  }
  if (token.kind === 'testid') {
    return new RegExp(`data-testid\\s*=\\s*["'\`{]*${esc}\\b`, 'i');
  }
  if (token.kind === 'name') {
    return new RegExp(`name\\s*=\\s*["'\`{]*${esc}\\b`, 'i');
  }
  if (token.kind === 'aria-label') {
    return new RegExp(`aria-label\\s*=\\s*["'\`{]*${esc}`, 'i');
  }
  if (token.kind === 'placeholder') {
    return new RegExp(`placeholder\\s*=\\s*["'\`{]*${esc}`, 'i');
  }
  return new RegExp(`(?:\\.${esc}\\b|class(?:Name)?\\s*=[^\\n>]*\\b${esc}\\b)`, 'i');
}

export class SourceIndex {
  readonly rootDir: string;
  private readonly files: IndexedFile[];

  private constructor(rootDir: string, files: IndexedFile[]) {
    this.rootDir = rootDir;
    this.files = files;
  }

  get fileCount(): number {
    return this.files.length;
  }

  static async build(targetSrcDir: string): Promise<SourceIndex> {
    const resolved = path.resolve(targetSrcDir);
    const stat = await fs.stat(resolved).catch(() => null);
    if (!stat || !stat.isDirectory()) {
      throw new Error(`Target source directory does not exist or is not a directory: ${targetSrcDir}`);
    }

    const files: IndexedFile[] = [];

    const walk = async (dir: string): Promise<void> => {
      if (files.length >= MAX_FILES) return;
      const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
      for (const entry of entries) {
        if (files.length >= MAX_FILES) return;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (IGNORED_DIRS.has(entry.name)) continue;
          await walk(fullPath);
          continue;
        }
        if (!entry.isFile()) continue;
        const ext = path.extname(entry.name).toLowerCase();
        if (!INDEXABLE_EXTENSIONS.has(ext)) continue;

        const fileStat = await fs.stat(fullPath).catch(() => null);
        if (!fileStat || fileStat.size > MAX_FILE_BYTES) continue;

        const content = await fs.readFile(fullPath, 'utf8').catch(() => null);
        if (content === null) continue;

        const relPath = path.relative(resolved, fullPath).split(path.sep).join('/');
        files.push({
          relPath,
          lines: content.split(/\r?\n/),
          lowerContent: content.toLowerCase(),
        });
      }
    };

    await walk(resolved);
    return new SourceIndex(resolved, files);
  }

  findMatches(selectors: string[], htmlSnippets: string[], maxMatches = 5): SuspectedFile[] {
    if (this.files.length === 0) return [];
    const tokens = extractSearchTokens(selectors, htmlSnippets);
    if (tokens.length === 0) return [];

    const compiled = tokens.map((token) => ({
      token,
      lower: token.value.toLowerCase(),
      regex: buildTokenRegex(token),
    }));

    const bestByLocation = new Map<string, SuspectedFile>();

    for (const file of this.files) {
      for (const { token, lower, regex } of compiled) {
        if (!file.lowerContent.includes(lower)) continue;

        for (let i = 0; i < file.lines.length; i++) {
          const line = file.lines[i];
          if (!regex.test(line)) continue;

          const lineNo = i + 1;
          const locKey = `${file.relPath}:${lineNo}`;
          const existing = bestByLocation.get(locKey);
          if (existing && existing.score >= token.weight) continue;

          const snippet = line.trim().slice(0, 299);
          bestByLocation.set(locKey, {
            filePath: file.relPath,
            lineStart: lineNo,
            lineEnd: lineNo,
            matchedToken: token.value,
            matchKind: token.kind,
            snippet,
            score: token.weight,
          });
        }
      }
    }

    return Array.from(bestByLocation.values())
      .sort((a, b) => b.score - a.score || a.filePath.localeCompare(b.filePath) || a.lineStart - b.lineStart)
      .slice(0, maxMatches);
  }
}

export function confidenceFromMatches(
  suspectedFiles: readonly SuspectedFile[],
  hasSelector: boolean
): RootCauseConfidence {
  if (suspectedFiles.length > 0) {
    const top = suspectedFiles[0].score;
    if (top >= 85) return 'high';
    if (top >= 45) return 'medium';
    return 'low';
  }
  return hasSelector ? 'low' : 'low';
}
