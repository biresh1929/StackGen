import { spawn } from 'child_process';

export function openBrowser(url: string): void {
  const platform = process.platform;
  if (platform !== 'darwin' && platform !== 'linux') return;
  const cmd = platform === 'darwin' ? 'open' : 'xdg-open';
  spawn(cmd, [url], { detached: true, stdio: 'ignore' }).unref();
}
