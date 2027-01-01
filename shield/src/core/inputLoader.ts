import fs from 'node:fs/promises';
import path from 'node:path';
import type { LoadedPatchFile } from '../types/schemas.js';

const SAFE_ID_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/;

/**
 * Validates scan IDs and run IDs to prevent path traversal or injection.
 */
export function isValidSafeId(id: string): boolean {
  if (!id || typeof id !== 'string') return false;
  if (id.includes('..') || id.includes('/') || id.includes('\\') || id.includes('\0')) {
    return false;
  }
  return SAFE_ID_PATTERN.test(id);
}

/**
 * Resolves a child ID strictly inside baseDir, throwing on any escape attempt.
 */
export function resolveSafeChildDir(baseDir: string, id: string): string {
  if (!isValidSafeId(id)) {
    throw new Error(`Invalid identifier "${id}". Use alphanumeric, hyphen, or underscore characters only.`);
  }
  const base = path.resolve(baseDir);
  const target = path.resolve(base, id);
  const rel = path.relative(base, target);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`Identifier "${id}" escapes directory "${base}".`);
  }
  return target;
}

/**
 * Validates a relative file path inside rootDir and rejects traversal or absolute paths.
 */
export function resolveSafeFilePath(rootDir: string, relativePath: string): string {
  if (!relativePath || path.isAbsolute(relativePath) || relativePath.includes('\0')) {
    throw new Error(`Unsafe file path "${relativePath}".`);
  }
  const base = path.resolve(rootDir);
  const resolved = path.resolve(base, relativePath);
  const rel = path.relative(base, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`File path "${relativePath}" escapes root "${base}".`);
  }
  return resolved;
}

/**
 * Validates an HTTP or HTTPS target URL.
 */
export function validateTargetUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid target URL "${rawUrl}".`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}". Only http: and https: are allowed.`);
  }
  return parsed;
}

/**
 * Reads a single .patch/.diff file or all .patch/.diff files directly inside a directory.
 * Does not touch or require any accessibility agent folders.
 */
export async function loadPatchFilesFromPath(targetPath: string): Promise<LoadedPatchFile[]> {
  const resolved = path.resolve(targetPath);
  const stat = await fs.stat(resolved).catch(() => null);
  if (!stat) {
    throw new Error(`Patch path does not exist: ${targetPath}`);
  }

  if (stat.isFile()) {
    const content = await fs.readFile(resolved, 'utf8');
    return [{ filePath: path.basename(resolved), content }];
  }

  if (!stat.isDirectory()) {
    throw new Error(`Patch path is neither a file nor a directory: ${targetPath}`);
  }

  const entries = await fs.readdir(resolved, { withFileTypes: true });
  const results: LoadedPatchFile[] = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (ext !== '.patch' && ext !== '.diff') continue;
    const full = resolveSafeFilePath(resolved, entry.name);
    const content = await fs.readFile(full, 'utf8');
    results.push({ filePath: entry.name, content });
  }
  return results.sort((a, b) => a.filePath.localeCompare(b.filePath));
}

export interface AgentRunImport {
  runId: string;
  runDir: string;
  files: {
    manifest: unknown | null;
    audit: unknown | null;
    simulation: unknown | null;
    rootCause: unknown | null;
    repairs: unknown | null;
    evaluation: unknown | null;
    observatory: unknown | null;
  };
  patches: LoadedPatchFile[];
}

async function readJsonIfPresent(filePath: string): Promise<unknown | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

/**
 * Optional read-only bridge strictly for explicit `--from-run <runId>` imports.
 * Never called automatically and never writes to the agents' runs directory.
 */
export async function loadFromAgentRun(
  runId: string,
  agentRunsDir = path.resolve('..', 'runs')
): Promise<AgentRunImport> {
  const runDir = resolveSafeChildDir(agentRunsDir, runId);
  const stat = await fs.stat(runDir).catch(() => null);
  if (!stat || !stat.isDirectory()) {
    throw new Error(`Agent run "${runId}" was not found in ${agentRunsDir}.`);
  }

  const [manifest, audit, simulation, rootCause, repairs, evaluation, observatory] =
    await Promise.all([
      readJsonIfPresent(path.join(runDir, '01-crawl-manifest.json')),
      readJsonIfPresent(path.join(runDir, '02-audit-findings.json')),
      readJsonIfPresent(path.join(runDir, '03-simulation-report.json')),
      readJsonIfPresent(path.join(runDir, '04-root-causes.json')),
      readJsonIfPresent(path.join(runDir, '05-repairs.json')),
      readJsonIfPresent(path.join(runDir, '06-evaluation-report.json')),
      readJsonIfPresent(path.join(runDir, '07-observatory-report.json')),
    ]);

  const patchesDir = path.join(runDir, 'patches');
  const patches = await loadPatchFilesFromPath(patchesDir).catch(() => []);

  return {
    runId,
    runDir,
    files: {
      manifest,
      audit,
      simulation,
      rootCause,
      repairs,
      evaluation,
      observatory,
    },
    patches,
  };
}
