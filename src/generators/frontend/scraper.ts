/**
 * Web scraper for design research.
 *
 * Priority order:
 *   1. crawl4ai Docker sidecar (http://localhost:11235) — richest output:
 *      clean markdown, deep link following, priority page detection
 *   2. Playwright (local browser, screenshots, JS rendering)
 *   3. Jina Reader (text-only fallback when no browser available)
 *
 * Start crawl4ai (optional but recommended):
 *   docker run -d -p 11235:11235 --name crawl4ai unclecode/crawl4ai:latest
 */

export interface ScrapedPage {
  url: string;
  title: string;
  textContent: string;
  screenshotBase64: string;   // empty string if scraping via Jina fallback
  navLinks: string[];         // same-domain links found in nav/header
  headings: string[];         // h1–h3 text
  buttons: string[];          // button / CTA text
  metaDescription: string;
}

export interface SiteResearch {
  siteName: string;
  rootUrl: string;
  pages: ScrapedPage[];
}

// ── Playwright scraping ────────────────────────────────────────────────────────

async function scrapeWithPlaywright(
  rootUrl: string,
  siteName: string,
  onProgress: (msg: string) => void,
  maxInnerPages = 3
): Promise<ScrapedPage[]> {
  // Dynamic import so the process doesn't crash if playwright isn't installed
  const { chromium } = await import('playwright');

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    userAgent: 'Mozilla/5.0 (compatible; StackGen/1.0; research-bot)',
  });

  const scraped: ScrapedPage[] = [];

  async function scrapePage(url: string): Promise<ScrapedPage | null> {
    const page = await context.newPage();
    try {
      await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 18000 });
      await page.waitForTimeout(1200); // let JS render

      const title = await page.title().catch(() => '');
      const metaDescription = await page
        .$eval('meta[name="description"]', (el) => el.getAttribute('content') ?? '')
        .catch(() => '');

      // Extract headings
      const headings = await page.$$eval('h1,h2,h3', (els) =>
        els.map((e) => e.textContent?.trim() ?? '').filter(Boolean).slice(0, 12)
      ).catch(() => [] as string[]);

      // Extract button/CTA text
      const buttons = await page.$$eval('button,a[class*="btn"],a[class*="cta"]', (els) =>
        els.map((e) => e.textContent?.trim() ?? '').filter((t) => t && t.length < 60).slice(0, 10)
      ).catch(() => [] as string[]);

      // Extract nav links (same domain only) — callback runs in browser, cast to any
      const origin = new URL(rootUrl).origin;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const navLinks = await (page.$$eval as any)('nav a, header a, [role="navigation"] a', (els: any[]) =>
        els.map((e: any) => e.href).filter(Boolean)
      ).then((links: string[]) =>
        [...new Set(links)]
          .filter((l) => {
            try { return new URL(l).origin === new URL(origin).origin; } catch { return false; }
          })
          .filter((l) => !l.includes('#') && l !== rootUrl)
          .slice(0, 6)
      ).catch(() => [] as string[]);

      // Clean text content — string-based evaluate avoids DOM lib type errors in Node.js tsconfig
      const textContent = await page.evaluate(
        `(function(){
          var r=document.querySelectorAll('script,style,noscript,svg,img,video,iframe,nav,header,footer');
          r.forEach(function(e){e.remove();});
          return ((document.body&&document.body.innerText)||'').replace(/\\s+/g,' ').trim().slice(0,4000);
        })()`
      ).catch(() => '') as string;

      // Screenshot (viewport only — not full page, keeps size manageable)
      const screenshotBuffer = await page.screenshot({ type: 'png', fullPage: false }).catch(() => null);
      const screenshotBase64 = screenshotBuffer ? screenshotBuffer.toString('base64') : '';

      return { url, title, textContent, screenshotBase64, navLinks, headings, buttons, metaDescription };
    } catch {
      return null;
    } finally {
      await page.close();
    }
  }

  // Scrape root landing page
  onProgress(`Scraping ${siteName} homepage…`);
  const landing = await scrapePage(rootUrl);
  if (landing) scraped.push(landing);

  // Follow up to maxInnerPages nav links
  const innerLinks = landing?.navLinks.slice(0, maxInnerPages) ?? [];
  for (const link of innerLinks) {
    onProgress(`Scraping ${siteName}: ${new URL(link).pathname}`);
    const inner = await scrapePage(link);
    if (inner) scraped.push(inner);
  }

  await browser.close();
  return scraped;
}

// ── Jina Reader fallback ───────────────────────────────────────────────────────

async function scrapeWithJina(
  rootUrl: string,
  onProgress: (msg: string) => void
): Promise<ScrapedPage[]> {
  onProgress(`Fetching ${rootUrl} via Jina Reader…`);
  try {
    const res = await fetch(`https://r.jina.ai/${rootUrl}`, {
      headers: { Accept: 'text/plain', 'X-Return-Format': 'text' },
      signal: AbortSignal.timeout(14000),
    });
    if (!res.ok) return [];
    const raw = await res.text();
    const text = raw.slice(0, 4000);

    // Extract headings-ish lines (lines that look like titles)
    const headings = text
      .split('\n')
      .filter((l) => l.startsWith('#') || (l.length < 80 && l.trim().length > 5))
      .slice(0, 10)
      .map((l) => l.replace(/^#+\s*/, '').trim());

    return [{
      url: rootUrl,
      title: headings[0] ?? rootUrl,
      textContent: text,
      screenshotBase64: '',
      navLinks: [],
      headings,
      buttons: [],
      metaDescription: '',
    }];
  } catch {
    return [];
  }
}

// ── crawl4ai → ScrapedPage adapter ────────────────────────────────────────────

function crawl4aiPageToScraped(p: import('./crawl4ai-client').Crawl4AIPage): ScrapedPage {
  // Extract headings from markdown (lines starting with #)
  const headings = p.markdown
    .split('\n')
    .filter(l => /^#{1,3}\s/.test(l))
    .map(l => l.replace(/^#{1,3}\s*/, '').trim())
    .filter(Boolean)
    .slice(0, 12);

  // Extract button-like text (lines with short bold/link text)
  const buttons = p.markdown
    .split('\n')
    .filter(l => /^\s*[-*]\s/.test(l) || /\*\*[^*]{3,40}\*\*/.test(l))
    .map(l => l.replace(/[*[\]]/g, '').trim())
    .filter(t => t.length > 2 && t.length < 60)
    .slice(0, 10);

  return {
    url: p.url,
    title: p.title,
    textContent: p.markdown.slice(0, 5000),  // more content than Playwright's 4000
    screenshotBase64: p.screenshotBase64,
    navLinks: p.internalLinks.slice(0, 8),
    headings,
    buttons,
    metaDescription: p.metaDescription,
  };
}

// ── Public API ─────────────────────────────────────────────────────────────────

export async function scrapeSite(
  rootUrl: string,
  siteName: string,
  onProgress: (msg: string) => void,
  maxInnerPages = 5  // increased from 3 — crawl4ai handles more pages efficiently
): Promise<SiteResearch> {
  // 1. Try crawl4ai Docker sidecar (richest output)
  try {
    const { isCrawl4AIAvailable, deepCrawl } = await import('./crawl4ai-client');
    if (await isCrawl4AIAvailable()) {
      onProgress(`crawl4ai: deep-crawling ${siteName}…`);
      const result = await deepCrawl(rootUrl, siteName, onProgress, maxInnerPages);
      if (result.pages.length > 0) {
        return {
          siteName,
          rootUrl,
          pages: result.pages.map(crawl4aiPageToScraped),
        };
      }
    }
  } catch { /* crawl4ai failed — continue to Playwright */ }

  // 2. Playwright (JS-rendered, screenshots)
  try {
    const pages = await scrapeWithPlaywright(rootUrl, siteName, onProgress, maxInnerPages);
    if (pages.length > 0) return { siteName, rootUrl, pages };
  } catch { /* Playwright not installed or browser unavailable */ }

  // 3. Jina Reader (text-only last resort)
  onProgress(`Jina fallback for ${siteName}…`);
  const pages = await scrapeWithJina(rootUrl, onProgress);
  return { siteName, rootUrl, pages };
}
