import { Router, Request, Response } from 'express';
import { spawnSync } from 'child_process';
import { readProject } from '../../storage/projects';
import { readConfig } from '../../storage/config';
import { log } from '../../utils/logger';

const router = Router();

// GET /api/projects/:name
router.get('/:name', async (req: Request, res: Response) => {
  const project = await readProject(req.params.name);
  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }
  res.json(project);
});

// POST /api/projects/:name/seed
router.post('/:name/seed', async (req: Request, res: Response) => {
  const project = await readProject(req.params.name);
  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

  log.info(`Seeding project: ${req.params.name}`);

  const result = spawnSync(
    'docker',
    ['compose', 'exec', '-T', 'api', 'python', '-m', 'scripts.seed'],
    { cwd: project.outputPath, stdio: 'pipe', timeout: 30_000 }
  );

  const stdout = result.stdout?.toString() ?? '';
  const stderr = result.stderr?.toString() ?? '';

  if (result.status !== 0) {
    log.warn(`Seed failed for ${req.params.name}: ${stderr}`);
    res.json({ ok: false, error: stderr || 'Seed script failed' });
    return;
  }

  log.info(`Seed complete: ${req.params.name}`);
  res.json({ ok: true, output: stdout });
});

// POST /api/projects/:name/stop  — stop running containers (frees ports)
router.post('/:name/stop', async (req: Request, res: Response) => {
  const project = await readProject(req.params.name);
  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

  log.info(`Stopping project: ${req.params.name}`);

  const result = spawnSync(
    'docker',
    ['compose', 'stop'],
    { cwd: project.outputPath, stdio: 'pipe', timeout: 30_000 }
  );

  if (result.status !== 0) {
    const stderr = result.stderr?.toString() ?? '';
    log.warn(`Stop failed for ${req.params.name}: ${stderr}`);
    res.json({ ok: false, error: stderr || 'Failed to stop containers' });
    return;
  }

  log.info(`Stopped: ${req.params.name}`);
  res.json({ ok: true });
});

// POST /api/projects/:name/query  — run raw SQL
router.post('/:name/query', async (req: Request, res: Response) => {
  const { sql } = req.body as { sql?: string };
  if (!sql?.trim()) { res.status(400).json({ error: 'sql is required' }); return; }

  const project = await readProject(req.params.name);
  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

  const { columns, rows, error } = runSql(sql, req.params.name, project.outputPath);
  if (error) { res.json({ ok: false, error }); return; }
  res.json({ ok: true, sql, columns, rows });
});

// POST /api/projects/:name/nl-query  — natural language → SQL → execute
router.post('/:name/nl-query', async (req: Request, res: Response) => {
  const { question } = req.body as { question?: string };
  if (!question?.trim()) { res.status(400).json({ error: 'question is required' }); return; }

  const config = await readConfig();
  if (!config?.groqApiKey) { res.status(401).json({ error: 'No Groq API key configured' }); return; }

  const project = await readProject(req.params.name);
  if (!project) { res.status(404).json({ error: 'Project not found' }); return; }

  const schema = buildSchemaContext(project.validatedSpec);

  let sql: string;
  try {
    sql = await groqNlToSql(question, schema, config.groqApiKey);
    log.info(`NL→SQL: "${question}" → ${sql}`);
  } catch (err) {
    res.json({ ok: false, error: `Could not convert question to SQL: ${err}` });
    return;
  }

  const { columns, rows, error } = runSql(sql, req.params.name, project.outputPath);
  if (error) { res.json({ ok: false, sql, error }); return; }
  res.json({ ok: true, sql, columns, rows });
});

// ── Helpers ───────────────────────────────────────────────────────────────────

function runSql(
  sql: string,
  projectName: string,
  cwd: string
): { columns: string[]; rows: string[][]; error?: string } {
  const result = spawnSync(
    'docker',
    ['compose', 'exec', '-T', 'db',
      'psql', '-U', 'postgres', '-d', projectName,
      '--csv', '-A', '-c', sql],
    { cwd, stdio: 'pipe', timeout: 10_000 }
  );

  if (result.status !== 0) {
    const err = result.stderr?.toString() ?? 'Query failed';
    return { columns: [], rows: [], error: err.trim() };
  }

  const output = result.stdout?.toString() ?? '';
  return parseCsv(output);
}

function parseCsv(raw: string): { columns: string[]; rows: string[][] } {
  const lines = raw.trim().split('\n').filter(l => l.trim());
  if (lines.length === 0) return { columns: [], rows: [] };

  const parseRow = (line: string): string[] => {
    const result: string[] = [];
    let cur = '';
    let inQ = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQ && line[i + 1] === '"') { cur += '"'; i++; }
        else inQ = !inQ;
      } else if (ch === ',' && !inQ) {
        result.push(cur); cur = '';
      } else {
        cur += ch;
      }
    }
    result.push(cur);
    return result;
  };

  // psql --csv output: first line = headers, then rows, then "N rows" footer — skip footer
  const dataLines = lines.filter(l => !/^\(\d+ rows?\)$/.test(l.trim()));
  const columns = parseRow(dataLines[0]);
  const rows = dataLines.slice(1).map(parseRow);
  return { columns, rows };
}

function buildSchemaContext(validatedSpec: unknown): string {
  const spec = validatedSpec as {
    entities?: Array<{
      name: string;
      fields: Array<{ name: string; type: string; values?: string[] }>;
    }>;
    relationships?: Array<{ from: string; to: string; type: string }>;
  };

  if (!spec?.entities) return '';

  const tableLines = spec.entities.map(e => {
    const tableName = toSnakeCase(e.name) + 's';
    const cols = e.fields.map(f => {
      const col = toSnakeCase(f.name);
      const typeDesc = f.values ? `${f.type}(${f.values.join('|')})` : f.type;
      return `${col} ${typeDesc}`;
    });

    // Add FK columns from relationships
    const fks = (spec.relationships ?? [])
      .filter(r => r.to === e.name && (r.type === 'one-to-many' || r.type === 'one-to-one'))
      .map(r => `${toSnakeCase(r.from)}_id uuid FK→${toSnakeCase(r.from)}s.id`);

    return `  ${tableName}(${[...cols, ...fks].join(', ')})`;
  });

  return `Tables:\n${tableLines.join('\n')}`;
}

function toSnakeCase(s: string): string {
  return s.replace(/([A-Z])/g, m => '_' + m.toLowerCase()).replace(/^_/, '');
}

async function groqNlToSql(question: string, schema: string, apiKey: string): Promise<string> {
  const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: 'llama-3.3-70b-versatile',
      messages: [
        {
          role: 'system',
          content: `You are a PostgreSQL expert. Convert natural language to a single SQL SELECT query.

${schema}

Rules:
- Return ONLY the raw SQL query — no explanation, no markdown, no backticks
- Use lowercase table and column names
- For text comparisons use ILIKE
- Always include LIMIT 100 unless the user specifies a count
- Use proper PostgreSQL syntax
- Never use DROP, DELETE, UPDATE, INSERT, or any mutating statements`
        },
        { role: 'user', content: question }
      ],
      temperature: 0.1,
      max_tokens: 300
    })
  });

  const data = await response.json() as { choices?: Array<{ message?: { content?: string } }> };
  const raw = data.choices?.[0]?.message?.content?.trim() ?? '';
  // Strip accidental markdown
  return raw.replace(/^```sql\s*/i, '').replace(/^```\s*/i, '').replace(/\s*```$/, '').trim();
}

export default router;
