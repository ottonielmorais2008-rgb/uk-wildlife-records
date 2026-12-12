// @vitest-environment jsdom
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { createGbifApi } from "../src/lib/gbif";
import { hangingFetch, happyTable, json, mockGbif, occurrencesRobin, recordsPage } from "./helpers";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderApp = (timeoutMs = 2_000) => render(<App api={createGbifApi({ timeoutMs })} />);
const status = () => screen.getByRole("status");

async function search(user: ReturnType<typeof userEvent.setup>, q = "robin") {
  await user.type(screen.getByLabelText("Species name (common or scientific)"), q);
  await user.click(screen.getByRole("button", { name: "Search" }));
}

async function pickRobin(user: ReturnType<typeof userEvent.setup>) {
  await search(user);
  await user.click(await screen.findByRole("button", { name: /Erithacus rubecula/ }));
  await screen.findByText(/UK records with map coordinates\./);
}

describe("search", () => {
  it("shows the not-proof notice and a helpful starting status", () => {
    mockGbif({});
    renderApp();
    expect(screen.getByRole("complementary", { name: "About these records" }).textContent).toMatch(/not proof that the species is there today/);
    expect(status().textContent).toMatch(/common or scientific name/);
  });

  it("asks for at least 2 characters without calling the API", async () => {
    const fetchMock = mockGbif({});
    const user = userEvent.setup();
    renderApp();
    await search(user, "r");
    expect(screen.getByText(/Enter at least 2 characters, for example/)).toBeTruthy();
    expect(screen.getByLabelText("Species name (common or scientific)").getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(screen.getByLabelText("Species name (common or scientific)"));
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("lists matching species ranked by UK records and announces the count", async () => {
    mockGbif(happyTable());
    const user = userEvent.setup();
    renderApp();
    await search(user);
    const list = await screen.findByRole("list", { name: "Matching species" });
    const options = within(list).getAllByRole("button");
    expect(options[0].textContent).toMatch(/Erithacus rubecula/);
    expect(options[0].textContent).toMatch(/1,844,522 UK records/);
    expect(status().textContent).toMatch(new RegExp(`${options.length} species with UK records match “robin”`));
  });

  it("shows an empty state when no species with UK records match", async () => {
    mockGbif({ search: () => json({ results: [] }), match: () => json({ matchType: "NONE" }) });
    const user = userEvent.setup();
    renderApp();
    await search(user, "zzqxq");
    expect(await screen.findByText(/No species with records in the UK match “zzqxq”/)).toBeTruthy();
    expect(status().textContent).toBe("No species with UK records match “zzqxq”.");
  });

  it("shows a network error and retries", async () => {
    let fail = true;
    mockGbif({ ...happyTable(), search: () => (fail ? Promise.reject(new TypeError("Failed to fetch")) : happyTable().search!(new URL("https://api.gbif.org/v1/species/search"))) });
    const user = userEvent.setup();
    renderApp();
    await search(user);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/Could not reach GBIF/);
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("list", { name: "Matching species" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows a timeout message when GBIF does not answer", async () => {
    hangingFetch();
    const user = userEvent.setup();
    renderApp(50);
    await search(user);
    expect((await screen.findByRole("alert")).textContent).toMatch(/did not respond within 0 seconds|did not respond/);
  });

  it("explains an HTTP 429", async () => {
    mockGbif({ ...happyTable(), facet: () => json({}, 429) });
    const user = userEvent.setup();
    renderApp();
    await search(user);
    expect((await screen.findByRole("alert")).textContent).toMatch(/too many requests/);
  });
});

describe("records", () => {
  it("loads UK records for the chosen species and shows them on the map", async () => {
    const fetchMock = mockGbif(happyTable());
    const user = userEvent.setup();
    const { container } = renderApp();
    await pickRobin(user);
    expect(screen.getByRole("heading", { level: 2, name: /UK records of .*Erithacus rubecula/ })).toBeTruthy();
    expect(status().textContent).toMatch(/Showing 20 of 1,843,976 UK records of/);
    expect(screen.getByRole("region", { name: /Map of UK records of/ })).toBeTruthy();
    expect(container.querySelectorAll("path.leaflet-interactive")).toHaveLength(20);
    expect(screen.getByRole("button", { name: "Map" }).getAttribute("aria-pressed")).toBe("true");
    const recordsCall = new URL(fetchMock.mock.calls.at(-1)![0]);
    expect(recordsCall.searchParams.get("taxonKey")).toBe("2492462");
    expect(recordsCall.searchParams.get("country")).toBe("GB");
    expect(screen.getByRole("button", { name: /Erithacus rubecula/ }).getAttribute("aria-pressed")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("heading", { level: 2, name: /UK records of/ }));
  });

  it("offers a list view with date, dataset, record type, licence and a GBIF link for every record", async () => {
    mockGbif(happyTable());
    const user = userEvent.setup();
    renderApp();
    await pickRobin(user);
    await user.click(screen.getByRole("button", { name: "List" }));
    const list = screen.getByRole("list", { name: "Records" });
    const items = within(list).getAllByRole("listitem");
    expect(items).toHaveLength(occurrencesRobin.results.length);
    const first = within(items[0]);
    const r = occurrencesRobin.results[0];
    expect(first.getByRole("heading", { level: 3 }).textContent).toMatch(/\d{1,2} \w+ \d{4}/);
    expect(first.getByRole("link", { name: r.datasetName }).getAttribute("href")).toBe(`https://www.gbif.org/dataset/${r.datasetKey}`);
    expect(first.getByText("Human observation")).toBeTruthy();
    expect(first.getByRole("link", { name: /^CC/ })).toBeTruthy();
    expect(first.getByRole("link", { name: /View record on GBIF/ }).getAttribute("href")).toBe(`https://www.gbif.org/occurrence/${r.key}`);
    expect(screen.queryByRole("region", { name: /Map of UK records/ })).toBeNull();
  });

  it("'Show on map' switches back to the map and opens that record", async () => {
    mockGbif(happyTable());
    const user = userEvent.setup();
    const { container } = renderApp();
    await pickRobin(user);
    await user.click(screen.getByRole("button", { name: "List" }));
    await user.click(screen.getAllByRole("button", { name: /Show on map/ })[1]);
    expect(screen.getByRole("button", { name: "Map" }).getAttribute("aria-pressed")).toBe("true");
    await waitFor(() => expect(container.querySelector(".leaflet-popup-content")?.textContent).toMatch(/View record on GBIF/));
    expect(status().textContent).toBe("Showing the record on the map.");
  });

  it("loads more records, keeps the old ones, and hides the button at the end", async () => {
    const fetchMock = mockGbif({ ...happyTable(), records: (url) => json(recordsPage(Number(url.searchParams.get("offset")), 40)) });
    const user = userEvent.setup();
    renderApp();
    await pickRobin(user);
    expect(status().textContent).toMatch(/Showing 20 of 40/);
    await user.click(screen.getByRole("button", { name: "Load 100 more records" }));
    await waitFor(() => expect(status().textContent).toMatch(/Showing 40 of 40/));
    expect(new URL(fetchMock.mock.calls.at(-1)![0]).searchParams.get("offset")).toBe("20");
    expect(screen.queryByRole("button", { name: /Load 100 more/ })).toBeNull();
  });

  it("keeps the records on screen when loading more fails, then retries", async () => {
    let fail = false;
    mockGbif({
      ...happyTable(),
      records: (url) => (fail ? json({}, 503) : json(recordsPage(Number(url.searchParams.get("offset")), 60))),
    });
    const user = userEvent.setup();
    const { container } = renderApp();
    await pickRobin(user);
    fail = true;
    await user.click(screen.getByRole("button", { name: "Load 100 more records" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/HTTP 503.*still here/);
    expect(container.querySelectorAll("path.leaflet-interactive")).toHaveLength(20);
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(status().textContent).toMatch(/Showing 40 of 60/));
  });

  it("stops at 500 records and links to the full search on GBIF", async () => {
    mockGbif({ ...happyTable(), records: (url) => json(recordsPage(Number(url.searchParams.get("offset")), 5000, 100)) });
    const user = userEvent.setup();
    renderApp();
    await search(user);
    await user.click(await screen.findByRole("button", { name: /Erithacus rubecula/ }));
    await screen.findByText(/Showing 100 of 5,000/, { selector: ".summary" });
    for (let n = 200; n <= 500; n += 100) {
      await user.click(screen.getByRole("button", { name: "Load 100 more records" }));
      await screen.findByText(new RegExp(`Showing ${n} of 5,000`), { selector: ".summary" });
    }
    expect(screen.queryByRole("button", { name: /Load 100 more/ })).toBeNull();
    expect(screen.getByRole("link", { name: /See all 5,000 UK records on GBIF/ }).getAttribute("href")).toContain("taxon_key=2492462");
  });

  it("refetches with a year range when the period changes", async () => {
    const fetchMock = mockGbif(happyTable());
    const user = userEvent.setup();
    renderApp();
    await pickRobin(user);
    await user.selectOptions(screen.getByLabelText("Records from"), "since2020");
    await waitFor(() => expect(new URL(fetchMock.mock.calls.at(-1)![0]).searchParams.get("year")).toBe("2020,*"));
  });

  it("shows an empty state for a species with no mappable UK records", async () => {
    mockGbif({ ...happyTable(), records: () => json({ count: 0, offset: 0, endOfRecords: true, results: [] }) });
    const user = userEvent.setup();
    renderApp();
    await search(user);
    await user.click(await screen.findByRole("button", { name: /Erithacus rubecula/ }));
    expect(await screen.findByText(/GBIF has no UK records with map coordinates for this species/)).toBeTruthy();
    expect(status().textContent).toMatch(/No UK records with map coordinates were found/);
  });

  it("shows a records error with a working Try again", async () => {
    let fail = true;
    mockGbif({ ...happyTable(), records: () => (fail ? Promise.reject(new TypeError("offline")) : json(occurrencesRobin)) });
    const user = userEvent.setup();
    renderApp();
    await search(user);
    await user.click(await screen.findByRole("button", { name: /Erithacus rubecula/ }));
    const alert = await screen.findByRole("alert");
    expect(status().textContent).toBe("Loading records failed.");
    fail = false;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText(/Showing 20 of/, { selector: ".summary" })).toBeTruthy();
  });

  it("cancels in-flight requests when the app unmounts", async () => {
    const fetchMock = hangingFetch();
    const user = userEvent.setup();
    const { unmount } = renderApp(60_000);
    await search(user);
    const signal = fetchMock.mock.calls[0][1]!.signal!;
    expect(signal.aborted).toBe(false);
    unmount();
    expect(signal.aborted).toBe(true);
  });
});
