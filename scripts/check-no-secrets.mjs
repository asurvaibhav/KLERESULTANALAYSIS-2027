import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.vite',
  'legacy-mysql',
  'uploads',
]);

const SKIP_FILES = new Set([
  '.env',
  '.env.local',
  'supabase/functions/.env',
  'scripts/check-no-secrets.mjs',
  'package-lock.json',
  'bun.lock',
]);

const BINARY_EXT_REGEX =
  /\.(png|jpe?g|webp|gif|bmp|ico|svg|pdf|zip|tar|gz|woff2?|ttf|eot|xlsx|xls|docx|mp4|mp3|wav)$/i;

function isSkippedEnvFile(relPath) {
  const base = path.basename(relPath);
  if (base === '.env.example') return false;
  if (base === '.env' || base.startsWith('.env.')) return true;
  return false;
}

function shouldSkipRelPath(relPath) {
  const norm = relPath.replace(/\\/g, '/');
  if (SKIP_FILES.has(norm)) return true;
  if (isSkippedEnvFile(norm)) return true;
  if (BINARY_EXT_REGEX.test(norm)) return true;
  if (norm.startsWith('samples/private/') && norm !== 'samples/private/README.md') {
    return true;
  }
  const parts = norm.split('/');
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (SKIP_DIRS.has(parts[i])) return true;
  }
  return false;
}

function walkAll(dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir)) {
    if (SKIP_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    const rel = path.relative(ROOT, full).replace(/\\/g, '/');
    let stat;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (stat.isDirectory()) {
      if (rel === 'samples/private') {
        const readme = path.join(full, 'README.md');
        if (fs.existsSync(readme)) results.push(readme);
        continue;
      }
      results.push(...walkAll(full));
    } else if (!shouldSkipRelPath(rel)) {
      results.push(full);
    }
  }
  return results;
}

function getFilesToScan() {
  try {
    const out = execSync('git ls-files -z', {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    const tracked = out
      .split('\0')
      .map((entry) => entry.trim())
      .filter(Boolean)
      .filter((rel) => !shouldSkipRelPath(rel))
      .map((rel) => path.join(ROOT, rel))
      .filter((abs) => fs.existsSync(abs) && fs.statSync(abs).isFile());
    if (tracked.length > 0) {
      return tracked;
    }
  } catch {
    // Not a git checkout; fall back to filesystem walk.
  }
  return walkAll(ROOT);
}

const SECRET_PREFIX_REGEX = /sb_secret_[a-zA-Z0-9_\-]+/i;
const JWT_REGEX = /eyJ[A-Za-z0-9_-]+\.eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g;
const TWILIO_SID_REGEX = /\bAC[0-9a-fA-F]{32}\b/;
const GOOGLE_APP_PASSWORD_REGEX =
  /(?:EMAIL_PASS|SMTP_PASS|GMAIL_APP_PASSWORD|APP_PASSWORD|["']?pass["']?)\s*[:=]\s*["']?[a-z]{4}(?:\s?[a-z]{4}){3}["']?(?:\s|$|[,;}])/i;
const COLLEGE_EMAIL_REGEX = /@rlsbca\.edu\.in\b/i;

function decodeJwtPayload(token) {
  try {
    const parts = token.split('.');
    if (parts.length < 2) return null;
    let b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    while (b64.length % 4 !== 0) {
      b64 += '=';
    }
    const decoded = Buffer.from(b64, 'base64').toString('utf8');
    return JSON.parse(decoded);
  } catch {
    return null;
  }
}

const filesToScan = getFilesToScan();
const violations = [];

for (const filePath of filesToScan) {
  const relPath = path.relative(ROOT, filePath).replace(/\\/g, '/');
  let content;
  try {
    content = fs.readFileSync(filePath, 'utf8');
  } catch {
    continue;
  }
  if (content.includes('\0')) continue;

  const lines = content.split('\n');
  lines.forEach((line, idx) => {
    const lineNum = idx + 1;

    if (SECRET_PREFIX_REGEX.test(line)) {
      violations.push(
        `${relPath}:${lineNum}: Forbidden Supabase secret key prefix 'sb_secret_' detected.`
      );
    }

    const jwtMatches = line.match(JWT_REGEX);
    if (jwtMatches) {
      for (const token of jwtMatches) {
        const payload = decodeJwtPayload(token);
        if (payload && payload.role === 'service_role') {
          violations.push(
            `${relPath}:${lineNum}: Supabase 'service_role' JWT detected.`
          );
        } else {
          violations.push(
            `${relPath}:${lineNum}: Literal JWT detected in tracked file (use a placeholder such as YOUR_PUBLISHABLE_KEY).`
          );
        }
      }
    }

    if (TWILIO_SID_REGEX.test(line)) {
      violations.push(
        `${relPath}:${lineNum}: Twilio Account SID pattern detected.`
      );
    }

    if (GOOGLE_APP_PASSWORD_REGEX.test(line)) {
      violations.push(
        `${relPath}:${lineNum}: Possible Google app password detected.`
      );
    }

    if (COLLEGE_EMAIL_REGEX.test(line)) {
      violations.push(
        `${relPath}:${lineNum}: Real college email address (@rlsbca.edu.in) detected in tracked file.`
      );
    }
  });
}

if (violations.length > 0) {
  console.error(`Security check failed! Found ${violations.length} violation(s):`);
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log(
  `Secret check passed: scanned ${filesToScan.length} files, 0 secrets, JWTs, Twilio SIDs, app passwords, or real college emails found.`
);
