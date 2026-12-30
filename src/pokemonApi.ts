import type {Result} from '@coveo/headless';
import {coveoConfig} from './engine';

/**
 * Direct Search API calls for the detail page's extras (evolution chain
 * navigation and "similar Pokémon"), where a one-off lookup is simpler
 * than a second Headless engine.
 */
const FIELDS = [
  'pokemon_type',
  'pokemon_generation',
  'pokemon_image',
  'pokemon_number',
  'pokemon_description',
  'pokemon_description_more',
  'pokemon_species',
  'pokemon_height',
  'pokemon_weight',
  'pokemon_abilities',
  'pokemon_hp',
  'pokemon_attack',
  'pokemon_defense',
  'pokemon_sp_attack',
  'pokemon_sp_defense',
  'pokemon_speed',
  'pokemon_total',
  'pokemon_evolution_chain',
];

interface RestResult {
  title: string;
  uri: string;
  clickUri?: string;
  uniqueId: string;
  excerpt?: string;
  raw: Record<string, unknown>;
}

async function search(body: Record<string, unknown>): Promise<RestResult[]> {
  const res = await fetch(
    `https://${coveoConfig.organizationId}.org.coveo.com/rest/search/v2`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${coveoConfig.accessToken}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        pipeline: coveoConfig.pipeline,
        searchHub: coveoConfig.searchHub,
        locale: 'en',
        fieldsToInclude: FIELDS,
        ...body,
      }),
    },
  );
  if (!res.ok) throw new Error(`Search API failed (${res.status})`);
  const data = (await res.json()) as {results?: RestResult[]};
  return data.results ?? [];
}

/** Shape a REST result like a Headless Result so the detail view can reuse it. */
export function asResult(r: RestResult): Result {
  return {
    title: r.title,
    uri: r.uri,
    clickUri: r.clickUri ?? r.uri,
    uniqueId: r.uniqueId,
    excerpt: r.excerpt ?? '',
    raw: r.raw,
  } as unknown as Result;
}

function displayName(title: string): string {
  return title
    .replace(/\s*Pokédex:.*$/i, '')
    .replace(/\s*\|\s*Pokémon Database.*$/i, '')
    .replace(/\s*\(Pokémon\)\s*$/i, '')
    .trim()
    .toLowerCase();
}

export async function fetchPokemonByName(name: string): Promise<Result | null> {
  const results = await search({q: name, numberOfResults: 5});
  const match =
    results.find((r) => displayName(r.title) === name.toLowerCase()) ??
    results[0];
  return match ? asResult(match) : null;
}

/**
 * Similar Pokémon: same type(s), excluding the Pokémon itself and its
 * evolution family, ranked by closeness of total base stats.
 */
export async function fetchSimilar(
  types: string[],
  excludeNames: string[],
  total: number | undefined,
): Promise<Result[]> {
  if (types.length === 0) return [];
  const aq = `@pokemon_type==(${types.map((t) => `"${t}"`).join(',')})`;
  const results = await search({q: '', aq, numberOfResults: 30});
  const excluded = new Set(excludeNames.map((n) => n.toLowerCase()));
  return results
    .filter((r) => !excluded.has(displayName(r.title)))
    .map((r) => ({
      result: asResult(r),
      distance:
        total !== undefined && typeof r.raw.pokemon_total === 'number'
          ? Math.abs(r.raw.pokemon_total - total)
          : 0,
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, 6)
    .map((x) => x.result);
}
