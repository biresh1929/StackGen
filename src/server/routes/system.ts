import { Router, Request, Response } from 'express';
import * as os from 'os';
import * as fs from 'fs/promises';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { PROJECTS_DIR } from '../../storage/index';
import { readProject } from '../../storage/projects';
import { log } from '../../utils/logger';
import type { Platform, Arch } from '../../storage/config';

const router = Router();

function detectPlatform(): Platform {
  switch (process.platform) {
    case 'darwin': return 'mac';
    case 'win32':  return 'windows';
    default:       return 'linux';
  }
}

function detectArch(): Arch {
  const a = process.arch;
  if (a === 'arm64') return 'arm64';
  return 'x64';
}

// GET /api/system/info — auto-detect platform + arch from the server process
router.get('/info', (_req: Request, res: Response) => {
  res.json({
    platform: detectPlatform(),
    arch: detectArch(),
    hostname: os.hostname()
  });
});

// GET /api/system/storage — list all projects with disk usage
router.get('/storage', async (_req: Request, res: Response) => {
  try {
    const files = await fs.readdir(PROJECTS_DIR);
    const projectFiles = files.filter(f => f.endsWith('.json'));

    const projects = await Promise.all(projectFiles.map(async (file) => {
      const name = file.replace('.json', '');
      const project = await readProject(name);
      if (!project) return null;

      // Check if output folder still exists
      let folderExists = false;
      let folderSizeMb = 0;
      try {
        await fs.access(project.outputPath);
        folderExists = true;
        folderSizeMb = await getFolderSizeMb(project.outputPath);
      } catch { /* folder deleted */ }

      // Check if docker image exists
      let imageSizeMb = 0;
      const imageResult = spawnSync(
        'docker', ['image', 'inspect', `${name}-api`, '--format', '{{.Size}}'],
        { stdio: 'pipe', timeout: 5000 }
      );
      if (imageResult.status === 0) {
        const bytes = parseInt(imageResult.stdout?.toString().trim() ?? '0', 10);
        imageSizeMb = Math.round(bytes / 1024 / 1024);
      }

      return {
        name,
        status: project.status,
        createdAt: project.createdAt,
        outputPath: project.outputPath,
        folderExists,
        folderSizeMb,
        imageSizeMb,
        totalSizeMb: folderSizeMb + imageSizeMb
      };
    }));

    res.json({ ok: true, projects: projects.filter(Boolean) });
  } catch (err) {
    res.json({ ok: false, error: String(err) });
  }
});

// DELETE /api/system/storage/:name — remove project containers, images, folder, record
router.delete('/storage/:name', async (req: Request, res: Response) => {
  const name = req.params.name;
  const project = await readProject(name);
  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

  log.info(`Cleaning up project: ${name}`);

  // 1. Stop and remove containers + volumes
  if (project.outputPath) {
    spawnSync('docker', ['compose', 'down', '--volumes', '--remove-orphans'],
      { cwd: project.outputPath, stdio: 'pipe', timeout: 30_000 });
  }

  // 2. Remove the Docker image
  spawnSync('docker', ['image', 'rm', '-f', `${name}-api`],
    { stdio: 'pipe', timeout: 15_000 });

  // 3. Delete the output folder
  try {
    if (project.outputPath) {
      await fs.rm(project.outputPath, { recursive: true, force: true });
    }
  } catch { /* ignore */ }

  // 4. Remove the project record
  try {
    await fs.unlink(path.join(PROJECTS_DIR, `${name}.json`));
  } catch { /* ignore */ }

  log.info(`Cleaned up: ${name}`);
  res.json({ ok: true });
});

async function getFolderSizeMb(dir: string): Promise<number> {
  let total = 0;
  async function walk(d: string) {
    let entries;
    try { entries = await fs.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) {
        await walk(full);
      } else {
        try {
          const stat = await fs.stat(full);
          total += stat.size;
        } catch { /* ignore */ }
      }
    }
  }
  await walk(dir);
  return Math.round(total / 1024 / 1024);
}

export default router;
