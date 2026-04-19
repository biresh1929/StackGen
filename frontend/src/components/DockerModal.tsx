import { useState, useEffect, useRef } from 'react';
import { launchDocker, getDockerStatus, getDockerInstallUrl, startGenerate } from '../api/client';
import { useStore } from '../store';

function useGenerateWithProgress() {
  const { setPhase, clearSteps, addMessage } = useStore();

  return async (conversationId: string) => {
    clearSteps();
    const result = await startGenerate(conversationId);
    if (result.ok) {
      setPhase('generating');
      addMessage({
        id: `progress-${Date.now()}`,
        role: 'system',
        content: '',
        timestamp: new Date().toISOString(),
        type: 'progress'
      });
    }
    return result;
  };
}

// Warning triangle icon (from warning-svgrepo-com.svg, adapted for dark bg)
function WarningIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 128 128" className={className} fill="none">
      <path
        d="M53.56 15.72l-48.8 97.4c-1.83 3.77-.25 8.31 3.52 10.14c.99.48 2.08.74 3.18.76h97.5a7.55 7.55 0 0 0 7.48-7.62a7.605 7.605 0 0 0-.78-3.28l-48.7-97.4a7.443 7.443 0 0 0-9.93-3.47a7.484 7.484 0 0 0-3.47 3.47z"
        stroke="currentColor" strokeWidth="4" strokeLinejoin="round"
      />
      <path
        d="M64.36 48c3.5 0 6.3 2.8 6 6l-3.4 36c-.3 2-2 3.3-4 3s-3.3-2-3.6-3l-3.4-36c-.3-3.2 2.5-6 6-6z"
        fill="currentColor"
      />
      <circle cx="64.36" cy="104" r="6" fill="currentColor" />
    </svg>
  );
}

// Play button icon (from play-button-svgrepo-com.svg, adapted for dark bg)
function PlayIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor">
      <path d="M8 5.14v13.72a1 1 0 0 0 1.49.87l11-6.86a1 1 0 0 0 0-1.74l-11-6.86A1 1 0 0 0 8 5.14z" />
    </svg>
  );
}

interface DockerModalProps {
  reason: 'not-running' | 'not-installed';
  conversationId: string;
}

export function DockerModal({ reason, conversationId }: DockerModalProps) {
  const { platform } = useStore();
  const generateWithProgress = useGenerateWithProgress();
  const [launching, setLaunching] = useState(false);
  const [waitingForDocker, setWaitingForDocker] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [installUrls, setInstallUrls] = useState<{
    downloadUrl: string;
    youtubeSearch: string;
  } | null>(null);
  const [statusMsg, setStatusMsg] = useState('');
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    getDockerInstallUrl().then(setInstallUrls).catch(() => {});
  }, []);

  useEffect(() => {
    if (!waitingForDocker) { setElapsed(0); return; }
    const t = setInterval(() => setElapsed(e => e + 1), 1000);
    return () => clearInterval(t);
  }, [waitingForDocker]);

  const handleLaunch = async () => {
    setLaunching(true);
    setStatusMsg('');
    await launchDocker();
    setLaunching(false);
    setWaitingForDocker(true);
    startPolling();
  };

  const startPolling = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = setInterval(async () => {
      try {
        const status = await getDockerStatus();
        if (status.running) {
          clearInterval(pollRef.current!);
          setWaitingForDocker(false);
          setStatusMsg('Docker is ready! Starting generation...');
          await generateWithProgress(conversationId);
        }
      } catch { /* keep polling */ }
    }, 2000);
  };

  useEffect(() => () => { if (pollRef.current) clearInterval(pollRef.current); }, []);

  // ── Not running ───────────────────────────────────────────────────────────

  if (reason === 'not-running') {
    return (
      <div className="w-full max-w-lg glass border border-white/[0.08] rounded-xl p-5">
        <div className="flex items-start gap-3">
          <WarningIcon className="w-5 h-5 text-white/50 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-white/80 font-medium text-sm mb-1">Docker isn't running</p>
            <p className="text-white/35 text-sm mb-4">
              StackGen needs Docker to build and run your project.
              {platform === 'linux'
                ? ' Click below and your system may ask for your password to start the Docker service.'
                : ' Click below to launch Docker Desktop.'}
            </p>

            {waitingForDocker ? (
              <div className="flex flex-col gap-3">
                <div className="flex items-center gap-3 bg-white/[0.04] border border-white/[0.06] rounded-lg px-4 py-3">
                  <svg className="w-4 h-4 text-indigo-400 animate-spin" viewBox="0 0 24 24" fill="none">
                    <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" strokeDasharray="32" strokeDashoffset="12" strokeLinecap="round"/>
                  </svg>
                  <span className="text-white/50 text-sm">
                    Waiting for Docker to start... ({elapsed}s)
                  </span>
                </div>
                <div className="h-0.5 bg-white/[0.06] rounded-full overflow-hidden">
                  <div
                    className="h-full bg-indigo-500/60 transition-all duration-1000"
                    style={{ width: `${Math.min((elapsed / 60) * 100, 95)}%` }}
                  />
                </div>
                <p className="text-white/20 text-xs">
                  Docker Desktop usually takes 20–40 seconds to start.
                </p>
              </div>
            ) : (
              <button
                onClick={handleLaunch}
                disabled={launching}
                className="flex items-center gap-2 px-4 py-2.5 btn-gradient disabled:opacity-50 text-white text-sm font-medium rounded-lg transition-all hover:opacity-90 active:scale-95"
              >
                {launching ? (
                  <>
                    <svg className="w-4 h-4 animate-spin" viewBox="0 0 24 24" fill="none">
                      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" strokeDasharray="32" strokeDashoffset="12" strokeLinecap="round"/>
                    </svg>
                    Launching...
                  </>
                ) : (
                  <>
                    <PlayIcon className="w-4 h-4" />
                    {platform === 'linux'
                      ? 'Start Docker for me (may ask for password)'
                      : 'Launch Docker Desktop'}
                  </>
                )}
              </button>
            )}

            {statusMsg && (
              <p className="text-emerald-400 text-sm mt-3">{statusMsg}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  // ── Not installed ─────────────────────────────────────────────────────────

  const platformLabel = platform === 'mac' ? 'Mac' : platform === 'windows' ? 'Windows' : 'Linux';

  return (
    <div className="w-full max-w-lg glass border border-white/[0.08] rounded-xl p-5">
      <div className="flex items-start gap-3">
        <svg viewBox="0 0 24 24" className="w-5 h-5 text-white/50 flex-shrink-0 mt-0.5" fill="none">
          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" fill="currentColor"/>
        </svg>
        <div className="flex-1">
          <p className="text-white/80 font-medium text-sm mb-1">Docker isn't installed</p>
          <p className="text-white/35 text-sm mb-4">
            StackGen needs Docker to run your project. You'll need to install Docker Desktop first —
            it only takes a few minutes.
          </p>

          {installUrls && (
            <a
              href={installUrls.downloadUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 px-4 py-2.5 btn-gradient text-white text-sm font-medium rounded-lg transition-all hover:opacity-90 active:scale-95 mb-3"
            >
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
                <path d="M12 16l-6-6h4V4h4v6h4l-6 6z" fill="currentColor"/>
                <path d="M4 20h16" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
              </svg>
              Download Docker Desktop for {platformLabel}
            </a>
          )}

          <div className="bg-white/[0.03] border border-white/[0.06] rounded-lg px-4 py-3 mb-3 text-xs text-white/35">
            <span className="text-white/50 font-medium">Note:</span> The installer will open and
            walk you through the setup. It usually takes 2–3 minutes.
            After it's done, come back here and click{' '}
            <span className="text-white/60 font-medium">Check again</span>.
          </div>

          {installUrls && (
            <a
              href={installUrls.youtubeSearch}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-2 text-xs text-white/30 hover:text-white/60 transition-colors mb-4"
            >
              <PlayIcon className="w-3.5 h-3.5 text-red-400" />
              Watch a step-by-step install walkthrough on YouTube
            </a>
          )}

          <div className="pt-1">
            <CheckAgainButton conversationId={conversationId} />
          </div>
        </div>
      </div>
    </div>
  );
}

// ── "Check again" button ──────────────────────────────────────────────────────

function CheckAgainButton({ conversationId }: { conversationId: string }) {
  const [checking, setChecking] = useState(false);
  const [msg, setMsg] = useState('');
  const generateWithProgress = useGenerateWithProgress();

  const handleCheck = async () => {
    setChecking(true);
    setMsg('');
    try {
      const status = await getDockerStatus();
      if (status.running) {
        setMsg('Docker is ready! Retrying...');
        await generateWithProgress(conversationId);
      } else if (status.installed) {
        setMsg('Docker is installed but not running yet. Launch it and try again.');
      } else {
        setMsg('Docker still not detected. Complete the installation and try again.');
      }
    } catch {
      setMsg('Could not reach the server. Is StackGen still running?');
    }
    setChecking(false);
  };

  return (
    <div className="flex flex-col gap-2">
      <button
        onClick={handleCheck}
        disabled={checking}
        className="inline-flex items-center gap-2 px-4 py-2 bg-white/[0.05] hover:bg-white/[0.08] border border-white/[0.08] disabled:opacity-50 text-white/60 text-sm rounded-lg transition-colors"
      >
        {checking ? (
          <>
            <svg className="w-3.5 h-3.5 animate-spin" viewBox="0 0 24 24" fill="none">
              <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="2" strokeDasharray="32" strokeDashoffset="12" strokeLinecap="round"/>
            </svg>
            Checking...
          </>
        ) : '↺ Check again'}
      </button>
      {msg && <p className="text-xs text-white/35">{msg}</p>}
    </div>
  );
}
