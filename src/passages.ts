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
    text: item.text,
    relevanceScore: item.relevanceScore,
    title: item.document?.title,
    clickableUri: item.document?.clickableUri,
    fields: item.document?.fields,
  }));
}
