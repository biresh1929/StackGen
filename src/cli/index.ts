#!/usr/bin/env node
import { initStorage } from '../storage';
import { startServer } from '../server';
import { openBrowser } from '../utils/browser';
import { log } from '../utils/logger';

const PORT = 4242;
const URL = `http://localhost:${PORT}`;

async function main(): Promise<void> {
  // Initialize ~/.stackgen/ directory and files
  await initStorage();

  // Start Express + WebSocket server
  await startServer(PORT);

  // Open browser (macOS/Linux only)
  setTimeout(() => openBrowser(URL), 500);

  log.info(`Open ${URL} in your browser`);
  log.dim('Press Ctrl+C to stop');
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
