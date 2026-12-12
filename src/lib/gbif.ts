import { ApiError } from "./errors";
import { DEFAULT_TIMEOUT_MS, getJson } from "./http";

export const API_BASE = "https://api.gbif.org/v1";
/** The GBIF Backbone Taxonomy, so that every candidate is a species GBIF indexes occurrences against. */
export const BACKBONE_DATASET = "d7dddbf4-2cf0-4f39-9b2a-bb099caae36c";
/** Records fetched per request. GBIF allows up to 300; 100 keeps responses small and the map readable. */
export const PAGE_SIZE = 100;
/** The most records the app will load for one species. Beyond this, it links to GBIF. */
export const MAX_RECORDS = 500;
/** How many common-name matches to consider before ranking them by UK records. */
export const NAME_CANDIDATES = 50;
/** How many extra species to take from a full-text search of UK records (catches names the common-name search ranks low). */
export const TEXT_CANDIDATES = 5;
/** How many species to offer after ranking. */
export const MAX_SPECIES = 8;

export type Period = "any" | "since2020" | "since2010";

export const PERIODS: { value: Period; label: string; from?: number }[] = [
  { value: "any", label: "Any year" },
  { value: "since2010", label: "2010 onwards", from: 2010 },
  { value: "since2020", label: "2020 onwards", from: 2020 },
];

export interface SpeciesCandidate {
  key: number;
  scientificName: string;
  canonicalName: string;
  commonName?: string;
  kingdom?: string;
  className?: string;
  family?: string;
  /** Number of GBIF occurrence records for this species with country = GB. */
  ukRecords: number;
}

export interface WildlifeRecord {
  key: number;
  eventDate?: string;
  datasetKey?: string;
  datasetName?: string;
  basisOfRecord?: string;
  license?: string;
  latitude: number;
  longitude: number;
  uncertaintyMetres?: number;
  region?: string;
  locality?: string;
  recordedBy?: string;
}

export interface RecordsPage {
  /** Total matching records on GBIF, not just this page. */
  total: number;
  offset: number;
  endOfRecords: boolean;
  records: WildlifeRecord[];
  /** Items in the response that were skipped because they were malformed. */
  skipped: number;
}

export interface GbifApi {
  timeoutMs: number;
  searchSpecies(query: string, signal?: AbortSignal): Promise<SpeciesCandidate[]>;
  fetchRecords(speciesKey: number, options: { offset?: number; period?: Period }, signal?: AbortSignal): Promise<RecordsPage>;
}

type Json = Record<string, unknown>;

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : undefined);
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);

const UKSI = "United Kingdom Species Inventory";

/**
 * Choose an English common name. The UK Species Inventory's preferred name wins, then any UK Species Inventory name,
 * then the first name that contains the search text, then the first English name.
 * With requireMatch, returns undefined unless at least one English name contains the search text.
 */
export function pickCommonName(names: unknown, query: string, requireMatch = false): string | undefined {
  const english = (Array.isArray(names) ? names : []).flatMap((entry) => {
    if (!isObject(entry) || entry.language !== "eng") return [];
    const name = str(entry.vernacularName);
    return name ? [{ name, source: str(entry.source) ?? "", preferred: entry.preferred === true }] : [];
  });
  const q = query.trim().toLowerCase();
  const matching = english.filter((n) => q !== "" && n.name.toLowerCase().includes(q));
  if (requireMatch && matching.length === 0) return undefined;
  const uk = english.filter((n) => n.source.startsWith(UKSI));
  return (uk.find((n) => n.preferred) ?? uk[0] ?? matching[0] ?? english[0])?.name;
}

export function speciesSearchUrl(query: string) {
  const params = new URLSearchParams({
    q: query,
    qField: "VERNACULAR",
    datasetKey: BACKBONE_DATASET,
    rank: "SPECIES",
    status: "ACCEPTED",
    limit: String(NAME_CANDIDATES),
  });
  return `${API_BASE}/species/search?${params}`;
}

export function speciesMatchUrl(query: string) {
  return `${API_BASE}/species/match?${new URLSearchParams({ name: query })}`;
}

export function ukTextSearchUrl(query: string) {
  const params = new URLSearchParams({ country: "GB", q: query, limit: "0", facet: "speciesKey", "speciesKey.facetLimit": String(TEXT_CANDIDATES) });
  return `${API_BASE}/occurrence/search?${params}`;
}

export const speciesDetailUrl = (key: number) => `${API_BASE}/species/${key}`;
export const vernacularNamesUrl = (key: number) => `${API_BASE}/species/${key}/vernacularNames?limit=200`;

export function ukCountsUrl(keys: number[]) {
  const params = new URLSearchParams({ country: "GB", limit: "0", facet: "speciesKey", "speciesKey.facetLimit": String(keys.length) });
  for (const key of keys) params.append("taxonKey", String(key));
  return `${API_BASE}/occurrence/search?${params}`;
}

export function recordsUrl(speciesKey: number, offset = 0, period: Period = "any") {
  const params = new URLSearchParams({
    taxonKey: String(speciesKey),
    country: "GB",
    hasCoordinate: "true",
    hasGeospatialIssue: "false",
    occurrenceStatus: "PRESENT",
    limit: String(PAGE_SIZE),
    offset: String(offset),
  });
  const from = PERIODS.find((p) => p.value === period)?.from;
  if (from) params.set("year", `${from},*`);
  return `${API_BASE}/occurrence/search?${params}`;
}

/** Turn a common-name search result into candidates. Malformed items are skipped. */
export function parseNameResults(data: unknown, query = ""): Omit<SpeciesCandidate, "ukRecords">[] {
  if (!isObject(data) || !Array.isArray(data.results)) throw new ApiError("parse", "Unexpected species search response.");
  return data.results.flatMap((item) => {
    if (!isObject(item)) return [];
    const key = num(item.key);
    const scientificName = str(item.scientificName);
    if (key === undefined || !scientificName) return [];
    return [{
      key,
      scientificName,
      canonicalName: str(item.canonicalName) ?? scientificName,
      commonName: pickCommonName(item.vernacularNames, query),
      kingdom: str(item.kingdom),
      className: str(item.class),
      family: str(item.family),
    }];
  });
}

/** A scientific-name match, resolved to its accepted species. Returns undefined for no match or a rank above species. */
export function parseMatch(data: unknown): Omit<SpeciesCandidate, "ukRecords"> | undefined {
  if (!isObject(data)) throw new ApiError("parse", "Unexpected species match response.");
  if (data.matchType === "NONE" || data.matchType === undefined) return undefined;
  const key = num(data.speciesKey);
  if (key === undefined) return undefined;
  const isSpecies = data.rank === "SPECIES" && data.synonym !== true;
  const species = str(data.species);
  const scientificName = isSpecies ? str(data.scientificName) ?? species : species;
  if (!scientificName) return undefined;
  return {
    key,
    scientificName,
    canonicalName: (isSpecies ? str(data.canonicalName) : undefined) ?? species ?? scientificName,
    kingdom: str(data.kingdom),
    className: str(data.class),
    family: str(data.family),
  };
}

/** One accepted species from /species/{key}; undefined for anything else. */
export function parseSpeciesDetail(data: unknown): Omit<SpeciesCandidate, "ukRecords" | "commonName"> | undefined {
  if (!isObject(data)) throw new ApiError("parse", "Unexpected species response.");
  const key = num(data.key);
  const scientificName = str(data.scientificName);
  if (key === undefined || !scientificName || data.rank !== "SPECIES" || data.taxonomicStatus !== "ACCEPTED") return undefined;
  return {
    key,
    scientificName,
    canonicalName: str(data.canonicalName) ?? scientificName,
    kingdom: str(data.kingdom),
    className: str(data.class),
    family: str(data.family),
  };
}

export function parseUkCounts(data: unknown): Map<number, number> {
  if (!isObject(data) || !Array.isArray(data.facets)) throw new ApiError("parse", "Unexpected occurrence facet response.");
  const counts = new Map<number, number>();
  for (const facet of data.facets) {
    if (!isObject(facet) || !Array.isArray(facet.counts)) continue;
    for (const entry of facet.counts) {
      if (!isObject(entry)) continue;
      const key = Number(entry.name);
      const count = num(entry.count);
      if (Number.isInteger(key) && count !== undefined) counts.set(key, count);
    }
  }
  return counts;
}

export function parseRecords(data: unknown): RecordsPage {
  if (!isObject(data) || !Array.isArray(data.results)) throw new ApiError("parse", "Unexpected occurrence search response.");
  let skipped = 0;
  const records: WildlifeRecord[] = [];
  for (const item of data.results) {
    const key = isObject(item) ? num(item.key) : undefined;
    const latitude = isObject(item) ? num(item.decimalLatitude) : undefined;
    const longitude = isObject(item) ? num(item.decimalLongitude) : undefined;
    if (!isObject(item) || key === undefined || latitude === undefined || longitude === undefined || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) {
      skipped += 1;
      continue;
    }
    records.push({
      key,
      eventDate: str(item.eventDate),
      datasetKey: str(item.datasetKey),
      datasetName: str(item.datasetName),
      basisOfRecord: str(item.basisOfRecord),
      license: str(item.license),
      latitude,
      longitude,
      uncertaintyMetres: num(item.coordinateUncertaintyInMeters),
      region: str(item.stateProvince),
      locality: str(item.locality),
      recordedBy: str(item.recordedBy),
    });
  }
  return {
    total: num(data.count) ?? records.length,
    offset: num(data.offset) ?? 0,
    endOfRecords: data.endOfRecords === true,
    records,
    skipped,
  };
}

function optionalCounts(data: unknown): Map<number, number> | undefined {
  try {
    return parseUkCounts(data);
  } catch {
    return undefined;
  }
}

export function createGbifApi({ timeoutMs = DEFAULT_TIMEOUT_MS }: { timeoutMs?: number } = {}): GbifApi {
  const get = (url: string, signal?: AbortSignal) => getJson(url, { signal, timeoutMs });

  /** Best effort: a failed optional request is ignored, but a cancellation still stops everything. */
  const optional = async <T,>(work: () => Promise<T>): Promise<T | undefined> => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof ApiError && error.kind === "aborted") throw error;
      return undefined;
    }
  };

  /** A species found only by full-text search is kept if one of its English names contains the search text. */
  const verifyTextCandidate = (key: number, query: string, signal?: AbortSignal) =>
    optional(async () => {
      const [detail, names] = await Promise.all([get(speciesDetailUrl(key), signal), get(vernacularNamesUrl(key), signal)]);
      const species = parseSpeciesDetail(detail);
      const commonName = isObject(names) ? pickCommonName(names.results, query, true) : undefined;
      return species && commonName ? { ...species, commonName } : undefined;
    });

  return {
    timeoutMs,

    /**
     * Search by common name (GBIF backbone vernacular names) and by scientific name (species match) together,
     * plus a full-text search of UK records for names the common-name search ranks low (such as "hedgehog").
     * Then rank the candidates by how many UK records each has, so a search for "robin" puts the European robin first.
     * Species with no UK records are left out.
     */
    async searchSpecies(query, signal) {
      const q = query.trim();
      const [byName, byMatch, byText] = await Promise.all([
        get(speciesSearchUrl(q), signal),
        get(speciesMatchUrl(q), signal),
        optional(() => get(ukTextSearchUrl(q), signal)),
      ]);
      const candidates = new Map<number, Omit<SpeciesCandidate, "ukRecords">>();
      const match = parseMatch(byMatch);
      if (match) candidates.set(match.key, match);
      for (const candidate of parseNameResults(byName, q)) {
        const existing = candidates.get(candidate.key);
        if (!existing) candidates.set(candidate.key, candidate);
        else if (!existing.commonName && candidate.commonName) existing.commonName = candidate.commonName;
      }
      if (match && !match.commonName) {
        const names = await optional(() => get(vernacularNamesUrl(match.key), signal));
        if (isObject(names)) match.commonName = pickCommonName(names.results, "");
      }
      const textKeys = byText ? [...(optionalCounts(byText)?.keys() ?? [])].filter((key) => !candidates.has(key)) : [];
      const extras = await Promise.all(textKeys.slice(0, TEXT_CANDIDATES).map((key) => verifyTextCandidate(key, q, signal)));
      for (const extra of extras) if (extra) candidates.set(extra.key, extra);
      if (candidates.size === 0) return [];
      const counts = parseUkCounts(await get(ukCountsUrl([...candidates.keys()]), signal));
      return [...candidates.values()]
        .map((c) => ({ ...c, ukRecords: counts.get(c.key) ?? 0 }))
        .filter((c) => c.ukRecords > 0)
        .sort((a, b) => b.ukRecords - a.ukRecords)
        .slice(0, MAX_SPECIES);
    },

    async fetchRecords(speciesKey, { offset = 0, period = "any" }, signal) {
      return parseRecords(await get(recordsUrl(speciesKey, offset, period), signal));
    },
  };
}
