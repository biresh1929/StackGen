import { Router, Request, Response } from 'express';
import * as fs from 'fs/promises';
import * as path from 'path';
import { execSync } from 'child_process';
import { readProject } from '../../storage/projects';
import { readConfig } from '../../storage/config';
import { log } from '../../utils/logger';
import type { EmitFn } from '../websocket';
import { KeyRotator } from '../../utils/key-rotator';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const GROQ_MODEL = 'llama-3.3-70b-versatile';
const GEMINI_MODEL = 'gemini-2.0-flash';

// ── File resolver: maps user request → likely frontend file ───────────────────

function resolveTargetFile(request: string, projectEntities: string[]): string {
  const req = request.toLowerCase();

  if (/navbar|sidebar|nav link|layout|side.?bar/.test(req)) return 'frontend/src/components/Layout.tsx';
  if (/landing|hero|home page|marketing/.test(req)) return 'frontend/src/pages/LandingPage.tsx';
  if (/dashboard|overview|stats|metric/.test(req)) return 'frontend/src/pages/DashboardPage.tsx';
  if (/login|sign.?in|auth/.test(req)) return 'frontend/src/pages/LoginPage.tsx';
  if (/register|sign.?up/.test(req)) return 'frontend/src/pages/RegisterPage.tsx';

  // Check entity names
  for (const entity of projectEntities) {
    if (req.includes(entity.toLowerCase())) {
      return `frontend/src/pages/${entity}Page.tsx`;
    }
  }

  // Default: Layout (most common target for "make it look better" type requests)
  return 'frontend/src/components/Layout.tsx';
}

// ── LLM call ─────────────────────────────────────────────────────────────────

async function callLLM(rotator: KeyRotator, systemPrompt: string, userPrompt: string): Promise<string> {
  const key = rotator.apiKey;
  const isGemini = key.startsWith('AIza');
  const url = isGemini ? GEMINI_URL : GROQ_URL;
  const model = isGemini ? GEMINI_MODEL : GROQ_MODEL;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 8192,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userPrompt },
      ],
    }),
  });

  if (!res.ok) throw new Error(`LLM ${res.status}: ${await res.text()}`);
  const json: any = await res.json();
  return json.choices?.[0]?.message?.content ?? '';
}

// ── Route factory ─────────────────────────────────────────────────────────────

export function createFrontendEditRouter(emit: EmitFn) {
  const router = Router();

  router.post('/:name', async (req: Request, res: Response) => {
    const { request } = req.body as { request?: string };
    const projectName = req.params.name;

    if (!request?.trim()) {
      res.status(400).json({ ok: false, error: 'request is required' });
      return;
    }

    const project = await readProject(projectName);
    if (!project) {
      res.status(404).json({ ok: false, error: 'Project not found' });
      return;
    }

    const config = await readConfig();
    if (!config?.groqApiKey && !config?.geminiApiKey) {
      res.status(401).json({ ok: false, error: 'No API key configured' });
      return;
    }

    res.json({ ok: true });

    runFrontendEdit(request.trim(), project, config, emit).catch(err =>
      log.error(`Frontend edit failed: ${err}`)
    );
  });

  return router;
}

// ── Core edit pipeline ────────────────────────────────────────────────────────

async function runFrontendEdit(
  request: string,
  project: any,
  config: any,
  emit: EmitFn
): Promise<void> {
  const outputPath = project.outputPath as string;
  const entities: string[] = (project.validatedSpec?.entities ?? []).map((e: any) => e.name);

  const targetRelPath = resolveTargetFile(request, entities);
  const targetAbsPath = path.join(outputPath, targetRelPath);
  const filename = path.basename(targetRelPath);

  emit({ step: 'frontend-edit', status: 'running', message: `Reading ${filename}…` } as any);

  // Read current file
  let currentContent: string;
  try {
    currentContent = await fs.readFile(targetAbsPath, 'utf8');
  } catch {
    emit({ step: 'frontend-edit', status: 'error', message: `File not found: ${targetRelPath}` } as any);
    return;
  }

  // Build rotator
  const rotator = config.geminiApiKey
    ? new KeyRotator('AIza', config.geminiApiKey, config.geminiApiKey2)
    : new KeyRotator('gsk_', config.groqApiKey, config.groqApiKey2);

  emit({ step: 'frontend-edit', status: 'running', message: `Applying changes to ${filename}…` } as any);

  const systemPrompt = `You are a senior React/TypeScript developer editing a frontend component.
Return ONLY the complete updated TypeScript code — no markdown fences, no explanation, no commentary.
Start directly with import statements. End with the export default statement.

STRICT RULES:
- Use ONLY Tailwind CSS utility classes (dark theme, CSS variable tokens)
- Design tokens: bg-background, bg-card, bg-muted, text-foreground, text-muted-foreground, bg-primary, text-primary-foreground, border-border
- Available components: Button, Badge, Card/CardHeader/CardTitle/CardContent from ../components/ui/*
- Import lucide-react icons if needed
- Never use daisyUI classes (btn-primary, bg-base-*, card-body, modal-box, etc.)
- Never write inline style={{}} or <style> tags
- Keep all existing functionality that isn't being changed`;

  const userPrompt = `USER REQUEST: "${request}"

CURRENT FILE (${filename}):
\`\`\`tsx
${currentContent}
\`\`\`

Return the complete updated file:`;

  let newContent: string;
  try {
    const raw = await callLLM(rotator, systemPrompt, userPrompt);
    newContent = raw.replace(/^```[\w]*\n?/gm, '').replace(/^```\s*$/gm, '').trim();
  } catch (err) {
    emit({ step: 'frontend-edit', status: 'error', message: `LLM failed: ${String(err).slice(0, 100)}` } as any);
    return;
  }

  // Write updated file
  try {
    await fs.writeFile(targetAbsPath, newContent, 'utf8');
  } catch (err) {
    emit({ step: 'frontend-edit', status: 'error', message: `Write failed: ${String(err).slice(0, 100)}` } as any);
    return;
  }

  // Rebuild frontend container
  emit({ step: 'frontend-edit', status: 'running', message: 'Rebuilding frontend container (~30s)…' } as any);
  try {
    execSync(`docker compose up -d --build frontend`, {
      cwd: outputPath,
      stdio: 'pipe',
      timeout: 120_000,
    });
  } catch (err) {
    emit({ step: 'frontend-edit', status: 'error', message: `Rebuild failed: ${String(err).slice(0, 120)}` } as any);
    return;
  }

  emit({
    step: 'frontend-edit-done',
    status: 'done',
    message: `${filename} updated successfully. Refresh your browser to see changes.`,
    modifiedFiles: [targetRelPath],
  } as any);
}
