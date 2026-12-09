# Mapping research: where real airport maps are published

Desk research done on 2026-12-07 for the 33 airports of the registry
(`data/airports/airports.json`). The question was: where does each operator publish terminal maps,
under which terms, and is there any openly licensed terminal geometry anywhere on the internet?
The raw result is `data/airports/map-sources.json` (schema `aeronav.airport-map-sources/1`); the
research dashboard shows it per airport under **Published maps** and in the edit sheet
(*Maps found online*). Nothing from these sources is imported into a map package.

## Method

For every airport, in this order:

1. the operator's own website: terminal map / airport map / orientation pages, PDF and image
   downloads, app links;
2. the website's terms of use or legal notice, quoting the sentence that covers map content;
3. a third-party map provider, recorded when the official page names it or visibly loads it, or
   when the provider's own customer page names the airport (marked *per provider*, unconfirmed);
4. the operator's developer or open-data pages and the national or municipal open-data portals
   (terminals, floor plans, buildings);
5. Wikimedia Commons (terminal maps and floor plans, with their licence);
6. the OpenStreetMap wiki and community pages (indoor mapping notes);
7. a generic partnership or press contact page (no personal data is recorded).

Pages were read, never scraped: no map tiles, no vendor APIs, no bulk downloads, no Google or Apple
Maps. Every entry carries a confidence value: **high** when the operator pages were read directly,
**medium** when some items rest on search listings, **low** when the operator site could not be
read at all. Thirteen sites answer automated readers with a bot challenge (Cloudflare, Akamai,
Imperva) or a plain 403; those airports need a person with a browser to finish the entry.

## What was found

* **Published maps.** 25 of 33 operators publish a map on their website: interactive web maps
  (for example BER, DUS, ZRH, BSL, MXP, FCO, DOH, DXB, SIN, MUC, FRA), PDF or image plans (HAJ,
  NUE, VIE, SZG, GVA, SIN, IST, FCO), and app-only maps (BER, DOH, IST). For eight airports nothing
  could be found: six sites blocked automated reading (PRN, KFZ, BEG, SAW, STR, CDG) and two sites
  simply have no map (FMM, TGD). Zagreb's map pages exist but render no content without JavaScript.
* **Terms of use.** No operator allows reuse. Fourteen legal notices forbid any reproduction or
  use without written consent; thirteen are unclear (a bare copyright line, or a notice that does
  not mention maps); six could not be read. A published terminal schematic is therefore a
  copyrighted illustration: it may be linked as a reference, but it may not be imported, traced or
  redrawn without the operator's permission.
* **Who holds the data.** Where a provider is visible, the operator has digital indoor data
  already: Atrius (LocusLabs) at ZRH and, per its own customer page, at LHR; Situm at FCO and, with
  Point Consulting, in the BER app; Mapbox with a GoodMaps trial at MXP; Apple MapKit JS at MUC;
  Mappedin at AMS, Visioglobe at DOH and GVA, HERE at IST (all per the providers' customer pages);
  a MapLibre/PMTiles stack at BSL (data licence not stated). Every one of these maps is built from
  the operator's CAD or GIS data, so the operator can license that data if it wants to. The
  contact pages are in the catalogue.
* **Open data.** No portal (GovData, opendata.swiss, data.gv.at, data.gouv.fr, data.gov.uk,
  dati.gov.it, data.overheid.nl, data.gov.sg, Dubai Pulse, Qatar Open Data, the Balkan portals)
  offers terminal geometry or floor plans. The sixteen datasets recorded are tangential: traffic
  statistics, zoning, noise contours, rail stations, EV chargers. One lead stands out: Munich
  Airport's operator (FMG) supplies surveyed building footprints to OpenStreetMap under its own
  permission (OSM wiki user page), which shows that operators do release geometry to OSM when asked.
* **Wikimedia Commons.** Sixty files were recorded, none of them an interior floor plan: the
  "Layout.svg" series are airfield diagrams (CC BY 4.0), the rest are whole-site maps, roof plans
  (CDG) or photographs of map boards (FCO). A drawing "made with the help of the operator's
  terminal maps" (FCO) is a derivative work and is not safe to reuse.
* **OpenStreetMap.** The wiki holds no indoor-mapping project for any of the 33 airports; Heathrow's
  page (2016) notes that terminal interiors are largely unmapped. The actual indoor coverage is
  measured by the Overpass survey (`backend/scripts/survey_osm_indoor.py`), which still has to be
  run from a machine with ordinary internet access.

## OpenStreetMap, open data and licensing guidance

Findings of the cross-cutting search (OSM wiki and forums, open-data portals, provider pages,
OSM Foundation guidelines), with the pages that support them:

* **OSM indoor coverage of airports is thin everywhere.** The wiki's list of locations with indoor
  coverage names two airports in the world (Rosario, Louisville). Munich is the wiki's
  level-numbering example and had some indoor data on OpenLevelUp in 2017; one mapper reports
  Paris CDG Terminal 1; a 2024 forum thread says German airport interiors are "not really mapped".
  None of the 33 registry airports has a wiki project page. The survey script measures the real
  state; nothing here replaces it. Viewers for checking coverage by eye: indoor= (global heatmap),
  OpenLevelUp, OsmInEdit. Pages: Indoor_Mapping, Simple_Indoor_Tagging and its talk page,
  community.openstreetmap.org threads 80677 and 119759.
* **Open datasets of terminal geometry do not exist for the registry airports.** The closest models
  elsewhere are Denver's open GIS catalogue (airside and landside building footprints and gate
  areas as GeoJSON, with no licence stated and no floor data) and the NavigaTUM import, where a
  building owner released CAD-derived indoor data to OSM under ODbL with written permission. The
  second is the pattern AeroNav needs from an operator: a written release under a licence that
  permits modification and redistribution.
* **Operator APIs are flight-only.** Schiphol's developer centre offers a flight API (terms behind
  a login), Vienna's flight planner data is OAG's. No operator offers map or geometry data through
  an API.
* **ODbL rules that bind the platform** (OSM Foundation guidelines): data altered or built upon from
  OSM is redistributed under ODbL; a feature type that mixes OSM and non-OSM data becomes a
  derivative database (Horizontal Layers guideline), while separate layers that do not reference
  each other stay a collective database; rendered maps are produced works, but the underlying
  database must be offered under ODbL on request; attribution to OpenStreetMap must be visible
  without interaction. For AeroNav this means: an airport package is either all-OSM or all-operator
  per feature type, and the source registry must say which.
* **Tracing rules.** The OSM wiki is explicit: copying or tracing any copyrighted work is
  prohibited, "if unsure, do not use"; the absence of a copyright notice means nothing (German
  law in particular); floor plans are usually the architect's copyright, not the building owner's;
  imports need explicit written permission unless the licence is listed as compatible, and a
  source can always be asked for special permission. The editor's reference-image rule (source and
  permission recorded before the image is shown) follows from this.

## Per airport

Links open the first official map page recorded; the catalogue holds every link, the quoted terms,
open datasets, Commons files, OSM notes and the contact page.

| IATA | Airport | Official map (format) | Reuse per terms | Open data with terminal geometry | Commons diagrams | Confidence |
|---|---|---|---|---|---|---|
| AMS | Amsterdam Airport Schiphol | [page](https://www.schiphol.nl/en/airport-maps/) | [unclear](https://www.schiphol.nl/en/disclaimer/) | 1 tangential | 2 | low |
| BEG | Belgrade Nikola Tesla Airport | none found | no terms page read | 1 tangential | 0 | low |
| BER | Berlin Brandenburg Airport | [PDF, app, interactive, page](https://ber.berlin-airport.de/en/orientation/site-plans.html) | [not permitted](https://ber.berlin-airport.de/en/legal-information/nutzungsbedingungen.html) | none found | 6 | high |
| BSL | EuroAirport Basel Mulhouse Freiburg | [interactive](https://www.euroairport.com/en/plan) | [not permitted](https://www.euroairport.com/en/legal-notices-general-terms-of-use) | 1 tangential | 0 | medium |
| CDG | Paris Charles de Gaulle Airport | none found | no terms page read | 3 tangential | 5 | low |
| CGN | Cologne Bonn Airport | [PDF](https://www.koeln-bonn-airport.de/fluggaeste/kontakt-service/wegweiser.html) | [unclear](https://www.koeln-bonn-airport.de/en/service/imprint.html) | none found | 3 | low |
| DOH | Hamad International Airport | [app, interactive](https://www.dohahamadairport.com/airport-guide/at-the-airport/maps) | [unclear](https://www.dohahamadairport.com/) | none found | 2 | medium |
| DTM | Dortmund Airport | [PDF, page](https://www.dortmund-airport.com/de/orientierung-am-flughafen) | [unclear](https://www.dortmund-airport.com/de/impressum) | 2 tangential | 2 | low |
| DUS | Düsseldorf Airport | [PDF, interactive](https://www.dus.com/en/inform/location-map) | [not permitted](https://www.dus.com/en/data-protection) | 1 tangential | 2 | high |
| DXB | Dubai International Airport | [interactive, page](https://www.dubaiairports.ae/maps-home) | [unclear](https://www.dubaiairports.ae/terms-of-use) | 1 tangential | 2 | medium |
| FCO | Rome Fiumicino Leonardo da Vinci International Airport | [image, interactive](https://www.adr.it/web/aeroporti-di-roma-en/pax-fco-airport-map) | [not permitted](https://www.adr.it/web/aeroporti-di-roma-en/azn-copyright) | 1 tangential | 5 | high |
| FMM | Memmingen Airport | none found | [not permitted](https://www.memmingen-airport.com/legal-notice/) | none found | 3 | medium |
| FRA | Frankfurt Airport | [interactive, page](https://www.frankfurt-airport.com/en/airport-guide/orientation/airport-map.html) | [not permitted](https://www.frankfurt-airport.com/en/footer/termsofuse.html) | none found | 4 | medium |
| GVA | Geneva Airport | [PDF, image, page](https://www.gva.ch/content/dam/gva-aem/documents/passengers/preparation-voyage/informations-g%C3%A9n%C3%A9rales/infos-t1/plan_complet_AIG23.pdf) | [unclear](https://www.gva.ch/en/pages-speciales/conditions-d-utilisation-et-copyright) | 1 tangential | 0 | medium |
| HAJ | Hannover Airport | [PDF, image, page](https://www.hannover-airport.de/am-flughafen/uebersichtsplaene/) | [unclear](https://www.hannover-airport.de/en/the-company/sonderseiten/translate-to-english-disclaimer/) | 1 tangential | 2 | high |
| HAM | Hamburg Airport | [page](https://www.hamburg-airport.de/en/guide-explore/airport-map) | [not permitted](https://www.hamburg-airport.de/en/rechtliche-hinweise-46246) | none found | 3 | medium |
| IST | Istanbul Airport | [app, image, page](https://www.istairport.com/en/airport/maps/airport-map) | [unclear](https://www.istairport.com/en/airport/maps/airport-map) | none found | 2 | medium |
| KFZ | Kukës International Airport Zayed | none found | no terms page read | none found | 0 | low |
| LHR | London Heathrow Airport | [PDF, page](https://www.heathrow.com/at-the-airport/terminal-guides) | [unclear](https://www.heathrow.com/more/help-with-this-website/terms-and-conditions) | 1 tangential | 3 | low |
| MUC | Munich Airport | [interactive](https://www.munich-airport.com/airport-map) | [not permitted](https://www.munich-airport.com/terms-conditions-1127987) | none found | 4 | high |
| MXP | Milan Malpensa Airport | [interactive](https://www.milanomalpensa-airport.com/en/assistance/airport-map) | [not permitted](https://www.milanomalpensa-airport.com/en/legal/legal-notes) | none found | 0 | medium |
| NUE | Nuremberg Airport | [image, page](https://www.airport-nuernberg.de/de/lageplan) | [unclear](https://www.airport-nuernberg.de/de/impressum) | none found | 3 | high |
| PRN | Prishtina International Airport Adem Jashari | none found | no terms page read | none found | 0 | low |
| SAW | Istanbul Sabiha Gökçen International Airport | none found | no terms page read | none found | 1 | low |
| SIN | Singapore Changi Airport | [PDF, interactive](https://www.changiairport.com/en/at-changi/map.html) | [not permitted](https://www.changiairport.com/en/by-laws-and-conditions-of-use.html) | 1 tangential | 2 | medium |
| SKP | Skopje International Airport | [page](https://airports.com.mk/en/pages/terminal-map) | [unclear](https://airports.com.mk/en/pages/privacy) | none found | 1 | medium |
| STR | Stuttgart Airport | none found | no terms page read | none found | 1 | low |
| SZG | Salzburg Airport W. A. Mozart | [PDF, image, page](https://www.salzburg-airport.com/fileadmin/user_upload/pdf/Plaene/Plan_Airport_Map.pdf) | [not permitted](https://www.salzburg-airport.com/en/footer/legal/conditions) | none found | 0 | medium |
| TGD | Podgorica Airport | none found | [unclear](https://montenegroairports.com/en/) | none found | 0 | medium |
| TIA | Tirana International Airport Nënë Tereza | [image](https://www.tirana-airport.com/media/images/static/map-3.avif) | [not permitted](https://www.tirana-airport.com/en/article/33/Legal-Notice) | none found | 0 | high |
| VIE | Vienna International Airport | [PDF, interactive](https://maps.viennaairport.com/apps/index.html) | [not permitted](https://www.viennaairport.com/en/imprint) | none found | 1 | medium |
| ZAG | Zagreb Franjo Tuđman Airport | [page](https://www.zagreb-airport.hr/en/passengers/at-the-airport/airport-map/99) | [unclear](https://www.zagreb-airport.hr/en) | none found | 1 | low |
| ZRH | Zurich Airport | [interactive](https://www.flughafen-zuerich.ch/en/passengers/practical/guidance/interactive-map) | [not permitted](https://www.flughafen-zuerich.ch/en/passengers/general/terms/disclaimer) | 1 tangential | 0 | medium |

## What this means for AeroNav

1. **There is no openly licensed floor plan to import** for any registry airport today. Real
   airport maps will come from three routes, all of which the platform already supports:
   OpenStreetMap indoor data (ODbL; converter, candidates and graph generator), operator data under
   a written licence (registered as a source with its licence before publication), and surveying
   on site (hand mapping in the editor).
2. **Published schematics are references, not sources.** The research dashboard links them so that
   reviewers can verify gate codes, level names and facilities. The map editor's *Reference image*
   section can place such a plan under the drawing tools, but only after the reviewer records its
   source and confirms the permission; the image stays in the browser and is never saved or
   published. Tracing from a copyrighted map without permission is not allowed, and the
   OpenStreetMap community guidelines say the same for contributions to OSM.
3. **Partnership requests are the fastest path for the home market.** TIA (whole site readable,
   no map published, explicit legal notice), PRN and SKP (sites unreadable by robots) and the
   German regional airports that publish static plans (NUE, HAJ, SZG, VIE) are the candidates for a
   written request: the contact pages are in the catalogue, and the request should ask for floor
   plans under a licence that permits modification and redistribution (see
   `docs/mapping-data-and-licensing.md`). Letters in English, Albanian and German, with a permission
   form, are in [`docs/data-request-kit/`](data-request-kit/README.md); they ask for IMDF first
   ([imdf-import.md](imdf-import.md)), then CAD.
4. **Finish the low-confidence entries by hand.** PRN, KFZ, BEG, SAW, STR, CDG, AMS, LHR, CGN, DTM
   and ZAG need a person with a browser: open the map page, note the format and the terms, and
   update `data/airports/map-sources.json` (keep `checkedAt` current; the CI data job validates the
   file).

## Keeping the catalogue current

* `data/airports/map-sources.json`: one entry per IATA code; only `https://` links; formats
  `interactive | pdf | image | app | other`; reuse `allowed | forbidden | unclear`; confidence
  `high | medium | low`; no personal data (the CI check rejects e-mail addresses).
* The seed sets *public map available* to yes where the catalogue lists an official map and nobody
  has set the field; every other research field stays a reviewer's decision.
* Re-run the research when an operator launches a new map or changes its terms; record the date in
  `checkedAt`.
