import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import { initDatabase, logActivity } from './server/db.ts';
import { createApiRouter } from './server/api.ts';
import { cleanupStaleTempFiles } from './server/security.ts';

const PORT = Number(process.env.PORT || process.env.SENTOOL_PORT || 3000);
// Loopback-only (127.0.0.1) by default for local development; bind 0.0.0.0 when hosted behind APP_URL proxy
const HOST = process.env.SENTOOL_HOST || (process.env.APP_URL ? '0.0.0.0' : '127.0.0.1');

function getAllowedOriginsFromEnv(): Set<string> {
  const allowed = new Set<string>();
  const sources = [process.env.APP_URL || '', process.env.SENTOOL_ALLOWED_ORIGINS || ''];
  for (const raw of sources) {
    for (const part of raw.split(',')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      try {
        allowed.add(new URL(trimmed).origin.toLowerCase());
      } catch {
        // ignore invalid origin entries
      }
    }
  }
  return allowed;
}

function isAllowedCorsOrigin(originHeader: string, reqHost: string | undefined): boolean {
  try {
    const parsed = new URL(originHeader);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const hostname = parsed.hostname.toLowerCase();
    if (hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]') {
      return true;
    }
    if (reqHost && parsed.host.toLowerCase() === reqHost.toLowerCase()) {
      return true;
    }
    const envOrigins = getAllowedOriginsFromEnv();
    if (envOrigins.has(parsed.origin.toLowerCase())) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

async function startServer() {
  initDatabase();
  cleanupStaleTempFiles();

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32mb' }));

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    const origin = req.headers.origin;
    if (typeof origin === 'string' && origin.length > 0) {
      const hostHdr = (req.headers['x-forwarded-host'] as string | undefined) || req.headers.host;
      if (!isAllowedCorsOrigin(origin, hostHdr)) {
        if (req.path.startsWith('/api')) {
          res.status(403).json({ error: 'Cross-origin request blocked by SENTOOL CORS policy.' });
          return;
        }
      } else {
        res.setHeader('Access-Control-Allow-Origin', origin);
        res.setHeader('Vary', 'Origin');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-File-Name, X-Mime-Type, X-Upload-Offset');
        res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
      }
    }
    if (req.method === 'OPTIONS') {
      res.status(204).end();
      return;
    }
    next();
  });

  app.use('/api', createApiRouter(HOST, PORT));

  const distDir = path.resolve(process.cwd(), 'dist');
  const isProd = process.env.NODE_ENV === 'production' || (process.argv.includes('--prod') && fs.existsSync(distDir));

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, HOST, () => {
    logActivity('info', 'server', 'SENTOOL backend started', `Listening on ${HOST}:${PORT}`);
    console.log(`SENTOOL server running at http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start SENTOOL server:', err);
  process.exit(1);
});
