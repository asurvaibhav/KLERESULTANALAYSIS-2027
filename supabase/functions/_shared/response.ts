import { ZodError, type ZodType } from 'npm:zod@3.24.2';
import { buildCorsHeaders } from './cors.ts';
import type { EdgeConfig } from './env.ts';

export interface ApiErrorBody {
  code: string;
  message: string;
}

export interface ApiEnvelope<T> {
  success: boolean;
  data: T | null;
  error: ApiErrorBody | null;
}

export class EdgeAppError extends Error {
  readonly status: number;
  readonly code: string;
  readonly extraHeaders?: Record<string, string>;

  constructor(
    status: number,
    code: string,
    message: string,
    extraHeaders?: Record<string, string>
  ) {
    super(message);
    this.name = 'EdgeAppError';
    this.status = status;
    this.code = code;
    this.extraHeaders = extraHeaders;
  }
}

export function jsonOk<T>(
  req: Request,
  config: EdgeConfig,
  data: T,
  status = 200,
  extraHeaders?: Record<string, string>
): Response {
  const body: ApiEnvelope<T> = {
    success: true,
    data,
    error: null,
  };
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildCorsHeaders(req, config),
      ...(extraHeaders ?? {}),
    },
  });
}

export function jsonError(
  req: Request,
  config: EdgeConfig,
  status: number,
  code: string,
  message: string,
  extraHeaders?: Record<string, string>
): Response {
  const body: ApiEnvelope<null> = {
    success: false,
    data: null,
    error: { code, message },
  };
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...buildCorsHeaders(req, config),
      ...(extraHeaders ?? {}),
    },
  });
}

export function handleUnexpectedError(
  req: Request,
  config: EdgeConfig,
  err: unknown,
  logError?: (msg: string, detail?: unknown) => void
): Response {
  if (err instanceof EdgeAppError) {
    return jsonError(
      req,
      config,
      err.status,
      err.code,
      err.message,
      err.extraHeaders
    );
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    return jsonError(
      req,
      config,
      400,
      'VALIDATION_ERROR',
      first?.message ?? 'Invalid request payload.'
    );
  }
  if (logError) {
    logError('Unhandled Edge Function error', err);
  }
  return jsonError(
    req,
    config,
    500,
    'INTERNAL_ERROR',
    'An internal error occurred while processing the request.'
  );
}

const DEFAULT_MAX_BODY_BYTES = 65_536; // 64 KB

export async function parseJsonBody<T>(
  req: Request,
  schema: ZodType<T>,
  maxBytes = DEFAULT_MAX_BODY_BYTES
): Promise<T> {
  const contentLengthHeader = req.headers.get('content-length');
  if (contentLengthHeader) {
    const declared = Number.parseInt(contentLengthHeader, 10);
    if (Number.isFinite(declared) && declared > maxBytes) {
      throw new EdgeAppError(
        413,
        'PAYLOAD_TOO_LARGE',
        'Request body exceeds maximum allowed size.'
      );
    }
  }

  const rawText = await req.text();
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > maxBytes) {
    throw new EdgeAppError(
      413,
      'PAYLOAD_TOO_LARGE',
      'Request body exceeds maximum allowed size.'
    );
  }

  if (!rawText.trim()) {
    throw new EdgeAppError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new EdgeAppError(400, 'INVALID_JSON', 'Request body must be valid JSON.');
  }

  return schema.parse(parsed);
}

export async function withTimeout<T>(
  promise: Promise<T>,
  timeoutMs = 15_000,
  label = 'Request timed out'
): Promise<T> {
  let timerId: number | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<T>((_, reject) => {
        timerId = setTimeout(() => {
          reject(new EdgeAppError(504, 'TIMEOUT', label));
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timerId !== undefined) {
      clearTimeout(timerId);
    }
  }
}

export function assertMethod(req: Request, allowed: readonly string[]): void {
  if (!allowed.includes(req.method)) {
    throw new EdgeAppError(
      405,
      'METHOD_NOT_ALLOWED',
      `HTTP ${req.method} is not allowed on this endpoint.`
    );
  }
}

export async function ensureMinElapsed(startedAtMs: number, minMs = 120): Promise<void> {
  const elapsed = Date.now() - startedAtMs;
  if (elapsed < minMs) {
    await new Promise((resolve) => setTimeout(resolve, minMs - elapsed));
  }
}
