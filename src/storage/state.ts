import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

export type Phase =
  | 'idle'
  | 'parsing'
  | 'validating'
  | 'generating'
  | 'booting'
  | 'done'
  | 'error';

export interface PendingProject {
  conversationId: string;
  description: string;
  rawSpec?: unknown;
  validatedSpec?: unknown;
  outputPath?: string;
}

export interface LastError {
  phase: string;
  message: string;
  timestamp: string;
}

export interface AppState {
  phase: Phase;
  pendingProject: PendingProject | null;
  lastError: LastError | null;
}

const STATE_PATH = path.join(os.homedir(), '.stackgen', 'state.json');

const DEFAULT_STATE: AppState = {
  phase: 'idle',
  pendingProject: null,
  lastError: null
};

export async function readState(): Promise<AppState> {
  try {
    const raw = await fs.readFile(STATE_PATH, 'utf8');
    return { ...DEFAULT_STATE, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_STATE };
  }
}

export async function writeState(state: AppState): Promise<void> {
  await fs.writeFile(STATE_PATH, JSON.stringify(state, null, 2), 'utf8');
}

export async function updateState(partial: Partial<AppState>): Promise<void> {
  const current = await readState();
  await writeState({ ...current, ...partial });
}
