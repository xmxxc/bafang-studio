import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function buildRevision(): string {
  try {
    return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

export default defineConfig(({ mode }) => {
  const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env };
  const base = (env.VITE_BASE_PATH || '/').replace(/\/*$/, '/');
  const outDir = env.VITE_BUILD_OUT_DIR || 'dist';
  const revision = buildRevision();
  const proxy = env.VITE_CORE_PROXY_TARGET
    ? {
        '/v1': { target: env.VITE_CORE_PROXY_TARGET, changeOrigin: true },
        '/mcp': { target: env.VITE_CORE_PROXY_TARGET, changeOrigin: true },
      }
    : undefined;

  return {
    base,
    plugins: [
      react(),
      tailwindcss(),
      {
        name: 'studio-version',
        generateBundle() {
          this.emitFile({
            type: 'asset',
            fileName: 'version.json',
            source: JSON.stringify({ hash: revision, buildTime: Date.now() }),
          });
        },
      },
    ],
    build: { outDir },
    server: { port: 3000, proxy },
    preview: { proxy },
    define: { 'import.meta.env.VITE_LATEST_COMMIT_HASH': JSON.stringify(revision) },
    resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  };
});
