# Mapping data and licensing

AeroNav only publishes indoor maps whose data rights are clear. This document describes the
accepted sources, the registry that tracks them, the enforcement in the code, and the obligations
attached to the most common licences. It is an engineering guideline, not legal advice; have a
lawyer review the licence of every real-world data set before publication.

## Accepted data sources

| Source | Typical licence | Conditions |
|---|---|---|
| Airport-authorised floor plans, CAD/BIM exports | contract / first-party | written permission covering redistribution in the app and derived routing data |
| IMDF archives from the operator or its indoor-map provider | contract (the archive carries no licence) | as above; if a provider produced the data, confirm that the operator may pass it on. See [imdf-import.md](imdf-import.md) |
| OpenStreetMap indoor data | ODbL 1.0 | attribution "© OpenStreetMap contributors"; share-alike for derived databases; see below |
| Open government / aviation authority data | CC0, CC-BY, national open-data licences | attribution where required |
| Own surveys and generated data (e.g. the fictional demo airport) | first-party / CC0 | document the method |
| Commercial indoor map providers | proprietary | only with a signed agreement that allows our use; mark `proprietary-restricted` until cleared |

## Not acceptable

* Scraping or tracing indoor maps from Google Maps, Apple Maps, HERE, Bing or any other provider whose
  terms prohibit it.
* Bypassing access controls, paywalls or robots directives to obtain floor plans.
* Floor plans of unknown provenance (forum uploads, screenshots).
* Using a fictional or approximate layout under the name of a real airport.

## The sources & licences registry

Each data set is a `SourceRef` (see [map-package-format.md](map-package-format.md)) with
`approvalStatus` (`pending` · `approved` · `rejected`), completeness and accuracy notes, acquisition and
verification dates. The licence catalogue shipped with the backend contains `CC0-1.0`, `ODbL-1.0`,
`CC-BY-4.0`, `CC-BY-SA-4.0`, `first-party` and `proprietary-restricted`; other identifiers can be
entered.

Enforcement:

1. `POST /admin/maps/import` refuses a GeoJSON or IMDF import whose source is not approved (`409 licenceBlocked`).
   Only a dry run (preview) is allowed before approval: it writes nothing and stores no import record.
2. Validation reports `missing_source`, `missing_license` and `unverified_dataset`, and sets
   `licenceBlocked` when any source in `version.sources` or in the import history is unapproved.
3. `POST /admin/maps/publish` refuses with `409 licenceBlocked` regardless of the readiness score.
4. The admin UI shows "Unresolved licence — blocks publication" on such sources and disables *Publish*.
5. `version.attribution[]` is displayed in the passenger app (airport detail and settings → about).

The demo-mode admin ships with one approved source (the fictional demo data set, CC0) and one
pending source (OpenStreetMap, ODbL) to show the gate.

## Asking an operator for data

The [operator data request kit](data-request-kit/README.md) has request letters in English, Albanian and
German. They ask for passenger areas only (no back-of-house or security-sensitive detail), in IMDF or CAD,
under a written licence that names the permissions the registry records: modification, redistribution
in the app, commercial use and attribution. Register the answer as a source with exactly those terms.

## OpenStreetMap and ODbL

If OSM data is used in a published package:

* Attribute it visibly: "© OpenStreetMap contributors" (the app already shows this sentence in
  settings → about when a package's sources include OSM; make sure `attributionRequired` and
  `attributionText` are set on the source).
* The map package derived from OSM is a *derivative database*; if it is publicly used it must be
  offered under ODbL as well (share-alike). Keep the derivation reproducible (import records).
* Do not apply technological restrictions that prevent reuse of the derived database.
* Produced works (rendered maps, routes) only need the attribution notice.
* Use the converter `backend/scripts/osm_indoor_import.py` (see `adding-an-airport.md`) instead of
  hand-made extracts: it stamps the attribution on every output, keeps the raw Overpass answer for
  provenance and prints the source record to register. Register one OpenStreetMap source per airport
  extract (`licenseId` `ODbL-1.0`, `attributionRequired`), get it approved by a data reviewer, and
  only then import; publication stays blocked while the source is pending.
* Respect the Overpass API usage policy (one query per airport, no bulk harvesting) and the OSM
  Foundation's guidance on derivative databases; the converter never scrapes other map providers.

## Readiness ≠ verification

The mapping readiness score (0–100) measures how complete and well-licensed a data set is. It does
not prove that routes are correct. Before publication walk the routes on site, and mark the airport
`partially_mapped` if only some areas were verified.

## Registry of real airports (Phase 1)

The 33 real airports in `data/airports/airports.json` contain basic information only, compiled from
Wikipedia/Wikidata infobox data, OurAirports, the `airportsdata` package and operator websites;
the method and every URL are documented in `data/airports/SOURCES.md`. No indoor geometry of any real
airport is included.
