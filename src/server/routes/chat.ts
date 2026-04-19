import { Router, Request, Response } from 'express';
import { readConfig } from '../../storage/config';
import { updateState, readState } from '../../storage/state';
import { addConversation, updateConversation, appendMessageToConversation } from '../../storage/history';
import { parseDescription } from '../../parser';
import { validateSpec } from '../../validator';
import { generateId } from '../../utils/id';
import { log } from '../../utils/logger';
import type { EmitFn } from '../websocket';
import type { ValidatedSpec } from '../../validator/types';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODEL = 'llama-3.3-70b-versatile';

async function callGroqJson(
  systemPrompt: string,
  userMessage: string,
  apiKey: string
): Promise<unknown> {
  const response = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        { role: 'user', content: userMessage }
      ],
      temperature: 0.1,
      max_tokens: 3000,
      response_format: { type: 'json_object' }
    })
  });
  if (!response.ok) throw new Error(`Groq error ${response.status}: ${await response.text()}`);
  const data = await response.json() as { choices: Array<{ message: { content: string } }> };
  return JSON.parse(data.choices?.[0]?.message?.content ?? '{}');
}

async function callGroqText(
  systemPrompt: string,
  history: Array<{ role: string; content: string }>,
  question: string,
  apiKey: string
): Promise<string> {
  const response = await fetch(GROQ_URL, {
    method: 'POST',
    headers: { 'Authorization': `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        ...history,
        { role: 'user', content: question }
      ],
      temperature: 0.7,
      max_tokens: 350
    })
  });
  if (!response.ok) throw new Error(`Groq error ${response.status}: ${await response.text()}`);
  const data = await response.json() as { choices: Array<{ message: { content: string } }> };
  return data.choices?.[0]?.message?.content?.trim() ?? 'Sorry, I could not generate an answer.';
}

function buildSpecContext(spec: ValidatedSpec, description: string): string {
  const lines: string[] = [];
  lines.push(`Original description: "${description}"`);
  lines.push(`Project name: ${spec.projectName}`);
  lines.push('');
  lines.push('Entities:');
  for (const entity of spec.entities) {
    const custom = entity.fields.filter(f => !['id', 'createdAt', 'updatedAt'].includes(f.name));
    const fieldStr = custom.length > 0
      ? custom.map(f => {
          let desc = `${f.name}: ${f.type}`;
          if (f.values?.length) desc += ` (${f.values.join('/')})`;
          if (f.nullable) desc += ', optional';
          if (f.unique) desc += ', unique';
          return desc;
        }).join(', ')
      : 'no custom fields';
    lines.push(`  - ${entity.name}: ${fieldStr}`);
  }
  if (spec.relationships.length > 0) {
    lines.push('');
    lines.push('Relationships:');
    for (const rel of spec.relationships) {
      lines.push(`  - ${rel.from} ${rel.type} ${rel.to}${rel.through ? ` (through ${rel.through})` : ''}`);
    }
  }
  return lines.join('\n');
}

export function createChatRouter(emit: EmitFn) {
  const router = Router();

  router.post('/', async (req: Request, res: Response) => {
    const { message, conversationId } = req.body as {
      message?: string;
      conversationId?: string;
    };

    if (!message || typeof message !== 'string' || message.trim() === '') {
      res.status(400).json({ error: 'message is required' });
      return;
    }

    const config = await readConfig();
    if (!config?.groqApiKey) {
      res.status(401).json({ error: 'No Groq API key configured' });
      return;
    }

    const convId = conversationId ?? generateId();
    const now = new Date().toISOString();

    // Ensure conversation exists in history
    if (!conversationId) {
      await addConversation({
        id: convId,
        title: message.slice(0, 60),
        createdAt: now,
        status: 'generating',
        messages: [{ role: 'user', content: message, timestamp: now }]
      });
    } else {
      await updateConversation(convId, {
        messages: [] // caller tracks messages; this just ensures it exists
      });
    }

    try {
      // ── Phase: parsing ────────────────────────────────────────────────────
      await updateState({ phase: 'parsing', pendingProject: {
        conversationId: convId,
        description: message
      }});

      emit({ step: 'parsing', status: 'running', message: 'Parsing your description...' });

      log.info('Calling Groq API...', { msgLen: message.length });
      let rawSpec: unknown;
      try {
        rawSpec = await parseDescription(message, config.groqApiKey);
      } catch (parseErr) {
        const errMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        emit({ step: 'error', status: 'error', message: `Failed to parse your description: ${errMsg}` });
        await updateState({ phase: 'error', lastError: {
          phase: 'parsing', message: errMsg, timestamp: new Date().toISOString()
        }});
        res.status(500).json({ error: errMsg });
        return;
      }

      // Save rawSpec immediately
      const currentState = await readState();
      await updateState({
        pendingProject: {
          ...currentState.pendingProject!,
          rawSpec
        }
      });

      log.success('Groq returned raw spec');
      emit({ step: 'parsing', status: 'done', message: 'Description parsed.' });

      // ── Phase: validating ─────────────────────────────────────────────────
      await updateState({ phase: 'validating' });
      emit({ step: 'validating', status: 'running', message: 'Validating structure...' });

      const result = validateSpec(rawSpec);

      if (!result.valid) {
        log.warn('Validation failed', { errors: result.errors.map(e => e.message) });
        emit({ step: 'error', status: 'error', message: 'Validation failed' });
        await updateState({ phase: 'idle' });
        res.json({
          ok: false,
          conversationId: convId,
          validationErrors: result.errors.map(e => e.message)
        });
        return;
      }

      // Save validatedSpec
      const stateAfterParse = await readState();
      await updateState({
        phase: 'idle',
        pendingProject: {
          ...stateAfterParse.pendingProject!,
          validatedSpec: result.spec
        }
      });

      log.success('Validation passed', {
        project: result.spec.projectName,
        entities: result.spec.entities.map(e => e.name),
        warnings: result.warnings.length
      });
      emit({ step: 'validating', status: 'done', message: 'Structure validated.' });

      // Build a plain-English summary of relationships
      const relSummary = result.spec.relationships.length > 0
        ? result.spec.relationships
            .map(r => `${r.from} ${r.type} ${r.to}`)
            .join(', ')
        : 'No relationships';

      const specSummary = {
        projectName: result.spec.projectName,
        entities: result.spec.entities.map(e => ({
          name: e.name,
          fieldCount: e.fields.length
        })),
        relationships: result.spec.relationships,
        relationshipSummary: relSummary,
        conversationId: convId,
        warnings: result.warnings.map(w => w.message)
      };

      // Persist the spec-confirm message so history loads correctly
      await appendMessageToConversation(convId, {
        role: 'assistant',
        content: '',
        timestamp: new Date().toISOString(),
        type: 'spec-confirm',
        spec: specSummary
      });

      res.json({
        ok: true,
        conversationId: convId,
        warnings: result.warnings.map(w => w.message),
        spec: specSummary
      });

    } catch (err) {
      log.error(`Chat error: ${err}`);
      const msg = err instanceof Error ? err.message : String(err);
      emit({ step: 'error', status: 'error', message: msg });
      await updateState({ phase: 'error', lastError: {
        phase: 'parsing', message: msg, timestamp: new Date().toISOString()
      }});
      res.status(500).json({ error: msg });
    }
  });

  // ── POST /api/chat/discuss ────────────────────────────────────────────────
  // Discuss spec decisions after the spec confirm card is shown
  router.post('/discuss', async (req: Request, res: Response) => {
    const { question, conversationId, history } = req.body as {
      question?: string;
      conversationId?: string;
      history?: Array<{ role: string; content: string }>;
    };

    if (!question || !conversationId) {
      res.status(400).json({ error: 'question and conversationId are required' });
      return;
    }

    const config = await readConfig();
    if (!config?.groqApiKey) {
      res.status(401).json({ error: 'No Groq API key configured' });
      return;
    }

    const state = await readState();
    const spec = state.pendingProject?.validatedSpec as ValidatedSpec | undefined;
    const description = state.pendingProject?.description ?? '';

    if (!spec) {
      res.json({ ok: false, answer: 'I lost the spec context — please start over and describe your project again.' });
      return;
    }

    const specContext = buildSpecContext(spec, description);

    const systemPrompt = `You are StackGen, an AI backend generator. You just analyzed a user's project description and produced this backend spec:

${specContext}

The user wants to discuss your design decisions. Your role:
1. Answer questions about WHY you chose certain entities, fields, relationships, or names — be specific and reference the spec
2. If the user wants to CHANGE something, let them know they can describe the change directly in the chat and it will be applied to the spec automatically
3. Be concise (2-4 sentences), direct, and friendly
4. Do NOT generate new specs or code — just explain and discuss
5. If asked something unrelated, gently bring it back to the spec`;

    try {
      const answer = await callGroqText(systemPrompt, history ?? [], question, config.groqApiKey);

      // Persist the Q&A to history
      const now = new Date().toISOString();
      await appendMessageToConversation(conversationId, {
        role: 'user', content: question, timestamp: now, type: 'text'
      });
      await appendMessageToConversation(conversationId, {
        role: 'assistant', content: answer, timestamp: new Date().toISOString(), type: 'text'
      });

      res.json({ ok: true, answer });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      res.status(500).json({ ok: false, error: msg });
    }
  });

  // ── POST /api/chat/interpret ──────────────────────────────────────────────
  // Classify user message: question or modification? If modification, list changes.
  router.post('/interpret', async (req: Request, res: Response) => {
    const { message, conversationId } = req.body as { message?: string; conversationId?: string };
    if (!message || !conversationId) {
      res.status(400).json({ error: 'message and conversationId are required' });
      return;
    }

    const config = await readConfig();
    if (!config?.groqApiKey) {
      res.status(401).json({ error: 'No Groq API key configured' });
      return;
    }

    const state = await readState();
    const spec = state.pendingProject?.validatedSpec as ValidatedSpec | undefined;
    const description = state.pendingProject?.description ?? '';

    if (!spec) {
      res.json({ isModification: false });
      return;
    }

    const specContext = buildSpecContext(spec, description);

    const systemPrompt = `You are a backend spec analyst. Given a user message and the current spec, decide if the user wants to MODIFY the spec or just ASK a question about it.

Respond with JSON only:
{
  "isModification": true or false,
  "interpretation": "one sentence describing the exact change (only when isModification is true)",
  "changes": ["specific change 1", "specific change 2", ...] (only when isModification is true, list each discrete change)
}

Current spec:
${specContext}`;

    try {
      const raw = await callGroqJson(systemPrompt, message, config.groqApiKey) as {
        isModification?: boolean;
        interpretation?: string;
        changes?: string[];
      };
      res.json({
        isModification: raw.isModification === true,
        interpretation: raw.interpretation ?? '',
        changes: Array.isArray(raw.changes) ? raw.changes : []
      });
    } catch (err) {
      // On error, default to treating as a question (safe fallback)
      res.json({ isModification: false });
    }
  });

  // ── POST /api/chat/refine ─────────────────────────────────────────────────
  // Re-parse the spec applying a user-requested modification
  router.post('/refine', async (req: Request, res: Response) => {
    const { modificationRequest, conversationId } = req.body as {
      modificationRequest?: string;
      conversationId?: string;
    };

    if (!modificationRequest || !conversationId) {
      res.status(400).json({ error: 'modificationRequest and conversationId are required' });
      return;
    }

    const config = await readConfig();
    if (!config?.groqApiKey) {
      res.status(401).json({ error: 'No Groq API key configured' });
      return;
    }

    const state = await readState();
    const originalDescription = state.pendingProject?.description ?? '';
    if (!originalDescription) {
      res.json({ ok: false, error: 'No pending spec found. Please start over.' });
      return;
    }

    const currentSpec = state.pendingProject?.validatedSpec as ValidatedSpec | undefined;
    if (!currentSpec) {
      res.json({ ok: false, error: 'No pending spec found. Please start over.' });
      return;
    }

    emit({ step: 'parsing', status: 'running', message: 'Applying changes to spec...' });

    // Directly modify the structured spec JSON — far more reliable than re-parsing natural language
    const systemPrompt = `You are a backend spec modifier. You receive a JSON spec and a modification request. Return the COMPLETE modified spec as JSON with the EXACT same schema. Apply ONLY the requested change. If removing an entity, also remove all relationships that reference it.

Schema: { "projectName": string, "entities": [{ "name": string, "fields": [...] }], "relationships": [{ "from": string, "to": string, "type": "one-to-one"|"one-to-many"|"many-to-many", "through"?: string }] }`;

    const userMessage = `Current spec:\n${JSON.stringify(currentSpec, null, 2)}\n\nModification: "${modificationRequest}"\n\nReturn the complete modified spec JSON.`;

    let rawSpec: unknown;
    try {
      rawSpec = await callGroqJson(systemPrompt, userMessage, config.groqApiKey);
    } catch (parseErr) {
      const errMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
      emit({ step: 'parsing', status: 'error', message: errMsg });
      res.status(500).json({ ok: false, error: errMsg });
      return;
    }

    // If the LLM removed User from the spec, honour that — skip auto-creation
    const rawEntities = (rawSpec as { entities?: { name: string }[] })?.entities ?? [];
    const userExplicitlyRemoved = !rawEntities.some((e) => e.name?.toLowerCase() === 'user');
    const result = validateSpec(rawSpec, { skipUserCreation: userExplicitlyRemoved });
    emit({ step: 'parsing', status: 'done', message: 'Spec updated.' });

    if (!result.valid) {
      res.json({ ok: false, validationErrors: result.errors.map(e => e.message) });
      return;
    }

    // Update state with new spec (keep original description)
    const currentState = await readState();
    await updateState({
      phase: 'idle',
      pendingProject: {
        ...currentState.pendingProject!,
        rawSpec,
        validatedSpec: result.spec
      }
    });

    const relSummary = result.spec.relationships.length > 0
      ? result.spec.relationships.map(r => `${r.from} ${r.type} ${r.to}`).join(', ')
      : 'No relationships';

    const specSummary = {
      projectName: result.spec.projectName,
      entities: result.spec.entities.map(e => ({ name: e.name, fieldCount: e.fields.length })),
      relationships: result.spec.relationships,
      relationshipSummary: relSummary,
      conversationId,
      warnings: result.warnings.map(w => w.message)
    };

    // Persist updated spec-confirm to history
    await appendMessageToConversation(conversationId, {
      role: 'assistant',
      content: '',
      timestamp: new Date().toISOString(),
      type: 'spec-confirm',
      spec: specSummary
    });

    log.success('Spec refined', { project: result.spec.projectName, entities: result.spec.entities.map(e => e.name) });

    res.json({ ok: true, spec: specSummary, conversationId, warnings: result.warnings.map(w => w.message) });
  });

  return router;
}
