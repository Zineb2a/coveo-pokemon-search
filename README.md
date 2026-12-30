# Pokémon Search, powered by Coveo Headless

Search interface for the Coveo "Pokemon Challenge" (presentation Jan 4, 2027).
React + TypeScript + `@coveo/headless`, no UI library: every component is
wired directly to a Headless controller.

## What is already done in Coveo (verified Dec 28, 2026)

- Organization `zineb_pokemon` (`83jn4dlt22cvoorg`)
- Web source **PokemonDB**: only `pokemondb.net/pokedex/*` pages, list pages
  and query-string URLs excluded. **1,025 items.**
- Web scraping configuration extracts, per Pokémon page: type (base form
  only), generation (from the intro sentence), artwork image, national number.
- Custom fields `pokemon_type` (multi-value, facet), `pokemon_generation`
  (facet), `pokemon_image`, `pokemon_number`, all mapped, all at
  **1,025/1,025 coverage**.
- RGA model **Pokemon RGA** created (Standard, learns from PokemonDB,
  1,025 candidates).

## What this app does

- Search box with query suggestions (`buildSearchBox`)
- Type and Generation facets (`buildFacet` on `pokemon_type` /
  `pokemon_generation`)
- Result cards with artwork, type badges, generation, national number
  (`buildResultList` with `fieldsToInclude`)
- Pokémon detail page: clicking a result card opens an in-app detail view
  (large artwork, number, type badges, generation, excerpt, link to the
  Pokémon Database page), rendered from the clicked result, no extra query
- Generated answer panel with citations (`buildGeneratedAnswer`), shown
  only when RGA returns an answer
- Query summary and pagination

## Run it

```bash
npm install
cp .env.example .env.local   # then fill in the access token
npm run dev
```

The only required secret is `VITE_COVEO_ACCESS_TOKEN`: a **search-only**
API key from the Coveo Console (Organization > API Keys). It ships in the
browser bundle, so restrict its privileges to search.

## Remaining steps before Jan 4

1. **Create a Semantic Encoder model** (AI & ML > Models). Coveo's RGA
   implementation requires both an RGA model and a Semantic Encoder model;
   the SE improves first-stage retrieval for the generated answer.
2. **Associate both models with a query pipeline** (Search > Query
   Pipelines), then set `VITE_COVEO_PIPELINE` to that pipeline's name.
   Until then the RGA panel simply stays hidden; search and facets work.
3. Create the search-only API key, put it in `.env.local`, verify live:
   search "charizard" (Fire/Flying, Generation 1), filter Type = Grass +
   Generation = Generation 1, ask a question for RGA.
4. Push to GitHub and deploy (Vercel: framework preset Vite, same env vars).
5. Query Suggestions / ART / Dynamic Navigation: create only after the app
   generates usage analytics (org currently has 0 search/click events).

## Demo queries that show the work

- `charizard` : base-form types only (Fire/Flying), no Mega-form leakage
- Type = Dragon + Generation = Generation 4 : Garchomp and friends
- "Which Grass type Pokémon were introduced in Generation 1?" : RGA answer
  with citations, next to the faceted results
- A typo, e.g. `pikahu` : zero-result handling and suggestions
