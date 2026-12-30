import {useEffect, useMemo, useRef, useState} from 'react';
import ReactMarkdown from 'react-markdown';
import {
  buildFieldSortCriterion,
  buildInteractiveResult,
  buildRelevanceSortCriterion,
  SortOrder,
  type Facet,
  type NumericFacet,
  type Result,
} from '@coveo/headless';
import {
  didYouMean,
  engine,
  generatedAnswer,
  generationFacet,
  HAS_STAT_FIELDS,
  isConfigured,
  pager,
  querySummary,
  resultList,
  searchBox,
  sort,
  totalFacet,
  typeFacet,
} from './engine';
import {retrievePassages, type Passage} from './passages';
import {fetchPokemonByName, fetchSimilar} from './pokemonApi';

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

function NumericFacetPanel({title, facet}: {title: string; facet: NumericFacet}) {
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
          <li
            key={`${v.start}-${v.end}`}
            className={v.state === 'selected' ? 'selected' : ''}
          >
            <label>
              <input
                type="checkbox"
                checked={v.state === 'selected'}
                onChange={() => facet.toggleSelect(v)}
              />
              <span>
                {Math.round(v.start)} – {Math.round(v.end)}
              </span>
              <span className="count">{v.numberOfResults.toLocaleString()}</span>
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

const SORT_OPTIONS = [
  {id: 'relevance', label: 'Relevance'},
  {id: 'number', label: 'Pokédex №'},
  ...(HAS_STAT_FIELDS
    ? [
        {id: 'total', label: 'Total stats (high first)'},
        {id: 'attack', label: 'Attack (high first)'},
        {id: 'speed', label: 'Speed (high first)'},
        {id: 'hp', label: 'HP (high first)'},
      ]
    : []),
] as const;

function SortBar() {
  const [current, setCurrent] = useState<string>('relevance');
  const apply = (id: string) => {
    setCurrent(id);
    if (id === 'relevance') {
      sort.sortBy(buildRelevanceSortCriterion());
    } else if (id === 'number') {
      sort.sortBy(buildFieldSortCriterion('pokemon_number', SortOrder.Ascending));
    } else {
      const field = {total: 'pokemon_total', attack: 'pokemon_attack', speed: 'pokemon_speed', hp: 'pokemon_hp'}[id];
      if (field) sort.sortBy(buildFieldSortCriterion(field, SortOrder.Descending));
    }
  };
  return (
    <label className="sortbar">
      Sort by
      <select value={current} onChange={(e) => apply(e.target.value)}>
        {SORT_OPTIONS.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function DidYouMeanLine() {
  const state = useControllerState(didYouMean);
  const corrected = state.queryCorrection?.correctedQuery;
  if (!corrected || corrected === state.originalQuery) return null;
  return (
    <p className="dym">
      Did you mean{' '}
      <button type="button" onClick={() => didYouMean.applyCorrection()}>
        {corrected}
      </button>
      ?
    </p>
  );
}

function StatsBars({
  fields,
  other,
}: {
  fields: PokemonFields;
  other?: PokemonFields;
}) {
  const rows = STAT_DEFS.map((d) => ({
    ...d,
    value: fields.stats[d.key],
    otherValue: other?.stats[d.key],
  })).filter((r) => r.value !== undefined);
  if (rows.length === 0 && fields.total === undefined) return null;
  return (
    <div className={other ? 'stats with-other' : 'stats'}>
      {rows.map((r) => (
        <div key={r.key} className="stat-row">
          <span className="stat-label">{r.label}</span>
          <span className="stat-bar">
            <span
              className={
                'stat-fill' +
                (other && r.otherValue !== undefined && r.value! > r.otherValue
                  ? ' better'
                  : '')
              }
              style={{width: `${Math.min(100, (r.value! / 255) * 100)}%`}}
            />
          </span>
          <span className="stat-value">{r.value}</span>
          {other && <span className="stat-value other">{r.otherValue ?? '—'}</span>}
        </div>
      ))}
      {fields.total !== undefined && (
        <div className="stat-row total">
          <span className="stat-label">Total</span>
          <span className="stat-bar">
            <span
              className={
                'stat-fill' +
                (other && other.total !== undefined && fields.total > other.total
                  ? ' better'
                  : '')
              }
              style={{width: `${Math.min(100, (fields.total / 780) * 100)}%`}}
            />
          </span>
          <span className="stat-value">{fields.total}</span>
          {other && <span className="stat-value other">{other.total ?? '—'}</span>}
        </div>
      )}
    </div>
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

const STAT_DEFS = [
  {key: 'hp', label: 'HP', field: 'pokemon_hp'},
  {key: 'attack', label: 'Attack', field: 'pokemon_attack'},
  {key: 'defense', label: 'Defense', field: 'pokemon_defense'},
  {key: 'spAttack', label: 'Sp. Atk', field: 'pokemon_sp_attack'},
  {key: 'spDefense', label: 'Sp. Def', field: 'pokemon_sp_defense'},
  {key: 'speed', label: 'Speed', field: 'pokemon_speed'},
] as const;
type StatKey = (typeof STAT_DEFS)[number]['key'];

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
  stats: Partial<Record<StatKey, number>>;
  total?: number;
  evolutionChain: string[];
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
    stats: Object.fromEntries(
      STAT_DEFS.map((d) => [
        d.key,
        typeof raw[d.field] === 'number' ? (raw[d.field] as number) : undefined,
      ]).filter(([, v]) => v !== undefined),
    ) as Partial<Record<StatKey, number>>,
    total: typeof raw.pokemon_total === 'number' ? raw.pokemon_total : undefined,
    evolutionChain: Array.isArray(raw.pokemon_evolution_chain)
      ? (raw.pokemon_evolution_chain as unknown[]).map(String)
      : typeof raw.pokemon_evolution_chain === 'string'
        ? raw.pokemon_evolution_chain.split(';').map((s) => s.trim()).filter(Boolean)
        : [],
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
  inCompare,
  onToggleCompare,
  logClicks,
}: {
  result: Result;
  onSelect: (result: Result) => void;
  inCompare?: boolean;
  onToggleCompare?: (result: Result) => void;
  logClicks?: boolean;
}) {
  const {name, types, generation, image, number, description, descriptionMore, total} =
    pokemonFields(result);
  const fullText = [description, descriptionMore].filter(Boolean).join(' ');
  const cardText = fullText ? firstSentences(fullText, 2) : '';
  // Custom-rendered results must log their own click analytics through
  // InteractiveResult; without it no click events reach Coveo and the ML
  // models (Query Suggestions included) see searches with zero clicks.
  const interactive = useMemo(
    () =>
      logClicks
        ? buildInteractiveResult(engine, {options: {result}})
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [result.uniqueId, logClicks],
  );
  return (
    <article
      className="card clickable"
      onClick={() => {
        interactive?.select();
        onSelect(result);
      }}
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
        <div className="card-foot">
          {total !== undefined && <span className="card-total">Total {total}</span>}
          {onToggleCompare && (
            <button
              type="button"
              className={inCompare ? 'compare-btn active' : 'compare-btn'}
              onClick={(e) => {
                e.stopPropagation();
                onToggleCompare(result);
              }}
            >
              {inCompare ? '✓ In compare' : '+ Compare'}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}

function PokemonDetail({
  result,
  onBack,
  onNavigate,
  inCompare,
  onToggleCompare,
}: {
  result: Result;
  onBack: () => void;
  onNavigate: (result: Result) => void;
  inCompare?: boolean;
  onToggleCompare?: (result: Result) => void;
}) {
  const fields = pokemonFields(result);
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
    evolutionChain,
    total,
  } = fields;
  const [similar, setSimilar] = useState<Result[]>([]);

  useEffect(() => {
    let cancelled = false;
    setSimilar([]);
    fetchSimilar(types, [name, ...evolutionChain], total)
      .then((r) => {
        if (!cancelled) setSimilar(r);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [name]);

  const goToName = async (target: string) => {
    const found = await fetchPokemonByName(target).catch(() => null);
    if (found) onNavigate(found);
  };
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
          {(fields.total !== undefined || Object.keys(fields.stats).length > 0) && (
            <>
              <h3 className="specs-title">Base stats</h3>
              <StatsBars fields={fields} />
            </>
          )}
          {evolutionChain.length > 1 && (
            <>
              <h3 className="specs-title">Evolution</h3>
              <div className="evo-chain">
                {evolutionChain.map((n, i) => (
                  <span key={n} className="evo-step">
                    {i > 0 && <span className="evo-arrow">→</span>}
                    <button
                      type="button"
                      className={n === name ? 'evo-chip current' : 'evo-chip'}
                      onClick={() => n !== name && goToName(n)}
                    >
                      {n}
                    </button>
                  </span>
                ))}
              </div>
            </>
          )}
          <div className="detail-actions">
            {onToggleCompare && (
              <button
                type="button"
                className={inCompare ? 'compare-btn active big' : 'compare-btn big'}
                onClick={() => onToggleCompare(result)}
              >
                {inCompare ? '✓ In compare list' : '+ Add to compare'}
              </button>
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
      </div>
      {similar.length > 0 && (
        <>
          <h3 className="specs-title similar-title">Similar Pokémon</h3>
          <p className="similar-note">
            Same type, closest total stats, evolution family excluded.
          </p>
          <div className="grid similar-grid">
            {similar.map((r) => (
              <PokemonCard key={r.uniqueId} result={r} onSelect={onNavigate} />
            ))}
          </div>
        </>
      )}
    </section>
  );
}

function CompareView({
  pair,
  onBack,
  onSelect,
}: {
  pair: [Result, Result];
  onBack: () => void;
  onSelect: (result: Result) => void;
}) {
  const [a, b] = pair.map(pokemonFields);
  const wins = (x: PokemonFields, y: PokemonFields) =>
    STAT_DEFS.filter((d) => {
      const xv = x.stats[d.key];
      const yv = y.stats[d.key];
      return xv !== undefined && yv !== undefined && xv > yv;
    }).length +
    (x.total !== undefined && y.total !== undefined && x.total > y.total ? 1 : 0);
  const aWins = wins(a, b);
  const bWins = wins(b, a);
  return (
    <section className="detail">
      <button type="button" className="back" onClick={onBack}>
        ← Back to results
      </button>
      <div className="compare-head">
        {[a, b].map((f) => (
          <button
            key={f.name}
            type="button"
            className="compare-side"
            onClick={() => onSelect(pair[f === a ? 0 : 1])}
          >
            {f.image && <img src={f.image} alt={f.name} />}
            <span className="compare-name">{f.name}</span>
            <TypeBadges types={f.types} generation={f.generation} />
          </button>
        ))}
      </div>
      <p className="compare-verdict">
        {aWins === bWins
          ? 'Perfectly tied across the compared stats.'
          : `${aWins > bWins ? a.name : b.name} comes out ahead on ${Math.max(aWins, bWins)} of ${STAT_DEFS.length + 1} stats.`}
      </p>
      <div className="compare-stats">
        <StatsBars fields={a} other={b} />
      </div>
      <p className="similar-note">
        Left column: {a.name}. Right column: {b.name}. Green bars mark the
        higher value in each row.
      </p>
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
  const [compare, setCompare] = useState<Result[]>([]);
  const [compareOpen, setCompareOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const toggleCompare = (r: Result) => {
    setCompare((prev) => {
      if (prev.some((p) => p.uniqueId === r.uniqueId)) {
        return prev.filter((p) => p.uniqueId !== r.uniqueId);
      }
      return [...prev.slice(-1), r];
    });
  };
  const inCompare = (r: Result) => compare.some((p) => p.uniqueId === r.uniqueId);
  const activeFilters =
    typeState.values.filter((v) => v.state === 'selected').length +
    generationState.values.filter((v) => v.state === 'selected').length;

  useEffect(() => {
    if (isConfigured) engine.executeFirstSearch();
  }, []);

  // Smart auto-filter: when the query names a type ("which pokemon
  // control fire") or a generation, select that facet value once for that
  // query. Keyword ranking alone cannot do this: the word "fire" appears
  // in almost every page's text (moves, type charts), so unrelated
  // Pokemon outrank actual Fire types. The selection stays visible and
  // removable, and is never re-applied if the user clears it.
  const autoFilteredFor = useRef('');
  useEffect(() => {
    const q = summary.query;
    if (!q || autoFilteredFor.current === q) return;
    if (typeState.values.length === 0 && generationState.values.length === 0) return;
    autoFilteredFor.current = q;
    const lower = q.toLowerCase();
    if (!typeState.values.some((v) => v.state === 'selected')) {
      const hit = typeState.values.find((v) =>
        new RegExp(`\\b${v.value.toLowerCase()}s?\\b`).test(lower),
      );
      if (hit) typeFacet.toggleSelect(hit);
    }
    if (!generationState.values.some((v) => v.state === 'selected')) {
      const m = lower.match(/\b(?:generation|gen)\s+([1-9])\b/);
      if (m) {
        const hit = generationState.values.find(
          (v) => v.value === `Generation ${m[1]}`,
        );
        if (hit) generationFacet.toggleSelect(hit);
      }
    }
  }, [summary.query, typeState.values, generationState.values]);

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

      {compareOpen && compare.length === 2 ? (
        <CompareView
          pair={[compare[0], compare[1]]}
          onBack={() => setCompareOpen(false)}
          onSelect={(r) => {
            setCompareOpen(false);
            setSelected(r);
          }}
        />
      ) : selected ? (
        <PokemonDetail
          result={selected}
          onBack={() => setSelected(null)}
          onNavigate={setSelected}
          inCompare={inCompare(selected)}
          onToggleCompare={toggleCompare}
        />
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
          {totalFacet && <NumericFacetPanel title="Total stats" facet={totalFacet} />}
        </aside>

        <section className="results">
          <GeneratedAnswerPanel />
          <PassagesPanel query={summary.query} />
          <DidYouMeanLine />
          <div className="results-bar">
            <SortBar />
            {compare.length > 0 && (
              <div className="compare-bar">
                <span>
                  Compare: {compare.map((c) => pokemonFields(c).name).join(' vs ')}
                  {compare.length === 1 ? ' — pick one more' : ''}
                </span>
                {compare.length === 2 && (
                  <button type="button" onClick={() => setCompareOpen(true)}>
                    View comparison
                  </button>
                )}
                <button
                  type="button"
                  className="compare-clear"
                  onClick={() => setCompare([])}
                >
                  Clear
                </button>
              </div>
            )}
          </div>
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
              <PokemonCard
                key={r.uniqueId}
                result={r}
                onSelect={setSelected}
                inCompare={inCompare(r)}
                onToggleCompare={toggleCompare}
                logClicks
              />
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
