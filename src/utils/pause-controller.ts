export interface ResumeChoice {
  continueWithTemplates: boolean;
  newKey?: string;
  provider?: string;
}

type RawEmitFn = (step: string, message: string, extra?: Record<string, unknown>) => void;

interface PauseState {
  resolve: ((choice: ResumeChoice) => void) | null;
  timer: ReturnType<typeof setTimeout> | null;
}

const state: PauseState = { resolve: null, timer: null };

const TIMEOUT_MS = 2 * 60 * 1000; // 2 minutes

export function isWaiting(): boolean {
  return state.resolve !== null;
}

export function pauseForApiKey(
  rawEmit: RawEmitFn,
  provider: string,
  page: string
): Promise<ResumeChoice> {
  // If already paused, queue behind the existing pause
  if (state.resolve) {
    return new Promise(resolve => {
      const orig = state.resolve!;
      state.resolve = (choice) => { orig(choice); resolve(choice); };
    });
  }

  return new Promise(resolve => {
    state.resolve = (choice) => {
      state.resolve = null;
      if (state.timer) { clearTimeout(state.timer); state.timer = null; }
      resolve(choice);
    };

    // Tell the UI we're paused
    rawEmit('api-exhausted', `${provider} quota exhausted while generating ${page}`, { provider, page });

    // Auto-resume after 2 minutes if no user response
    state.timer = setTimeout(() => {
      if (state.resolve) {
        rawEmit('api-exhausted', 'No response in 2 minutes — continuing with templates', { provider, page, timedOut: true });
        state.resolve({ continueWithTemplates: true });
      }
    }, TIMEOUT_MS);
  });
}

export function resumeGeneration(choice: ResumeChoice): boolean {
  if (!state.resolve) return false;
  state.resolve(choice);
  return true;
}
