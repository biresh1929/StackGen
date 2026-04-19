import { useEffect, useRef, useState } from 'react';
import mermaid from 'mermaid';

interface MermaidDiagramProps {
  diagram: string;
}

let _initialized = false;

function init() {
  if (_initialized) return;
  mermaid.initialize({
    startOnLoad: false,
    theme: 'base',
    themeVariables: {
      primaryColor: '#1e2130',
      primaryTextColor: '#c9d1d9',
      primaryBorderColor: '#30363d',
      lineColor: '#6e7681',
      secondaryColor: '#161b22',
      tertiaryColor: '#0d1117',
      background: '#0d1117',
      mainBkg: '#1e2130',
      nodeBorder: '#30363d',
      clusterBkg: '#161b22',
      titleColor: '#c9d1d9',
      edgeLabelBackground: '#161b22',
      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
      fontSize: '12px',
    },
  });
  _initialized = true;
}

export function MermaidDiagram({ diagram }: MermaidDiagramProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    init();
    const id = `mermaid-${Math.random().toString(36).slice(2)}`;
    mermaid.render(id, diagram)
      .then(({ svg }) => {
        if (ref.current) {
          ref.current.innerHTML = svg;
          // Make SVG fill container width
          const svgEl = ref.current.querySelector('svg');
          if (svgEl) {
            svgEl.style.width = '100%';
            svgEl.style.height = 'auto';
            svgEl.removeAttribute('width');
          }
        }
      })
      .catch(() => setError('Could not render diagram'));
  }, [diagram]);

  if (error) return <p className="text-xs text-white/30 py-2">{error}</p>;

  return <div ref={ref} className="overflow-x-auto" />;
}
