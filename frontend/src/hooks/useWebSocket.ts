import { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { registerWs } from '../api/ws';

interface ProgressEvent {
  step: string;
  status: 'running' | 'done' | 'log' | 'error';
  message: string;
  projectName?: string;
  services?: { api: string; docs: string; db: string };
  modifiedFiles?: string[];
  elapsed?: number;
  timeout?: number;
}

export function useWebSocket() {
  const { upsertStep, appendLog, setPhase, setServices, addMessage, setActiveProjectName, clearSteps, removeMessagesByType, setApiExhausted } = useStore();
  const wsRef = useRef<WebSocket | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;

    function connect() {
      if (!mountedRef.current) return;
      const wsUrl = `ws://${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      wsRef.current = ws;
      registerWs(ws);

      ws.onmessage = (evt) => {
        try {
          const event = JSON.parse(evt.data) as ProgressEvent;
          handleEvent(event);
        } catch {
          // ignore malformed messages
        }
      };

      ws.onerror = () => console.error('[WS] connection error');
      ws.onclose = () => {
        if (!mountedRef.current) return;
        // Reconnect after 2s
        setTimeout(() => {
          if (mountedRef.current) connect();
        }, 2000);
      };
    }

    connect();

    return () => {
      mountedRef.current = false;
      wsRef.current?.close();
    };
  }, []);

  function handleEvent(event: ProgressEvent) {
    if (event.status === 'log') {
      appendLog(event.step, event.message);
      return;
    }

    if (event.step === 'api-exhausted') {
      if ((event as any).timedOut) {
        // Server auto-resumed — dismiss dialog
        setApiExhausted(null);
      } else {
        setApiExhausted({
          provider: (event as any).provider ?? 'Groq',
          page: (event as any).page ?? 'page',
        });
      }
      return;
    }

    const stepStatus = event.status === 'done'
      ? 'done'
      : event.status === 'error'
        ? 'error'
        : 'running';

    // New generation starting — reset stale error/progress state from any previous attempt
    if (event.step === 'parsing' && event.status === 'running') {
      clearSteps();
      removeMessagesByType('error');
      removeMessagesByType('progress');
      removeMessagesByType('success');
      removeMessagesByType('research-summary');
      setPhase('parsing');
      return;
    }

    if (event.step === 'research-complete') {
      addMessage({
        id: `research-${Date.now()}`,
        role: 'assistant',
        content: event.message,
        timestamp: new Date().toISOString(),
        type: 'research-summary'
      });
      return;
    }

    if (event.step === 'done' && event.services) {
      setPhase('done');
      setServices(event.services);
      const projectName = event.projectName ?? event.services.db.split('/').pop() ?? null;
      if (projectName) setActiveProjectName(projectName);
      upsertStep({ step: 'health', status: 'done', message: 'All services healthy' });
      addMessage({
        id: `success-${Date.now()}`,
        role: 'system',
        content: '',
        timestamp: new Date().toISOString(),
        type: 'success',
        services: event.services
      });
      return;
    }

    if (event.step === 'error') {
      setPhase('error');
      addMessage({
        id: `error-${Date.now()}`,
        role: 'system',
        content: event.message,
        timestamp: new Date().toISOString(),
        type: 'error'
      });
      return;
    }

    // ── Modify pipeline events ────────────────────────────────────────────
    if (event.step === 'modify-done') {
      // Remove the in-progress card, add result
      useStore.setState({
        messages: useStore.getState().messages.filter(m => m.type !== 'modify-progress')
      });
      addMessage({
        id: `mod-done-${Date.now()}`,
        role: 'assistant',
        content: event.message,
        timestamp: new Date().toISOString(),
        type: 'modify-result',
        modifiedFiles: event.modifiedFiles
      });
      return;
    }

    if (event.step === 'modify-error') {
      useStore.setState({
        messages: useStore.getState().messages.filter(m => m.type !== 'modify-progress')
      });
      addMessage({
        id: `mod-err-${Date.now()}`,
        role: 'assistant',
        content: event.message,
        timestamp: new Date().toISOString(),
        type: 'modify-error'
      });
      return;
    }

    // ── Frontend edit pipeline events ─────────────────────────────────────────
    if (event.step === 'frontend-edit') {
      // Update or add in-progress card
      const existing = useStore.getState().messages.find(m => m.type === 'frontend-edit-progress');
      if (existing) {
        useStore.setState(s => ({
          messages: s.messages.map(m =>
            m.type === 'frontend-edit-progress' ? { ...m, content: event.message } : m
          )
        }));
      } else {
        addMessage({
          id: `fe-edit-${Date.now()}`,
          role: 'assistant',
          content: event.message,
          timestamp: new Date().toISOString(),
          type: 'frontend-edit-progress',
        });
      }
      return;
    }

    if (event.step === 'frontend-edit-done') {
      useStore.setState({
        messages: useStore.getState().messages.filter(m => m.type !== 'frontend-edit-progress')
      });
      addMessage({
        id: `fe-done-${Date.now()}`,
        role: 'assistant',
        content: event.message,
        timestamp: new Date().toISOString(),
        type: 'frontend-edit-done',
        modifiedFiles: (event as any).modifiedFiles,
      });
      return;
    }

    if (event.step === 'frontend-edit-error') {
      useStore.setState({
        messages: useStore.getState().messages.filter(m => m.type !== 'frontend-edit-progress')
      });
      addMessage({
        id: `fe-err-${Date.now()}`,
        role: 'assistant',
        content: event.message,
        timestamp: new Date().toISOString(),
        type: 'modify-error',
      });
      return;
    }

    // Modify in-progress steps — update the progress card message
    const modifySteps = ['identifying', 'rewriting', 'verifying', 'migrating', 'restarting'];
    if (modifySteps.includes(event.step)) {
      upsertStep({ step: event.step, status: stepStatus, message: event.message });
      return;
    }

    upsertStep({
      step: event.step,
      status: stepStatus,
      message: event.message,
      elapsed: event.elapsed,
      timeout: event.timeout
    });

    // Update phase
    const phaseMap: Record<string, Parameters<typeof setPhase>[0]> = {
      parsing: 'parsing',
      validating: 'validating',
      scraping: 'generating',
      codegen: 'generating',
      generating: 'generating',
      writing: 'generating',
      booting: 'booting',
      health: 'booting'
    };
    if (phaseMap[event.step]) setPhase(phaseMap[event.step]);
  }
}
