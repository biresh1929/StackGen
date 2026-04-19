/**
 * crawl4ai REST client.
 *
 * crawl4ai runs as a Docker sidecar:
 *   docker run -d -p 11235:11235 --name crawl4ai unclecode/crawl4ai:latest
 *
 * When available it replaces the Playwright scraper with richer:
 *   - Clean markdown (no boilerplate/nav noise)
 *   - Screenshots
 *   - Deep link following with priority page detection
 *   - LLM-guided structured extraction
 *
 * Falls back transparently to Playwright if the service is not running.
 */

const BASE_URL = 'http://localhost:11235';
const TIMEOUT_MS = 35_000;

// ── Types ─────────────────────────────────────────────────────────────────────

export interface Crawl4AIPage {
  url: string;
  title: string;
  markdown: string;            // clean, LLM-friendly markdown
  screenshotBase64: string;    // base64 PNG (empty if crawl4ai didn't return one)
  internalLinks: string[];     // same-domain links found on page
  metaDescription: string;
}

// ── Availability check ────────────────────────────────────────────────────────

let _available: boolean | null = null;

export async function isCrawl4AIAvailable(): Promise<boolean> {
  if (_available !== null) return _available;
  try {
    const res = await fetch(`${BASE_URL}/health`, {
      signal: AbortSignal.timeout(2500),
    });
    _available = res.ok;
  } catch {
    _available = false;
  }
  return _available;
}

// ── Single page crawl ─────────────────────────────────────────────────────────

async function crawlSinglePage(url: string): Promise<Crawl4AIPage | null> {
  // Try sync endpoint first (v0.4.2+), fall back to async+poll
  try {
    const result = await crawlSync(url);
    if (result) return result;
  } catch { /* try async */ }

  try {
    const result = await crawlAsync(url);
    if (result) return result;
  } catch { /* give up */ }

  return null;
}

async function crawlSync(url: string): Promise<Crawl4AIPage | null> {
  const res = await fetch(`${BASE_URL}/crawl/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      urls: [url],
      screenshot: true,
      crawler_params: {
        headless: true,
        wait_for: 'networkidle',
        page_timeout: 20000,
      },
      extra: {
        word_count_threshold: 5,
        remove_overlay_elements: true,
        exclude_external_links: false,
      },
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!res.ok) return null;
  const data = await res.json() as {
    results?: CrawlRawResult[];
    result?: CrawlRawResult;
  };

  const raw = data.results?.[0] ?? data.result;
  return raw ? normalise(url, raw) : null;
}

async function crawlAsync(url: string): Promise<Crawl4AIPage | null> {
  // Submit
  const submitRes = await fetch(`${BASE_URL}/crawl`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      urls: [url],
      screenshot: true,
      priority: 8,
      crawler_params: { headless: true },
    }),
    signal: AbortSignal.timeout(10_000),
  });

  if (!submitRes.ok) return null;
  const { task_id } = await submitRes.json() as { task_id?: string };
  if (!task_id) return null;

  // Poll up to 30s
  for (let i = 0; i < 15; i++) {
    await new Promise(r => setTimeout(r, 2000));
    const pollRes = await fetch(`${BASE_URL}/task/${task_id}`, {
      signal: AbortSignal.timeout(5000),
    }).catch(() => null);
    if (!pollRes?.ok) continue;

    const pollData = await pollRes.json() as {
      status: string;
      result?: CrawlRawResult;
      results?: CrawlRawResult[];
    };
    if (pollData.status === 'completed') {
      const raw = pollData.result ?? pollData.results?.[0];
      return raw ? normalise(url, raw) : null;
    }
    if (pollData.status === 'failed') return null;
  }

  return null;
}

interface CrawlRawResult {
  url?: string;
  markdown?: string;
  cleaned_html?: string;
  screenshot?: string;
  links?: {
    internal?: Array<{ href: string } | string>;
    external?: Array<{ href: string } | string>;
  };
  metadata?: {
    title?: string;
    description?: string;
    ogTitle?: string;
  };
  success?: boolean;
}

function normalise(requestedUrl: string, raw: CrawlRawResult): Crawl4AIPage {
  const origin = (() => { try { return new URL(requestedUrl).origin; } catch { return ''; } })();

  const internalLinks = (raw.links?.internal ?? [])
    .map(l => typeof l === 'string' ? l : l.href)
    .filter(Boolean)
    .filter(l => { try { return new URL(l).origin === origin; } catch { return false; } })
    .filter(l => !l.includes('#') && l !== requestedUrl);

  return {
    url: raw.url ?? requestedUrl,
    title: raw.metadata?.ogTitle ?? raw.metadata?.title ?? '',
    markdown: (raw.markdown ?? '').slice(0, 6000),
    screenshotBase64: raw.screenshot ?? '',
    internalLinks: [...new Set(internalLinks)],
    metaDescription: raw.metadata?.description ?? '',
  };
}

// ── Priority page detection ───────────────────────────────────────────────────

/**
 * Given the links found on a homepage, pick the most design-relevant ones to
 * deep-crawl: features, pricing, product tour, app demo, etc.
 */
function pickPriorityLinks(links: string[], rootUrl: string, maxPick: number): string[] {
  const HIGH = ['/features', '/product', '/tour', '/how-it-works', '/overview', '/demo', '/app', '/platform'];
  const MED  = ['/pricing', '/solutions', '/customers', '/use-cases', '/capabilities'];

  const score = (url: string): number => {
    const path = (() => { try { return new URL(url).pathname.toLowerCase(); } catch { return ''; } })();
    if (HIGH.some(p => path.startsWith(p))) return 2;
    if (MED.some(p => path.startsWith(p)))  return 1;
    return 0;
  };

  const origin = (() => { try { return new URL(rootUrl).origin; } catch { return ''; } })();
  const candidates = links
    .filter(l => { try { return new URL(l).origin === origin; } catch { return false; } })
    .filter(l => !l.match(/\.(pdf|zip|png|jpg|svg|ico|gif|css|js)$/i))
    .filter(l => !l.includes('/blog/') && !l.includes('/news/') && !l.includes('/legal/'))
    .map(l => ({ url: l, score: score(l) }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score);

  // Fill remaining slots with first nav links if needed
  const picked = candidates.slice(0, maxPick).map(x => x.url);
  if (picked.length < maxPick) {
    const extras = links
      .filter(l => !picked.includes(l))
      .slice(0, maxPick - picked.length);
    picked.push(...extras);
  }

  return [...new Set(picked)].slice(0, maxPick);
}

// ── Deep crawl ────────────────────────────────────────────────────────────────

export interface Crawl4AISiteResult {
  siteName: string;
  rootUrl: string;
  pages: Crawl4AIPage[];
}

export async function deepCrawl(
  rootUrl: string,
  siteName: string,
  onProgress: (msg: string) => void,
  maxInnerPages = 5,
): Promise<Crawl4AISiteResult> {
  onProgress(`Crawling ${siteName} homepage…`);
  const root = await crawlSinglePage(rootUrl);

  const pages: Crawl4AIPage[] = [];
  if (root) pages.push(root);

  // Pick priority inner pages from root's links
  const innerLinks = pickPriorityLinks(
    root?.internalLinks ?? [],
    rootUrl,
    maxInnerPages,
  );

  for (const link of innerLinks) {
    onProgress(`Crawling ${siteName}: ${(() => { try { return new URL(link).pathname; } catch { return link; } })()}…`);
    const inner = await crawlSinglePage(link).catch(() => null);
    if (inner) pages.push(inner);
  }

  return { siteName, rootUrl, pages };
}
