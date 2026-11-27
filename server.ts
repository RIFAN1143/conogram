import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import cookieParser from 'cookie-parser';
import authRoutes from './src/server/routes/authRoutes.ts';
import userRoutes from './src/server/routes/userRoutes.ts';
import mediaRoutes from './src/server/routes/mediaRoutes.ts';
import chatRoutes from './src/server/routes/chatRoutes.ts';
import groupRoutes from './src/server/routes/groupRoutes.ts';
import storyRoutes from './src/server/routes/storyRoutes.ts';
import callRoutes from './src/server/routes/callRoutes.ts';
import channelRoutes from './src/server/routes/channelRoutes.ts';
import adminRoutes from './src/server/routes/adminRoutes.ts';
import { ensureConogramAdminSeeded } from './src/server/seedAdmin.ts';
import { setupWebSocketServer } from './src/server/realtime.ts';

dotenv.config();

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);

  app.use(cookieParser());
  app.use(express.json({ limit: '5mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', service: 'conogram' });
  });

  await ensureConogramAdminSeeded();

  app.use('/api/auth', authRoutes);
  app.use('/api/users', userRoutes);
  app.use('/api/media', mediaRoutes);
  app.use('/api/groups', groupRoutes);
  app.use('/api/stories', storyRoutes);
  app.use('/api/calls', callRoutes);
  app.use('/api/channels', channelRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api', chatRoutes);

  // Global error handler for multer & API routes
  app.use(
    (
      err: Error & { code?: string },
      _req: express.Request,
      res: express.Response,
      _next: express.NextFunction
    ) => {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(413).json({ error: 'File exceeds the 25MB size limit.' });
      }
      if (err.message === 'Unsupported file type.') {
        return res.status(400).json({ error: 'Unsupported file type.' });
      }
      console.error('Unhandled API error:', err);
      res.status(500).json({ error: 'Internal server error.' });
    }
  );

  const httpServer = http.createServer(app);
  setupWebSocketServer(httpServer);

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Conogram server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Conogram server:', err);
  process.exit(1);
});
