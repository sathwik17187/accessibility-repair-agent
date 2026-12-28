import type { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';

export interface OllamaClientConfig {
  host?: string;
  model?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
}

export interface OllamaHealthResult {
  available: boolean;
  modelInstalled: boolean;
  host: string;
  model: string;
  message: string | null;
}

export interface ChatStructuredOptions<T extends z.ZodTypeAny> {
  system?: string;
  prompt: string;
  schema: T;
  schemaName: string;
}

interface OllamaTagsResponse {
  models?: Array<{ name?: string; model?: string }>;
}

interface OllamaChatResponse {
  message?: { content?: string };
}

function normalizeHost(raw: string): string {
  return raw.replace(/\/+$/, '');
}

function matchesModel(installedName: string, requestedModel: string): boolean {
  const installed = installedName.trim().toLowerCase();
  const requested = requestedModel.trim().toLowerCase();
  if (installed === requested) return true;
  if (!requested.includes(':') && installed === `${requested}:latest`) return true;
  if (!installed.includes(':') && requested === `${installed}:latest`) return true;
  return false;
}

/**
 * Lightweight local Ollama REST client reused by later agents.
 * Sends one request at a time with strict JSON-schema output and Zod validation.
 */
export class OllamaClient {
  readonly host: string;
  readonly model: string;
  readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(config: OllamaClientConfig = {}) {
    this.host = normalizeHost(config.host ?? process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434');
    this.model = config.model ?? process.env.OLLAMA_MODEL ?? 'qwen3.5:4b';
    this.timeoutMs = config.timeoutMs ?? 60000;
    this.fetchFn = config.fetchFn ?? fetch;
  }

  async checkHealth(): Promise<OllamaHealthResult> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), Math.min(5000, this.timeoutMs));
    try {
      const res = await this.fetchFn(`${this.host}/api/tags`, {
        method: 'GET',
        signal: controller.signal,
      });
      if (!res.ok) {
        return {
          available: false,
          modelInstalled: false,
          host: this.host,
          model: this.model,
          message: `Ollama responded with HTTP ${res.status} at ${this.host}/api/tags.`,
        };
      }
      const data = (await res.json()) as OllamaTagsResponse;
      const models = (data.models ?? [])
        .map((m) => m.name || m.model || '')
        .filter(Boolean);
      const installed = models.some((m) => matchesModel(m, this.model));
      if (!installed) {
        return {
          available: true,
          modelInstalled: false,
          host: this.host,
          model: this.model,
          message: `Ollama is running, but model "${this.model}" is not installed. Available: ${models.join(', ') || 'none'}.`,
        };
      }
      return {
        available: true,
        modelInstalled: true,
        host: this.host,
        model: this.model,
        message: null,
      };
    } catch (err) {
      const message =
        err instanceof Error && err.name === 'AbortError'
          ? `Timed out contacting Ollama at ${this.host}.`
          : `Ollama is unavailable at ${this.host}: ${err instanceof Error ? err.message : String(err)}`;
      return {
        available: false,
        modelInstalled: false,
        host: this.host,
        model: this.model,
        message,
      };
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Serializes requests one at a time, sends JSON schema in both `format` and prompt,
   * validates with Zod, and retries once on invalid JSON/schema errors.
   */
  chatStructured<T extends z.ZodTypeAny>(options: ChatStructuredOptions<T>): Promise<z.infer<T>> {
    const run = async (): Promise<z.infer<T>> => {
      const rawJsonSchema = zodToJsonSchema(options.schema, options.schemaName);
      const schemaForFormat =
        typeof rawJsonSchema === 'object' && rawJsonSchema !== null
          ? rawJsonSchema
          : { type: 'object' };

      const schemaText = JSON.stringify(schemaForFormat, null, 2);
      const messages = [
        ...(options.system ? [{ role: 'system', content: options.system }] : []),
        {
          role: 'user',
          content: `${options.prompt}\n\nRespond ONLY with valid JSON matching this JSON schema:\n${schemaText}`,
        },
      ];

      let lastError: unknown;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          const content = await this.sendChatRequest(messages, schemaForFormat);
          const parsedJson = JSON.parse(content);
          return options.schema.parse(parsedJson) as z.infer<T>;
        } catch (err) {
          lastError = err;
          // Do not retry on abort/timeout errors
          if (err instanceof Error && err.name === 'AbortError') {
            throw new Error(`Ollama request timed out after ${this.timeoutMs}ms.`);
          }
        }
      }
      throw lastError instanceof Error
        ? lastError
        : new Error(`Invalid structured response from Ollama: ${String(lastError)}`);
    };

    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }

  private async sendChatRequest(
    messages: Array<{ role: string; content: string }>,
    formatSchema: Record<string, unknown>
  ): Promise<string> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      const res = await this.fetchFn(`${this.host}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          stream: false,
          options: { temperature: 0 },
          format: formatSchema,
          messages,
        }),
      });
      if (!res.ok) {
        throw new Error(`Ollama /api/chat returned HTTP ${res.status}.`);
      }
      const data = (await res.json()) as OllamaChatResponse;
      const content = data.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        throw new Error('Ollama returned an empty message content.');
      }
      return content.trim();
    } finally {
      clearTimeout(timer);
    }
  }
}
