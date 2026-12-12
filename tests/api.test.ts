import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, describeError } from "../src/lib/errors";
import {
  API_BASE,
  BACKBONE_DATASET,
  createGbifApi,
  parseMatch,
  parseSpeciesDetail,
  pickCommonName,
  ukTextSearchUrl,
  parseRecords,
  parseUkCounts,
  recordsUrl,
  speciesSearchUrl,
  ukCountsUrl,
} from "../src/lib/gbif";
import { getJson } from "../src/lib/http";
import { facetRobin, hangingFetch, happyTable, json, matchErithacus, mockGbif, occurrencesRobin, searchRobin } from "./helpers";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function failure(promise: Promise<unknown>): Promise<ApiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(ApiError);
    return error as ApiError;
  }
  throw new Error("Expected a failure");
}

describe("getJson", () => {
  it("returns parsed JSON", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json({ ok: 1 })));
    await expect(getJson("https://example.test")).resolves.toEqual({ ok: 1 });
  });

  it.each([404, 429, 500, 503])("maps HTTP %i to an http error with the status", async (status) => {
    vi.stubGlobal("fetch", vi.fn(async () => json({}, status)));
    const error = await failure(getJson("https://example.test"));
    expect(error.kind).toBe("http");
    expect(error.status).toBe(status);
  });

  it("maps a network failure", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Promise.reject(new TypeError("Failed to fetch"))));
    expect((await failure(getJson("https://example.test"))).kind).toBe("network");
  });

  it("maps unreadable JSON to a parse error", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("<html>", { status: 200 })));
    expect((await failure(getJson("https://example.test"))).kind).toBe("parse");
  });

  it("times out a request that never answers", async () => {
    vi.useFakeTimers();
    hangingFetch();
    const pending = failure(getJson("https://example.test", { timeoutMs: 15_000 }));
    await vi.advanceTimersByTimeAsync(15_000);
    const error = await pending;
    expect(error.kind).toBe("timeout");
    expect(error.message).toContain("15 seconds");
  });

  it("reports a caller abort as aborted, including an already-aborted signal", async () => {
    hangingFetch();
    const controller = new AbortController();
    const pending = failure(getJson("https://example.test", { signal: controller.signal }));
    controller.abort();
    expect((await pending).kind).toBe("aborted");
    expect((await failure(getJson("https://example.test", { signal: controller.signal }))).kind).toBe("aborted");
  });
});

describe("describeError", () => {
  it("gives a plain-English message for each failure", () => {
    expect(describeError(new ApiError("network", "x"), 15_000)).toMatch(/Could not reach GBIF/);
    expect(describeError(new ApiError("timeout", "x"), 15_000)).toMatch(/within 15 seconds/);
    expect(describeError(new ApiError("http", "x", 429), 15_000)).toMatch(/too many requests/);
    expect(describeError(new ApiError("http", "x", 503), 15_000)).toMatch(/HTTP 503/);
    expect(describeError(new ApiError("http", "x", 400), 15_000)).toMatch(/HTTP 400/);
    expect(describeError(new ApiError("parse", "x"), 15_000)).toMatch(/could not be read/);
    expect(describeError(new Error("boom"), 15_000)).toMatch(/Something went wrong/);
  });
});

describe("URLs", () => {
  it("searches common names in the GBIF backbone, accepted species only", () => {
    const url = new URL(speciesSearchUrl("red squirrel"));
    expect(url.origin + url.pathname).toBe(`${API_BASE}/species/search`);
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      q: "red squirrel",
      qField: "VERNACULAR",
      datasetKey: BACKBONE_DATASET,
      rank: "SPECIES",
      status: "ACCEPTED",
      limit: "50",
    });
  });

  it("counts UK records for many species in one facet request", () => {
    const url = new URL(ukCountsUrl([1, 2, 3]));
    expect(url.searchParams.get("country")).toBe("GB");
    expect(url.searchParams.get("limit")).toBe("0");
    expect(url.searchParams.get("facet")).toBe("speciesKey");
    expect(url.searchParams.get("speciesKey.facetLimit")).toBe("3");
    expect(url.searchParams.getAll("taxonKey")).toEqual(["1", "2", "3"]);
  });

  it("asks only for UK records with usable coordinates, 100 at a time", () => {
    const url = new URL(recordsUrl(2492462, 200));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      taxonKey: "2492462",
      country: "GB",
      hasCoordinate: "true",
      hasGeospatialIssue: "false",
      occurrenceStatus: "PRESENT",
      limit: "100",
      offset: "200",
    });
  });

  it("adds an open-ended year range for a period", () => {
    expect(new URL(recordsUrl(1, 0, "since2020")).searchParams.get("year")).toBe("2020,*");
    expect(new URL(recordsUrl(1, 0, "since2010")).searchParams.get("year")).toBe("2010,*");
    expect(new URL(recordsUrl(1, 0, "any")).searchParams.has("year")).toBe(false);
  });
});

describe("parsing", () => {
  it("parses real occurrence records", () => {
    const page = parseRecords(occurrencesRobin);
    expect(page.total).toBe(occurrencesRobin.count);
    expect(page.records).toHaveLength(occurrencesRobin.results.length);
    expect(page.skipped).toBe(0);
    const first = page.records[0];
    expect(first.datasetName).toBe("iNaturalist research-grade observations");
    expect(first.basisOfRecord).toBe("HUMAN_OBSERVATION");
    expect(first.license).toMatch(/creativecommons/);
    expect(typeof first.latitude).toBe("number");
  });

  it("skips malformed items instead of crashing", () => {
    const page = parseRecords({
      count: 4,
      offset: 0,
      endOfRecords: true,
      results: [null, { key: 1 }, { key: 2, decimalLatitude: 95, decimalLongitude: 0 }, { key: 3, decimalLatitude: 51.5, decimalLongitude: -0.1 }],
    });
    expect(page.records.map((r) => r.key)).toEqual([3]);
    expect(page.skipped).toBe(3);
    expect(page.records[0].datasetName).toBeUndefined();
  });

  it("rejects a response without a results list", () => {
    expect(() => parseRecords({ count: 3 })).toThrow(ApiError);
    expect(() => parseRecords("nope")).toThrow(ApiError);
  });

  it("parses facet counts", () => {
    const counts = parseUkCounts(facetRobin);
    expect(counts.get(2492462)).toBeGreaterThan(1_000_000);
    expect(() => parseUkCounts({})).toThrow(ApiError);
  });

  it("resolves a scientific-name match to its species", () => {
    expect(parseMatch(matchErithacus)).toMatchObject({ key: 2492462, canonicalName: "Erithacus rubecula" });
    expect(parseMatch({ matchType: "NONE" })).toBeUndefined();
    expect(parseMatch({ matchType: "EXACT", rank: "GENUS", usageKey: 5 })).toBeUndefined();
    expect(
      parseMatch({ matchType: "EXACT", rank: "SPECIES", synonym: true, usageKey: 9, speciesKey: 2492462, scientificName: "Motacilla rubecula L.", species: "Erithacus rubecula" }),
    ).toMatchObject({ key: 2492462, scientificName: "Erithacus rubecula", canonicalName: "Erithacus rubecula" });
  });
});

describe("searchSpecies", () => {
  it("ranks common-name matches by UK records and drops species with none", async () => {
    const fetchMock = mockGbif(happyTable());
    const results = await createGbifApi().searchSpecies("  robin ");
    expect(results[0]).toMatchObject({ key: 2492462, canonicalName: "Erithacus rubecula" });
    expect(results[0].commonName).toBeTruthy();
    for (let i = 1; i < results.length; i++) expect(results[i - 1].ukRecords).toBeGreaterThanOrEqual(results[i].ukRecords);
    expect(results.every((r) => r.ukRecords > 0)).toBe(true);
    expect(results.length).toBeLessThanOrEqual(8);
    const facetCall = fetchMock.mock.calls.map((c) => new URL(c[0])).find((u) => u.searchParams.has("facet") && !u.searchParams.has("q"))!;
    expect(facetCall.searchParams.getAll("taxonKey")).toHaveLength(searchRobin.results.length);
    expect(new URL(fetchMock.mock.calls[0][0]).searchParams.get("q")).toBe("robin");
  });

  it("finds a species by scientific name and borrows its common name from the name search", async () => {
    mockGbif({ ...happyTable(), match: () => json(matchErithacus) });
    const results = await createGbifApi().searchSpecies("Erithacus rubecula");
    expect(results.filter((r) => r.key === 2492462)).toHaveLength(1);
    expect(results[0].commonName).toBeTruthy();
  });

  it("looks up a common name for a scientific match the name search did not return", async () => {
    mockGbif({
      ...happyTable(),
      search: () => json({ results: [] }),
      match: () => json(matchErithacus),
      vernacular: () => json({ results: [{ vernacularName: "Rouge-gorge", language: "fra" }, { vernacularName: "Robin", language: "eng", source: "United Kingdom Species Inventory (UKSI)", preferred: true }] }),
    });
    const results = await createGbifApi().searchSpecies("Erithacus rubecula");
    expect(results).toEqual([expect.objectContaining({ key: 2492462, commonName: "Robin" })]);
  });

  it("still returns a scientific match if its common names fail to load", async () => {
    mockGbif({ ...happyTable(), search: () => json({ results: [] }), match: () => json(matchErithacus), vernacular: () => json({}, 500) });
    const results = await createGbifApi().searchSpecies("Erithacus rubecula");
    expect(results.map((r) => [r.key, r.commonName])).toEqual([[2492462, undefined]]);
  });

  it("returns an empty list without a facet request when nothing matches", async () => {
    const fetchMock = mockGbif({ search: () => json({ results: [] }), match: () => json({ matchType: "NONE" }), text: () => json({ facets: [] }) });
    await expect(createGbifApi().searchSpecies("zzqxq")).resolves.toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("returns an empty list when no candidate has UK records", async () => {
    mockGbif({ ...happyTable(), facet: () => json({ count: 0, results: [], facets: [] }) });
    await expect(createGbifApi().searchSpecies("robin")).resolves.toEqual([]);
  });

  it("fails if a request fails", async () => {
    mockGbif({ ...happyTable(), search: () => json({}, 503) });
    const error = await failure(createGbifApi().searchSpecies("robin"));
    expect(error.status).toBe(503);
  });
});

describe("full-text candidates (names the common-name search ranks low)", () => {
  const hedgehog = { key: 5219616, scientificName: "Erinaceus europaeus Linnaeus, 1758", canonicalName: "Erinaceus europaeus", rank: "SPECIES", taxonomicStatus: "ACCEPTED", class: "Mammalia", family: "Erinaceidae" };
  const hedgehogNames = {
    results: [
      { vernacularName: "Brown-breasted Hedgehog", language: "eng", source: "Catalogue of Life" },
      { vernacularName: "Hérisson d'Europe", language: "fra", source: "TAXREF" },
      { vernacularName: "West European Hedgehog", language: "eng", source: "United Kingdom Species Inventory (UKSI)", preferred: true },
    ],
  };
  const dogfish = { key: 2418684, scientificName: "Scyliorhinus canicula (Linnaeus, 1758)", canonicalName: "Scyliorhinus canicula", rank: "SPECIES", taxonomicStatus: "ACCEPTED" };
  const textFacet = { count: 9, results: [], facets: [{ field: "SPECIES_KEY", counts: [{ name: "5219616", count: 317245 }, { name: "2418684", count: 25945 }] }] };

  it("adds a species found in UK records when one of its English names contains the search text", async () => {
    const fetchMock = mockGbif({
      search: () => json({ results: [] }),
      match: () => json({ matchType: "NONE" }),
      text: () => json(textFacet),
      species: (url) => json(url.pathname.endsWith("5219616") ? hedgehog : dogfish),
      vernacular: (url) => json(url.pathname.includes("5219616") ? hedgehogNames : { results: [{ vernacularName: "Small-spotted Catshark", language: "eng" }] }),
      facet: () => json({ facets: [{ counts: [{ name: "5219616", count: 330279 }] }] }),
    });
    const results = await createGbifApi().searchSpecies("hedgehog");
    expect(results).toEqual([expect.objectContaining({ key: 5219616, commonName: "West European Hedgehog", ukRecords: 330279 })]);
    const facet = fetchMock.mock.calls.map((c) => new URL(c[0])).find((u) => u.searchParams.has("facet") && !u.searchParams.has("q"))!;
    expect(facet.searchParams.getAll("taxonKey")).toEqual(["5219616"]);
  });

  it("ignores a failed full-text search", async () => {
    mockGbif({ ...happyTable(), text: () => json({}, 500) });
    const results = await createGbifApi().searchSpecies("robin");
    expect(results[0].key).toBe(2492462);
  });

  it("ignores a candidate whose details fail to load", async () => {
    mockGbif({ ...happyTable(), text: () => json(textFacet), species: () => json({}, 503), vernacular: () => json(hedgehogNames) });
    const results = await createGbifApi().searchSpecies("robin");
    expect(results.some((r) => r.key === 5219616)).toBe(false);
  });

  it("builds the full-text URL for UK records", () => {
    const url = new URL(ukTextSearchUrl("hedgehog"));
    expect(Object.fromEntries(url.searchParams)).toEqual({ country: "GB", q: "hedgehog", limit: "0", facet: "speciesKey", "speciesKey.facetLimit": "5" });
  });

  it("accepts only accepted species from /species/{key}", () => {
    expect(parseSpeciesDetail(hedgehog)).toMatchObject({ key: 5219616, canonicalName: "Erinaceus europaeus" });
    expect(parseSpeciesDetail({ ...hedgehog, rank: "GENUS" })).toBeUndefined();
    expect(parseSpeciesDetail({ ...hedgehog, taxonomicStatus: "SYNONYM" })).toBeUndefined();
    expect(() => parseSpeciesDetail(null)).toThrow(ApiError);
  });

  it("picks a common name", () => {
    expect(pickCommonName(hedgehogNames.results, "hedgehog")).toBe("West European Hedgehog");
    expect(pickCommonName([{ vernacularName: "Robin's Pygmy Moray", language: "eng" }, { vernacularName: "European Robin", language: "eng" }], "european robin")).toBe("European Robin");
    expect(pickCommonName([{ vernacularName: "Rouge-gorge", language: "fra" }, { vernacularName: "Robin", language: "eng" }], "zzz")).toBe("Robin");
    expect(pickCommonName([{ vernacularName: "Catshark", language: "eng" }], "otter", true)).toBeUndefined();
    expect(pickCommonName(undefined, "x")).toBeUndefined();
  });
});

describe("fetchRecords", () => {
  it("passes the offset and period and returns the page", async () => {
    const fetchMock = mockGbif({ records: () => json(occurrencesRobin) });
    const page = await createGbifApi().fetchRecords(2492462, { offset: 100, period: "since2020" });
    const url = new URL(fetchMock.mock.calls[0][0]);
    expect(url.searchParams.get("offset")).toBe("100");
    expect(url.searchParams.get("year")).toBe("2020,*");
    expect(page.records.length).toBe(occurrencesRobin.results.length);
  });
});
