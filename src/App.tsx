import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { RecordsList } from "./components/RecordsList";
import { RecordsMap } from "./components/RecordsMap";
import { describeError, isAbort } from "./lib/errors";
import { formatCount, speciesUrl, ukSearchUrl } from "./lib/format";
import {
  createGbifApi,
  MAX_RECORDS,
  PAGE_SIZE,
  PERIODS,
  type GbifApi,
  type Period,
  type SpeciesCandidate,
  type WildlifeRecord,
} from "./lib/gbif";

const defaultApi = createGbifApi();

type SpeciesState =
  | { status: "idle" }
  | { status: "loading"; query: string }
  | { status: "error"; query: string; message: string }
  | { status: "done"; query: string; results: SpeciesCandidate[] };

type RecordsState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "done"; total: number; records: WildlifeRecord[]; endOfRecords: boolean };

type View = "map" | "list";

const speciesLabel = (s: SpeciesCandidate) => (s.commonName ? `${s.commonName} (${s.canonicalName})` : s.canonicalName);

export function App({ api = defaultApi }: { api?: GbifApi }) {
  const [query, setQuery] = useState("");
  const [inputError, setInputError] = useState<string>();
  const [species, setSpecies] = useState<SpeciesState>({ status: "idle" });
  const [selected, setSelected] = useState<SpeciesCandidate>();
  const [period, setPeriod] = useState<Period>("any");
  const [records, setRecords] = useState<RecordsState>();
  const [moreLoading, setMoreLoading] = useState(false);
  const [moreError, setMoreError] = useState<string>();
  const [view, setView] = useState<View>("map");
  const [focusKey, setFocusKey] = useState<number>();
  const [status, setStatus] = useState("Search for a plant, animal or fungus by its common or scientific name.");

  const speciesRequest = useRef<AbortController | null>(null);
  const recordsRequest = useRef<AbortController | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const recordsHeadingRef = useRef<HTMLHeadingElement>(null);
  const selectedKey = selected?.key;

  // Move focus to the records section when a species is chosen, so keyboard and screen-reader users land on it.
  useEffect(() => {
    if (selectedKey !== undefined) recordsHeadingRef.current?.focus();
  }, [selectedKey]);

  useEffect(
    () => () => {
      speciesRequest.current?.abort();
      recordsRequest.current?.abort();
    },
    [],
  );

  const runSearch = useCallback(
    async (q: string) => {
      speciesRequest.current?.abort();
      recordsRequest.current?.abort();
      const controller = new AbortController();
      speciesRequest.current = controller;
      setSelected(undefined);
      setRecords(undefined);
      setSpecies({ status: "loading", query: q });
      setStatus(`Searching GBIF for species matching “${q}”…`);
      try {
        const results = await api.searchSpecies(q, controller.signal);
        if (controller.signal.aborted) return;
        setSpecies({ status: "done", query: q, results });
        setStatus(
          results.length === 0
            ? `No species with UK records match “${q}”.`
            : `${results.length} ${results.length === 1 ? "species" : "species"} with UK records ${results.length === 1 ? "matches" : "match"} “${q}”. Choose one to see its records.`,
        );
      } catch (error) {
        if (isAbort(error) || controller.signal.aborted) return;
        const message = describeError(error, api.timeoutMs);
        setSpecies({ status: "error", query: q, message });
        setStatus("The species search failed.");
      }
    },
    [api],
  );

  const loadRecords = useCallback(
    async (target: SpeciesCandidate, which: Period, offset: number, previous: WildlifeRecord[] = []) => {
      recordsRequest.current?.abort();
      const controller = new AbortController();
      recordsRequest.current = controller;
      const name = speciesLabel(target);
      if (offset === 0) {
        setRecords({ status: "loading" });
        setFocusKey(undefined);
        setStatus(`Loading UK records of ${name}…`);
      } else {
        setMoreLoading(true);
        setStatus(`Loading ${PAGE_SIZE} more records…`);
      }
      setMoreError(undefined);
      try {
        const page = await api.fetchRecords(target.key, { offset, period: which }, controller.signal);
        if (controller.signal.aborted) return;
        const known = new Set(previous.map((r) => r.key));
        const merged = [...previous, ...page.records.filter((r) => !known.has(r.key))];
        const endOfRecords = page.endOfRecords || page.records.length === 0;
        setRecords({ status: "done", total: page.total, records: merged, endOfRecords });
        setStatus(
          merged.length === 0
            ? `No UK records with map coordinates were found for ${name}${which === "any" ? "" : " in this period"}.`
            : `Showing ${formatCount(merged.length)} of ${formatCount(page.total)} UK records of ${name}.`,
        );
      } catch (error) {
        if (isAbort(error) || controller.signal.aborted) return;
        const message = describeError(error, api.timeoutMs);
        if (offset === 0) {
          setRecords({ status: "error", message });
          setStatus("Loading records failed.");
        } else {
          setMoreError(message);
          setStatus("Loading more records failed. The records already shown are still available.");
        }
      } finally {
        if (recordsRequest.current === controller) setMoreLoading(false);
      }
    },
    [api],
  );

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    const q = query.trim();
    if (q.length < 2) {
      setInputError("Enter at least 2 characters, for example “robin” or “Erithacus rubecula”.");
      setStatus("Enter at least 2 characters to search.");
      inputRef.current?.focus();
      return;
    }
    setInputError(undefined);
    void runSearch(q);
  }

  function choose(candidate: SpeciesCandidate) {
    setSelected(candidate);
    setView("map");
    void loadRecords(candidate, period, 0);
  }

  function changePeriod(next: Period) {
    setPeriod(next);
    if (selected) void loadRecords(selected, next, 0);
  }

  function showOnMap(key: number) {
    setView("map");
    setFocusKey(key);
    setStatus("Showing the record on the map.");
  }

  const loadedRecords = records?.status === "done" ? records.records : [];
  const capped = records?.status === "done" && loadedRecords.length >= MAX_RECORDS;
  const canLoadMore = records?.status === "done" && !records.endOfRecords && loadedRecords.length < records.total && !capped;

  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header">
        <div className="wrap">
          <h1>UK Wildlife Records</h1>
          <p className="lede">See where a species has been recorded in the United Kingdom, using open biodiversity data from GBIF.</p>
        </div>
      </header>

      <main id="main" className="wrap" tabIndex={-1}>
        <aside className="notice" aria-label="About these records">
          <p>
            <strong>A record is not proof that the species is there today.</strong> Each record says that someone saw, heard,
            photographed or collected this species at a place and time. Plants and animals move, populations change, and some
            locations are rounded or approximate. Check the date and the location accuracy of each record.
          </p>
        </aside>

        <form role="search" aria-label="Species search" className="search" onSubmit={onSubmit} noValidate>
          <label htmlFor="species-query">Species name (common or scientific)</label>
          <div className="search-row">
            <input
              ref={inputRef}
              id="species-query"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
              aria-invalid={inputError ? true : undefined}
              aria-describedby={inputError ? "query-error query-hint" : "query-hint"}
            />
            <button type="submit">Search</button>
          </div>
          <p id="query-hint" className="hint">
            For example: robin, red squirrel, bluebell, badger or Erinaceus europaeus.
          </p>
          {inputError && (
            <p id="query-error" className="field-error">
              {inputError}
            </p>
          )}
        </form>

        <p role="status" aria-live="polite" className="status">
          {status}
        </p>

        {species.status === "loading" && (
          <p className="loading">
            <span className="spinner" aria-hidden="true" /> Searching…
          </p>
        )}

        {species.status === "error" && (
          <div role="alert" className="error">
            <p>{species.message}</p>
            <button type="button" onClick={() => void runSearch(species.query)}>
              Try again
            </button>
          </div>
        )}

        {species.status === "done" && species.results.length === 0 && (
          <div className="empty">
            <p>
              No species with records in the UK match “{species.query}”. Check the spelling, try another common name, or use
              the scientific name (for example <i>Erinaceus europaeus</i> for the hedgehog).
            </p>
          </div>
        )}

        {species.status === "done" && species.results.length > 0 && (
          <section aria-labelledby="species-heading" className="panel">
            <h2 id="species-heading">Matching species</h2>
            <p className="hint">Sorted by the number of UK records on GBIF.</p>
            <ul className="species-list" aria-label="Matching species">
              {species.results.map((s) => (
                <li key={s.key}>
                  <button
                    type="button"
                    className="species-option"
                    aria-pressed={selected?.key === s.key}
                    onClick={() => choose(s)}
                  >
                    <span className="species-name">
                      {s.commonName && <span>{s.commonName} </span>}
                      <i>{s.canonicalName}</i>
                    </span>
                    <span className="species-meta">
                      {[s.className, s.family].filter(Boolean).join(" · ")}
                      {(s.className || s.family) && " · "}
                      {formatCount(s.ukRecords)} UK {s.ukRecords === 1 ? "record" : "records"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        {selected && (
          <section aria-labelledby="records-heading" className="panel">
            <h2 id="records-heading" ref={recordsHeadingRef} tabIndex={-1}>
              UK records of {selected.commonName ? <>{selected.commonName} (<i>{selected.canonicalName}</i>)</> : <i>{selected.canonicalName}</i>}
            </h2>
            <p>
              <a href={speciesUrl(selected.key)} target="_blank" rel="noopener noreferrer">
                Species page on GBIF<span className="sr-only"> (opens in a new tab)</span>
              </a>
            </p>

            <div className="controls">
              <div className="field">
                <label htmlFor="period">Records from</label>
                <select id="period" value={period} onChange={(e) => changePeriod(e.target.value as Period)}>
                  {PERIODS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <div className="view-toggle" role="group" aria-label="Show records as">
                <button type="button" aria-pressed={view === "map"} onClick={() => setView("map")}>
                  Map
                </button>
                <button type="button" aria-pressed={view === "list"} onClick={() => setView("list")}>
                  List
                </button>
              </div>
            </div>

            {records?.status === "loading" && (
              <p className="loading">
                <span className="spinner" aria-hidden="true" /> Loading records…
              </p>
            )}

            {records?.status === "error" && (
              <div role="alert" className="error">
                <p>{records.message}</p>
                <button type="button" onClick={() => void loadRecords(selected, period, 0)}>
                  Try again
                </button>
              </div>
            )}

            {records?.status === "done" && records.records.length === 0 && (
              <div className="empty">
                <p>
                  GBIF has no UK records with map coordinates for this species{period === "any" ? "" : " in this period"}.
                  {period !== "any" && " Try “Any year”."}
                </p>
              </div>
            )}

            {records?.status === "done" && records.records.length > 0 && (
              <>
                <p className="summary">
                  Showing {formatCount(records.records.length)} of {formatCount(records.total)} UK records with map coordinates.
                </p>
                {view === "map" ? (
                  <RecordsMap records={records.records} focusKey={focusKey} label={`Map of UK records of ${speciesLabel(selected)}`} />
                ) : (
                  <RecordsList records={records.records} onShowOnMap={showOnMap} />
                )}
                {moreError && (
                  <div role="alert" className="error">
                    <p>{moreError} The records already shown are still here.</p>
                    <button type="button" onClick={() => void loadRecords(selected, period, loadedRecords.length, loadedRecords)}>
                      Try again
                    </button>
                  </div>
                )}
                {canLoadMore && !moreError && (
                  <button
                    type="button"
                    className="secondary more"
                    disabled={moreLoading}
                    onClick={() => void loadRecords(selected, period, loadedRecords.length, loadedRecords)}
                  >
                    {moreLoading ? "Loading…" : `Load ${PAGE_SIZE} more records`}
                  </button>
                )}
                {capped && records.total > loadedRecords.length && (
                  <p className="hint">
                    This app loads at most {MAX_RECORDS} records.{" "}
                    <a href={ukSearchUrl(selected.key)} target="_blank" rel="noopener noreferrer">
                      See all {formatCount(records.total)} UK records on GBIF<span className="sr-only"> (opens in a new tab)</span>
                    </a>
                  </p>
                )}
              </>
            )}
          </section>
        )}
      </main>

      <footer className="site-footer">
        <div className="wrap">
          <p>
            Occurrence data from <a href="https://www.gbif.org">GBIF.org</a>, the Global Biodiversity Information Facility. Each
            record keeps the licence chosen by its publisher, shown with the record. Map data &copy;{" "}
            <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors.
          </p>
          <p>An independent portfolio project. Not affiliated with GBIF.</p>
        </div>
      </footer>
    </>
  );
}
