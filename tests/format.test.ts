import { describe, expect, it } from "vitest";
import {
  datasetUrl,
  describeBasis,
  describeLicence,
  formatCoordinates,
  formatCount,
  formatEventDate,
  formatUncertainty,
  occurrenceUrl,
  speciesUrl,
  ukSearchUrl,
} from "../src/lib/format";

describe("formatEventDate", () => {
  it.each([
    ["2026-01-02T20:03Z", "2 January 2026"],
    ["2025-12-31T23:30:00+01:00", "31 December 2025"],
    ["2024-05-01", "1 May 2024"],
    ["2024-05", "May 2024"],
    ["1998", "1998"],
    ["2020-01-01/2020-12-31", "1 January 2020 to 31 December 2020"],
    ["2021-06-05/2021-06-05", "5 June 2021"],
    ["2021-13-01", "2021"],
  ])("%s → %s", (input, expected) => {
    expect(formatEventDate(input)).toBe(expected);
  });

  it("returns undefined for missing or unreadable dates", () => {
    expect(formatEventDate(undefined)).toBeUndefined();
    expect(formatEventDate("")).toBeUndefined();
    expect(formatEventDate("last spring")).toBeUndefined();
  });
});

describe("describeLicence", () => {
  it("labels the three licences GBIF accepts and links them over https", () => {
    expect(describeLicence("http://creativecommons.org/publicdomain/zero/1.0/legalcode")).toEqual({
      label: "CC0 1.0 (public domain)",
      url: "https://creativecommons.org/publicdomain/zero/1.0/legalcode",
    });
    expect(describeLicence("http://creativecommons.org/licenses/by/4.0/legalcode").label).toBe("CC BY 4.0");
    expect(describeLicence("http://creativecommons.org/licenses/by-nc/4.0/legalcode").label).toBe("CC BY-NC 4.0");
  });

  it("handles enum-style values, unknown values and a missing licence", () => {
    expect(describeLicence("CC_BY_NC_4_0")).toEqual({ label: "CC BY-NC 4.0" });
    expect(describeLicence("CC_BY_4_0")).toEqual({ label: "CC BY 4.0" });
    expect(describeLicence("CC0_1_0").label).toBe("CC0 1.0 (public domain)");
    expect(describeLicence("UNSPECIFIED")).toEqual({ label: "UNSPECIFIED", url: undefined });
    expect(describeLicence(undefined)).toEqual({ label: "Licence not stated" });
  });
});

describe("describeBasis", () => {
  it("explains known record types and tidies unknown ones", () => {
    expect(describeBasis("HUMAN_OBSERVATION")).toBe("Human observation");
    expect(describeBasis("PRESERVED_SPECIMEN")).toBe("Preserved specimen");
    expect(describeBasis("MACHINE_OBSERVATION")).toMatch(/camera trap/);
    expect(describeBasis("SOME_NEW_TYPE")).toBe("Some new type");
    expect(describeBasis(undefined)).toBe("Not stated");
  });
});

describe("numbers, places and links", () => {
  it("formats counts in British English", () => {
    expect(formatCount(1843976)).toBe("1,843,976");
  });

  it("formats location accuracy", () => {
    expect(formatUncertainty(3)).toBe("within about 3 m");
    expect(formatUncertainty(25940)).toBe("within about 25.9 km");
    expect(formatUncertainty(0)).toBeUndefined();
    expect(formatUncertainty(undefined)).toBeUndefined();
  });

  it("formats coordinates with hemispheres", () => {
    expect(formatCoordinates(51.462745, -3.448317)).toBe("51.463° N, 3.448° W");
    expect(formatCoordinates(-1.5, 0.1)).toBe("1.500° S, 0.100° E");
  });

  it("builds gbif.org links", () => {
    expect(occurrenceUrl(5938107342)).toBe("https://www.gbif.org/occurrence/5938107342");
    expect(datasetUrl("50c9509d")).toBe("https://www.gbif.org/dataset/50c9509d");
    expect(speciesUrl(2492462)).toBe("https://www.gbif.org/species/2492462");
    expect(ukSearchUrl(2492462)).toBe("https://www.gbif.org/occurrence/search?country=GB&taxon_key=2492462&has_coordinate=true");
  });
});
