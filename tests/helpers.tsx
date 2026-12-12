import axe from "axe-core";
import { vi } from "vitest";
import { API_BASE } from "../src/lib/gbif";
import facetRobin from "./fixtures/facet-robin.json";
import matchErithacus from "./fixtures/match-erithacus.json";
import occurrencesRobin from "./fixtures/occurrences-robin.json";
import searchRobin from "./fixtures/species-search-robin.json";

export { facetRobin, matchErithacus, occurrencesRobin, searchRobin };

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

export async function runAxe(container: HTMLElement) {
  const results = await axe.run(container, {
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "best-practice"] },
  });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(" | ")})`);
}

export type Handler = (url: URL) => Response | Promise<Response>;

/** Route fetch by GBIF endpoint. A request with no handler fails the test loudly. */
export type Route = "search" | "match" | "text" | "facet" | "records" | "species" | "vernacular";

export function mockGbif(table: Partial<Record<Route, Handler>>) {
  const fetchMock = vi.fn(async (input: string) => {
    const url = new URL(String(input));
    if (!String(input).startsWith(API_BASE)) throw new Error(`Unexpected request: ${input}`);
    const path = url.pathname.replace(/^\/v1/, "");
    const route: Route | undefined =
      path === "/species/search"
        ? "search"
        : path === "/species/match"
          ? "match"
          : /^\/species\/\d+\/vernacularNames$/.test(path)
            ? "vernacular"
            : /^\/species\/\d+$/.test(path)
              ? "species"
              : path === "/occurrence/search"
                ? url.searchParams.has("q")
                  ? "text"
                  : url.searchParams.has("facet")
                    ? "facet"
                    : "records"
                : undefined;
    const handler = route ? table[route] : undefined;
    if (!handler) throw new Error(`Unexpected request: ${input}`);
    return handler(url);
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Records fixture shaped as a given page of a larger result. */
export function recordsPage(offset: number, count = 250, size = occurrencesRobin.results.length) {
  return {
    ...occurrencesRobin,
    offset,
    count,
    endOfRecords: offset + size >= count,
    results: Array.from({ length: size }, (_, i) => {
      const r = occurrencesRobin.results[i % occurrencesRobin.results.length];
      return { ...r, key: r.key + offset * 1000 + i };
    }),
  };
}

export const happyTable = (): Partial<Record<Route, Handler>> => ({
  search: () => json(searchRobin),
  match: () => json({ matchType: "NONE", synonym: false }),
  text: () => json({ count: 0, results: [], facets: [] }),
  facet: () => json(facetRobin),
  records: () => json(occurrencesRobin),
});

export function hangingFetch() {
  const fetchMock = vi.fn(
    (_input: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      }),
  );
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}
