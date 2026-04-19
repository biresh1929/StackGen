import { useState, useEffect, useRef } from 'react';

export interface ColorSlot {
  name: string;
  hex: string;
  locked: boolean;
}

interface ColorPaletteProps {
  onChange: (slots: ColorSlot[]) => void;
}

const POOL = [
  { name: 'Violet',    hex: '#7c5cfc' },
  { name: 'Lavender',  hex: '#c4b5fd' },
  { name: 'Purple',    hex: '#a855f7' },
  { name: 'Indigo',    hex: '#6366f1' },
  { name: 'Plum',      hex: '#9b59f7' },
  { name: 'Blue',      hex: '#3b82f6' },
  { name: 'Sky',       hex: '#38bdf8' },
  { name: 'Cyan',      hex: '#22d3ee' },
  { name: 'Glacier',   hex: '#0ea5e9' },
  { name: 'Teal',      hex: '#2dd4bf' },
  { name: 'Emerald',   hex: '#34c77b' },
  { name: 'Green',     hex: '#22c55e' },
  { name: 'Mint',      hex: '#6ee7b7' },
  { name: 'Lime',      hex: '#a3e635' },
  { name: 'Neon',      hex: '#4ade80' },
  { name: 'Amber',     hex: '#f6a21e' },
  { name: 'Yellow',    hex: '#eab308' },
  { name: 'Orange',    hex: '#f97316' },
  { name: 'Peach',     hex: '#fb923c' },
  { name: 'Rose',      hex: '#f56565' },
  { name: 'Red',       hex: '#ef4444' },
  { name: 'Coral',     hex: '#f87171' },
  { name: 'Pink',      hex: '#ec4899' },
  { name: 'Sakura',    hex: '#f472b6' },
  { name: 'Fuchsia',   hex: '#e879f9' },
  { name: 'Hot Pink',  hex: '#db2777' },
  { name: 'Crimson',   hex: '#dc2626' },
  { name: 'Gold',      hex: '#d97706' },
  { name: 'Slate',     hex: '#64748b' },
  { name: 'Steel',     hex: '#475569' },
];

function pickRandom(exclude: string[] = []): typeof POOL[0] {
  const available = POOL.filter(c => !exclude.includes(c.hex));
  return available[Math.floor(Math.random() * available.length)] ?? POOL[Math.floor(Math.random() * POOL.length)];
}

function generatePalette(existing: ColorSlot[]): ColorSlot[] {
  const lockedHexes = existing.filter(s => s.locked).map(s => s.hex);
  const usedHexes: string[] = [...lockedHexes];
  return existing.map(slot => {
    if (slot.locked) return slot;
    const picked = pickRandom(usedHexes);
    usedHexes.push(picked.hex);
    return { ...picked, locked: false };
  });
}

function initPalette(): ColorSlot[] {
  const used: string[] = [];
  return Array.from({ length: 5 }, () => {
    const c = pickRandom(used);
    used.push(c.hex);
    return { ...c, locked: false };
  });
}

export function ColorPalette({ onChange }: ColorPaletteProps) {
  const [slots, setSlots] = useState<ColorSlot[]>(initPalette);
  const [pickerOpen, setPickerOpen] = useState<number | null>(null);
  const pickerRef = useRef<HTMLDivElement>(null);

  useEffect(() => { onChange(slots); }, []);

  useEffect(() => {
    function handleClick(e: MouseEvent) {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setPickerOpen(null);
      }
    }
    document.addEventListener('mousedown', handleClick);
    return () => document.removeEventListener('mousedown', handleClick);
  }, []);

  const update = (next: ColorSlot[]) => {
    setSlots(next);
    onChange(next);
  };

  const regenerate = () => update(generatePalette(slots));

  const toggleLock = (i: number) => {
    const next = slots.map((s, idx) => idx === i ? { ...s, locked: !s.locked } : s);
    update(next);
  };

  const pickColor = (i: number, color: typeof POOL[0]) => {
    const next = slots.map((s, idx) => idx === i ? { ...color, locked: s.locked } : s);
    update(next);
    setPickerOpen(null);
  };

  return (
    <div className="px-4 pb-3">
      {/* Header */}
      <div className="flex items-center justify-between mb-2">
        <p className="text-white/25 text-[10px] font-medium tracking-wide uppercase">Theme palette</p>
        <button
          onClick={regenerate}
          title="Regenerate unlocked colors"
          className="flex items-center gap-1 px-2 py-1 rounded-md text-white/30 hover:text-white/70 hover:bg-white/[0.06] transition-all text-[10px]"
        >
          {/* Refresh icon */}
          <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8" />
            <path d="M21 3v5h-5" />
            <path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16" />
            <path d="M8 16H3v5" />
          </svg>
          Shuffle
        </button>
      </div>

      {/* Palette strip */}
      <div className="flex h-20 rounded-lg overflow-visible border border-white/[0.08] relative">
        {slots.map((slot, i) => (
          <div key={i} className="flex-1 relative group" style={{ backgroundColor: slot.hex }}>
            {/* Lock button */}
            <button
              onClick={() => toggleLock(i)}
              title={slot.locked ? 'Unlock color' : 'Lock color'}
              className={`absolute top-1.5 right-1.5 z-10 w-5 h-5 rounded flex items-center justify-center transition-all ${
                slot.locked
                  ? 'bg-black/50 text-white opacity-100'
                  : 'bg-black/30 text-white/60 opacity-0 group-hover:opacity-100'
              }`}
            >
              {slot.locked ? (
                <svg width="9" height="9" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M19 11H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2zM7 11V7a5 5 0 0 1 10 0v4" />
                  <circle cx="12" cy="16" r="1" />
                </svg>
              ) : (
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                  <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                  <path d="M7 11V7a5 5 0 0 1 9.9-1" />
                </svg>
              )}
            </button>

            {/* Click to pick */}
            {!slot.locked && (
              <button
                onClick={() => setPickerOpen(pickerOpen === i ? null : i)}
                className="absolute inset-0 opacity-0 group-hover:opacity-100 flex items-center justify-center transition-opacity"
              >
                <div className="w-6 h-6 rounded-full bg-black/30 flex items-center justify-center">
                  <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M12 2v2M12 20v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M2 12h2M20 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" />
                  </svg>
                </div>
              </button>
            )}

            {/* Locked overlay tint */}
            {slot.locked && (
              <div className="absolute inset-0 bg-black/10" />
            )}

            {/* Color picker popover */}
            {pickerOpen === i && (
              <div
                ref={pickerRef}
                className="absolute top-full left-1/2 -translate-x-1/2 mt-2 z-50 bg-[#0f1117] border border-white/[0.12] rounded-xl shadow-2xl p-2"
                style={{ width: '200px' }}
              >
                <div className="grid grid-cols-6 gap-1">
                  {POOL.map(c => (
                    <button
                      key={c.hex}
                      onClick={() => pickColor(i, c)}
                      title={c.name}
                      className={`w-7 h-7 rounded-md transition-all hover:scale-110 hover:z-10 relative ${
                        slot.hex === c.hex ? 'ring-2 ring-white ring-offset-1 ring-offset-black' : ''
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  ))}
                </div>
                <p className="text-white/30 text-[9px] text-center mt-2">{slot.name} · {slot.hex}</p>
              </div>
            )}
          </div>
        ))}
      </div>

      {/* Color labels */}
      <div className="flex mt-1.5">
        {slots.map((slot, i) => (
          <div key={i} className="flex-1 text-center">
            <p className="text-[9px] text-white/30 truncate px-0.5">{slot.name}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
