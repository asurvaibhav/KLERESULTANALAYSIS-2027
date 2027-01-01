import type { DbClientLike } from './clients.ts';
import { EdgeAppError } from './response.ts';

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

interface ConsumeRateLimitRow {
  allowed?: boolean;
  remaining?: number;
  retry_after_seconds?: number;
}

export async function consumeRateLimit(
  adminClient: DbClientLike,
  bucketKey: string,
  maxCount: number,
  windowSeconds: number
): Promise<RateLimitResult> {
  const { data, error } = await adminClient.rpc<
    ConsumeRateLimitRow | ConsumeRateLimitRow[]
  >('consume_rate_limit', {
    p_bucket_key: bucketKey,
    p_max_count: maxCount,
    p_window_seconds: windowSeconds,
  });

  if (error || !data) {
    throw new EdgeAppError(
      503,
      'RATE_LIMIT_UNAVAILABLE',
      'Unable to verify rate limit right now.'
    );
  }

  const row = Array.isArray(data) ? data[0] : data;
  const allowed = Boolean(row?.allowed);
  const retryAfterSeconds = Math.max(1, Number(row?.retry_after_seconds ?? windowSeconds));
  const remaining = Math.max(0, Number(row?.remaining ?? 0));

  return {
    allowed,
    remaining,
    retryAfterSeconds,
  };
}

export async function enforceRateLimit(
  adminClient: DbClientLike,
  bucketKey: string,
  maxCount: number,
  windowSeconds: number,
  message = 'Too many requests. Please try again later.'
): Promise<void> {
  const result = await consumeRateLimit(
    adminClient,
    bucketKey,
    maxCount,
    windowSeconds
  );
  if (!result.allowed) {
    throw new EdgeAppError(429, 'RATE_LIMITED', message, {
      'Retry-After': String(result.retryAfterSeconds),
    });
  }
}
