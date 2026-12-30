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

// The stat fields are being added to the index (Dec 30). Until they exist
// as facet-enabled fields, requesting the numeric facet makes every
// search fail with a 400, so the controller is only built once the
// fields are live. Flip to true after verifying pokemon_total in the API.
export const HAS_STAT_FIELDS = false;

export const totalFacet = HAS_STAT_FIELDS
  ? buildNumericFacet(engine, {
      options: {
        field: 'pokemon_total',
        facetId: 'pokemon_total',
        generateAutomaticRanges: true,
        numberOfValues: 8,
      },
    })
  : null;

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
