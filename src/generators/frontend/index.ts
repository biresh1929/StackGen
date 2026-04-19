import { ValidatedSpec, ValidatedEntity, ValidatedField } from '../../validator/types';
import { FileOutput } from '../../utils/file-writer';
import { toSnakeCase, tableNameFor, fieldToColumn, displayName } from '../shared';
import { FrontendResearch, LayoutType, EntityPageConfig, LandingPageCopy } from './research';
import { GeneratedPages } from './codegen';

export function generateFrontend(
  spec: ValidatedSpec,
  research?: FrontendResearch,
  pageConfigs?: EntityPageConfig[],
  landingCopy?: LandingPageCopy,
  generatedPages?: GeneratedPages,
  colorSchemeName?: string
): FileOutput[] {
  const files: FileOutput[] = [];

  const scheme = pickColorScheme(spec.projectName, colorSchemeName);

  // ── Structural / config files (always template-generated) ──────────────────
  files.push({ filePath: 'frontend/package.json', content: genPackageJson(spec) });
  files.push({ filePath: 'frontend/vite.config.ts', content: genViteConfig() });
  files.push({ filePath: 'frontend/tsconfig.json', content: genTsConfig() });
  files.push({ filePath: 'frontend/tsconfig.node.json', content: genTsConfigNode() });
  files.push({ filePath: 'frontend/index.html', content: genIndexHtml(spec) });
  files.push({ filePath: 'frontend/tailwind.config.js', content: genTailwindConfig() });
  files.push({ filePath: 'frontend/postcss.config.js', content: genPostcssConfig() });
  files.push({ filePath: 'frontend/Dockerfile', content: genDockerfile() });
  files.push({ filePath: 'frontend/nginx.conf', content: genNginxConf() });
  files.push({ filePath: 'frontend/.gitignore', content: 'node_modules\ndist\n' });
  files.push({ filePath: 'frontend/src/index.css', content: genIndexCss(scheme) });
  files.push({ filePath: 'frontend/src/main.tsx', content: genMain() });
  files.push({ filePath: 'frontend/src/App.tsx', content: genApp(spec) });
  files.push({ filePath: 'frontend/src/api/client.ts', content: genApiClient() });
  files.push({ filePath: 'frontend/src/components/Layout.tsx', content: genLayout(spec) });
  files.push({ filePath: 'frontend/src/pages/LoginPage.tsx', content: genLoginPage(spec) });
  files.push({ filePath: 'frontend/src/pages/RegisterPage.tsx', content: genRegisterPage(spec) });

  // ── shadcn/ui component library files ─────────────────────────────────────
  files.push({ filePath: 'frontend/src/lib/utils.ts', content: genLibUtils() });
  files.push({ filePath: 'frontend/src/components/ui/button.tsx', content: genUiButton() });
  files.push({ filePath: 'frontend/src/components/ui/badge.tsx', content: genUiBadge() });
  files.push({ filePath: 'frontend/src/components/ui/card.tsx', content: genUiCard() });
  files.push({ filePath: 'frontend/src/components/ui/input.tsx', content: genUiInput() });
  files.push({ filePath: 'frontend/src/components/ui/label.tsx', content: genUiLabel() });
  files.push({ filePath: 'frontend/src/components/ui/textarea.tsx', content: genUiTextarea() });
  files.push({ filePath: 'frontend/src/components/ui/select.tsx', content: genUiSelect() });
  files.push({ filePath: 'frontend/src/components/ui/table.tsx', content: genUiTable() });
  files.push({ filePath: 'frontend/src/components/ui/skeleton.tsx', content: genUiSkeleton() });
  files.push({ filePath: 'frontend/src/components/ui/separator.tsx', content: genUiSeparator() });
  files.push({ filePath: 'frontend/src/components/ui/alert.tsx', content: genUiAlert() });

  // ── AI-generated pages (or template fallback) ──────────────────────────────
  files.push({
    filePath: 'frontend/src/pages/LandingPage.tsx',
    content: generatedPages?.landing || genLandingPage(spec, research, landingCopy),
  });
  files.push({
    filePath: 'frontend/src/pages/DashboardPage.tsx',
    content: generatedPages?.dashboard || genDashboardPage(spec, pageConfigs ?? []),
  });

  for (const entity of spec.entities) {
    const aiPage = generatedPages?.entityPages[entity.name];
    if (aiPage) {
      files.push({ filePath: `frontend/src/pages/${entity.name}Page.tsx`, content: aiPage });
    } else {
      const layout = research?.entityLayouts.find(l => l.entityName.toLowerCase() === entity.name.toLowerCase());
      const config = pageConfigs?.find(c => c.entityName.toLowerCase() === entity.name.toLowerCase());
      const layoutType: LayoutType = layout?.layoutType ?? 'table';
      files.push({
        filePath: `frontend/src/pages/${entity.name}Page.tsx`,
        content: getEntityPageByLayout(entity, layoutType, config),
      });
    }
  }

  for (const entity of spec.entities) {
    const aiDetail = generatedPages?.entityDetailPages[entity.name];
    files.push({
      filePath: `frontend/src/pages/${entity.name}DetailPage.tsx`,
      content: aiDetail ?? genEntityDetailPage(entity, spec),
    });
  }

  return files;
}

// ── Color schemes ─────────────────────────────────────────────────────────────

// primary / primaryFg are HSL components for the dark-theme --primary CSS variable
interface ColorScheme {
  name: string;
  primary: string;    // e.g. "263 70% 75%"
  primaryFg: string;  // e.g. "263 70% 10%"
  // kept for LandingPage which hard-codes a hex glow colour
  hex: string;        // e.g. "#7c5cfc"
}

export const COLOR_SCHEMES: ColorScheme[] = [
  { name: 'violet',  primary: '263 70% 75%', primaryFg: '0 0% 5%', hex: '#7c5cfc' },
  { name: 'emerald', primary: '152 60% 52%', primaryFg: '0 0% 5%', hex: '#34c77b' },
  { name: 'rose',    primary: '350 89% 70%', primaryFg: '0 0% 5%', hex: '#f56565' },
  { name: 'amber',   primary: '38 92% 62%',  primaryFg: '0 0% 5%', hex: '#f6a21e' },
  { name: 'cyan',    primary: '187 85% 55%', primaryFg: '0 0% 5%', hex: '#22d3ee' },
  { name: 'teal',    primary: '174 77% 48%', primaryFg: '0 0% 5%', hex: '#2dd4bf' },
  { name: 'blue',    primary: '217 91% 67%', primaryFg: '0 0% 5%', hex: '#3b82f6' },
  { name: 'purple',  primary: '271 81% 72%', primaryFg: '0 0% 5%', hex: '#a855f7' },
  { name: 'pink',    primary: '330 78% 72%', primaryFg: '0 0% 5%', hex: '#ec4899' },
  { name: 'orange',  primary: '24 88% 62%',  primaryFg: '0 0% 5%', hex: '#f97316' },
  { name: 'sky',     primary: '199 89% 62%', primaryFg: '0 0% 5%', hex: '#38bdf8' },
  { name: 'lime',    primary: '84 76% 52%',  primaryFg: '0 0% 5%', hex: '#a3e635' },
  { name: 'fuchsia', primary: '292 84% 68%', primaryFg: '0 0% 5%', hex: '#e879f9' },
  { name: 'indigo',  primary: '239 84% 72%', primaryFg: '0 0% 5%', hex: '#6366f1' },
  { name: 'red',     primary: '3 89% 65%',   primaryFg: '0 0% 5%', hex: '#ef4444' },
  { name: 'yellow',  primary: '48 97% 58%',  primaryFg: '0 0% 5%', hex: '#eab308' },
  { name: 'green',   primary: '142 76% 52%', primaryFg: '0 0% 5%', hex: '#22c55e' },
  { name: 'plum',    primary: '262 83% 74%', primaryFg: '0 0% 5%', hex: '#9b59f7' },
  { name: 'glacier', primary: '188 86% 55%', primaryFg: '0 0% 5%', hex: '#22d3ee' },
  { name: 'sakura',  primary: '330 81% 70%', primaryFg: '0 0% 5%', hex: '#f472b6' },
];

export function pickColorScheme(projectName: string, overrideName?: string): ColorScheme {
  if (overrideName) {
    const found = COLOR_SCHEMES.find(c => c.name === overrideName);
    if (found) return found;
  }
  let hash = 0;
  for (let i = 0; i < projectName.length; i++) {
    hash = (hash * 31 + projectName.charCodeAt(i)) >>> 0;
  }
  return COLOR_SCHEMES[hash % COLOR_SCHEMES.length];
}

// ── Field helpers ─────────────────────────────────────────────────────────────

function tsTypeFor(f: ValidatedField): string {
  switch (f.type) {
    case 'string': case 'text': case 'uuid': return 'string';
    case 'integer': case 'float': return 'number';
    case 'boolean': return 'boolean';
    case 'datetime': return 'string';
    case 'enum': return (f.values ?? []).map(v => `'${v}'`).join(' | ') || 'string';
    default: return 'string';
  }
}

function defaultFormValue(f: ValidatedField): string {
  switch (f.type) {
    case 'boolean': return 'false';
    case 'enum': return f.values?.[0] ?? '';
    default: return '';
  }
}

function editFormValue(f: ValidatedField): string {
  const col = fieldToColumn(f.name);
  switch (f.type) {
    case 'boolean': return `String(item.${col} ?? false)`;
    case 'integer': case 'float': return `String(item.${col} ?? '')`;
    case 'datetime': return `item.${col} ? item.${col}.slice(0, 16) : ''`;
    default: return `String(item.${col} ?? '')`;
  }
}

function payloadConvert(f: ValidatedField): string {
  const col = fieldToColumn(f.name);
  switch (f.type) {
    case 'integer': return f.nullable
      ? `form.${col} !== '' ? parseInt(form.${col}, 10) : null`
      : `parseInt(form.${col}, 10) || 0`;
    case 'float': return f.nullable
      ? `form.${col} !== '' ? parseFloat(form.${col}) : null`
      : `parseFloat(form.${col}) || 0`;
    case 'boolean': return `form.${col} === 'true'`;
    case 'datetime': return f.nullable
      ? `form.${col} ? new Date(form.${col}).toISOString() : null`
      : `new Date(form.${col}).toISOString()`;
    default: return f.nullable
      ? `form.${col} || null`
      : `form.${col}`;
  }
}

const ENUM_BADGE_VARIANTS: Record<string, string> = {
  active: 'success',
  inactive: 'secondary',
  archived: 'secondary',
  draft: 'secondary',
  pending: 'warning',
  published: 'success',
  high: 'destructive',
  urgent: 'destructive',
  medium: 'warning',
  low: 'outline',
  done: 'success',
  completed: 'success',
  cancelled: 'destructive',
  canceled: 'destructive',
  rejected: 'destructive',
  open: 'info',
  closed: 'secondary',
  in_progress: 'info',
  new: 'info',
  approved: 'success',
};

function enumBadgeExpr(col: string): string {
  const map = JSON.stringify(ENUM_BADGE_VARIANTS);
  return `{(() => { const _m: Record<string,string> = ${map}; const _v = String(item.${col} ?? ''); if (!_v) return null; const _variant = (_m[_v] ?? 'outline') as 'default'|'secondary'|'destructive'|'outline'|'success'|'warning'|'info'; return <span className={\`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold \${_variant==='success'?'bg-emerald-500/15 text-emerald-400 border-transparent':_variant==='warning'?'bg-amber-500/15 text-amber-400 border-transparent':_variant==='destructive'?'bg-destructive/15 text-destructive border-transparent':_variant==='info'?'bg-blue-500/15 text-blue-400 border-transparent':_variant==='secondary'?'bg-secondary text-secondary-foreground border-transparent':'border-border text-foreground'}\`}>{_v}</span> })()}`;
}

function cellDisplay(f: ValidatedField): string {
  const col = fieldToColumn(f.name);
  switch (f.type) {
    case 'boolean': return `<span className={item.${col} ? 'inline-flex items-center rounded-full bg-emerald-500/15 text-emerald-400 border-transparent px-2.5 py-0.5 text-xs font-semibold' : 'inline-flex items-center rounded-full bg-secondary text-secondary-foreground border-transparent px-2.5 py-0.5 text-xs font-semibold'}>{item.${col} ? 'Yes' : 'No'}</span>`;
    case 'datetime': return `{item.${col} ? new Date(item.${col}).toLocaleDateString() : '—'}`;
    case 'enum': return enumBadgeExpr(col);
    default: return `{String(item.${col} ?? '—')}`;
  }
}

function fieldLabel(name: string): string {
  return name.replace(/([A-Z])/g, ' $1').replace(/_/g, ' ').trim();
}

const INPUT_CLS = `'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'`;
const SELECT_CLS = `'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'`;
const TEXTAREA_CLS = `'flex min-h-[80px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'`;

function genFormField(f: ValidatedField): string[] {
  const col = fieldToColumn(f.name);
  const label = fieldLabel(f.name);
  const onChange = `e => setForm(fm => ({...fm, ${col}: e.target.value}))`;
  const lines: string[] = [];

  lines.push(`              <div className="space-y-1.5">`);
  lines.push(`                <label className="text-sm font-medium capitalize">${label}</label>`);

  if (f.type === 'boolean') {
    lines.push(`                <select value={form.${col}} onChange={${onChange}} className={${SELECT_CLS}}>`);
    lines.push(`                  <option value="true">Yes</option>`);
    lines.push(`                  <option value="false">No</option>`);
    lines.push(`                </select>`);
  } else if (f.type === 'enum') {
    lines.push(`                <select value={form.${col}} onChange={${onChange}} className={${SELECT_CLS}}>`);
    for (const val of (f.values ?? [])) {
      lines.push(`                  <option value="${val}">${val}</option>`);
    }
    lines.push(`                </select>`);
  } else if (f.type === 'text') {
    lines.push(`                <textarea value={form.${col}} onChange={${onChange}} rows={3} className={${TEXTAREA_CLS}} />`);
  } else if (f.type === 'integer') {
    lines.push(`                <input type="number" step="1" value={form.${col}} onChange={${onChange}} className={${INPUT_CLS}} />`);
  } else if (f.type === 'float') {
    lines.push(`                <input type="number" step="0.01" value={form.${col}} onChange={${onChange}} className={${INPUT_CLS}} />`);
  } else if (f.type === 'datetime') {
    lines.push(`                <input type="datetime-local" value={form.${col}} onChange={${onChange}} className={${INPUT_CLS}} />`);
  } else {
    lines.push(`                <input type="text" value={form.${col}} onChange={${onChange}} className={${INPUT_CLS}} />`);
  }

  lines.push(`              </div>`);
  return lines;
}

// ── Entity page ───────────────────────────────────────────────────────────────

const SENSITIVE_FIELD_PATTERNS = ['password', 'hash', 'secret', 'token', 'api_key', 'apikey'];

// ── Field finders ─────────────────────────────────────────────────────────────

// ── Template fallback for repair step ─────────────────────────────────────────

export function generateTemplatePage(
  entity: ValidatedEntity,
  isDetail: boolean,
  spec: ValidatedSpec,
  research?: FrontendResearch,
  pageConfigs?: EntityPageConfig[]
): string {
  if (isDetail) return genEntityDetailPage(entity, spec);
  const layout = research?.entityLayouts.find(l => l.entityName.toLowerCase() === entity.name.toLowerCase());
  const config  = pageConfigs?.find(c => c.entityName.toLowerCase() === entity.name.toLowerCase());
  return getEntityPageByLayout(entity, layout?.layoutType ?? 'table', config);
}

export function generateTemplateDashboard(spec: ValidatedSpec, pageConfigs: EntityPageConfig[] = []): string {
  return genDashboardPage(spec, pageConfigs);
}

export function generateTemplateLanding(spec: ValidatedSpec, research?: FrontendResearch): string {
  return genLandingPage(spec, research);
}

function findStatusField(entity: ValidatedEntity): ValidatedField | null {
  const names = ['status', 'state', 'stage', 'phase', 'priority'];
  return entity.fields.find(f => f.type === 'enum' && names.some(n => f.name.toLowerCase().includes(n))) ?? null;
}

function findTitleField(entity: ValidatedEntity): ValidatedField | null {
  const names = ['title', 'name', 'subject', 'heading', 'label'];
  return entity.fields.find(f =>
    (f.type === 'string' || f.type === 'text') &&
    names.some(n => f.name.toLowerCase().includes(n))
  ) ?? null;
}

function findBodyField(entity: ValidatedEntity): ValidatedField | null {
  const names = ['body', 'content', 'description', 'text', 'message', 'summary'];
  return entity.fields.find(f =>
    (f.type === 'string' || f.type === 'text') &&
    names.some(n => f.name.toLowerCase().includes(n))
  ) ?? null;
}

// ── Layout dispatcher ─────────────────────────────────────────────────────────

function getEntityPageByLayout(entity: ValidatedEntity, layoutType: LayoutType, config?: EntityPageConfig): string {
  switch (layoutType) {
    case 'kanban': return genKanbanPage(entity, config);
    case 'cards': return genCardsPage(entity, config);
    case 'timeline': return genTimelinePage(entity, config);
    default: return genEntityPage(entity, config);
  }
}

// ── Date helper ───────────────────────────────────────────────────────────────

function genDateHelper(): string {
  return `function _relDate(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const diff = Math.floor((now.getTime() - d.getTime()) / 1000)
  if (diff < 60) return 'just now'
  if (diff < 3600) return Math.floor(diff/60) + 'm ago'
  if (diff < 86400) return Math.floor(diff/3600) + 'h ago'
  if (diff < 604800) return Math.floor(diff/86400) + 'd ago'
  return d.toLocaleDateString()
}`;
}

// ── Kanban page ───────────────────────────────────────────────────────────────

function genKanbanPage(entity: ValidatedEntity, config?: EntityPageConfig): string {
  return genEntityPage(entity, config);
}

// ── Cards page ────────────────────────────────────────────────────────────────

function genCardsPage(entity: ValidatedEntity, config?: EntityPageConfig): string {
  return genEntityPage(entity, config);
}

// ── Timeline page ─────────────────────────────────────────────────────────────

function genTimelinePage(entity: ValidatedEntity, config?: EntityPageConfig): string {
  return genEntityPage(entity, config);
}


function isSensitiveField(name: string): boolean {
  const lower = name.toLowerCase().replace(/_/g, '');
  return SENSITIVE_FIELD_PATTERNS.some(p => lower.includes(p.replace(/_/g, '')));
}

function genEntityPage(entity: ValidatedEntity, config?: EntityPageConfig): string {
  const customFields = entity.fields.filter(f =>
    !['id', 'createdAt', 'updatedAt'].includes(f.name) && !isSensitiveField(f.name)
  );
  const apiPath = tableNameFor(entity.name);
  const typeName = entity.name;

  // Config-driven fields
  const pageTitle = config?.pageTitle ?? displayName(entity.name);
  const createButtonText = config?.createButtonText ?? `+ Add ${displayName(entity.name)}`;
  const emptyStateTitle = config?.emptyStateTitle ?? `No ${displayName(entity.name)}s yet`;
  const emptyStateBody = config?.emptyStateBody ?? `Click the button above to add your first ${displayName(entity.name)}.`;
  const configDateCol = config?.dateField ? fieldToColumn(config.dateField) : null;
  const hasDateHelper = !!configDateCol;

  // Interface
  const interfaceLines = [
    `interface ${typeName} {`,
    `  id: string`,
    ...customFields.map(f => {
      const opt = f.nullable ? '?' : '';
      return `  ${fieldToColumn(f.name)}${opt}: ${tsTypeFor(f)}`;
    }),
    `  created_at: string`,
    `  updated_at: string`,
    `}`,
  ];

  // EMPTY_FORM
  const emptyFormLines = [
    `const EMPTY_FORM: Record<string, string> = {`,
    ...customFields.map(f => `  ${fieldToColumn(f.name)}: '${defaultFormValue(f)}',`),
    `}`,
  ];

  // Table headers
  const tableHeaders = customFields.map(f =>
    `              <th>${fieldLabel(f.name)}</th>`
  );
  tableHeaders.push(`              <th>Created</th>`);
  tableHeaders.push(`              <th></th>`);
  tableHeaders.push(`              <th></th>`);

  // Table cells
  const tableCells = customFields.map(f =>
    `                <td>${cellDisplay(f)}</td>`
  );
  tableCells.push(configDateCol
    ? `                <td>{_relDate(item.${configDateCol})}</td>`
    : `                <td>{new Date(item.created_at ?? '').toLocaleDateString()}</td>`);
  tableCells.push(`                <td><a href={\`/${apiPath}/\${item.id}\`} className="link link-primary text-xs">View →</a></td>`);

  // Edit form init
  const editFormInit = customFields.map(f =>
    `      ${fieldToColumn(f.name)}: ${editFormValue(f)},`
  );

  // Payload
  const payloadFields = customFields.map(f =>
    `        ${fieldToColumn(f.name)}: ${payloadConvert(f)},`
  );

  // Form inputs
  const formInputs: string[] = [];
  for (const f of customFields) {
    formInputs.push(...genFormField(f));
  }

  const thCls = `'h-10 px-4 text-left align-middle text-xs font-medium text-muted-foreground uppercase tracking-wide'`;
  const tdCls = `'px-4 py-3 align-middle text-sm'`;

  const tableHeadCells = customFields.map(f =>
    `              <th className={${thCls}}>${fieldLabel(f.name)}</th>`
  );
  tableHeadCells.push(`              <th className={${thCls}}>Created</th>`);
  tableHeadCells.push(`              <th className="w-20"></th>`);

  const tableBodyCells = customFields.map(f =>
    `                <td className={${tdCls}}>${cellDisplay(f)}</td>`
  );
  tableBodyCells.push(configDateCol
    ? `                <td className={${tdCls}} >{_relDate(item.${configDateCol})}</td>`
    : `                <td className={${tdCls}}>{item.created_at ? new Date(item.created_at).toLocaleDateString() : '—'}</td>`);

  const payloadObj = payloadFields.join('\n');
  const editInit   = editFormInit.join('\n');
  const formInputsStr = formInputs.join('\n');

  return `import { useState, useEffect, useCallback } from 'react'
import { useNavigate } from 'react-router-dom'
import { Pencil, Trash2, Plus, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { api } from '../api/client'
${hasDateHelper ? genDateHelper() : ''}

${interfaceLines.join('\n')}

${emptyFormLines.join('\n')}

export default function ${typeName}Page() {
  const navigate = useNavigate()
  const [items, setItems] = useState<${typeName}[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [pages, setPages] = useState(1)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [modal, setModal] = useState<'create' | 'edit' | null>(null)
  const [editing, setEditing] = useState<${typeName} | null>(null)
  const [form, setForm] = useState<Record<string, string>>(EMPTY_FORM)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)

  const fetchData = useCallback(async () => {
    setLoading(true); setError(null)
    try {
      const data = await api.get<{ items: ${typeName}[]; total: number; pages: number }>(\`/${apiPath}?page=\${page}&limit=20\`)
      setItems(data.items ?? []); setTotal(data.total ?? 0); setPages(data.pages ?? 1)
    } catch (e) { setError(String(e)) }
    finally { setLoading(false) }
  }, [page])

  useEffect(() => { fetchData() }, [fetchData])

  const openCreate = () => { setEditing(null); setForm(EMPTY_FORM); setSaveError(null); setModal('create') }
  const openEdit = (item: ${typeName}) => {
    setEditing(item)
    setForm({
${editInit}
    })
    setSaveError(null); setModal('edit')
  }

  const handleDelete = async (id: string) => {
    if (!window.confirm('Delete this item?')) return
    try { await api.del(\`/${apiPath}/\${id}\`); fetchData() }
    catch (e) { alert(String(e)) }
  }

  const handleSubmit = async () => {
    setSaving(true); setSaveError(null)
    try {
      const payload = {
${payloadObj}
      }
      if (modal === 'create') await api.post('/${apiPath}', payload)
      else await api.put(\`/${apiPath}/\${editing!.id}\`, payload)
      setModal(null); fetchData()
    } catch (e) { setSaveError(String(e)) }
    finally { setSaving(false) }
  }

  return (
    <div className="flex flex-col h-full">
      {/* Header */}
      <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
        <div>
          <h1 className="text-lg font-semibold">${pageTitle}</h1>
          {!loading && <p className="text-xs text-muted-foreground mt-0.5">{total} record{total !== 1 ? 's' : ''}</p>}
        </div>
        <button onClick={openCreate}
          className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-primary text-primary-foreground text-xs font-medium hover:bg-primary/90 transition-colors">
          <Plus className="w-3.5 h-3.5" />${createButtonText}
        </button>
      </div>

      {/* Error */}
      {error && (
        <div className="mx-6 mt-4 px-4 py-3 rounded-lg border border-destructive/30 bg-destructive/10 text-destructive text-sm">{error}</div>
      )}

      {/* Table area */}
      <div className="flex-1 overflow-auto">
        {loading ? (
          <div className="p-6 space-y-2">
            {[...Array(6)].map((_, i) => (
              <div key={i} className="h-10 rounded-lg bg-muted animate-pulse" />
            ))}
          </div>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-64 gap-3 text-center">
            <div className="w-12 h-12 rounded-full bg-muted flex items-center justify-center text-xl">📭</div>
            <p className="font-medium text-sm">${emptyStateTitle}</p>
            <p className="text-xs text-muted-foreground">${emptyStateBody}</p>
            <button onClick={openCreate}
              className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-input bg-background text-xs font-medium hover:bg-accent transition-colors mt-1">
              <Plus className="w-3.5 h-3.5" /> Create one
            </button>
          </div>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/40">
              <tr>
${tableHeadCells.join('\n')}
              </tr>
            </thead>
            <tbody>
              {items.map(item => (
                <tr key={item.id} className="border-b border-border hover:bg-muted/30 transition-colors group">
${tableBodyCells.join('\n')}
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      <button
                        onClick={() => navigate(\`/${apiPath}/\${item.id}\`)}
                        className="h-7 px-2 text-xs rounded-md hover:bg-accent transition-colors text-muted-foreground hover:text-foreground"
                        title="View">
                        View
                      </button>
                      <button
                        onClick={() => openEdit(item)}
                        className="h-7 w-7 flex items-center justify-center rounded-md hover:bg-accent transition-colors text-muted-foreground hover:text-foreground"
                        title="Edit">
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => handleDelete(item.id)}
                        className="h-7 w-7 flex items-center justify-center rounded-md hover:bg-destructive/10 transition-colors text-muted-foreground hover:text-destructive"
                        title="Delete">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Pagination */}
      {pages > 1 && (
        <div className="flex items-center justify-between px-6 py-3 border-t border-border text-sm text-muted-foreground flex-shrink-0">
          <span>{total} records</span>
          <div className="flex items-center gap-2">
            <button
              disabled={page <= 1}
              onClick={() => setPage(p => p - 1)}
              className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-accent disabled:opacity-40 transition-colors">
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span>Page {page} of {pages}</span>
            <button
              disabled={page >= pages}
              onClick={() => setPage(p => p + 1)}
              className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-accent disabled:opacity-40 transition-colors">
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Create / Edit Dialog */}
      {modal && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={() => setModal(null)} />
          <div className="relative w-full max-w-lg rounded-xl border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <h2 className="font-semibold text-base">
                {modal === 'create' ? 'New ${displayName(entity.name)}' : 'Edit ${displayName(entity.name)}'}
              </h2>
              <button onClick={() => setModal(null)}
                className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-accent transition-colors text-muted-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-6 py-5 space-y-4 max-h-[60vh] overflow-y-auto">
${formInputsStr}
            </div>
            {saveError && (
              <div className="mx-6 mb-2 px-3 py-2 rounded-md bg-destructive/10 text-destructive text-sm border border-destructive/20">{saveError}</div>
            )}
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-border">
              <button onClick={() => setModal(null)}
                className="h-9 px-4 rounded-md text-sm font-medium hover:bg-accent transition-colors">
                Cancel
              </button>
              <button onClick={handleSubmit} disabled={saving}
                className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors">
                {saving ? 'Saving…' : modal === 'create' ? 'Create' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
`;
}


// ── Dashboard page ────────────────────────────────────────────────────────────

function genDashboardPage(spec: ValidatedSpec, pageConfigs: EntityPageConfig[]): string {
  const nonUserEntities = spec.entities.filter(e => e.name.toLowerCase() !== 'user');
  const recentEntities = nonUserEntities.slice(0, 2);

  const countFetches = nonUserEntities.map((e) => {
    const path = tableNameFor(e.name);
    return `      api.get<{items:any[],total:number}>('/${path}?page=1&limit=1').catch(() => ({items:[],total:0})) as Promise<{items:any[],total:number}>,`;
  });

  const recentFetches = recentEntities.map((e) => {
    const path = tableNameFor(e.name);
    return `      api.get<{items:any[],total:number}>('/${path}?page=1&limit=5').catch(() => ({items:[],total:0})) as Promise<{items:any[],total:number}>,`;
  });

  const countAssignments = nonUserEntities.map((e, i) => {
    return `      newCounts['${e.name}'] = (results[${i}] as {total:number}).total ?? 0`;
  });

  const recentAssignments = recentEntities.map((_e, i) => {
    const setFn = i === 0 ? 'setRecentA' : 'setRecentB';
    const idx = nonUserEntities.length + i;
    return `      ${setFn}((results[${idx}] as {items:any[]}).items ?? [])`;
  });

  const metricCards = nonUserEntities.map(e => {
    const config = pageConfigs.find(c => c.entityName.toLowerCase() === e.name.toLowerCase());
    const path = tableNameFor(e.name);
    const description = config?.pageDescription ?? entityBrief(e.name);
    const title = config?.pageTitle ?? displayName(e.name);
    const iconName = lucideIcon(e.name);
    return [
      `        <a href="/${path}" className="flex flex-col gap-3 p-5 rounded-xl border border-border bg-card hover:bg-accent/50 transition-all group no-underline">`,
      `          <div className="flex items-center justify-between">`,
      `            <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">${title}</span>`,
      `            <${iconName} className="w-4 h-4 text-muted-foreground group-hover:text-primary transition-colors" />`,
      `          </div>`,
      `          <div className="text-3xl font-bold">`,
      `            {loading ? <span className="inline-block w-12 h-8 rounded-md bg-muted animate-pulse" /> : (counts['${e.name}'] ?? 0)}`,
      `          </div>`,
      `          <p className="text-xs text-muted-foreground line-clamp-1">${description}</p>`,
      `        </a>`,
    ].join('\n');
  });

  const recentSections = recentEntities.map((e, i) => {
    const config = pageConfigs.find(c => c.entityName.toLowerCase() === e.name.toLowerCase());
    const path = tableNameFor(e.name);
    const title = config?.pageTitle ?? displayName(e.name);
    const primaryFieldCol = config?.primaryField ? fieldToColumn(config.primaryField) : null;
    const dateFieldCol = config?.dateField ? fieldToColumn(config.dateField) : null;
    const recentVar = i === 0 ? 'recentA' : 'recentB';
    const displayExpr = primaryFieldCol
      ? `String(item.${primaryFieldCol} ?? item.id ?? '')`
      : `String(item.title ?? item.name ?? item.subject ?? item.id ?? '')`;
    const dateExpr = dateFieldCol
      ? `item.${dateFieldCol} ? new Date(item.${dateFieldCol} ?? '').toLocaleDateString() : ''`
      : `item.created_at ? new Date(item.created_at ?? '').toLocaleDateString() : ''`;
    return [
      `        <div className="rounded-xl border border-border bg-card overflow-hidden">`,
      `          <div className="flex items-center justify-between px-4 py-3 border-b border-border">`,
      `            <h3 className="text-sm font-semibold">Recent ${title}</h3>`,
      `            <a href="/${path}" className="text-xs text-primary hover:underline">View all →</a>`,
      `          </div>`,
      `          {loading ? (`,
      `            <div className="p-4 space-y-2">{[...Array(3)].map((_,i) => <div key={i} className="h-7 rounded-md bg-muted animate-pulse" />)}</div>`,
      `          ) : ${recentVar}.length === 0 ? (`,
      `            <p className="px-4 py-6 text-sm text-muted-foreground text-center">No items yet</p>`,
      `          ) : (`,
      `            <div className="divide-y divide-border">`,
      `              {${recentVar}.map((item: any) => (`,
      `                <div key={item.id} className="flex items-center justify-between px-4 py-2.5 hover:bg-accent/50 transition-colors">`,
      `                  <span className="text-sm truncate flex-1">{${displayExpr}}</span>`,
      `                  <span className="text-xs text-muted-foreground ml-3 flex-shrink-0">{${dateExpr}}</span>`,
      `                </div>`,
      `              ))}`,
      `            </div>`,
      `          )}`,
      `        </div>`,
    ].join('\n');
  });

  const iconNames = ['TrendingUp', ...nonUserEntities.map(e => lucideIcon(e.name))];
  const uniqueIcons = [...new Set(iconNames)].join(', ');
  const cols = Math.min(nonUserEntities.length, 4);
  const recentCols = Math.min(recentSections.length, 2);

  const lines: string[] = [
    `import { useState, useEffect } from 'react'`,
    `import { ${uniqueIcons} } from 'lucide-react'`,
    `import { api } from '../api/client'`,
    ``,
    `export default function DashboardPage() {`,
    `  const [counts, setCounts] = useState<Record<string, number>>({})`,
    `  const [recentA, setRecentA] = useState<any[]>([])`,
    `  const [recentB, setRecentB] = useState<any[]>([])`,
    `  const [loading, setLoading] = useState(true)`,
    ``,
    `  useEffect(() => {`,
    `    Promise.all([`,
    ...countFetches,
    ...recentFetches,
    `    ]).then((results) => {`,
    `      const newCounts: Record<string, number> = {}`,
    ...countAssignments,
    `      setCounts(newCounts)`,
    ...recentAssignments,
    `      setLoading(false)`,
    `    }).catch(() => setLoading(false))`,
    `  }, [])`,
    ``,
    `  return (`,
    `    <div className="h-full overflow-auto p-6">`,
    `      <div className="mb-8">`,
    `        <h1 className="text-xl font-semibold">${spec.projectName}</h1>`,
    `        <p className="text-sm text-muted-foreground mt-0.5">Overview · {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>`,
    `      </div>`,
    ``,
    `      <div className="grid grid-cols-2 lg:grid-cols-${cols} gap-4 mb-8">`,
    ...metricCards,
    `      </div>`,
    ``,
    ...(recentSections.length > 0 ? [
      `      <div className="grid grid-cols-1 lg:grid-cols-${recentCols} gap-4">`,
      ...recentSections,
      `      </div>`,
    ] : []),
    `    </div>`,
    `  )`,
    `}`,
  ];

  return lines.join('\n');
}


// ── Entity detail page ────────────────────────────────────────────────────────

function genEntityDetailPage(entity: ValidatedEntity, spec: ValidatedSpec): string {
  const typeName = entity.name;
  const apiPath = tableNameFor(entity.name);

  const displayFields = entity.fields.filter(f =>
    !SENSITIVE_FIELD_PATTERNS.some(p => f.name.toLowerCase().includes(p)) &&
    f.type !== 'uuid'
  );

  const titleField = findTitleField(entity);
  const statusField = findStatusField(entity);

  const childRels = (spec.relationships ?? []).filter(r =>
    r.from.toLowerCase() === entity.name.toLowerCase() &&
    (r.type === 'one-to-many' || r.type === 'many-to-many')
  );

  const tsFields = displayFields.map(f =>
    `  ${fieldToColumn(f.name)}?: ${tsTypeFor(f)}`
  ).join('\n');

  const editFormInit = displayFields.map(f =>
    `      ${fieldToColumn(f.name)}: ${editFormValue(f).replace(/\bitem\b/g, 'data')},`
  ).join('\n');

  const payloadFields = displayFields.map(f =>
    `        ${fieldToColumn(f.name)}: ${payloadConvert(f)},`
  ).join('\n');

  const titleExpr = titleField
    ? `item.${fieldToColumn(titleField.name)} ?? \`#\${item.id}\``
    : `(item as any).title ?? (item as any).name ?? (item as any).subject ?? \`#\${item.id}\``;

  const statusExpr = statusField
    ? `item.${fieldToColumn(statusField.name)}`
    : null;

  const relatedState = childRels.map(r =>
    `  const [related${r.to}, setRelated${r.to}] = useState<any[]>([])`
  ).join('\n');

  const fkCol = `${fieldToColumn(entity.name)}_id`;
  const relatedFetches = childRels.map(r => {
    const relPath = tableNameFor(r.to);
    return `    api.get<{items:any[],total:number}>(\`/${relPath}?${fkCol}=\${id}&limit=20\`).then(r => setRelated${r.to}(r.items ?? [])).catch(() => {})`;
  }).join('\n');

  const badgeMap = JSON.stringify(ENUM_BADGE_VARIANTS);
  const vc = `_vt==='success'?'bg-emerald-500/15 text-emerald-400 border-transparent':_vt==='warning'?'bg-amber-500/15 text-amber-400 border-transparent':_vt==='destructive'?'bg-destructive/15 text-destructive border-transparent':_vt==='info'?'bg-blue-500/15 text-blue-400 border-transparent':_vt==='secondary'?'bg-secondary text-secondary-foreground border-transparent':'border-border text-foreground'`;

  const fieldRows = displayFields.map(f => {
    const col = fieldToColumn(f.name);
    const label = fieldLabel(f.name);
    let valExpr: string;
    if (f.type === 'datetime') {
      valExpr = `{item.${col} ? new Date(String(item.${col})).toLocaleString() : '—'}`;
    } else if (f.type === 'boolean') {
      valExpr = `{(() => { const _v = item.${col}; return <span className={\`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border \${_v ? 'bg-emerald-500/15 text-emerald-400 border-transparent' : 'bg-secondary text-secondary-foreground border-transparent'}\`}>{_v ? 'Yes' : 'No'}</span>; })()}`;
    } else if (f.type === 'enum') {
      valExpr = `{(() => { const _m: Record<string,string> = ${badgeMap}; const _v = String(item.${col} ?? ''); if (!_v) return <span className="text-muted-foreground">—</span>; const _vt = _m[_v] ?? 'outline'; return <span className={\`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border \${${vc}}\`}>{_v}</span>; })()}`;
    } else {
      valExpr = `{String(item.${col} ?? '—')}`;
    }
    return `            <div className="flex items-start justify-between gap-4 py-3 border-b border-border last:border-0">
              <dt className="text-sm text-muted-foreground capitalize min-w-[120px] flex-shrink-0">${label}</dt>
              <dd className="text-sm font-medium text-right break-all">${valExpr}</dd>
            </div>`;
  }).join('\n');

  const formFieldsCode = displayFields.map(f => genFormField(f)).flat().join('\n');

  const relatedSections = childRels.map(r => {
    const relPath = tableNameFor(r.to);
    return `          <div className="rounded-xl border border-border bg-card overflow-hidden">
            <div className="flex items-center justify-between px-4 py-3 border-b border-border">
              <h3 className="text-sm font-semibold">${displayName(r.to)}</h3>
              <a href="/${relPath}" className="text-xs text-primary hover:underline">View all →</a>
            </div>
            {related${r.to}.length === 0 ? (
              <p className="px-4 py-6 text-sm text-muted-foreground text-center">None yet</p>
            ) : (
              <div className="divide-y divide-border">
                {related${r.to}.map((rel: any) => (
                  <a key={rel.id} href={\`/${relPath}/\${rel.id}\`}
                    className="flex items-center px-4 py-2.5 hover:bg-accent transition-colors text-sm">
                    {rel.title ?? rel.name ?? rel.subject ?? \`#\${rel.id}\`}
                  </a>
                ))}
              </div>
            )}
          </div>`;
  }).join('\n');

  const hasRelated = childRels.length > 0;
  const entityInitials = entity.name.slice(0, 2).toUpperCase();

  const statusBadgeExpr = statusExpr
    ? `{(() => { const _m: Record<string,string> = ${badgeMap}; const _v = String(${statusExpr} ?? ''); if (!_v) return null; const _vt = _m[_v] ?? 'outline'; return <span className={\`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold border \${${vc}}\`}>{_v}</span>; })()}`
    : '';

  return `import { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { ArrowLeft, Pencil, Trash2, X } from 'lucide-react'
import { api } from '../api/client'

interface ${typeName} {
  id: string | number
${tsFields}
}

export default function ${typeName}DetailPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [item, setItem] = useState<${typeName} | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [editing, setEditing] = useState(false)
  const [form, setForm] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [deleting, setDeleting] = useState(false)
${relatedState}

  const load = () => {
    if (!id) return
    setLoading(true)
    api.get<${typeName}>(\`/${apiPath}/\${id}\`)
      .then(data => {
        setItem(data)
        setForm({
${editFormInit}
        })
        setLoading(false)
      })
      .catch(() => { setNotFound(true); setLoading(false) })
${relatedFetches}
  }

  useEffect(() => { load() }, [id])

  const handleSave = async () => {
    setSaving(true); setSaveError(null)
    try {
      const payload = {
${payloadFields}
      }
      await api.put(\`/${apiPath}/\${id}\`, payload)
      setEditing(false); load()
    } catch (e) { setSaveError(String(e)) }
    finally { setSaving(false) }
  }

  const handleDelete = async () => {
    if (!window.confirm('Delete this item permanently?')) return
    setDeleting(true)
    try { await api.del(\`/${apiPath}/\${id}\`); navigate('/${apiPath}') }
    catch (e) { alert(String(e)); setDeleting(false) }
  }

  if (loading) return (
    <div className="flex flex-col gap-3 p-6 max-w-2xl">
      <div className="h-8 w-48 rounded-lg bg-muted animate-pulse" />
      <div className="h-48 rounded-xl bg-muted animate-pulse" />
    </div>
  )

  if (notFound || !item) return (
    <div className="flex flex-col items-center justify-center h-64 gap-3">
      <p className="text-muted-foreground">Record not found</p>
      <button onClick={() => navigate('/${apiPath}')}
        className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-input bg-background text-xs font-medium hover:bg-accent transition-colors">
        <ArrowLeft className="w-3.5 h-3.5" /> Back to ${displayName(entity.name)}
      </button>
    </div>
  )

  return (
    <div className="h-full overflow-auto">
      <div className="flex items-center justify-between px-6 py-4 border-b border-border flex-shrink-0">
        <div className="flex items-center gap-3">
          <button onClick={() => navigate('/${apiPath}')}
            className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-accent transition-colors text-muted-foreground">
            <ArrowLeft className="w-4 h-4" />
          </button>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/15 flex items-center justify-center flex-shrink-0">
              <span className="text-primary text-xs font-bold">${entityInitials}</span>
            </div>
            <div>
              <h1 className="text-sm font-semibold leading-tight">{String(${titleExpr})}</h1>
              <div className="flex items-center gap-2 mt-0.5">
                ${statusBadgeExpr}
                <span className="text-xs text-muted-foreground">#{item.id}</span>
              </div>
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setEditing(true)}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md border border-input bg-background text-xs font-medium hover:bg-accent transition-colors">
            <Pencil className="w-3.5 h-3.5" /> Edit
          </button>
          <button onClick={handleDelete} disabled={deleting}
            className="inline-flex items-center gap-1.5 h-8 px-3 rounded-md bg-destructive/10 text-destructive text-xs font-medium hover:bg-destructive/20 disabled:opacity-50 transition-colors">
            <Trash2 className="w-3.5 h-3.5" />
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>

      <div className="p-6 grid grid-cols-1 ${hasRelated ? 'lg:grid-cols-3' : ''} gap-6">
        <div className="${hasRelated ? 'lg:col-span-2' : ''}">
          <div className="rounded-xl border border-border bg-card">
            <div className="px-5 py-3 border-b border-border">
              <h2 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Details</h2>
            </div>
            <dl className="px-5">
${fieldRows}
            </dl>
          </div>
        </div>
        ${hasRelated ? `<div className="space-y-4">
${relatedSections}
        </div>` : ''}
      </div>

      {editing && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-4">
          <div className="fixed inset-0 bg-background/80 backdrop-blur-sm" onClick={() => { setEditing(false); setSaveError(null) }} />
          <div className="relative w-full max-w-lg rounded-xl border border-border bg-card shadow-2xl">
            <div className="flex items-center justify-between px-6 py-4 border-b border-border">
              <h2 className="font-semibold text-base">Edit ${displayName(entity.name)}</h2>
              <button onClick={() => { setEditing(false); setSaveError(null) }}
                className="h-8 w-8 flex items-center justify-center rounded-md hover:bg-accent transition-colors text-muted-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="px-6 py-5 space-y-4 max-h-[60vh] overflow-y-auto">
${formFieldsCode}
            </div>
            {saveError && (
              <div className="mx-6 mb-2 px-3 py-2 rounded-md bg-destructive/10 text-destructive text-sm border border-destructive/20">{saveError}</div>
            )}
            <div className="flex justify-end gap-2 px-6 py-4 border-t border-border">
              <button onClick={() => { setEditing(false); setSaveError(null) }}
                className="h-9 px-4 rounded-md text-sm font-medium hover:bg-accent transition-colors">
                Cancel
              </button>
              <button onClick={handleSave} disabled={saving}
                className="h-9 px-4 rounded-md bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90 disabled:opacity-50 transition-colors">
                {saving ? 'Saving…' : 'Save changes'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
`;
}


// ── CSS ───────────────────────────────────────────────────────────────────────

function genIndexCss(scheme: ColorScheme): string {
  return `@tailwind base;
@tailwind components;
@tailwind utilities;

@layer base {
  :root {
    --background: 0 0% 100%;
    --foreground: 222 47% 11%;
    --card: 0 0% 100%;
    --card-foreground: 222 47% 11%;
    --popover: 0 0% 100%;
    --popover-foreground: 222 47% 11%;
    --primary: ${scheme.primary};
    --primary-foreground: ${scheme.primaryFg};
    --secondary: 210 40% 96%;
    --secondary-foreground: 222 47% 11%;
    --muted: 210 40% 96%;
    --muted-foreground: 215 16% 47%;
    --accent: 210 40% 96%;
    --accent-foreground: 222 47% 11%;
    --destructive: 0 84% 60%;
    --destructive-foreground: 210 40% 98%;
    --border: 214 32% 91%;
    --input: 214 32% 91%;
    --ring: ${scheme.primary};
    --radius: 0.5rem;
    --sidebar: 222 47% 97%;
    --sidebar-foreground: 222 47% 20%;
    --sidebar-border: 214 32% 91%;
    --sidebar-accent: 210 40% 93%;
    --sidebar-accent-foreground: 222 47% 11%;
  }
  .dark {
    --background: 222 47% 5%;
    --foreground: 210 40% 97%;
    --card: 222 47% 8%;
    --card-foreground: 210 40% 97%;
    --popover: 222 47% 8%;
    --popover-foreground: 210 40% 97%;
    --primary: ${scheme.primary};
    --primary-foreground: ${scheme.primaryFg};
    --secondary: 217 33% 15%;
    --secondary-foreground: 210 40% 97%;
    --muted: 217 33% 15%;
    --muted-foreground: 215 20% 55%;
    --accent: 217 33% 17%;
    --accent-foreground: 210 40% 97%;
    --destructive: 0 63% 35%;
    --destructive-foreground: 210 40% 97%;
    --border: 217 33% 17%;
    --input: 217 33% 17%;
    --ring: ${scheme.primary};
    --sidebar: 222 47% 4%;
    --sidebar-foreground: 210 40% 85%;
    --sidebar-border: 217 33% 13%;
    --sidebar-accent: 217 33% 13%;
    --sidebar-accent-foreground: 210 40% 97%;
  }
}

@layer base {
  * { @apply border-border; box-sizing: border-box; }
  body { @apply bg-background text-foreground; margin: 0; }
  *, *::before, *::after { box-sizing: border-box; }
}
`;
}

// ── Static files ──────────────────────────────────────────────────────────────

function genPackageJson(spec: ValidatedSpec): string {
  return JSON.stringify({
    name: toSnakeCase(spec.projectName).replace(/_/g, '-') + '-frontend',
    version: '0.1.0',
    private: true,
    scripts: {
      dev: 'vite',
      build: 'tsc && vite build',
      preview: 'vite preview'
    },
    dependencies: {
      react: '^18.3.1',
      'react-dom': '^18.3.1',
      'react-router-dom': '^6.26.2',
      'class-variance-authority': '^0.7.0',
      clsx: '^2.1.0',
      'lucide-react': '^0.446.0',
      'tailwind-merge': '^2.3.0'
    },
    devDependencies: {
      '@types/react': '^18.3.3',
      '@types/react-dom': '^18.3.0',
      '@vitejs/plugin-react': '^4.3.1',
      autoprefixer: '^10.4.20',
      postcss: '^8.4.47',
      tailwindcss: '^3.4.13',
      typescript: '^5.5.3',
      vite: '^5.4.9'
    }
  }, null, 2);
}

function genViteConfig(): string {
  return `import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
})
`;
}

function genTsConfig(): string {
  return JSON.stringify({
    compilerOptions: {
      target: 'ES2020',
      useDefineForClassFields: true,
      lib: ['ES2020', 'DOM', 'DOM.Iterable'],
      module: 'ESNext',
      skipLibCheck: true,
      moduleResolution: 'bundler',
      allowImportingTsExtensions: true,
      resolveJsonModule: true,
      isolatedModules: true,
      noEmit: true,
      jsx: 'react-jsx',
      strict: true,
      noUnusedLocals: false,
      noUnusedParameters: false,
      noFallthroughCasesInSwitch: true
    },
    include: ['src'],
    references: [{ path: './tsconfig.node.json' }]
  }, null, 2);
}

function genTsConfigNode(): string {
  return JSON.stringify({
    compilerOptions: {
      composite: true,
      skipLibCheck: true,
      module: 'ESNext',
      moduleResolution: 'bundler',
      allowSyntheticDefaultImports: true,
      strict: true
    },
    include: ['vite.config.ts']
  }, null, 2);
}

function genIndexHtml(spec: ValidatedSpec): string {
  return `<!doctype html>
<html lang="en" class="dark">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>${spec.projectName}</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`;
}

function genTailwindConfig(): string {
  return `/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: [
    './index.html',
    './src/**/*.{js,ts,jsx,tsx}',
  ],
  theme: {
    extend: {
      colors: {
        border: 'hsl(var(--border))',
        input: 'hsl(var(--input))',
        ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))',
        foreground: 'hsl(var(--foreground))',
        primary: { DEFAULT: 'hsl(var(--primary))', foreground: 'hsl(var(--primary-foreground))' },
        secondary: { DEFAULT: 'hsl(var(--secondary))', foreground: 'hsl(var(--secondary-foreground))' },
        destructive: { DEFAULT: 'hsl(var(--destructive))', foreground: 'hsl(var(--destructive-foreground))' },
        muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
        accent: { DEFAULT: 'hsl(var(--accent))', foreground: 'hsl(var(--accent-foreground))' },
        popover: { DEFAULT: 'hsl(var(--popover))', foreground: 'hsl(var(--popover-foreground))' },
        card: { DEFAULT: 'hsl(var(--card))', foreground: 'hsl(var(--card-foreground))' },
        sidebar: {
          DEFAULT: 'hsl(var(--sidebar))',
          foreground: 'hsl(var(--sidebar-foreground))',
          border: 'hsl(var(--sidebar-border))',
          accent: 'hsl(var(--sidebar-accent))',
          'accent-foreground': 'hsl(var(--sidebar-accent-foreground))',
        },
      },
      borderRadius: {
        lg: 'var(--radius)',
        md: 'calc(var(--radius) - 2px)',
        sm: 'calc(var(--radius) - 4px)',
      },
    },
  },
  plugins: [],
}
`;
}

function genPostcssConfig(): string {
  return `export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
  },
}
`;
}

function genDockerfile(): string {
  return `# Build stage
FROM node:20-alpine AS builder
WORKDIR /app
COPY package.json .
RUN npm install
COPY . .
RUN npm run build

# Serve stage
FROM nginx:alpine
COPY --from=builder /app/dist /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 3000
`;
}

function genNginxConf(): string {
  return `server {
    listen 3000;
    root /usr/share/nginx/html;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    gzip on;
    gzip_types text/plain text/css application/json application/javascript text/xml application/xml text/javascript;
}
`;
}

function genMain(): string {
  return `import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
`;
}

// ── App.tsx ───────────────────────────────────────────────────────────────────

function genApp(spec: ValidatedSpec): string {
  const listImports = spec.entities.map(e =>
    `import ${e.name}Page from './pages/${e.name}Page'`
  ).join('\n');

  const detailImports = spec.entities.map(e =>
    `import ${e.name}DetailPage from './pages/${e.name}DetailPage'`
  ).join('\n');

  const listRoutes = spec.entities.map(e => {
    const path = tableNameFor(e.name);
    return `              <Route path="/${path}" element={<${e.name}Page />} />`;
  }).join('\n');

  const detailRoutes = spec.entities.map(e => {
    const path = tableNameFor(e.name);
    return `              <Route path="/${path}/:id" element={<${e.name}DetailPage />} />`;
  }).join('\n');

  return `import { useState } from 'react'
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import Layout from './components/Layout'
import LandingPage from './pages/LandingPage'
import LoginPage from './pages/LoginPage'
import RegisterPage from './pages/RegisterPage'
import DashboardPage from './pages/DashboardPage'
${listImports}
${detailImports}

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('access_token'))

  const handleLogin = (t: string) => {
    localStorage.setItem('access_token', t)
    setToken(t)
  }

  const handleGuest = () => {
    localStorage.removeItem('access_token')
    setToken('__guest__')
  }

  const handleLogout = () => {
    localStorage.removeItem('access_token')
    setToken(null)
  }

  const isAuthed = token !== null

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<LandingPage onGuest={handleGuest} />} />
        <Route path="/login" element={
          isAuthed ? <Navigate to="/dashboard" replace /> : <LoginPage onLogin={handleLogin} onGuest={handleGuest} />
        } />
        <Route path="/register" element={
          isAuthed ? <Navigate to="/dashboard" replace /> : <RegisterPage onLogin={handleLogin} onGuest={handleGuest} />
        } />
        <Route path="/*" element={
          isAuthed ? (
            <Layout onLogout={handleLogout} isGuest={token === '__guest__'}>
              <Routes>
                <Route index element={<Navigate to="/dashboard" replace />} />
                <Route path="/dashboard" element={<DashboardPage />} />
${listRoutes}
${detailRoutes}
              </Routes>
            </Layout>
          ) : (
            <Navigate to="/login" replace />
          )
        } />
      </Routes>
    </BrowserRouter>
  )
}
`;
}

// ── Layout.tsx ────────────────────────────────────────────────────────────────

function lucideIcon(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('dashboard') || n.includes('overview')) return 'LayoutDashboard';
  if (n.includes('workspace')) return 'Building2';
  if (n.includes('project')) return 'FolderKanban';
  if (n.includes('task') || n.includes('issue') || n.includes('ticket')) return 'CheckSquare';
  if (n.includes('team') || n.includes('member') || n.includes('employee') || n.includes('staff')) return 'Users';
  if (n.includes('course') || n.includes('class') || n.includes('module')) return 'BookOpen';
  if (n.includes('lesson') || n.includes('lecture')) return 'BookMarked';
  if (n.includes('student') || n.includes('learner')) return 'GraduationCap';
  if (n.includes('product') || n.includes('catalog') || n.includes('inventory')) return 'Package';
  if (n.includes('order') || n.includes('sale') || n.includes('purchase')) return 'ShoppingCart';
  if (n.includes('review') || n.includes('rating') || n.includes('feedback')) return 'Star';
  if (n.includes('post') || n.includes('article') || n.includes('blog')) return 'FileText';
  if (n.includes('message') || n.includes('chat') || n.includes('comment')) return 'MessageSquare';
  if (n.includes('payment') || n.includes('invoice') || n.includes('transaction')) return 'CreditCard';
  if (n.includes('event') || n.includes('meeting') || n.includes('calendar') || n.includes('shift')) return 'Calendar';
  if (n.includes('report') || n.includes('analytic') || n.includes('stat')) return 'BarChart2';
  if (n.includes('categor') || n.includes('tag') || n.includes('label')) return 'Tag';
  if (n.includes('customer') || n.includes('client')) return 'UserCheck';
  if (n.includes('document') || n.includes('file') || n.includes('attachment')) return 'File';
  if (n.includes('contact') || n.includes('lead')) return 'Contact';
  if (n.includes('property') || n.includes('listing')) return 'Home';
  if (n.includes('vehicle') || n.includes('car') || n.includes('fleet')) return 'Car';
  if (n.includes('room') || n.includes('space') || n.includes('venue')) return 'MapPin';
  if (n.includes('schedule') || n.includes('appointment') || n.includes('booking')) return 'Clock';
  if (n.includes('user')) return 'User';
  return 'Circle';
}

function genLayout(spec: ValidatedSpec): string {
  const nonUserEntities = spec.entities.filter(e => e.name.toLowerCase() !== 'user');
  const allIcons = ['LayoutDashboard', ...nonUserEntities.map(e => lucideIcon(e.name))];
  const uniqueIcons = [...new Set(allIcons)].join(', ');

  const navLinks = nonUserEntities.map(e => {
    const path = tableNameFor(e.name);
    const label = displayName(e.name);
    const icon = lucideIcon(e.name);
    return `        <NavLink
          to="/${path}"
          className={({ isActive }) =>
            \`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors \${
              isActive
                ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
            }\`
          }
        >
          <${icon} className="w-4 h-4 flex-shrink-0" />
          <span className="truncate">${label}</span>
        </NavLink>`;
  }).join('\n');

  const initials = spec.projectName.split(/[-_ ]/).map((w: string) => w[0]?.toUpperCase() ?? '').join('').slice(0, 2) || 'SG';

  const dashboardLink = `        <NavLink
          to="/dashboard"
          className={({ isActive }) =>
            \`flex items-center gap-2.5 px-3 py-2 rounded-lg text-sm transition-colors \${
              isActive
                ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                : 'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground'
            }\`
          }
        >
          <LayoutDashboard className="w-4 h-4 flex-shrink-0" />
          <span>Overview</span>
        </NavLink>`;

  const allNavLinks = [dashboardLink, navLinks].filter(Boolean).join('\n');
  const iconsImport = uniqueIcons;
  const initStr = initials;

  return `import { type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import { ${iconsImport}, ExternalLink, LogOut, KeyRound } from 'lucide-react'

interface LayoutProps {
  children: ReactNode
  onLogout: () => void
  isGuest?: boolean
}

export default function Layout({ children, onLogout, isGuest }: LayoutProps) {
  return (
    <div className="flex h-screen overflow-hidden bg-background">
      {/* Sidebar */}
      <aside className="w-56 flex-shrink-0 bg-sidebar border-r border-sidebar-border flex flex-col">
        {/* Logo */}
        <div className="flex items-center gap-2.5 px-4 h-14 border-b border-sidebar-border">
          <div className="w-7 h-7 rounded-lg bg-primary/20 flex items-center justify-center flex-shrink-0">
            <span className="text-primary text-xs font-bold">${initStr}</span>
          </div>
          <span className="font-semibold text-sm text-sidebar-foreground truncate">${spec.projectName}</span>
        </div>

        {/* Nav */}
        <nav className="flex-1 p-2 space-y-0.5 overflow-y-auto">
${allNavLinks}
        </nav>

        {/* Footer */}
        <div className="p-2 border-t border-sidebar-border space-y-0.5">
          <a
            href="http://localhost:8000/docs"
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground transition-colors"
          >
            <ExternalLink className="w-3.5 h-3.5 flex-shrink-0" />
            API Docs
          </a>
          {isGuest ? (
            <NavLink to="/login" className="flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-primary font-medium hover:bg-sidebar-accent transition-colors">
              <KeyRound className="w-3.5 h-3.5 flex-shrink-0" />
              Sign in
            </NavLink>
          ) : (
            <button
              onClick={onLogout}
              className="w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-xs text-sidebar-foreground/50 hover:bg-sidebar-accent hover:text-destructive transition-colors"
            >
              <LogOut className="w-3.5 h-3.5 flex-shrink-0" />
              Sign out
            </button>
          )}
        </div>
      </aside>

      {/* Main */}
      <div className="flex-1 flex flex-col min-w-0 overflow-hidden">
        {isGuest && (
          <div className="flex items-center justify-center gap-2 px-4 py-2.5 bg-amber-500/10 border-b border-amber-500/20 text-amber-400 text-xs">
            <span>👁 Guest mode — read-only.</span>
            <NavLink to="/login" className="underline underline-offset-2 font-medium hover:text-amber-300">Sign in</NavLink>
            <span>or</span>
            <NavLink to="/register" className="underline underline-offset-2 font-medium hover:text-amber-300">create account</NavLink>
          </div>
        )}
        <main className="flex-1 overflow-auto">
          {children}
        </main>
      </div>
    </div>
  )
}
`;
}

// ── LoginPage.tsx ─────────────────────────────────────────────────────────────

function genLoginPage(spec: ValidatedSpec): string {
  const title = spec.projectName.split(/[-_ ]/).map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return `import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

interface LoginPageProps {
  onLogin: (token: string) => void
  onGuest: () => void
}

export default function LoginPage({ onLogin, onGuest }: LoginPageProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('http://localhost:8000/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail ?? 'Login failed')
      }
      const data = await res.json()
      onLogin(data.access_token)
      navigate('/dashboard')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-background flex">
      {/* Left panel */}
      <div className="hidden lg:flex flex-col justify-between w-1/2 bg-card border-r border-border p-12">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-primary/20 flex items-center justify-center">
            <span className="text-primary text-sm font-bold">${title.slice(0,2)}</span>
          </div>
          <span className="font-semibold text-foreground">${title}</span>
        </div>
        <blockquote className="text-muted-foreground text-sm leading-relaxed">
          "The platform is incredibly intuitive and has transformed how our team works."
          <footer className="mt-3 text-foreground/60 font-medium">— A happy user</footer>
        </blockquote>
      </div>

      {/* Right panel */}
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="w-full max-w-sm space-y-6">
          <div className="space-y-1.5">
            <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
            <p className="text-muted-foreground text-sm">Sign in to your account</p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Email</label>
              <input
                type="email"
                value={email}
                onChange={e => setEmail(e.target.value)}
                required
                autoFocus
                placeholder="you@example.com"
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Password</label>
              <input
                type="password"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
                placeholder="••••••••"
                className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
              />
            </div>

            {error && (
              <p className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2">{error}</p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="inline-flex h-9 w-full items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              {loading ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <div className="relative">
            <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
            <div className="relative flex justify-center text-xs">
              <span className="bg-background px-2 text-muted-foreground">or</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => { onGuest(); navigate('/dashboard') }}
            className="inline-flex h-9 w-full items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground"
          >
            👀 Continue as guest
          </button>

          <p className="text-center text-sm text-muted-foreground">
            Don't have an account?{' '}
            <Link to="/register" className="text-primary hover:underline underline-offset-4 font-medium">Sign up</Link>
          </p>
        </div>
      </div>
    </div>
  )
}
`;
}

// ── RegisterPage.tsx ──────────────────────────────────────────────────────────

function genRegisterPage(spec: ValidatedSpec): string {
  const title = spec.projectName.split(/[-_ ]/).map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  return `import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

interface RegisterPageProps {
  onLogin: (token: string) => void
  onGuest: () => void
}

export default function RegisterPage({ onLogin, onGuest }: RegisterPageProps) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const navigate = useNavigate()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (password !== confirm) { setError('Passwords do not match'); return }
    if (password.length < 6) { setError('Password must be at least 6 characters'); return }
    setLoading(true)
    setError(null)
    try {
      const res = await fetch('http://localhost:8000/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      })
      if (!res.ok) {
        const err = await res.json().catch(() => ({}))
        throw new Error(err.detail ?? 'Registration failed')
      }
      const data = await res.json()
      onLogin(data.access_token)
      navigate('/dashboard')
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-6">
      <div className="w-full max-w-sm space-y-6">
        <div className="text-center space-y-1.5">
          <div className="inline-flex items-center gap-2 mb-4">
            <div className="w-8 h-8 rounded-lg bg-primary/20 flex items-center justify-center">
              <span className="text-primary text-sm font-bold">${title.slice(0,2)}</span>
            </div>
            <span className="font-semibold">${title}</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Create an account</h1>
          <p className="text-muted-foreground text-sm">Get started for free today</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Email</label>
            <input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoFocus
              placeholder="you@example.com"
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Password</label>
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} required
              placeholder="Min. 6 characters"
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
          </div>
          <div className="space-y-1.5">
            <label className="text-sm font-medium">Confirm password</label>
            <input type="password" value={confirm} onChange={e => setConfirm(e.target.value)} required
              placeholder="••••••••"
              className="flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring" />
          </div>

          {error && (
            <p className="text-sm text-destructive bg-destructive/10 border border-destructive/20 rounded-md px-3 py-2">{error}</p>
          )}

          <button type="submit" disabled={loading}
            className="inline-flex h-9 w-full items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow transition-colors hover:bg-primary/90 disabled:opacity-50">
            {loading ? 'Creating account…' : 'Create account'}
          </button>
        </form>

        <div className="relative">
          <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-border" /></div>
          <div className="relative flex justify-center text-xs">
            <span className="bg-background px-2 text-muted-foreground">or</span>
          </div>
        </div>

        <button type="button" onClick={() => { onGuest(); navigate('/dashboard') }}
          className="inline-flex h-9 w-full items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground">
          👀 Continue as guest
        </button>

        <p className="text-center text-sm text-muted-foreground">
          Already have an account?{' '}
          <Link to="/login" className="text-primary hover:underline underline-offset-4 font-medium">Sign in</Link>
        </p>
      </div>
    </div>
  )
}
`;
}

// ── LandingPage.tsx ───────────────────────────────────────────────────────────

function entityIcon(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('workspace')) return '🏢';
  if (n.includes('project')) return '📋';
  if (n.includes('task') || n.includes('issue') || n.includes('ticket')) return '✅';
  if (n.includes('team') || n.includes('member') || n.includes('employee')) return '👥';
  if (n.includes('course') || n.includes('class') || n.includes('module')) return '📚';
  if (n.includes('lesson') || n.includes('lecture')) return '📖';
  if (n.includes('student') || n.includes('learner')) return '🎓';
  if (n.includes('instructor') || n.includes('teacher')) return '👨‍🏫';
  if (n.includes('product') || n.includes('catalog') || n.includes('inventory')) return '📦';
  if (n.includes('order') || n.includes('sale') || n.includes('purchase')) return '🛒';
  if (n.includes('review') || n.includes('rating') || n.includes('feedback')) return '⭐';
  if (n.includes('post') || n.includes('article') || n.includes('blog')) return '✍️';
  if (n.includes('message') || n.includes('chat') || n.includes('comment')) return '💬';
  if (n.includes('payment') || n.includes('invoice') || n.includes('transaction')) return '💳';
  if (n.includes('event') || n.includes('meeting') || n.includes('calendar')) return '📅';
  if (n.includes('report') || n.includes('analytic') || n.includes('stat')) return '📊';
  if (n.includes('categor') || n.includes('tag') || n.includes('label')) return '🏷️';
  if (n.includes('customer') || n.includes('client')) return '🤝';
  if (n.includes('document') || n.includes('file') || n.includes('attachment')) return '📄';
  return '🔷';
}

function entityBrief(name: string): string {
  const n = name.toLowerCase();
  if (n.includes('workspace')) return 'Organize your work into isolated collaborative spaces.';
  if (n.includes('project')) return 'Plan, track, and deliver projects end-to-end.';
  if (n.includes('task') || n.includes('issue')) return 'Create, assign, and complete tasks efficiently.';
  if (n.includes('team') || n.includes('member')) return 'Manage team members and control their access levels.';
  if (n.includes('course')) return 'Create and organize educational courses and content.';
  if (n.includes('lesson')) return 'Structure and deliver lesson materials step by step.';
  if (n.includes('student')) return 'Enroll and track student progress and achievements.';
  if (n.includes('instructor')) return 'Manage instructors and their course assignments.';
  if (n.includes('product')) return 'Manage your full product catalog with ease.';
  if (n.includes('order')) return 'Process and track customer orders in real time.';
  if (n.includes('review')) return 'Collect ratings and display user feedback.';
  if (n.includes('post') || n.includes('article')) return 'Write, edit, and publish content.';
  return `Full CRUD management for ${name.toLowerCase()} records with filtering and pagination.`;
}

function genLandingPage(spec: ValidatedSpec, research?: FrontendResearch, landingCopy?: LandingPageCopy): string {
  const title = spec.projectName
    .split('-').map((w: string) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');

  const featureEntities = spec.entities.filter(e => e.name.toLowerCase() !== 'user');

  const tagline     = landingCopy?.tagline     ?? title;
  const subheadline = landingCopy?.subheadline ?? `A production-ready ${research?.appCategory ?? 'web'} platform.`;
  const ctaText     = landingCopy?.ctaText     ?? 'Get started free';
  const socialProof = landingCopy?.socialProof ?? '';
  const features    = landingCopy?.features    ?? [
    { icon: '⚡', title: 'Fast Setup', description: 'Get running in minutes with Docker.' },
    { icon: '🔒', title: 'Auth Built-in', description: 'JWT authentication and user management included.' },
    { icon: '📚', title: 'Full API', description: 'Interactive Swagger documentation auto-generated.' },
  ];
  const steps = landingCopy?.steps ?? [
    { title: 'Create an account', description: 'Sign up in seconds and set up your workspace.' },
    { title: 'Add your data', description: 'Create records directly from the dashboard.' },
    { title: 'Start collaborating', description: 'Track, manage and ship with your whole team.' },
  ];

  const appCategoryLabel = (research?.appCategory ?? '').replace(/-/g, ' ');
  const similarApps = research?.similarApps ?? [];

  // Mock app preview rows — use actual entity names + sample data
  const previewStats = featureEntities.slice(0, 3).map(e => {
    const icon = entityIcon(e.name);
    return `{ icon: '${icon}', label: '${e.name}' }`;
  });
  const previewStatsLiteral = `[${previewStats.join(', ')}]`;

  const featuresConst = `const FEATURES = ${JSON.stringify(features)} as const`;
  const stepsConst    = `const STEPS = ${JSON.stringify(steps)} as const`;

  return `import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'

${featuresConst}
${stepsConst}
const PREVIEW_STATS = ${previewStatsLiteral}

export default function LandingPage({ onGuest }: { onGuest: () => void }) {
  const [counts, setCounts] = useState<number[]>([])
  const navigate = useNavigate()

  useEffect(() => {
    setCounts(PREVIEW_STATS.map(() => Math.floor(Math.random() * 40) + 3))
  }, [])

  const handleGuest = () => {
    onGuest()
    navigate('/dashboard')
  }

  return (
    <div className="min-h-screen bg-gray-950 text-gray-100">

      {/* ── Navbar ── */}
      <nav className="sticky top-0 z-50 flex items-center justify-between px-6 md:px-12 h-14 border-b border-white/[0.05] bg-gray-950/90 backdrop-blur-md">
        <span className="font-semibold text-white text-sm tracking-tight">${title}</span>
        <div className="flex items-center gap-2">
          <a href="http://localhost:8000/docs" target="_blank" rel="noreferrer"
            className="hidden sm:block px-3 py-1.5 text-xs text-gray-500 hover:text-gray-300 transition-colors">
            API Docs ↗
          </a>
          <Link to="/login"
            className="px-3 py-1.5 text-xs text-gray-400 hover:text-white border border-white/[0.08] hover:border-white/[0.2] rounded-lg transition-all">
            Sign in
          </Link>
          <Link to="/register"
            className="px-4 py-1.5 text-xs bg-indigo-600 hover:bg-indigo-500 text-white rounded-lg font-medium transition-colors">
            Sign up
          </Link>
        </div>
      </nav>

      {/* ── Hero ── */}
      <section className="relative flex flex-col items-center text-center px-4 pt-20 pb-8 overflow-hidden">
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-[800px] h-[400px] bg-indigo-500/5 blur-[140px] pointer-events-none" />

        ${appCategoryLabel ? `<div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-indigo-500/20 bg-indigo-500/[0.07] text-indigo-400 text-xs font-medium mb-7">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-pulse inline-block" />
          ${appCategoryLabel}
        </div>` : ''}

        <h1 className="text-5xl md:text-[72px] font-bold tracking-tight text-transparent bg-clip-text bg-gradient-to-b from-white via-white/95 to-white/40 mb-5 max-w-3xl leading-[1.05] pb-1">
          ${tagline}
        </h1>

        <p className="text-gray-400 text-lg max-w-lg leading-relaxed mb-8">
          ${subheadline}
        </p>

        <div className="flex items-center gap-3 flex-wrap justify-center mb-4">
          <Link to="/register"
            className="px-7 py-2.5 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-all shadow-lg shadow-indigo-500/25 hover:shadow-indigo-500/40">
            ${ctaText} →
          </Link>
          <button onClick={handleGuest}
            className="px-7 py-2.5 border border-white/[0.12] text-gray-300 hover:text-white hover:border-white/[0.25] text-sm font-medium rounded-xl transition-all">
            Try as Guest
          </button>
        </div>
        ${socialProof ? `<p className="text-gray-600 text-sm mb-2">${socialProof}</p>` : ''}
        ${similarApps.length > 0 ? `<p className="text-gray-700 text-xs">Inspired by ${similarApps.join(', ')}</p>` : ''}
      </section>

      {/* ── Mock App Preview ── */}
      <section className="flex justify-center px-6 pb-20">
        <div className="w-full max-w-3xl rounded-2xl border border-white/[0.08] bg-gray-900/60 overflow-hidden shadow-2xl shadow-black/60 backdrop-blur-sm">
          {/* Window chrome */}
          <div className="flex items-center gap-1.5 px-4 py-3 border-b border-white/[0.06] bg-gray-950/50">
            <div className="w-2.5 h-2.5 rounded-full bg-red-500/60" />
            <div className="w-2.5 h-2.5 rounded-full bg-yellow-500/60" />
            <div className="w-2.5 h-2.5 rounded-full bg-green-500/60" />
            <span className="text-gray-600 text-xs ml-3 font-mono">${title.toLowerCase().replace(/ /g, '-')} · dashboard</span>
          </div>
          {/* Dashboard preview */}
          <div className="p-5">
            {/* Stat cards row */}
            <div className="grid grid-cols-${Math.min(featureEntities.length, 3) || 1} gap-3 mb-4">
              {PREVIEW_STATS.map((s, i) => (
                <div key={i} className="bg-gray-800/50 rounded-xl p-4 border border-white/[0.05]">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-gray-500 text-xs">{s.label}</span>
                    <span className="text-xl">{s.icon}</span>
                  </div>
                  <div className="text-2xl font-bold text-white">{counts[i] ?? '—'}</div>
                </div>
              ))}
            </div>
            {/* Fake table rows */}
            <div className="bg-gray-800/30 rounded-xl border border-white/[0.04] overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-2 border-b border-white/[0.04]">
                <span className="text-gray-600 text-xs font-medium">Recent activity</span>
              </div>
              {['Loading data...', 'Fetching records...', 'Syncing...'].map((row, i) => (
                <div key={i} className="flex items-center gap-3 px-4 py-2.5 border-b border-white/[0.03] last:border-0">
                  <div className="w-6 h-6 rounded-full bg-indigo-500/20 flex-shrink-0" />
                  <div className="h-2 rounded bg-gray-700/60 flex-1" style={{width: \`\${60 + i * 15}%\`}} />
                  <div className="h-2 rounded bg-gray-800 w-16" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Features ── */}
      <section className="border-t border-white/[0.04] py-20 px-6">
        <div className="max-w-4xl mx-auto">
          <p className="text-center text-xs text-gray-600 uppercase tracking-widest mb-3">What you get</p>
          <h2 className="text-center text-2xl font-bold text-white mb-12">Everything you need, nothing you don't</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-5">
            {(FEATURES as unknown as Array<{icon: string; title: string; description: string}>).map((f, i) => (
              <div key={i} className="group bg-gray-900/40 border border-gray-800/60 rounded-2xl p-6 hover:border-indigo-500/40 hover:bg-gray-900/80 transition-all">
                <div className="w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/20 flex items-center justify-center text-xl mb-5 group-hover:bg-indigo-500/15 transition-colors">
                  {f.icon}
                </div>
                <h3 className="text-white font-semibold text-sm mb-2">{f.title}</h3>
                <p className="text-gray-500 text-xs leading-relaxed">{f.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* ── How it works ── */}
      <section className="border-t border-white/[0.04] py-20 px-6">
        <div className="max-w-3xl mx-auto">
          <p className="text-center text-xs text-gray-600 uppercase tracking-widest mb-3">How it works</p>
          <h2 className="text-center text-2xl font-bold text-white mb-12">Up and running in three steps</h2>
          <div className="relative">
            <div className="absolute left-5 top-6 bottom-6 w-px bg-gradient-to-b from-indigo-500/30 via-indigo-500/10 to-transparent hidden sm:block" />
            <div className="space-y-8">
              {(STEPS as unknown as Array<{title: string; description: string}>).map((step, i) => (
                <div key={i} className="flex gap-5 items-start">
                  <div className="flex-shrink-0 w-10 h-10 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-center text-indigo-400 font-bold text-sm">
                    {i + 1}
                  </div>
                  <div className="pt-1">
                    <h3 className="text-white font-semibold text-sm mb-1">{step.title}</h3>
                    <p className="text-gray-500 text-sm leading-relaxed">{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ── Bottom CTA ── */}
      <section className="border-t border-white/[0.04] py-20 px-6">
        <div className="max-w-2xl mx-auto text-center">
          <div className="relative rounded-2xl border border-indigo-500/20 bg-indigo-500/[0.04] px-8 py-12 overflow-hidden">
            <div className="absolute inset-0 bg-gradient-to-b from-indigo-500/5 to-transparent pointer-events-none" />
            <h2 className="relative text-2xl font-bold text-white mb-3">${ctaText.includes('Start') || ctaText.includes('Get') ? 'Ready to get started?' : `Ready to ${ctaText.toLowerCase()}?`}</h2>
            <p className="relative text-gray-400 text-sm mb-8">Create your account and start in under a minute.</p>
            <div className="relative flex items-center justify-center gap-3 flex-wrap">
              <Link to="/register"
                className="px-8 py-3 bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-semibold rounded-xl transition-all shadow-lg shadow-indigo-500/30">
                ${ctaText} →
              </Link>
              <button onClick={handleGuest}
                className="px-8 py-3 border border-white/[0.1] text-gray-300 hover:text-white text-sm font-medium rounded-xl transition-all">
                Try as Guest
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* ── Footer ── */}
      <footer className="border-t border-white/[0.04] py-8 px-6">
        <div className="max-w-4xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4">
          <span className="text-gray-700 text-xs font-medium">${title}</span>
          <p className="text-gray-700 text-xs">
            Built with <span className="text-indigo-500">StackGen</span> · FastAPI · PostgreSQL · React · Docker
          </p>
          <a href="http://localhost:8000/docs" target="_blank" rel="noreferrer"
            className="text-gray-700 hover:text-gray-500 text-xs transition-colors">
            API Docs ↗
          </a>
        </div>
      </footer>

    </div>
  )
}
`;
}

// ── API client ────────────────────────────────────────────────────────────────

function genApiClient(): string {
  return `const BASE = 'http://localhost:8000'

function getToken(): string | null {
  return localStorage.getItem('access_token')
}

async function request<T = unknown>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' }
  const token = getToken()
  if (token) headers['Authorization'] = \`Bearer \${token}\`

  const res = await fetch(\`\${BASE}\${path}\`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  })

  if (res.status === 401) {
    localStorage.removeItem('access_token')
    window.location.href = '/'
    throw new Error('Unauthorized')
  }

  if (res.status === 204) return null as T

  const data = await res.json().catch(() => null)
  if (!res.ok) {
    const msg = data?.detail ?? data?.message ?? res.statusText
    throw new Error(typeof msg === 'string' ? msg : JSON.stringify(msg))
  }
  return data as T
}

export const api = {
  get: <T = unknown>(path: string) => request<T>('GET', path),
  post: <T = unknown>(path: string, body: unknown) => request<T>('POST', path, body),
  put: <T = unknown>(path: string, body: unknown) => request<T>('PUT', path, body),
  del: <T = unknown>(path: string) => request<T>('DELETE', path),
}
`;
}

// ── shadcn/ui component generators ────────────────────────────────────────────

function genLibUtils(): string {
  return `import { type ClassValue, clsx } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
`;
}

function genUiButton(): string {
  return `import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

const buttonVariants = cva(
  'inline-flex items-center justify-center whitespace-nowrap rounded-md text-sm font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'border border-input bg-background hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        default: 'h-9 px-4 py-2',
        sm: 'h-8 rounded-md px-3 text-xs',
        lg: 'h-11 rounded-md px-8',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  }
)

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
  )
)
Button.displayName = 'Button'

export { Button, buttonVariants }
`;
}

function genUiBadge(): string {
  return `import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

const badgeVariants = cva(
  'inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-transparent bg-secondary text-secondary-foreground',
        destructive: 'border-transparent bg-destructive/15 text-destructive',
        outline: 'text-foreground border-border',
        success: 'border-transparent bg-emerald-500/15 text-emerald-400',
        warning: 'border-transparent bg-amber-500/15 text-amber-400',
        info: 'border-transparent bg-blue-500/15 text-blue-400',
      },
    },
    defaultVariants: { variant: 'default' },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return <div className={cn(badgeVariants({ variant }), className)} {...props} />
}

export { Badge, badgeVariants }
`;
}

function genUiCard(): string {
  return `import * as React from 'react'
import { cn } from '../../lib/utils'

const Card = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('rounded-xl border bg-card text-card-foreground shadow-sm', className)} {...props} />
  )
)
Card.displayName = 'Card'

const CardHeader = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('flex flex-col space-y-1.5 p-6', className)} {...props} />
  )
)
CardHeader.displayName = 'CardHeader'

const CardTitle = React.forwardRef<HTMLHeadingElement, React.HTMLAttributes<HTMLHeadingElement>>(
  ({ className, ...props }, ref) => (
    <h3 ref={ref} className={cn('text-base font-semibold leading-none tracking-tight', className)} {...props} />
  )
)
CardTitle.displayName = 'CardTitle'

const CardDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <p ref={ref} className={cn('text-sm text-muted-foreground', className)} {...props} />
  )
)
CardDescription.displayName = 'CardDescription'

const CardContent = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('p-6 pt-0', className)} {...props} />
  )
)
CardContent.displayName = 'CardContent'

const CardFooter = React.forwardRef<HTMLDivElement, React.HTMLAttributes<HTMLDivElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('flex items-center p-6 pt-0', className)} {...props} />
  )
)
CardFooter.displayName = 'CardFooter'

export { Card, CardHeader, CardFooter, CardTitle, CardDescription, CardContent }
`;
}

function genUiInput(): string {
  return `import * as React from 'react'
import { cn } from '../../lib/utils'

export type InputProps = React.InputHTMLAttributes<HTMLInputElement>

const Input = React.forwardRef<HTMLInputElement, InputProps>(
  ({ className, type, ...props }, ref) => (
    <input
      type={type}
      className={cn(
        'flex h-9 w-full rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      ref={ref}
      {...props}
    />
  )
)
Input.displayName = 'Input'

export { Input }
`;
}

function genUiLabel(): string {
  return `import * as React from 'react'
import { cn } from '../../lib/utils'

const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label ref={ref} className={cn('text-sm font-medium leading-none', className)} {...props} />
  )
)
Label.displayName = 'Label'

export { Label }
`;
}

function genUiTextarea(): string {
  return `import * as React from 'react'
import { cn } from '../../lib/utils'

export type TextareaProps = React.TextareaHTMLAttributes<HTMLTextAreaElement>

const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  ({ className, ...props }, ref) => (
    <textarea
      className={cn(
        'flex min-h-[60px] w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      ref={ref}
      {...props}
    />
  )
)
Textarea.displayName = 'Textarea'

export { Textarea }
`;
}

function genUiSelect(): string {
  return `import * as React from 'react'
import { cn } from '../../lib/utils'

export type SelectProps = React.SelectHTMLAttributes<HTMLSelectElement>

const Select = React.forwardRef<HTMLSelectElement, SelectProps>(
  ({ className, ...props }, ref) => (
    <select
      className={cn(
        'flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50',
        className
      )}
      ref={ref}
      {...props}
    />
  )
)
Select.displayName = 'Select'

export { Select }
`;
}

function genUiTable(): string {
  return `import * as React from 'react'
import { cn } from '../../lib/utils'

const Table = React.forwardRef<HTMLTableElement, React.HTMLAttributes<HTMLTableElement>>(
  ({ className, ...props }, ref) => (
    <div className="relative w-full overflow-auto">
      <table ref={ref} className={cn('w-full caption-bottom text-sm', className)} {...props} />
    </div>
  )
)
Table.displayName = 'Table'

const TableHeader = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <thead ref={ref} className={cn('[&_tr]:border-b', className)} {...props} />
  )
)
TableHeader.displayName = 'TableHeader'

const TableBody = React.forwardRef<HTMLTableSectionElement, React.HTMLAttributes<HTMLTableSectionElement>>(
  ({ className, ...props }, ref) => (
    <tbody ref={ref} className={cn('[&_tr:last-child]:border-0', className)} {...props} />
  )
)
TableBody.displayName = 'TableBody'

const TableRow = React.forwardRef<HTMLTableRowElement, React.HTMLAttributes<HTMLTableRowElement>>(
  ({ className, ...props }, ref) => (
    <tr ref={ref} className={cn('border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted', className)} {...props} />
  )
)
TableRow.displayName = 'TableRow'

const TableHead = React.forwardRef<HTMLTableCellElement, React.ThHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <th ref={ref} className={cn('h-10 px-4 text-left align-middle font-medium text-muted-foreground', className)} {...props} />
  )
)
TableHead.displayName = 'TableHead'

const TableCell = React.forwardRef<HTMLTableCellElement, React.TdHTMLAttributes<HTMLTableCellElement>>(
  ({ className, ...props }, ref) => (
    <td ref={ref} className={cn('p-4 align-middle', className)} {...props} />
  )
)
TableCell.displayName = 'TableCell'

export { Table, TableHeader, TableBody, TableRow, TableHead, TableCell }
`;
}

function genUiSkeleton(): string {
  return `import * as React from 'react'
import { cn } from '../../lib/utils'

function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn('animate-pulse rounded-md bg-muted', className)} {...props} />
}

export { Skeleton }
`;
}

function genUiSeparator(): string {
  return `import * as React from 'react'
import { cn } from '../../lib/utils'

interface SeparatorProps extends React.HTMLAttributes<HTMLDivElement> {
  orientation?: 'horizontal' | 'vertical'
}

const Separator = React.forwardRef<HTMLDivElement, SeparatorProps>(
  ({ className, orientation = 'horizontal', ...props }, ref) => (
    <div
      ref={ref}
      className={cn(
        'shrink-0 bg-border',
        orientation === 'horizontal' ? 'h-[1px] w-full' : 'h-full w-[1px]',
        className
      )}
      {...props}
    />
  )
)
Separator.displayName = 'Separator'

export { Separator }
`;
}

function genUiAlert(): string {
  return `import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

const alertVariants = cva(
  'relative w-full rounded-lg border px-4 py-3 text-sm',
  {
    variants: {
      variant: {
        default: 'bg-background text-foreground',
        destructive: 'border-destructive/50 text-destructive',
        warning: 'border-amber-500/30 bg-amber-500/5 text-amber-400',
        success: 'border-emerald-500/30 bg-emerald-500/5 text-emerald-400',
      },
    },
    defaultVariants: { variant: 'default' },
  }
)

const Alert = React.forwardRef<HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>>(
  ({ className, variant, ...props }, ref) => (
    <div ref={ref} role="alert" className={cn(alertVariants({ variant }), className)} {...props} />
  )
)
Alert.displayName = 'Alert'

const AlertDescription = React.forwardRef<HTMLParagraphElement, React.HTMLAttributes<HTMLParagraphElement>>(
  ({ className, ...props }, ref) => (
    <div ref={ref} className={cn('text-sm', className)} {...props} />
  )
)
AlertDescription.displayName = 'AlertDescription'

export { Alert, AlertDescription }
`;
}
