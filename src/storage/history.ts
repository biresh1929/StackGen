import * as fs from 'fs/promises';
import * as path from 'path';
import * as os from 'os';

export interface Message {
  role: 'user' | 'assistant' | 'system';
  content: string;
  timestamp: string;
  // Rich type data — optional, for non-plain-text messages
  type?: string;
  spec?: {
    projectName: string;
    entities: Array<{ name: string; fieldCount: number }>;
    relationships: unknown[];
    relationshipSummary: string;
    conversationId: string;
    warnings?: string[];
  };
  services?: {
    api: string;
    docs: string;
    db: string;
    frontend?: string;
  };
  modifiedFiles?: string[];
  errors?: string[];
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  status: 'generating' | 'ready' | 'error';
  projectPath?: string;
  messages: Message[];
}

export interface History {
  conversations: Conversation[];
}

const HISTORY_PATH = path.join(os.homedir(), '.stackgen', 'history.json');

export async function readHistory(): Promise<History> {
  try {
    const raw = await fs.readFile(HISTORY_PATH, 'utf8');
    return JSON.parse(raw) as History;
  } catch {
    return { conversations: [] };
  }
}

export async function addConversation(conv: Conversation): Promise<void> {
  const history = await readHistory();
  history.conversations.unshift(conv);
  await fs.writeFile(HISTORY_PATH, JSON.stringify(history, null, 2), 'utf8');
}

export async function updateConversation(id: string, partial: Partial<Conversation>): Promise<void> {
  const history = await readHistory();
  const idx = history.conversations.findIndex(c => c.id === id);
  if (idx === -1) return;
  history.conversations[idx] = { ...history.conversations[idx], ...partial };
  await fs.writeFile(HISTORY_PATH, JSON.stringify(history, null, 2), 'utf8');
}

export async function appendMessageToConversation(id: string, message: Message): Promise<void> {
  const history = await readHistory();
  const idx = history.conversations.findIndex(c => c.id === id);
  if (idx === -1) return;
  history.conversations[idx].messages.push(message);
  await fs.writeFile(HISTORY_PATH, JSON.stringify(history, null, 2), 'utf8');
}
