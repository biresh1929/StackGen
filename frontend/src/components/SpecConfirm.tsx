import { useState } from 'react';
import { SpecSummary } from '../store';
import { startGenerate, refineSpec } from '../api/client';
import { useStore } from '../store';
import { MermaidDiagram } from './MermaidDiagram';
import { ColorPalette } from './ColorPalette';
import type { ColorSlot } from './ColorPalette';

function buildMermaid(spec: SpecSummary): string {
  const lines = ['graph LR'];
  if (spec.relationships.length === 0) {
    spec.entities.forEach(e => lines.push(`  ${e.name}[${e.name}]`));
  } else {
    for (const rel of spec.relationships) {
      const arrow = rel.type === 'many-to-many' ? '<-->' : rel.type === 'one-to-one' ? '---' : '-->';
      lines.push(`  ${rel.from} ${arrow} |"${rel.type}"| ${rel.to}`);
    }
  }
  return lines.join('\n');
}


interface SpecConfirmProps {
  spec: SpecSummary;
  onStartOver: () => void;
  onSpecRefined?: (newSpec: SpecSummary) => void;
}

export function SpecConfirm({ spec, onStartOver, onSpecRefined }: SpecConfirmProps) {
  const { setPhase, clearSteps, addMessage, removeMessagesByType } = useStore();
  const [building, setBuilding] = useState(false);
  const [showNameDialog, setShowNameDialog] = useState(false);
  const [projectName, setProjectName] = useState(spec.projectName);
  const [nameError, setNameError] = useState('');
  const [editMode, setEditMode] = useState(false);
  const [editRequest, setEditRequest] = useState('');
  const [refining, setRefining] = useState(false);
  const [refineError, setRefineError] = useState('');
  const [palette, setPalette] = useState<ColorSlot[]>([]);
  const [showDiagram, setShowDiagram] = useState(false);

  const handleBuildClick = () => setShowNameDialog(true);

  const handleConfirm = async () => {
    const trimmed = projectName.trim();
    if (!trimmed) { setNameError('Project name is required'); return; }
    setNameError('');
    setShowNameDialog(false);
    setBuilding(true);
    clearSteps();

    const result = await startGenerate(spec.conversationId, trimmed, palette[0]?.name ?? undefined);

    if (!result.ok && result.dockerError) {
      setPhase('idle');
      setBuilding(false);
      removeMessagesByType('docker-error');
      addMessage({
        id: `docker-${Date.now()}`,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
        type: 'docker-error',
        dockerError: result.dockerError as 'not-running' | 'not-installed',
        pendingConversationId: spec.conversationId
      });
      return;
    }

    if (!result.ok) {
      setPhase('error');
      setBuilding(false);
      addMessage({
        id: `err-${Date.now()}`,
        role: 'assistant',
        content: result.error ?? 'Generation failed. Please try again.',
        timestamp: new Date().toISOString(),
        type: 'error'
      });
      return;
    }

    setPhase('generating');
    addMessage({
      id: `progress-${Date.now()}`,
      role: 'system',
      content: '',
      timestamp: new Date().toISOString(),
      type: 'progress'
    });
  };

  const handleRefineSubmit = async () => {
    const trimmed = editRequest.trim();
    if (!trimmed) return;
    setRefining(true);
    setRefineError('');
    try {
      const result = await refineSpec(trimmed, spec.conversationId);
      if (!result.ok || !result.spec) {
        setRefineError(result.error ?? 'Failed to update the spec. Try rephrasing.');
        setRefining(false);
        return;
      }
      setEditMode(false);
      setEditRequest('');
      setRefining(false);
      onSpecRefined?.({ ...result.spec, conversationId: result.conversationId ?? spec.conversationId, warnings: result.warnings });
    } catch {
      setRefineError('Failed to connect to server.');
      setRefining(false);
    }
  };

  return (
    <div className="my-2 glass border border-white/[0.08] rounded-xl overflow-hidden">
      {/* Header */}
      <div className="px-4 pt-3 pb-2 border-b border-white/[0.05] flex items-center justify-between">
        <p className="text-white/50 text-xs font-medium tracking-wide uppercase">Here's what I'll build</p>
        {!building && (
          <button
            onClick={() => { setEditMode(e => !e); setRefineError(''); }}
            className="flex items-center gap-1 px-2 py-1 rounded-md text-white/30 hover:text-white/60 hover:bg-white/[0.05] transition-all text-[11px]"
            title="Edit spec"
          >
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" />
              <path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" />
            </svg>
            Edit
          </button>
        )}
      </div>

      {/* Edit panel */}
      {editMode && (
        <div className="mx-4 mt-3 p-3 bg-white/[0.03] border border-white/[0.08] rounded-lg">
          <p className="text-white/40 text-[11px] mb-2">Describe what to change</p>
          <textarea
            value={editRequest}
            onChange={e => setEditRequest(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleRefineSubmit(); } if (e.key === 'Escape') setEditMode(false); }}
            placeholder='e.g. "Remove the User entity" or "Add a categories field to Post"'
            rows={2}
            className="w-full px-3 py-2 bg-white/[0.04] border border-white/[0.08] rounded-lg text-white/80 text-xs font-mono resize-none focus:outline-none focus:border-indigo-500/40 transition-colors placeholder:text-white/20"
            autoFocus
          />
          {refineError && <p className="text-red-400 text-[11px] mt-1">{refineError}</p>}
          <div className="flex gap-2 mt-2">
            <button
              onClick={handleRefineSubmit}
              disabled={refining || !editRequest.trim()}
              className="px-3 py-1.5 btn-gradient disabled:opacity-40 text-white text-[11px] font-medium rounded-lg transition-all hover:opacity-90"
            >
              {refining ? 'Updating...' : 'Apply changes →'}
            </button>
            <button
              onClick={() => { setEditMode(false); setRefineError(''); }}
              className="px-3 py-1.5 text-white/30 hover:text-white/60 text-[11px] transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Spec details */}
      <div className="px-4 py-3 space-y-2">
        <div className="flex items-start gap-3">
          <span className="text-white/25 text-xs w-16 flex-shrink-0 pt-0.5">Project</span>
          <span className="text-white text-xs font-mono font-medium">{spec.projectName}</span>
        </div>

        <div className="flex items-start gap-3">
          <span className="text-white/25 text-xs w-16 flex-shrink-0 pt-0.5">Entities</span>
          <div className="flex flex-wrap gap-1">
            {spec.entities.map(e => (
              <span
                key={e.name}
                className="px-2 py-0.5 rounded-md bg-white/[0.06] border border-white/[0.08] text-white/70 text-[11px] font-medium"
              >
                {e.name}
              </span>
            ))}
          </div>
        </div>

        {spec.relationships.length > 0 && (
          <div className="flex items-start gap-3">
            <span className="text-white/25 text-xs w-16 flex-shrink-0 pt-0.5">Relations</span>
            <div className="flex-1 min-w-0">
              <span className="text-white/40 text-[11px] leading-relaxed">{spec.relationshipSummary}</span>
              <button
                onClick={() => setShowDiagram(d => !d)}
                className="ml-2 text-[10px] text-primary/60 hover:text-primary transition-colors underline underline-offset-2"
              >
                {showDiagram ? 'hide diagram' : 'view diagram'}
              </button>
            </div>
          </div>
        )}

        {showDiagram && (
          <div className="mt-1 px-1 py-2 bg-black/30 rounded-lg border border-white/[0.06]">
            <MermaidDiagram diagram={buildMermaid(spec)} />
          </div>
        )}
      </div>

      {/* Color palette */}
      {!building && (
        <ColorPalette onChange={setPalette} />
      )}

      {/* Warnings */}
      {spec.warnings && spec.warnings.length > 0 && (
        <div className="mx-4 mb-3 px-3 py-2 bg-amber-500/[0.07] border border-amber-500/20 rounded-lg">
          <p className="text-amber-400/80 text-[11px] font-medium mb-1">A few small adjustments:</p>
          {spec.warnings.map((w, i) => (
            <p key={i} className="text-amber-300/60 text-[11px]">• {w}</p>
          ))}
        </div>
      )}

      {/* Name dialog */}
      {showNameDialog && (
        <div className="mx-4 mb-3 p-3 bg-white/[0.04] border border-white/[0.08] rounded-lg">
          <p className="text-white/50 text-[11px] font-medium mb-2">Name your project folder</p>
          <input
            type="text"
            value={projectName}
            onChange={e => { setProjectName(e.target.value); setNameError(''); }}
            onKeyDown={e => { if (e.key === 'Enter') handleConfirm(); if (e.key === 'Escape') setShowNameDialog(false); }}
            className="w-full px-3 py-1.5 bg-white/[0.05] border border-white/[0.08] rounded-lg text-white text-xs font-mono focus:outline-none focus:border-indigo-500/50 transition-colors"
            placeholder="my-project"
            autoFocus
          />
          {nameError && <p className="text-red-400 text-[11px] mt-1">{nameError}</p>}
          <p className="text-white/20 text-[10px] mt-1">Saved to D:/stackgen-projects/{projectName || '…'}</p>
          <div className="flex gap-2 mt-2">
            <button
              onClick={handleConfirm}
              className="px-3 py-1.5 btn-gradient text-white text-[11px] font-medium rounded-lg transition-all hover:opacity-90"
            >
              Confirm &amp; build →
            </button>
            <button
              onClick={() => setShowNameDialog(false)}
              className="px-3 py-1.5 text-white/30 hover:text-white/60 text-[11px] transition-colors"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Actions */}
      {!showNameDialog && (
        <div className="px-4 pb-4 pt-1 flex items-center gap-2">
          <button
            onClick={handleBuildClick}
            disabled={building}
            className="flex-1 py-2 btn-gradient disabled:opacity-50 text-white text-xs font-semibold rounded-lg transition-all hover:opacity-90 active:scale-[0.99]"
          >
            {building ? 'Building...' : 'Build it →'}
          </button>
          <button
            onClick={onStartOver}
            disabled={building}
            className="px-3 py-2 text-white/30 hover:text-white/60 text-xs transition-colors"
          >
            Start over
          </button>
        </div>
      )}
    </div>
  );
}
