/**
 * Single source of truth for runtime environment variables.
 * Reads values provided via Vite `import.meta.env` / `define`, sanitises quotes
 * and whitespace, rejects placeholders, and validates URL and public key formats.
 * Never hard-codes any secret or key. Never logs key values.
 */

export const DEFAULT_SUPABASE_URL = 'https://acttbjfshiidjowbmzvb.supabase.co';

export const AI_STUDIO_ENV_HINT =
  'In AI Studio add it in the Secrets / Environment panel with the exact name, no quotes, no spaces.';

export type PublicKeyVarName =
  | 'VITE_SUPABASE_PUBLISHABLE_KEY'
  | 'VITE_SUPABASE_ANON_KEY';

export type PublicKeyStyle = 'jwt' | 'sb_publishable' | 'invalid' | 'missing';

export interface AppEnvConfig {
  supabaseUrl: string;
  supabasePublicKey: string;
  apiBaseUrl: string;
  edgeFunctionsUrl: string;
  restApiUrl: string;
  allowDirectLogin: boolean;
  showDiagnostics: boolean;
  projectHost: string;

  // Safe diagnostics metadata (never includes raw key values)
  supabaseUrlDefined: boolean;
  urlSource: 'env' | 'fallback';
  urlHadQuotes: boolean;
  urlHadWhitespace: boolean;
  urlLength: number;
  urlIssue: string | null;

  publicKeyDefined: boolean;
  publicKeyVarName: PublicKeyVarName | null;
  publicKeyLength: number;
  publicKeyStyle: PublicKeyStyle;
  publicKeyHadQuotes: boolean;
  publicKeyHadWhitespace: boolean;
  publicKeyIssue: string | null;
}

export interface MissingEnvVariable {
  name: string;
  reason: string;
  description: string;
}

interface SanitiseResult {
  rawDefined: boolean;
  value: string;
  hadQuotes: boolean;
  hadWhitespace: boolean;
  containsQuoteChars: boolean;
}

function sanitiseEnvValue(raw: string | undefined): SanitiseResult {
  if (typeof raw !== 'string') {
    return {
      rawDefined: false,
      value: '',
      hadQuotes: false,
      hadWhitespace: false,
      containsQuoteChars: false,
    };
  }

  const rawDefined = raw.length > 0;
  let hadWhitespace = raw !== raw.trim() || /[\r\n]/.test(raw);
  let value = raw.trim();
  let hadQuotes = false;

  while (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    hadQuotes = true;
    const inner = value.slice(1, -1);
    if (inner !== inner.trim() || /[\r\n]/.test(inner)) {
      hadWhitespace = true;
    }
    value = inner.trim();
  }

  const containsQuoteChars = value.includes('"') || value.includes("'");
  if (containsQuoteChars) {
    hadQuotes = true;
  }

  return {
    rawDefined,
    value,
    hadQuotes,
    hadWhitespace,
    containsQuoteChars,
  };
}

function isPlaceholder(value: string): boolean {
  if (!value) return true;
  const lower = value.toLowerCase();
  if (lower === 'undefined' || lower === 'null') return true;
  if (value.startsWith('MY_') || lower.startsWith('my_')) return true;
  if (lower.includes('your') || lower.includes('example')) return true;
  return false;
}

interface ValidatedUrl {
  url: string;
  host: string;
  source: 'env' | 'fallback';
  rawDefined: boolean;
  hadQuotes: boolean;
  hadWhitespace: boolean;
  issue: string | null;
}

function validateSupabaseUrl(raw: string | undefined): ValidatedUrl {
  const clean = sanitiseEnvValue(raw);
  const fallbackParsed = new URL(DEFAULT_SUPABASE_URL);

  if (!clean.value) {
    return {
      url: fallbackParsed.origin,
      host: fallbackParsed.hostname,
      source: 'fallback',
      rawDefined: clean.rawDefined,
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue: clean.rawDefined
        ? 'VITE_SUPABASE_URL was empty after removing quotes or whitespace; using default public project URL.'
        : 'VITE_SUPABASE_URL is not set; using default public project URL.',
    };
  }

  if (clean.containsQuoteChars) {
    return {
      url: fallbackParsed.origin,
      host: fallbackParsed.hostname,
      source: 'fallback',
      rawDefined: clean.rawDefined,
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue:
        'VITE_SUPABASE_URL contains quote characters; using default public project URL.',
    };
  }

  const noTrailingSlash = clean.value.replace(/\/+$/, '');
  if (isPlaceholder(noTrailingSlash)) {
    return {
      url: fallbackParsed.origin,
      host: fallbackParsed.hostname,
      source: 'fallback',
      rawDefined: clean.rawDefined,
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue:
        'VITE_SUPABASE_URL contains a placeholder value; using default public project URL.',
    };
  }

  try {
    const parsed = new URL(noTrailingSlash);
    const hostname = parsed.hostname.toLowerCase();
    if (parsed.protocol !== 'https:') {
      return {
        url: fallbackParsed.origin,
        host: fallbackParsed.hostname,
        source: 'fallback',
        rawDefined: clean.rawDefined,
        hadQuotes: clean.hadQuotes,
        hadWhitespace: clean.hadWhitespace,
        issue:
          'VITE_SUPABASE_URL must use https://; using default public project URL.',
      };
    }
    if (!hostname.endsWith('.supabase.co') || hostname.length <= '.supabase.co'.length) {
      return {
        url: fallbackParsed.origin,
        host: fallbackParsed.hostname,
        source: 'fallback',
        rawDefined: clean.rawDefined,
        hadQuotes: clean.hadQuotes,
        hadWhitespace: clean.hadWhitespace,
        issue:
          'VITE_SUPABASE_URL host must end in .supabase.co; using default public project URL.',
      };
    }
    return {
      url: parsed.origin,
      host: parsed.hostname,
      source: 'env',
      rawDefined: clean.rawDefined,
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue: null,
    };
  } catch {
    return {
      url: fallbackParsed.origin,
      host: fallbackParsed.hostname,
      source: 'fallback',
      rawDefined: clean.rawDefined,
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue:
        'VITE_SUPABASE_URL is not a valid HTTPS URL; using default public project URL.',
    };
  }
}

interface ValidatedKey {
  valid: boolean;
  value: string;
  varName: PublicKeyVarName;
  rawDefined: boolean;
  length: number;
  style: PublicKeyStyle;
  hadQuotes: boolean;
  hadWhitespace: boolean;
  issue: string | null;
}

const JWT_FORMAT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const PUBLISHABLE_PREFIX = 'sb_publishable_';

function validatePublicKey(
  raw: string | undefined,
  varName: PublicKeyVarName
): ValidatedKey {
  const clean = sanitiseEnvValue(raw);

  if (!clean.value) {
    return {
      valid: false,
      value: '',
      varName,
      rawDefined: clean.rawDefined,
      length: 0,
      style: 'missing',
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue: clean.rawDefined
        ? `${varName} is empty after removing quotes or whitespace`
        : `${varName} is missing`,
    };
  }

  if (clean.containsQuoteChars) {
    return {
      valid: false,
      value: '',
      varName,
      rawDefined: clean.rawDefined,
      length: clean.value.length,
      style: 'invalid',
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue: `${varName} contains quote characters`,
    };
  }

  if (isPlaceholder(clean.value)) {
    return {
      valid: false,
      value: '',
      varName,
      rawDefined: clean.rawDefined,
      length: clean.value.length,
      style: 'invalid',
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue: `${varName} contains a placeholder value`,
    };
  }

  if (clean.value.toLowerCase().startsWith('sb_secret_')) {
    return {
      valid: false,
      value: '',
      varName,
      rawDefined: clean.rawDefined,
      length: clean.value.length,
      style: 'invalid',
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue: `${varName} is a secret key (use the public anon or publishable key instead)`,
    };
  }

  if (/\s/.test(clean.value)) {
    return {
      valid: false,
      value: '',
      varName,
      rawDefined: clean.rawDefined,
      length: clean.value.length,
      style: 'invalid',
      hadQuotes: clean.hadQuotes,
      hadWhitespace: true,
      issue: `${varName} contains whitespace characters`,
    };
  }

  if (clean.value.startsWith(PUBLISHABLE_PREFIX) && clean.value.length > PUBLISHABLE_PREFIX.length + 4) {
    return {
      valid: true,
      value: clean.value,
      varName,
      rawDefined: clean.rawDefined,
      length: clean.value.length,
      style: 'sb_publishable',
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue: null,
    };
  }

  if (JWT_FORMAT_RE.test(clean.value)) {
    return {
      valid: true,
      value: clean.value,
      varName,
      rawDefined: clean.rawDefined,
      length: clean.value.length,
      style: 'jwt',
      hadQuotes: clean.hadQuotes,
      hadWhitespace: clean.hadWhitespace,
      issue: null,
    };
  }

  return {
    valid: false,
    value: '',
    varName,
    rawDefined: clean.rawDefined,
    length: clean.value.length,
    style: 'invalid',
    hadQuotes: clean.hadQuotes,
    hadWhitespace: clean.hadWhitespace,
    issue: `${varName} is not a valid key (expected a 3-part JWT or sb_publishable_ key)`,
  };
}

export function getAppEnv(): AppEnvConfig {
  // Static property reads so Vite `define` replacement works reliably in all builds.
  const rawSupabaseUrl = import.meta.env.VITE_SUPABASE_URL;
  const rawPublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
  const rawAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  const rawApiBase = import.meta.env.VITE_API_BASE_URL;
  const rawAllowDirectLogin = import.meta.env.VITE_ALLOW_DIRECT_LOGIN;
  const rawShowDiagnostics = import.meta.env.VITE_SHOW_DIAGNOSTICS;

  const validatedUrl = validateSupabaseUrl(rawSupabaseUrl);
  const cleanApiBase = sanitiseEnvValue(rawApiBase);

  const pubCandidate = validatePublicKey(rawPublishableKey, 'VITE_SUPABASE_PUBLISHABLE_KEY');
  const anonCandidate = validatePublicKey(rawAnonKey, 'VITE_SUPABASE_ANON_KEY');

  // First valid key wins: VITE_SUPABASE_PUBLISHABLE_KEY takes precedence over VITE_SUPABASE_ANON_KEY.
  let chosenKey: ValidatedKey | null = null;
  if (pubCandidate.valid) {
    chosenKey = pubCandidate;
  } else if (anonCandidate.valid) {
    chosenKey = anonCandidate;
  } else if (pubCandidate.rawDefined) {
    chosenKey = pubCandidate;
  } else if (anonCandidate.rawDefined) {
    chosenKey = anonCandidate;
  }

  const supabaseUrl = validatedUrl.url;
  // Always derive Edge Functions and REST URLs strictly from the sanitised Supabase URL.
  const edgeFunctionsUrl = `${supabaseUrl}/functions/v1`;
  const restApiUrl = `${supabaseUrl}/rest/v1`;

  const allowDirectLogin = sanitiseEnvValue(rawAllowDirectLogin).value.toLowerCase() === 'true';
  const showDiagnostics = sanitiseEnvValue(rawShowDiagnostics).value.toLowerCase() === 'true';

  return {
    supabaseUrl,
    supabasePublicKey: chosenKey?.valid ? chosenKey.value : '',
    apiBaseUrl: cleanApiBase.value.replace(/\/+$/, ''),
    edgeFunctionsUrl,
    restApiUrl,
    allowDirectLogin,
    showDiagnostics,
    projectHost: validatedUrl.host,

    supabaseUrlDefined: validatedUrl.rawDefined,
    urlSource: validatedUrl.source,
    urlHadQuotes: validatedUrl.hadQuotes,
    urlHadWhitespace: validatedUrl.hadWhitespace,
    urlLength: supabaseUrl.length,
    urlIssue: validatedUrl.issue,

    publicKeyDefined: Boolean(chosenKey?.rawDefined),
    publicKeyVarName: chosenKey?.valid ? chosenKey.varName : chosenKey?.rawDefined ? chosenKey.varName : null,
    publicKeyLength: chosenKey?.length ?? 0,
    publicKeyStyle: chosenKey?.style ?? 'missing',
    publicKeyHadQuotes: chosenKey?.hadQuotes ?? false,
    publicKeyHadWhitespace: chosenKey?.hadWhitespace ?? false,
    publicKeyIssue: chosenKey?.valid
      ? null
      : chosenKey?.issue ?? 'VITE_SUPABASE_ANON_KEY is missing',
  };
}

export function getMissingEnvVariables(): MissingEnvVariable[] {
  const env = getAppEnv();
  const missing: MissingEnvVariable[] = [];

  if (!env.supabasePublicKey) {
    const varName = env.publicKeyVarName ?? 'VITE_SUPABASE_ANON_KEY';
    const reason = env.publicKeyIssue ?? `${varName} is missing`;
    missing.push({
      name: varName,
      reason,
      description: `${reason}. Accepts VITE_SUPABASE_PUBLISHABLE_KEY or VITE_SUPABASE_ANON_KEY. ${AI_STUDIO_ENV_HINT}`,
    });
  }

  return missing;
}

export function isAppEnvConfigured(): boolean {
  return getMissingEnvVariables().length === 0;
}
