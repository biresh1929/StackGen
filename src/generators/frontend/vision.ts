/**
 * Groq vision analysis of scraped screenshots.
 * Uses llama-3.2-11b-vision-preview — free on Groq API.
 */

import { KeyRotator } from '../../utils/key-rotator';

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const VISION_MODEL = 'llama-3.2-11b-vision-preview';

export interface LayoutAnalysis {
  url: string;
  siteName: string;
  description: string;  // Groq's layout description
}

export async function analyzePageLayout(
  screenshotBase64: string,
  url: string,
  siteName: string,
  pageTitle: string,
  rotator: KeyRotator
): Promise<LayoutAnalysis> {
  if (!screenshotBase64) {
    return { url, siteName, description: `(No screenshot available for ${url})` };
  }

  const WAIT_MS = [20000, 40000];
  let rotationsThisRound = 0;
  let waitAttempt = 0;

  while (true) {
    try {
      const res = await fetch(GROQ_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${rotator.apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: VISION_MODEL,
          max_tokens: 600,
          messages: [
            {
              role: 'user',
              content: [
                {
                  type: 'image_url',
                  image_url: { url: `data:image/png;base64,${screenshotBase64}` },
                },
                {
                  type: 'text',
                  text: `This is a screenshot of "${pageTitle}" from ${siteName} (${url}).

Describe the UI layout for a developer who will recreate similar patterns:
1. Page structure: how is the layout divided? (sidebar, top-nav, hero, columns, etc.)
2. Hero/header section: what does it contain? (headline style, CTA placement, any preview/mockup shown?)
3. Key sections: what are the main content sections? (feature cards, stats, table, kanban, timeline?)
4. Color scheme: primary color, background color, text hierarchy
5. Cards/items: how are individual items displayed? (borders, shadows, what info is shown per card)
6. Data density: sparse/clean or information-dense?
7. Notable UI patterns: anything distinctive about how this specific page is designed

Be specific and technical. Focus on patterns a developer can replicate.`,
                },
              ],
            },
          ],
        }),
        signal: AbortSignal.timeout(25000),
      });

      if (res.status === 429) {
        if (rotationsThisRound < rotator.count - 1) {
          rotator.rotate();
          rotationsThisRound++;
          continue;
        }
        if (waitAttempt < WAIT_MS.length) {
          await sleep(WAIT_MS[waitAttempt++]);
          rotationsThisRound = 0;
          continue;
        }
        return { url, siteName, description: `(Vision rate-limited for ${url})` };
      }

      if (!res.ok) {
        return { url, siteName, description: `(Vision analysis unavailable: ${res.status})` };
      }

      rotator.advance();
      const data = await res.json() as { choices: { message: { content: string } }[] };
      const description = data.choices?.[0]?.message?.content ?? '';
      return { url, siteName, description };
    } catch {
      return { url, siteName, description: `(Vision analysis timed out for ${url})` };
    }
  }
}

export async function analyzeAllPages(
  pages: Array<{ screenshotBase64: string; url: string; title: string }>,
  siteName: string,
  rotator: KeyRotator
): Promise<LayoutAnalysis[]> {
  // Run vision analysis in parallel (but cap concurrency at 3 to avoid rate limits)
  const results: LayoutAnalysis[] = [];
  const BATCH = 3;
  for (let i = 0; i < pages.length; i += BATCH) {
    const batch = pages.slice(i, i + BATCH);
    const batchResults = await Promise.all(
      batch.map((p) => analyzePageLayout(p.screenshotBase64, p.url, siteName, p.title, rotator))
    );
    results.push(...batchResults);
    // Small delay between batches to respect Groq rate limits
    if (i + BATCH < pages.length) await sleep(1000);
  }
  return results;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}
