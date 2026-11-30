import type { GroundingSource } from '../src/types.ts';

export interface LiveWebResult {
  title: string;
  url: string;
  snippet: string;
  publishedAt?: string;
  sourceName?: string;
}

function decodeXmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCharCode(Number(dec)))
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(re);
  return match ? decodeXmlEntities(match[1]) : '';
}

function parseRssItems(xml: string, maxItems: number): LiveWebResult[] {
  const results: LiveWebResult[] = [];
  const itemMatches = xml.match(/<item\b[\s\S]*?<\/item>/gi) ?? [];

  for (const item of itemMatches) {
    if (results.length >= maxItems) break;
    const title = extractTag(item, 'title');
    const url = extractTag(item, 'link');
    const description = extractTag(item, 'description');
    const pubDate = extractTag(item, 'pubDate');
    const sourceName = extractTag(item, 'source');

    if (!title || !url || !/^https?:\/\//i.test(url)) continue;
    if (/^https?:\/\/(www\.)?bing\.com\/(RelatedSearch|search\b)/i.test(url)) continue;
    results.push({
      title,
      url,
      snippet: description && description !== title ? description.slice(0, 280) : title,
      ...(pubDate ? { publishedAt: pubDate } : {}),
      ...(sourceName ? { sourceName } : {}),
    });
  }

  return results;
}

export async function searchLiveWeb(
  rawQuery: string,
  limit = 6
): Promise<{
  results: LiveWebResult[];
  sources: GroundingSource[];
  contextBlock: string;
}> {
  const query = rawQuery.replace(/\s+/g, ' ').trim().slice(0, 220);
  if (!query) {
    return { results: [], sources: [], contextBlock: '' };
  }

  const encoded = encodeURIComponent(query);
  const headers = {
    'User-Agent':
      'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
    Accept: 'application/rss+xml, application/xml, application/json, text/xml;q=0.9',
  };

  const [newsRes, bingRes, wikiRes] = await Promise.allSettled([
    fetch(`https://news.google.com/rss/search?q=${encoded}&hl=es-419&gl=GT&ceid=GT:es-419`, {
      headers,
      signal: AbortSignal.timeout(3500),
    }).then((r) => (r.ok ? r.text() : '')),
    fetch(`https://www.bing.com/search?q=${encoded}&format=rss&setlang=es`, {
      headers,
      signal: AbortSignal.timeout(3500),
    }).then((r) => (r.ok ? r.text() : '')),
    fetch(
      `https://es.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=3&srsearch=${encoded}`,
      {
        headers: { 'User-Agent': 'ChepeAI/1.0' },
        signal: AbortSignal.timeout(3000),
      }
    ).then((r) => (r.ok ? r.json() : null)),
  ]);

  const combined: LiveWebResult[] = [];
  const seenKeys = new Set<string>();

  const pushUnique = (item: LiveWebResult) => {
    const key = `${item.title.toLowerCase().slice(0, 60)}|${item.url}`;
    if (seenKeys.has(key) || seenKeys.has(item.url)) return;
    seenKeys.add(key);
    seenKeys.add(item.url);
    combined.push(item);
  };

  if (newsRes.status === 'fulfilled' && newsRes.value) {
    for (const item of parseRssItems(newsRes.value, 5)) {
      pushUnique(item);
    }
  }

  if (bingRes.status === 'fulfilled' && bingRes.value) {
    for (const item of parseRssItems(bingRes.value, 5)) {
      pushUnique(item);
    }
  }

  if (wikiRes.status === 'fulfilled' && wikiRes.value) {
    const wikiItems = (
      wikiRes.value as {
        query?: { search?: Array<{ title?: string; snippet?: string; timestamp?: string }> };
      }
    )?.query?.search;
    if (Array.isArray(wikiItems)) {
      for (const w of wikiItems.slice(0, 2)) {
        if (!w.title) continue;
        pushUnique({
          title: `${w.title} - Wikipedia`,
          url: `https://es.wikipedia.org/wiki/${encodeURIComponent(w.title.replace(/\s+/g, '_'))}`,
          snippet: decodeXmlEntities(w.snippet || w.title).slice(0, 240),
          publishedAt: w.timestamp,
          sourceName: 'Wikipedia',
        });
      }
    }
  }

  const finalResults = combined.slice(0, limit);
  const sources: GroundingSource[] = finalResults.map((r) => ({
    uri: r.url,
    title: r.sourceName ? `${r.title} (${r.sourceName})` : r.title,
  }));

  if (finalResults.length === 0) {
    return { results: [], sources: [], contextBlock: '' };
  }

  const todayStr = new Date().toLocaleDateString('es-ES', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'America/Guatemala',
  });

  const lines = finalResults.map((r, idx) => {
    const dateTag = r.publishedAt ? ` [${r.publishedAt}]` : '';
    const srcTag = r.sourceName ? ` (${r.sourceName})` : '';
    return `${idx + 1}. ${r.title}${srcTag}${dateTag}\n   Resumen: ${r.snippet}\n   URL: ${r.url}`;
  });

  const contextBlock = `\n\n[RESULTADOS WEB EN TIEMPO REAL - ${todayStr}]\nUsa estos resultados web reales y recientes para responder con precisión y sin inventar datos que no aparezcan aquí:\n${lines.join('\n')}`;

  return { results: finalResults, sources, contextBlock };
}
