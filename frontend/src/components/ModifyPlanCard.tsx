import { useState } from 'react';
import type { ModifyPlan, PlannedChange } from '../store';
import { DestructiveDialog } from './DestructiveDialog';

interface ModifyPlanCardProps {
  plan: ModifyPlan;
  onApply: (plan: ModifyPlan) => void;
}

const CATEGORY_ICON: Record<string, string> = {
  'field-add': '＋',
  'field-remove': '－',
  'field-update': '✎',
  'entity-add': '＋',
  'entity-remove': '－',
  'relationship-add': '⇄',
  'relationship-remove': '⇄',
  'route-add': '＋',
  'route-remove': '－',
  'route-update': '✎',
  'other': '✎',
};

const CATEGORY_LABEL: Record<string, string> = {
  'field-add': 'Field',
  'field-remove': 'Field',
  'field-update': 'Field',
  'entity-add': 'Entity',
  'entity-remove': 'Entity',
  'relationship-add': 'Relation',
  'relationship-remove': 'Relation',
  'route-add': 'Route',
  'route-remove': 'Route',
  'route-update': 'Route',
  'other': 'Other',
};

export function ModifyPlanCard({ plan, onApply }: ModifyPlanCardProps) {
  const [editing, setEditing] = useState(false);
  const [editedChanges, setEditedChanges] = useState<PlannedChange[]>(plan.changes);
  const [pendingDestructive, setPendingDestructive] = useState<PlannedChange | null>(null);
  const [confirmedDestructive, setConfirmedDestructive] = useState<Set<string>>(new Set());

  const destructiveChanges = editedChanges.filter(
    c => c.isDestructive && !confirmedDestructive.has(c.id)
  );

  const handleApply = () => {
    // Check for unconfirmed destructive ops
    if (destructiveChanges.length > 0) {
      setPendingDestructive(destructiveChanges[0]);
      return;
    }
    onApply({ ...plan, changes: editedChanges });
  };

  const handleDestructiveConfirm = () => {
    if (!pendingDestructive) return;
    const newConfirmed = new Set(confirmedDestructive);
    newConfirmed.add(pendingDestructive.id);
    setConfirmedDestructive(newConfirmed);
    setPendingDestructive(null);

    // Check next destructive
    const remaining = editedChanges.filter(c => c.isDestructive && !newConfirmed.has(c.id));
    if (remaining.length > 0) {
      setPendingDestructive(remaining[0]);
    } else {
      onApply({ ...plan, changes: editedChanges });
    }
  };

  const updateDescription = (id: string, description: string) => {
    setEditedChanges(prev => prev.map(c => c.id === id ? { ...c, description } : c));
  };

  return (
    <>
      <div className="my-2 rounded-xl border border-indigo-800 bg-gray-900 overflow-hidden">
        {/* Header */}
        <div className="px-4 py-3 border-b border-gray-800 flex items-center justify-between">
          <div>
            <p className="text-white text-sm font-medium">Planned changes</p>
            <p className="text-gray-500 text-xs mt-0.5 truncate max-w-xs">"{plan.originalRequest}"</p>
          </div>
          <button
            onClick={() => setEditing(e => !e)}
            className="text-xs text-gray-400 hover:text-white border border-gray-700 hover:border-gray-500 px-2.5 py-1 rounded-lg transition-colors"
          >
            {editing ? 'Done editing' : 'Edit'}
          </button>
        </div>

        {/* Clarifying questions (if any) */}
        {plan.clarifyingQuestions.length > 0 && (
          <div className="px-4 py-3 border-b border-gray-800 bg-yellow-950/30">
            <p className="text-yellow-400 text-xs font-medium mb-1">Clarification needed</p>
            {plan.clarifyingQuestions.map((q, i) => (
              <p key={i} className="text-yellow-300 text-xs">• {q}</p>
            ))}
          </div>
        )}

        {/* Change list */}
        <div className="divide-y divide-gray-800">
          {editedChanges.map(change => (
            <div key={change.id} className={`px-4 py-3 ${change.isDestructive ? 'bg-red-950/20' : ''}`}>
              <div className="flex items-start gap-3">
                {/* Icon + badge */}
                <div className="flex-shrink-0 flex items-center gap-1.5 mt-0.5">
                  <span className={`text-xs font-mono font-bold ${change.isDestructive ? 'text-red-400' : 'text-indigo-400'}`}>
                    {CATEGORY_ICON[change.category] ?? '✎'}
                  </span>
                  <span className={`text-xs px-1.5 py-0.5 rounded font-medium ${
                    change.isDestructive
                      ? 'bg-red-900/60 text-red-300'
                      : 'bg-gray-800 text-gray-400'
                  }`}>
                    {CATEGORY_LABEL[change.category] ?? change.category}
                  </span>
                </div>

                {/* Content */}
                <div className="flex-1 min-w-0">
                  <p className={`text-sm font-medium ${change.isDestructive ? 'text-red-300' : 'text-white'}`}>
                    {change.label}
                  </p>
                  {editing ? (
                    <textarea
                      value={change.description}
                      onChange={e => updateDescription(change.id, e.target.value)}
                      rows={2}
                      className="mt-1 w-full bg-gray-800 border border-gray-700 rounded-lg px-2 py-1.5 text-xs text-gray-300 resize-none focus:outline-none focus:ring-1 focus:ring-indigo-500"
                    />
                  ) : (
                    <p className="text-xs text-gray-500 mt-0.5">{change.description}</p>
                  )}
                  {change.isDestructive && change.destructiveTarget && (
                    <p className="text-xs text-red-400 mt-1">⚠ Deletes: {change.destructiveTarget}</p>
                  )}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* Apply button */}
        <div className="px-4 py-3 border-t border-gray-800 flex justify-end">
          <button
            onClick={handleApply}
            className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium rounded-lg transition-colors"
          >
            Apply changes
          </button>
        </div>
      </div>

      {/* Destructive confirmation dialog */}
      {pendingDestructive && (
        <DestructiveDialog
          change={pendingDestructive}
          onConfirm={handleDestructiveConfirm}
          onCancel={() => setPendingDestructive(null)}
        />
      )}
    </>
  );
}
