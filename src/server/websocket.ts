import * as http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { log } from '../utils/logger';

export interface ProgressEvent {
  step: 'parsing' | 'validating' | 'researching' | 'research-complete' | 'phase2' | 'landing'
      | 'scraping' | 'codegen' | 'api-exhausted'
      | 'generating' | 'writing' | 'booting' | 'health' | 'done' | 'error'
      | 'identifying' | 'rewriting' | 'verifying' | 'migrating' | 'restarting' | 'modify-done' | 'modify-error';
  status: 'running' | 'done' | 'log' | 'error' | 'paused';
  message: string;
  projectName?: string;
  provider?: string;
  page?: string;
  timedOut?: boolean;
  services?: {
    api: string;
    docs: string;
    db: string;
    frontend?: string;
  };
  modifiedFiles?: string[];
  elapsed?: number;
  timeout?: number;
}

interface ClientMessage {
  type: 'resume';
  continueWithTemplates: boolean;
  newKey?: string;
  provider?: string;  // 'groq' | 'gemini'
}

export type EmitFn = (event: ProgressEvent) => void;

export function createWebSocketServer(server: http.Server): { emit: EmitFn } {
  const wss = new WebSocketServer({ server, path: '/ws' });
  const clients = new Set<WebSocket>();

  wss.on('connection', (ws) => {
    clients.add(ws);
    log.ws('Client connected', { total: clients.size });

    ws.on('message', async (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as ClientMessage;
        if (msg.type === 'resume') {
          const { resumeGeneration } = await import('../utils/pause-controller');
          const handled = resumeGeneration({
            continueWithTemplates: msg.continueWithTemplates,
            newKey: msg.newKey,
            provider: msg.provider,
          });
          if (!handled) log.warn('Resume received but no pause is active');
        }
      } catch {
        // ignore malformed client messages
      }
    });

    ws.on('close', () => {
      clients.delete(ws);
      log.ws('Client disconnected', { total: clients.size });
    });
    ws.on('error', () => clients.delete(ws));
  });

  const emit: EmitFn = (event) => {
    // Log non-log events (skip noisy per-line docker output)
    if (event.status !== 'log') {
      log.ws(`${event.step} → ${event.status}`, { message: event.message });
    }
    const data = JSON.stringify(event);
    for (const ws of clients) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(data);
      }
    }
  };

  return { emit };
}
