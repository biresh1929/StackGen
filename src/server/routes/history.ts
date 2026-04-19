import { Router, Request, Response } from 'express';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';
import { readHistory } from '../../storage/history';

const router = Router();

// GET /api/history
router.get('/', async (_req: Request, res: Response) => {
  const history = await readHistory();
  res.json(history.conversations);
});

// GET /api/history/:id
router.get('/:id', async (req: Request, res: Response) => {
  const history = await readHistory();
  const conv = history.conversations.find(c => c.id === req.params.id);
  if (!conv) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  res.json(conv);
});

// DELETE /api/history/:id
router.delete('/:id', async (req: Request, res: Response) => {
  const HISTORY_PATH = path.join(os.homedir(), '.stackgen', 'history.json');
  const history = await readHistory();
  const before = history.conversations.length;
  history.conversations = history.conversations.filter(c => c.id !== req.params.id);
  if (history.conversations.length === before) {
    res.status(404).json({ error: 'Conversation not found' });
    return;
  }
  await fs.writeFile(HISTORY_PATH, JSON.stringify(history, null, 2), 'utf8');
  res.json({ ok: true });
});

export default router;
