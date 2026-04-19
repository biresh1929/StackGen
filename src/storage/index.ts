import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

export const STACKGEN_DIR = path.join(os.homedir(), '.stackgen');
export const PROJECTS_DIR = path.join(STACKGEN_DIR, 'projects');

const CONFIG_PATH = path.join(STACKGEN_DIR, 'config.json');
const STATE_PATH = path.join(STACKGEN_DIR, 'state.json');
const HISTORY_PATH = path.join(STACKGEN_DIR, 'history.json');

const DEFAULT_STATE = {
  phase: 'idle',
  pendingProject: null,
  lastError: null
};

const DEFAULT_HISTORY = {
  conversations: []
};

export async function initStorage(): Promise<void> {
  await fs.mkdir(STACKGEN_DIR, { recursive: true });
  await fs.mkdir(PROJECTS_DIR, { recursive: true });

  // Create files only if they don't exist
  await createIfMissing(CONFIG_PATH, {});
  await createIfMissing(STATE_PATH, DEFAULT_STATE);
  await createIfMissing(HISTORY_PATH, DEFAULT_HISTORY);
}

async function createIfMissing(filePath: string, defaultContent: object): Promise<void> {
  try {
    await fs.access(filePath);
  } catch {
    await fs.writeFile(filePath, JSON.stringify(defaultContent, null, 2), 'utf8');
  }
}
