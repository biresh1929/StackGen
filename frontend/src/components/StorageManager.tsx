import { useState, useEffect } from 'react';
import { getStorageInfo, deleteProject } from '../api/client';

interface ProjectInfo {
  name: string;
  status: string;
  createdAt: string;
  folderExists: boolean;
  folderSizeMb: number;
  imageSizeMb: number;
  totalSizeMb: number;
}

interface StorageManagerProps {
  onClose: () => void;
}

export function StorageManager({ onClose }: StorageManagerProps) {
  const [projects, setProjects] = useState<ProjectInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    load();
  }, []);

  const load = async () => {
    setLoading(true);
    try {
      const res = await getStorageInfo();
      if (res.ok) {
        const sorted = (res.projects ?? []).sort(
          (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
        );
        setProjects(sorted);
      }
    } catch {
      setError('Failed to load storage info');
    }
    setLoading(false);
  };

  const handleDelete = async (name: string) => {
    setDeleting(name);
    setConfirmDelete(null);
    try {
      const res = await deleteProject(name);
      if (res.ok) {
        setProjects(prev => prev.filter(p => p.name !== name));
      } else {
        setError(res.error ?? 'Delete failed');
      }
    } catch {
      setError('Delete request failed');
    }
    setDeleting(null);
  };

  const totalMb = projects.reduce((sum, p) => sum + p.totalSizeMb, 0);

  const formatSize = (mb: number) => {
    if (mb === 0) return '—';
    if (mb < 1024) return `${mb} MB`;
    return `${(mb / 1024).toFixed(1)} GB`;
  };

  const statusDot = (status: string) => {
    if (status === 'ready') return 'bg-green-500';
    if (status === 'error') return 'bg-red-500';
    return 'bg-yellow-500';
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-2xl mx-4 bg-gray-900 border border-gray-700 rounded-2xl overflow-hidden shadow-2xl flex flex-col max-h-[85vh]">
        {/* Header */}
        <div className="px-5 py-4 border-b border-gray-800 flex items-center justify-between flex-shrink-0">
          <div>
            <p className="text-white font-semibold">Manage storage</p>
            {!loading && (
              <p className="text-gray-500 text-xs mt-0.5">
                {projects.length} project{projects.length !== 1 ? 's' : ''} · {formatSize(totalMb)} total
              </p>
            )}
          </div>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-white text-xl transition-colors leading-none"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto">
          {loading && (
            <div className="flex items-center justify-center py-12">
              <span className="text-gray-500 text-sm">Calculating sizes...</span>
            </div>
          )}

          {!loading && projects.length === 0 && (
            <div className="flex items-center justify-center py-12">
              <span className="text-gray-500 text-sm">No projects found</span>
            </div>
          )}

          {!loading && projects.map(project => (
            <div key={project.name} className="px-5 py-4 border-b border-gray-800 hover:bg-gray-800/40 transition-colors">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-3 min-w-0">
                  <span className={`w-2 h-2 rounded-full flex-shrink-0 ${statusDot(project.status)}`} />
                  <div className="min-w-0">
                    <p className="text-white text-sm font-medium truncate">{project.name}</p>
                    <p className="text-gray-600 text-xs mt-0.5">
                      {new Date(project.createdAt).toLocaleDateString()} ·{' '}
                      {project.folderExists ? (
                        <>
                          {formatSize(project.folderSizeMb)} files
                          {project.imageSizeMb > 0 && ` · ${formatSize(project.imageSizeMb)} image`}
                        </>
                      ) : (
                        <span className="text-gray-700">folder deleted</span>
                      )}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3 flex-shrink-0 ml-4">
                  <span className="text-gray-400 text-sm font-mono">
                    {formatSize(project.totalSizeMb)}
                  </span>

                  {confirmDelete === project.name ? (
                    <div className="flex gap-2">
                      <button
                        onClick={() => handleDelete(project.name)}
                        disabled={deleting === project.name}
                        className="px-2.5 py-1 text-xs bg-red-700 hover:bg-red-600 text-white rounded-lg transition-colors disabled:opacity-50"
                      >
                        {deleting === project.name ? '⟳' : 'Confirm'}
                      </button>
                      <button
                        onClick={() => setConfirmDelete(null)}
                        className="px-2.5 py-1 text-xs border border-gray-700 text-gray-400 hover:text-white rounded-lg transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmDelete(project.name)}
                      className="px-2.5 py-1 text-xs border border-red-900/60 text-red-500 hover:bg-red-950/50 hover:border-red-700 rounded-lg transition-colors"
                    >
                      Delete
                    </button>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Error */}
        {error && (
          <div className="px-5 py-3 bg-red-950/50 border-t border-red-900">
            <p className="text-red-400 text-xs">{error}</p>
          </div>
        )}

        {/* Footer */}
        <div className="px-5 py-3 border-t border-gray-800 flex-shrink-0">
          <p className="text-gray-600 text-xs">
            Deleting a project stops its containers, removes Docker images, and deletes all generated files. Data cannot be recovered.
          </p>
        </div>
      </div>
    </div>
  );
}
