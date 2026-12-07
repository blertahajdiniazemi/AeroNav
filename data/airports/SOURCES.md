# Airport registry seed — sources and verification method

**File:** `airports.json` (schema `aeronav.airport-registry/1`, 33 records, `mappingStatus` = `basic_information` for all; no indoor-map data).
**Research date:** 2026-12-07 (all `accessedAt` / `verifiedAt` values). Compiled by an automated research session; every value is traceable to a URL in each record's `sources` array.

## Method

1. **Structured base data (all 33 airports).** The English Wikipedia article wikitext of each airport was retrieved in one batch through the MediaWiki API and the `Infobox airport` fields were parsed programmatically (name, native name, IATA/ICAO, coordinates, owner/operator, website, `stat_year`/passenger statistics, lead sentence, "Terminals" sections). Wikidata was queried (SPARQL on `query.wikidata.org`, then `wbgetentities`) for ICAO (P239), IATA (P238), coordinates (P625), official website (P856), operator (P137) and multilingual labels/sitelinks (used for `localName`).
2. **Independent cross-check.** The OurAirports open dataset (`airports.csv`, downloaded from the `davidmegginson/ourairports-data` GitHub mirror) and the PyPI package `airportsdata` (release 20261126) were used to cross-check ICAO codes, coordinates and country codes. IANA time zones were derived from coordinates with `timezonefinder`, compared with `airportsdata`, and validated against the system tz database (`zoneinfo`). Kosovo has no own IANA zone: `Europe/Belgrade` (tz-database convention) is used for PRN.
3. **Coordinate rule.** Wikipedia infobox coordinates (4 decimals) are used unless Wikidata and OurAirports agree with each other (within 0.002°) and differ from Wikipedia, in which case the agreeing pair is used. Every record's `verification.notes` lists all candidate values and flags differences above 0.003° (different reference points, typically terminal vs. aerodrome reference point).
4. **Official operator websites.** Homepages were fetched with `curl` for name, operator and terminal wording. Fetched successfully: TIA, FRA, MUC, BER, DUS, HAM, FMM, HAJ, ZRH, GVA, BSL (EuroAirport), VIE, SZG, TGD (Airports of Montenegro), IST, SAW, MXP, DXB, DOH, SIN. Not readable: PRN (limakkosovo.aero — Cloudflare challenge), KFZ (kuiport.al — Cloudflare), BEG (beg.aero — Cloudflare), AMS and LHR (bot protection), CDG and FCO (JavaScript shell / bot check), NUE (JavaScript-rendered), ZAG (no response), STR / CGN / DTM / SKP (redirect to a second operator domain not reachable from the session). For those, `website` is the URL cited consistently by Wikipedia, Wikidata and OurAirports, and `verification.status` is `partially_verified`.
5. **Passenger numbers.** Taken from the Wikipedia infobox (`stat_year`, mostly 2025; 2024 for LHR, GVA, BSL, FCO, MXP, HAJ; 2023 for DTM, SKP, KFZ). For PRN the primary source is the Kosovo Civil Aviation Authority statistics PDFs (2025: 4,600,484; 2024: 4,082,481). `size` follows the brief: small <2M, medium 2–10M, large 10–40M, hub >40M.
6. **Operating status / Kukës (KFZ).** Checked with web searches (English, German and Albanian) in addition to Wikipedia: the airport opened to international traffic on 9 July 2021, Air Albania and Wizz Air both suspended their Kukës services, Wikipedia records "no regular passenger flights" as of 4 June 2024, the airline "Air Kosova" (founded 30 December 2024 to operate from Kukës) has no confirmed operations, and a November 2025 travel guide (kukes.org) reports no scheduled service for 2026. Status recorded as `limited`.

## Verification status summary

* `verified` (20): TIA, FRA, MUC, BER, DUS, HAM, FMM, HAJ, ZRH, GVA, BSL, VIE, SZG, TGD, IST, SAW, MXP, DXB, DOH, SIN — codes, name, coordinates and website confirmed by Wikipedia + Wikidata + OurAirports and the operator site was fetched.
* `partially_verified` (13): PRN, KFZ, STR, CGN, DTM, NUE, SKP, BEG, ZAG, AMS, LHR, CDG, FCO — same data sources agree, but the operator site could not be read (see method step 4) or a field remains uncertain (KFZ operator).
* `unverified`: none.

## Caveats

* `localName` is `null` for LHR and SIN (English is the official language). Other local names come from the Wikipedia lead or the Wikidata label / sitelink in the local language.
* EuroAirport Basel Mulhouse Freiburg (BSL, alternate IATA MLH and EAP) is binational but physically in France: `countryCode` = `FR`, `timezone` = `Europe/Paris`. Wikidata also lists ICAO `LSZM` for the Swiss sector; `LFSB` is recorded.
* Terminal lists reflect operator wording as of December 2026, with nuances in `terminalsNote` (e.g. FRA Terminal 3 opened April 2026 and Terminal 2 temporarily closed; BER Terminal 5 closed; LHR Terminal 1 closed; VIE Terminal 2 check-in closed; CDG terminal renumbering announced for 16 March 2027; SIN Terminal 5 under construction). Single-terminal airports without published terminal names use `[]` plus a note.
* Names keep operator brands untranslated (e.g. "Salzburg Airport W. A. Mozart", "Zagreb Franjo Tuđman Airport"). MXP: the 2024 government decision to name Malpensa after Silvio Berlusconi is noted, but the operator still brands it "Milan Malpensa Airport".
* PRN: the domain listed by OurAirports (www.airportpristina.com) now serves a parking certificate; the operator's live site is limakkosovo.aero (Wikidata P856).
* Passenger figures sourced from Wikipedia are secondary; the infobox values cite operator/ACI/national statistics, but those primary documents were not opened individually (except the Kosovo CAA PDFs).

## Primary sources consulted

* Wikipedia (English) articles for all 33 airports via `https://en.wikipedia.org/w/api.php` (revisions dated 2026-09 to 2026-12-06); exact article URLs are in each record.
* Wikidata entities (Q643783 PRN, Q217226 TIA, Q1431804 KFZ, Q46033 FRA, Q131402 MUC, Q160556 BER, Q58226 DUS, Q27706 HAM, Q158732 STR, Q157741 CGN, Q313587 DTM, Q651281 FMM, Q265994 NUE, Q170169 HAJ, Q15114 ZRH, Q289972 GVA, Q156971 BSL, Q32999 VIE, Q251538 SZG, Q1142389 SKP, Q844825 TGD, Q127955 BEG, Q128016 ZAG, Q3661908 IST, Q723622 SAW, Q9694 AMS, Q8691 LHR, Q46280 CDG, Q19101 FCO, Q60910 MXP, Q193439 DXB, Q1198791 DOH, Q32159 SIN).
* OurAirports open data: https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv (snapshot 2026-12-07).
* `airportsdata` 20261126 (https://pypi.org/project/airportsdata/) and `timezonefinder` 9.2.0 (PyPI).
* Kosovo Civil Aviation Authority statistics: https://caa.rks-gov.net/wp-content/uploads/2026/01/Statistikat-e-perpunuara-2025-GB-1.pdf and https://caa.rks-gov.net/wp-content/uploads/2025/01/Statistikat-e-perpunuara-2024-5.pdf
* Operator websites fetched: tirana-airport.com, frankfurt-airport.com, munich-airport.com, ber.berlin-airport.de, dus.com, hamburg-airport.de, memmingen-airport.com, hannover-airport.de, flughafen-zuerich.ch, gva.ch, euroairport.com, viennaairport.com, salzburg-airport.com, montenegroairports.com, istairport.com, sabihagokcen.aero, milanomalpensa-airport.com, dubaiairports.ae, dohahamadairport.com, changiairport.com.
* Kukës status: kukes.org/getting-there/ (Nov 2025, via search summary), SeeNews reports on the Wizz Air suspension and planned resumption, SHTEG analysis of "Air Kosova", Stuttgart Airport facts page (terminal functions) — all seen through web-search summaries, as noted in the records.
