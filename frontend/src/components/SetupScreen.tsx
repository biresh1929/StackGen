import { useState } from 'react';
import { saveConfig, getSystemInfo } from '../api/client';
import { useStore } from '../store';
import type { Platform, Arch } from '../store';

type Step = 'api-key' | 'platform' | 'arch';

function stepIndex(s: Step): number {
  return ['api-key', 'platform', 'arch'].indexOf(s);
}

export function SetupScreen() {
  const { setHasKey, setPlatform, setArch } = useStore();
  const [step, setStep] = useState<Step>('api-key');
  const [key, setKey] = useState('');
  const [key2, setKey2] = useState('');
  const [geminiKey, setGeminiKey] = useState('');
  const [geminiKey2, setGeminiKey2] = useState('');
  const [keyError, setKeyError] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [selectedPlatform, setSelectedPlatform] = useState<Platform | null>(null);
  const [detectingPlatform, setDetectingPlatform] = useState(false);
  const [selectedArch, setSelectedArch] = useState<Arch | null>(null);
  const [detectingArch, setDetectingArch] = useState(false);

  // ── Step 1 ────────────────────────────────────────────────────────────────

  const handleSaveKey = async () => {
    if (!key.startsWith('gsk_')) { setKeyError('Groq key must start with gsk_'); return; }
    if (key2 && !key2.startsWith('gsk_')) { setKeyError('Second Groq key must start with gsk_'); return; }
    if (geminiKey && !geminiKey.startsWith('AIza')) { setKeyError('Gemini key must start with AIza'); return; }
    if (geminiKey2 && !geminiKey2.startsWith('AIza')) { setKeyError('Second Gemini key must start with AIza'); return; }
    setSavingKey(true);
    setKeyError('');
    const result = await saveConfig({
      groqApiKey: key,
      groqApiKey2: key2 || null,
      geminiApiKey: geminiKey || null,
      geminiApiKey2: geminiKey2 || null,
    });
    setSavingKey(false);
    if (result.ok) setStep('platform');
    else setKeyError(result.error ?? 'Failed to save key');
  };

  // ── Step 2 ────────────────────────────────────────────────────────────────

  const handleDetectPlatform = async () => {
    setDetectingPlatform(true);
    try {
      const info = await getSystemInfo();
      setSelectedPlatform(info.platform);
      setSelectedArch(info.arch);
    } catch { /* ignore */ }
    setDetectingPlatform(false);
  };

  const handleConfirmPlatform = async () => {
    if (!selectedPlatform) return;
    await saveConfig({ platform: selectedPlatform });
    setPlatform(selectedPlatform);
    if (selectedPlatform === 'mac') {
      setStep('arch');
    } else {
      await saveConfig({ arch: 'x64' });
      setArch('x64');
      setHasKey(true);
    }
  };

  // ── Step 3 (Mac only) ─────────────────────────────────────────────────────

  const handleDetectArch = async () => {
    setDetectingArch(true);
    try {
      const info = await getSystemInfo();
      setSelectedArch(info.arch);
    } catch { /* ignore */ }
    setDetectingArch(false);
  };

  const handleConfirmArch = async () => {
    const arch = selectedArch ?? 'x64';
    await saveConfig({ arch });
    setArch(arch);
    setHasKey(true);
  };

  const allSteps: Step[] = ['api-key', 'platform', 'arch'];

  return (
    <div className="flex-1 flex items-center justify-center">
      <div className="w-full max-w-md px-4">

        {/* Brand */}
        <div className="text-center mb-8">
          <span className="text-3xl font-bold gradient-text tracking-tight">StackGen</span>
          <p className="text-white/25 text-xs mt-1 tracking-widest uppercase">Backend Generator</p>
        </div>

        {/* Progress dots */}
        <div className="flex justify-center gap-2 mb-6">
          {allSteps.map((s, i) => (
            <div
              key={s}
              className={`h-1 rounded-full transition-all duration-300 ${
                step === s ? 'w-6 bg-indigo-400'
                : stepIndex(step) > i ? 'w-4 bg-indigo-600/60'
                : 'w-4 bg-white/10'
              }`}
            />
          ))}
        </div>

        {/* Card */}
        <div className="glass border border-white/[0.08] rounded-2xl p-8 shadow-2xl">

          {/* ── Step 1: API key ── */}
          {step === 'api-key' && (
            <>
              <h1 className="text-xl font-semibold text-white mb-1">Welcome to StackGen</h1>
              <p className="text-white/40 text-sm mb-6">
                Enter your free Groq API key to get started.
              </p>
              {/* Groq keys */}
              <div className="mb-2">
                <p className="text-[10px] text-indigo-400/70 uppercase tracking-widest font-semibold mb-2">
                  Groq — research &amp; vision
                </p>
                <div className="space-y-2 mb-1">
                  <input
                    type="password"
                    value={key}
                    onChange={e => setKey(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSaveKey()}
                    placeholder="gsk_... (required)"
                    autoFocus
                    className="w-full bg-white/[0.05] border border-white/[0.08] rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/20 focus:outline-none focus:border-indigo-500/60 transition-colors"
                  />
                  <input
                    type="password"
                    value={key2}
                    onChange={e => setKey2(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSaveKey()}
                    placeholder="gsk_... second account (optional)"
                    className="w-full bg-white/[0.05] border border-white/[0.08] rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/20 focus:outline-none focus:border-indigo-500/60 transition-colors"
                  />
                </div>
                <p className="text-white/20 text-xs">
                  Free at{' '}
                  <a href="https://console.groq.com" target="_blank" rel="noreferrer" className="text-indigo-400 hover:text-indigo-300">console.groq.com</a>
                </p>
              </div>

              <div className="border-t border-white/[0.05] my-4" />

              {/* Gemini keys */}
              <div className="mb-4">
                <p className="text-[10px] text-emerald-400/70 uppercase tracking-widest font-semibold mb-2">
                  Gemini — page generation <span className="normal-case text-white/20 ml-1">(optional but recommended)</span>
                </p>
                <div className="space-y-2 mb-1">
                  <input
                    type="password"
                    value={geminiKey}
                    onChange={e => setGeminiKey(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSaveKey()}
                    placeholder="AIza... (optional)"
                    className="w-full bg-white/[0.05] border border-white/[0.08] rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/20 focus:outline-none focus:border-emerald-500/60 transition-colors"
                  />
                  <input
                    type="password"
                    value={geminiKey2}
                    onChange={e => setGeminiKey2(e.target.value)}
                    onKeyDown={e => e.key === 'Enter' && handleSaveKey()}
                    placeholder="AIza... second account (optional)"
                    className="w-full bg-white/[0.05] border border-white/[0.08] rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/20 focus:outline-none focus:border-emerald-500/60 transition-colors"
                  />
                </div>
                <p className="text-white/20 text-xs">
                  1M TPM free — much faster for large projects.{' '}
                  <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-emerald-400 hover:text-emerald-300">aistudio.google.com</a>
                </p>
              </div>

              {keyError && <p className="text-red-400 text-xs mb-3">{keyError}</p>}
              <button
                onClick={handleSaveKey}
                disabled={savingKey || !key}
                className="w-full py-3 btn-gradient disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded-xl transition-all hover:opacity-90 active:scale-[0.99]"
              >
                {savingKey ? 'Saving...' : 'Continue →'}
              </button>
              <p className="text-center text-xs text-white/20 mt-4">
                Free, no credit card.{' '}
                <a
                  href="https://console.groq.com"
                  target="_blank"
                  rel="noreferrer"
                  className="text-indigo-400 hover:text-indigo-300 transition-colors"
                >
                  console.groq.com
                </a>
              </p>
            </>
          )}

          {/* ── Step 2: Platform ── */}
          {step === 'platform' && (
            <>
              <h1 className="text-xl font-semibold text-white mb-1">What system are you on?</h1>
              <p className="text-white/40 text-sm mb-6">
                This helps StackGen set up Docker correctly for your machine.
              </p>

              <div className="grid grid-cols-3 gap-3 mb-4">
                {(
                  [
                    { id: 'mac' as Platform,     label: 'Mac',     emoji: '🍎' },
                    { id: 'windows' as Platform, label: 'Windows', emoji: '🪟' },
                    { id: 'linux' as Platform,   label: 'Linux',   emoji: '🐧' },
                  ]
                ).map(p => (
                  <button
                    key={p.id}
                    onClick={() => setSelectedPlatform(p.id)}
                    className={`flex flex-col items-center py-5 rounded-xl border text-sm font-medium transition-all ${
                      selectedPlatform === p.id
                        ? 'border-indigo-500/60 bg-indigo-500/10 text-white'
                        : 'border-white/[0.07] bg-white/[0.03] text-white/40 hover:border-white/20 hover:text-white/80'
                    }`}
                  >
                    <span className="text-2xl mb-2">{p.emoji}</span>
                    {p.label}
                  </button>
                ))}
              </div>

              <button
                onClick={handleDetectPlatform}
                disabled={detectingPlatform}
                className="w-full py-2.5 bg-white/[0.03] hover:bg-white/[0.06] border border-dashed border-white/10 text-white/40 hover:text-white/60 text-sm rounded-xl mb-4 transition-all disabled:opacity-40"
              >
                {detectingPlatform
                  ? 'Detecting...'
                  : selectedPlatform
                    ? `Auto-detected: ${selectedPlatform.charAt(0).toUpperCase() + selectedPlatform.slice(1)} — re-detect`
                    : "I don't know — detect for me"}
              </button>

              <button
                onClick={handleConfirmPlatform}
                disabled={!selectedPlatform}
                className="w-full py-3 btn-gradient disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded-xl transition-all hover:opacity-90"
              >
                Continue →
              </button>
            </>
          )}

          {/* ── Step 3: Mac chip ── */}
          {step === 'arch' && (
            <>
              <h1 className="text-xl font-semibold text-white mb-1">What chip is in your Mac?</h1>
              <p className="text-white/40 text-sm mb-2">
                This ensures you download the right version of Docker.
              </p>
              <p className="text-white/25 text-xs mb-6">
                M1 / M2 / M3 / M4 = Apple Silicon &nbsp;·&nbsp; Older MacBooks = Intel
              </p>

              <div className="grid grid-cols-2 gap-3 mb-4">
                {(
                  [
                    { id: 'arm64' as Arch, label: 'Apple Silicon', sub: 'M1 · M2 · M3 · M4' },
                    { id: 'x64' as Arch,   label: 'Intel',         sub: 'Pre-2020 Macs' },
                  ]
                ).map(a => (
                  <button
                    key={a.id}
                    onClick={() => setSelectedArch(a.id)}
                    className={`flex flex-col items-start p-4 rounded-xl border text-sm transition-all ${
                      selectedArch === a.id
                        ? 'border-indigo-500/60 bg-indigo-500/10 text-white'
                        : 'border-white/[0.07] bg-white/[0.03] text-white/40 hover:border-white/20 hover:text-white/80'
                    }`}
                  >
                    <span className="font-medium text-white mb-0.5">{a.label}</span>
                    <span className="text-xs text-white/30">{a.sub}</span>
                  </button>
                ))}
              </div>

              <button
                onClick={handleDetectArch}
                disabled={detectingArch}
                className="w-full py-2.5 bg-white/[0.03] hover:bg-white/[0.06] border border-dashed border-white/10 text-white/40 hover:text-white/60 text-sm rounded-xl mb-4 transition-all disabled:opacity-40"
              >
                {detectingArch
                  ? 'Detecting...'
                  : selectedArch
                    ? `Auto-detected: ${selectedArch === 'arm64' ? 'Apple Silicon' : 'Intel'} — re-detect`
                    : "I don't know — detect for me"}
              </button>

              <button
                onClick={handleConfirmArch}
                disabled={!selectedArch}
                className="w-full py-3 btn-gradient disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded-xl transition-all hover:opacity-90"
              >
                Done — let's build
              </button>
            </>
          )}

        </div>
      </div>
    </div>
  );
}
