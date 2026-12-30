import {useEffect, useState} from 'react';
import ReactMarkdown from 'react-markdown';
import type {Facet, Result} from '@coveo/headless';
import {
  engine,
  generatedAnswer,
  generationFacet,
  isConfigured,
  pager,
  querySummary,
  resultList,
  searchBox,
  typeFacet,
} from './engine';
import {retrievePassages, type Passage} from './passages';

/** Strip the pokemondb.net page-title suffixes for display. */
function cleanName(title: string): string {
  return title
    .replace(/\s*Pokédex:.*$/i, '')
    .replace(/\s*\|\s*Pokémon Database.*$/i, '')
    .replace(/\s*\(Pokémon\)\s*$/i, '')
    .trim();
}

/** Subscribe a React component to a Headless controller's state. */
function useControllerState<T extends {state: unknown; subscribe: (cb: () => void) => () => void}>(
  controller: T,
): T['state'] {
  const [, setTick] = useState(0);
  useEffect(
    () => controller.subscribe(() => setTick((t) => t + 1)),
    [controller],
  );
  return controller.state;
}

const TYPE_COLORS: Record<string, string> = {
  Normal: '#a8a77a', Fire: '#ee8130', Water: '#6390f0', Electric: '#f7d02c',
  Grass: '#7ac74c', Ice: '#96d9d6', Fighting: '#c22e28', Poison: '#a33ea1',
  Ground: '#e2bf65', Flying: '#a98ff3', Psychic: '#f95587', Bug: '#a6b91a',
  Rock: '#b6a136', Ghost: '#735797', Dragon: '#6f35fc', Dark: '#705746',
  Steel: '#b7b7ce', Fairy: '#d685ad',
};

function SearchBox() {
  const state = useControllerState(searchBox);
  const [focused, setFocused] = useState(false);
  return (
    <form
      className="searchbox"
      onSubmit={(e) => {
        e.preventDefault();
        searchBox.submit();
      }}
    >
      <input
        value={state.value}
        placeholder="Search 1,025 Pokémon, or ask a question…"
        onChange={(e) => searchBox.updateText(e.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setTimeout(() => setFocused(false), 150)}
        aria-label="Search Pokémon"
      />
      <button type="submit">Search</button>
      {focused && state.suggestions.length > 0 && (
        <ul className="suggestions">
          {state.suggestions.map((s) => (
            <li key={s.rawValue}>
              <button type="button" onClick={() => searchBox.selectSuggestion(s.rawValue)}>
                {s.rawValue}
              </button>
            </li>
          ))}
        </ul>
      )}
    </form>
  );
}

function FacetPanel({title, facet}: {title: string; facet: Facet}) {
  const state = useControllerState(facet);
  if (state.values.length === 0) return null;
  return (
    <section className="facet">
      <header>
        <h2>{title}</h2>
        {state.hasActiveValues && (
          <button type="button" onClick={() => facet.deselectAll()}>
            Clear
          </button>
        )}
      </header>
      <ul>
        {state.values.map((v) => (
          <li key={v.value} className={v.state === 'selected' ? 'selected' : ''}>
            <label>
              <input
                type="checkbox"
                checked={v.state === 'selected'}
                onChange={() => facet.toggleSelect(v)}
              />
              <span>{v.value}</span>
              <span className="count">{v.numberOfResults.toLocaleString()}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * RGA answers arrive as one long markdown string with inline section
 * headers (**Base Stats:** - HP: 30 - Attack: 56 ...). Break the sections
 * into paragraphs and the inline " - " runs into real lists so the
 * markdown renderer can present the answer readably.
 */
function formatAnswer(text: string): string {
  return text
    .replace(/\s+(\*\*[^*]+:\*\*)/g, '\n\n$1')
    .replace(/:\*\* - /g, ':**\n- ')
    .replace(/ - (?=[A-Z0-9])/g, '\n- ')
    .trim();
}

function GeneratedAnswerPanel() {
  const state = useControllerState(generatedAnswer);
  const [expanded, setExpanded] = useState(false);
  if (!state.answer && !state.isLoading) return null;
  return (
    <section className="rga" aria-live="polite">
      <h2>Generated answer</h2>
      {state.isLoading && !state.answer ? (
        <p>Generating…</p>
      ) : (
        <>
          <div className={expanded ? 'rga-body' : 'rga-body collapsed'}>
            <ReactMarkdown>{formatAnswer(state.answer ?? '')}</ReactMarkdown>
            {state.isStreaming && <span className="cursor" aria-hidden="true" />}
            {!expanded && !state.isStreaming && <div className="rga-fade" />}
          </div>
          {!state.isStreaming && (
            <button
              type="button"
              className="rga-toggle"
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? 'See less' : 'See more'}
            </button>
          )}
        </>
      )}
      {!state.isStreaming && state.citations.length > 0 && (
        <ul className="citations">
          {state.citations.map((c) => (
            <li key={c.id}>
              <a href={c.uri} target="_blank" rel="noreferrer">
                {c.title}
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

interface PokemonFields {
  name: string;
  types: string[];
  generation?: string;
  image?: string;
  number?: number;
  description?: string;
  descriptionMore?: string;
  species?: string;
  height?: string;
  weight?: string;
  abilities?: string;
}

/** First `count` sentences of a text, for the compact card excerpt. */
function firstSentences(text: string, count: number): string {
  const sentences = text.match(/[^.!?]+[.!?]+(?:["'”’])?\s*/g);
  if (!sentences) return text;
  return sentences.slice(0, count).join('').trim();
}

/**
 * The description fields are scraped from the pages' intro paragraphs and
 * can arrive with the paragraphs' inner HTML tags still attached; strip
 * them and normalize entities/whitespace for display.
 */
function cleanText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;|&rsquo;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return text || undefined;
}

/**
 * Abilities are scraped as one concatenated string ("1. Fluffy2. KlutzCute
 * Charm (hidden ability)") because the page lists them as numbered items.
 * Split them back into readable entries; once the field is multi-value in
 * the index, the raw value arrives as an array instead.
 */
function parseAbilities(value: unknown): string | undefined {
  if (Array.isArray(value)) {
    const list = value
      .map((v) => cleanText(v))
      .filter((v): v is string => Boolean(v));
    return list.length ? list.join(' · ') : undefined;
  }
  const text = cleanText(value);
  if (!text) return undefined;
  const parts = text
    .split(/(?=\b\d+\.\s)/)
    .map((p) => p.replace(/^\d+\.\s*/, '').trim())
    .filter(Boolean);
  const out: string[] = [];
  parts.forEach((p, i) => {
    if (i === parts.length - 1) {
      const m = p.match(
        /^(.*?)\s*((?:[A-Z][a-z]+ )?[A-Z][a-z]+) \(hidden ability\)$/,
      );
      if (m) {
        if (m[1]) out.push(m[1]);
        out.push(`${m[2]} (hidden)`);
        return;
      }
    }
    out.push(p);
  });
  return out.join(' · ');
}

/** Read the custom Pokémon fields off a result's raw data. */
function pokemonFields(result: Result): PokemonFields {
  const raw = result.raw as Record<string, unknown>;
  const rawType = raw.pokemon_type as string | string[] | undefined;
  // pokemon_type is multi-value: Headless returns an array, but a plain
  // string would be ";" separated, so handle both.
  const types = Array.isArray(rawType)
    ? rawType
    : rawType
      ? rawType.split(';').map((t) => t.trim()).filter(Boolean)
      : [];
  return {
    name: result.title
      .replace(/\s*Pokédex:.*$/i, '')
      .replace(/\s*\|\s*Pokémon Database\s*$/i, '')
      .replace(/\s*\(Pokémon\)\s*$/i, '')
      .trim(),
    types,
    generation: raw.pokemon_generation as string | undefined,
    image: raw.pokemon_image as string | undefined,
    number: raw.pokemon_number as number | undefined,
    description: cleanText(raw.pokemon_description),
    descriptionMore: cleanText(raw.pokemon_description_more),
    species: cleanText(raw.pokemon_species),
    height: cleanText(raw.pokemon_height),
    weight: cleanText(raw.pokemon_weight),
    abilities: parseAbilities(raw.pokemon_abilities),
  };
}

function TypeBadges({types, generation}: {types: string[]; generation?: string}) {
  return (
    <div className="badges">
      {types.map((t) => (
        <span
          key={t}
          className="badge"
          style={{background: TYPE_COLORS[t] ?? '#888'}}
        >
          {t}
        </span>
      ))}
      {generation && <span className="badge generation">{generation}</span>}
    </div>
  );
}

function PokemonCard({
  result,
  onSelect,
}: {
  result: Result;
  onSelect: (result: Result) => void;
}) {
  const {name, types, generation, image, number, description, descriptionMore} =
    pokemonFields(result);
  const fullText = [description, descriptionMore].filter(Boolean).join(' ');
  const cardText = fullText ? firstSentences(fullText, 2) : '';
  return (
    <article
      className="card clickable"
      onClick={() => onSelect(result)}
      title={`View details for ${name}`}
    >
      {image && <img src={image} alt={name} loading="lazy" />}
      <div className="card-body">
        <h3>
          <span>{name}</span>
          {number !== undefined && (
            <span className="number">#{String(number).padStart(4, '0')}</span>
          )}
        </h3>
        <TypeBadges types={types} generation={generation} />
        {cardText ? (
          <p className="excerpt">{cardText}</p>
        ) : (
          result.excerpt && (
            <p className="excerpt">{firstSentences(result.excerpt, 2)}</p>
          )
        )}
      </div>
    </article>
  );
}

function PokemonDetail({
  result,
  onBack,
}: {
  result: Result;
  onBack: () => void;
}) {
  const {
    name,
    types,
    generation,
    image,
    number,
    description,
    descriptionMore,
    species,
    height,
    weight,
    abilities,
  } = pokemonFields(result);
  const specs: Array<[string, string]> = [
    ...(number !== undefined
      ? [['National №', `#${String(number).padStart(4, '0')}`] as [string, string]]
      : []),
    ...(types.length ? [['Type', types.join(' / ')] as [string, string]] : []),
    ...(species ? [['Species', species] as [string, string]] : []),
    ...(generation ? [['Generation', generation] as [string, string]] : []),
    ...(height ? [['Height', height] as [string, string]] : []),
    ...(weight ? [['Weight', weight] as [string, string]] : []),
    ...(abilities ? [['Abilities', abilities] as [string, string]] : []),
  ];
  return (
    <section className="detail">
      <button type="button" className="back" onClick={onBack}>
        ← Back to results
      </button>
      <div className="detail-card">
        {image && <img src={image} alt={name} />}
        <div className="detail-body">
          <h2>
            {name}
            {number !== undefined && (
              <span className="number">#{String(number).padStart(4, '0')}</span>
            )}
          </h2>
          <TypeBadges types={types} generation={generation} />
          {description ? (
            <>
              <p className="excerpt">{description}</p>
              {descriptionMore && <p className="excerpt">{descriptionMore}</p>}
            </>
          ) : (
            result.excerpt && <p className="excerpt">{result.excerpt}</p>
          )}
          {specs.length > 0 && (
            <>
              <h3 className="specs-title">Pokédex data</h3>
              <dl className="specs">
                {specs.map(([label, value]) => (
                  <div key={label} className="spec">
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
          <a
            className="source-link"
            href={result.clickUri || result.uri}
            target="_blank"
            rel="noreferrer"
          >
            View on Pokémon Database
          </a>
        </div>
      </div>
    </section>
  );
}

/**
 * Bonus — Passage Retrieval API explorer.
 * For the current query, fetches the passages the Passage Retrieval model
 * ranks highest (the same retrieval layer that grounds generated answers)
 * and shows them with their source document and relevance score.
 */
function PassagesPanel({query}: {query: string}) {
  const [expanded, setExpanded] = useState(false);
  const [passages, setPassages] = useState<Passage[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setExpanded(false);
    setPassages(null);
    setError(null);
  }, [query]);

  if (!query) return null;

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setPassages(await retrievePassages(query));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Passage Retrieval failed.');
    } finally {
      setLoading(false);
    }
  };

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    if (next && passages === null && !loading) void load();
  };

  return (
    <section className="passages">
      <div className="passages-head">
        <h2>Passage Retrieval</h2>
        <button type="button" onClick={toggle} disabled={loading}>
          {loading ? 'Retrieving…' : expanded ? 'Hide passages' : 'Show passages'}
        </button>
      </div>
      {expanded && (
        <p className="passages-sub">
          The ranked text passages the Passage Retrieval API returns for “
          {query}”, the grounding layer behind generative answers.
        </p>
      )}
      {expanded && error && <p className="passages-error">{error}</p>}
      {expanded && passages && passages.length === 0 && (
        <p className="passages-error">No passages returned for this query.</p>
      )}
      {expanded && passages && passages.length > 0 && (
        <ol className="passage-list">
          {passages.map((p, i) => (
            <li key={i} className="passage">
              <p className="passage-text">{cleanText(p.text) ?? p.text}</p>
              <p className="passage-meta">
                {p.title && (
                  <>
                    Source:{' '}
                    {p.clickableUri ? (
                      <a href={p.clickableUri} target="_blank" rel="noreferrer">
                        {cleanName(p.title)}
                      </a>
                    ) : (
                      cleanName(p.title)
                    )}
                  </>
                )}
                {p.relevanceScore !== undefined && (
                  <span className="passage-score">
                    {' '}
                    · relevance {(p.relevanceScore * 100).toFixed(0)}%
                  </span>
                )}
              </p>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

export default function App() {
  const summary = useControllerState(querySummary);
  const results = useControllerState(resultList);
  const pagerState = useControllerState(pager);
  const typeState = useControllerState(typeFacet);
  const generationState = useControllerState(generationFacet);
  const [selected, setSelected] = useState<Result | null>(null);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilters =
    typeState.values.filter((v) => v.state === 'selected').length +
    generationState.values.filter((v) => v.state === 'selected').length;

  useEffect(() => {
    if (isConfigured) engine.executeFirstSearch();
  }, []);

  return (
    <main>
      <header className="hero">
        <h1>Pokémon Search</h1>
        <p>1,025 Pokémon from pokemondb.net, indexed and searched with Coveo Headless.</p>
        <SearchBox />
        {!isConfigured && (
          <p className="config-warning">
            Add <code>VITE_COVEO_ACCESS_TOKEN</code> to <code>.env.local</code>{' '}
            (search-only API key from the Coveo Console) and restart{' '}
            <code>npm run dev</code>.
          </p>
        )}
      </header>

      {selected ? (
        <PokemonDetail result={selected} onBack={() => setSelected(null)} />
      ) : (
      <div className="layout">
        <aside className={filtersOpen ? 'filters open' : 'filters'}>
          <button
            type="button"
            className="filters-toggle"
            onClick={() => setFiltersOpen((o) => !o)}
            aria-expanded={filtersOpen}
          >
            Filters{activeFilters > 0 ? ` (${activeFilters})` : ''}
            <span aria-hidden="true">{filtersOpen ? '▴' : '▾'}</span>
          </button>
          <FacetPanel title="Type" facet={typeFacet} />
          <FacetPanel title="Generation" facet={generationFacet} />
        </aside>

        <section className="results">
          <GeneratedAnswerPanel />
          <PassagesPanel query={summary.query} />
          <p className="summary">
            {summary.hasResults
              ? `${summary.total.toLocaleString()} result${summary.total === 1 ? '' : 's'}` +
                (summary.query ? ` for “${summary.query}”` : '')
              : summary.hasQuery
                ? `No results for “${summary.query}”. Try a type or generation filter instead.`
                : ''}
          </p>
          <div className="grid">
            {results.results.map((r) => (
              <PokemonCard key={r.uniqueId} result={r} onSelect={setSelected} />
            ))}
          </div>
          {pagerState.maxPage > 1 && (
            <nav className="pager" aria-label="Pagination">
              <button
                type="button"
                disabled={!pagerState.hasPreviousPage}
                onClick={() => pager.previousPage()}
              >
                Previous
              </button>
              {pagerState.currentPages.map((p) => (
                <button
                  key={p}
                  type="button"
                  aria-current={p === pagerState.currentPage ? 'page' : undefined}
                  className={p === pagerState.currentPage ? 'current' : ''}
                  onClick={() => pager.selectPage(p)}
                >
                  {p}
                </button>
              ))}
              <button
                type="button"
                disabled={!pagerState.hasNextPage}
                onClick={() => pager.nextPage()}
              >
                Next
              </button>
            </nav>
          )}
        </section>
      </div>
      )}
    </main>
  );
}
