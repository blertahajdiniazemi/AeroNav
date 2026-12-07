"""Public API tests against the migrated + seeded aeronav_test database."""
from __future__ import annotations

API = "/api/v1"


def test_health(client):
    response = client.get(f"{API}/health")
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "ok" and body["database"] == "ok" and body["flightProvider"] == "simulated"
    assert response.headers.get("X-Request-ID")


def test_list_airports_contains_demo_and_registry(client):
    response = client.get(f"{API}/airports")
    assert response.status_code == 200
    records = {r["iata"]: r for r in response.json()}
    assert "DMO" in records
    demo = records["DMO"]
    assert demo["fictional"] is True and demo["navigationAvailable"] is True and demo["mapVersion"] == "1.0.0"
    assert demo["mappingStatus"] == "fully_mapped_verified" and demo["licensing"]["status"] == "cleared"
    assert demo["notice"]["sq"].startswith("Ky aeroport është fiktiv")
    assert demo["sources"][0]["id"] == "src_demo"
    registry = [r for r in records.values() if not r["fictional"]]
    assert registry, "registry airports should be seeded from data/airports/airports.json"
    for record in registry:
        assert record["navigationAvailable"] is False and record["mapVersion"] is None and record["fictional"] is False
        assert record["mappingStatus"] in ("basic_information", "partially_mapped", "mapping_in_progress", "navigation_unavailable")
    filtered = client.get(f"{API}/airports", params={"country": "XX"}).json()
    assert {r["iata"] for r in filtered} >= {"DMO"}


def test_search_is_multilingual_and_diacritic_insensitive(client):
    codes = {r["iata"] for r in client.get(f"{API}/airports").json()}
    if "VIE" in codes:
        results = client.get(f"{API}/airports/search", params={"q": "Vjenë", "locale": "sq"}).json()
        assert results and results[0]["iata"] == "VIE"
        assert client.get(f"{API}/airports/search", params={"q": "wien"}).json()[0]["iata"] == "VIE"
    results = client.get(f"{API}/airports/search", params={"q": "demonstrim", "locale": "sq"}).json()
    assert results and results[0]["iata"] == "DMO"
    if "MUC" in codes:
        assert client.get(f"{API}/airports/search", params={"q": "München"}).json()[0]["iata"] == "MUC"
        assert client.get(f"{API}/airports/search", params={"q": "mynih"}).json()[0]["iata"] == "MUC"
    if "PRN" in codes:
        assert client.get(f"{API}/airports/search", params={"q": "prishtina"}).json()[0]["iata"] == "PRN"
        assert client.get(f"{API}/airports/search", params={"q": "prn"}).json()[0]["iata"] == "PRN"
    assert client.get(f"{API}/airports/search", params={"q": "zzzzqqq"}).json() == []
    assert client.get(f"{API}/airports/search").status_code == 422


def test_get_airport_case_insensitive_and_not_found_envelope(client):
    assert client.get(f"{API}/airports/dmo").json()["iata"] == "DMO"
    response = client.get(f"{API}/airports/XXX")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "notFound"
    assert set(response.json()["error"]) == {"code", "message", "details"}


def test_coverage(client):
    demo = client.get(f"{API}/airports/DMO/coverage").json()
    assert demo["navigationAvailable"] is True and demo["mapVersion"] == "1.0.0" and demo["fictional"] is True
    assert demo["counts"]["gates"] >= 30 and demo["counts"]["nodes"] > 200 and demo["counts"]["edges"] > 200 and demo["counts"]["floors"] == 3
    other = next(r for r in client.get(f"{API}/airports").json() if not r["fictional"])
    coverage = client.get(f"{API}/airports/{other['iata']}/coverage").json()
    assert coverage["navigationAvailable"] is False and coverage["counts"]["gates"] == 0 and coverage["mapVersion"] is None


def test_map_unavailable_for_registry_airport(client):
    codes = {r["iata"] for r in client.get(f"{API}/airports").json()}
    target = "PRN" if "PRN" in codes else next(r["iata"] for r in client.get(f"{API}/airports").json() if not r["fictional"])
    response = client.get(f"{API}/airports/{target}/map")
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "mapUnavailable"
    route = client.post(f"{API}/navigation/route", json={"iata": target, "from": {"nodeId": "x"}, "to": {"nodeId": "y"}})
    assert route.status_code == 404 and route.json()["error"]["code"] == "mapUnavailable"


def test_published_map_with_etag_and_conditional_get(client):
    response = client.get(f"{API}/airports/DMO/map")
    assert response.status_code == 200
    assert response.headers["ETag"].startswith('"') and response.headers["Cache-Control"] == "public, max-age=300"
    assert response.headers["X-AeroNav-Map-Version"] == "1.0.0"
    package = response.json()
    assert package["schema"] == "aeronav.map-package/1" and package["version"]["status"] == "published"
    assert package["airport"]["fictional"] is True and len(package["gates"]) >= 30 and len(package["facilities"]) >= 20
    assert package["edges"][0]["from"]
    cached = client.get(f"{API}/airports/DMO/map", headers={"If-None-Match": response.headers["ETag"]})
    assert cached.status_code == 304
    download = client.get(f"{API}/maps/download", params={"iata": "DMO"})
    assert download.status_code == 200
    assert download.headers["Content-Disposition"].startswith("attachment;") and "1.0.0" in download.headers["Content-Disposition"]
    assert download.headers["X-AeroNav-Map-Version"] == "1.0.0"


def test_published_content_endpoints(client):
    terminals = client.get(f"{API}/airports/DMO/terminals").json()
    assert {t["id"] for t in terminals} == {"A", "B"}
    floors = client.get(f"{API}/airports/DMO/floors").json()
    assert [f["id"] for f in floors] == ["L0", "L1", "L2"]
    gates = client.get(f"{API}/airports/DMO/gates", params={"terminal": "A", "floor": "L1"}).json()
    assert gates and all(g["terminalId"] == "A" and g["floorId"] == "L1" for g in gates)
    facilities = client.get(f"{API}/airports/DMO/facilities", params={"category": "lounge"}).json()
    assert {f["id"] for f in facilities} == {"fac_A_L2_lounge", "fac_B_L2_lounge"}
    assert client.get(f"{API}/airports/DMO/facilities", params={"zone": "airside", "floor": "L1"}).json()


def test_route_happy_path_with_albanian_instructions(client):
    body = {"iata": "DMO", "from": {"gateCode": "A12"}, "to": {"gateCode": "B5"}, "options": {"profile": "fastest"}, "locale": "sq"}
    response = client.post(f"{API}/navigation/route", json=body)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["engine"] == "aeronav-python/1" and data["mapVersion"] == "1.0.0"
    assert data["start"] == {"kind": "manual", "nodeId": "n_gate_A12"}
    route = data["route"]
    assert route["nodeIds"][0] == "n_gate_A12" and route["nodeIds"][-1] == "n_gate_B5"
    assert route["checkpoints"][0]["id"] == "cp_skybridge_passport" and route["checkpoints"][0]["type"] == "passport"
    assert route["oneWay"] is True and route["geometry"]["type"] == "LineString"
    assert route["instructions"][0]["type"] == "depart" and route["instructions"][-1]["type"] == "arrive"
    assert route["instructions"][0]["text"].startswith("Filloni")
    assert all(i["text"] for i in route["instructions"])


def test_route_matches_fixture(client, routing_fixtures):
    case = routing_fixtures["cases"][0]
    response = client.post(f"{API}/navigation/route", json={"iata": "DMO", "from": case["from"], "to": case["to"], "options": case["options"]})
    assert response.status_code == 200
    route = response.json()["route"]
    assert route["nodeIds"] == case["expected"]["nodeIds"]
    assert abs(route["distanceM"] - case["expected"]["distanceM"]) <= 0.05
    assert [i["type"] for i in route["instructions"]] == case["expected"]["instructionTypes"]


def test_accessible_route_sugar(client, demo_graph):
    body = {"iata": "DMO", "from": {"nodeId": "n_A_L0_entrance_150_0"}, "to": {"gateCode": "B5"}}
    response = client.post(f"{API}/navigation/accessible-route", json=body)
    assert response.status_code == 200
    for edge_id in response.json()["route"]["edgeIds"]:
        assert demo_graph.edges[edge_id].type not in ("stairs", "escalator")
        assert demo_graph.edges[edge_id].accessible


def test_route_gate_not_found(client):
    response = client.post(f"{API}/navigation/route", json={"iata": "DMO", "from": {"gateCode": "A12"}, "to": {"gateCode": "Z99"}})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "gateNotFound"
    assert response.json()["error"]["details"]["gateCode"] == "Z99"


def test_route_no_route_on_oneway_test_airport(client, test_airport):
    assert test_airport["publish"][0] == 200, test_airport["publish"]
    ok = client.post(f"{API}/navigation/route", json={"iata": "TST", "from": {"nodeId": "n_T_entrance"}, "to": {"gateCode": "T1"}})
    assert ok.status_code == 200 and ok.json()["route"]["nodeIds"] == ["n_T_entrance", "n_T_corridor", "n_gate_T1"]
    assert [i["type"] for i in ok.json()["route"]["instructions"]][0] == "depart"
    response = client.post(f"{API}/navigation/route", json={"iata": "TST", "from": {"gateCode": "T1"}, "to": {"nodeId": "n_T_entrance"}})
    assert response.status_code == 404
    assert response.json()["error"]["code"] == "noRoute"


def test_route_invalid_request_envelope(client):
    response = client.post(f"{API}/navigation/route", json={"iata": "DMO", "to": {"gateCode": "B5"}})
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "invalidRequest"
    response = client.post(f"{API}/navigation/route", json={"iata": "DMO", "from": {}, "to": {"gateCode": "B5"}})
    assert response.status_code == 422


def test_flights_are_simulated_and_deterministic(client):
    first = client.get(f"{API}/flights/search", params={"flightNumber": "AN123", "date": "2026-12-07"})
    assert first.status_code == 200
    flights = first.json()
    assert len(flights) == 1
    flight = flights[0]
    assert flight["dataMode"] == "simulated" and flight["provider"] == "simulated"
    assert flight["flightNumber"] == "AN123" and flight["from"] == "DMO" and flight["to"] and flight["gate"]
    again = client.get(f"{API}/flights/AN123", params={"date": "2026-12-07"}).json()
    assert again["gate"] == flight["gate"] and again["status"] == flight["status"] and again["scheduledDeparture"] == flight["scheduledDeparture"]
    board = client.get(f"{API}/flights/search", params={"date": "2026-12-07"}).json()
    assert len(board) >= 5 and all(f["dataMode"] == "simulated" for f in board)
    assert client.get(f"{API}/flights/search", params={"flightNumber": "!!", "date": "2026-12-07"}).status_code == 422
    assert client.get(f"{API}/flights/AN123", params={"date": "not-a-date"}).status_code == 422


def test_boarding_pass_parse_never_returns_passenger_data(client):
    barcode = "M1DESMARAIS/LUC       EABC123 YULFRAAC 0834 226F001A0025 100"
    response = client.post(f"{API}/boarding-pass/parse", json={"barcode": barcode, "year": 2026})
    assert response.status_code == 200, response.text
    parsed = response.json()
    assert parsed["airline"] == "AC" and parsed["flightNumber"] == "0834" and parsed["flightDesignator"] == "AC834"
    assert parsed["from"] == "YUL" and parsed["to"] == "FRA" and parsed["seat"] == "001A" and parsed["sequence"] == 25
    assert parsed["date"] == "2026-08-14" and parsed["compartment"] == "F"
    assert "DESMARAIS" not in response.text and "LUC" not in response.text.replace("includes", "") and "ABC123" not in response.text
    bad = client.post(f"{API}/boarding-pass/parse", json={"barcode": "hello world"})
    assert bad.status_code == 422 and bad.json()["error"]["code"] == "boardingPassUnreadable"


def test_community_report_is_queued(client):
    body = {"iata": "DMO", "type": "closed_facility", "description": "The café on level 2 is closed for renovation.", "targetType": "facility", "targetId": "fac_A_L2_restaurant", "locale": "de"}
    response = client.post(f"{API}/community/report", json=body)
    assert response.status_code == 201
    assert response.json()["status"] == "queued" and response.json()["id"]
    assert client.post(f"{API}/community/report", json={**body, "type": "nonsense"}).status_code == 422
    assert client.post(f"{API}/community/report", json={**body, "iata": "XXX"}).status_code == 404
    # published data is untouched
    assert client.get(f"{API}/airports/DMO/map").headers["X-AeroNav-Map-Version"] == "1.0.0"
