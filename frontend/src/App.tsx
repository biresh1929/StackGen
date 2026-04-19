import { useEffect, useState } from 'react';
import { useStore } from './store';
import type { Platform, Arch } from './store';
import { getConfig } from './api/client';
import { SetupScreen } from './components/SetupScreen';
import { SettingsModal } from './components/SettingsModal';
import { Sidebar } from './components/Sidebar';
import { Chat } from './components/Chat';
import ApiExhaustedDialog from './components/ApiExhaustedDialog';

export default function App() {
  const { hasKey, setHasKey, setPlatform, setArch, clearMessages, clearSteps, setPhase, setActiveConversationId, setActiveProjectName, setModifyMode, setFrontendEditMode } = useStore();
  const [loading, setLoading] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [maskedKey, setMaskedKey] = useState<string | null>(null);
  const [maskedKey2, setMaskedKey2] = useState<string | null>(null);
  const [maskedGeminiKey, setMaskedGeminiKey] = useState<string | null>(null);
  const [maskedGeminiKey2, setMaskedGeminiKey2] = useState<string | null>(null);

  const handleNewProject = () => {
    clearMessages();
    clearSteps();
    setPhase('idle');
    setActiveConversationId(null);
    setActiveProjectName(null);
    setModifyMode(false);
    setFrontendEditMode(false);
  };

  const loadConfig = () => getConfig().then(cfg => {
    setHasKey(cfg.hasKey && cfg.hasPlatform);
    if (cfg.platform) setPlatform(cfg.platform as Platform);
    if (cfg.arch)     setArch(cfg.arch as Arch);
    setMaskedKey(cfg.maskedKey ?? null);
    setMaskedKey2(cfg.maskedKey2 ?? null);
    setMaskedGeminiKey(cfg.maskedGeminiKey ?? null);
    setMaskedGeminiKey2(cfg.maskedGeminiKey2 ?? null);
  }).catch(() => setHasKey(false));

  useEffect(() => {
    loadConfig().finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="flex h-screen app-bg items-center justify-center">
        <div className="text-gray-600 text-sm tracking-wide">Loading...</div>
      </div>
    );
  }

  if (!hasKey) {
    return (
      <div className="flex h-screen app-bg">
        <SetupScreen />
      </div>
    );
  }

  return (
    <div className="flex h-screen app-bg text-gray-100 overflow-hidden">
      <Sidebar
        onNewProject={handleNewProject}
        onSettings={() => setShowSettings(true)}
      />
      <main className="flex-1 flex flex-col min-w-0">
        <Chat onStartOver={handleNewProject} />
      </main>

      {showSettings && (
        <SettingsModal
          maskedKey={maskedKey}
          maskedKey2={maskedKey2}
          maskedGeminiKey={maskedGeminiKey}
          maskedGeminiKey2={maskedGeminiKey2}
          onClose={() => setShowSettings(false)}
          onSaved={() => loadConfig()}
        />
      )}

      <ApiExhaustedDialog />
    </div>
  );
}
