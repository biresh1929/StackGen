import { Router, Request, Response } from 'express';
import { execSync, spawn, spawnSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { readConfig } from '../../storage/config';
import { log } from '../../utils/logger';

const router = Router();

// ── Docker status ─────────────────────────────────────────────────────────────

function checkInstalled(): boolean {
  try {
    execSync('docker --version', { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

function checkRunning(): boolean {
  try {
    execSync('docker ps', { stdio: 'pipe' });
    return true;
  } catch {
    return false;
  }
}

// GET /api/docker/status — no-cache so polls always get fresh data
router.get('/status', (_req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  const installed = checkInstalled();
  const running = installed ? checkRunning() : false;
  log.docker(`Status check — installed:${installed} running:${running}`);
  res.json({ installed, running });
});

// ── Docker launch ─────────────────────────────────────────────────────────────

// POST /api/docker/launch
router.post('/launch', async (_req: Request, res: Response) => {
  const config = await readConfig();
  const platform = config?.platform ?? detectPlatformFallback();

  log.docker(`Launching Docker Desktop for platform: ${platform}`);
  try {
    switch (platform) {
      case 'mac':
        spawn('open', ['-a', 'Docker'], { detached: true, stdio: 'ignore' }).unref();
        break;

      case 'windows':
        launchDockerWindows();
        break;

      case 'linux':
        launchDockerLinux();
        break;
    }

    log.docker('Launch command sent — polling will start');
    res.json({ ok: true, message: 'Docker Desktop is starting...' });
  } catch (err) {
    log.error(`Failed to launch Docker: ${err}`);
    res.json({ ok: false, message: String(err) });
  }
});

// ── Windows launcher ──────────────────────────────────────────────────────────

function findDockerDesktopExe(): string | null {
  const candidates = [
    // Standard install location
    path.join(process.env['PROGRAMFILES'] ?? 'C:\\Program Files', 'Docker', 'Docker', 'Docker Desktop.exe'),
    // x86 on 64-bit
    path.join(process.env['PROGRAMFILES(X86)'] ?? 'C:\\Program Files (x86)', 'Docker', 'Docker', 'Docker Desktop.exe'),
    // Per-user install (some versions)
    path.join(process.env['LOCALAPPDATA'] ?? '', 'Docker', 'Docker Desktop.exe'),
    path.join(process.env['APPDATA'] ?? '', 'Docker Desktop', 'Docker Desktop.exe'),
    // Fallback hardcoded
    'C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe',
  ];

  for (const p of candidates) {
    if (p && fs.existsSync(p)) {
      log.docker(`Found Docker Desktop at: ${p}`);
      return p;
    }
  }
  return null;
}

function launchDockerWindows(): void {
  const exePath = findDockerDesktopExe();

  if (exePath) {
    // Spawn directly — no shell, no PowerShell overhead
    const proc = spawn(exePath, [], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,   // allow Docker Desktop window to appear
    });
    proc.unref();

    // If immediate error (e.g. access denied), try with elevation
    proc.on('error', (err) => {
      log.warn(`Direct spawn failed (${err.message}), retrying with elevation`);
      launchDockerWindowsElevated(exePath);
    });
  } else {
    // Exe not found — try PowerShell fallbacks
    log.warn('Docker Desktop.exe not found at standard paths — trying PowerShell');
    launchDockerWindowsViaPowerShell();
  }
}

function launchDockerWindowsElevated(exePath: string): void {
  // -Verb RunAs triggers the Windows UAC prompt ("Do you want to allow...")
  log.docker('Requesting elevation via UAC for Docker Desktop');
  spawn(
    'powershell',
    ['-NoProfile', '-Command', `Start-Process -FilePath "${exePath}" -Verb RunAs`],
    { detached: true, stdio: 'ignore', shell: false }
  ).unref();
}

function launchDockerWindowsViaPowerShell(): void {
  // Last resort: try common PowerShell approaches in order
  const attempts = [
    // By registered app name in App Paths registry
    `Start-Process -FilePath "Docker Desktop"`,
    // Via explorer (finds from Start Menu)
    `Start-Process explorer.exe 'shell:AppsFolder\\Docker.DockerDesktop'`,
    // Direct path attempt even though we couldn't find it via existsSync
    `Start-Process "C:\\Program Files\\Docker\\Docker\\Docker Desktop.exe"`,
  ];

  for (const cmd of attempts) {
    const result = spawnSync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-Command', cmd],
      { stdio: 'pipe', timeout: 5000 }
    );
    if (result.status === 0) {
      log.docker(`PowerShell launch succeeded: ${cmd}`);
      return;
    }
    log.warn(`PowerShell attempt failed (exit ${result.status}): ${cmd}`);
  }

  log.error('All Windows Docker launch methods exhausted');
}

// ── Linux launcher ────────────────────────────────────────────────────────────

function launchDockerLinux(): void {
  // Try pkexec first — shows native GUI password dialog, no terminal needed
  try {
    execSync('which pkexec', { stdio: 'pipe' });
    spawn('pkexec', ['systemctl', 'start', 'docker'], {
      detached: true,
      stdio: 'ignore'
    }).unref();
    log.docker('Linux: launched via pkexec (GUI password dialog)');
    return;
  } catch {
    // pkexec not available
  }

  // Open a terminal with the sudo command pre-typed
  const cmd = 'sudo systemctl start docker';
  const terminals: [string, string[]][] = [
    ['gnome-terminal', ['--', 'bash', '-c', `${cmd}; echo "Done — press Enter to close"; read`]],
    ['xterm', ['-e', `bash -c '${cmd}; echo Done; read'`]],
    ['konsole', ['--noclose', '-e', `bash -c '${cmd}'`]],
    ['x-terminal-emulator', ['-e', `bash -c '${cmd}; read'`]],
  ];

  for (const [bin, args] of terminals) {
    try {
      execSync(`which ${bin}`, { stdio: 'pipe' });
      spawn(bin, args, { detached: true, stdio: 'ignore' }).unref();
      log.docker(`Linux: launched terminal emulator ${bin}`);
      return;
    } catch {
      continue;
    }
  }

  log.error('Linux: no terminal emulator found for Docker launch');
}

// POST /api/docker/release-port — stop any container holding port 8000
router.post('/release-port', (_req: Request, res: Response) => {
  try {
    const result = spawnSync(
      'docker', ['ps', '--format', '{{.ID}}', '--filter', 'publish=8000'],
      { stdio: 'pipe', timeout: 10_000 }
    );
    const ids = (result.stdout?.toString() ?? '').trim().split('\n').filter(Boolean);

    if (ids.length === 0) {
      res.json({ ok: true, stopped: 0, message: 'No containers were using port 8000' });
      return;
    }

    for (const id of ids) {
      spawnSync('docker', ['stop', id], { stdio: 'pipe', timeout: 15_000 });
    }

    log.info(`Released port 8000 — stopped ${ids.length} container(s)`);
    res.json({ ok: true, stopped: ids.length, message: `Stopped ${ids.length} container(s)` });
  } catch (err) {
    res.json({ ok: false, error: String(err) });
  }
});

// ── Download URL helper ───────────────────────────────────────────────────────

router.get('/install-url', async (_req: Request, res: Response) => {
  const config = await readConfig();
  const platform = config?.platform ?? detectPlatformFallback();
  const arch = config?.arch ?? 'x64';

  let downloadUrl: string;
  let youtubeSearch: string;

  switch (platform) {
    case 'mac':
      downloadUrl = arch === 'arm64'
        ? 'https://desktop.docker.com/mac/main/arm64/Docker.dmg'
        : 'https://desktop.docker.com/mac/main/amd64/Docker.dmg';
      youtubeSearch = 'https://www.youtube.com/results?search_query=install+docker+desktop+mac+' + arch;
      break;

    case 'windows':
      downloadUrl = 'https://desktop.docker.com/win/main/amd64/Docker%20Desktop%20Installer.exe';
      youtubeSearch = 'https://www.youtube.com/results?search_query=install+docker+desktop+windows+step+by+step';
      break;

    case 'linux':
    default:
      downloadUrl = 'https://docs.docker.com/desktop/install/linux-install/';
      youtubeSearch = 'https://www.youtube.com/results?search_query=install+docker+desktop+linux+ubuntu';
      break;
  }

  res.json({ downloadUrl, youtubeSearch, platform, arch });
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function detectPlatformFallback(): 'mac' | 'windows' | 'linux' {
  switch (process.platform) {
    case 'darwin': return 'mac';
    case 'win32':  return 'windows';
    default:       return 'linux';
  }
}

export default router;
