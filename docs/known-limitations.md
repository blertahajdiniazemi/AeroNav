# Known limitations (Phase 1)

Honest list of what the current system does not do, or does only partially.

## Data

* **Only the fictional demonstration airport has an indoor map.** The 33 real airports show basic
  information; coverage levels are displayed transparently and no route can be requested for them.
* Registry data for real airports was compiled from Wikipedia/Wikidata, OurAirports, `airportsdata`
  and operator websites on 2026-12-07; 13 records are `partially_verified` because the operator site
  could not be fetched (see `data/airports/SOURCES.md`). Passenger statistics are secondary-source values.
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
* GeoJSON import handles polygons and walls; points (e.g. OSM POI nodes) must currently be added as
  facilities in the editor. IMDF/CityGML/CAD imports are not supported.
* Analytics: in demo mode the counters are session-local and labelled as demonstration data. Against the
  backend only anonymous route computations are counted; searches, offline downloads and category
  popularity are shown as "not tracked by the server" rather than as zero.
* Users can be invited and roles changed. The platform sends no e-mail: the inviting super administrator
  receives a one-time temporary password to pass on through a secure channel. There is no password
  reset or 2FA.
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
* Bundle size: about 1.0 MB application code + 1.1 MB MapLibre (before gzip, ≈ 570 kB gzipped);
  acceptable for a PWA but not yet optimised for 2G networks.
* No external basemap is rendered around the terminal (by design, to avoid tile licensing); outdoor
  context is limited to the terminal footprint.
* Browser support: evergreen browsers. MapLibre requires WebGL; without it the map screen shows a translated notice and the rest of the app (search, airport information) keeps working.

## Testing

* 29 unit tests, 80 backend tests, 8 end-to-end tests and a scripted production smoke test of the
  Next.js app against the FastAPI backend cover the core flows, but not every admin screen interaction
  or every locale.
* No visual regression tests, no load tests, no accessibility audit with assistive technology yet.
