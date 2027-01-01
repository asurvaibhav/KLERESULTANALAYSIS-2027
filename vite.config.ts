import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import fs from 'fs';
import path from 'path';
import { defineConfig, loadEnv } from 'vite';

function cleanPublicEnv(raw: string | undefined, fallback = ''): string {
  if (!raw) return fallback;
  let value = raw.trim();
  while (
    value.length >= 2 &&
    ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))
  ) {
    value = value.slice(1, -1).trim();
  }
  return value || fallback;
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');

  const supabaseUrl = cleanPublicEnv(
    env.VITE_SUPABASE_URL,
    cleanPublicEnv(process.env.VITE_SUPABASE_URL)
  );
  // Intentionally cleared to ignore any stale VITE_SUPABASE_PUBLISHABLE_KEY in process.env
  const publishableKey = '';
  const anonKey = cleanPublicEnv(
    env.VITE_SUPABASE_ANON_KEY,
    cleanPublicEnv(process.env.VITE_SUPABASE_ANON_KEY)
  );
  const apiBaseUrl = cleanPublicEnv(
    env.VITE_API_BASE_URL,
    cleanPublicEnv(process.env.VITE_API_BASE_URL)
  );
  const allowDirectLogin = cleanPublicEnv(
    env.VITE_ALLOW_DIRECT_LOGIN,
    cleanPublicEnv(process.env.VITE_ALLOW_DIRECT_LOGIN, 'false')
  );

  return {
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(supabaseUrl),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(publishableKey),
      'import.meta.env.VITE_SUPABASE_ANON_KEY': JSON.stringify(anonKey),
      'import.meta.env.VITE_API_BASE_URL': JSON.stringify(apiBaseUrl),
      'import.meta.env.VITE_ALLOW_DIRECT_LOGIN': JSON.stringify(allowDirectLogin),
    },
    plugins: [
      react(),
      tailwindcss(),
      // Copies src/assets into dist/ so root-relative URLs like
      // "/src/assets/images/..." (e.g. generate_image output) still resolve
      // in production builds. Do not remove.
      {
        name: 'copy-unbundled-src-assets',
        apply: 'build',
        closeBundle(error?: Error): void {
          if (error) {
            return;
          }
          const distDir = path.resolve(import.meta.dirname, 'dist');
          const srcAssets = path.resolve(import.meta.dirname, 'src/assets');
          const distAssets = path.resolve(distDir, 'src/assets');
          if (fs.existsSync(distDir) && fs.existsSync(srcAssets)) {
            fs.cpSync(srcAssets, distAssets, { recursive: true, force: true });
          }
        },
      },
    ],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modify—file watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});