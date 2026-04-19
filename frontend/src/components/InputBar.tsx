import React, { useState, useRef } from 'react';
import { useStore } from '../store';

interface InputBarProps {
  onSend: (message: string) => Promise<void>;
  hasPendingSpec?: boolean;
}

export function InputBar({ onSend, hasPendingSpec }: InputBarProps) {
  const [value, setValue] = useState('');
  const [sending, setSending] = useState(false);
  const { phase, modifyMode, setModifyMode, frontendEditMode, setFrontendEditMode, activeProjectName } = useStore();
  const ref = useRef<HTMLTextAreaElement>(null);

  const isDisabled = sending || phase === 'generating' || phase === 'booting' || phase === 'parsing' || phase === 'validating';
  const showToggle = !!activeProjectName;

  const handleSend = async () => {
    const msg = value.trim();
    if (!msg || isDisabled) return;
    setSending(true);
    setValue('');
    try {
      await onSend(msg);
    } finally {
      setSending(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const placeholder = isDisabled
    ? 'Working...'
    : frontendEditMode
      ? `Describe a frontend change — e.g. "make the navbar dark" or "update the Tasks table columns"...`
      : modifyMode
        ? `Describe what to change in ${activeProjectName}...`
        : hasPendingSpec
          ? 'Ask about the spec, or say "remove X" / "add Y" to modify it...'
          : 'Describe your backend — e.g. "A task manager with users and tasks..."';

  return (
    <div className="border-t border-white/[0.05] px-4 pt-3 pb-4 glass">
      {/* Mode toggle */}
      {showToggle && (
        <div className="flex justify-center mb-3">
          <div className="flex items-center bg-white/[0.05] rounded-full p-0.5 border border-white/[0.07]">
            {[
              { label: 'Chat', active: !modifyMode && !frontendEditMode, onClick: () => { setModifyMode(false); setFrontendEditMode(false); } },
              { label: 'Backend', active: modifyMode, onClick: () => { setModifyMode(true); setFrontendEditMode(false); } },
              { label: 'Frontend', active: frontendEditMode, onClick: () => { setModifyMode(false); setFrontendEditMode(true); } },
            ].map(tab => (
              <button
                key={tab.label}
                onClick={tab.onClick}
                className={`px-4 py-1 rounded-full text-xs font-medium transition-all ${
                  tab.active ? 'btn-gradient text-white shadow-sm' : 'text-white/40 hover:text-white/70'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="flex gap-3 max-w-3xl mx-auto">
        <div className={`flex-1 relative rounded-xl border transition-all ${
          modifyMode
            ? 'border-violet-500/30 focus-within:border-violet-500/60'
            : 'border-white/[0.08] focus-within:border-white/20'
        } bg-white/[0.04]`}>
          <textarea
            ref={ref}
            value={value}
            onChange={e => setValue(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isDisabled}
            rows={3}
            placeholder={placeholder}
            className="w-full bg-transparent px-4 py-3 text-sm text-white/90 resize-none focus:outline-none placeholder-white/20 disabled:opacity-40 disabled:cursor-not-allowed"
          />
        </div>
        <button
          onClick={handleSend}
          disabled={isDisabled || !value.trim()}
          title={modifyMode ? 'Plan changes' : 'Send'}
          className="w-11 h-11 flex items-center justify-center disabled:opacity-30 disabled:cursor-not-allowed rounded-full transition-all self-end btn-gradient active:scale-90 flex-shrink-0"
        >
          {sending ? (
            <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
          ) : (
            <svg viewBox="0 0 512 512" className="w-5 h-5" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path fill="currentColor" d="M426.061,92.476c-0.039-0.593-0.151-1.163-0.337-1.728c-0.079-0.242-0.142-0.477-0.247-0.711
                c-0.346-0.767-0.785-1.494-1.403-2.112c-0.617-0.619-1.345-1.056-2.111-1.402c-0.238-0.108-0.475-0.171-0.72-0.251
                c-0.559-0.182-1.122-0.292-1.708-0.333c-0.267-0.018-0.519-0.044-0.786-0.031c-0.668,0.029-1.323,0.162-1.971,0.384
                c-0.149,0.051-0.303,0.058-0.449,0.118c-0.031,0.013-0.064,0.012-0.094,0.026L90.165,228.206c-2.496,1.087-4.15,3.509-4.254,6.23
                c-0.108,2.72,1.357,5.261,3.765,6.534l118.576,62.779l62.775,118.573c1.232,2.326,3.645,3.773,6.265,3.773
                c0.09,0,0.18,0,0.273-0.006c2.72-0.103,5.14-1.758,6.226-4.257l141.77-326.069c0.013-0.029,0.012-0.06,0.023-0.089
                c0.062-0.147,0.069-0.303,0.121-0.452c0.223-0.651,0.356-1.309,0.385-1.98C426.102,92.98,426.078,92.735,426.061,92.476z
                M109.326,235.335l278.321-121.008l-175.46,175.461L109.326,235.335z M276.667,402.669L222.21,299.811l175.469-175.469
                L276.667,402.669z"/>
            </svg>
          )}
        </button>
      </div>
      <p className="text-center text-[10px] text-white/20 mt-2 tracking-wide">
        {frontendEditMode
          ? `Frontend edit · rebuilds container (~30s)`
          : modifyMode
            ? `Backend modify · ${activeProjectName}`
            : 'Enter to send · Shift+Enter for new line'}
      </p>
    </div>
  );
}
