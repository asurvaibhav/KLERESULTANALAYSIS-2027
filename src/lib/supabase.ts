import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { getAppEnv, getMissingEnvVariables, type MissingEnvVariable } from '@/src/config/env';

export interface SupabaseConfig {
  url: string;
  publicKey: string;
  edgeFunctionsUrl: string;
  restApiUrl: string;
  projectHost: string;
}

export type SupabaseConnectionStatus = 'unknown' | 'connected' | 'failed';

type ConnectionListener = (status: SupabaseConnectionStatus) => void;

let connectionStatus: SupabaseConnectionStatus = 'unknown';
let connectionCheckPromise: Promise<SupabaseConnectionStatus> | null = null;
const connectionListeners = new Set<ConnectionListener>();

export function getSupabaseConnectionStatus(): SupabaseConnectionStatus {
  return connectionStatus;
}

export function setSupabaseConnectionStatus(next: SupabaseConnectionStatus): void {
  if (connectionStatus === next) return;
  connectionStatus = next;
  for (const listener of connectionListeners) {
    listener(next);
  }
}

export function subscribeSupabaseConnectionStatus(listener: ConnectionListener): () => void {
  connectionListeners.add(listener);
  return () => {
    connectionListeners.delete(listener);
  };
}

export function getSupabaseConfig(): SupabaseConfig {
  const env = getAppEnv();
  return {
    url: env.supabaseUrl,
    publicKey: env.supabasePublicKey,
    edgeFunctionsUrl: env.edgeFunctionsUrl,
    restApiUrl: env.restApiUrl,
    projectHost: env.projectHost,
  };
}

export function getMissingSupabaseEnv(): MissingEnvVariable[] {
  return getMissingEnvVariables();
}

export function mapPostgresError(
  error: unknown,
  fallbackMessage = 'An unexpected database error occurred.'
): Error {
  if (!error) return new Error(fallbackMessage);

  const errorObj =
    typeof error === 'object' && error !== null
      ? (error as Record<string, unknown>)
      : null;
  const code = errorObj && 'code' in errorObj ? String(errorObj.code) : '';
  const message = errorObj && 'message' in errorObj ? String(errorObj.message) : '';

  // 42501: Insufficient privilege / RLS violation
  if (
    code === '42501' ||
    message.includes('row-level security') ||
    message.includes('permission denied') ||
    message.includes('violates row-level security policy')
  ) {
    return new Error('You do not have access to this');
  }

  // 23505: Unique constraint violation
  if (
    code === '23505' ||
    message.includes('duplicate key value') ||
    message.includes('unique constraint')
  ) {
    return new Error('This record already exists');
  }

  // 23503: Foreign key violation
  if (code === '23503' || message.includes('foreign key constraint')) {
    return new Error('This record is linked to other data');
  }

  // 23514: Check constraint violation
  if (code === '23514') {
    return new Error(message || 'The data violates a database validation constraint.');
  }

  // 55006: Object in use / locked
  if (code === '55006' || message.includes('marks are locked') || message.includes('locked')) {
    return new Error('These marks are locked until they are returned or reopened');
  }

  // 55000: Object not in prerequisite state / read-only year
  if (
    code === '55000' ||
    message.includes('academic year is read-only') ||
    message.includes('read-only')
  ) {
    return new Error('This academic year is read-only');
  }

  // 42P01: Undefined table
  if (code === '42P01' || message.includes('does not exist')) {
    const tableMatch = message.match(/relation "([^"]+)"/);
    const tableName = tableMatch ? tableMatch[1] : 'required table';
    return new Error(`The database is missing a table: ${tableName}. Run the SQL setup.`);
  }

  // Sanitize out raw SQL keywords and internal postgres error formats
  if (
    message &&
    !message.includes('relation "') &&
    !message.includes('syntax error at') &&
    !message.includes('SELECT ') &&
    !message.includes('INSERT INTO') &&
    !message.includes('UPDATE ') &&
    !message.includes('DELETE FROM') &&
    !message.includes('column "')
  ) {
    return new Error(message);
  }

  return new Error(fallbackMessage);
}

let singleClientInstance: SupabaseClient | null = null;
let singleClientKey = '';

export function getSingleSupabaseClient(): SupabaseClient {
  const env = getAppEnv();
  if (!env.supabaseUrl || !env.supabasePublicKey) {
    const reason = env.publicKeyIssue ?? 'VITE_SUPABASE_ANON_KEY is missing';
    throw new Error(
      `Supabase client credentials are not configured (${reason}). In AI Studio add VITE_SUPABASE_ANON_KEY (or VITE_SUPABASE_PUBLISHABLE_KEY) in the Secrets / Environment panel with the exact name, no quotes, no spaces.`
    );
  }

  const keyCombination = `${env.supabaseUrl}|${env.supabasePublicKey}`;
  if (!singleClientInstance || singleClientKey !== keyCombination) {
    singleClientKey = keyCombination;
    setSupabaseConnectionStatus('unknown');
    connectionCheckPromise = null;
    singleClientInstance = createClient(env.supabaseUrl, env.supabasePublicKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }

  return singleClientInstance;
}

export async function verifySupabaseConnection(): Promise<SupabaseConnectionStatus> {
  const env = getAppEnv();
  if (!env.supabaseUrl || !env.supabasePublicKey) {
    setSupabaseConnectionStatus('failed');
    return 'failed';
  }

  if (connectionCheckPromise) {
    return connectionCheckPromise;
  }

  connectionCheckPromise = (async () => {
    try {
      const publicConfigUrl = `${env.edgeFunctionsUrl.replace(/\/+$/, '')}/public-config`;
      const res = await fetch(publicConfigUrl, {
        method: 'GET',
        headers: { apikey: env.supabasePublicKey },
      });
      const ok = res.ok;
      setSupabaseConnectionStatus(ok ? 'connected' : 'failed');
      return ok ? 'connected' : 'failed';
    } catch {
      setSupabaseConnectionStatus('failed');
      return 'failed';
    } finally {
      connectionCheckPromise = null;
    }
  })();

  return connectionCheckPromise;
}
