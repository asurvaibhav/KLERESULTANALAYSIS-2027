import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_SUPABASE_URL,
  getAppEnv,
  getMissingEnvVariables,
} from '@/src/config/env';

const VALID_PUB_KEY = 'sb_publishable_abcdefghijklmnopqrstuvwxyz';
const VALID_JWT_ANON = ['eyJhbGciOiJIUzI1NiJ9', 'eyJyb2xlIjoiYW5vbiJ9', 'signaturepart123'].join('.');

describe('src/config/env sanitisation and validation', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('strips matching quotes, whitespace, newlines, and trailing slashes from VITE_SUPABASE_URL', () => {
    vi.stubEnv('VITE_SUPABASE_URL', '  "https://customproj.supabase.co/"\n');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', VALID_PUB_KEY);

    const env = getAppEnv();
    expect(env.supabaseUrl).toBe('https://customproj.supabase.co');
    expect(env.projectHost).toBe('customproj.supabase.co');
    expect(env.urlSource).toBe('env');
    expect(env.urlHadQuotes).toBe(true);
    expect(env.urlHadWhitespace).toBe(true);
    expect(env.edgeFunctionsUrl).toBe('https://customproj.supabase.co/functions/v1');
  });

  it('falls back to DEFAULT_SUPABASE_URL for missing, placeholder, http, or non-supabase.co URLs', () => {
    const badValues = [
      '',
      'undefined',
      'null',
      'MY_SUPABASE_URL',
      'https://your-project.supabase.co',
      'https://example.supabase.co',
      'http://acttbjfshiidjowbmzvb.supabase.co',
      'https://not-supabase.com',
      '"https://unmatched-quote.supabase.co',
    ];

    for (const bad of badValues) {
      vi.stubEnv('VITE_SUPABASE_URL', bad);
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', VALID_PUB_KEY);
      const env = getAppEnv();
      expect(env.supabaseUrl).toBe(DEFAULT_SUPABASE_URL);
      expect(env.projectHost).toBe('acttbjfshiidjowbmzvb.supabase.co');
      expect(env.urlSource).toBe('fallback');
      expect(env.edgeFunctionsUrl).toBe(`${DEFAULT_SUPABASE_URL}/functions/v1`);
    }
  });

  it('derives edgeFunctionsUrl strictly from the sanitised supabaseUrl', () => {
    vi.stubEnv('VITE_SUPABASE_URL', "'https://acttbjfshiidjowbmzvb.supabase.co///'");
    vi.stubEnv('VITE_API_BASE_URL', 'https://other-host.invalid/api');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', VALID_JWT_ANON);

    const env = getAppEnv();
    expect(env.edgeFunctionsUrl).toBe('https://acttbjfshiidjowbmzvb.supabase.co/functions/v1');
    expect(env.publicKeyStyle).toBe('jwt');
    expect(env.publicKeyVarName).toBe('VITE_SUPABASE_ANON_KEY');
  });

  it('selects the first valid public key (VITE_SUPABASE_PUBLISHABLE_KEY before VITE_SUPABASE_ANON_KEY)', () => {
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', 'invalid-key');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', `  "${VALID_JWT_ANON}"  `);

    const env = getAppEnv();
    expect(env.publicKeyVarName).toBe('VITE_SUPABASE_ANON_KEY');
    expect(env.publicKeyStyle).toBe('jwt');
    expect(env.publicKeyHadQuotes).toBe(true);
    expect(env.publicKeyHadWhitespace).toBe(true);
    expect(getMissingEnvVariables()).toEqual([]);

    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', VALID_PUB_KEY);
    const env2 = getAppEnv();
    expect(env2.publicKeyVarName).toBe('VITE_SUPABASE_PUBLISHABLE_KEY');
    expect(env2.publicKeyStyle).toBe('sb_publishable');
  });

  it('reports exact variable name and reason when key is missing, quoted internally, or invalid', () => {
    vi.stubEnv('VITE_SUPABASE_PUBLISHABLE_KEY', '');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '');
    expect(getMissingEnvVariables()[0]?.name).toBe('VITE_SUPABASE_ANON_KEY');
    expect(getMissingEnvVariables()[0]?.reason).toBe('VITE_SUPABASE_ANON_KEY is missing');

    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'sb_publishable_"badkey12345');
    expect(getMissingEnvVariables()[0]?.reason).toBe(
      'VITE_SUPABASE_ANON_KEY contains quote characters'
    );

    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'not-a-valid-key');
    expect(getMissingEnvVariables()[0]?.reason).toBe(
      'VITE_SUPABASE_ANON_KEY is not a valid key (expected a 3-part JWT or sb_publishable_ key)'
    );
  });
});
