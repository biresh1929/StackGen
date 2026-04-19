/**
 * LLM-powered JSX code generation for every frontend page.
 * Supports Groq (llama-3.3-70b) and Gemini (gemini-2.0-flash).
 * Gemini is preferred: 1M TPM free vs Groq's 6K TPM.
 * Falls back to Groq if no Gemini keys configured.
 * Includes a validation + repair loop (up to 2 repair attempts).
 */

import { ValidatedSpec, ValidatedEntity, ValidatedField } from '../../validator/types';
import { fieldToColumn, tableNameFor } from '../shared';
import { DeepResearchResult } from './research';
import { KeyRotator } from '../../utils/key-rotator';

// Groq
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'llama-3.3-70b-versatile';
const GROQ_MAX_TOKENS_PAGE = 4000;
const GROQ_MAX_TOKENS_REPAIR = 3000;

// Gemini — uses OpenAI-compatible endpoint (same format as Groq, avoids native API model name issues)
// Auth: Bearer key in header, not query param. Model: gemini-2.0-flash (stable, 1M TPM free)
const GEMINI_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const GEMINI_MODEL = 'gemini-2.0-flash';
const GEMINI_MAX_TOKENS_PAGE = 8192;
const GEMINI_MAX_TOKENS_REPAIR = 6144;

// 3s sleep between pages — key rotation + instant failover handles 429s
const INTER_PAGE_SLEEP_MS = 3000;

export interface CodegenOptions {
  spec: ValidatedSpec;
  research: DeepResearchResult;
  colorScheme: { name: string; primary: string; primaryFg: string; hex: string };
  rotator: KeyRotator;
  /** Groq rotator used as fallback when Gemini is rate-limited */
  fallbackRotator?: KeyRotator;
  onProgress?: (msg: string) => void;
  /** Raw emit for pause events — bypasses the codegen step wrapper */
  rawEmit?: (step: string, message: string, extra?: Record<string, unknown>) => void;
}

// ── Helpers ────────────────────────────────────────────────────────────────────

function tsType(f: ValidatedField): string {
  switch (f.type) {
    case 'string': case 'text': case 'uuid': return 'string';
    case 'integer': case 'float': return 'number';
    case 'boolean': return 'boolean';
    case 'datetime': return 'string';
    case 'enum': return (f.values ?? []).map(v => `'${v}'`).join(' | ') || 'string';
    default: return 'string';
  }
}

function isSensitive(name: string): boolean {
  return ['password', 'hash', 'secret', 'token', 'api_key', 'apikey'].some(s =>
    name.toLowerCase().includes(s)
  );
}

function buildInterface(entity: ValidatedEntity): string {
  const fields = entity.fields.filter(f => !isSensitive(f.name));
  const lines = [
    `interface ${entity.name} {`,
    `  id: string`,
    ...fields.map(f => {
      const col = fieldToColumn(f.name);
      const opt = f.nullable ? '?' : '';
      const type = tsType(f);
      return `  ${col}${opt}: ${type}`;
    }),
    `  created_at: string`,
    `  updated_at: string`,
    `}`,
  ];
  return lines.join('\n');
}

function buildFieldSummary(entity: ValidatedEntity): string {
  const fields = entity.fields.filter(f => !isSensitive(f.name));
  return fields.map(f => {
    const col = fieldToColumn(f.name);
    const extras = f.values ? ` (values: ${f.values.join(', ')})` : '';
    const nullable = f.nullable ? ' [optional]' : '';
    return `  - ${col}: ${f.type}${extras}${nullable}`;
  }).join('\n');
}

// ── Shared 429 retry helper ────────────────────────────────────────────────────

async function withRetry(
  rotator: KeyRotator,
  fn: (key: string) => Promise<Response>,
  label: string
): Promise<Response> {
  // Try each key once. If all are 429, throw immediately — caller handles fallback.
  // Avoid burning quota with long waits that just exhaust the daily limit.
  let rotationsThisRound = 0;

  while (true) {
    const res = await fn(rotator.apiKey);
    if (res.status === 429) {
      res.clone().json().then((b: unknown) => {
        const msg = (b as { error?: { message?: string } })?.error?.message;
        if (msg) console.warn(`[${label} 429] ${msg}`);
      }).catch(() => {});

      if (rotationsThisRound < rotator.count - 1) {
        rotator.rotate();
        rotationsThisRound++;
        continue;
      }
      // All keys exhausted — fail fast so caller can switch provider
      throw new Error(`${label} rate limit: exhausted all retries`);
    }
    return res;
  }
}

// ── Groq call ─────────────────────────────────────────────────────────────────

async function callGroqCode(rotator: KeyRotator, prompt: string, maxTokens: number): Promise<string> {
  const res = await withRetry(
    rotator,
    (key) => fetch(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: GROQ_MODEL,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(90000),
    }),
    'Groq'
  );
  if (!res.ok) throw new Error(`Groq ${res.status}: ${res.statusText}`);
  const data = await res.json() as { choices: { message: { content: string } }[] };
  rotator.advance();
  return data.choices?.[0]?.message?.content ?? '';
}

// ── Gemini call — OpenAI-compatible endpoint (Bearer auth, same body format as Groq) ──

async function callGeminiCode(rotator: KeyRotator, prompt: string, maxTokens: number): Promise<string> {
  const res = await withRetry(
    rotator,
    (key) => fetch(GEMINI_URL, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: GEMINI_MODEL,
        max_tokens: maxTokens,
        messages: [{ role: 'user', content: prompt }],
      }),
      signal: AbortSignal.timeout(120000),
    }),
    'Gemini'
  );
  if (!res.ok) {
    let detail = res.statusText;
    try {
      const body = await res.json() as { error?: { message?: string } };
      if (body?.error?.message) detail = body.error.message;
    } catch { /* ignore */ }
    throw new Error(`Gemini ${res.status}: ${detail}`);
  }
  const data = await res.json() as { choices: { message: { content: string } }[] };
  rotator.advance();
  return data.choices?.[0]?.message?.content ?? '';
}

// ── Provider dispatcher — detects Groq vs Gemini from key prefix ──────────────

function isGeminiRotator(rotator: KeyRotator): boolean {
  return rotator.apiKey.startsWith('AIza');
}

async function callLLMCode(rotator: KeyRotator, prompt: string): Promise<string> {
  if (isGeminiRotator(rotator)) {
    return callGeminiCode(rotator, prompt, GEMINI_MAX_TOKENS_PAGE);
  }
  return callGroqCode(rotator, prompt, GROQ_MAX_TOKENS_PAGE);
}

async function callLLMRepair(rotator: KeyRotator, prompt: string): Promise<string> {
  if (isGeminiRotator(rotator)) {
    return callGeminiCode(rotator, prompt, GEMINI_MAX_TOKENS_REPAIR);
  }
  return callGroqCode(rotator, prompt, GROQ_MAX_TOKENS_REPAIR);
}

function sleep(ms: number) { return new Promise(r => setTimeout(r, ms)); }

// ── Validation ─────────────────────────────────────────────────────────────────

function validate(code: string, componentName: string): string[] {
  const issues: string[] = [];
  const cleaned = code.replace(/```[\w]*\n?/g, '').trim();

  if (!cleaned.startsWith('import')) {
    issues.push('Code must begin with import statements, not markdown or explanations.');
  }
  if (!cleaned.includes(`export default ${componentName}`)) {
    issues.push(`Missing: export default ${componentName}`);
  }
  if (cleaned.includes('```')) {
    issues.push('Remove all markdown code fences (``` backticks).');
  }

  // Balanced braces check
  let depth = 0;
  for (const ch of cleaned) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    if (depth < 0) { issues.push('Unmatched closing brace }'); break; }
  }
  if (depth > 0) issues.push(`${depth} unclosed brace(s) { — component is incomplete.`);

  // Layer 2: CSS + import audit
  const auditIssues = auditCode(cleaned);
  for (const { label, match, fix } of auditIssues) {
    issues.push(`FORBIDDEN: "${match}" (${label}) → ${fix}`);
  }

  return issues;
}

function cleanCode(raw: string): string {
  // Strip markdown fences if Groq wrapped output despite instructions
  return raw
    .replace(/^```[\w]*\n?/gm, '')
    .replace(/^```\s*$/gm, '')
    .trim();
}

// ── Layer 1: Shared constraint rules injected into every page prompt ───────────

const TAILWIND_CONSTRAINT_RULES = `
=== STRICT CSS CONSTRAINTS — MUST FOLLOW OR THE BUILD FAILS ===
STYLING:
- Use ONLY Tailwind CSS utility classes. NO <style> tags. NO CSS modules. NO inline style={{}} objects.
- Colors ONLY from design tokens: bg-background | bg-card | bg-muted | bg-primary | bg-secondary | bg-destructive | bg-accent
  Text: text-foreground | text-muted-foreground | text-primary | text-primary-foreground | text-card-foreground | text-destructive
  Borders: border-border | divide-border | ring-ring
- NEVER use arbitrary values: bg-[#fff], text-[14px], w-[200px] etc. Use Tailwind scale values.
- NEVER use daisyUI classes: btn-primary, bg-base-100, card-body, navbar-start, badge-primary, modal-box, form-control, input-bordered, loading-spinner, alert-error, stats, stat-title, stat-value, divider, join, drawer, swap, skeleton (as className string), etc.
- NEVER use Bootstrap classes: d-flex, col-md-4, container-fluid, btn-danger, etc.
LAYOUT:
- All layouts MUST use flex or grid — never use margin/padding alone to create side-by-side layout.
- Responsive: include responsive variants (sm: md: lg:) for grid columns and hidden/visible elements.
BUTTONS — Use the installed Button component OR plain Tailwind. Never ghost/outline-only for primary actions:
  Primary: <Button>Save</Button>  or  <button className="bg-primary text-primary-foreground rounded-md px-4 py-2 text-sm font-medium hover:bg-primary/90 transition-colors">
  Secondary: <Button variant="ghost" size="sm">Cancel</Button>
  Danger: <Button variant="destructive" size="sm">Delete</Button>
BADGES — Use the installed Badge component:
  <Badge variant="success">Active</Badge>  <Badge variant="warning">Pending</Badge>  <Badge variant="destructive">Cancelled</Badge>  <Badge variant="info">New</Badge>
TYPOGRAPHY HIERARCHY:
  H1 (page title): text-2xl font-bold text-foreground
  H2 (section): text-lg font-semibold text-foreground
  Body: text-sm text-foreground
  Muted: text-sm text-muted-foreground
60/30/10 RULE: 60% bg-background/bg-card (neutral), 30% text-foreground/border-border (brand-neutral), 10% bg-primary/text-primary (accent — buttons, badges, highlights only).
`.trim();

const SHADCN_COMPONENT_CATALOG = `
=== AVAILABLE COMPONENTS (already installed — import exactly from these paths) ===
import { Button } from '../components/ui/button'
  variants: "default" | "destructive" | "outline" | "secondary" | "ghost" | "link"
  sizes: "default" | "sm" | "lg" | "icon"
  Examples: <Button>Save</Button>  <Button variant="ghost" size="sm">Cancel</Button>  <Button variant="destructive" size="sm">Delete</Button>

import { Badge } from '../components/ui/badge'
  variants: "default" | "secondary" | "destructive" | "outline" | "success" | "warning" | "info"
  Examples: <Badge variant="success">Active</Badge>  <Badge variant="warning">Pending</Badge>  <Badge variant="info">In Progress</Badge>

import { Card, CardHeader, CardTitle, CardDescription, CardContent, CardFooter } from '../components/ui/card'
import { Input } from '../components/ui/input'
import { Label } from '../components/ui/label'
import { Textarea } from '../components/ui/textarea'
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from '../components/ui/table'
import { Skeleton } from '../components/ui/skeleton'
  Example: <Skeleton className="h-8 w-full" />  <Skeleton className="h-4 w-32" />
import { Separator } from '../components/ui/separator'
import { Alert, AlertDescription } from '../components/ui/alert'

ALLOWED imports ONLY: 'react', 'react-router-dom', '../api/client', '../components/ui/button', '../components/ui/badge', '../components/ui/card', '../components/ui/input', '../components/ui/label', '../components/ui/textarea', '../components/ui/table', '../components/ui/skeleton', '../components/ui/separator', '../components/ui/alert', 'lucide-react'
NO OTHER PACKAGES — framer-motion, recharts, @radix-ui, heroicons, etc. are NOT installed.
`.trim();

// ── Layer 2: Class + import auditor ───────────────────────────────────────────

interface AuditIssue {
  label: string;
  match: string;
  fix: string;
}

const FORBIDDEN_CLASS_PATTERNS: Array<{ re: RegExp; label: string; fix: string }> = [
  { re: /\b(btn-primary|btn-secondary|btn-accent|btn-ghost|btn-link|btn-info|btn-success|btn-warning|btn-error|btn-xs|btn-sm(?!\s)|btn-md|btn-lg)\b/, label: 'daisyUI button class', fix: 'Use <Button> component or className="bg-primary text-primary-foreground rounded-md px-4 py-2"' },
  { re: /\bbg-base-(1|2|3)00\b/, label: 'daisyUI base background', fix: 'Use bg-background, bg-card, or bg-muted' },
  { re: /\b(card-body|card-title|card-actions)\b/, label: 'daisyUI card class', fix: 'Use <Card><CardHeader><CardTitle>/<CardContent> components' },
  { re: /\b(navbar-start|navbar-center|navbar-end)\b/, label: 'daisyUI navbar class', fix: 'Use flex items-center gap-4 for navbar layout' },
  { re: /\b(badge-primary|badge-secondary|badge-success|badge-warning|badge-error|badge-info|badge-ghost)\b/, label: 'daisyUI badge class', fix: 'Use <Badge variant="success|warning|destructive|info"> component' },
  { re: /\b(stat-title|stat-value|stat-desc|stat-figure)\b/, label: 'daisyUI stat class', fix: 'Use <Card><CardContent> with p-4 and text-2xl font-bold for stat value' },
  { re: /\b(modal-box|modal-action|modal-open|modal-backdrop)\b/, label: 'daisyUI modal class', fix: 'Use fixed inset-0 z-50 bg-black/50 overlay with centered div' },
  { re: /\b(form-control|input-bordered|select-bordered|textarea-bordered|label-text)\b/, label: 'daisyUI form class', fix: 'Use <Input>, <Label>, <Textarea> components' },
  { re: /\b(loading loading-spinner|loading-dots|loading-bars)\b/, label: 'daisyUI loading class', fix: 'Use <Skeleton> component or a simple spinner div' },
  { re: /\b(alert-error|alert-success|alert-info|alert-warning)\b/, label: 'daisyUI alert class', fix: 'Use <Alert><AlertDescription> component' },
  { re: /\b(hero-content|hero-overlay)\b/, label: 'daisyUI hero class', fix: 'Use flex flex-col items-center justify-center py-20' },
  { re: /\b(table-zebra|table-sm|table-auto|table-fixed)\b/, label: 'daisyUI table class', fix: 'Use <Table> component from ../components/ui/table' },
  { re: /\b(d-flex|d-block|d-grid|d-none|d-inline)\b/, label: 'Bootstrap display class', fix: 'Use Tailwind: flex, block, grid, hidden, inline' },
  { re: /\bcol-(sm|md|lg|xl|xxl)-\d+\b/, label: 'Bootstrap grid class', fix: 'Use Tailwind grid: grid-cols-3 etc.' },
  { re: /\bcontainer-fluid\b|\brow\s+(?=g-)/, label: 'Bootstrap layout class', fix: 'Use Tailwind: w-full, flex, gap-*' },
  { re: /\[#[0-9a-fA-F]{3,8}\]/, label: 'arbitrary hex color', fix: 'Use design tokens: text-primary, bg-card, text-foreground etc.' },
  { re: /\[\d+px\]/, label: 'arbitrary pixel value', fix: 'Use Tailwind spacing scale: p-4, w-48, h-12 etc.' },
];

const ALLOWED_IMPORT_PACKAGES = new Set([
  'react', 'react-dom', 'react-router-dom',
  '../api/client', '../../api/client', './api/client',
  '../components/ui/button', '../components/ui/badge', '../components/ui/card',
  '../components/ui/input', '../components/ui/label', '../components/ui/textarea',
  '../components/ui/table', '../components/ui/skeleton', '../components/ui/separator',
  '../components/ui/alert', '../components/ui/select',
  'lucide-react',
  'class-variance-authority', 'clsx', 'tailwind-merge',
]);

function auditCode(code: string): AuditIssue[] {
  const issues: AuditIssue[] = [];

  // Class pattern audit
  for (const { re, label, fix } of FORBIDDEN_CLASS_PATTERNS) {
    const match = code.match(re);
    if (match) issues.push({ label, match: match[0], fix });
  }

  // Import audit — only flag packages, not relative paths
  const importRe = /from\s+['"]([^'"]+)['"]/g;
  let m: RegExpExecArray | null;
  while ((m = importRe.exec(code)) !== null) {
    const pkg = m[1];
    // Check absolute package imports (no ./ or ../)
    if (!pkg.startsWith('.') && !ALLOWED_IMPORT_PACKAGES.has(pkg)) {
      issues.push({
        label: `unlisted package import`,
        match: pkg,
        fix: `Remove this import — package is not installed. Use only: react, react-router-dom, lucide-react, ../components/ui/*, ../api/client`
      });
    }
    // Check relative UI imports that aren't in our whitelist
    if (pkg.startsWith('.') && ALLOWED_IMPORT_PACKAGES.size > 0) {
      const knownRelative = [...ALLOWED_IMPORT_PACKAGES].filter(p => p.startsWith('.'));
      if (!knownRelative.includes(pkg) && pkg.includes('/components/ui/')) {
        // It's a UI component import — check if it's a known one
        const baseName = pkg.split('/').pop();
        const knownComponents = ['button','badge','card','input','label','textarea','table','skeleton','separator','alert','select'];
        if (baseName && !knownComponents.includes(baseName)) {
          issues.push({ label: `unknown ui component`, match: pkg, fix: `Only use these ui components: ${knownComponents.join(', ')}` });
        }
      }
    }
  }

  return issues;
}

// ── Repair ─────────────────────────────────────────────────────────────────────

async function repair(
  code: string,
  issues: string[],
  componentName: string,
  rotator: KeyRotator
): Promise<string> {
  const structuralIssues = issues.filter(i => !i.startsWith('FORBIDDEN:'));
  const forbiddenIssues = issues.filter(i => i.startsWith('FORBIDDEN:'));

  const prompt = `Fix ALL issues in this React TypeScript component and return ONLY the corrected code.

${structuralIssues.length > 0 ? `STRUCTURAL ISSUES TO FIX:
${structuralIssues.map((i, n) => `${n + 1}. ${i}`).join('\n')}

` : ''}${forbiddenIssues.length > 0 ? `FORBIDDEN CSS/IMPORT ISSUES — replace every occurrence:
${forbiddenIssues.map(i => `• ${i.replace('FORBIDDEN: ', '')}`).join('\n')}

` : ''}${TAILWIND_CONSTRAINT_RULES}

OUTPUT RULES:
- Start directly with: import
- End with: export default ${componentName};
- No markdown fences, no explanatory text

ORIGINAL CODE:
${code}

Fixed component:`;

  const fixed = await callLLMRepair(rotator, prompt);
  return cleanCode(fixed);
}

// ── Post-generation LLM repair (called from generators/index.ts repair loop) ──

export async function repairPageWithLLM(
  code: string,
  tscErrors: string,
  rotator: KeyRotator
): Promise<string> {
  const prompt = `A React TypeScript page component has TypeScript compiler errors. Fix ALL errors and return ONLY the corrected code.

TYPESCRIPT ERRORS:
${tscErrors}

RULES:
- Fix every error listed above
- Keep the component's visual design and logic intact
- Start directly with: import
- No markdown fences, no explanations
- Form fields: use (form.elements.namedItem('name') as HTMLInputElement).value — never e.target[0]
- API calls: always await api.get<{items: any[], total: number}>('/path') — never pass Promise where number expected
- Use any[] for API item arrays — never invent entity type names that aren't imported

ORIGINAL CODE:
${code}

Return the fully fixed component:`;

  return cleanCode(await callLLMRepair(rotator, prompt));
}

// ── Per-entity list page ───────────────────────────────────────────────────────

async function generateEntityListPage(
  entity: ValidatedEntity,
  opts: CodegenOptions,
  layoutHint: string
): Promise<string> {
  const apiPath = tableNameFor(entity.name);
  const iface = buildInterface(entity);
  const fieldSummary = buildFieldSummary(entity);
  const designSpec = opts.research.entityDesignSpecs[entity.name] ?? opts.research.researchContext;

  const humanName = entity.name.replace(/_+$/, '').replace(/([a-z])([A-Z])/g, '$1 $2');
  const prompt = `You are a senior React/TypeScript developer. Generate a production-quality ${humanName} management page for a ${opts.research.appCategory} app called "${opts.spec.projectName}" (similar to ${opts.research.similarApps.join(', ')}).

=== DESIGN RESEARCH ===
${opts.research.researchContext}

=== ENTITY-SPECIFIC DESIGN SPEC ===
${designSpec}

=== PREFERRED LAYOUT ===
${layoutHint} — choose between: table (dense rows with columns), kanban (status columns), or cards (grid of cards). Use the layout that real ${opts.research.appCategory} apps use for this type of data.

=== TECH STACK ===
- React 18 + TypeScript
- Tailwind CSS (dark theme via CSS variables — bg-background is the page, bg-card for panels)
- React Router v6

${SHADCN_COMPONENT_CATALOG}

${TAILWIND_CONSTRAINT_RULES}

=== API CLIENT ===
Import: import { api } from '../api/client'
Usage:
  api.get<T>(path)           → GET  /api{path}
  api.post<T>(path, body)    → POST /api{path}
  api.put<T>(path, body)     → PUT  /api{path}
  api.del(path)              → DELETE /api{path}

=== ENTITY ===
${iface}

Fields detail:
${fieldSummary}

API:
  GET  /${apiPath}?page=1&limit=50   → { items: ${entity.name}[], total: number, pages: number }
  POST /${apiPath}                    → ${entity.name}
  PUT  /${apiPath}/{id}               → ${entity.name}
  DELETE /${apiPath}/{id}             → 204

=== REQUIREMENTS ===
1. Loading state: use <Skeleton className="h-8 w-full" /> rows — NOT just "Loading..."
2. Empty state: large emoji (📭) + h2 title + muted subtitle, flex flex-col items-center justify-center py-20 text-center
3. Create/Edit: inline modal overlay (fixed inset-0 z-50 bg-black/60 flex items-center justify-center) with a bg-card rounded-xl border border-border p-6 panel. Pre-populate form for edit. Use <Input>, <Label>, <Textarea> components.
4. Delete: window.confirm then api.del, then refresh list
5. Status/enum fields: use <Badge> with appropriate variant — success=active/done/completed, warning=pending/draft, destructive=cancelled/rejected, info=open/new/in_progress
6. Dates: ALWAYS parse safely: new Date(item.created_at ?? '').toLocaleDateString('en-US', {year:'numeric',month:'short',day:'numeric'})
7. Make it look like REAL ${opts.research.appCategory} software — appropriate column widths, data density, right actions per row
8. Primary action button (Create): <Button> (default variant). Row actions: <Button variant="ghost" size="sm">. Delete: <Button variant="destructive" size="sm">
9. Page container: bg-background min-h-screen. Content panels: bg-card rounded-xl border border-border

=== CRITICAL RULES ===
- ONLY import from: 'react', 'react-router-dom', '../api/client', '../components/ui/*', 'lucide-react'
- Component name: ${entity.name}Page
- Last line MUST be: export default ${entity.name}Page;
- NO markdown fences, NO explanations — raw TypeScript code only
- Start with: import { useState

=== TYPESCRIPT RULES (strictly enforced — violations cause build failure) ===
- api.get<T> returns Promise<T> — always await and type: const data = await api.get<{items: ${entity.name}[], total: number}>('/${apiPath}')
- NEVER use fetch() directly — use api.get/post/put/del only
- ALL interface fields must be NON-OPTIONAL (use 'string' not 'string | undefined') — match the interface above exactly
- Form submit handler MUST be: (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const form = e.currentTarget; ... }
- Access form fields via: (form.elements.namedItem('fieldName') as HTMLInputElement).value — NEVER index e.target by number
- useState with entity: const [selected, setSelected] = useState<${entity.name} | null>(null)
- When setting state from API response, cast explicitly: setSelected(data as ${entity.name})
- NO 'any' types — use proper TypeScript types throughout`;

  let code = cleanCode(await callLLMCode(opts.rotator, prompt));

  for (let attempt = 0; attempt < 3; attempt++) {
    const issues = validate(code, `${entity.name}Page`);
    if (issues.length === 0) break;
    opts.onProgress?.(`Repairing ${entity.name}Page (attempt ${attempt + 1})…`);
    code = await repair(code, issues, `${entity.name}Page`, opts.rotator);
  }

  return code;
}

// ── Per-entity detail page ─────────────────────────────────────────────────────

async function generateEntityDetailPage(
  entity: ValidatedEntity,
  spec: ValidatedSpec,
  opts: CodegenOptions
): Promise<string> {
  const apiPath = tableNameFor(entity.name);
  const iface = buildInterface(entity);
  const fieldSummary = buildFieldSummary(entity);

  // Find related entities (entities that have FK to this one)
  const related = spec.entities.filter(other =>
    other.name !== entity.name &&
    other.fields.some(f =>
      f.name.toLowerCase().includes(entity.name.toLowerCase()) && f.type === 'uuid'
    )
  );

  const relatedSection = related.length > 0
    ? `RELATED ENTITIES (show as a section on the detail page):\n${related.map(r => {
        const fkField = r.fields.find(f =>
          f.name.toLowerCase().includes(entity.name.toLowerCase()) && f.type === 'uuid'
        )!;
        return `  - ${r.name}: GET /${tableNameFor(r.name)}?${fieldToColumn(fkField.name)}={id}&limit=20`;
      }).join('\n')}`
    : '';

  const prompt = `You are a senior React/TypeScript developer. Generate a detail/profile page for a single ${entity.name} record in a ${opts.research.appCategory} app called "${opts.spec.projectName}".

=== DESIGN RESEARCH ===
${opts.research.researchContext}

=== TECH STACK ===
- React 18 + TypeScript
- Tailwind CSS (dark theme via CSS variables)
- React Router v6 (use useParams for the id)

${SHADCN_COMPONENT_CATALOG}

${TAILWIND_CONSTRAINT_RULES}

=== API CLIENT ===
Import: import { api } from '../api/client'
  api.get<T>(path), api.post<T>(path, body), api.put<T>(path, body), api.del(path)

=== ENTITY ===
${iface}

Fields:
${fieldSummary}

API:
  GET /${apiPath}/{id}    → ${entity.name}
  PUT /${apiPath}/{id}    → ${entity.name}
  DELETE /${apiPath}/{id} → 204 (then navigate to /${apiPath})

${relatedSection}

=== REQUIREMENTS ===
1. Breadcrumb: simple flex items-center gap-2 with a ChevronLeft icon link back to the list page
2. Header: entity title/name as text-2xl font-bold, <Badge> for status if applicable, Edit and Delete buttons in the top-right
3. Detail panel: <Card><CardContent> with a dl grid (grid grid-cols-2 gap-4) for field label/value pairs. Use <Separator /> between sections.
4. Status/enum: <Badge variant="success|warning|destructive|info">
5. Dates formatted as "Jan 15, 2024" — always parse safely: new Date(item.created_at ?? '')
6. Edit button opens a fixed inset-0 z-50 bg-black/60 overlay with a bg-card rounded-xl border border-border p-6 panel, all editable fields pre-populated using <Input>, <Label>, <Textarea>
7. Delete: window.confirm → api.del → navigate back to list
8. Loading: centered <Skeleton> rows — <Skeleton className="h-8 w-64" />
9. Error state: <Alert><AlertDescription>{error}</AlertDescription></Alert>
${related.length > 0 ? `10. Related ${related.map(r => r.name).join(', ')} section: fetch and show as a <Card> with list items` : ''}

=== CRITICAL RULES ===
- ONLY import from: 'react', 'react-router-dom', '../api/client', '../components/ui/*', 'lucide-react'
- Component name: ${entity.name}DetailPage
- Last line MUST be: export default ${entity.name}DetailPage;
- NO markdown fences — raw TypeScript code only
- Start with: import { useState`;

  let code = cleanCode(await callLLMCode(opts.rotator, prompt));

  for (let attempt = 0; attempt < 3; attempt++) {
    const issues = validate(code, `${entity.name}DetailPage`);
    if (issues.length === 0) break;
    opts.onProgress?.(`Repairing ${entity.name}DetailPage (attempt ${attempt + 1})…`);
    code = await repair(code, issues, `${entity.name}DetailPage`, opts.rotator);
  }

  return code;
}

// ── Dashboard page ─────────────────────────────────────────────────────────────

async function generateDashboardPage(opts: CodegenOptions): Promise<string> {
  const entities = opts.spec.entities.filter(e => e.name.toLowerCase() !== 'user');
  const entityList = entities.map(e => {
    const path = tableNameFor(e.name);
    return `  - ${e.name}: GET /${path}?page=1&limit=5 → { items: any[], total: number }`;
  }).join('\n');

  const prompt = `Generate a Dashboard overview page for a ${opts.research.appCategory} app called "${opts.spec.projectName}" (similar to ${opts.research.similarApps.join(', ')}).

=== DESIGN RESEARCH ===
${opts.research.researchContext}

${SHADCN_COMPONENT_CATALOG}

${TAILWIND_CONSTRAINT_RULES}

=== API CLIENT ===
import { api } from '../api/client'

=== ENTITIES & ENDPOINTS ===
${entityList}

=== REQUIREMENTS ===
1. Header: "Overview" h1 (text-2xl font-bold) with subtitle showing app name + today's date (text-sm text-muted-foreground)
2. Top row: metric cards using <Card><CardContent> for each entity — total count from API with a lucide icon (import from 'lucide-react'), entity label, and large count number (text-3xl font-bold)
3. Recent data: 2 "Recent X" <Card> panels with their last 5 items as a divide-y divide-border list with name + formatted date
4. Use <Link> to entity pages for both the metric cards and recent items
5. Loading: <Skeleton className="h-8 w-24" /> while counts load
6. Design like a real ${opts.research.appCategory} dashboard — clean, data-dense, professional

=== CRITICAL RULES ===
- ONLY import from: 'react', 'react-router-dom', '../api/client', '../components/ui/*', 'lucide-react'
- Component name: DashboardPage
- Last line: export default DashboardPage;
- NO markdown fences — raw TypeScript only
- Start with: import { useState

=== TYPESCRIPT RULES (violations cause build failure) ===
- api.get<T> returns Promise<T> directly — ALWAYS await with explicit type: const data = await api.get<{items: any[], total: number}>('/path')
- NEVER use fetch() — use api.get/post/put/del only
- For item arrays from API: ALWAYS use any[] — NEVER use entity names (Employee, Shift, LeaveRequest, etc.) as TypeScript types because they are NOT imported or defined
- For counts: const [count, setCount] = useState<number>(0) then setCount(data.total)
- For recent items: const [items, setItems] = useState<any[]>([])
- DO NOT pass Promise<any> where number is expected — always await first
- Dates: ALWAYS parse safely: new Date(item.created_at ?? '').toLocaleDateString('en-US', {year:'numeric',month:'short',day:'numeric'}) — never pass undefined/null to new Date()`;

  let code = cleanCode(await callLLMCode(opts.rotator, prompt));

  for (let attempt = 0; attempt < 3; attempt++) {
    const issues = validate(code, 'DashboardPage');
    if (issues.length === 0) break;
    opts.onProgress?.(`Repairing DashboardPage (attempt ${attempt + 1})…`);
    code = await repair(code, issues, 'DashboardPage', opts.rotator);
  }

  return code;
}

// ── Landing page ───────────────────────────────────────────────────────────────

async function generateLandingPage(
  opts: CodegenOptions,
  landingCopy?: import('./research').LandingPageCopy
): Promise<string> {
  const entities = opts.spec.entities.filter(e => e.name.toLowerCase() !== 'user');
  const copySection = landingCopy
    ? `=== LANDING COPY (USE EXACTLY) ===
Tagline: "${landingCopy.tagline}"
Subheadline: "${landingCopy.subheadline}"
CTA button: "${landingCopy.ctaText}"
Social proof: "${landingCopy.socialProof}"
Features:
${landingCopy.features.map((f, i) => `  ${i + 1}. ${f.icon} ${f.title} — ${f.description}`).join('\n')}
Steps:
${landingCopy.steps.map((s, i) => `  Step ${i + 1}: ${s.title} — ${s.description}`).join('\n')}`
    : `Invent good landing copy for a ${opts.research.appCategory} app called "${opts.spec.projectName}".`;

  const prompt = `Generate a complete, beautiful SaaS landing page for a ${opts.research.appCategory} web app.

=== DESIGN RESEARCH (visual inspiration from real ${opts.research.appCategory} apps) ===
${opts.research.researchContext}

=== APP INFO ===
Name: "${opts.spec.projectName}"
Similar to: ${opts.research.similarApps.join(', ')}
Core entities: ${entities.map(e => e.name).join(', ')}

${copySection}

=== TECH STACK ===
- React 18 + TypeScript
- Tailwind CSS (dark theme, CSS variable-based design tokens) — NO daisyUI
- React Router v6 (use Link for internal navigation, useNavigate hook)

=== CSS DESIGN TOKENS (Tailwind classes you MUST use — these map to CSS variables) ===
Backgrounds:  bg-background (page), bg-card (panels), bg-muted (subtle sections)
Text:         text-foreground (primary), text-muted-foreground (secondary)
Primary:      bg-primary, text-primary-foreground, text-primary (for accents)
Border:       border-border, divide-border
Buttons (build inline):
  Primary: "inline-flex items-center justify-center rounded-lg bg-primary text-primary-foreground px-6 py-2.5 text-sm font-semibold hover:opacity-90 transition"
  Outline: "inline-flex items-center justify-center rounded-lg border border-border bg-transparent text-foreground px-6 py-2.5 text-sm font-semibold hover:bg-muted transition"
Cards: "rounded-xl border border-border bg-card p-6"

=== SECTIONS TO INCLUDE ===
1. Navbar: sticky top-0 z-50, bg-background/80 backdrop-blur, border-b border-border. Logo left (app name + colored dot), right: "Sign in" (outline button small), "Get started" (primary button small)
2. Hero: large bold headline (text-4xl/5xl font-extrabold), muted subheadline, two CTA buttons side by side, AND below the buttons: a browser-chrome mock preview div (rounded-xl border border-border bg-card shadow-2xl) showing a mini dashboard — a header row with the app name, then a grid of stat cards (bg-muted rounded-lg p-4) for each entity with a label and a sample number
3. Features: "What you get" — 3-column grid of feature cards (rounded-xl border border-border bg-card p-6) with large emoji icon, bold title, muted description
4. How it works: 3 numbered steps with a subtle connecting gradient line, each step has a circle number badge (bg-primary text-primary-foreground rounded-full w-8 h-8)
5. Bottom CTA: full-width bg-card section, centered headline + primary button
6. Footer: bg-background, border-t border-border, app name left, "Built with StackGen" + API Docs link right

=== VISUAL REQUIREMENTS ===
- Dark theme — bg-background is very dark (#0a0a0f range). Make sure section contrast comes from bg-card vs bg-background vs bg-muted
- The mock app preview must show real entity names (${entities.map(e => e.name).join(', ')}) as stat card labels with realistic numbers
- Feature icons: use emoji (NO external icon libraries)
- Make it look genuinely like the landing pages of ${opts.research.similarApps.join(', ')}
- Add a subtle radial gradient glow behind the hero (bg-primary/10 blur-3xl rounded-full absolute — use CSS inline style for the primary color)
- Generous spacing: py-20 for sections, px-6 max-w-6xl mx-auto for containers

=== NAVIGATION ===
- Sign in → /login
- Get started → /register

=== PROPS ===
The component receives: interface LandingPageProps { onGuest: () => void }
- The "Get started" / hero CTA button must call onGuest() then use useNavigate to go to '/dashboard'
- Also add a small "Continue as guest →" text link (text-muted-foreground hover:text-foreground underline-offset-4 underline text-sm) near the CTA buttons

=== CRITICAL RULES ===
- ONLY import from: 'react', 'react-router-dom'
- NO external icon libraries — use emoji for icons
- Component name: LandingPage
- Props: ({ onGuest }: LandingPageProps)
- Last line: export default LandingPage;
- NO markdown fences — raw TypeScript only
- Start with: import React`;

  let code = cleanCode(await callLLMCode(opts.rotator, prompt));

  for (let attempt = 0; attempt < 3; attempt++) {
    const issues = validate(code, 'LandingPage');
    if (issues.length === 0) break;
    opts.onProgress?.(`Repairing LandingPage (attempt ${attempt + 1})…`);
    code = await repair(code, issues, 'LandingPage', opts.rotator);
  }

  return code;
}

// ── Main export ────────────────────────────────────────────────────────────────

export interface GeneratedPages {
  landing: string;
  dashboard: string;
  entityPages: Record<string, string>;     // entityName → list page TSX
  entityDetailPages: Record<string, string>; // entityName → detail page TSX
}

export async function generateAllPages(
  opts: CodegenOptions,
  landingCopy?: import('./research').LandingPageCopy
): Promise<GeneratedPages> {
  const { spec, research } = opts;
  const log = opts.onProgress ?? (() => {});
  const entities = spec.entities.filter(e => e.name.toLowerCase() !== 'user');

  const layoutHints: Record<string, string> = {};
  for (const layout of research.entityLayouts) {
    layoutHints[layout.entityName] = `${layout.layoutType} — ${layout.hint}`;
  }

  // Collect partial results — a page that errors just won't be in the map
  // (generator falls back to template for that entity)
  let landing = '';
  let dashboard = '';
  const entityPages: Record<string, string> = {};
  const entityDetailPages: Record<string, string> = {};

  // Helper: run a generation task with optional Groq fallback when Gemini is rate-limited
  async function tryGenerate(
    label: string,
    fn: (o: CodegenOptions) => Promise<string>
  ): Promise<string> {
    log(`Generating ${label}…`);
    try {
      const code = await fn(opts);
      await sleep(INTER_PAGE_SLEEP_MS);
      return code;
    } catch (e) {
      const msg = String(e);
      // If Gemini failed with rate limit and we have a Groq fallback, try Groq
      if (opts.fallbackRotator && isGeminiRotator(opts.rotator) && msg.includes('rate limit')) {
        log(`${label} — Gemini rate limited, retrying with Groq…`);
        try {
          const groqOpts = { ...opts, rotator: opts.fallbackRotator, fallbackRotator: undefined };
          const code = await fn(groqOpts);
          await sleep(INTER_PAGE_SLEEP_MS);
          return code;
        } catch (e2) {
          const msg2 = String(e2);
          log(`${label} failed on Groq too (${msg2.slice(0, 80)}) — pausing for user input`);
          // Both providers exhausted — pause and wait for user to add a key
          if (opts.rawEmit) {
            const { pauseForApiKey } = await import('../../utils/pause-controller');
            const choice = await pauseForApiKey(opts.rawEmit, 'Groq', label);
            if (!choice.continueWithTemplates && choice.newKey) {
              log(`${label} — user provided new ${choice.provider ?? 'Groq'} key, retrying…`);
              const provider = (choice.provider ?? 'groq').toLowerCase();
              const freshRotator = new KeyRotator(
                provider === 'gemini' ? 'AIza' : 'gsk_',
                choice.newKey
              );
              const retryOpts = provider === 'gemini'
                ? { ...opts, rotator: freshRotator, fallbackRotator: opts.fallbackRotator }
                : { ...opts, rotator: freshRotator, fallbackRotator: undefined };
              try {
                const code = await fn(retryOpts);
                await sleep(INTER_PAGE_SLEEP_MS);
                return code;
              } catch {
                log(`${label} still failed after new key — using template`);
              }
            }
          }
          log(`${label} — continuing with template`);
          return '';
        }
      }
      // Single-provider failure (Groq-only setup)
      if (msg.includes('rate limit') || msg.includes('exhausted')) {
        log(`${label} failed (${msg.slice(0, 80)}) — pausing for user input`);
        if (opts.rawEmit) {
          const { pauseForApiKey } = await import('../../utils/pause-controller');
          const choice = await pauseForApiKey(opts.rawEmit, 'Groq', label);
          if (!choice.continueWithTemplates && choice.newKey) {
            const freshRotator = new KeyRotator('gsk_', choice.newKey);
            try {
              const code = await fn({ ...opts, rotator: freshRotator });
              await sleep(INTER_PAGE_SLEEP_MS);
              return code;
            } catch {
              log(`${label} still failed after new key — using template`);
            }
          }
        }
      } else {
        log(`${label} failed (${msg.slice(0, 120)}) — will use template`);
      }
      return '';
    }
  }

  landing   = await tryGenerate('LandingPage',   (o) => generateLandingPage(o, landingCopy));
  dashboard = await tryGenerate('DashboardPage', (o) => generateDashboardPage(o));

  // Select top 3 entities by research priority (research already ranked by importance)
  // All other entities + all detail pages use template fallbacks in the assembly phase
  const researchOrder = research.entityLayouts.map(l => l.entityName);
  const seen = new Set<string>();
  const prioritized: typeof entities = [];

  for (const name of researchOrder) {
    const entity = entities.find(e => e.name === name);
    if (entity && !seen.has(entity.name)) {
      seen.add(entity.name);
      prioritized.push(entity);
    }
  }
  for (const entity of entities) {
    if (!seen.has(entity.name)) {
      seen.add(entity.name);
      prioritized.push(entity);
    }
  }

  for (const entity of prioritized.slice(0, 3)) {
    const hint = layoutHints[entity.name] ?? 'table';
    const listCode = await tryGenerate(
      `${entity.name}Page`,
      (o) => generateEntityListPage(entity, o, hint)
    );
    if (listCode) entityPages[entity.name] = listCode;
  }
  // entityDetailPages stays empty — assembly phase falls back to templates for all detail pages

  const aiPageCount = (landing ? 1 : 0) + (dashboard ? 1 : 0) + Object.keys(entityPages).length;
  log(`Done — ${aiPageCount} pages AI-generated, rest use templates`);

  return { landing, dashboard, entityPages, entityDetailPages };
}
