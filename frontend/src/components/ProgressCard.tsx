
import { useStore, ProgressStep } from '../store';
import { LogTail } from './LogTail';

const STEP_LABELS: Record<string, string> = {
  parsing: 'Parsing description',
  validating: 'Validating structure',
  scraping: 'Researching similar apps',
  codegen: 'AI writing pages',
  researching: 'Designing pages',
  phase2: 'Configuring pages',
  landing: 'Writing landing page',
  generating: 'Assembling files',
  writing: 'Writing files',
  booting: 'Starting Docker',
  health: 'Waiting for services',
  // Modify steps
  identifying: 'Identifying files',
  rewriting: 'Rewriting files',
  verifying: 'Verifying consistency',
  migrating: 'Running migration',
  restarting: 'Restarting API',
};

// Steps that are expected to be slow — show a progress bar
const TIMED_STEPS = new Set(['health', 'booting', 'migrating', 'restarting']);

function StepRow({ step }: { step: ProgressStep }) {
  const label = STEP_LABELS[step.step] ?? step.step;
  const showBar = step.status === 'running'
    && TIMED_STEPS.has(step.step)
    && step.elapsed !== undefined
    && step.timeout !== undefined;

  const pct = showBar
    ? Math.min(100, Math.round(((step.elapsed ?? 0) / (step.timeout ?? 120)) * 100))
    : 0;

  return (
    <div className="py-1">
      <div className="flex items-center gap-2 text-sm">
        {step.status === 'done' && <span className="text-green-400 w-4">✓</span>}
        {step.status === 'running' && (
          <span className="text-indigo-400 w-4 animate-spin inline-block">⟳</span>
        )}
        {step.status === 'error' && <span className="text-red-400 w-4">✗</span>}
        <span className={
          step.status === 'done' ? 'text-gray-300' :
          step.status === 'running' ? 'text-white' :
          'text-red-400'
        }>
          {label}
        </span>
        {step.status === 'running' && step.elapsed !== undefined && (
          <span className="text-gray-600 text-xs ml-auto">{step.elapsed}s</span>
        )}
      </div>

      {/* Progress bar for slow steps */}
      {showBar && (
        <div className="mt-1.5 h-0.5 bg-white/[0.06] rounded-full overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-indigo-500 to-violet-500 rounded-full transition-all duration-1000 ease-linear"
            style={{ width: `${pct}%` }}
          />
        </div>
      )}

      {step.logs && step.logs.length > 0 && (
        <LogTail lines={step.logs} />
      )}
    </div>
  );
}

export function ProgressCard({ modifyMode = false }: { modifyMode?: boolean }) {
  const { steps } = useStore();
  const modifySteps = ['identifying', 'rewriting', 'verifying', 'migrating', 'restarting'];
  const filtered = modifyMode
    ? steps.filter(s => modifySteps.includes(s.step))
    : steps.filter(s => !modifySteps.includes(s.step));

  if (filtered.length === 0) return null;

  return (
    <div className={modifyMode ? '' : 'my-2 px-4 py-3 glass border border-white/[0.07] rounded-xl'}>
      {filtered.map(step => (
        <StepRow key={step.step} step={step} />
      ))}
    </div>
  );
}
