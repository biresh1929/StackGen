import { Router, Request, Response } from 'express';
import { readConfig, writeConfig } from '../../storage/config';
import type { Platform, Arch } from '../../storage/config';

const router = Router();

function maskKey(key: string | undefined | null): string | null {
  if (!key) return null;
  return key.length > 8
    ? `${key.slice(0, 7)}${'•'.repeat(16)}${key.slice(-4)}`
    : '•'.repeat(key.length);
}

// GET /api/config
router.get('/', async (_req: Request, res: Response) => {
  const config = await readConfig();
  res.json({
    hasKey: config !== null && !!config.groqApiKey,
    hasPlatform: config !== null && !!config.platform,
    platform: config?.platform ?? null,
    arch: config?.arch ?? null,
    maskedKey: maskKey(config?.groqApiKey),
    maskedKey2: maskKey(config?.groqApiKey2),
    maskedGeminiKey: maskKey(config?.geminiApiKey),
    maskedGeminiKey2: maskKey(config?.geminiApiKey2),
  });
});

// GET /api/config/key — return the actual key for reveal
router.get('/key', async (_req: Request, res: Response) => {
  const config = await readConfig();
  res.json({ key: config?.groqApiKey || null });
});

// GET /api/config/key2 — return the actual second key for reveal
router.get('/key2', async (_req: Request, res: Response) => {
  const config = await readConfig();
  res.json({ key: config?.groqApiKey2 || null });
});

// GET /api/config/gemini-key — return the actual Gemini key for reveal
router.get('/gemini-key', async (_req: Request, res: Response) => {
  const config = await readConfig();
  res.json({ key: config?.geminiApiKey || null });
});

// GET /api/config/gemini-key2 — return the actual second Gemini key for reveal
router.get('/gemini-key2', async (_req: Request, res: Response) => {
  const config = await readConfig();
  res.json({ key: config?.geminiApiKey2 || null });
});

// POST /api/config — save API key and/or platform/arch
router.post('/', async (req: Request, res: Response) => {
  const { groqApiKey, groqApiKey2, geminiApiKey, geminiApiKey2, platform, arch } = req.body as {
    groqApiKey?: string;
    groqApiKey2?: string | null;
    geminiApiKey?: string | null;
    geminiApiKey2?: string | null;
    platform?: Platform;
    arch?: Arch;
  };

  if (groqApiKey !== undefined) {
    if (typeof groqApiKey !== 'string' || !groqApiKey.startsWith('gsk_')) {
      res.status(400).json({ error: 'Invalid Groq API key — must start with gsk_' });
      return;
    }
  }

  if (groqApiKey2 !== undefined && groqApiKey2 !== null && groqApiKey2 !== '') {
    if (typeof groqApiKey2 !== 'string' || !groqApiKey2.startsWith('gsk_')) {
      res.status(400).json({ error: 'Invalid second Groq key — must start with gsk_' });
      return;
    }
  }

  if (geminiApiKey !== undefined && geminiApiKey !== null && geminiApiKey !== '') {
    if (typeof geminiApiKey !== 'string' || !geminiApiKey.startsWith('AIza')) {
      res.status(400).json({ error: 'Invalid Gemini API key — must start with AIza' });
      return;
    }
  }

  if (geminiApiKey2 !== undefined && geminiApiKey2 !== null && geminiApiKey2 !== '') {
    if (typeof geminiApiKey2 !== 'string' || !geminiApiKey2.startsWith('AIza')) {
      res.status(400).json({ error: 'Invalid second Gemini key — must start with AIza' });
      return;
    }
  }

  if (platform !== undefined && !['mac', 'windows', 'linux'].includes(platform)) {
    res.status(400).json({ error: 'Invalid platform' });
    return;
  }

  if (arch !== undefined && !['x64', 'arm64'].includes(arch)) {
    res.status(400).json({ error: 'Invalid arch' });
    return;
  }

  const update: Parameters<typeof writeConfig>[0] = {};
  if (groqApiKey) { update.groqApiKey = groqApiKey; update.defaultMode = 'beginner'; }
  if (groqApiKey2 !== undefined)   update.groqApiKey2   = groqApiKey2   || undefined;
  if (geminiApiKey !== undefined)  update.geminiApiKey  = geminiApiKey  || undefined;
  if (geminiApiKey2 !== undefined) update.geminiApiKey2 = geminiApiKey2 || undefined;
  if (platform) update.platform = platform;
  if (arch)     update.arch = arch;

  await writeConfig(update);
  res.json({ ok: true });
});

export default router;
