import { create } from 'zustand';

export type Phase =
  | 'idle'
  | 'parsing'
  | 'validating'
  | 'generating'
  | 'booting'
  | 'done'
  | 'error';

export type Platform = 'mac' | 'windows' | 'linux';
export type Arch = 'x64' | 'arm64';

export interface ProgressStep {
  step: string;
  status: 'running' | 'done' | 'error';
  message: string;
  logs?: string[];
  elapsed?: number;
  timeout?: number;
}

export interface SpecSummary {
  projectName: string;
  entities: Array<{ name: string; fieldCount: number }>;
  relationships: Array<{ from: string; to: string; type: string }>;
  relationshipSummary: string;
  conversationId: string;
  warnings?: string[];
}

export interface Services {
  api: string;
  docs: string;
  db: string;
  frontend?: string;
}

export type MessageRole = 'user' | 'assistant' | 'system';

export interface PlannedChange {
  id: string;
  category: string;
  label: string;
  description: string;
  isDestructive: boolean;
  destructiveTarget?: string;
  entity?: string;
  specDelta?: unknown;
}

export interface ModifyPlan {
  changes: PlannedChange[];
  clarifyingQuestions: string[];
  originalRequest: string;
}

export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  timestamp: string;
  type?: 'text' | 'spec-confirm' | 'progress' | 'success' | 'error' | 'validation-error' | 'docker-error' | 'modify-plan' | 'modify-progress' | 'modify-result' | 'modify-error' | 'research-summary' | 'frontend-edit-progress' | 'frontend-edit-done';
  spec?: SpecSummary;
  steps?: ProgressStep[];
  services?: Services;
  errors?: string[];
  warnings?: string[];
  dockerError?: 'not-running' | 'not-installed';
  pendingConversationId?: string;
  // modify
  plan?: ModifyPlan;
  modifiedFiles?: string[];
}

export interface Conversation {
  id: string;
  title: string;
  createdAt: string;
  status: 'generating' | 'ready' | 'error';
}

interface AppStore {
  // Config
  hasKey: boolean;
  setHasKey: (v: boolean) => void;
  platform: Platform | null;
  setPlatform: (p: Platform | null) => void;
  arch: Arch | null;
  setArch: (a: Arch | null) => void;

  // Conversations sidebar
  conversations: Conversation[];
  setConversations: (c: Conversation[]) => void;
  activeConversationId: string | null;
  setActiveConversationId: (id: string | null) => void;

  // Chat messages
  messages: ChatMessage[];
  addMessage: (m: ChatMessage) => void;
  clearMessages: () => void;
  removeMessagesByType: (type: ChatMessage['type']) => void;

  // Current phase
  phase: Phase;
  setPhase: (p: Phase) => void;

  // Live progress steps
  steps: ProgressStep[];
  upsertStep: (step: ProgressStep) => void;
  appendLog: (stepKey: string, log: string) => void;
  clearSteps: () => void;

  // Services (shown in success card)
  services: Services | null;
  setServices: (s: Services) => void;

  // Modify mode
  modifyMode: boolean;
  setModifyMode: (v: boolean) => void;
  frontendEditMode: boolean;
  setFrontendEditMode: (v: boolean) => void;
  activeProjectName: string | null;
  setActiveProjectName: (name: string | null) => void;

  // API exhausted pause state
  apiExhausted: { provider: string; page: string } | null;
  setApiExhausted: (v: { provider: string; page: string } | null) => void;
}

let _msgCounter = 0;
function nextId() {
  return `msg-${++_msgCounter}-${Date.now()}`;
}

export const useStore = create<AppStore>((set) => ({
  hasKey: false,
  setHasKey: (v) => set({ hasKey: v }),
  platform: null,
  setPlatform: (p) => set({ platform: p }),
  arch: null,
  setArch: (a) => set({ arch: a }),

  conversations: [],
  setConversations: (c) => set({ conversations: c }),
  activeConversationId: null,
  setActiveConversationId: (id) => set({ activeConversationId: id }),

  messages: [],
  addMessage: (m) => set((s) => ({ messages: [...s.messages, { ...m, id: m.id || nextId() }] })),
  clearMessages: () => set({ messages: [] }),
  removeMessagesByType: (type) => set((s) => ({ messages: s.messages.filter(m => m.type !== type) })),

  phase: 'idle',
  setPhase: (p) => set({ phase: p }),

  steps: [],
  upsertStep: (step) => set((s) => {
    const existing = s.steps.findIndex(st => st.step === step.step);
    if (existing >= 0) {
      const updated = [...s.steps];
      updated[existing] = { ...updated[existing], ...step };
      return { steps: updated };
    }
    return { steps: [...s.steps, step] };
  }),
  appendLog: (stepKey, logLine) => set((s) => {
    const steps = s.steps.map(st => {
      if (st.step !== stepKey) return st;
      const logs = [...(st.logs ?? []), logLine].slice(-6);
      return { ...st, logs };
    });
    return { steps };
  }),
  clearSteps: () => set({ steps: [] }),

  services: null,
  setServices: (s) => set({ services: s }),

  modifyMode: false,
  setModifyMode: (v) => set({ modifyMode: v }),
  frontendEditMode: false,
  setFrontendEditMode: (v) => set({ frontendEditMode: v }),
  activeProjectName: null,
  setActiveProjectName: (name) => set({ activeProjectName: name }),

  apiExhausted: null,
  setApiExhausted: (v) => set({ apiExhausted: v }),
}));
