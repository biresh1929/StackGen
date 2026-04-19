import * as http from 'http';
import * as path from 'path';
import express from 'express';
import { createWebSocketServer } from './websocket';
import { createChatRouter } from './routes/chat';
import { createGenerateRouter } from './routes/generate';
import { createModifyRouter } from './routes/modify';
import { createFrontendEditRouter } from './routes/frontend-edit';
import configRouter from './routes/config';
import historyRouter from './routes/history';
import dockerRouter from './routes/docker';
import systemRouter from './routes/system';
import projectsRouter from './routes/projects';
import { log } from '../utils/logger';

const PUBLIC_DIR = path.join(__dirname, 'public');

export async function startServer(port = 4242): Promise<http.Server> {
  const app = express();

  // Request logging middleware — logs every API call with method, path, status, and duration
  app.use((req, res, next) => {
    if (!req.path.startsWith('/api')) { next(); return; }
    const start = Date.now();
    res.on('finish', () => {
      log.request(req.method, req.path, res.statusCode, Date.now() - start);
    });
    next();
  });

  // Body parsing
  app.use(express.json());

  // Serve compiled frontend
  app.use(express.static(PUBLIC_DIR));

  // Create HTTP server first (needed by WebSocket)
  const server = http.createServer(app);

  // WebSocket
  const { emit } = createWebSocketServer(server);

  // API routes
  app.use('/api/config', configRouter);
  app.use('/api/history', historyRouter);
  app.use('/api/chat', createChatRouter(emit));
  app.use('/api/generate', createGenerateRouter(emit));
  app.use('/api/modify', createModifyRouter(emit));
  app.use('/api/frontend-edit', createFrontendEditRouter(emit));
  app.use('/api/docker', dockerRouter);
  app.use('/api/system', systemRouter);
  app.use('/api/projects', projectsRouter);

  // SPA fallback — serve index.html for all non-API routes
  app.get('*', (_req, res) => {
    const indexPath = path.join(PUBLIC_DIR, 'index.html');
    res.sendFile(indexPath, (err) => {
      if (err) {
        res.status(200).send(`
          <html><body style="font-family:monospace;padding:2rem;background:#0f172a;color:#94a3b8">
            <h2>StackGen is running</h2>
            <p>Build the frontend first: <code>cd frontend && npm run build</code></p>
          </body></html>
        `);
      }
    });
  });

  return new Promise((resolve) => {
    server.listen(port, () => {
      log.success(`Server running at http://localhost:${port}`);
      resolve(server);
    });
  });
}
