# UK Wildlife Records

See **where a species has been recorded in the United Kingdom**, on an accessible map and list, using open occurrence data from [GBIF](https://www.gbif.org) (the Global Biodiversity Information Facility).

**Live demo:** https://uk-wildlife-records.vercel.app

Type a common name ("robin", "red squirrel", "hedgehog") or a scientific name (*Erithacus rubecula*), choose the species, and see its UK records with the date, the dataset, the type of record and the licence of every single one, each linked to the original record on gbif.org.

> **A record is not proof that the species is there today.** It says that someone saw, heard, photographed or collected the species at a place and time. The app says this on every page.

## Why this project

GBIF holds millions of UK records from citizen science apps, museum collections and survey schemes, but its API is general-purpose: a search for "robin" by common name returns fish, frogs and plants before the European robin, and occurrence records come in many shapes. This project is about turning that raw, real-world data into something genuinely useful, while being honest about where each record comes from, and failing gracefully when the API is slow or down.

## Features

- **Species search by common or scientific name.** Three GBIF searches run together: common names in the GBIF Backbone Taxonomy, a scientific-name match, and a full-text search of UK records (for names the common-name search ranks low, such as "hedgehog"). Every candidate is then **ranked by its number of UK records** in one faceted request, and species with no UK records are left out. A species found only by full-text search is kept only if one of its English names contains the search text. Common names prefer the UK Species Inventory's preferred name.
- **Records on a Leaflet map** with OpenStreetMap tiles and attribution: one circle per record, with a popup for each.
- **A list view** with the same records and full details: date, dataset (linked), type of record (`basisOfRecord` in plain English), licence (linked), region, coordinates and location accuracy, recorder, and a link to the record on gbif.org. "Show on map" jumps to that record on the map.
- **Sensible limits:** only UK records (`country=GB`) with coordinates, without geospatial issues and marked as present; **100 records per request**, a "Load 100 more" button, and a cap of **500** per species with a link to the full search on gbif.org.
- **Period filter:** any year, 2010 onwards or 2020 onwards (`year=2020,*`).

## How failures are handled

| Situation | What you see |
| --- | --- |
| Loading | A spinner and an announced "Searching…" or "Loading records…" message |
| Fewer than 2 characters | An inline message linked to the field, focus stays on it, and no request is made |
| No species with UK records match | A clear message with spelling and scientific-name tips |
| Species with no mappable UK records | A clear message, with a hint to widen the period |
| Network failure, HTTP 429, 5xx, other HTTP errors, unreadable response | A plain-English error with a **Try again** button |
| Slow service | A **15 second timeout** per request (`AbortController`), then a timeout message |
| New search, new species or leaving the page | The request in flight is **cancelled**, so an old answer cannot overwrite a newer one |
| "Load more" fails | The records already loaded **stay on screen**, with an error and Try again |
| Optional lookups fail (full-text search, common names) | Ignored: the main search still works |
| Malformed records (no key, missing or impossible coordinates) | Skipped, never a crash |
| Dates of different precision (timestamp, day, month, year, range) | Shown at the precision published, as a calendar date, never shifted by time zone |

## Accessibility

Built to WCAG 2.1 AA:

- **The list view is a full alternative to the map**, with every detail the map shows and more. The map also works with the keyboard (Leaflet's arrow keys and + / −) and has a text description.
- A single `aria-live` status region announces every change: search results ("8 species with UK records match “robin”."), loading, record counts ("Showing 100 of 1,843,976 UK records of European Robin."), and failures. Errors use `role="alert"`.
- Choosing a species moves focus to its records heading. Species choices and the Map / List toggle use `aria-pressed`.
- Native controls with visible labels, a `search` landmark, a skip link, a strong visible focus ring and controls at least 44 px tall.
- Popups from GBIF data are built with `textContent`, never HTML strings, so record text cannot inject markup.
- The spinner stops with `prefers-reduced-motion`.

## Tech

React 19, TypeScript, Vite, Leaflet, Vitest, Testing Library, axe-core, ESLint, GitHub Actions and Vercel.

- **No backend and no API key:** the browser calls the GBIF API directly, which allows cross-origin requests.
- **Plain Leaflet** in a small React component instead of a wrapper library, to keep full control of markers, popups and focus.
- Runtime dependencies are only React, React DOM and Leaflet.

## Data

- Occurrence and taxonomy data: [GBIF.org](https://www.gbif.org), via the [GBIF API](https://techdocs.gbif.org/en/openapi/). Each record keeps the licence chosen by its publisher (CC0, CC BY or CC BY-NC), shown with the record.
- Map tiles: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors.

This is an independent portfolio project, not affiliated with GBIF.

## Run it locally

Requires Node.js 20.9 or newer.

```bash
npm ci
npm run dev
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server |
| `npm test` | Run the tests once |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run build` | Typecheck and build to `dist/` |

## Tests

`npm test` runs **83 tests**, with GBIF mocked (`fetch` is stubbed, using real GBIF responses saved as fixtures). CI runs lint, typecheck, tests and build on every push and pull request.

- **API layer (33):** request URLs and parameters, parsing of species, matches, facets and records, malformed items, missing fields, HTTP 404, 429, 500 and 503, network failure, **timeout**, caller abort, ranking by UK records, scientific-name matches (including synonyms), the full-text candidates and their name check, and optional lookups that fail.
- **Formatting (16):** dates of every precision and ranges, licences, record types, counts, location accuracy, coordinates and gbif.org links.
- **UI (17, Testing Library):** validation, species results and announcements, empty, error and retry states, timeout, HTTP 429, map and list views, "Show on map", load more, keeping records when load more fails, the 500-record cap, the period filter, focus on the records heading, and cancelling requests on unmount.
- **Map (4, real Leaflet in jsdom):** one circle per record, OpenStreetMap attribution, updating markers, and a popup that shows hostile text as text.
- **Accessibility (13):** axe-core (WCAG 2.0 and 2.1 A and AA rules plus best practices) in 12 states of the app, with no violations, and a keyboard-only test of search, choosing a species and switching views.

- **Live check:** axe-core (same rule set, including colour contrast) was also run in headless Chrome against the deployed site on 12 December 2026, with the real GBIF API, in **12 states**: the start page, the validation message, species results for "robin", records on the map (100 circles), a record popup open, the list view, after loading 100 more, no matching species, a simulated API error (503), a simulated network failure, a simulated species with no records, and a 375 px mobile width. Result: **0 violations in all 12 states**, and no horizontal scrolling at 375 px. In the map states, axe could not decide colour contrast automatically for some text over the map tiles or below the visible part of the page, and for Leaflet's "+" and "−" zoom buttons (reported as "needs review", not as failures); that was not checked by hand. The same run confirmed live searches: "robin" → European Robin, "hedgehog" → West European Hedgehog, "Erinaceus europaeus" → the same species, and the 2020 onwards filter. In an earlier run, one live GBIF request failed during the "Erinaceus europaeus" search and the app showed its error state as designed; the repeat run was clean.

**Not yet tested:**

- A manual screen-reader pass (for example NVDA or VoiceOver) and a manual keyboard walkthrough of the map itself.
- Colour contrast inside the unit tests: jsdom has no layout or stylesheet, so contrast is only covered by the live check above.
- Real-device, Safari and Firefox testing.

## Project layout

```
src/
  lib/http.ts             fetch with timeout and cancellation, error mapping
  lib/errors.ts           error kinds and plain-English messages
  lib/gbif.ts             GBIF client: species search, ranking, records, parsing
  lib/format.ts           dates, licences, record types, places, links
  components/RecordsMap   Leaflet map with OpenStreetMap tiles
  components/RecordsList  list view with full record details
  App.tsx                 search, states, map / list toggle, load more
tests/                    Vitest suites and real GBIF fixtures
```

## Licence

MIT
