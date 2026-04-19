import { SYSTEM_PROMPT } from './prompt';
import { RawSpec } from './types';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const MODEL = 'llama-3.3-70b-versatile';

async function callGroq(description: string, apiKey: string): Promise<RawSpec> {
  const response = await fetch(GROQ_URL, {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: MODEL,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: description }
      ],
      temperature: 0.1,
      max_tokens: 2000,
      response_format: { type: 'json_object' }
    })
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`Groq API error ${response.status}: ${body}`);
  }

  const data = await response.json() as {
    choices: Array<{ message: { content: string } }>;
  };

  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('Groq returned an empty response');
  }

  return JSON.parse(content) as RawSpec;
}

export async function parseDescription(
  description: string,
  groqApiKey: string
): Promise<RawSpec> {
  try {
    return await callGroq(description, groqApiKey);
  } catch (firstErr) {
    // Retry once
    try {
      return await callGroq(description, groqApiKey);
    } catch (secondErr) {
      const msg = firstErr instanceof Error ? firstErr.message : String(firstErr);
      throw new Error(`Failed to parse description after retry: ${msg}`);
    }
  }
}
