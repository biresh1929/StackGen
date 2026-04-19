import { useEffect, useRef } from 'react';
import { useStore } from '../store'; // also used as static store below via useStore.setState
import type { ModifyPlan } from '../store';
import { Message } from './Message';
import { InputBar } from './InputBar';
import { sendChat, planModification, applyModification, discussSpec, requestFrontendEdit } from '../api/client';
import { useWebSocket } from '../hooks/useWebSocket';

interface ChatProps {
  onStartOver: () => void;
}

export function Chat({ onStartOver }: ChatProps) {
  const {
    messages, addMessage, phase, clearMessages, clearSteps, setPhase,
    modifyMode, frontendEditMode, activeProjectName, setModifyMode, activeConversationId
  } = useStore();
  const bottomRef = useRef<HTMLDivElement>(null);

  useWebSocket();

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Detect if there's a pending (unbuilt) spec in the current conversation
  const hasPendingSpec = messages.some(m => m.type === 'spec-confirm') &&
    !messages.some(m => m.type === 'progress' || m.type === 'success');

  // ── Spec refined callback (from edit button on spec card) ────────────────
  const handleSpecRefined = (newSpec: import('../store').SpecSummary) => {
    useStore.setState(s => ({ messages: s.messages.filter(m => m.type !== 'spec-confirm') }));
    addMessage({
      id: `spec-refined-${Date.now()}`,
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
      type: 'spec-confirm',
      spec: newSpec
    });
  };

  // ── Spec discussion (questions about the generated spec) ──────────────────
  const handleSpecDiscussion = async (text: string) => {
    const convId = messages.find(m => m.type === 'spec-confirm')?.spec?.conversationId ?? activeConversationId;
    if (!convId) return;

    addMessage({
      id: `user-disc-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
      type: 'text'
    });

    const loadingId = `disc-loading-${Date.now()}`;
    addMessage({
      id: loadingId,
      role: 'assistant',
      content: 'Thinking...',
      timestamp: new Date().toISOString(),
      type: 'text'
    });

    const historyContext = messages
      .filter(m => m.type === 'text' && m.content)
      .map(m => ({ role: m.role, content: m.content }));

    try {
      const result = await discussSpec(text, convId, historyContext);
      useStore.setState(s => ({ messages: s.messages.filter(m => m.id !== loadingId) }));
      addMessage({
        id: `disc-ans-${Date.now()}`,
        role: 'assistant',
        content: result.answer ?? result.error ?? 'Sorry, I could not answer that.',
        timestamp: new Date().toISOString(),
        type: 'text'
      });
    } catch {
      useStore.setState(s => ({ messages: s.messages.filter(m => m.id !== loadingId) }));
      addMessage({
        id: `disc-err-${Date.now()}`,
        role: 'assistant',
        content: 'Failed to connect to server.',
        timestamp: new Date().toISOString(),
        type: 'text'
      });
    }
  };

  // ── Frontend edit ─────────────────────────────────────────────────────────
  const handleFrontendEdit = async (text: string) => {
    if (!activeProjectName) return;
    addMessage({
      id: `user-fe-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
      type: 'text',
    });
    const result = await requestFrontendEdit(activeProjectName, text);
    if (!result.ok) {
      addMessage({
        id: `fe-err-${Date.now()}`,
        role: 'assistant',
        content: result.error ?? 'Frontend edit failed',
        timestamp: new Date().toISOString(),
        type: 'error',
      });
    }
    // Progress tracked via WebSocket events
  };

  // ── Normal chat send ──────────────────────────────────────────────────────
  const handleSend = async (text: string) => {
    if (frontendEditMode && activeProjectName) {
      await handleFrontendEdit(text);
      return;
    }
    if (modifyMode && activeProjectName) {
      await handleModifyRequest(text);
      return;
    }

    if (hasPendingSpec) {
      await handleSpecDiscussion(text);
      return;
    }

    addMessage({
      id: `user-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
      type: 'text'
    });

    setPhase('parsing');

    try {
      const result = await sendChat(text);

      if (result.validationErrors) {
        addMessage({
          id: `verr-${Date.now()}`,
          role: 'assistant',
          content: '',
          timestamp: new Date().toISOString(),
          type: 'validation-error',
          errors: result.validationErrors
        });
        setPhase('idle');
        return;
      }

      if (!result.ok) {
        addMessage({
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: result.error ?? 'Something went wrong',
          timestamp: new Date().toISOString(),
          type: 'error'
        });
        setPhase('idle');
        return;
      }

      addMessage({
        id: `spec-${Date.now()}`,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
        type: 'spec-confirm',
        spec: {
          ...result.spec,
          conversationId: result.conversationId,
          warnings: result.warnings
        }
      });
      setPhase('idle');

    } catch {
      addMessage({
        id: `err-${Date.now()}`,
        role: 'assistant',
        content: 'Failed to connect to server. Is StackGen running?',
        timestamp: new Date().toISOString(),
        type: 'error'
      });
      setPhase('idle');
    }
  };

  // ── Modify: plan step ─────────────────────────────────────────────────────
  const handleModifyRequest = async (text: string) => {
    if (!activeProjectName) return;

    addMessage({
      id: `user-mod-${Date.now()}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
      type: 'text'
    });

    const loadingId = `plan-loading-${Date.now()}`;
    addMessage({
      id: loadingId,
      role: 'assistant',
      content: 'Planning changes...',
      timestamp: new Date().toISOString(),
      type: 'text'
    });

    try {
      const result = await planModification(activeProjectName, text);

      useStore.setState(s => ({ messages: s.messages.filter(m => m.id !== loadingId) }));

      if (!result.ok || !result.plan) {
        addMessage({
          id: `plan-err-${Date.now()}`,
          role: 'assistant',
          content: result.error ?? 'Failed to plan changes',
          timestamp: new Date().toISOString(),
          type: 'error'
        });
        return;
      }

      addMessage({
        id: `plan-${Date.now()}`,
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
        type: 'modify-plan',
        plan: result.plan
      });

    } catch {
      useStore.setState(s => ({ messages: s.messages.filter(m => m.id !== loadingId) }));
      addMessage({
        id: `plan-err-${Date.now()}`,
        role: 'assistant',
        content: 'Failed to connect to server.',
        timestamp: new Date().toISOString(),
        type: 'error'
      });
    }
  };

  // ── Modify: apply step ────────────────────────────────────────────────────
  const handleApplyPlan = async (plan: ModifyPlan) => {
    if (!activeProjectName) return;

    useStore.setState(s => ({ messages: s.messages.filter(m => m.type !== 'modify-plan') }));

    addMessage({
      id: `mod-progress-${Date.now()}`,
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
      type: 'modify-progress'
    });

    try {
      await applyModification(activeProjectName, plan);
    } catch {
      useStore.setState(s => ({ messages: s.messages.filter(m => m.type !== 'modify-progress') }));
      addMessage({
        id: `mod-err-${Date.now()}`,
        role: 'assistant',
        content: 'Failed to apply changes.',
        timestamp: new Date().toISOString(),
        type: 'error'
      });
    }
  };

  const handleStartOver = () => {
    clearMessages();
    clearSteps();
    setPhase('idle');
    setModifyMode(false);
    onStartOver();
  };

  return (
    <div className="flex-1 flex flex-col min-h-0">
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {messages.length === 0 && phase === 'idle' && (
          <div className="flex items-center justify-center h-full">
            <div className="text-center max-w-xl px-4">
              {/* Hero heading */}
              <h1 className="text-5xl font-bold leading-tight mb-3 tracking-tight">
                <span className="text-white">Build your backend.</span>
                <br />
                <span className="gradient-text">In plain English.</span>
              </h1>
              <p className="text-white/35 text-sm leading-relaxed mb-8">
                Describe your app and StackGen generates a production-ready
                FastAPI + PostgreSQL backend — complete with Docker, migrations, and auth.
              </p>

              {/* Example prompts */}
              <div className="flex flex-wrap gap-2 justify-center">
                {[
                  'A task manager with users and tasks',
                  'An e-commerce platform with products and orders',
                  'A blog with authors and posts',
                ].map(ex => (
                  <button
                    key={ex}
                    className="px-3 py-1.5 rounded-full text-xs text-white/40 border border-white/[0.08] hover:border-white/20 hover:text-white/70 transition-all hover:bg-white/[0.04]"
                    onClick={() => {
                      const textarea = document.querySelector('textarea');
                      if (textarea) {
                        const nativeInputValueSetter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set;
                        nativeInputValueSetter?.call(textarea, ex);
                        textarea.dispatchEvent(new Event('input', { bubbles: true }));
                        textarea.focus();
                      }
                    }}
                  >
                    {ex}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {messages.map(msg => (
          <Message
            key={msg.id}
            message={msg}
            onStartOver={handleStartOver}
            onApplyPlan={handleApplyPlan}
            onSpecRefined={handleSpecRefined}
          />
        ))}
        <div ref={bottomRef} />
      </div>

      <InputBar onSend={handleSend} hasPendingSpec={hasPendingSpec} />
    </div>
  );
}
