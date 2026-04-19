import React, { useState } from 'react';
import { useStore } from '../store';
import type { ChatMessage } from '../store';
import { useHistory } from '../hooks/useHistory';
import { getConversationById, getProject, deleteConversation } from '../api/client';
import { StorageManager } from './StorageManager';

interface SidebarProps {
  onNewProject: () => void;
  onSettings: () => void;
}

// SVG icons using currentColor so they blend with any text color
function SettingsIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 flex-shrink-0" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path opacity="0.5" fillRule="evenodd" clipRule="evenodd" d="M14.2788 2.15224C13.9085 2 13.439 2 12.5 2C11.561 2 11.0915 2 10.7212 2.15224C10.2274 2.35523 9.83509 2.74458 9.63056 3.23463C9.53719 3.45834 9.50065 3.7185 9.48635 4.09799C9.46534 4.65568 9.17716 5.17189 8.69017 5.45093C8.20318 5.72996 7.60864 5.71954 7.11149 5.45876C6.77318 5.2813 6.52789 5.18262 6.28599 5.15102C5.75609 5.08178 5.22018 5.22429 4.79616 5.5472C4.47814 5.78938 4.24339 6.1929 3.7739 6.99993C3.30441 7.80697 3.06967 8.21048 3.01735 8.60491C2.94758 9.1308 3.09118 9.66266 3.41655 10.0835C3.56506 10.2756 3.77377 10.437 4.0977 10.639C4.57391 10.936 4.88032 11.4419 4.88029 12C4.88026 12.5581 4.57386 13.0639 4.0977 13.3608C3.77372 13.5629 3.56497 13.7244 3.41645 13.9165C3.09108 14.3373 2.94749 14.8691 3.01725 15.395C3.06957 15.7894 3.30432 16.193 3.7738 17C4.24329 17.807 4.47804 18.2106 4.79606 18.4527C5.22008 18.7756 5.75599 18.9181 6.28589 18.8489C6.52778 18.8173 6.77305 18.7186 7.11133 18.5412C7.60852 18.2804 8.2031 18.27 8.69012 18.549C9.17714 18.8281 9.46533 19.3443 9.48635 19.9021C9.50065 20.2815 9.53719 20.5417 9.63056 20.7654C9.83509 21.2554 10.2274 21.6448 10.7212 21.8478C11.0915 22 11.561 22 12.5 22C13.439 22 13.9085 22 14.2788 21.8478C14.7726 21.6448 15.1649 21.2554 15.3694 20.7654C15.4628 20.5417 15.4994 20.2815 15.5137 19.902C15.5347 19.3443 15.8228 18.8281 16.3098 18.549C16.7968 18.2699 17.3914 18.2804 17.8886 18.5412C18.2269 18.7186 18.4721 18.8172 18.714 18.8488C19.2439 18.9181 19.7798 18.7756 20.2038 18.4527C20.5219 18.2105 20.7566 17.807 21.2261 16.9999C21.6956 16.1929 21.9303 15.7894 21.9827 15.395C22.0524 14.8691 21.9088 14.3372 21.5835 13.9164C21.4349 13.7243 21.2262 13.5628 20.9022 13.3608C20.4261 13.0639 20.1197 12.558 20.1197 11.9999C20.1197 11.4418 20.4261 10.9361 20.9022 10.6392C21.2263 10.4371 21.435 10.2757 21.5836 10.0835C21.9089 9.66273 22.0525 9.13087 21.9828 8.60497C21.9304 8.21055 21.6957 7.80703 21.2262 7C20.7567 6.19297 20.522 5.78945 20.2039 5.54727C19.7799 5.22436 19.244 5.08185 18.7141 5.15109C18.4722 5.18269 18.2269 5.28136 17.8887 5.4588C17.3915 5.71959 16.7969 5.73002 16.3099 5.45096C15.8229 5.17191 15.5347 4.65566 15.5136 4.09794C15.4993 3.71848 15.4628 3.45833 15.3694 3.23463C15.1649 2.74458 14.7726 2.35523 14.2788 2.15224Z"/>
      <path d="M15.5227 12C15.5227 13.6569 14.1694 15 12.4999 15C10.8304 15 9.47705 13.6569 9.47705 12C9.47705 10.3431 10.8304 9 12.4999 9C14.1694 9 15.5227 10.3431 15.5227 12Z"/>
    </svg>
  );
}

function TrashIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-3.5 h-3.5" fill="none" xmlns="http://www.w3.org/2000/svg">
      <path d="M3 6h18M8 6V4h8v2M19 6l-1 14a2 2 0 01-2 2H8a2 2 0 01-2-2L5 6M10 11v6M14 11v6" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
    </svg>
  );
}

function StorageIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4 flex-shrink-0" fill="none" xmlns="http://www.w3.org/2000/svg">
      <rect x="3" y="12" width="18" height="4" rx="1" stroke="currentColor" strokeWidth="1.5"/>
      <rect x="3" y="4" width="18" height="4" rx="1" stroke="currentColor" strokeWidth="1.5"/>
      <circle cx="7" cy="6" r="0.75" fill="currentColor"/>
      <circle cx="7" cy="14" r="0.75" fill="currentColor"/>
    </svg>
  );
}

function SidebarIcon() {
  return (
    <svg viewBox="0 0 24 24" className="w-4 h-4" fill="currentColor" xmlns="http://www.w3.org/2000/svg">
      <path opacity="0.5" fillRule="evenodd" clipRule="evenodd" d="M3.17157 4.1716C2 5.34318 2 7.2288 2 11V13C2 16.7713 2 18.6569 3.17157 19.8285C4.34315 21 6.22876 21 10 21H14C14.0843 21 14.9176 21.0001 15 21.0001L15 3.00006C14.9176 3.00005 14.0843 3.00003 14 3.00003H10C6.22876 3.00003 4.34315 3.00003 3.17157 4.1716Z"/>
      <path d="M22 13V11C22 7.22876 22 5.34315 20.8284 4.17157C19.8541 3.19724 17.6359 3.03321 15 3.00559V20.9944C17.6359 20.9668 19.8541 20.8028 20.8284 19.8284C22 18.6569 22 16.7712 22 13Z"/>
    </svg>
  );
}

export function Sidebar({ onNewProject, onSettings }: SidebarProps) {
  const {
    conversations, setConversations, activeConversationId,
    setActiveConversationId, clearMessages, addMessage,
    setActiveProjectName, setModifyMode
  } = useStore();
  const [showStorage, setShowStorage] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  useHistory();

  const handleSelect = async (id: string) => {
    if (id === activeConversationId) return;
    setActiveConversationId(id);
    clearMessages();

    try {
      const conv = await getConversationById(id);
      if (!conv) return;

      // Restore all messages with their proper types and rich data
      for (const msg of conv.messages) {
        const m = msg as {
          role: string; content: string; timestamp: string; type?: string;
          spec?: ChatMessage['spec']; services?: ChatMessage['services'];
          modifiedFiles?: string[]; errors?: string[];
          plan?: ChatMessage['plan'];
        };
        addMessage({
          id: `hist-${id}-${m.timestamp}-${Math.random()}`,
          role: m.role as 'user' | 'assistant' | 'system',
          content: m.content,
          timestamp: m.timestamp,
          type: (m.type as ChatMessage['type']) ?? 'text',
          spec: m.spec,
          services: m.services,
          modifiedFiles: m.modifiedFiles,
          errors: m.errors,
        });
      }

      // If project is ready but no success message was stored, add it now
      const hasSuccess = conv.messages.some((m: { type?: string }) => m.type === 'success');
      if (conv.status === 'ready' && conv.projectPath && !hasSuccess) {
        const projectName = conv.projectPath.split(/[\\/]/).pop() ?? '';
        setActiveProjectName(projectName);
        setModifyMode(false);
        const project = await getProject(projectName);
        if (project?.services) {
          addMessage({
            id: `hist-ready-${id}`,
            role: 'assistant',
            content: '',
            timestamp: new Date().toISOString(),
            type: 'success',
            services: project.services,
          });
        }
      } else if (conv.status === 'ready' && conv.projectPath) {
        const projectName = conv.projectPath.split(/[\\/]/).pop() ?? '';
        setActiveProjectName(projectName);
        setModifyMode(false);
      }
    } catch {
      // Silently ignore
    }
  };

  const handleDeleteClick = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setConfirmDelete(id);
  };

  const handleConfirmDelete = async () => {
    if (!confirmDelete) return;
    setDeleting(true);
    try {
      await deleteConversation(confirmDelete);
      setConversations(conversations.filter(c => c.id !== confirmDelete));
      if (activeConversationId === confirmDelete) {
        setActiveConversationId(null);
        clearMessages();
      }
    } catch {
      // Silently ignore
    }
    setDeleting(false);
    setConfirmDelete(null);
  };

  const statusDot = (status: string) => {
    if (status === 'ready') return 'bg-emerald-400';
    if (status === 'error') return 'bg-red-400';
    return 'bg-amber-400 animate-pulse';
  };

  if (collapsed) {
    return (
      <aside className="w-12 flex-shrink-0 flex flex-col items-center border-r border-white/[0.05] glass py-4 gap-3">
        <button
          onClick={() => setCollapsed(false)}
          className="text-white/30 hover:text-white/70 transition-colors p-1"
          title="Expand sidebar"
        >
          <SidebarIcon />
        </button>
        <button
          onClick={onNewProject}
          className="text-white/30 hover:text-white/70 transition-colors p-1"
          title="New project"
        >
          <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none">
            <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
          </svg>
        </button>
      </aside>
    );
  }

  return (
    <>
      <aside className="w-60 flex-shrink-0 flex flex-col border-r border-white/[0.05] glass">
        {/* Header */}
        <div className="px-4 py-5 border-b border-white/[0.05]">
          <div className="flex items-start justify-between mb-4">
            <div>
              <span className="text-lg font-bold gradient-text tracking-tight">StackGen</span>
              <p className="text-[10px] text-white/20 mt-0.5 tracking-wide uppercase">Backend Generator</p>
            </div>
            <button
              onClick={() => setCollapsed(true)}
              className="text-white/20 hover:text-white/50 transition-colors p-1 mt-0.5"
              title="Collapse sidebar"
            >
              <SidebarIcon />
            </button>
          </div>
          <button
            onClick={onNewProject}
            className="w-full py-2 px-3 rounded-lg btn-gradient text-sm font-medium text-white transition-all hover:opacity-90 active:scale-[0.98]"
          >
            + New project
          </button>
        </div>

        {/* Conversation list */}
        <div className="flex-1 overflow-y-auto p-2">
          {conversations.length === 0 ? (
            <p className="text-xs text-white/20 px-2 py-4 text-center">No projects yet</p>
          ) : (
            conversations.map(conv => (
              <div key={conv.id} className="relative group mb-1">
                <button
                  onClick={() => handleSelect(conv.id)}
                  className={`w-full text-left px-3 py-2.5 pr-8 rounded-lg transition-all ${
                    activeConversationId === conv.id
                      ? 'bg-white/[0.07] text-white'
                      : 'text-white/40 hover:bg-white/[0.04] hover:text-white/70'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <span className={`w-1.5 h-1.5 rounded-full flex-shrink-0 ${statusDot(conv.status)}`} />
                    <span className="text-xs truncate flex-1 font-medium">{conv.title}</span>
                  </div>
                  <div className="text-[10px] text-white/20 mt-0.5 pl-3.5">
                    {new Date(conv.createdAt).toLocaleDateString()}
                  </div>
                </button>
                {/* Delete button — visible on hover */}
                <button
                  onClick={(e) => handleDeleteClick(e, conv.id)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 text-white/25 hover:text-red-400 transition-all p-1"
                  title="Delete conversation"
                >
                  <TrashIcon />
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="px-3 py-3 border-t border-white/[0.05] space-y-1">
          <button
            onClick={() => setShowStorage(true)}
            className="flex items-center gap-2 text-white/25 hover:text-white/60 text-xs transition-colors w-full px-2 py-1.5 rounded-lg hover:bg-white/[0.04]"
          >
            <StorageIcon />
            <span>Manage storage</span>
          </button>
          <button
            onClick={onSettings}
            className="flex items-center gap-2 text-white/25 hover:text-white/60 text-xs transition-colors w-full px-2 py-1.5 rounded-lg hover:bg-white/[0.04]"
          >
            <SettingsIcon />
            <span>API Key settings</span>
          </button>
        </div>
      </aside>

      {/* Delete confirmation dialog */}
      {confirmDelete && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="glass border border-white/[0.08] rounded-2xl p-6 w-80 shadow-2xl">
            <h3 className="text-white text-sm font-semibold mb-2">Delete conversation?</h3>
            <p className="text-white/40 text-xs mb-5 leading-relaxed">
              This will remove the conversation from history. Your generated project files will not be deleted.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                onClick={() => setConfirmDelete(null)}
                className="px-4 py-2 text-xs text-white/40 border border-white/[0.08] rounded-lg hover:border-white/20 hover:text-white/60 transition-colors"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 text-xs font-medium bg-red-500/20 hover:bg-red-500/30 disabled:opacity-50 text-red-300 rounded-lg transition-colors border border-red-500/20"
              >
                {deleting ? 'Deleting...' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showStorage && <StorageManager onClose={() => setShowStorage(false)} />}
    </>
  );
}
