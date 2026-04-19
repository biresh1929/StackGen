import { useEffect, useRef } from 'react';

interface LogTailProps {
  lines: string[];
}

export function LogTail({ lines }: LogTailProps) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.scrollTop = ref.current.scrollHeight;
    }
  }, [lines]);

  if (lines.length === 0) return null;

  return (
    <div
      ref={ref}
      className="mt-2 bg-gray-950 border border-gray-800 rounded-lg p-3 font-mono text-xs text-gray-400 max-h-32 overflow-y-auto"
    >
      {lines.map((line, i) => (
        <div key={i} className="leading-5">{line}</div>
      ))}
    </div>
  );
}
