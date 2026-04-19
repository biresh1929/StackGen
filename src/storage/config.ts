import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

export type Platform = 'mac' | 'windows' | 'linux';
export type Arch = 'x64' | 'arm64';

export interface Config {
  groqApiKey: string;
  groqApiKey2?: string;
  geminiApiKey?: string;
  geminiApiKey2?: string;
  defaultMode: string;
  platform?: Platform;
  arch?: Arch;
}

const CONFIG_PATH = path.join(os.homedir(), '.stackgen', 'config.json');

export async function readConfig(): Promise<Config | null> {
  try {
    const raw = await fs.readFile(CONFIG_PATH, 'utf8');
    const data = JSON.parse(raw);
    if (!data.groqApiKey) return null;
    return data as Config;
  } catch {
    return null;
  }
}

export async function writeConfig(config: Partial<Config>): Promise<void> {
  let existing: Partial<Config> = {};
  try {
    const raw = await fs.readFile(CONFIG_PATH, 'utf8');
    existing = JSON.parse(raw);
  } catch {
    // file doesn't exist yet — start fresh
  }
  await fs.writeFile(CONFIG_PATH, JSON.stringify({ ...existing, ...config }, null, 2), 'utf8');
}
