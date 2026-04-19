import { useState } from 'react';
import { useStore } from '../store';
import { wsSend } from '../api/ws';

export default function ApiExhaustedDialog() {
  const { apiExhausted, setApiExhausted } = useStore();
  const [newKey, setNewKey] = useState('');
  const [provider, setProvider] = useState<'groq' | 'gemini'>('groq');
  const [showKeyInput, setShowKeyInput] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  if (!apiExhausted) return null;

  const handleContinue = () => {
    wsSend({ type: 'resume', continueWithTemplates: true });
    setApiExhausted(null);
    setShowKeyInput(false);
    setNewKey('');
  };

  const handleSubmitKey = () => {
    const trimmed = newKey.trim();
    if (!trimmed) return;
    setSubmitting(true);
    wsSend({ type: 'resume', continueWithTemplates: false, newKey: trimmed, provider });
    setApiExhausted(null);
    setShowKeyInput(false);
    setNewKey('');
    setSubmitting(false);
  };

  const providerColor = apiExhausted.provider.toLowerCase().includes('gemini')
    ? 'text-blue-400'
    : 'text-orange-400';

  return (
    <div className="fixed inset-0 z-[9999] flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />

      {/* Dialog */}
      <div className="relative w-full max-w-md rounded-2xl border border-white/[0.12] bg-[#0f1117] shadow-2xl overflow-hidden">

        {/* Warning header */}
        <div className="flex items-center gap-3 px-6 py-4 border-b border-white/[0.08] bg-amber-500/[0.06]">
          <div className="flex-shrink-0 w-8 h-8 rounded-full bg-amber-500/20 flex items-center justify-center">
            <svg viewBox="0 0 24 24" className="w-4 h-4 text-amber-400" fill="none">
              <path d="M12 9v4m0 4h.01M10.29 3.86L1.82 18a2 2 0 001.71 3h16.94a2 2 0 001.71-3L13.71 3.86a2 2 0 00-3.42 0z"
                stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/>
            </svg>
          </div>
          <div>
            <h2 className="text-sm font-semibold text-white">API Quota Exhausted</h2>
            <p className="text-xs text-white/50 mt-0.5">
              <span className={providerColor}>{apiExhausted.provider}</span>
              {' '}rate limit hit while generating{' '}
              <span className="text-white/70">{apiExhausted.page}</span>
            </p>
          </div>
        </div>

        {/* Body */}
        <div className="px-6 py-5">
          {!showKeyInput ? (
            <>
              <p className="text-sm text-white/60 mb-5">
                All API keys for <span className={`font-medium ${providerColor}`}>{apiExhausted.provider}</span> are
                exhausted. Remaining pages will use template fallbacks — or you can paste a fresh key and
                generation will resume from where it paused.
              </p>
              <p className="text-xs text-white/30 mb-5">
                Auto-continuing with templates in 2 minutes if no action taken.
              </p>
              <div className="flex gap-3">
                <button
                  onClick={handleContinue}
                  className="flex-1 h-9 rounded-lg border border-white/[0.1] bg-white/[0.04] text-sm text-white/70 hover:bg-white/[0.08] hover:text-white transition-colors"
                >
                  Continue with templates
                </button>
                <button
                  onClick={() => setShowKeyInput(true)}
                  className="flex-1 h-9 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary/90 transition-colors"
                >
                  Paste a new API key
                </button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm text-white/60 mb-4">
                Paste a fresh API key to resume generation. The key will be added to your config.
              </p>

              {/* Provider toggle */}
              <div className="flex rounded-lg border border-white/[0.1] overflow-hidden mb-3">
                {(['groq', 'gemini'] as const).map(p => (
                  <button
                    key={p}
                    onClick={() => setProvider(p)}
                    className={`flex-1 py-1.5 text-xs font-medium transition-colors ${
                      provider === p
                        ? 'bg-white/[0.1] text-white'
                        : 'text-white/40 hover:text-white/70'
                    }`}
                  >
                    {p === 'groq' ? 'Groq (gsk_…)' : 'Gemini (AIza…)'}
                  </button>
                ))}
              </div>

              <input
                autoFocus
                type="password"
                value={newKey}
                onChange={e => setNewKey(e.target.value)}
                onKeyDown={e => e.key === 'Enter' && handleSubmitKey()}
                placeholder={provider === 'groq' ? 'gsk_…' : 'AIza…'}
                className="w-full h-10 rounded-lg border border-white/[0.1] bg-white/[0.04] px-3 text-sm font-mono text-white placeholder-white/20 focus:outline-none focus:border-primary/60 focus:ring-1 focus:ring-primary/30 mb-4"
              />

              <div className="flex gap-3">
                <button
                  onClick={() => setShowKeyInput(false)}
                  className="flex-1 h-9 rounded-lg border border-white/[0.1] bg-white/[0.04] text-sm text-white/50 hover:text-white transition-colors"
                >
                  Back
                </button>
                <button
                  onClick={handleSubmitKey}
                  disabled={!newKey.trim() || submitting}
                  className="flex-1 h-9 rounded-lg bg-primary text-white text-sm font-medium hover:bg-primary/90 disabled:opacity-40 transition-colors"
                >
                  Resume generation
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
