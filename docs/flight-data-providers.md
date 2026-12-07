# Flight data providers

## Current state (Phase 1)

* The default provider is **simulated**. It produces deterministic demonstration flights for the
  fictional airport only (gate, terminal, scheduled/estimated departure, boarding time, delays and
  gate changes derived from a hash of flight number + date). Every result carries
  `provider: "simulated"`, `live: false` / `dataMode: "simulated"`, and the UI shows a visible
  "simulated demonstration data" notice. For real airports the simulated provider returns nothing:
  AeroNav never fabricates live aviation data.
* The frontend contains the same simulated provider (`frontend/src/lib/flights/simulated.ts`) so the
  static preview can demonstrate the flow without a backend.
* The backend contains an **AeroDataBox client skeleton** (`backend/app/services/flights/aerodatabox.py`)
  behind `FLIGHT_PROVIDER=aerodatabox` + `AERODATABOX_API_KEY`. Without a key the backend falls
  back to the simulated provider. The client has not been exercised against the live API in this
  repository (no key); treat it as scaffolding to be validated in Phase 4.
* Boarding passes: `POST /boarding-pass/parse` decodes IATA BCBP barcodes in memory and returns
  flight designator, route, date, seat and sequence only. Passenger name and PNR are never returned,
  stored or logged. The camera scanner UI is planned for Phase 4; manual flight entry works today.
* Gate-change and boarding notifications exist as user preferences; sending them requires a live
  provider and a push service (later phase).

## Provider interface

Both engines share the `FlightProvider` contract: `find(flightNumber, date, airportIata) → Flight | null`
with fields `flightNumber`, `airline`, `date`, `origin`, `destination`, `scheduledDeparture`,
`estimatedDeparture`, `boardingTime`, `status` (`scheduled` · `boarding` · `delayed` · `gate_changed` ·
`departed` · `cancelled`), `terminal`, `gate`, `previousGate`, `provider`, `live`, `updatedAt`.
A new provider implements this interface in `backend/app/services/flights/` and is selected through
`FLIGHT_PROVIDER`. The `live` flag must only be `true` for data obtained from a real feed.

## Evaluation criteria for a real provider

| Criterion | Why it matters |
|---|---|
| Coverage of the target airports (TIA, PRN, SKP, DACH hubs, …) and of regional carriers | Albanian/Kosovar routes are served by many low-cost and charter airlines |
| Gate and terminal fields with change history | gate changes drive navigation re-routing |
| Update latency and polling/webhook model | boarding reminders need minutes-level freshness |
| Historical and schedule data | planning "when to leave" before the day of travel |
| Licence: redistribution to end users in a consumer app, caching rules, attribution | the feed is shown to passengers |
| Pricing model (per request, per month, tiers), rate limits, SLA | must be confirmed with the vendor; this repository intentionally lists no prices |
| GDPR / data processing terms | even without personal data, contracts matter for an EU product |
| API quality: OpenAPI spec, sandbox, test keys, error semantics | integration effort |

Candidates to evaluate (no endorsement, no pricing claims): AeroDataBox, FlightAware AeroAPI,
Cirium (FlightStats), OAG, Aviationstack, Aviation Edge, and airport operators' own AODB/FIDS
feeds where a partnership exists. Operator feeds are usually the most accurate source for gates.

## Rules that stay in force

* Simulated data is always labelled; never mix simulated and live records in one list without labels.
* Walking-time advice is an estimate; the UI never guarantees that a passenger will make the flight.
* Store the minimum: flight number, date and airport are enough to look a flight up; no passenger identity.
