const FORBIDDEN_LUCIDE_ICONS = [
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

export default [
  {
    files: ['src/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'lucide-react',
              importNames: FORBIDDEN_LUCIDE_ICONS,
              message:
                'Decorative and AI-style icons are prohibited. Use approved institutional icons from src/components/ui/Icon.tsx.',
            },
          ],
        },
      ],
      'no-restricted-syntax': [
        'error',
        {
          selector: 'JSXOpeningElement[name.name="img"]',
          message:
            'Stock, generated, or decorative <img> elements are prohibited. Use <UserAvatar /> or the profile media components for user-uploaded pictures.',
        },
      ],
    },
  },
  {
    files: [
      'src/components/ui/UserAvatar.tsx',
      'src/components/brand/BrandLogo.tsx',
      'src/features/profile/components/*.tsx',
      'src/features/profile/pages/ProfilePage.tsx',
    ],
    rules: {
      'no-restricted-syntax': 'off',
    },
  },
];
