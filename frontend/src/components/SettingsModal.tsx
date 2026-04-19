import { useState } from 'react';
import { saveConfig, getApiKey, getApiKey2, getGeminiKey, getGeminiKey2 } from '../api/client';

interface SettingsModalProps {
  maskedKey: string | null;
  maskedKey2?: string | null;
  maskedGeminiKey?: string | null;
  maskedGeminiKey2?: string | null;
  onClose: () => void;
  onSaved?: () => void;
}

function KeyIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 text-white/30 flex-shrink-0" fill="none">
      <path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function EyeBtn({ revealed, onToggle }: { revealed: boolean; onToggle: () => void }) {
  return (
    <button onClick={onToggle} className="text-white/25 hover:text-white/60 transition-colors flex-shrink-0">
      {revealed ? (
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
          <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          <path d="M1 1l22 22" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
          <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" stroke="currentColor" strokeWidth="1.5"/>
          <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.5"/>
        </svg>
      )}
    </button>
  );
}

function KeyRow({
  label,
  masked,
  fetchKey,
}: {
  label: string;
  masked: string | null | undefined;
  fetchKey: () => Promise<{ key: string | null }>;
}) {
  const [revealed, setRevealed] = useState(false);
  const [fullKey, setFullKey] = useState<string | null>(null);

  return (
    <div>
      <label className="block text-[10px] text-white/30 uppercase tracking-widest mb-1.5">{label}</label>
      <div className="flex items-center gap-2 bg-white/[0.04] border border-white/[0.08] rounded-xl px-4 py-2.5">
        <KeyIcon />
        <span className="flex-1 min-w-0 truncate text-sm font-mono text-white/60 tracking-wider">
          {masked
            ? (revealed && fullKey ? fullKey : masked)
            : <span className="text-white/20 italic text-xs">Not set</span>}
        </span>
        {masked && (
          <EyeBtn
            revealed={revealed}
            onToggle={async () => {
              if (!revealed && !fullKey) setFullKey((await fetchKey()).key);
              setRevealed(r => !r);
            }}
          />
        )}
      </div>
    </div>
  );
}

export function SettingsModal({ maskedKey, maskedKey2, maskedGeminiKey, maskedGeminiKey2, onClose, onSaved }: SettingsModalProps) {
  const [editMode, setEditMode] = useState(false);
  const [newGroq1, setNewGroq1] = useState('');
  const [newGroq2, setNewGroq2] = useState('');
  const [newGemini1, setNewGemini1] = useState('');
  const [newGemini2, setNewGemini2] = useState('');
  const [keyError, setKeyError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const handleSave = async () => {
    // Only validate fields the user actually filled in
    if (newGroq1 && !newGroq1.startsWith('gsk_')) { setKeyError('Groq key must start with gsk_'); return; }
    if (newGroq2 && !newGroq2.startsWith('gsk_')) { setKeyError('Second Groq key must start with gsk_'); return; }
    if (newGemini1 && !newGemini1.startsWith('AIza')) { setKeyError('Gemini key must start with AIza'); return; }
    if (newGemini2 && !newGemini2.startsWith('AIza')) { setKeyError('Second Gemini key must start with AIza'); return; }
    setSaving(true);
    setKeyError('');
    // Only include a key in the payload if the user typed a new value — blank = keep existing
    const payload: Parameters<typeof saveConfig>[0] = {};
    if (newGroq1)   payload.groqApiKey   = newGroq1;
    if (newGroq2)   payload.groqApiKey2  = newGroq2;
    if (newGemini1) payload.geminiApiKey  = newGemini1;
    if (newGemini2) payload.geminiApiKey2 = newGemini2;
    const result = await saveConfig(payload);
    setSaving(false);
    if (result.ok) {
      setSaved(true);
      onSaved?.();
      setTimeout(() => { setEditMode(false); setSaved(false); setNewGroq1(''); setNewGroq2(''); setNewGemini1(''); setNewGemini2(''); onClose(); }, 800);
    } else {
      setKeyError(result.error ?? 'Failed to save keys');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
      <div className="w-full max-w-lg mx-4 glass border border-white/[0.08] rounded-2xl shadow-2xl overflow-hidden">

        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.06]">
          <div>
            <h2 className="text-white text-sm font-semibold">API Key Settings</h2>
            <p className="text-white/30 text-xs mt-0.5">Groq (research) · Gemini (page generation)</p>
          </div>
          <div className="flex items-center gap-2">
            {!editMode && (
              <button onClick={() => setEditMode(true)} className="px-3 py-1.5 text-xs font-medium btn-gradient text-white rounded-lg transition-all hover:opacity-90 active:scale-95">
                Change keys
              </button>
            )}
            <button onClick={onClose} className="w-7 h-7 flex items-center justify-center text-white/30 hover:text-white/70 transition-colors rounded-lg hover:bg-white/[0.05]">
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
                <path d="M18 6L6 18M6 6l12 12" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
            </button>
          </div>
        </div>

        <div className="px-6 py-5">
          {!editMode ? (
            <div className="space-y-5">
              {/* Groq section */}
              <div className="space-y-3">
                <p className="text-[10px] text-indigo-400/70 uppercase tracking-widest font-semibold">
                  Groq — research &amp; vision
                </p>
                <KeyRow label="Primary key" masked={maskedKey} fetchKey={getApiKey} />
                <KeyRow label="Second key (optional)" masked={maskedKey2} fetchKey={getApiKey2} />
              </div>

              <div className="border-t border-white/[0.05]" />

              {/* Gemini section */}
              <div className="space-y-3">
                <p className="text-[10px] text-emerald-400/70 uppercase tracking-widest font-semibold">
                  Gemini — page generation (1M TPM free)
                </p>
                <KeyRow label="Primary key" masked={maskedGeminiKey} fetchKey={getGeminiKey} />
                <KeyRow label="Second key (optional)" masked={maskedGeminiKey2} fetchKey={getGeminiKey2} />
              </div>

              <p className="text-white/20 text-xs leading-relaxed pt-1">
                Best practice: 2 Groq + 2 Gemini keys from separate accounts.{' '}
                <a href="https://console.groq.com" target="_blank" rel="noreferrer" className="text-indigo-400 hover:text-indigo-300">console.groq.com</a>
                {' · '}
                <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-emerald-400 hover:text-emerald-300">aistudio.google.com</a>
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-2">
                <button onClick={() => { setEditMode(false); setKeyError(''); }} className="text-white/30 hover:text-white/70 transition-colors">
                  <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
                    <path d="M19 12H5M12 19l-7-7 7-7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                  </svg>
                </button>
                <span className="text-white/50 text-sm">Change API keys</span>
              </div>

              {/* Groq inputs */}
              <div className="space-y-2">
                <p className="text-[10px] text-indigo-400/70 uppercase tracking-widest font-semibold">Groq keys</p>
                <input type="password" value={newGroq1} onChange={e => setNewGroq1(e.target.value)} autoFocus
                  placeholder={maskedKey ? 'Leave blank to keep current' : 'gsk_... (required)'}
                  className="w-full bg-white/[0.05] border border-white/[0.08] rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/20 focus:outline-none focus:border-indigo-500/60 transition-colors" />
                <input type="password" value={newGroq2} onChange={e => setNewGroq2(e.target.value)}
                  placeholder={maskedKey2 ? 'Leave blank to keep current' : 'gsk_... second account (optional)'}
                  className="w-full bg-white/[0.05] border border-white/[0.08] rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/20 focus:outline-none focus:border-indigo-500/60 transition-colors" />
              </div>

              {/* Gemini inputs */}
              <div className="space-y-2">
                <p className="text-[10px] text-emerald-400/70 uppercase tracking-widest font-semibold">Gemini keys</p>
                <input type="password" value={newGemini1} onChange={e => setNewGemini1(e.target.value)}
                  placeholder={maskedGeminiKey ? 'Leave blank to keep current' : 'AIza... (optional)'}
                  className="w-full bg-white/[0.05] border border-white/[0.08] rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/20 focus:outline-none focus:border-emerald-500/60 transition-colors" />
                <input type="password" value={newGemini2} onChange={e => setNewGemini2(e.target.value)}
                  placeholder={maskedGeminiKey2 ? 'Leave blank to keep current' : 'AIza... second account (optional)'}
                  className="w-full bg-white/[0.05] border border-white/[0.08] rounded-xl px-4 py-2.5 text-sm text-white placeholder-white/20 focus:outline-none focus:border-emerald-500/60 transition-colors" />
                <p className="text-white/20 text-xs">Get Gemini keys free at <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer" className="text-emerald-400 hover:text-emerald-300">aistudio.google.com</a></p>
              </div>

              {keyError && <p className="text-red-400 text-xs">{keyError}</p>}

              <button onClick={handleSave} disabled={saving || saved}
                className="w-full py-3 btn-gradient disabled:opacity-40 disabled:cursor-not-allowed text-white text-sm font-medium rounded-xl transition-all hover:opacity-90 active:scale-[0.99]">
                {saved ? '✓ Saved' : saving ? 'Saving...' : 'Save keys'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
