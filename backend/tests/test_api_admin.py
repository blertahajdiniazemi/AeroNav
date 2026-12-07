"""Auth, RBAC and admin workflow tests (sources & licences, publish, rollback, import, moderation, users)."""
from __future__ import annotations

import io
import json

API = "/api/v1"


def test_login_and_me(client, admin_headers):
    me = client.get(f"{API}/auth/me", headers=admin_headers)
    assert me.status_code == 200 and me.json()["role"] == "super_admin" and me.json()["email"] == "admin@aeronav.local"
    bad = client.post(f"{API}/auth/login", json={"email": "admin@aeronav.local", "password": "wrong-password"})
    assert bad.status_code == 401 and bad.json()["error"]["code"] == "unauthorized"
    assert client.get(f"{API}/auth/me").status_code == 401
    assert client.get(f"{API}/auth/me", headers={"Authorization": "Bearer not-a-token"}).status_code == 401


def test_passenger_is_forbidden_on_admin_endpoints(client, passenger_headers):
    for path in ("/admin/airports", "/admin/sources", "/admin/research", "/admin/users", "/admin/analytics/summary", "/admin/audit"):
        response = client.get(f"{API}{path}", headers=passenger_headers)
        assert response.status_code == 403, path
        assert response.json()["error"]["code"] == "forbidden"
    rollback = client.post(f"{API}/admin/maps/rollback", headers=passenger_headers, json={"airportId": "DMO", "versionId": "x"})
    assert rollback.status_code == 403
    assert client.get(f"{API}/admin/airports").status_code == 401


def test_admin_listings(client, admin_headers):
    airports = client.get(f"{API}/admin/airports", headers=admin_headers).json()
    assert any(a["iata"] == "DMO" for a in airports)
    sources = client.get(f"{API}/admin/sources", headers=admin_headers).json()
    demo_source = next(s for s in sources if s["ref"] == "src_demo")
    assert demo_source["approvalStatus"] == "approved" and demo_source["license"] == "CC0-1.0" and demo_source["licenseId"] == "CC0-1.0"
    assert any(lic["id"] == "ODbL-1.0" for lic in client.get(f"{API}/admin/sources/licenses", headers=admin_headers).json())
    research = client.get(f"{API}/admin/research", headers=admin_headers).json()
    demo_row = next(r for r in research if r["iata"] == "DMO")
    assert demo_row["mappedGates"] >= 30 and demo_row["publicationStatus"] == "published" and demo_row["readinessScore"] == 100
    other = next(r for r in research if not r["fictional"])
    assert other["osmIndoorCoverage"] is None and other["mappedGates"] is None and other["readinessScore"] is None
    versions = client.get(f"{API}/admin/maps/versions", headers=admin_headers, params={"airportId": "DMO"}).json()
    assert len(versions) == 1 and versions[0]["status"] == "published" and versions[0]["isPublished"] is True and versions[0]["readinessScore"] == 100
    # Provenance is part of every version row (the admin UI lists sources and attribution per version).
    assert [s["id"] for s in versions[0]["sources"]] == ["src_demo"] and versions[0]["attribution"]
    detail = client.get(f"{API}/admin/maps/versions/{versions[0]['id']}", headers=admin_headers).json()
    assert detail["validationReport"]["passed"] is True and detail["package"]["schema"] == "aeronav.map-package/1"
    summary = client.get(f"{API}/admin/analytics/summary", headers=admin_headers).json()
    assert summary["dataMode"] in ("demo", "live") and summary["airports"]["published"] >= 1
    audit = client.get(f"{API}/admin/audit", headers=admin_headers, params={"action": "map.publish"}).json()
    assert audit and audit[0]["targetType"] == "map_version"
    assert audit[0]["userEmail"] == "admin@aeronav.local"
    users = client.get(f"{API}/admin/users", headers=admin_headers).json()
    assert any(u["email"] == "admin@aeronav.local" and u["role"] == "super_admin" for u in users)
    assert client.get(f"{API}/admin/partners/airport", headers=admin_headers).status_code == 200


def test_publish_is_blocked_until_the_source_is_approved(client, admin_headers, test_airport):
    assert test_airport["create"][0] == 201, test_airport["create"]
    assert test_airport["source"][0] == 201 and test_airport["source"][1]["approvalStatus"] == "pending"
    assert test_airport["draft"][0] == 200 and test_airport["draft"][1]["version"]["status"] == "draft"
    before = test_airport["validate_before_approval"][1]
    assert before["licenceBlocked"] is True and before["passed"] is False
    assert "unverified_dataset" in {e["rule"] for e in before["errors"]}
    assert before["unapprovedSources"] == ["src_test"]
    assert test_airport["publish_blocked"][0] == 409
    assert test_airport["publish_blocked"][1]["error"]["code"] == "licenceBlocked"
    assert test_airport["map_before_approval"] == 404 and test_airport["route_before_approval"] == 404
    assert test_airport["approve"][0] == 200 and test_airport["approve"][1]["approvalStatus"] == "approved" and test_airport["approve"][1]["approvedAt"]
    after = test_airport["validate_after_approval"][1]
    assert after["licenceBlocked"] is False and after["passed"] is True
    assert after["readinessScore"]["total"] > 50 and after["readinessScore"]["breakdown"]["licenseClarity"] == 20
    assert test_airport["publish"][0] == 200, test_airport["publish"]
    assert test_airport["publish"][1]["status"] == "published" and test_airport["publish"][1]["version"] == "1.0.0"
    published = client.get(f"{API}/airports/TST/map")
    assert published.status_code == 200 and published.headers["X-AeroNav-Map-Version"] == "1.0.0"
    assert published.json()["version"]["status"] == "published" and published.json()["airport"]["navigationAvailable"] is True
    coverage = client.get(f"{API}/airports/TST/coverage").json()
    assert coverage["navigationAvailable"] is True and coverage["counts"]["gates"] == 1 and coverage["licensing"]["status"] == "cleared"
    record = client.get(f"{API}/airports/TST").json()
    assert record["fictional"] is True and record["mapVersion"] == "1.0.0"
    again = client.post(f"{API}/admin/maps/publish", headers=admin_headers, json={"airportId": "TST", "version": "1.0.0"})
    assert again.status_code == 404  # no draft left after publishing


def test_draft_content_endpoints(client, admin_headers, test_airport):
    draft = client.get(f"{API}/admin/airports/TST/draft", headers=admin_headers).json()
    assert draft["version"]["status"] == "draft" and draft["version"]["version"] == "1.0.1"
    nodes_before, edges_before = len(draft["nodes"]), len(draft["edges"])
    gate = client.post(f"{API}/admin/airports/TST/gates", headers=admin_headers, json={"code": "t2", "terminalId": "T", "floorId": "L0", "zone": "landside", "coordinates": [0.1003, 0.1003], "connectToNodeId": "n_T_corridor"})
    assert gate.status_code == 201, gate.text
    assert gate.json()["code"] == "T2" and gate.json()["nodeId"] == "n_gate_T2"
    draft = client.get(f"{API}/admin/airports/TST/draft", headers=admin_headers).json()
    assert len(draft["nodes"]) == nodes_before + 1 and len(draft["edges"]) == edges_before + 1
    duplicate = client.post(f"{API}/admin/airports/TST/gates", headers=admin_headers, json={"code": "T2", "terminalId": "T", "floorId": "L0", "coordinates": [0.1, 0.1]})
    assert duplicate.status_code == 409 and duplicate.json()["error"]["code"] == "conflict"
    bad_floor = client.post(f"{API}/admin/airports/TST/gates", headers=admin_headers, json={"code": "T3", "terminalId": "T", "floorId": "L9", "coordinates": [0.1, 0.1]})
    assert bad_floor.status_code == 422 and bad_floor.json()["error"]["code"] == "invalidRequest"
    assert client.delete(f"{API}/admin/airports/TST/gates/gate_T2", headers=admin_headers).status_code == 204
    draft = client.get(f"{API}/admin/airports/TST/draft", headers=admin_headers).json()
    assert len(draft["nodes"]) == nodes_before and len(draft["edges"]) == edges_before
    floor = client.post(f"{API}/admin/airports/TST/floors", headers=admin_headers, json={"level": 1})
    assert floor.status_code == 201 and floor.json()["id"] == "L1" and floor.json()["name"]["sq"]
    assert client.delete(f"{API}/admin/airports/TST/floors/L1", headers=admin_headers).status_code == 204
    terminal = client.post(f"{API}/admin/airports/TST/terminals", headers=admin_headers, json={"code": "U", "name": {"en": "Terminal U", "sq": "Terminali U", "de": "Terminal U"}, "floorIds": ["L0"]})
    assert terminal.status_code == 201 and terminal.json()["id"] == "U"
    assert client.delete(f"{API}/admin/airports/TST/terminals/U", headers=admin_headers).status_code == 204
    assert client.get(f"{API}/admin/airports/TST/gates", headers=admin_headers).json()[0]["code"] == "T1"
    # the published package is untouched by draft edits
    assert client.get(f"{API}/airports/TST/gates").json() == [g for g in client.get(f"{API}/airports/TST/map").json()["gates"]]


def test_geojson_import_into_draft(client, admin_headers, test_airport):
    collection = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"kind": "corridor", "floorId": "L0", "terminalId": "T"}, "geometry": {"type": "Polygon", "coordinates": [[[0.0999, 0.09995], [0.1007, 0.09995], [0.1007, 0.10005], [0.0999, 0.10005], [0.0999, 0.09995]]]}},
        {"type": "Feature", "properties": {"kind": "room", "floorId": "L0", "name": {"en": "Imported room", "sq": "Dhomë e importuar", "de": "Importierter Raum"}}, "geometry": {"type": "Polygon", "coordinates": [[[0.1004, 0.10012], [0.1006, 0.10012], [0.1006, 0.10018], [0.1004, 0.10018], [0.1004, 0.10012]]]}},
        {"type": "Feature", "properties": {"kind": "wall", "floorId": "L0"}, "geometry": {"type": "LineString", "coordinates": [[0.0999, 0.1005], [0.1007, 0.1005]]}},
        {"type": "Feature", "properties": {"kind": "room", "floorId": "L0"}, "geometry": {"type": "Point", "coordinates": [0.1, 0.1]}},
    ]}
    files = {"file": ("test.geojson", io.BytesIO(json.dumps(collection).encode()), "application/geo+json")}
    data = {"airportId": "TST", "sourceId": "src_test", "floorProperty": "floorId", "kindProperty": "kind", "mode": "merge"}
    response = client.post(f"{API}/admin/maps/import", headers=admin_headers, files=files, data=data)
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["featuresImported"] == 3 and body["featuresSkipped"] == 1 and body["warnings"]
    draft = client.get(f"{API}/admin/airports/TST/draft", headers=admin_headers).json()
    kinds = sorted(f["properties"]["kind"] for f in draft["features"]["features"])
    assert kinds == ["building", "corridor", "room", "wall"]
    validation = client.post(f"{API}/admin/maps/validate", headers=admin_headers, json={"airportId": "TST"}).json()
    assert validation["passed"] is True and validation["licenceBlocked"] is False
    pending = client.post(f"{API}/admin/sources", headers=admin_headers, json={"ref": "src_pending", "name": "Pending dataset", "license": "unknown"})
    assert pending.status_code == 201
    files = {"file": ("test.geojson", io.BytesIO(json.dumps(collection).encode()), "application/geo+json")}
    blocked = client.post(f"{API}/admin/maps/import", headers=admin_headers, files=files, data={**data, "sourceId": "src_pending"})
    assert blocked.status_code == 409 and blocked.json()["error"]["code"] == "licenceBlocked"
    files = {"file": ("broken.geojson", io.BytesIO(b"{not json"), "application/geo+json")}
    broken = client.post(f"{API}/admin/maps/import", headers=admin_headers, files=files, data=data)
    assert broken.status_code == 422 and broken.json()["error"]["code"] == "invalidGeometry"
    imports_audit = client.get(f"{API}/admin/audit", headers=admin_headers, params={"action": "map.import"}).json()
    assert imports_audit and imports_audit[0]["details"]["imported"] == 3
    history = client.get(f"{API}/admin/maps/imports", headers=admin_headers, params={"airportId": "TST"}).json()
    assert history and history[0]["importId"] == body["importId"] and history[0]["featuresImported"] == 3 and history[0]["featuresSkipped"] == 1
    assert history[0]["sourceRef"] == "src_test" and history[0]["status"] == "completed" and history[0]["fileName"] == "test.geojson" and history[0]["draftVersionId"] == body["draftVersionId"]
    assert client.get(f"{API}/admin/maps/imports", headers=admin_headers, params={"airportId": "NOPE"}).status_code == 404


def test_publish_second_version_then_rollback_restores_first(client, admin_headers, passenger_headers, test_airport):
    facility = client.post(f"{API}/admin/airports/TST/facilities", headers=admin_headers, json={
        "category": "cafe", "name": {"en": "Test café", "sq": "Kafene testuese", "de": "Testcafé"}, "terminalId": "T", "floorId": "L0", "zone": "landside",
        "coordinates": [0.1003, 0.09997], "wheelchair": "yes", "connectToNodeId": "n_T_corridor", "source": "src_test",
    })
    assert facility.status_code == 201, facility.text
    second = client.post(f"{API}/admin/maps/publish", headers=admin_headers, json={"airportId": "TST", "version": "1.1.0", "changelog": "adds a café"})
    assert second.status_code == 200, second.text
    assert client.get(f"{API}/airports/TST/map").headers["X-AeroNav-Map-Version"] == "1.1.0"
    assert len(client.get(f"{API}/airports/TST/facilities").json()) == 1
    versions = {v["version"]: v for v in client.get(f"{API}/admin/maps/versions", headers=admin_headers, params={"airportId": "TST"}).json()}
    assert versions["1.0.0"]["status"] == "archived" and versions["1.1.0"]["status"] == "published" and versions["1.1.0"]["isPublished"]
    duplicate = client.post(f"{API}/admin/maps/publish", headers=admin_headers, json={"airportId": "TST", "version": "1.1.0"})
    assert duplicate.status_code == 404  # no draft; a draft with an existing version string would be 409
    # Only super_admin may roll back
    register = client.post(f"{API}/auth/register", json={"email": "gis@example.test", "password": "gis-admin-pass-123"})
    gis_id = register.json()["user"]["id"]
    assert client.put(f"{API}/admin/users/{gis_id}/role", headers=admin_headers, json={"role": "gis_admin"}).json()["role"] == "gis_admin"
    gis_headers = {"Authorization": f"Bearer {client.post(f'{API}/auth/login', json={'email': 'gis@example.test', 'password': 'gis-admin-pass-123'}).json()['accessToken']}"}
    assert client.get(f"{API}/admin/airports", headers=gis_headers).status_code == 200
    assert client.get(f"{API}/admin/users", headers=gis_headers).status_code == 403
    denied = client.post(f"{API}/admin/maps/rollback", headers=gis_headers, json={"airportId": "TST", "versionId": versions["1.0.0"]["id"]})
    assert denied.status_code == 403
    rollback = client.post(f"{API}/admin/maps/rollback", headers=admin_headers, json={"airportId": "TST", "versionId": versions["1.0.0"]["id"]})
    assert rollback.status_code == 200, rollback.text
    assert rollback.json()["version"] == "1.0.0" and rollback.json()["isPublished"] is True
    assert client.get(f"{API}/airports/TST/map").headers["X-AeroNav-Map-Version"] == "1.0.0"
    assert client.get(f"{API}/airports/TST/facilities").json() == []
    assert client.get(f"{API}/airports/TST").json()["mapVersion"] == "1.0.0"
    versions = {v["version"]: v for v in client.get(f"{API}/admin/maps/versions", headers=admin_headers, params={"airportId": "TST"}).json()}
    assert versions["1.1.0"]["status"] == "rolled_back" and versions["1.0.0"]["status"] == "published"
    assert client.post(f"{API}/admin/maps/rollback", headers=admin_headers, json={"airportId": "TST", "versionId": versions["1.0.0"]["id"]}).status_code == 409
    assert client.post(f"{API}/admin/maps/rollback", headers=admin_headers, json={"airportId": "TST", "versionId": "nope"}).status_code == 404
    audit = client.get(f"{API}/admin/audit", headers=admin_headers, params={"action": "map.rollback"}).json()
    assert audit and audit[0]["details"]["version"] == "1.0.0"
    assert client.post(f"{API}/navigation/route", json={"iata": "TST", "from": {"nodeId": "n_T_entrance"}, "to": {"gateCode": "T1"}}).json()["mapVersion"] == "1.0.0"


def test_research_update_keeps_unknowns_null(client, admin_headers):
    target = next(r for r in client.get(f"{API}/admin/research", headers=admin_headers).json() if not r["fictional"])
    assert "osmSurvey" in target and "mapSources" in target  # survey and published-map catalogue are read-only companions
    response = client.put(f"{API}/admin/research/{target['iata']}", headers=admin_headers, json={"osmIndoorCoverage": "partial", "developmentPriority": 2})
    assert response.status_code == 200
    body = response.json()
    assert body["osmIndoorCoverage"] == "partial" and body["developmentPriority"] == 2
    assert body["mappedGates"] is None and body["floorPlansAvailable"] is None and body["readinessScore"] is None
    assert client.put(f"{API}/admin/research/{target['iata']}", headers=admin_headers, json={"osmIndoorCoverage": "excellent"}).status_code == 422


def test_sources_crud_and_role_rules(client, admin_headers):
    created = client.post(f"{API}/admin/sources", headers=admin_headers, json={"name": "OpenStreetMap extract (fictional test)", "licenseId": "ODbL-1.0", "url": "https://example.test/osm", "attributionText": "© OpenStreetMap contributors"})
    assert created.status_code == 201, created.text
    body = created.json()
    assert body["approvalStatus"] == "pending" and body["attributionRequired"] is True and body["license"].startswith("Open Data Commons")
    updated = client.put(f"{API}/admin/sources/{body['id']}", headers=admin_headers, json={"approvalStatus": "approved", "completeness": 60})
    assert updated.status_code == 200 and updated.json()["approvalStatus"] == "approved" and updated.json()["approvedAt"] and updated.json()["completeness"] == 60
    rejected = client.put(f"{API}/admin/sources/{body['ref']}", headers=admin_headers, json={"approvalStatus": "rejected"})
    assert rejected.json()["approvalStatus"] == "rejected" and rejected.json()["approvedAt"] is None
    assert client.post(f"{API}/admin/sources", headers=admin_headers, json={"ref": body["ref"], "name": "dup"}).status_code == 409
    assert client.post(f"{API}/admin/sources", headers=admin_headers, json={"name": "bad licence", "licenseId": "NOPE"}).status_code == 422


def test_user_role_management(client, admin_headers):
    users = client.get(f"{API}/admin/users", headers=admin_headers).json()
    admin = next(u for u in users if u["email"] == "admin@aeronav.local")
    self_change = client.put(f"{API}/admin/users/{admin['id']}/role", headers=admin_headers, json={"role": "passenger"})
    assert self_change.status_code == 409
    assert client.put(f"{API}/admin/users/00000000-0000-0000-0000-000000000000/role", headers=admin_headers, json={"role": "passenger"}).status_code == 404
    assert client.put(f"{API}/admin/users/{admin['id']}/role", headers=admin_headers, json={"role": "king"}).status_code == 422


def test_moderation_queue(client, admin_headers):
    report = client.post(f"{API}/community/report", json={"iata": "DMO", "type": "wrong_directions", "description": "Arrow points the wrong way near gate A3.", "targetType": "gate", "targetId": "gate_A3", "locale": "sq"}).json()
    queue = client.get(f"{API}/admin/community/reports", headers=admin_headers, params={"status": "queued"}).json()
    assert any(r["id"] == report["id"] and r["iata"] == "DMO" for r in queue)
    assert any(r["id"] == report["id"] for r in queue)
    decision = client.put(f"{API}/admin/community/reports/{report['id']}", headers=admin_headers, json={"status": "approved", "notes": "Verified on site plan."})
    assert decision.status_code == 200 and decision.json()["status"] == "approved" and decision.json()["reviews"][0]["decision"] == "approved"
    assert client.put(f"{API}/admin/community/reports/not-a-uuid", headers=admin_headers, json={"status": "rejected"}).status_code == 404


def test_preferences_and_account_deletion(client):
    register = client.post(f"{API}/auth/register", json={"email": "temp@example.test", "password": "temporary-pass-123", "preferredLocale": "de"})
    assert register.status_code == 201
    headers = {"Authorization": f"Bearer {register.json()['accessToken']}"}
    assert client.post(f"{API}/auth/register", json={"email": "temp@example.test", "password": "temporary-pass-123"}).status_code == 409
    prefs = client.get(f"{API}/auth/me/preferences", headers=headers).json()
    assert prefs["preferredLocale"] == "de" and prefs["favoriteAirports"] == []
    updated = client.put(f"{API}/auth/me/preferences", headers=headers, json={**prefs, "preferredLocale": "sq", "walkingSpeedMps": 1.0, "favoriteAirports": ["dmo"], "accessibility": {"wheelchair": True}})
    assert updated.status_code == 200, updated.text
    assert updated.json()["favoriteAirports"] == ["DMO"] and updated.json()["preferredLocale"] == "sq" and updated.json()["accessibility"] == {"wheelchair": True}
    assert client.get(f"{API}/auth/me", headers=headers).json()["preferredLocale"] == "sq"
    assert client.put(f"{API}/auth/me/preferences", headers=headers, json={**prefs, "favoriteAirports": ["ZZZ"]}).status_code == 422
    assert client.delete(f"{API}/auth/me", headers=headers).status_code == 204
    assert client.get(f"{API}/auth/me", headers=headers).status_code == 401
    assert client.post(f"{API}/auth/login", json={"email": "temp@example.test", "password": "temporary-pass-123"}).status_code == 401


def test_airport_crud(client, admin_headers):
    created = client.post(f"{API}/admin/airports", headers=admin_headers, json={"iata": "ZZT", "name": "Scratch Field", "city": "Nowhere", "country": "Fictional", "countryCode": "XX", "fictional": True, "operatingStatus": "fictional"})
    assert created.status_code == 201 and created.json()["id"] == "zzt"
    assert client.post(f"{API}/admin/airports", headers=admin_headers, json={"iata": "ZZT", "name": "Dup", "city": "x", "country": "y", "countryCode": "XX"}).status_code == 409
    updated = client.put(f"{API}/admin/airports/ZZT", headers=admin_headers, json={"name": "Scratch Field Renamed", "latitude": 1.5, "longitude": 2.5})
    assert updated.status_code == 200 and updated.json()["name"] == "Scratch Field Renamed" and updated.json()["coordinates"] == [2.5, 1.5]
    assert client.get(f"{API}/airports/ZZT").json()["name"] == "Scratch Field Renamed"
    assert client.get(f"{API}/admin/airports/zzt/draft", headers=admin_headers).json()["version"]["version"] == "0.1.0"
    assert client.delete(f"{API}/admin/airports/ZZT", headers=admin_headers).status_code == 204
    assert client.get(f"{API}/airports/ZZT").status_code == 404
    assert client.get(f"{API}/admin/airports/ZZT", headers=admin_headers).status_code == 404


def test_user_invitation_returns_a_one_time_temporary_password(client, admin_headers):
    invited = client.post(f"{API}/admin/users", headers=admin_headers, json={"email": "Reviewer@Example.org", "role": "data_reviewer"})
    assert invited.status_code == 201, invited.text
    body = invited.json()
    assert body["email"] == "reviewer@example.org" and body["role"] == "data_reviewer" and len(body["temporaryPassword"]) >= 12
    login = client.post(f"{API}/auth/login", json={"email": "reviewer@example.org", "password": body["temporaryPassword"]})
    assert login.status_code == 200 and login.json()["user"]["role"] == "data_reviewer"
    assert all("temporaryPassword" not in u for u in client.get(f"{API}/admin/users", headers=admin_headers).json())
    duplicate = client.post(f"{API}/admin/users", headers=admin_headers, json={"email": "reviewer@example.org", "role": "gis_admin"})
    assert duplicate.status_code == 409 and duplicate.json()["error"]["code"] == "conflict"
    assert client.post(f"{API}/admin/users", headers=admin_headers, json={"email": "not-an-email", "role": "gis_admin"}).status_code == 422
    assert client.post(f"{API}/admin/users", headers=admin_headers, json={"email": "x@example.org", "role": "king"}).status_code == 422
    audit = client.get(f"{API}/admin/audit", headers=admin_headers, params={"action": "user.invite"}).json()
    assert audit and audit[0]["userEmail"] == "admin@aeronav.local" and audit[0]["targetId"] == body["id"]


def test_password_change_requires_the_current_password(client, admin_headers):
    register = client.post(f"{API}/auth/register", json={"email": "changer@example.test", "password": "first-password-123", "preferredLocale": "en"})
    assert register.status_code == 201, register.text
    headers = {"Authorization": f"Bearer {register.json()['accessToken']}"}
    wrong = client.put(f"{API}/auth/me/password", headers=headers, json={"currentPassword": "not-the-password", "newPassword": "second-password-456"})
    assert wrong.status_code == 400 and wrong.json()["error"]["code"] == "invalidPassword"
    assert client.put(f"{API}/auth/me/password", headers=headers, json={"currentPassword": "first-password-123", "newPassword": "short"}).status_code == 422
    assert client.put(f"{API}/auth/me/password", json={"currentPassword": "first-password-123", "newPassword": "second-password-456"}).status_code == 401
    changed = client.put(f"{API}/auth/me/password", headers=headers, json={"currentPassword": "first-password-123", "newPassword": "second-password-456"})
    assert changed.status_code == 204, changed.text
    assert client.post(f"{API}/auth/login", json={"email": "changer@example.test", "password": "first-password-123"}).status_code == 401
    assert client.post(f"{API}/auth/login", json={"email": "changer@example.test", "password": "second-password-456"}).status_code == 200
    audit = client.get(f"{API}/admin/audit", headers=admin_headers, params={"action": "auth.password_change"}).json()
    assert any(entry["targetId"] == register.json()["user"]["id"] and entry["userEmail"] == "changer@example.test" for entry in audit)


def test_generate_graph_from_corridors(client, admin_headers, test_airport):
    # TST starts with a hand-made graph; drawing a corridor through the building lets the generator add a skeleton
    draft = client.get(f"{API}/admin/airports/TST/draft", headers=admin_headers).json()
    draft["features"]["features"].append({"type": "Feature", "properties": {"kind": "corridor", "floorId": "L0", "terminalId": "T"}, "geometry": {"type": "Polygon", "coordinates": [[[0.0999, 0.09997], [0.1007, 0.09997], [0.1007, 0.10003], [0.0999, 0.10003], [0.0999, 0.09997]]]}})
    assert client.put(f"{API}/admin/airports/TST/draft", headers=admin_headers, json=draft).status_code == 200
    candidates = {"type": "FeatureCollection", "features": [
        {"type": "Feature", "properties": {"candidate": "facility", "category": "cafe", "levels": [0], "name": "Corner café", "osmId": "node/1"}, "geometry": {"type": "Point", "coordinates": [0.1004, 0.10002]}},
        {"type": "Feature", "properties": {"candidate": "gate", "code": "T9", "levels": [0], "osmId": "node/2"}, "geometry": {"type": "Point", "coordinates": [0.1002, 0.09998]}},
        {"type": "Feature", "properties": {"candidate": "gate", "levels": [0], "osmId": "node/3"}, "geometry": {"type": "Point", "coordinates": [0.1002, 0.09999]}},
    ]}
    response = client.post(f"{API}/admin/maps/generate-graph", headers=admin_headers, json={"airportId": "TST", "candidates": candidates, "sourceRef": "src_test"})
    assert response.status_code == 200, response.text
    body = response.json()
    report = body["report"]
    assert report["nodesCreated"] > 0 and report["edgesCreated"] > 0
    assert report["gatesCreated"] == 1 and report["facilitiesCreated"] == 1
    assert any(u["reason"] == "gate without ref" for u in report["unattached"])
    draft = body["draft"]
    assert draft["version"]["status"] == "draft" and body["draftVersionId"]
    assert {g["code"] for g in draft["gates"]} == {"T1", "T9"}
    new_gate = next(g for g in draft["gates"] if g["code"] == "T9")
    assert new_gate["status"] == "unknown" and new_gate["nodeId"].startswith("auto_")
    assert draft["facilities"][0]["source"] == "src_test" and draft["facilities"][0]["nodeId"].startswith("auto_")
    # the hand-made nodes survive and the whole graph is connected to the original entrance
    assert {"n_T_entrance", "n_T_corridor", "n_gate_T1"} <= {n["id"] for n in draft["nodes"]}
    validation = client.post(f"{API}/admin/maps/validate", headers=admin_headers, json={"airportId": "TST"}).json()
    rules = {i["rule"] for i in validation["errors"]}
    assert not rules & {"edge_crosses_wall", "gate_without_node", "disconnected_nodes", "unreachable_gate"}, validation["errors"]
    route = client.post(f"{API}/navigation/route", json={"iata": "TST", "from": {"nodeId": "n_T_entrance"}, "to": {"gateCode": "T9"}})
    # the draft is not published: the public route endpoint still serves the published version without T9
    assert route.status_code in (404, 409, 422)
    # running it again replaces the generated graph instead of stacking a second one
    again = client.post(f"{API}/admin/maps/generate-graph", headers=admin_headers, json={"airportId": "TST", "candidates": candidates})
    assert again.status_code == 200
    assert again.json()["report"]["nodesRemoved"] == report["nodesCreated"]
    assert len([g for g in again.json()["draft"]["gates"] if g["code"] == "T9"]) == 1
    audit = client.get(f"{API}/admin/audit", headers=admin_headers, params={"action": "map.generate_graph"}).json()
    assert audit and audit[0]["details"]["nodesCreated"] == again.json()["report"]["nodesCreated"]
    # a package without any geometry on the requested floor is refused
    nothing = client.post(f"{API}/admin/maps/generate-graph", headers=admin_headers, json={"airportId": "TST", "floorIds": ["L9"]})
    assert nothing.status_code == 422 and nothing.json()["error"]["code"] == "invalidGeometry"
    # cleanup: restore the original hand-made package for the tests that follow
    original = client.get(f"{API}/admin/airports/TST/draft", headers=admin_headers).json()
    original["nodes"] = [n for n in original["nodes"] if not n["id"].startswith("auto_")]
    original["edges"] = [e for e in original["edges"] if not e["id"].startswith("autoe_")]
    original["gates"] = [g for g in original["gates"] if g["code"] == "T1"]
    original["facilities"] = []
    original["checkpoints"] = []
    original["features"]["features"] = [f for f in original["features"]["features"] if f["properties"]["kind"] != "corridor"]
    assert client.put(f"{API}/admin/airports/TST/draft", headers=admin_headers, json=original).status_code == 200
