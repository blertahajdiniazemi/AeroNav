# Known limitations (Phase 1)

Honest list of what the current system does not do, or does only partially.

## Data

* **Only the fictional demonstration airport has an indoor map.** The 33 real airports show basic
  information; coverage levels are displayed transparently and no route can be requested for them.
* Registry data for real airports was compiled from Wikipedia/Wikidata, OurAirports, `airportsdata`
  and operator websites on 2026-12-07; 13 records are `partially_verified` because the operator site
  could not be fetched (see `data/airports/SOURCES.md`). Passenger statistics are secondary-source values.
* The published-map catalogue (`data/airports/map-sources.json`) was compiled by reading public web
  pages on one day; eleven entries have low confidence because the operator's site answers automated
  readers with a bot challenge (PRN, KFZ, BEG, SAW, STR, CDG, AMS, LHR, CGN, DTM, ZAG). Those entries
  list URLs from search listings that a person must open and confirm. No operator's terms allow reuse
  of its maps, and no open dataset with terminal floor plans was found, so the catalogue links are
  references for verification and partnership requests, not map sources.
* The map editor's reference image is kept in the browser only: it is lost on reload and cannot be
  shared between reviewers. It is shown only after a source and a permission are recorded, but the
  platform cannot check that the permission exists; registering the plan as a source with its licence
  is what blocks publication while licensing is unresolved.
* The OpenStreetMap coverage survey (`data/airports/osm-indoor-coverage.json`) has not been run yet:
  the development environment could not reach `overpass-api.de`. Until it is run from a machine with
  access, the research dashboard shows "unknown" for OSM indoor coverage and no survey counts.
* Translations were produced during development and need review by native Albanian and German
  speakers before a public launch.

## Positioning and navigation

* There is **no indoor positioning**. The starting point is chosen manually and route progress is
  advanced by the passenger; this is intentional (no fake GPS), not a bug.
* Walking times are estimates from distance and the chosen walking speed; checkpoint waiting times
  are not modelled with live data. The app never promises that a flight will be reached.
* Routing quality is only as good as the graph. The demo graph is generated and validated, but real
  airports require on-site verification.
* Instruction wording uses a limited set of patterns (turns, floor changes, checkpoints, landmarks);
  it does not yet reference signage or distances in steps.

## Flights

* Flight data is simulated and labelled as such. The AeroDataBox client is untested scaffolding.
* No push notifications are sent; preferences are stored only.
* The boarding-pass camera scanner is not implemented; the barcode parser endpoint is.

## Offline / PWA

* The service worker caches the application shell and static assets of the Next.js build and never
  caches API responses. Map packages are stored in IndexedDB after an explicit download.
* Server-rendered dynamic routes (`/app/map/{iata}`, `/app/airports/{iata}`) need one online visit per
  route before they can be served from cache; the embed build is fully static instead.
* Storage limits and eviction depend on the browser; the UI shows package sizes but cannot guarantee persistence.

## Admin dashboard

* **Demo mode** (no backend) keeps everything in memory: changes are lost on reload.
* The map editor is single-user; concurrent edits of the same draft are last-write-wins.
* GeoJSON import handles polygons and walls (wall polygons become lines); points come from a converter's
  candidates file, which the editor places as unconnected nodes (gates with status `unknown`). The graph
  generator connects them only when the backend is available (demo mode cannot generate). The OSM
  converter skips half levels (`level=0.5`).
* IMDF archives are converted only by the backend; in demo mode run `backend/scripts/imdf_import.py` and
  import its GeoJSON. The converter has been tested against the fictional sample archive only: no real
  airport's IMDF export was available, so real exports may use properties or categories it does not
  map yet (they are listed under "not converted"). IMDF cannot say which airside areas are
  international, where customs is, or whether a gate is in service; these are reported as review items
  for a person to decide. One-way passages (traversals) are not converted, a lift or escalator becomes
  one point on every level it serves, moving walkways become two-way corridors, and fixtures other than
  walls, obstructions and baggage carousels are skipped.
* CityGML, IndoorGML, IFC and CAD (DXF/DWG) imports are not supported. CAD plans have to be
  georeferenced and converted to GeoJSON in a desktop GIS first (see the format evaluation in
  `docs/imdf-import.md`).
* The graph generator derives corridor centrelines, so wide halls get a single centreline and gates on
  both sides connect to it with straight spurs. It bridges gaps between corridor polygons across
  unmapped floor space (reported as "bridged gaps"), never across walls, rooms, the building outline or
  a zone boundary outside a checkpoint area. Moving walkways, shuttles and skybridges between separate
  buildings cannot be derived and are added by hand; facility names generated from a category carry the
  editor's current language only (the backend fills all three languages).
* Analytics: in demo mode the counters are session-local and labelled as demonstration data. Against the
  backend only anonymous route computations are counted; searches, offline downloads and category
  popularity are shown as "not tracked by the server" rather than as zero.
* Users can be invited and roles changed. The platform sends no e-mail: the inviting super administrator
  receives a one-time temporary password to pass on through a secure channel, and the invited person
  replaces it with "Change password" in the dashboard header. There is no forgotten-password reset
  (a super administrator re-invites instead), no forced change at first login and no 2FA.
* Mapping research: the backend stores finer licensing (`cleared`, `pending`, `blocked`, `not_applicable`)
  and readiness (`preliminary`, `validated`) states than the three-value selectors in the dashboard; the
  API client maps them (`pending` is shown as unknown) and sends the coarser value back on save.
* Partner records store an e-mail contact; any other contact text is kept in the partner's notes. Sponsored
  listing counts are not stored by the backend yet.

## Backend and security

* JWT HS256 with a single shared secret; no refresh tokens, no token revocation list.
* Rate limiting is per process unless `REDIS_URL` is set.
* Default credentials in `.env.example` are for development only and must be changed.
* The AeroDataBox and e-mail integrations are not covered by tests because they need external services.

## Frontend

* The embed (static preview) uses an in-memory router mirrored into `#view` hashes; reloading the
  page returns to the landing screen rather than the deep screen.
* Bundle size of the static preview build: about 1.8 MB application code (it bundles the demo map
  package and all three locales) + 1.1 MB MapLibre before gzip, ≈ 810 kB gzipped; acceptable for a PWA
  but not yet optimised for 2G networks. The Next.js app splits its code per route.
* No external basemap is rendered around the terminal (by design, to avoid tile licensing); outdoor
  context is limited to the terminal footprint.
* Browser support: evergreen browsers. MapLibre requires WebGL; without it the map screen shows a translated notice and the rest of the app (search, airport information) keeps working.

## Testing

* 42 unit tests, 114 backend tests, 18 end-to-end tests and a scripted production smoke test of the
  Next.js app against the FastAPI backend (26 steps) cover the core flows, but not every admin screen
  interaction or every locale.
* Accessibility: axe-core (WCAG 2.1 A/AA rules) runs in the e2e suite on the landing page, the demo map
  with a route, home, settings, admin login and overview, in light and dark theme; the MapLibre canvas is
  excluded. This is an automated check only: no audit with screen readers or switch access yet, and no
  visual regression or load tests.
