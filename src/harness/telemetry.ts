import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveSafeRunDir } from '../types/auditor.js';
import {
  TelemetryEventSchema,
  TracesFileSchema,
  type StageSpan,
  type TelemetryEvent,
  type TracesFile,
} from '../types/telemetry.js';
import { writeJsonAtomic } from '../agents/auditor.js';

export class TelemetryLogger {
  readonly runId: string;
  readonly runDir: string;
  readonly telemetryDir: string;
  readonly eventsPath: string;
  readonly tracesPath: string;
  private traces: TracesFile;

  constructor(runsDir: string, runId: string) {
    this.runId = runId;
    this.runDir = resolveSafeRunDir(runsDir, runId);
    this.telemetryDir = path.join(this.runDir, 'telemetry');
    this.eventsPath = path.join(this.telemetryDir, 'events.jsonl');
    this.tracesPath = path.join(this.telemetryDir, 'traces.json');
    this.traces = {
      schemaVersion: '1.0',
      runId,
      startedAt: new Date().toISOString(),
      finishedAt: null,
      status: 'running',
      spans: [],
    };
  }

  async init(): Promise<void> {
    await fs.mkdir(this.telemetryDir, { recursive: true });
    await writeJsonAtomic(this.tracesPath, this.traces);
  }

  async logEvent(event: Omit<TelemetryEvent, 'timestamp' | 'runId'>): Promise<TelemetryEvent> {
    await fs.mkdir(this.telemetryDir, { recursive: true });
    const full = TelemetryEventSchema.parse({
      ...event,
      runId: this.runId,
      timestamp: new Date().toISOString(),
    });
    await fs.appendFile(this.eventsPath, `${JSON.stringify(full)}\n`, 'utf8');
    return full;
  }

  async recordSpan(span: StageSpan): Promise<void> {
    this.traces.spans.push(span);
    await writeJsonAtomic(this.tracesPath, this.traces);
  }

  async finalize(status: TracesFile['status']): Promise<TracesFile> {
    this.traces.status = status;
    this.traces.finishedAt = new Date().toISOString();
    const validated = TracesFileSchema.parse(this.traces);
    await writeJsonAtomic(this.tracesPath, validated);
    return validated;
  }

  static async readEvents(runsDir: string, runId: string): Promise<TelemetryEvent[]> {
    const runDir = resolveSafeRunDir(runsDir, runId);
    const eventsPath = path.join(runDir, 'telemetry', 'events.jsonl');
    try {
      const raw = await fs.readFile(eventsPath, 'utf8');
      return raw
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean)
        .map((line) => TelemetryEventSchema.parse(JSON.parse(line)));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return [];
      }
      throw err;
    }
  }

  static async readTraces(runsDir: string, runId: string): Promise<TracesFile | null> {
    const runDir = resolveSafeRunDir(runsDir, runId);
    const tracesPath = path.join(runDir, 'telemetry', 'traces.json');
    try {
      const raw = await fs.readFile(tracesPath, 'utf8');
      return TracesFileSchema.parse(JSON.parse(raw));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }
}
