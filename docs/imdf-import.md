# Importing IMDF archives

IMDF (Indoor Mapping Data Format) 1.0.0 is a GeoJSON-based format for indoor maps of venues such as
airports. Apple first published it for its Indoor Maps Program, and it is now OGC Community Standard
20-094. An airport operator that has taken part in an indoor-map programme, or that commissioned an
indoor-map provider, may already hold an IMDF archive of its terminals. AeroNav converts such an
archive into its import format:

* map shapes for the draft (corridors, rooms, walls, voids, restricted areas, checkpoint areas);
* floors named after the IMDF levels;
* security zones (landside / airside) taken from the pre- and post-security areas;
* **candidates** for the map editor and the routing graph generator: gates, facilities, entrances,
  doors, lifts, escalators and stairs.

The converter is a drafting aid:

* It never publishes, and it never makes anything routable by itself.
* Imported shapes go into the airport's **draft**.
* Candidates become routing nodes only when a GIS administrator places them.
* Publication still needs validation, approved sources and an on-site check.

## Licensing first

An IMDF archive carries no licence. Its terms are set by whoever supplies it: the airport operator,
or the provider that produced it under contract with the operator. In the second case the operator
may need the provider's consent to pass the data on. Before importing:

1. **Get written permission.** It must cover:
   * modification (AeroNav derives a routing graph and simplifies geometry);
   * redistribution in the app (passengers download map packages for offline use);
   * commercial use where relevant;
   * the attribution text.

   The [operator data request kit](data-request-kit/README.md) has request letters in English,
   Albanian and German.
2. **Register the supplier** in **Sources & licences** with those terms. `backend/scripts/imdf_import.py`
   prints a template. While any permission is still unknown, the source stays in review.
3. **Have a data reviewer approve the source.**

A **dry run** (*Preview conversion*) is allowed before approval. It reads the archive and reports what
an import would do, without writing anything. A reviewer can use it to judge an archive that is being
offered. The import itself is refused with `409 licenceBlocked` until the source is approved, and
publication stays blocked while any source in the draft is unapproved.

Only take an IMDF archive from someone entitled to license it. Never extract one from a map platform
(Apple Maps or any other), an app bundle or a web viewer.

## Three ways to run it

### Admin dashboard (backend mode)

1. **Data imports** → airport → source → choose the `.zip` archive. Optionally name the terminal that
   new floors belong to.
2. **Preview conversion** shows:
   * the venue and the tool that exported it;
   * the floors, and which ones will be created;
   * how many map shapes, security zones and candidates the import would bring;
   * the review items (see below) and what was not converted.
3. **Run import** writes the shapes, floors and zones into the draft and stores the candidates with the
   import record.
4. The result offers **Download candidates** and **Open the editor with these candidates**. The second
   loads them into the editor's *Candidates & graph generation* panel (section 5a of
   [adding-an-airport.md](adding-an-airport.md)).
5. From there: generate the routing graph, work through the review items, validate.

The import history shows each import's format and links its candidates.

The demo mode (no backend) cannot convert archives. Run the command line converter there and import
the GeoJSON file it writes.

### API

* `POST /api/v1/admin/maps/import` with `format=imdf`. With `format=auto` (the default) a ZIP upload is
  detected automatically.
* Add `dryRun=true` for the preview.
* `GET /api/v1/admin/maps/imports/{importId}/candidates` returns the candidates of a stored import.

See [api.md](api.md) for every field.

### Command line

```bash
python backend/scripts/imdf_import.py --input terminal-imdf.zip --out terminal.geojson
```

```bash
python backend/scripts/imdf_import.py --input ./unzipped-imdf-folder --out terminal.geojson
```

```bash
python backend/scripts/imdf_import.py --write-sample sample.zip
```

The last command writes the fictional test archive (see below).

The converter writes two files:

* `terminal.geojson`, the import file, with `floors` and `zones` members (see
  [map-package-format.md](map-package-format.md));
* `terminal.candidates.geojson`, the candidates (`--candidates` chooses another path).

It also prints the summary and the source registration template. Import the GeoJSON with `floorId`
and `kind` as the floor and kind properties, then load the candidates file in the editor.

## What is converted

| IMDF | AeroNav |
|---|---|
| `level` | Floor `L<ordinal>` (`L-1`, `L0`, `L1` …), named after the level's `name` and `short_name`, plus one `building` outline per indoor level. Levels of several buildings with the same ordinal share one floor. |
| `unit` walkway, lobby, waitingroom, unenclosedarea, footbridge, ramp, movingwalkway, platform, terrace | `corridor` (`exterior` on outdoor levels) |
| `unit` brick, column, concrete, drywall, glass, structure, wood | `wall` (polygons are imported as wall lines along their outlines) |
| `unit` opentobelow | `void` |
| `unit` nonpublic, and any unit or section with restriction `employeesonly` / `restricted` | `restricted` |
| `unit` restroom.\*, lounge, foodservice, office, storage, elevator, stairs, unspecified and the other room categories | `room` (an obstacle: facilities inside are reached through their doors). Restrooms get the category `toilets`; lounge, food service, mothers' room, first aid and smoking area get their facility category. `unspecified` units are listed in the warnings. |
| `unit` road, parking, vegetation | not converted |
| `section` security | `checkpoint_area`, category `security` |
| `section` immigration, immigration.schengen | `checkpoint_area`, category `passport` |
| `section` and `geofence` presecurity / postsecurity | security zones `landside` / `airside` |
| `section` gatearea, gatearea.holding, walkway | `corridor` |
| `section` private | `restricted` |
| `section` checkin, baggageclaim, dutyfree, carrental, information | facility candidate (a baggage hall is skipped when belts inside it are already candidates) |
| `amenity` security\*, immigration | Turns the unit it stands in into a `checkpoint_area`, unless a section already covers it. |
| `amenity` boardinggate, boardinggate.aircraft, boardinggate.bus | Gate candidate. The code comes from `alt_name` or `name` ("Gate A12" → `A12`). Gates without a recognisable code are skipped. |
| `amenity` elevator, escalator, stairs | connector candidate when it serves two or more levels |
| `amenity` entry | entrance candidate |
| `amenity` ATM, baggage services, check-in, self check-in, information, restrooms, prayer rooms, first aid, taxi, rail, bus, parking, charging … | facility candidate with the AeroNav category |
| `relationship` elevator, escalator, stairs | Connector candidate on the levels it links. Escalators with `direction: directed` become one-way (up or down). |
| connector units stacked on several levels without a relationship | inferred connector candidate (review item) |
| `occupant` (placed through its `anchor`) | Facility candidate: shop, restaurant, café, fast food, duty free, fashion, electronics, pharmacy, currency exchange, lounge, medical, prayer room … Cuisines count as restaurants. Opening hours, phone and website are kept. |
| `fixture` wall | `wall` |
| `fixture` obstruction, water, vegetation, stage | `void` |
| `fixture` baggagecarousel | baggage claim candidate |
| `kiosk` | `room` |
| `opening` pedestrian, pedestrian.transit | door candidate |
| `opening` pedestrian.principal | entrance candidate |
| `opening` with `access_control` | not converted |
| `venue`, `address`, `building`, `geofence` terminal / concourse, `manifest` | summary only: venue name and category, locality, building and terminal names, exporting tool |
| `detail`, `footprint` and every other category | not converted; listed under *Not converted* with counts |

### Names

IMDF labels are keyed by language tag. AeroNav keeps English (or the archive's default language when
English is missing), plus Albanian and German where present. Translate the other names in the editor.

### Other details

* Wheelchair access (`accessibility` contains `wheelchair`) is copied to facilities, entrances and
  doors. Lifts are marked accessible.
* A facility candidate within 2 m of another one of the same category on the same floor is dropped as a
  duplicate.
* In the converter output, every shape carries its IMDF id (`imdfId`) and category (`imdfCategory`),
  and every candidate carries its IMDF id, so it can be traced back to the archive. The draft does not
  store these ids; the import record keeps the conversion summary.

## Review items

The converter reports what IMDF cannot express. The preview and the import result list these items,
and a reviewer works through them before publishing.

| Code | Why it is reported | What to do |
|---|---|---|
| `no_security_zones` | The archive has no pre- or post-security sections or geofences. | Draw the landside and airside zones. Without zones no security checkpoint can be placed on a route. |
| `international_zones` | Passport control was found, but IMDF does not say which airside areas are international (non-Schengen). | Change those zones to `airside_international` (and arrivals to `arrivals_international`), so that routes pass passport control. Until then the generator places no passport checkpoint. |
| `customs_not_in_imdf` | IMDF has no category for customs. | Draw customs areas and arrival flows by hand. |
| `gate_status_unknown` | IMDF does not say whether a gate is in service. | Gates are created with status `unknown`. Confirm which gates are in service. |
| `escalator_direction_unknown` | An escalator has no direction. | Check on site and set one-way edges. |
| `one_way_passages` | IMDF traversal relationships (one-way passages) are not converted. | Set the one-way edges in the editor. |
| `connectors_inferred` | Lifts, escalators or stairs were inferred from units of the same kind stacked on several levels. | Check which floors they connect. |

## Limits

* Upload: 25 MiB.
* Archive: at most 256 files, 128 MiB per file, 256 MiB uncompressed and 250 000 features. These are
  guards against ZIP bombs.
* One IMDF dataset per archive. Its files may sit in one sub-folder. `__MACOSX` and hidden files are
  ignored; other files are listed as warnings.
* IMDF 1.0.0. Other manifest versions are read on a best-effort basis, with a warning. A missing
  manifest is tolerated (English is then assumed as the default language).
* An archive without `level.geojson` is refused: nothing could be placed on floors.

## Known gaps

* **Not in IMDF, decided by a reviewer:** customs, international airside areas and gate status. See the
  review items.
* **One-way passages:** traversal relationships are not converted.
* **Vertical connectors:** a lift, escalator or staircase becomes one point, placed on every level it
  serves, not one point per landing.
* **Moving walkways** become corridors: walkable in both directions, speed not modelled.
* **Fixtures** other than walls, obstructions and baggage carousels (desks, furniture) are skipped.
  The check-in area itself becomes a facility candidate.
* **Kiosks** become rooms (obstacles), not facilities.
* **Skipped and listed:** occupant categories outside the mapping, levels without an integer ordinal,
  and units without a level or a polygon.

## The fictional sample

`backend/app/gis/imdf_sample.py` builds a small, deterministic IMDF archive of a fictional
single-terminal airport, "AeroNav IMDF sample terminal (fictional)" (venue category `airport.intl`):

* three levels: a rail station on L-1, check-in and arrivals on L0, departures on L1;
* a security checkpoint between pre- and post-security sections, and a passport control;
* gates, shops, a café and toilets;
* lifts, an escalator and stairs;
* a few items the converter must skip.

It exists to test the converter and to demonstrate the flow. It is not a real place and must never be
imported under a real airport's name.

The converted sample has 41 map shapes on three floors, 4 security zones and 35 candidates (4 gates,
12 facilities, 1 entrance, 14 doors, 4 connectors). The graph generator turns it into a graph that
validates without errors. Routes from the entrance to the gates pass the security checkpoint. Passport
control is enforced only after a reviewer marks the international zones (review item
`international_zones`).

The converted files used by the end-to-end tests live in `frontend/e2e/fixtures/`. A backend test
keeps them in step with the converter.

## Other formats: evaluation

| Format | What it is | Fit for AeroNav | Status |
|---|---|---|---|
| IMDF 1.0.0 | GeoJSON: levels, units, openings, amenities, pre- and post-security sections | Closest to the map package; has airport categories | **Implemented** |
| OpenStreetMap Simple Indoor Tagging | Community data under ODbL | Converter, coverage survey and candidates exist | **Implemented** (`osm_indoor_import.py`) |
| DXF / DWG (CAD) | Architects' floor plans. Layer names differ by office; usually in a local coordinate system. | The deliverable an operator is most likely to have. Needs per-plan layer mapping and georeferencing with control points; no gates, zones or doors as data. | Not implemented. Today: georeference and convert in a desktop GIS (map layers to `kind`), then import the GeoJSON. Next candidate for a converter with a layer-mapping step. |
| IFC (BIM, ISO 16739) | Building model: storeys, spaces, doors, stairs, lifts and escalators | Good semantics for spaces, doors and vertical circulation. Files are heavy, georeferencing is often missing, and there are no airport zones. | Not implemented. Worth a converter when an operator offers a BIM model. |
| CityGML (OGC) | City and building models. Interiors were LoD4 in version 2.0; version 3.0 allows them at any level of detail. | Building shells are common; terminal interiors are rarely published. No airport semantics. | Not planned |
| IndoorGML (OGC) | Indoor cell spaces and their navigation graph | Conceptually close to the routing graph, but rarely available for real buildings | Not planned; possible later as an export format |

Recommendation: ask operators for IMDF first and CAD second, as the request kit does. Build the
DXF/DWG converter with a layer-mapping step once an operator has shared a plan under a written licence.
Building it before then would mean guessing layer conventions.
