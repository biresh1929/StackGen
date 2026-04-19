import { useState, useEffect, useRef } from 'react';
import { queryProject, nlQueryProject, getProject } from '../api/client';

interface DbExplorerProps {
  projectName: string;
  onClose: () => void;
}

interface QueryResult {
  columns: string[];
  rows: string[][];
  sql?: string;
  error?: string;
}

interface EntityInfo {
  name: string;
  tableName: string;
}

export function DbExplorer({ projectName, onClose }: DbExplorerProps) {
  const [entities, setEntities] = useState<EntityInfo[]>([]);
  const [selected, setSelected] = useState<string>('');
  const [result, setResult] = useState<QueryResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [question, setQuestion] = useState('');
  const [rawMode, setRawMode] = useState(false);
  const [rawSql, setRawSql] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  // Load entity list from project spec
  useEffect(() => {
    getProject(projectName).then(project => {
      if (!project?.validatedSpec?.entities) return;
      const infos: EntityInfo[] = project.validatedSpec.entities.map((e: { name: string }) => ({
        name: e.name,
        tableName: pluralize(toSnakeCase(e.name))
      }));
      setEntities(infos);
      if (infos.length > 0) selectTable(infos[0].tableName);
    }).catch(() => {});
  }, [projectName]);

  const selectTable = async (tableName: string) => {
    setSelected(tableName);
    setLoading(true);
    setResult(null);
    try {
      const res = await queryProject(projectName, `SELECT * FROM ${tableName} LIMIT 50`);
      setResult(res);
    } catch {
      setResult({ columns: [], rows: [], error: 'Failed to query table' });
    }
    setLoading(false);
  };

  const handleAsk = async () => {
    const q = (rawMode ? rawSql : question).trim();
    if (!q) return;
    setLoading(true);
    setResult(null);
    try {
      const res = rawMode
        ? await queryProject(projectName, q)
        : await nlQueryProject(projectName, q);
      setResult(res);
    } catch {
      setResult({ columns: [], rows: [], error: 'Query failed' });
    }
    setLoading(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleAsk(); }
  };

  return (
    <div className="fixed inset-0 z-50 flex">
      {/* Backdrop */}
      <div className="flex-1 bg-black/50" onClick={onClose} />

      {/* Panel */}
      <div className="w-[70%] max-w-5xl bg-gray-950 border-l border-gray-800 flex flex-col h-full shadow-2xl">

        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-gray-800 flex-shrink-0">
          <div className="flex items-center gap-3">
            <span className="text-white font-semibold text-sm">DB Explorer</span>
            <span className="text-xs text-gray-500 font-mono bg-gray-900 px-2 py-0.5 rounded">
              {projectName}
            </span>
          </div>
          <button
            onClick={onClose}
            className="text-gray-500 hover:text-gray-200 text-lg leading-none transition-colors"
          >
            ✕
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 overflow-hidden">

          {/* Left: table list */}
          <div className="w-44 flex-shrink-0 border-r border-gray-800 flex flex-col bg-gray-900/50">
            <div className="px-3 py-2 text-xs font-medium text-gray-500 uppercase tracking-widest border-b border-gray-800">
              Tables
            </div>
            <div className="flex-1 overflow-y-auto py-1">
              {entities.map(e => (
                <button
                  key={e.tableName}
                  onClick={() => selectTable(e.tableName)}
                  className={`w-full text-left px-3 py-2 text-xs transition-colors ${
                    selected === e.tableName
                      ? 'bg-indigo-600/20 text-indigo-300 border-r-2 border-indigo-500'
                      : 'text-gray-400 hover:bg-gray-800 hover:text-gray-200'
                  }`}
                >
                  <span className="text-gray-600 mr-1">▤</span> {e.tableName}
                </button>
              ))}
            </div>
          </div>

          {/* Right: results + query bar */}
          <div className="flex-1 flex flex-col overflow-hidden">

            {/* Results area */}
            <div className="flex-1 overflow-auto">
              {loading && (
                <div className="flex items-center justify-center h-32 text-gray-500 text-sm">
                  <span className="animate-spin mr-2">⟳</span> Running query...
                </div>
              )}

              {!loading && result?.error && (
                <div className="m-4 p-3 bg-red-950 border border-red-800 rounded-lg">
                  <p className="text-red-400 text-xs font-medium mb-1">Query error</p>
                  <p className="text-red-300 text-xs font-mono">{result.error}</p>
                </div>
              )}

              {!loading && result && !result.error && result.columns.length > 0 && (
                <div>
                  {/* SQL badge */}
                  {result.sql && (
                    <div className="px-4 py-2 border-b border-gray-800 bg-gray-900/30">
                      <p className="text-xs text-gray-500">
                        <span className="text-indigo-400 font-medium">SQL: </span>
                        <span className="font-mono">{result.sql}</span>
                      </p>
                    </div>
                  )}
                  {/* Table */}
                  <div className="overflow-x-auto">
                    <table className="min-w-full text-xs border-collapse">
                      <thead>
                        <tr className="bg-gray-900 border-b border-gray-800 sticky top-0">
                          {result.columns.map(col => (
                            <th
                              key={col}
                              className="text-left px-3 py-2 text-gray-400 font-medium whitespace-nowrap"
                            >
                              {col}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {result.rows.map((row, ri) => (
                          <tr
                            key={ri}
                            className="border-b border-gray-800/50 hover:bg-gray-800/30 transition-colors"
                          >
                            {row.map((cell, ci) => (
                              <td
                                key={ci}
                                className="px-3 py-2 text-gray-300 font-mono whitespace-nowrap"
                                title={cell}
                              >
                                {cell === '' ? (
                                  <span className="text-gray-600 italic">null</span>
                                ) : (
                                  cell
                                )}
                              </td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {result.rows.length === 0 && (
                      <p className="text-center text-gray-600 text-xs py-8">No rows found</p>
                    )}
                  </div>
                  <p className="text-xs text-gray-600 px-4 py-2 border-t border-gray-800">
                    {result.rows.length} row{result.rows.length !== 1 ? 's' : ''}
                  </p>
                </div>
              )}

              {!loading && !result && (
                <div className="flex items-center justify-center h-32 text-gray-600 text-sm">
                  Select a table or ask a question
                </div>
              )}
            </div>

            {/* Query bar */}
            <div className="border-t border-gray-800 p-3 bg-gray-900/30 flex-shrink-0">
              <div className="flex items-center gap-2 mb-2">
                <button
                  onClick={() => setRawMode(false)}
                  className={`text-xs px-2 py-1 rounded transition-colors ${
                    !rawMode ? 'bg-indigo-600 text-white' : 'text-gray-500 hover:text-gray-300'
                  }`}
                >
                  Ask in plain English
                </button>
                <button
                  onClick={() => setRawMode(true)}
                  className={`text-xs px-2 py-1 rounded transition-colors ${
                    rawMode ? 'bg-gray-700 text-white' : 'text-gray-500 hover:text-gray-300'
                  }`}
                >
                  Raw SQL
                </button>
              </div>

              {!rawMode ? (
                <div className="flex gap-2">
                  <input
                    ref={inputRef}
                    type="text"
                    value={question}
                    onChange={e => setQuestion(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder={`e.g. "Show jobs with budget over 1000" or "Who are the freelancers?"`}
                    className="flex-1 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-gray-200 text-xs placeholder-gray-600 focus:outline-none focus:border-indigo-500"
                  />
                  <button
                    onClick={handleAsk}
                    disabled={loading || !question.trim()}
                    className="px-4 py-2 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
                  >
                    {loading ? '⟳' : 'Ask →'}
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={rawSql}
                    onChange={e => setRawSql(e.target.value)}
                    onKeyDown={handleKeyDown}
                    placeholder="SELECT * FROM users WHERE ..."
                    className="flex-1 px-3 py-2 bg-gray-900 border border-gray-700 rounded-lg text-gray-200 text-xs font-mono placeholder-gray-600 focus:outline-none focus:border-gray-500"
                  />
                  <button
                    onClick={handleAsk}
                    disabled={loading || !rawSql.trim()}
                    className="px-4 py-2 bg-gray-700 hover:bg-gray-600 disabled:opacity-50 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap"
                  >
                    {loading ? '⟳' : 'Run →'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

function toSnakeCase(s: string): string {
  return s.replace(/([A-Z])/g, m => '_' + m.toLowerCase()).replace(/^_/, '');
}

function pluralize(word: string): string {
  if (word.endsWith('y') && !/[aeiou]y$/.test(word)) return word.slice(0, -1) + 'ies';
  if (/(?:s|sh|ch|x|z)$/.test(word)) return word + 'es';
  return word + 's';
}
