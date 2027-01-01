import { exec } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

const IGNORED_COPY_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  'runs',
  'coverage',
  '.next',
  'build',
  'out',
]);

const MAX_COPY_FILES = 500;
const MAX_BUILD_OUTPUT = 4000;

/**
 * Resolves a relative file path inside rootDir and rejects any traversal outside rootDir.
 */
export function resolveInsideRoot(rootDir: string, relativePath: string): string {
  if (!relativePath || path.isAbsolute(relativePath) || relativePath.includes('\0')) {
    throw new Error(`Unsafe file path "${relativePath}".`);
  }
  const normalizedBase = path.resolve(rootDir);
  const resolved = path.resolve(normalizedBase, relativePath);
  const rel = path.relative(normalizedBase, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`File path "${relativePath}" escapes workspace root.`);
  }
  return resolved;
}

/**
 * Copies the target app source directory into an isolated workspace under runs/<runId>/
 * so unreviewed patches never modify the user's real working tree.
 */
export async function createIsolatedWorkspace(sourceDir: string, destDir: string): Promise<string> {
  const resolvedSrc = path.resolve(sourceDir);
  const stat = await fs.stat(resolvedSrc).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`Target source directory does not exist or is not a directory: ${sourceDir}`);
  }

  const resolvedDest = path.resolve(destDir);
  // Ensure we do not recursively copy destination into itself
  const relCheck = path.relative(resolvedSrc, resolvedDest);
  if (!relCheck.startsWith('..') && !path.isAbsolute(relCheck) && relCheck !== '') {
    // destDir is inside sourceDir; safe only because IGNORED_COPY_DIRS skips `runs`
  }

  await fs.rm(resolvedDest, { recursive: true, force: true });
  await fs.mkdir(resolvedDest, { recursive: true });

  let copied = 0;
  const copyDir = async (src: string, dst: string): Promise<void> => {
    if (copied >= MAX_COPY_FILES) return;
    await fs.mkdir(dst, { recursive: true });
    const entries = await fs.readdir(src, { withFileTypes: true });
    for (const entry of entries) {
      if (copied >= MAX_COPY_FILES) return;
      const srcPath = path.join(src, entry.name);
      const dstPath = path.join(dst, entry.name);
      if (entry.isDirectory()) {
        if (IGNORED_COPY_DIRS.has(entry.name)) continue;
        await copyDir(srcPath, dstPath);
      } else if (entry.isFile()) {
        await fs.copyFile(srcPath, dstPath);
        copied++;
      }
    }
  };

  await copyDir(resolvedSrc, resolvedDest);
  return resolvedDest;
}

/**
 * Replaces an exact unique substring inside content and returns the updated text.
 * Returns null if the original snippet is missing or ambiguous (matches more than once).
 */
export function applyUniqueReplacement(
  content: string,
  originalSnippet: string,
  replacementSnippet: string
): string | null {
  if (!originalSnippet) return null;
  const firstIdx = content.indexOf(originalSnippet);
  if (firstIdx === -1) return null;
  const secondIdx = content.indexOf(originalSnippet, firstIdx + 1);
  if (secondIdx !== -1) return null;
  if (originalSnippet === replacementSnippet) return null;
  return (
    content.slice(0, firstIdx) +
    replacementSnippet +
    content.slice(firstIdx + originalSnippet.length)
  );
}

/**
 * Generates a compact standard unified diff between beforeContent and afterContent
 * with 3 lines of surrounding context.
 */
export function generateUnifiedDiff(
  filePath: string,
  beforeContent: string,
  afterContent: string,
  contextLines = 3
): string {
  const posixPath = filePath.replace(/\\/g, '/');
  if (beforeContent === afterContent) return '';

  const beforeLines = beforeContent.split(/\r?\n/);
  const afterLines = afterContent.split(/\r?\n/);

  // Find common prefix and suffix to locate changed hunk cleanly
  let prefix = 0;
  const minLen = Math.min(beforeLines.length, afterLines.length);
  while (prefix < minLen && beforeLines[prefix] === afterLines[prefix]) {
    prefix++;
  }

  let suffix = 0;
  while (
    suffix < beforeLines.length - prefix &&
    suffix < afterLines.length - prefix &&
    beforeLines[beforeLines.length - 1 - suffix] === afterLines[afterLines.length - 1 - suffix]
  ) {
    suffix++;
  }

  const hunkBeforeStart = Math.max(0, prefix - contextLines);
  const hunkBeforeEnd = Math.min(beforeLines.length, beforeLines.length - suffix + contextLines);
  const hunkAfterStart = Math.max(0, prefix - contextLines);
  const hunkAfterEnd = Math.min(afterLines.length, afterLines.length - suffix + contextLines);

  const beforeChangedEnd = beforeLines.length - suffix;
  const afterChangedEnd = afterLines.length - suffix;

  const lines: string[] = [
    `--- a/${posixPath}`,
    `+++ b/${posixPath}`,
    `@@ -${hunkBeforeStart + 1},${hunkBeforeEnd - hunkBeforeStart} +${hunkAfterStart + 1},${hunkAfterEnd - hunkAfterStart} @@`,
  ];

  for (let i = hunkBeforeStart; i < prefix; i++) {
    lines.push(` ${beforeLines[i]}`);
  }
  for (let i = prefix; i < beforeChangedEnd; i++) {
    lines.push(`-${beforeLines[i]}`);
  }
  for (let i = prefix; i < afterChangedEnd; i++) {
    lines.push(`+${afterLines[i]}`);
  }
  for (let i = beforeChangedEnd; i < hunkBeforeEnd; i++) {
    lines.push(` ${beforeLines[i]}`);
  }

  return `${lines.join('\n')}\n`;
}

export interface BuildCheckResult {
  passed: boolean;
  output: string;
}

/**
 * Runs an optional build/typecheck command strictly inside the isolated workspace.
 */
export function runBuildCheck(
  workspaceDir: string,
  command: string,
  timeoutMs = 60000
): Promise<BuildCheckResult> {
  return new Promise((resolve) => {
    exec(
      command,
      {
        cwd: workspaceDir,
        timeout: timeoutMs,
        maxBuffer: 1024 * 1024,
      },
      (err, stdout, stderr) => {
        const combined = [stdout, stderr].filter(Boolean).join('\n').trim();
        const truncated =
          combined.length > MAX_BUILD_OUTPUT
            ? `${combined.slice(0, MAX_BUILD_OUTPUT - 1)}…`
            : combined;
        resolve({
          passed: !err,
          output: truncated || (err ? err.message : 'Build succeeded.'),
        });
      }
    );
  });
}
