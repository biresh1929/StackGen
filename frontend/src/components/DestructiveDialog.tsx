import type { PlannedChange } from '../store';

interface DestructiveDialogProps {
  change: PlannedChange;
  onConfirm: () => void;
  onCancel: () => void;
}

export function DestructiveDialog({ change, onConfirm, onCancel }: DestructiveDialogProps) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
      <div className="w-full max-w-md mx-4 rounded-2xl border-2 border-red-600 bg-gray-950 shadow-2xl shadow-red-900/30 overflow-hidden">
        {/* Red header bar */}
        <div className="bg-red-700 px-5 py-4 flex items-center gap-3">
          <span className="text-white text-xl">⚠</span>
          <div>
            <p className="text-white font-bold text-sm">Destructive Operation</p>
            <p className="text-red-200 text-xs">This action cannot be undone</p>
          </div>
        </div>

        {/* Body */}
        <div className="px-5 py-5">
          <p className="text-gray-300 text-sm leading-relaxed mb-3">
            You are about to{' '}
            <span className="text-red-400 font-semibold">permanently delete</span>:
          </p>

          <div className="bg-red-950/50 border border-red-800 rounded-xl px-4 py-3 mb-4">
            <p className="text-red-300 font-medium text-sm">{change.label}</p>
            {change.destructiveTarget && (
              <p className="text-red-400 text-xs mt-1">Target: {change.destructiveTarget}</p>
            )}
            <p className="text-gray-500 text-xs mt-2">{change.description}</p>
          </div>

          <p className="text-gray-500 text-xs">
            All data associated with this will be permanently removed from the database.
            You are solely responsible for this action.
          </p>
        </div>

        {/* Actions */}
        <div className="px-5 pb-5 flex gap-3">
          <button
            onClick={onCancel}
            className="flex-1 px-4 py-2.5 border border-gray-700 hover:border-gray-500 text-gray-300 hover:text-white text-sm font-medium rounded-xl transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={onConfirm}
            className="flex-1 px-4 py-2.5 bg-red-700 hover:bg-red-600 text-white text-sm font-bold rounded-xl transition-colors"
          >
            Yes, delete it
          </button>
        </div>
      </div>
    </div>
  );
}
