import {
  buildDidYouMean,
  buildFacet,
  buildGeneratedAnswer,
  buildNumericFacet,
  buildPager,
  buildQuerySummary,
  buildResultList,
  buildSearchBox,
  buildSearchEngine,
  buildSort,
} from '@coveo/headless';

const organizationId = import.meta.env.VITE_COVEO_ORG_ID as string;
const accessToken = import.meta.env.VITE_COVEO_ACCESS_TOKEN as string;
const pipeline = (import.meta.env.VITE_COVEO_PIPELINE as string) || undefined;
const searchHub =
  (import.meta.env.VITE_COVEO_SEARCH_HUB as string) || 'PokemonSearch';

export const isConfigured = Boolean(organizationId && accessToken);

export const engine = buildSearchEngine({
  configuration: {
    organizationId: organizationId || 'missing-org-id',
    accessToken: accessToken || 'missing-access-token',
    search: {
      searchHub,
      ...(pipeline ? {pipeline} : {}),
    },
  },
});

export const coveoConfig = {
  organizationId: organizationId || '',
  accessToken: accessToken || '',
  searchHub,
  pipeline: pipeline ?? 'Pokemon',
};

// Controllers are created once, outside React, and subscribed to in components.
export const searchBox = buildSearchBox(engine, {
  options: {numberOfSuggestions: 5},
});

export const resultList = buildResultList(engine, {
  options: {
    fieldsToInclude: [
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
    ],
  },
});

export const typeFacet = buildFacet(engine, {
  options: {
    field: 'pokemon_type',
    facetId: 'pokemon_type',
    numberOfValues: 18,
    sortCriteria: 'alphanumeric',
  },
});

export const generationFacet = buildFacet(engine, {
  options: {
    field: 'pokemon_generation',
    facetId: 'pokemon_generation',
    numberOfValues: 9,
    sortCriteria: 'alphanumeric',
  },
});

// Stat fields went live in the index on Dec 30 (verified via the API:
// Charizard total 534, Mewtwo 680, Arceus 720 on top when sorted).
export const HAS_STAT_FIELDS = true;

// Manual ranges: generateAutomaticRanges needs the field configured as a
// range facet in the index and otherwise fails every search with a 400;
// fixed buckets also read better ("600+" is the legendary tier).
export const totalFacet = buildNumericFacet(engine, {
  options: {
    field: 'pokemon_total',
    facetId: 'pokemon_total',
    generateAutomaticRanges: false,
    currentValues: [
      {start: 0, end: 300, endInclusive: false, state: 'idle'},
      {start: 300, end: 400, endInclusive: false, state: 'idle'},
      {start: 400, end: 500, endInclusive: false, state: 'idle'},
      {start: 500, end: 600, endInclusive: false, state: 'idle'},
      {start: 600, end: 1000, endInclusive: true, state: 'idle'},
    ],
  },
});

export const sort = buildSort(engine);

// Legacy (index-based) correction mode: works off the indexed terms, so a
// misspelled name like "charzard" suggests "charizard" without needing an
// ML model. Manual mode: the app shows the suggestion and lets the user
// apply it, instead of silently rewriting the query.
export const didYouMean = buildDidYouMean(engine, {
  options: {automaticallyCorrectQuery: false, queryCorrectionMode: 'legacy'},
});

export const querySummary = buildQuerySummary(engine);
export const pager = buildPager(engine, {options: {numberOfPages: 5}});

// RGA: answers only once the "Pokemon RGA" model AND a Semantic Encoder
// model are associated with the query pipeline this app queries.
export const generatedAnswer = buildGeneratedAnswer(engine);
