import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

const FORBIDDEN_ICONS = [
  'Sparkles',
  'Sparkle',
  'WandSparkles',
  'Wand',
  'Wand2',
  'Stars',
  'Star',
  'Bot',
  'Brain',
  'BrainCircuit',
  'Zap',
  'Lightbulb',
  'Rocket',
  'Atom',
  'Cpu',
  'Flame',
  'PartyPopper',
  'Gem',
  'Crown',
  'Orbit',
  'Sun',
  'Ghost',
  'Smile',
  'Heart',
  'ThumbsUp',
  'Gift',
  'Trophy',
];

const FORBIDDEN_ICON_REGEX = new RegExp(
  `import\\s*\\{[^}]*\\b(${FORBIDDEN_ICONS.join('|')})\\b[^}]*\\}\\s*from\\s*['"]lucide-react['"]|<(${FORBIDDEN_ICONS.join('|')})\\b`
);

const EMOJI_REGEX =
  /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{2B50}\u{2728}\u{2705}\u{274C}\u{26A0}\u{1F600}-\u{1F64F}\u{1F680}-\u{1F6FF}]/u;

const PROHIBITED_PHRASES_REGEX =
  /\b(AI(?!\s+Studio)|smart|magic|magical|auto-magically|intelligent|assistant(?!\s+professor)|copilot|insights|powered by|generate with|suggest|recommended for you|let us|great job|all set|awesome)\b/i;

const IMAGE_REGEX =
  /<img\b|background-image\s*:|(?<!new\s)\burl\(|data:image|\.(png|jpe?g|webp|gif|bmp)\b/i;
const DIRECT_LOGO_IMAGE_REGEX =
  /<img\b[^>]*\b(?:src|srcSet)\s*=\s*(?:\{\s*)?['"`][^'"`]*(?:logo|brand\/logo)[^'"`]*['"`]/is;
const PLACEHOLDER_MONOGRAM_REGEX =
  /<(?:div|span)\b[^>]*className=["'][^"']*(?:bg-primary|logo)[^"']*["'][^>]*>\s*KLE\s*<\/(?:div|span)>/is;

const ALLOWED_IMG_TAG_FILES = new Set([
  'src/components/brand/BrandLogo.tsx',
  'src/components/ui/UserAvatar.tsx',
  'src/features/profile/components/ProfileBanner.tsx',
  'src/features/profile/components/ProfileCropModal.tsx',
  'src/features/profile/pages/ProfilePage.tsx',
]);

const ALLOWED_MEDIA_LOGIC_FILES = new Set([
  'src/components/brand/BrandLogo.tsx',
  'src/assets/brand/index.ts',
  'src/components/ui/UserAvatar.tsx',
  'src/services/profileMediaService.ts',
  'src/features/profile/components/ProfileBanner.tsx',
  'src/features/profile/components/ProfileCropModal.tsx',
  'src/features/profile/pages/ProfilePage.tsx',
]);

function walk(dir, exts) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir)) {
    if (
      entry === 'node_modules' ||
      entry === '.git' ||
      entry === 'dist' ||
      entry === 'aistudio'
    ) {
      continue;
    }
    const full = path.join(dir, entry);
    const stat = fs.statSync(full);
    if (stat.isDirectory()) {
      results.push(...walk(full, exts));
    } else if (exts.test(entry)) {
      results.push(full);
    }
  }
  return results;
}

const filesToScan = [
  ...walk(path.join(ROOT, 'src'), /\.(ts|tsx|css|json)$/),
  path.join(ROOT, 'index.html'),
  path.join(ROOT, 'README.md'),
].filter((p) => fs.existsSync(p));

const violations = [];

for (const filePath of filesToScan) {
  const relPath = path.relative(ROOT, filePath).replace(/\\/g, '/');
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split('\n');

  if (relPath.endsWith('.tsx')) {
    if (DIRECT_LOGO_IMAGE_REGEX.test(content)) {
      violations.push(
        `${relPath}: Direct logo image path detected; use BrandLogo instead.`
      );
    }

    if (/\bKleEmblem\b|emblem\.svg/i.test(content)) {
      violations.push(
        `${relPath}: Old emblem reference detected; use BrandLogo instead.`
      );
    }

    if (PLACEHOLDER_MONOGRAM_REGEX.test(content)) {
      violations.push(
        `${relPath}: Lone KLE logo monogram detected; use BrandLogo instead.`
      );
    }
  }

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;

    if (FORBIDDEN_ICON_REGEX.test(line)) {
      violations.push(
        `${relPath}:${lineNum}: Forbidden icon reference -> ${line.trim()}`
      );
    }

    if (
      /\bAward\b/.test(line) &&
      !relPath.includes('ResultAnalyticsPage.tsx') &&
      !relPath.includes('components/ui/Icon.tsx')
    ) {
      violations.push(
        `${relPath}:${lineNum}: Award icon only allowed in Top Performers list -> ${line.trim()}`
      );
    }

    if (EMOJI_REGEX.test(line)) {
      violations.push(
        `${relPath}:${lineNum}: Emoji/pictograph character detected -> ${line.trim()}`
      );
    }

    if (PROHIBITED_PHRASES_REGEX.test(line)) {
      violations.push(
        `${relPath}:${lineNum}: Prohibited AI/hype phrasing detected -> ${line.trim()}`
      );
    }

    if (
      relPath.startsWith('src/') &&
      IMAGE_REGEX.test(line) &&
      !ALLOWED_MEDIA_LOGIC_FILES.has(relPath) &&
      !relPath.includes('/__tests__/')
    ) {
      violations.push(
        `${relPath}:${lineNum}: Image or decorative background reference detected -> ${line.trim()}`
      );
    }

    if (
      relPath.startsWith('src/') &&
      /<img\b/i.test(line) &&
      !ALLOWED_IMG_TAG_FILES.has(relPath)
    ) {
      violations.push(
        `${relPath}:${lineNum}: Direct <img> element is only allowed in UserAvatar and profile media components -> ${line.trim()}`
      );
    }
  });
}

if (violations.length > 0) {
  console.error(`UI clean check failed with ${violations.length} violation(s):`);
  for (const v of violations) {
    console.error(`  - ${v}`);
  }
  process.exit(1);
}

console.log('UI clean check passed: 0 violations');
