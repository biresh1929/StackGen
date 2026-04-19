const BASE = '';

export async function getConfig(): Promise<{
  hasKey: boolean;
  hasPlatform: boolean;
  platform: string | null;
  arch: string | null;
  maskedKey?: string | null;
  maskedKey2?: string | null;
  maskedGeminiKey?: string | null;
  maskedGeminiKey2?: string | null;
}> {
  const res = await fetch(`${BASE}/api/config`);
  return res.json();
}

export async function getApiKey(): Promise<{ key: string | null }> {
  const res = await fetch(`${BASE}/api/config/key`);
  return res.json();
}

export async function getApiKey2(): Promise<{ key: string | null }> {
  const res = await fetch(`${BASE}/api/config/key2`);
  return res.json();
}

export async function getGeminiKey(): Promise<{ key: string | null }> {
  const res = await fetch(`${BASE}/api/config/gemini-key`);
  return res.json();
}

export async function getGeminiKey2(): Promise<{ key: string | null }> {
  const res = await fetch(`${BASE}/api/config/gemini-key2`);
  return res.json();
}

export async function saveConfig(payload: {
  groqApiKey?: string;
  groqApiKey2?: string | null;
  geminiApiKey?: string | null;
  geminiApiKey2?: string | null;
  platform?: string;
  arch?: string;
}): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`${BASE}/api/config`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  return res.json();
}

export async function getStorageInfo(): Promise<{
  ok: boolean;
  projects?: Array<{
    name: string;
    status: string;
    createdAt: string;
    outputPath: string;
    folderExists: boolean;
    folderSizeMb: number;
    imageSizeMb: number;
    totalSizeMb: number;
  }>;
  error?: string;
}> {
  const res = await fetch(`${BASE}/api/system/storage`);
  return res.json();
}

export async function deleteProject(name: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`${BASE}/api/system/storage/${encodeURIComponent(name)}`, { method: 'DELETE' });
  return res.json();
}

export async function getSystemInfo(): Promise<{
  platform: 'mac' | 'windows' | 'linux';
  arch: 'x64' | 'arm64';
}> {
  const res = await fetch(`${BASE}/api/system/info`);
  return res.json();
}

export async function getDockerStatus(): Promise<{
  installed: boolean;
  running: boolean;
}> {
  const res = await fetch(`${BASE}/api/docker/status`);
  return res.json();
}

export async function releasePort(): Promise<{ ok: boolean; stopped?: number; message?: string; error?: string }> {
  const res = await fetch(`${BASE}/api/docker/release-port`, { method: 'POST' });
  return res.json();
}

export async function launchDocker(): Promise<{ ok: boolean; message: string }> {
  const res = await fetch(`${BASE}/api/docker/launch`, { method: 'POST' });
  return res.json();
}

export async function getDockerInstallUrl(): Promise<{
  downloadUrl: string;
  youtubeSearch: string;
  platform: string;
  arch: string;
}> {
  const res = await fetch(`${BASE}/api/docker/install-url`);
  return res.json();
}

export async function sendChat(message: string, conversationId?: string) {
  const res = await fetch(`${BASE}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, conversationId })
  });
  return res.json();
}

export async function startGenerate(conversationId: string, projectName?: string, colorSchemeName?: string) {
  const res = await fetch(`${BASE}/api/generate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      conversationId,
      ...(projectName ? { projectName } : {}),
      ...(colorSchemeName ? { colorSchemeName } : {}),
    })
  });
  return res.json();
}

export async function requestFrontendEdit(projectName: string, request: string) {
  const res = await fetch(`${BASE}/api/frontend-edit/${encodeURIComponent(projectName)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request }),
  });
  return res.json();
}

export async function getHistory() {
  const res = await fetch(`${BASE}/api/history`);
  return res.json();
}

export async function getConversationById(id: string): Promise<{
  id: string;
  title: string;
  createdAt: string;
  status: string;
  projectPath?: string;
  messages: Array<{
    role: string; content: string; timestamp: string; type?: string;
    spec?: import('../store').ChatMessage['spec'];
    services?: import('../store').ChatMessage['services'];
    modifiedFiles?: string[];
    errors?: string[];
  }>;
} | null> {
  const res = await fetch(`${BASE}/api/history/${id}`);
  if (!res.ok) return null;
  return res.json();
}

export async function getProject(name: string) {
  const res = await fetch(`${BASE}/api/projects/${encodeURIComponent(name)}`);
  if (!res.ok) return null;
  return res.json();
}

export async function stopProject(name: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`${BASE}/api/projects/${encodeURIComponent(name)}/stop`, { method: 'POST' });
  return res.json();
}

export async function seedProject(name: string): Promise<{ ok: boolean; output?: string; error?: string }> {
  const res = await fetch(`${BASE}/api/projects/${encodeURIComponent(name)}/seed`, { method: 'POST' });
  return res.json();
}

export async function queryProject(name: string, sql: string): Promise<{
  columns: string[];
  rows: string[][];
  sql?: string;
  error?: string;
}> {
  const res = await fetch(`${BASE}/api/projects/${encodeURIComponent(name)}/query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sql })
  });
  const data = await res.json();
  if (!data.ok) return { columns: [], rows: [], error: data.error };
  return { columns: data.columns, rows: data.rows, sql: data.sql };
}

export async function planModification(name: string, request: string): Promise<{
  ok: boolean;
  plan?: import('../store').ModifyPlan;
  error?: string;
}> {
  const res = await fetch(`${BASE}/api/modify/${encodeURIComponent(name)}/plan`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ request })
  });
  return res.json();
}

export async function applyModification(name: string, plan: import('../store').ModifyPlan): Promise<{
  ok: boolean;
  error?: string;
}> {
  const res = await fetch(`${BASE}/api/modify/${encodeURIComponent(name)}/apply`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ plan })
  });
  return res.json();
}

export async function refineSpec(
  modificationRequest: string,
  conversationId: string
): Promise<{ ok: boolean; spec?: import('../store').SpecSummary; conversationId?: string; warnings?: string[]; error?: string; validationErrors?: string[] }> {
  const res = await fetch(`${BASE}/api/chat/refine`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ modificationRequest, conversationId })
  });
  return res.json();
}

export async function discussSpec(
  question: string,
  conversationId: string,
  history: Array<{ role: string; content: string }>
): Promise<{ ok: boolean; answer?: string; error?: string }> {
  const res = await fetch(`${BASE}/api/chat/discuss`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question, conversationId, history })
  });
  return res.json();
}

export async function deleteConversation(id: string): Promise<{ ok: boolean; error?: string }> {
  const res = await fetch(`${BASE}/api/history/${encodeURIComponent(id)}`, { method: 'DELETE' });
  return res.json();
}

export async function nlQueryProject(name: string, question: string): Promise<{
  columns: string[];
  rows: string[][];
  sql?: string;
  error?: string;
}> {
  const res = await fetch(`${BASE}/api/projects/${encodeURIComponent(name)}/nl-query`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ question })
  });
  const data = await res.json();
  if (!data.ok) return { columns: [], rows: [], error: data.error, sql: data.sql };
  return { columns: data.columns, rows: data.rows, sql: data.sql };
}
