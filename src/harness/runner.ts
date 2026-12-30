import { ZodError, type z } from 'zod';
import type { PipelineStage } from '../types/telemetry.js';
import type { TelemetryLogger } from './telemetry.js';

export interface RunStageOptions<T> {
  stage: PipelineStage;
  telemetry: TelemetryLogger;
  timeoutMs?: number;
  maxRetries?: number;
  retryDelayMs?: number;
  artifactPath?: string | null;
  outputSchema?: z.ZodType<T, z.ZodTypeDef, unknown>;
  fn: (attempt: number) => Promise<T>;
}

export class StageTimeoutError extends Error {
  readonly stage: PipelineStage;
  readonly timeoutMs: number;

  constructor(stage: PipelineStage, timeoutMs: number) {
    super(`Stage "${stage}" timed out after ${timeoutMs}ms.`);
    this.name = 'StageTimeoutError';
    this.stage = stage;
    this.timeoutMs = timeoutMs;
  }
}

export async function runStageWithHarness<T>(options: RunStageOptions<T>): Promise<T> {
  const timeoutMs = options.timeoutMs ?? 120000;
  const maxRetries = options.maxRetries ?? 0;
  const retryDelayMs = options.retryDelayMs ?? 300;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxRetries + 1; attempt++) {
    const startedAt = new Date().toISOString();
    const startMs = Date.now();

    await options.telemetry.logEvent({
      stage: options.stage,
      eventType: attempt === 1 ? 'stage-start' : 'stage-retry',
      attempt,
      message:
        attempt === 1
          ? `Starting stage "${options.stage}"`
          : `Retrying stage "${options.stage}" (attempt ${attempt}/${maxRetries + 1})`,
    });

    try {
      const result = await withTimeout(options.fn(attempt), timeoutMs, options.stage);
      const validated = options.outputSchema ? options.outputSchema.parse(result) : result;
      const durationMs = Date.now() - startMs;

      await options.telemetry.recordSpan({
        stage: options.stage,
        attempt,
        startedAt,
        finishedAt: new Date().toISOString(),
        durationMs,
        status: 'ok',
        errorMessage: null,
        artifactPath: options.artifactPath ?? null,
      });

      await options.telemetry.logEvent({
        stage: options.stage,
        eventType: 'stage-end',
        attempt,
        durationMs,
        status: 'ok',
        message: `Stage "${options.stage}" completed in ${durationMs}ms`,
      });

      return validated;
    } catch (err) {
      lastError = err;
      const durationMs = Date.now() - startMs;
      const isTimeout = err instanceof StageTimeoutError;
      const isSchemaErr = err instanceof ZodError;
      const status = isTimeout ? 'timeout' : 'error';
      const errorMessage = err instanceof Error ? err.message : String(err);

      await options.telemetry.recordSpan({
        stage: options.stage,
        attempt,
        startedAt,
        finishedAt: new Date().toISOString(),
        durationMs,
        status,
        errorMessage,
        artifactPath: options.artifactPath ?? null,
      });

      await options.telemetry.logEvent({
        stage: options.stage,
        eventType: isSchemaErr ? 'schema-error' : 'stage-error',
        attempt,
        durationMs,
        status,
        message: errorMessage,
        metadata: {
          errorName: err instanceof Error ? err.name : 'Error',
        },
      });

      if (attempt <= maxRetries) {
        await new Promise((r) => setTimeout(r, retryDelayMs));
      }
    }
  }

  throw lastError;
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, stage: PipelineStage): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => reject(new StageTimeoutError(stage, timeoutMs)), timeoutMs);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
