// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { RecordsMap } from "../src/components/RecordsMap";
import { parseRecords } from "../src/lib/gbif";
import { occurrencesRobin, runAxe } from "./helpers";

afterEach(cleanup);

const records = parseRecords(occurrencesRobin).records;

describe("RecordsMap (real Leaflet in jsdom)", () => {
  it("draws one circle per record with OpenStreetMap attribution", () => {
    const { container } = render(<RecordsMap records={records} label="Map of UK records of Robin" />);
    expect(screen.getByRole("region", { name: "Map of UK records of Robin" })).toBeTruthy();
    expect(container.querySelectorAll("path.leaflet-interactive")).toHaveLength(records.length);
    const attribution = container.querySelector(".leaflet-control-attribution")!;
    expect(attribution.textContent).toContain("OpenStreetMap");
    expect(attribution.querySelector("a[href='https://www.openstreetmap.org/copyright']")).toBeTruthy();
  });

  it("replaces the circles when the records change", () => {
    const { container, rerender } = render(<RecordsMap records={records} label="Map" />);
    rerender(<RecordsMap records={records.slice(0, 3)} label="Map" />);
    expect(container.querySelectorAll("path.leaflet-interactive")).toHaveLength(3);
    rerender(<RecordsMap records={[]} label="Map" />);
    expect(container.querySelectorAll("path.leaflet-interactive")).toHaveLength(0);
  });

  it("opens the popup of a focused record, with text content only", () => {
    const hostile = { ...records[0], datasetName: "<img src=x onerror=alert(1)>" };
    const { container } = render(<RecordsMap records={[hostile, ...records.slice(1)]} focusKey={hostile.key} label="Map" />);
    const popup = container.querySelector(".leaflet-popup-content")!;
    expect(popup.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(popup.querySelector("img")).toBeNull();
    expect(popup.querySelector("a")!.getAttribute("href")).toBe(`https://www.gbif.org/occurrence/${hostile.key}`);
  });

  it("has no axe violations", async () => {
    const { container } = render(<RecordsMap records={records} label="Map of records" />);
    expect(await runAxe(container)).toEqual([]);
  });
});
