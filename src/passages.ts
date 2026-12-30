import {coveoConfig} from './engine';

/**
 * Coveo Passage Retrieval API (Bonus feature).
 * POST /rest/search/v3/passages/retrieve returns the most relevant text
 * passages for a query, ranked by the Passage Retrieval model associated
 * with the query pipeline. This is the retrieval layer that grounds
 * generative answers, exposed here as an explorable view.
 */
export interface Passage {
  text: string;
  relevanceScore?: number;
  title?: string;
  clickableUri?: string;
  fields?: Record<string, unknown>;
}

interface PassageResponseItem {
  text: string;
  relevanceScore?: number;
  document?: {
    title?: string;
    clickableUri?: string;
    fields?: Record<string, unknown>;
    [key: string]: unknown;
  };
}

/**
 * Passages come back as raw page text, markdown tables included
 * (pipes, separator rows, [text](/url) links). Clean that up for display.
 */
export function cleanPassageText(text: string): string {
  return text
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/(^|\s)#{1,6}\s/g, '$1')
    .split('\n')
    .filter((line) => !/^[\s|:-]+$/.test(line))
    .join(' ')
    .replace(/\s*\|\s*/g, ' · ')
    .replace(/(\s*·\s*){2,}/g, ' · ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Passages are machine-oriented chunks: alongside real prose (the Pokedex
 * entries) they carry flattened table data (stat blocks, breeding info)
 * that reads as gibberish. Keep the sentence-like prose so the panel stays
 * readable; fall back to the cleaned text when a passage has no prose.
 */
export function readablePassage(text: string): string {
  const cleaned = cleanPassageText(text);
  const fragments = cleaned.split(' · ').map((f) => f.trim()).filter(Boolean);
  const prose = fragments.filter((f) => {
    const words = f.split(/\s+/);
    if (words.length < 7) return false;
    const numeric = words.filter((w) => /\d/.test(w)).length;
    if (numeric / words.length > 0.3) return false;
    return /[a-z]{4,}/.test(f);
  });
  if (prose.length === 0) return cleaned;
  return prose.map((f) => f.replace(/[.\s]+$/, '')).join('. ') + '.';
}

export async function retrievePassages(
  query: string,
  maxPassages = 6,
): Promise<Passage[]> {
  const res = await fetch(
    `https://${coveoConfig.organizationId}.org.coveo.com/rest/search/v3/passages/retrieve`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${coveoConfig.accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        query,
        searchHub: coveoConfig.searchHub,
        pipeline: coveoConfig.pipeline,
        localization: {locale: 'en'},
        maxPassages,
        additionalFields: [
          'pokemon_type',
          'pokemon_generation',
          'pokemon_image',
          'pokemon_number',
        ],
      }),
    },
  );
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as {message?: string};
    throw new Error(body.message ?? `Passage Retrieval failed (${res.status})`);
  }
  const data = (await res.json()) as {items?: PassageResponseItem[]};
  return (data.items ?? []).map((item) => ({
    text: readablePassage(item.text),
    relevanceScore: item.relevanceScore,
    title: item.document?.title,
    clickableUri: item.document?.clickableUri,
    fields: item.document?.fields,
  }));
}
