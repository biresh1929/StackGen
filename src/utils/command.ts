import { spawn } from 'child_process';
import type { EmitFn } from '../server/websocket';

export { EmitFn };

export function runCommand(cmd: string, cwd: string, emit: EmitFn): Promise<void> {
  return new Promise((resolve, reject) => {
    const parts = cmd.split(' ');
    const executable = parts[0];
    const args = parts.slice(1);

    const proc = spawn(executable, args, { cwd, stdio: 'pipe', shell: false });
    const outputLines: string[] = [];

    proc.stdout.on('data', (data: Buffer) => {
      const lines = data.toString().split('\n').filter(l => l.trim());
      for (const line of lines) {
        outputLines.push(line);
        emit({ step: 'booting', status: 'log', message: line });
      }
    });

    proc.stderr.on('data', (data: Buffer) => {
      const lines = data.toString().split('\n').filter(l => l.trim());
      for (const line of lines) {
        outputLines.push(line);
        emit({ step: 'booting', status: 'log', message: line });
      }
    });

    proc.on('close', (code) => {
      if (code === 0) {
        resolve();
      } else {
        const output = outputLines.join('\n');
        reject(new Error(`Command "${cmd}" exited with code ${code}\n${output}`));
      }
    });

    proc.on('error', (err) => {
      reject(err);
    });
  });
}
