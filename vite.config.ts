import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vitest/config';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

function localApiFallbackMiddleware(
  req: IncomingMessage,
  res: ServerResponse,
  next: () => void,
): void {
  const url = req.url ?? '';
  if (!url.startsWith('/api/')) {
    next();
    return;
  }

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(
    JSON.stringify({
      available: false,
      authenticated: false,
      error: 'المزامنة غير متاحة حالياً — يعمل التطبيق محلياً',
    }),
  );
}

function localApiFallbackPlugin(): Plugin {
  return {
    name: 'kunnasha-local-api-fallback',
    configureServer(server) {
      server.middlewares.use(localApiFallbackMiddleware);
    },
    configurePreviewServer(server) {
      server.middlewares.use(localApiFallbackMiddleware);
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localApiFallbackPlugin()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    css: true,
  },
});
