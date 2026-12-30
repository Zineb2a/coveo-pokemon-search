import {
  buildFacet,
  buildGeneratedAnswer,
  buildPager,
  buildQuerySummary,
  buildResultList,
  buildSearchBox,
  buildSearchEngine,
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

export const querySummary = buildQuerySummary(engine);
export const pager = buildPager(engine, {options: {numberOfPages: 5}});

// RGA: answers only once the "Pokemon RGA" model AND a Semantic Encoder
// model are associated with the query pipeline this app queries.
export const generatedAnswer = buildGeneratedAnswer(engine);
