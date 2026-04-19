import { Router, Request, Response } from 'express';
import * as path from 'path';
import * as os from 'os';
import { execSync } from 'child_process';
import { readState, updateState } from '../../storage/state';
import { writeProject } from '../../storage/projects';
import { updateConversation, appendMessageToConversation } from '../../storage/history';
import { log } from '../../utils/logger';
import { toPlainEnglish } from '../../utils/plain-english';
import type { EmitFn } from '../websocket';
import type { ValidatedSpec } from '../../validator';

// Prevent concurrent generations
let isGenerating = false;

type DockerReason = 'not-installed' | 'not-running';

function checkDocker(): { ok: true } | { ok: false; reason: DockerReason } {
  try {
    execSync('docker --version', { stdio: 'pipe' });
  } catch {
    return { ok: false, reason: 'not-installed' };
  }
  try {
    execSync('docker ps', { stdio: 'pipe' });
  } catch {
    return { ok: false, reason: 'not-running' };
  }
  return { ok: true };
}

export function createGenerateRouter(emit: EmitFn) {
  const router = Router();

  router.post('/', async (req: Request, res: Response) => {
    const { conversationId, projectName: customName, colorSchemeName } = req.body as {
      conversationId?: string;
      projectName?: string;
      colorSchemeName?: string;
    };

    if (!conversationId) {
      res.status(400).json({ error: 'conversationId is required' });
      return;
    }

    if (isGenerating) {
      log.warn('Rejected duplicate generation request — already in progress');
      res.status(409).json({ ok: false, error: 'A generation is already in progress' });
      return;
    }

    // Set the flag immediately — before any await — to prevent race conditions
    // where concurrent requests both pass the check above while readState() is pending
    isGenerating = true;

    const state = await readState();
    const validatedSpec = state.pendingProject?.validatedSpec as ValidatedSpec | undefined;

    if (!validatedSpec) {
      isGenerating = false;
      res.status(400).json({ error: 'No validated spec found. Please describe your project first.' });
      return;
    }

    // Docker check
    log.docker('Checking Docker status...');
    const docker = checkDocker();
    if (!docker.ok) {
      isGenerating = false;
      log.warn(`Docker check failed: ${docker.reason}`);
      res.json({ ok: false, dockerError: docker.reason });
      return;
    }
    log.docker('Docker is running — starting generation', { project: validatedSpec.projectName });

    // Resolve project name and output path
    const projectName = sanitizeName(customName ?? validatedSpec.projectName);
    const outputPath = path.join('D:\\', 'stackgen-projects', projectName);

    // Save project record
    await writeProject({
      name: projectName,
      description: state.pendingProject?.description ?? '',
      validatedSpec,
      outputPath,
      status: 'generating',
      createdAt: new Date().toISOString(),
      conversationId,
      services: {
        api: 'http://localhost:8000',
        docs: 'http://localhost:8000/docs',
        db: `postgresql://postgres:postgres@localhost:5432/${projectName}`
      }
    });

    // Respond immediately — generation streams via WebSocket
    res.json({ ok: true, outputPath });

    runGeneration(validatedSpec, outputPath, conversationId, emit, colorSchemeName)
    .catch(err => {
      log.error(`Generation failed: ${err}`);
    })
    .finally(() => { isGenerating = false; });
  });

  return router;
}

async function runGeneration(
  spec: ValidatedSpec,
  outputPath: string,
  conversationId: string,
  emit: EmitFn,
  colorSchemeName?: string
): Promise<void> {
  const { generate } = await import('../../generators');
  const projectName = path.basename(outputPath);

  log.phase('generating', { project: projectName, outputPath, entities: spec.entities.map(e => e.name) });

  try {
    await generate(spec, outputPath, emit, colorSchemeName);

    log.success(`Generation complete: ${projectName}`, { outputPath });

    const services = {
      api: 'http://localhost:8000',
      docs: 'http://localhost:8000/docs',
      db: `postgresql://postgres:postgres@localhost:5432/${projectName}`,
      frontend: 'http://localhost:3000'
    };

    await writeProject({
      name: projectName,
      description: '',
      validatedSpec: spec,
      outputPath,
      status: 'ready',
      createdAt: new Date().toISOString(),
      conversationId,
      services
    });

    await updateConversation(conversationId, { status: 'ready', projectPath: outputPath });

    // Persist success message so history shows the project card
    await appendMessageToConversation(conversationId, {
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
      type: 'success',
      services
    });

  } catch (err) {
    const msg = toPlainEnglish(err);
    log.error(`Generation failed: ${projectName}`, { error: String(err) });
    await updateConversation(conversationId, { status: 'error' });
    await writeProject({
      name: projectName,
      description: '',
      validatedSpec: spec,
      outputPath,
      status: 'error',
      createdAt: new Date().toISOString(),
      services: {
        api: 'http://localhost:8000',
        docs: 'http://localhost:8000/docs',
        db: `postgresql://postgres:postgres@localhost:5432/${projectName}`
      }
    });
    emit({ step: 'error', status: 'error', message: msg });
  }
}

function sanitizeName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    || 'my-project';
}
