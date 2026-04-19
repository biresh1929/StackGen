import * as fs from 'fs';
import { execSync } from 'child_process';
import * as path from 'path';
import { ValidatedSpec } from '../validator';
import { EmitFn } from '../server/websocket';
import { writeFiles } from '../utils/file-writer';
import { runCommand } from '../utils/command';
import { toPlainEnglish } from '../utils/plain-english';
import { updateState } from '../storage/state';
import { generateDatabase } from './database';
import { generateApi } from './api';
import { generateAuth } from './auth';
import { generateDocker } from './docker';
import { generateFrontend } from './frontend';
import { readConfig } from '../storage/config';
import { KeyRotator } from '../utils/key-rotator';

export { FileOutput } from '../utils/file-writer';

export async function generate(
  spec: ValidatedSpec,
  outputPath: string,
  emit: EmitFn,
  colorSchemeName?: string
): Promise<void> {
  try {
    const config = await readConfig();
    const apiKey = config?.groqApiKey;

    // Build rotators — Groq for research/vision, Gemini for codegen (higher free TPM)
    const rotator = apiKey ? new KeyRotator('gsk_', apiKey, config?.groqApiKey2) : null;
    const geminiRotator = config?.geminiApiKey
      ? new KeyRotator('AIza', config.geminiApiKey, config?.geminiApiKey2)
      : null;

    // ── Phase 1: Deep research (scrape + vision + synthesis) ─────────────────
    let deepResearch: import('./frontend/research').DeepResearchResult | undefined;
    let landingCopy: import('./frontend/research').LandingPageCopy | undefined;

    if (rotator) {
      emit({ step: 'scraping', status: 'running', message: 'Identifying similar apps…' });
      try {
        const { deepResearchFrontend } = await import('./frontend/research');
        const result = await deepResearchFrontend(
          spec,
          rotator,
          (msg: string) => emit({ step: 'scraping', status: 'running', message: msg })
        );
        deepResearch = result.research;
        landingCopy = result.landingCopy;
        emit({
          step: 'scraping',
          status: 'done',
          message: `Researched ${deepResearch.similarApps.join(', ')} — ${deepResearch.appCategory} app`
        });

        // Emit rich research summary for the chat card
        emit({
          step: 'research-complete',
          status: 'done',
          message: JSON.stringify({
            appCategory: deepResearch.appCategory,
            similarApps: deepResearch.similarApps,
            entityLayouts: deepResearch.entityLayouts,
          })
        });
      } catch (e) {
        emit({ step: 'scraping', status: 'done', message: `Research skipped: ${String(e).slice(0, 80)}` });
      }
    } else {
      emit({ step: 'scraping', status: 'done', message: 'No API key — skipping research' });
    }

    // ── Phase 2: AI page generation ───────────────────────────────────────────
    let generatedPages: import('./frontend/codegen').GeneratedPages | undefined;

    if (rotator && deepResearch) {
      emit({ step: 'codegen', status: 'running', message: 'Generating pages with AI…' });
      try {
        const { generateAllPages } = await import('./frontend/codegen');
        const { pickColorScheme } = await import('./frontend');
        const colorScheme = pickColorScheme(spec.projectName, colorSchemeName);

        // generateAllPages never throws — it returns partial results per page
        // Prefer Gemini for codegen (1M TPM free); fall back to Groq if no Gemini keys
        // Prefer Gemini for codegen; fall back to Groq per-page if Gemini is rate-limited
        const codegenRotator = geminiRotator ?? rotator!;
        generatedPages = await generateAllPages(
          {
            spec,
            research: deepResearch,
            colorScheme,
            rotator: codegenRotator,
            fallbackRotator: geminiRotator && rotator ? rotator : undefined,
            onProgress: (msg: string) => emit({ step: 'codegen', status: 'running', message: msg }),
            rawEmit: (step: string, message: string, extra?: Record<string, unknown>) =>
              emit({ step: step as any, status: 'running', message, ...extra }),
          },
          landingCopy
        );
        const aiCount =
          (generatedPages.landing ? 1 : 0) +
          (generatedPages.dashboard ? 1 : 0) +
          Object.keys(generatedPages.entityPages).length;
        const nonUserCount = spec.entities.filter(e => e.name.toLowerCase() !== 'user').length;
        const totalPages = 2 + Math.min(nonUserCount, 3);
        emit({ step: 'codegen', status: 'done', message: `${aiCount}/${totalPages} pages AI-generated` });
      } catch (e) {
        emit({ step: 'codegen', status: 'done', message: `Codegen setup error — using templates: ${String(e).slice(0, 60)}` });
      }
    } else {
      emit({ step: 'codegen', status: 'done', message: 'Using default templates' });
    }

    // ── Step 1: Run all generators ────────────────────────────────────────────
    await updateState({ phase: 'generating' });
    emit({ step: 'generating', status: 'running', message: 'Assembling project files…' });

    // Build legacy FrontendResearch shape for backward compat with generateFrontend
    const legacyResearch = deepResearch ? {
      appCategory: deepResearch.appCategory,
      similarApps: deepResearch.similarApps,
      entityLayouts: deepResearch.entityLayouts,
      referenceUrl: deepResearch.referenceUrls[0] ?? '',
    } : undefined;

    const files = [
      ...generateDatabase(spec),
      ...generateApi(spec),
      ...generateAuth(spec),
      ...generateDocker(spec),
      ...generateFrontend(spec, legacyResearch, [], landingCopy, generatedPages, colorSchemeName),
    ];

    // ── Step 2: Write all files ───────────────────────────────────────────────
    emit({ step: 'writing', status: 'running', message: `Writing ${files.length} files…` });
    await writeFiles(files, outputPath);
    emit({ step: 'writing', status: 'done', message: `${files.length} files written` });
    emit({ step: 'generating', status: 'done', message: 'Files assembled' });

    // ── Step 2.5: Pre-Docker TypeScript validation + repair ───────────────────
    const repairRotator = geminiRotator ?? rotator;
    await repairBadGeneratedPages(outputPath, spec, legacyResearch, repairRotator, emit);

    // ── Step 3: Docker ────────────────────────────────────────────────────────
    await updateState({ phase: 'booting' });
    emit({ step: 'booting', status: 'running', message: 'Starting Docker services…' });
    await runCommand('docker compose up --build -d', outputPath, emit);
    emit({ step: 'booting', status: 'done', message: 'Docker build complete' });

    // ── Step 4: Health check ──────────────────────────────────────────────────
    emit({ step: 'health', status: 'running', message: 'Waiting for services to be ready…' });
    await waitForHealthy(outputPath, emit);

    // ── Step 5: Done ──────────────────────────────────────────────────────────
    await updateState({ phase: 'done' });
    emit({
      step: 'done',
      status: 'done',
      message: 'All services healthy',
      projectName: path.basename(outputPath),
      services: {
        api: 'http://localhost:8000',
        docs: 'http://localhost:8000/docs',
        db: `postgresql://postgres:postgres@localhost:5432/${spec.projectName}`,
        frontend: 'http://localhost:3000',
      },
    });

  } catch (error) {
    // Capture API container logs before rollback so we can surface the actual crash reason
    const apiLogs = getApiLogs(outputPath);
    const message = toPlainEnglish(error);
    const fullMessage = apiLogs && !apiLogs.includes('could not retrieve')
      ? `${message}\n\nAPI logs:\n${apiLogs}`
      : message;
    await updateState({
      phase: 'error',
      lastError: { phase: 'generating', message: fullMessage, timestamp: new Date().toISOString() },
    });
    emit({ step: 'error', status: 'error', message: fullMessage });
    await rollback(outputPath);
    throw error;
  }
}

// ── Pre-Docker TS validation + repair ─────────────────────────────────────────

async function repairBadGeneratedPages(
  outputPath: string,
  spec: ValidatedSpec,
  research: import('./frontend/research').FrontendResearch | undefined,
  rotator: import('../utils/key-rotator').KeyRotator | null,
  emit: EmitFn
): Promise<void> {
  const frontendDir = path.join(outputPath, 'frontend');
  const frontendSrc = path.join(frontendDir, 'src', 'pages');

  // Install deps first — tsc can't resolve types without node_modules
  try {
    execSync('npm install --prefer-offline --silent', { cwd: frontendDir, stdio: 'pipe' });
  } catch { /* ignore */ }

  function runTsc(): { ok: boolean; output: string; badFiles: Set<string> } {
    try {
      execSync('npx tsc --noEmit', { cwd: frontendDir, stdio: 'pipe' });
      return { ok: true, output: '', badFiles: new Set() };
    } catch (e) {
      const output =
        ((e as { stdout?: Buffer }).stdout?.toString() ?? '') +
        ((e as { stderr?: Buffer }).stderr?.toString() ?? '');
      const badFiles = new Set<string>();
      for (const m of output.matchAll(/src[/\\]pages[/\\]([\w.]+\.tsx)/g)) {
        badFiles.add(m[1]);
      }
      return { ok: false, output, badFiles };
    }
  }

  // First tsc pass
  let { ok, output: tscOutput, badFiles } = runTsc();
  if (ok || badFiles.size === 0) return;

  emit({ step: 'writing', status: 'running', message: `Found ${badFiles.size} page(s) with TypeScript errors — attempting LLM repair…` });

  const { generateTemplatePage, generateTemplateDashboard, generateTemplateLanding } = await import('./frontend');
  const { repairPageWithLLM } = await import('./frontend/codegen');

  // Helper: write guaranteed-valid template fallback for any page file
  function writeTemplateFallback(fileName: string): boolean {
    const m = fileName.match(/^(\w+?)(Detail)?Page\.tsx$/);
    if (!m) return false;
    const entityName = m[1];
    const isDetail = !!m[2];
    const filePath = path.join(frontendSrc, fileName);

    if (fileName === 'DashboardPage.tsx') {
      fs.writeFileSync(filePath, generateTemplateDashboard(spec), 'utf8');
      return true;
    }
    if (fileName === 'LandingPage.tsx') {
      fs.writeFileSync(filePath, generateTemplateLanding(spec, research), 'utf8');
      return true;
    }
    const entity = spec.entities.find(e => e.name === entityName);
    if (entity) {
      fs.writeFileSync(filePath, generateTemplatePage(entity, isDetail, spec, research, []), 'utf8');
      return true;
    }
    return false;
  }

  // Per-file: try LLM repair up to 2 times, then fall back to template
  for (const fileName of badFiles) {
    const filePath = path.join(frontendSrc, fileName);
    if (!fs.existsSync(filePath)) continue;

    // Extract only the errors for this specific file
    const fileErrors = tscOutput
      .split('\n')
      .filter(l => l.includes(`pages/${fileName}`) || l.includes(`pages\\${fileName}`) || (l.startsWith(' ') && !l.includes('src/')))
      .join('\n')
      .trim();

    let repaired = false;

    if (rotator) {
      for (let attempt = 1; attempt <= 2; attempt++) {
        emit({ step: 'writing', status: 'running', message: `Repairing ${fileName} with LLM (attempt ${attempt})…` });
        try {
          const currentCode = fs.readFileSync(filePath, 'utf8');
          const fixed = await repairPageWithLLM(currentCode, fileErrors, rotator);
          fs.writeFileSync(filePath, fixed, 'utf8');

          // Verify this file is now clean
          const { badFiles: stillBad } = runTsc();
          if (!stillBad.has(fileName)) {
            repaired = true;
            break;
          }
        } catch { /* LLM failed — will try again or fall back */ }
      }
    }

    if (!repaired) {
      const wrote = writeTemplateFallback(fileName);
      emit({ step: 'writing', status: 'running', message: wrote
        ? `${fileName} — LLM repair failed, using template fallback`
        : `${fileName} — could not repair (no template available)` });
    }
  }

  // Final clean sweep: after all repairs, force-replace any still-broken pages with templates
  // (catches cases where a repair "passed" locally but left other issues)
  const { badFiles: remaining } = runTsc();
  if (remaining.size > 0) {
    emit({ step: 'writing', status: 'running', message: `Clean sweep: replacing ${remaining.size} still-broken page(s) with templates…` });
    for (const fileName of remaining) {
      writeTemplateFallback(fileName);
    }
  }
}

// ── Health check ───────────────────────────────────────────────────────────────

async function waitForHealthy(outputPath: string, emit: EmitFn): Promise<void> {
  const timeout = 300_000;
  const interval = 3_000;
  const start = Date.now();

  while (Date.now() - start < timeout) {
    try {
      const output = execSync('docker compose ps --format json', {
        cwd: outputPath,
        stdio: 'pipe',
      }).toString().trim();

      if (output) {
        const lines = output.split('\n').filter(l => l.trim().startsWith('{'));
        const services = lines.map(l => {
          try { return JSON.parse(l); } catch { return null; }
        }).filter(Boolean);

        const crashed = services.find((s: Record<string, string>) => {
          const state = (s.State ?? s.status ?? '').toLowerCase();
          return state === 'exited' || state === 'dead';
        });

        if (crashed) {
          const logs = getApiLogs(outputPath);
          throw new Error(`API container crashed on startup.\n\nLogs:\n${logs}`);
        }

        const allHealthy = services.length > 0 && services.every((s: Record<string, string>) => {
          const state = (s.State ?? s.status ?? '').toLowerCase();
          const health = (s.Health ?? s.health ?? '').toLowerCase();
          return state === 'running' && (health === 'healthy' || health === '');
        });

        if (allHealthy) return;
      }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('API container crashed')) throw e;
    }

    const elapsed = Math.round((Date.now() - start) / 1000);
    emit({ step: 'health', status: 'running', message: `Waiting for services… (${elapsed}s)`, elapsed, timeout: 300 });
    await sleep(interval);
  }

  const logs = getApiLogs(outputPath);
  throw new Error(`Services didn't start within 300s.\n\nLogs:\n${logs}`);
}

function getApiLogs(outputPath: string): string {
  try {
    return execSync('docker compose logs api --tail 40 --no-color', {
      cwd: outputPath,
      stdio: 'pipe',
    }).toString().trim();
  } catch {
    return '(could not retrieve container logs)';
  }
}

// ── Rollback ───────────────────────────────────────────────────────────────────

async function rollback(outputPath: string): Promise<void> {
  try {
    execSync('docker compose down --volumes --remove-orphans', { cwd: outputPath, stdio: 'pipe' });
  } catch { /* ignore */ }

  try {
    if (fs.existsSync(outputPath)) fs.rmSync(outputPath, { recursive: true, force: true });
  } catch { /* ignore */ }

  await updateState({ phase: 'idle', pendingProject: null });
}

function sleep(ms: number): Promise<void> {
  return new Promise(resolve => setTimeout(resolve, ms));
}
