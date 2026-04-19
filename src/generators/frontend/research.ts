import { ValidatedSpec } from '../../validator/types';
import { scrapeSite, SiteResearch } from './scraper';
import { analyzeAllPages, LayoutAnalysis } from './vision';
import { KeyRotator } from '../../utils/key-rotator';

export type LayoutType = 'kanban' | 'cards' | 'timeline' | 'table';

export interface EntityLayout {
  entityName: string;
  layoutType: LayoutType;
  pageTitle: string;
  hint: string;
}

export interface FrontendResearch {
  appCategory: string;
  similarApps: string[];
  entityLayouts: EntityLayout[];
  referenceUrl: string;
}

export interface LandingPageCopy {
  tagline: string;
  subheadline: string;
  ctaText: string;
  socialProof: string;
  features: Array<{
    icon: string;
    title: string;
    description: string;
  }>;
  steps: Array<{
    title: string;
    description: string;
  }>;
}

const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';
const GROQ_MODEL = 'llama-3.3-70b-versatile';

async function callGroq(
  rotator: KeyRotator,
  messages: { role: string; content: string }[],
  maxTokens: number,
  timeoutMs = 20000
): Promise<unknown> {
  const WAIT_MS = [30000, 60000];
  let rotationsThisRound = 0;
  let waitAttempt = 0;

  while (true) {
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${rotator.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: GROQ_MODEL,
        messages,
        max_tokens: maxTokens,
        response_format: { type: 'json_object' },
      }),
      signal: AbortSignal.timeout(timeoutMs),
    });

    if (res.status === 429) {
      if (rotationsThisRound < rotator.count - 1) {
        rotator.rotate();
        rotationsThisRound++;
        continue;
      }
      if (waitAttempt < WAIT_MS.length) {
        await new Promise(r => setTimeout(r, WAIT_MS[waitAttempt++]));
        rotationsThisRound = 0;
        continue;
      }
      throw new Error('Groq rate limit: exhausted all retries');
    }

    if (!res.ok) {
      throw new Error(`Groq API error: ${res.status} ${res.statusText}`);
    }

    rotator.advance();
    const data = await res.json() as { choices: { message: { content: string } }[] };
    return JSON.parse(data.choices[0].message.content);
  }
}

async function scrapeJinaPage(url: string): Promise<string> {
  try {
    const res = await fetch(`https://r.jina.ai/${url}`, {
      headers: { 'Accept': 'text/plain', 'X-Return-Format': 'text' },
      signal: AbortSignal.timeout(12000),
    });
    if (!res.ok) return '';
    const text = await res.text();
    return text.slice(0, 3500);
  } catch {
    return '';
  }
}

async function searchDuckDuckGo(query: string): Promise<string> {
  try {
    const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0 (compatible; StackGen/1.0)' },
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) return '';

    const html = await res.text();

    const titles: string[] = [];
    const titleRegex = /class="result__a"[^>]*>([^<]+)</g;
    let m: RegExpExecArray | null;
    while ((m = titleRegex.exec(html)) !== null && titles.length < 8) {
      titles.push(m[1].trim());
    }

    const snippets: string[] = [];
    const snippetRegex = /class="result__snippet"[^>]*>([^<]+)</g;
    while ((m = snippetRegex.exec(html)) !== null && snippets.length < 8) {
      snippets.push(m[1].trim());
    }

    const bullets: string[] = [];
    const maxItems = Math.min(8, Math.max(titles.length, snippets.length));
    for (let i = 0; i < maxItems; i++) {
      const title = titles[i] ?? '';
      const snippet = snippets[i] ?? '';
      if (title || snippet) {
        bullets.push(`• ${title}${title && snippet ? ': ' : ''}${snippet}`);
      }
    }

    return bullets.join('\n');
  } catch {
    return '';
  }
}

export interface EntityPageConfig {
  entityName: string;
  pageTitle: string;
  pageDescription: string;
  createButtonText: string;
  emptyStateTitle: string;
  emptyStateBody: string;
  primaryField: string;
  secondaryField: string | null;
  badgeField: string | null;
  dateField: string | null;
}

export async function researchPageConfigs(
  spec: ValidatedSpec,
  research: FrontendResearch,
  rotator: KeyRotator
): Promise<EntityPageConfig[]> {
  const entities = spec.entities.filter(e => e.name.toLowerCase() !== 'user');
  if (entities.length === 0) return [];

  const result = await callGroq(
    rotator,
    [
      {
        role: 'user',
        content: `You are configuring frontend pages for a ${research.appCategory} web app called "${spec.projectName}" (similar to ${research.similarApps.join(', ')}).

For each entity below, provide page configuration. Be specific and contextual based on the entity's purpose.

${entities.map(e => `Entity: ${e.name}
Fields: ${e.fields.filter(f => !['password', 'hash', 'secret', 'token'].some(s => f.name.toLowerCase().includes(s))).map(f => `${f.name}(${f.type}${f.values ? `:${f.values.join('|')}` : ''})`).join(', ')}`).join('\n\n')}

Return JSON:
{
  "entities": [
    {
      "entityName": "...",
      "pageTitle": "...",
      "pageDescription": "...",
      "createButtonText": "...",
      "emptyStateTitle": "...",
      "emptyStateBody": "...",
      "primaryField": "...",
      "secondaryField": "...|null",
      "badgeField": "...|null",
      "dateField": "...|null"
    }
  ]
}`,
      },
    ],
    1200,
    25000
  ) as { entities: EntityPageConfig[] };

  return Array.isArray(result.entities) ? result.entities : [];
}

export async function researchFrontend(spec: ValidatedSpec, rotator: KeyRotator): Promise<FrontendResearch> {
  const entityNames = spec.entities.map(e => e.name);

  // Step 1: Categorize the app and find genuinely similar apps
  const categorizationResult = await callGroq(
    rotator,
    [
      {
        role: 'user',
        content: `Given a project named "${spec.projectName}" with entities: ${entityNames.join(', ')}, identify:
1. The most specific app category that fits — pick ONE from:
   project-management, recruitment, hr-management, e-commerce, learning-platform, crm,
   booking, social, content-management, analytics, healthcare, finance, logistics,
   real-estate, food-delivery, event-management, inventory, support-ticketing, other
2. Three SPECIFIC, REAL apps that do EXACTLY what this project does (not just the broad category).
   For example: if it's a recruitment app, say "Greenhouse, Lever, Workday" — NOT "Salesforce, HubSpot".
   If it's a project management app, say "Jira, Asana, Linear" — NOT generic CRM tools.
3. The exact homepage URL of the first similar app (e.g. "https://greenhouse.io")

Respond in JSON with this exact shape:
{
  "appCategory": "<category>",
  "similarApps": ["<app1>", "<app2>", "<app3>"],
  "referenceUrl": "https://..."
}`,
      },
    ],
    300
  ) as { appCategory: string; similarApps: string[]; referenceUrl?: string };

  const appCategory: string = categorizationResult.appCategory ?? 'other';
  const similarApps: string[] = Array.isArray(categorizationResult.similarApps)
    ? categorizationResult.similarApps
    : [];

  // Step 2: Search DuckDuckGo (best-effort)
  let webContext = '';
  if (similarApps.length > 0) {
    webContext = await searchDuckDuckGo(similarApps[0] + ' app pages navigation features');
  }

  // Step 3: Get entity-specific layout recommendations
  const layoutResult = await callGroq(
    rotator,
    [
      {
        role: 'user',
        content: `You are a UI/UX expert helping design a ${appCategory} app named "${spec.projectName}" (similar to: ${similarApps.join(', ')}).

The app has these entities: ${entityNames.join(', ')}.

Web search context about similar apps:
${webContext || '(no web context available)'}

For each entity, choose the best page layout:
- "kanban": status columns with cards — best for tasks/issues/tickets/jobs
- "cards": card grid — best for projects/courses/products/events
- "timeline": chronological feed — best for comments/posts/messages/activity logs
- "table": data table — best for settings/labels/tags/configs/anything else

Respond in JSON with this exact shape:
{
  "entityLayouts": [
    { "entityName": "<name>", "layoutType": "<kanban|cards|timeline|table>", "pageTitle": "<human-friendly page title>", "hint": "<one sentence design note>" }
  ]
}`,
      },
    ],
    600
  ) as { entityLayouts: EntityLayout[] };

  const entityLayouts: EntityLayout[] = Array.isArray(layoutResult.entityLayouts)
    ? layoutResult.entityLayouts
    : [];

  const referenceUrl: string = categorizationResult.referenceUrl ?? '';
  return { appCategory, similarApps, entityLayouts, referenceUrl };
}

export async function researchLandingCopy(
  spec: ValidatedSpec,
  research: FrontendResearch,
  rotator: KeyRotator
): Promise<LandingPageCopy> {
  const jinaContent = research.referenceUrl ? await scrapeJinaPage(research.referenceUrl) : '';

  const nonUserEntities = spec.entities.filter(e => e.name.toLowerCase() !== 'user');

  const result = await callGroq(rotator, [{
    role: 'user',
    content: `You are writing landing page copy for a SaaS web app. Study the reference content carefully and write copy that feels like it belongs to the same product category.

App name: "${spec.projectName}"
Category: ${research.appCategory}
Similar to: ${research.similarApps.join(', ')}
Core modules: ${nonUserEntities.map(e => e.name).join(', ')}

${jinaContent ? `=== SCRAPED CONTENT FROM ${research.similarApps[0].toUpperCase()} ===\n${jinaContent}\n=== END REFERENCE ===\n\n` : ''}RULES:
- Tagline: max 6 words, punchy, specific to THIS app (not generic SaaS). Borrow the STYLE of the reference site's headline.
- Subheadline: exactly 1 sentence. Who uses it and what problem it solves.
- Features: named after real capabilities, not entity names. E.g. "Pipeline Tracking" not "Candidates".
- Steps: the 3-step user workflow in this specific app. Use verbs. E.g. "Post a Role", "Review Applicants", "Make the Hire".
- Do NOT use: powerful, seamless, robust, streamline, leverage, unlock.

Return JSON:
{
  "tagline": "<≤6 word headline>",
  "subheadline": "<1 sentence>",
  "ctaText": "<3-5 word CTA>",
  "socialProof": "<short social proof or empty string>",
  "features": [
    {"icon": "<emoji>", "title": "<capability name>", "description": "<one sentence>"},
    {"icon": "<emoji>", "title": "<capability name>", "description": "<one sentence>"},
    {"icon": "<emoji>", "title": "<capability name>", "description": "<one sentence>"}
  ],
  "steps": [
    {"title": "<verb + noun>", "description": "<one sentence>"},
    {"title": "<verb + noun>", "description": "<one sentence>"},
    {"title": "<verb + noun>", "description": "<one sentence>"}
  ]
}`
  }], 800, 22000) as LandingPageCopy;

  return {
    tagline: result.tagline || spec.projectName,
    subheadline: result.subheadline || `Manage your ${research.appCategory} workflow in one place.`,
    ctaText: result.ctaText || 'Get started',
    socialProof: result.socialProof || '',
    features: Array.isArray(result.features) && result.features.length > 0
      ? result.features.slice(0, 3)
      : [
          { icon: '⚡', title: 'Fast Setup', description: 'Get running in minutes with no configuration.' },
          { icon: '🔒', title: 'Secure Auth', description: 'JWT authentication built in from day one.' },
          { icon: '📊', title: 'Full API', description: 'Complete REST API with interactive documentation.' },
        ],
    steps: Array.isArray(result.steps) && result.steps.length > 0
      ? result.steps.slice(0, 3)
      : [
          { title: 'Create an account', description: 'Sign up and set up your workspace in under a minute.' },
          { title: 'Add your data', description: 'Import or create records directly from the dashboard.' },
          { title: 'Start working', description: 'Manage, track and collaborate with your whole team.' },
        ],
  };
}

// ── Deep research (Playwright + Vision + Synthesis) ────────────────────────────

export interface DeepResearchResult {
  appCategory: string;
  similarApps: string[];
  referenceUrls: string[];
  researchContext: string;
  entityDesignSpecs: Record<string, string>;
  entityLayouts: EntityLayout[];
}

export async function deepResearchFrontend(
  spec: ValidatedSpec,
  rotator: KeyRotator,
  onProgress: (msg: string) => void
): Promise<{ research: DeepResearchResult; landingCopy: LandingPageCopy }> {
  const entityNames = spec.entities.map(e => e.name);
  onProgress('Identifying similar apps…');

  // Step 1: Groq identifies 3 apps + their URLs + entity layouts
  type IdentifyResult = {
    appCategory: string;
    similarApps: string[];
    referenceUrls: string[];
    entityLayouts: EntityLayout[];
  };

  const identified = await callGroq(rotator, [{
    role: 'user',
    content: `Given a project named "${spec.projectName}" with entities: ${entityNames.join(', ')}, identify:

1. The most specific app category — one of:
   project-management, recruitment, hr-management, e-commerce, learning-platform, crm,
   booking, social, content-management, analytics, healthcare, finance, logistics,
   real-estate, food-delivery, event-management, inventory, support-ticketing, other

2. THREE specific, real apps that do EXACTLY what this project does (not broad-category tools).
   Examples: recruitment → ["Greenhouse", "Lever", "Workday"], NOT ["Salesforce", "HubSpot"]

3. Homepage URLs for each of those 3 apps (e.g. "https://greenhouse.io")

4. Best page layout per entity:
   - "kanban": status columns — for tasks/issues/jobs/tickets
   - "cards": card grid — for products/projects/courses/events
   - "timeline": chronological feed — for posts/comments/activity
   - "table": data table — for settings/labels/configs

Return JSON:
{
  "appCategory": "<category>",
  "similarApps": ["<app1>", "<app2>", "<app3>"],
  "referenceUrls": ["https://...", "https://...", "https://..."],
  "entityLayouts": [
    { "entityName": "<name>", "layoutType": "<kanban|cards|timeline|table>", "pageTitle": "<title>", "hint": "<one sentence>" }
  ]
}`,
  }], 600, 20000) as IdentifyResult;

  const appCategory = identified.appCategory ?? 'other';
  const similarApps = Array.isArray(identified.similarApps) ? identified.similarApps : [];
  const referenceUrls = Array.isArray(identified.referenceUrls) ? identified.referenceUrls.slice(0, 3) : [];
  const entityLayouts: EntityLayout[] = Array.isArray(identified.entityLayouts) ? identified.entityLayouts : [];

  // Step 2: Scrape all 3 sites in parallel
  onProgress(`Scraping ${similarApps.join(', ')} pages…`);
  const siteResults: SiteResearch[] = await Promise.all(
    referenceUrls.map((url, i) =>
      scrapeSite(url, similarApps[i] ?? url, onProgress, 3).catch(() => ({
        siteName: similarApps[i] ?? url,
        rootUrl: url,
        pages: [],
      }))
    )
  );

  // Step 3: Vision analysis of screenshots (all pages across all sites)
  const allPagesForVision = siteResults.flatMap(site =>
    site.pages.filter(p => p.screenshotBase64).map(p => ({
      screenshotBase64: p.screenshotBase64,
      url: p.url,
      title: p.title,
      siteName: site.siteName,
    }))
  );

  let layoutAnalyses: LayoutAnalysis[] = [];
  if (allPagesForVision.length > 0) {
    onProgress(`Analyzing ${allPagesForVision.length} page layouts with vision…`);
    layoutAnalyses = await analyzeAllPages(allPagesForVision, similarApps[0] ?? 'reference', rotator);
  }

  // Step 4: Build full context from scraped text + vision
  // Build rich text context — crawl4ai gives clean markdown so allow more per page
  const textContext = siteResults.map(site => {
    const pagesText = site.pages.map(p => {
      const isCrawl4AI = !p.textContent.includes('<') && p.textContent.includes('\n');
      const contentBudget = isCrawl4AI ? 2000 : 1500;
      return (
        `PAGE: ${p.url}\n` +
        (p.headings.length ? `Headings: ${p.headings.join(' | ')}\n` : '') +
        (p.buttons.length ? `CTAs/Buttons: ${p.buttons.join(', ')}\n` : '') +
        `Content:\n${p.textContent.slice(0, contentBudget)}`
      );
    }).join('\n\n---\n\n');
    return `=== ${site.siteName.toUpperCase()} (${site.pages.length} pages crawled) ===\n${pagesText}`;
  }).join('\n\n');

  const visionContext = layoutAnalyses.map(a =>
    `=== ${a.siteName} — ${a.url} ===\n${a.description}`
  ).join('\n\n');

  // Step 5: Groq synthesizes everything into design specs
  onProgress('Synthesizing design patterns…');

  type SynthesisResult = {
    researchContext: string;
    entityDesignSpecs: Record<string, string>;
    landingCopy: LandingPageCopy;
  };

  const nonUserEntities = spec.entities.filter(e => e.name.toLowerCase() !== 'user');

  const synthesis = await callGroq(rotator, [{
    role: 'user',
    content: `You are a UI/UX architect synthesizing design research for a ${appCategory} app called "${spec.projectName}" (similar to ${similarApps.join(', ')}).

=== SCRAPED TEXT FROM REAL APPS ===
${textContext.slice(0, 7000)}

=== VISUAL LAYOUT ANALYSIS ===
${visionContext.slice(0, 5000)}

Based on ALL the above research, provide:

1. A comprehensive design context paragraph (4–6 sentences) describing how ${appCategory} apps look and feel — layout patterns, color philosophy, data density, interaction patterns, key UI components used.

2. A design spec for EACH entity page — what columns to show, what actions to offer, what the empty state should say, how to display status fields, what makes this entity page feel like real ${appCategory} software.

3. Landing page copy matching the style and tone of ${similarApps[0]}.

Entities: ${nonUserEntities.map(e => {
  const fields = e.fields.filter(f => !['password','hash','secret','token'].some(s => f.name.toLowerCase().includes(s)));
  return `${e.name} (fields: ${fields.map(f => f.name).join(', ')})`;
}).join('; ')}

Return JSON:
{
  "researchContext": "<4-6 sentences about how ${appCategory} apps look>",
  "entityDesignSpecs": {
    ${nonUserEntities.map(e => `"${e.name}": "<specific design notes for the ${e.name} page>"`).join(',\n    ')}
  },
  "landingCopy": {
    "tagline": "<≤6 words, punchy>",
    "subheadline": "<1 sentence, who uses it and why>",
    "ctaText": "<3-5 words>",
    "socialProof": "<brief social proof or empty string>",
    "features": [
      {"icon":"<emoji>","title":"<capability>","description":"<one sentence>"},
      {"icon":"<emoji>","title":"<capability>","description":"<one sentence>"},
      {"icon":"<emoji>","title":"<capability>","description":"<one sentence>"}
    ],
    "steps": [
      {"title":"<verb noun>","description":"<one sentence>"},
      {"title":"<verb noun>","description":"<one sentence>"},
      {"title":"<verb noun>","description":"<one sentence>"}
    ]
  }
}`,
  }], 2000, 45000) as SynthesisResult;

  const researchContext: string = synthesis.researchContext ?? `Design patterns inspired by ${similarApps.join(', ')}.`;
  const entityDesignSpecs: Record<string, string> = synthesis.entityDesignSpecs ?? {};

  // Parse landing copy
  const rawCopy = synthesis.landingCopy ?? {} as Partial<LandingPageCopy>;
  const landingCopy: LandingPageCopy = {
    tagline: rawCopy.tagline || spec.projectName,
    subheadline: rawCopy.subheadline || `Manage your ${appCategory} workflow in one place.`,
    ctaText: rawCopy.ctaText || 'Get started',
    socialProof: rawCopy.socialProof || '',
    features: Array.isArray(rawCopy.features) && rawCopy.features.length > 0
      ? rawCopy.features.slice(0, 3)
      : [{ icon: '⚡', title: 'Fast', description: 'Built for speed.' }],
    steps: Array.isArray(rawCopy.steps) && rawCopy.steps.length > 0
      ? rawCopy.steps.slice(0, 3)
      : [{ title: 'Get started', description: 'Create your account.' }],
  };

  const research: DeepResearchResult = {
    appCategory,
    similarApps,
    referenceUrls,
    researchContext,
    entityDesignSpecs,
    entityLayouts,
  };

  return { research, landingCopy };
}
