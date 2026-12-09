# Operator data request kit

For every real airport in the registry, the cleanest source of an indoor map is the airport operator.
This kit asks an operator for terminal plans under a licence AeroNav can work with. It has one letter
per language:

* [request-en.md](request-en.md) (English)
* [request-sq.md](request-sq.md) (Albanian)
* [request-de.md](request-de.md) (German)

Each letter has a permission form as an annex. The form's fields match the sources & licences registry
(`commercialUse`, `redistribution`, `modification`, `attributionRequired`, `attributionText`), so the
answer can be registered as it stands.

The letters were written during development. Have a native speaker proofread the Albanian and German
versions before sending.

## Before sending

1. **Find the right recipient.** The research dashboard shows the operator's contact page where one was
   found (`data/airports/map-sources.json`, field `partnerContactPage`):
   * **TIA:** the operator's contact page is in the catalogue.
   * **SKP:** the catalogue has a press-contacts page; its operator entry has medium confidence.
   * **PRN:** the catalogue has no verified operator or contact page, because the website blocks
     automated readers. Look both up by hand.

   Prefer a named contact in operations, terminal management or digital services over a general
   inbox.
2. **Fill in every placeholder** in square brackets, and delete the optional paragraphs that do not
   apply. Send the letter from an address of your organisation, not a personal one.
3. **Do not add claims the platform cannot back up.** Leave out user numbers, partner names,
   testimonials and coverage figures. AeroNav is a prototype: it has a fictional demonstration airport
   and basic information for real airports, and the letter says so.
4. **Keep a record:** date sent, recipient and the operator's answer. The answer is what the data
   source is registered with.

## What the letter asks for

**Passenger areas only.** The letter names the passenger areas: entrances, check-in, security and
passport control as passengers see them, airside waiting areas, gates, baggage reclaim, customs and
arrivals. It asks the operator not to send staff-only areas, technical rooms or anything its security
programme treats as sensitive.

**Formats, in order of preference:**

1. **IMDF** (Indoor Mapping Data Format), if the operator or one of its providers already has an
   export. AeroNav imports it directly; see [imdf-import.md](../imdf-import.md).
2. **CAD** (DWG/DXF) with a layer list, georeferenced or with reference points.
3. **BIM** (IFC), if a model exists.
4. **Scaled PDF plans**, which have to be traced by hand.

**Supporting facts:** level names as signposted; gate numbering; where passport control and customs
are; lifts, escalators and accessible toilets; and a contact for questions and for checking the draft.

**Rights, confirmed in writing:**

* modification (deriving a walking network and simplifying geometry);
* redistribution in the app, including offline download;
* commercial use, or an explicit limitation;
* the attribution text;
* duration and termination;
* who holds the rights. When an architect or a map provider made the plans, the operator may need
  their consent.

**AeroNav's commitments, which match how the platform works:**

* The data is used only for passenger navigation.
* Nothing is published automatically. Every version passes validation and a licence check, and a
  source without approved terms blocks publication.
* The operator reviews the draft before publication and can have it corrected or withdrawn.
* Restricted areas are used only to keep routes out of them.
* The attribution the operator chooses is displayed.

## When the answer arrives

1. Register the operator as a source in **Sources & licences**. Record exactly the permissions it
   granted: an unanswered question stays "unknown" and keeps the source in review. For an IMDF
   archive, `backend/scripts/imdf_import.py` prints a registration template.
2. A data reviewer approves the source, if the terms allow AeroNav's use.
3. Import:
   * **IMDF:** run *Preview conversion* first, then import.
   * **CAD:** georeference and convert it to GeoJSON first.

   Then build and check the routing graph as described in
   [adding-an-airport.md](../adding-an-airport.md).
4. Send the operator the draft for review. Publish only after their approval and an on-site check.

If the operator declines, record that in the research dashboard's notes. Do not fall back on the plans
the airport publishes on its website: they are protected (see
[mapping-research.md](../mapping-research.md)).
