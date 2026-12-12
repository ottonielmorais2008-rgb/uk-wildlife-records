const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const numberFormat = new Intl.NumberFormat("en-GB");
export const formatCount = (n: number) => numberFormat.format(n);

function formatDatePart(part: string): string | undefined {
  const m = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/.exec(part.trim());
  if (!m) return undefined;
  const [, year, month, day] = m;
  const monthName = month ? MONTHS[Number(month) - 1] : undefined;
  if (month && !monthName) return year;
  if (day && Number(day) >= 1 && Number(day) <= 31) return `${Number(day)} ${monthName} ${year}`;
  if (monthName) return `${monthName} ${year}`;
  return year;
}

/**
 * GBIF event dates are ISO 8601 but vary in precision: a full timestamp, a day, a month, a year, or a range.
 * Only the calendar date is shown, as published, so a time zone can never move it to another day.
 */
export function formatEventDate(eventDate: string | undefined): string | undefined {
  if (!eventDate) return undefined;
  const [start, end] = eventDate.split("/");
  const from = formatDatePart(start);
  if (!from) return undefined;
  const to = end ? formatDatePart(end) : undefined;
  return to && to !== from ? `${from} to ${to}` : from;
}

export interface Licence {
  label: string;
  url?: string;
}

/** GBIF only accepts CC0, CC BY and CC BY-NC; anything else is shown as published. */
export function describeLicence(license: string | undefined): Licence {
  if (!license) return { label: "Licence not stated" };
  const url = /^https?:\/\//.test(license) ? license.replace(/^http:/, "https:") : undefined;
  if (/publicdomain\/zero\/1\.0/i.test(license) || /^CC0/i.test(license)) return { label: "CC0 1.0 (public domain)", url };
  const cc = /licenses\/([a-z-]+)\/(\d\.\d)/i.exec(license);
  if (cc) return { label: `CC ${cc[1].toUpperCase()} ${cc[2]}`, url };
  if (/^CC_BY_NC/i.test(license)) return { label: "CC BY-NC 4.0" };
  if (/^CC_BY/i.test(license)) return { label: "CC BY 4.0" };
  return { label: license, url };
}

const BASIS: Record<string, string> = {
  HUMAN_OBSERVATION: "Human observation",
  MACHINE_OBSERVATION: "Machine observation (for example a camera trap or sensor)",
  PRESERVED_SPECIMEN: "Preserved specimen",
  LIVING_SPECIMEN: "Living specimen",
  FOSSIL_SPECIMEN: "Fossil specimen",
  MATERIAL_SAMPLE: "Material sample",
  MATERIAL_CITATION: "Material citation (from a publication)",
  OCCURRENCE: "Occurrence (type not specified)",
  OBSERVATION: "Observation",
};

export function describeBasis(basis: string | undefined): string {
  if (!basis) return "Not stated";
  if (BASIS[basis]) return BASIS[basis];
  const text = basis.toLowerCase().replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function formatUncertainty(metres: number | undefined): string | undefined {
  if (metres === undefined || metres <= 0) return undefined;
  if (metres >= 1000) return `within about ${numberFormat.format(Math.round(metres / 100) / 10)} km`;
  return `within about ${numberFormat.format(Math.round(metres))} m`;
}

export const formatCoordinates = (lat: number, lon: number) =>
  `${Math.abs(lat).toFixed(3)}° ${lat >= 0 ? "N" : "S"}, ${Math.abs(lon).toFixed(3)}° ${lon >= 0 ? "E" : "W"}`;

export const occurrenceUrl = (key: number) => `https://www.gbif.org/occurrence/${key}`;
export const datasetUrl = (key: string) => `https://www.gbif.org/dataset/${key}`;
export const speciesUrl = (key: number) => `https://www.gbif.org/species/${key}`;
export const ukSearchUrl = (key: number) => `https://www.gbif.org/occurrence/search?country=GB&taxon_key=${key}&has_coordinate=true`;
