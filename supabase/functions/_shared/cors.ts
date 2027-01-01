import type { EdgeConfig } from './env.ts';

export function buildCorsHeaders(
  req: Request,
  config: EdgeConfig
): Record<string, string> {
  const origin = req.headers.get('origin')?.trim().replace(/\/+$/, '') ?? '';
  const headers: Record<string, string> = {
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers':
      'authorization, x-client-info, apikey, content-type, x-cron-secret',
    'Access-Control-Max-Age': '86400',
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'no-store',
  };

  if (origin && config.allowedOrigins.includes(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
  }

  return headers;
}

export function isOriginAllowed(req: Request, config: EdgeConfig): boolean {
  const origin = req.headers.get('origin')?.trim().replace(/\/+$/, '') ?? '';
  if (!origin) return true; // Non-browser clients / curl / cron
  return config.allowedOrigins.includes(origin);
}

export function handleCorsPreflight(
  req: Request,
  config: EdgeConfig
): Response | null {
  if (req.method !== 'OPTIONS') return null;
  if (!isOriginAllowed(req, config)) {
    return new Response(null, {
      status: 403,
      headers: buildCorsHeaders(req, config),
    });
  }
  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(req, config),
  });
}
