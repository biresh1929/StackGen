import { useState } from 'react';
import { ChatMessage, SpecSummary, useStore } from '../store';
import type { ModifyPlan } from '../store';
import { SpecConfirm } from './SpecConfirm';
import { ProgressCard } from './ProgressCard';
import { SuccessCard } from './SuccessCard';
import { DockerModal } from './DockerModal';
import { ModifyPlanCard } from './ModifyPlanCard';
import { releasePort } from '../api/client';

function StopIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 36 36" xmlns="http://www.w3.org/2000/svg" className="inline-block shrink-0">
      <path fill="#DD2E44" d="M12 3l-9 8.985V24l9 9h12l9-9V11.985L24 3z"/>
      <path fill="#CCD6DD" d="M24.827 1H11.173L1 11.156v13.672L11.172 35h13.657L35 24.828V11.156L24.827 1zM33 24l-9 9H12l-9-9V11.985L12 3h12l9 8.985V24z"/>
    </svg>
  );
}

function CopyIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className="inline-block shrink-0">
      <path d="M6.59961 11.3974C6.59961 8.67119 6.59961 7.3081 7.44314 6.46118C8.28667 5.61426 9.64432 5.61426 12.3596 5.61426H15.2396C17.9549 5.61426 19.3125 5.61426 20.1561 6.46118C20.9996 7.3081 20.9996 8.6712 20.9996 11.3974V16.2167C20.9996 18.9429 20.9996 20.306 20.1561 21.1529C19.3125 21.9998 17.9549 21.9998 15.2396 21.9998H12.3596C9.64432 21.9998 8.28667 21.9998 7.44314 21.1529C6.59961 20.306 6.59961 18.9429 6.59961 16.2167V11.3974Z" fill="currentColor"/>
      <path opacity="0.5" d="M4.17157 3.17157C3 4.34315 3 6.22876 3 10V12C3 15.7712 3 17.6569 4.17157 18.8284C4.78913 19.446 5.6051 19.738 6.79105 19.8761C6.59961 19.0353 6.59961 17.8796 6.59961 16.2167V11.3974C6.59961 8.6712 6.59961 7.3081 7.44314 6.46118C8.28667 5.61426 9.64432 5.61426 12.3596 5.61426H15.2396C16.8915 5.61426 18.0409 5.61426 18.8777 5.80494C18.7403 4.61146 18.4484 3.79154 17.8284 3.17157C16.6569 2 14.7712 2 11 2C7.22876 2 5.34315 2 4.17157 3.17157Z" fill="currentColor"/>
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" className="inline-block shrink-0">
      <path d="M5 12l5 5L20 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

interface MessageProps {
  message: ChatMessage;
  onStartOver: () => void;
  onApplyPlan?: (plan: ModifyPlan) => void;
  onSpecRefined?: (newSpec: SpecSummary) => void;
}

export function Message({ message, onStartOver, onApplyPlan, onSpecRefined }: MessageProps) {
  const { services } = useStore();
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {}
  };

  if (message.type === 'modify-plan' && message.plan && onApplyPlan) {
    return <ModifyPlanCard plan={message.plan} onApply={onApplyPlan} />;
  }

  if (message.type === 'frontend-edit-progress') {
    return (
      <div className="my-2 px-4 py-3 glass border border-sky-500/20 rounded-xl">
        <div className="flex items-center gap-2">
          <span className="inline-block w-2 h-2 rounded-full bg-sky-400 animate-pulse flex-shrink-0" />
          <span className="text-sky-300 text-sm font-medium">Editing frontend…</span>
          <span className="text-white/30 text-xs ml-1">{message.content}</span>
        </div>
      </div>
    );
  }

  if (message.type === 'frontend-edit-done') {
    return (
      <div className="my-2 px-4 py-3 glass border border-emerald-500/20 rounded-xl">
        <div className="flex items-center gap-2 mb-1">
          <span className="text-emerald-400">✓</span>
          <span className="text-white text-sm font-medium">Frontend updated</span>
        </div>
        <p className="text-white/40 text-xs mb-1">{message.content}</p>
        {message.modifiedFiles && message.modifiedFiles.length > 0 && (
          <div className="space-y-0.5">
            {message.modifiedFiles.map(f => (
              <p key={f} className="text-white/25 text-xs font-mono">{f}</p>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (message.type === 'modify-progress') {
    return (
      <div className="my-2 px-4 py-3 glass border border-violet-500/20 rounded-xl">
        <div className="flex items-center gap-2 mb-2">
          <span className="inline-block w-2 h-2 rounded-full bg-violet-400 animate-pulse" />
          <span className="text-violet-300 text-sm font-medium">Applying changes...</span>
        </div>
        <ProgressCard modifyMode />
      </div>
    );
  }

  if (message.type === 'modify-result') {
    return (
      <div className="my-2 px-4 py-3 glass border border-emerald-500/20 rounded-xl">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-emerald-400">✓</span>
          <span className="text-white text-sm font-medium">Changes applied</span>
        </div>
        <p className="text-white/40 text-xs">{message.content}</p>
        {message.modifiedFiles && message.modifiedFiles.length > 0 && (
          <div className="mt-2 space-y-0.5">
            {message.modifiedFiles.map(f => (
              <p key={f} className="text-white/25 text-xs font-mono">{f}</p>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (message.type === 'modify-error') {
    // Message is formatted as "title\n\ndetail\n\nWhat to do: ..."
    const [title, detail, action] = message.content.split('\n\n');
    return (
      <div className="my-2 px-4 py-3 bg-red-950/40 border border-red-500/20 rounded-xl">
        <div className="flex items-center gap-2 mb-2">
          <span className="text-red-400">✗</span>
          <span className="text-red-300 text-sm font-medium">{title}</span>
        </div>
        {detail && <p className="text-red-300/70 text-xs mb-2">{detail}</p>}
        {action && (
          <div className="mt-2 px-3 py-2 bg-yellow-500/5 rounded-lg border border-yellow-500/15">
            <p className="text-yellow-300/80 text-xs">{action}</p>
          </div>
        )}
      </div>
    );
  }

  if (message.type === 'research-summary') {
    let data: { appCategory?: string; similarApps?: string[]; entityLayouts?: Array<{ entityName: string; layoutType: string; hint?: string }> } = {};
    try { data = JSON.parse(message.content); } catch {}
    const layoutIcons: Record<string, string> = {
      kanban: '⬛', cards: '▦', timeline: '☰', table: '⊞'
    };
    const layoutLabels: Record<string, string> = {
      kanban: 'Kanban board', cards: 'Card grid', timeline: 'Timeline feed', table: 'Data table'
    };
    return (
      <div className="my-2 px-4 py-3 glass border border-indigo-500/15 rounded-xl">
        <div className="flex items-center gap-2 mb-3">
          <svg width="18" height="18" viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" className="shrink-0">
            <path d="M15.95 25.92C22.0251 25.92 26.95 20.9952 26.95 14.92C26.95 8.84491 22.0251 3.92004 15.95 3.92004C9.87488 3.92004 4.95001 8.84491 4.95001 14.92C4.95001 20.9952 9.87488 25.92 15.95 25.92Z" fill="#01579B"/>
            <path d="M15.95 21.92C19.816 21.92 22.95 18.786 22.95 14.92C22.95 11.0541 19.816 7.92004 15.95 7.92004C12.084 7.92004 8.95001 11.0541 8.95001 14.92C8.95001 18.786 12.084 21.92 15.95 21.92Z" fill="#BBDEFB"/>
            <path d="M5 15C5 17.9174 6.15893 20.7153 8.22183 22.7782C10.2847 24.8411 13.0826 26 16 26V4C13.0826 4 10.2847 5.15893 8.22183 7.22183C6.15893 9.28473 5 12.0826 5 15Z" fill="#0277BD"/>
            <path d="M9 15C9 16.8565 9.7375 18.637 11.0503 19.9497C12.363 21.2625 14.1435 22 16 22V8C14.1435 8 12.363 8.7375 11.0503 10.0503C9.7375 11.363 9 13.1435 9 15Z" fill="#E3F2FD"/>
            <path d="M28.27 24.8L24.86 21.34C26.2364 19.4812 26.9858 17.2328 27 14.92C27.0106 12.5601 26.2655 10.2588 24.8737 8.35299C23.4818 6.4472 21.5164 5.03707 19.2652 4.32907C17.014 3.62107 14.5952 3.6524 12.3631 4.41847C10.131 5.18453 8.20274 6.64509 6.86072 8.58628C5.51871 10.5275 4.83342 12.8473 4.9052 15.2062C4.97698 17.565 5.80205 19.8389 7.25961 21.6949C8.71717 23.5509 10.7306 24.8915 13.0052 25.5204C15.2798 26.1494 17.696 26.0336 19.9 25.19L23.9 29.19C24.4421 29.7628 25.2046 30.0794 26 30.08C26.7954 30.0794 27.5579 29.7628 28.12 29.19L28.33 29.02C28.8778 28.4505 29.1788 27.6878 29.1675 26.8977C29.1563 26.1075 28.8338 25.3537 28.27 24.8Z" fill="#263238"/>
          </svg>
          <span className="text-indigo-300 text-sm font-medium">Researched frontend design</span>
        </div>
        {data.appCategory && (
          <div className="flex flex-wrap items-center gap-2 mb-3 text-xs">
            <span className="text-gray-500">Category:</span>
            <span className="px-2 py-0.5 bg-indigo-500/10 border border-indigo-500/20 rounded-full text-indigo-300 capitalize">
              {data.appCategory.replace(/-/g, ' ')}
            </span>
            {(data.similarApps ?? []).length > 0 && (
              <>
                <span className="text-gray-700">·</span>
                <span className="text-gray-500">Inspired by</span>
                {(data.similarApps ?? []).map(app => (
                  <span key={app} className="px-2 py-0.5 bg-white/[0.04] border border-white/[0.07] rounded-full text-gray-400">{app}</span>
                ))}
              </>
            )}
          </div>
        )}
        {(data.entityLayouts ?? []).length > 0 && (
          <div className="flex flex-wrap gap-2">
            {(data.entityLayouts ?? []).map(l => (
              <div key={l.entityName} className="flex items-center gap-1.5 px-2.5 py-1.5 bg-white/[0.03] border border-white/[0.06] rounded-lg">
                <span className="text-white/40 text-[10px]">{layoutIcons[l.layoutType] ?? '□'}</span>
                <span className="text-white/70 text-xs font-medium">{l.entityName}</span>
                <span className="text-white/25 text-[10px]">→</span>
                <span className="text-gray-500 text-[10px]">{layoutLabels[l.layoutType] ?? l.layoutType}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (message.type === 'spec-confirm' && message.spec) {
    return <SpecConfirm spec={message.spec} onStartOver={onStartOver} onSpecRefined={onSpecRefined} />;
  }

  if (message.type === 'progress') {
    return <ProgressCard />;
  }

  if (message.type === 'success' && (message.services ?? services)) {
    return <SuccessCard services={(message.services ?? services)!} />;
  }

  if (message.type === 'error') {
    return <ErrorCard message={message.content} onStartOver={onStartOver} />;
  }

  if (message.type === 'docker-error' && message.dockerError && message.pendingConversationId) {
    return (
      <div className="my-2">
        <DockerModal
          reason={message.dockerError}
          conversationId={message.pendingConversationId}
        />
      </div>
    );
  }

  if (message.type === 'validation-error' && message.errors) {
    return (
      <div className="my-2 px-4 py-3 bg-red-950/40 border border-red-500/20 rounded-xl">
        <p className="text-red-400 text-sm font-medium mb-2">
          I couldn't understand your description well enough to build from it.
        </p>
        {message.errors.map((e, i) => (
          <p key={i} className="text-red-300/80 text-sm">• {e}</p>
        ))}
        <p className="text-white/25 text-xs mt-2">
          Try rephrasing. Example: "A task manager with users and tasks. Tasks have a title, status, and due date."
        </p>
      </div>
    );
  }

  // Regular text message
  const isUser = message.role === 'user';

  return (
    <div className={`flex mb-2 ${isUser ? 'justify-end' : 'justify-start'}`}>
      <div className="relative group max-w-[68%]">
        <div
          className={`px-3 py-2 rounded-xl text-[13px] leading-relaxed ${
            isUser
              ? 'bg-gradient-to-br from-indigo-600/75 to-violet-600/75 text-white rounded-br-sm border border-indigo-500/20 shadow-md shadow-indigo-950/30'
              : 'bg-white/[0.04] border border-white/[0.06] text-white/65 rounded-bl-sm'
          }`}
        >
          {message.content}
        </div>
        {!isUser && (
          <button
            onClick={handleCopy}
            title={copied ? 'Copied!' : 'Copy message'}
            className="mt-1 opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-1 px-1.5 py-0.5 rounded text-white/25 hover:text-white/55 hover:bg-white/[0.04] text-[10px]"
          >
            {copied ? <><CheckIcon /> <span className="text-emerald-400">Copied</span></> : <><CopyIcon /> Copy</>}
          </button>
        )}
      </div>
    </div>
  );
}

// ── Error card — detects port conflict and shows inline fix button ─────────────

function ErrorCard({ message, onStartOver }: { message: string; onStartOver: () => void }) {
  const [releasing, setReleasing] = useState(false);
  const [released, setReleased] = useState(false);
  const [logsExpanded, setLogsExpanded] = useState(false);

  const isPortConflict = message.toLowerCase().includes('port 8000');

  // Split "human message\n\nLogs:\n..." into summary + logs
  const logsIdx = message.indexOf('\n\nLogs:\n');
  const summary = logsIdx >= 0 ? message.slice(0, logsIdx) : message;
  const logs = logsIdx >= 0 ? message.slice(logsIdx + 8) : null;

  const handleRelease = async () => {
    setReleasing(true);
    try {
      await releasePort();
      setReleased(true);
    } catch {
      setReleased(true);
    }
    setReleasing(false);
  };

  return (
    <div className="my-2 px-4 py-3 bg-red-950/40 border border-red-500/20 rounded-xl">
      <p className="text-red-400 text-sm font-medium mb-1">Something went wrong</p>
      <p className="text-red-300/80 text-sm">{summary}</p>

      {/* Expandable container logs */}
      {logs && (
        <div className="mt-2">
          <button
            onClick={() => setLogsExpanded(e => !e)}
            className="text-xs text-white/25 hover:text-white/50 transition-colors"
          >
            {logsExpanded ? '▲ Hide logs' : '▼ Show container logs'}
          </button>
          {logsExpanded && (
            <pre className="mt-2 p-3 bg-black/60 rounded-lg text-xs text-white/40 overflow-x-auto max-h-48 overflow-y-auto whitespace-pre-wrap font-mono border border-white/[0.06]">
              {logs}
            </pre>
          )}
        </div>
      )}

      <div className="flex gap-2 mt-3 flex-wrap">
        {isPortConflict && !released && (
          <button
            onClick={handleRelease}
            disabled={releasing}
            title="Stop the project currently using port 8000 so this one can start"
            className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-red-500/20 hover:bg-red-500/30 disabled:opacity-50 text-red-300 rounded-lg transition-colors border border-red-500/20"
          >
            {releasing ? (
              <span className="animate-spin inline-block">⟳</span>
            ) : (
              <StopIcon />
            )}
            {releasing ? 'Stopping...' : 'Stop conflicting project'}
          </button>
        )}
        {released && (
          <span className="px-3 py-1.5 text-xs text-emerald-400 border border-emerald-500/20 rounded-lg">
            ✓ Port 8000 freed — try generating again
          </span>
        )}
        <button
          onClick={onStartOver}
          className="px-3 py-1.5 text-xs text-white/40 border border-white/[0.08] rounded-lg hover:border-white/20 hover:text-white/60 transition-colors"
        >
          Start over
        </button>
      </div>
    </div>
  );
}
