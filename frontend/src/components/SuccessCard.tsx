import { useState } from 'react';
import { Services, useStore } from '../store';
import { seedProject, stopProject } from '../api/client';
import { DbExplorer } from './DbExplorer';

interface SuccessCardProps {
  services: Services;
}

export function SuccessCard({ services }: SuccessCardProps) {
  const [copied, setCopied] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [seedMsg, setSeedMsg] = useState<string | null>(null);
  const [explorerOpen, setExplorerOpen] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [stopped, setStopped] = useState(false);

  // Use the actual project folder name (e.g. library-system-20), not the DB name
  const { activeProjectName } = useStore();
  const projectName = activeProjectName ?? services.db.split('/').pop() ?? '';

  const copy = async (text: string) => {
    await navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleStop = async () => {
    setStopping(true);
    try {
      await stopProject(projectName);
      setStopped(true);
    } catch {
      // ignore — containers may already be stopped
      setStopped(true);
    }
    setStopping(false);
  };

  const handleSeed = async () => {
    setSeeding(true);
    setSeedMsg(null);
    try {
      const result = await seedProject(projectName);
      setSeedMsg(result.ok ? 'Database filled with test data!' : (result.error ?? 'Seed failed'));
    } catch {
      setSeedMsg('Seed request failed');
    }
    setSeeding(false);
  };

  return (
    <>
      <div className="my-2 px-4 py-4 glass border border-emerald-500/20 rounded-xl">
        <div className="flex items-center gap-2 mb-3">
          <span className="text-green-400 text-lg">✓</span>
          <span className="text-white font-medium">Your project is ready</span>
        </div>

        <div className="space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <span className="text-white/30 w-12 flex-shrink-0">API</span>
            <a
              href={services.api}
              target="_blank"
              rel="noreferrer"
              className="text-indigo-400/80 hover:text-indigo-300 font-mono text-xs transition-colors"
            >
              {services.api}
            </a>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-white/30 w-12 flex-shrink-0">Docs</span>
            <a
              href={services.docs}
              target="_blank"
              rel="noreferrer"
              className="text-indigo-400/80 hover:text-indigo-300 font-mono text-xs transition-colors"
            >
              {services.docs}
            </a>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-white/30 w-12 flex-shrink-0">DB</span>
            <span className="text-white/30 font-mono text-xs flex-1 truncate">{services.db}</span>
            <button
              onClick={() => copy(services.db)}
              className="text-xs text-white/25 hover:text-white/60 transition-colors flex-shrink-0"
            >
              {copied ? '✓ copied' : 'copy'}
            </button>
          </div>
          {services.frontend && (
            <div className="flex items-center justify-between">
              <span className="text-white/30 w-12 flex-shrink-0">App</span>
              <a
                href={services.frontend}
                target="_blank"
                rel="noreferrer"
                className="text-indigo-400/80 hover:text-indigo-300 font-mono text-xs transition-colors"
              >
                {services.frontend}
              </a>
            </div>
          )}
        </div>

        {/* Open App button */}
        {services.frontend && (
          <div className="mt-3">
            <a
              href={services.frontend}
              target="_blank"
              rel="noreferrer"
              className="block w-full text-center px-3 py-2 btn-gradient hover:opacity-90 text-white text-xs font-medium rounded-lg transition-all"
            >
              Open App →
            </a>
          </div>
        )}

        {/* Action buttons */}
        <div className="flex gap-2 mt-2">
          <button
            onClick={handleSeed}
            disabled={seeding || stopped}
            className="flex-1 px-3 py-2 disabled:opacity-40 text-emerald-300/70 hover:text-emerald-300 text-xs font-medium rounded-lg transition-all border border-emerald-500/20 hover:border-emerald-500/40 hover:bg-emerald-500/[0.06] bg-emerald-500/[0.04]"
          >
            {seeding ? 'Seeding...' : 'Fill with test data'}
          </button>
          <button
            onClick={() => setExplorerOpen(true)}
            disabled={stopped}
            className="flex-1 px-3 py-2 btn-gradient hover:opacity-90 disabled:opacity-40 text-white text-xs font-medium rounded-lg transition-all"
          >
            Explore DB
          </button>
        </div>

        {/* Stop button */}
        <div className="mt-2">
          <button
            onClick={handleStop}
            disabled={stopping || stopped}
            className="w-full px-3 py-2 flex items-center justify-center gap-1.5 bg-transparent hover:bg-red-500/5 disabled:opacity-40 text-red-500/50 hover:text-red-400 text-xs font-medium rounded-lg transition-all border border-red-500/15 hover:border-red-500/25"
          >
            {stopping ? (
              <span className="w-3 h-3 border border-red-400/40 border-t-red-400 rounded-full animate-spin" />
            ) : (
              <svg viewBox="0 0 64 64" className="w-3 h-3 flex-shrink-0" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path fill="currentColor" d="M58 42.8L42.8 58H21.2L6 42.8V21.2L21.2 6h21.6L58 21.2z"/>
              </svg>
            )}
            <span>
              {stopping ? 'Stopping...' : stopped ? 'Containers stopped — port 8000 is free' : 'Stop containers'}
            </span>
          </button>
        </div>

        {seedMsg && (
          <p className={`mt-2 text-xs ${seedMsg.includes('!') ? 'text-green-400' : 'text-red-400'}`}>
            {seedMsg}
          </p>
        )}
      </div>

      {explorerOpen && (
        <DbExplorer projectName={projectName} onClose={() => setExplorerOpen(false)} />
      )}
    </>
  );
}
