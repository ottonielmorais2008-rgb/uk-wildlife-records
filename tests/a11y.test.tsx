// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "../src/App";
import { createGbifApi } from "../src/lib/gbif";
import { hangingFetch, happyTable, json, mockGbif, recordsPage, runAxe } from "./helpers";

// axe-core WCAG 2.0 and 2.1 A and AA rules plus best practices, on the rendered DOM in jsdom (real Leaflet map).
// jsdom has no layout or stylesheet, so colour contrast is checked separately against the live site.

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderApp = (timeoutMs = 2_000) => render(<App api={createGbifApi({ timeoutMs })} />);

async function search(user: ReturnType<typeof userEvent.setup>, q = "robin") {
  await user.type(screen.getByLabelText("Species name (common or scientific)"), q);
  await user.click(screen.getByRole("button", { name: "Search" }));
}

async function pickRobin(user: ReturnType<typeof userEvent.setup>) {
  await search(user);
  await user.click(await screen.findByRole("button", { name: /Erithacus rubecula/ }));
  await screen.findByText(/UK records with map coordinates\./);
}

describe("accessibility (axe-core)", () => {
  it("start page", async () => {
    mockGbif({});
    const { container } = renderApp();
    expect(await runAxe(container)).toEqual([]);
  });

  it("validation message", async () => {
    mockGbif({});
    const user = userEvent.setup();
    const { container } = renderApp();
    await search(user, "x");
    expect(await runAxe(container)).toEqual([]);
  });

  it("searching (loading)", async () => {
    hangingFetch();
    const user = userEvent.setup();
    const { container } = renderApp(60_000);
    await search(user);
    expect(await runAxe(container)).toEqual([]);
  });

  it("matching species", async () => {
    mockGbif(happyTable());
    const user = userEvent.setup();
    const { container } = renderApp();
    await search(user);
    await screen.findByRole("list", { name: "Matching species" });
    expect(await runAxe(container)).toEqual([]);
  });

  it("no matching species", async () => {
    mockGbif({ search: () => json({ results: [] }), match: () => json({ matchType: "NONE" }) });
    const user = userEvent.setup();
    const { container } = renderApp();
    await search(user, "zzqxq");
    await screen.findByText(/No species with records in the UK/);
    expect(await runAxe(container)).toEqual([]);
  });

  it("search error", async () => {
    mockGbif({ ...happyTable(), search: () => json({}, 503) });
    const user = userEvent.setup();
    const { container } = renderApp();
    await search(user);
    await screen.findByRole("alert");
    expect(await runAxe(container)).toEqual([]);
  });

  it("records on the map with load more", async () => {
    mockGbif({ ...happyTable(), records: (url) => json(recordsPage(Number(url.searchParams.get("offset")), 300)) });
    const user = userEvent.setup();
    const { container } = renderApp();
    await pickRobin(user);
    await screen.findByRole("button", { name: "Load 100 more records" });
    expect(await runAxe(container)).toEqual([]);
  });

  it("records in the list view", async () => {
    mockGbif(happyTable());
    const user = userEvent.setup();
    const { container } = renderApp();
    await pickRobin(user);
    await user.click(screen.getByRole("button", { name: "List" }));
    expect(await runAxe(container)).toEqual([]);
  });

  it("a record popup open on the map", async () => {
    mockGbif(happyTable());
    const user = userEvent.setup();
    const { container } = renderApp();
    await pickRobin(user);
    await user.click(screen.getByRole("button", { name: "List" }));
    await user.click(screen.getAllByRole("button", { name: /Show on map/ })[0]);
    expect(await runAxe(container)).toEqual([]);
  });

  it("no records for the species", async () => {
    mockGbif({ ...happyTable(), records: () => json({ count: 0, offset: 0, endOfRecords: true, results: [] }) });
    const user = userEvent.setup();
    const { container } = renderApp();
    await search(user);
    await user.click(await screen.findByRole("button", { name: /Erithacus rubecula/ }));
    await screen.findByText(/GBIF has no UK records/);
    expect(await runAxe(container)).toEqual([]);
  });

  it("records error", async () => {
    mockGbif({ ...happyTable(), records: () => Promise.reject(new TypeError("offline")) });
    const user = userEvent.setup();
    const { container } = renderApp();
    await search(user);
    await user.click(await screen.findByRole("button", { name: /Erithacus rubecula/ }));
    await screen.findByRole("alert");
    expect(await runAxe(container)).toEqual([]);
  });

  it("load more failed, old records kept", async () => {
    let fail = false;
    mockGbif({ ...happyTable(), records: (url) => (fail ? json({}, 500) : json(recordsPage(Number(url.searchParams.get("offset")), 300))) });
    const user = userEvent.setup();
    const { container } = renderApp();
    await pickRobin(user);
    fail = true;
    await user.click(screen.getByRole("button", { name: "Load 100 more records" }));
    await screen.findByRole("alert");
    expect(await runAxe(container)).toEqual([]);
  });
});

describe("keyboard", () => {
  it("search, choose a species and switch views with the keyboard only", async () => {
    mockGbif(happyTable());
    const user = userEvent.setup();
    renderApp();
    await user.tab();
    expect(document.activeElement?.textContent).toBe("Skip to content");
    await user.tab();
    expect(document.activeElement).toBe(screen.getByLabelText("Species name (common or scientific)"));
    await user.keyboard("robin{Enter}");
    await screen.findByRole("list", { name: "Matching species" });
    await user.tab();
    await user.tab();
    expect(document.activeElement?.textContent).toMatch(/Erithacus rubecula/);
    await user.keyboard("{Enter}");
    await screen.findByText(/UK records with map coordinates\./);
    screen.getByRole("button", { name: "List" }).focus();
    await user.keyboard(" ");
    expect(screen.getByRole("list", { name: "Records" })).toBeTruthy();
  });
});
