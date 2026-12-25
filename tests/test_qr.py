"""Tests for table QR code generation and manager permissions."""
import pytest


def test_qr_routes_require_manager(anon, login_as):
    for url in ("/api/admin/qr/tables", "/api/admin/qr/1"):
        assert anon.get(url).status_code == 401
        for role in ("serveur", "cuisinier", "caissier"):
            assert login_as(role).get(url).status_code == 403


def test_list_table_qrs_points_to_table_query(admin):
    r = admin.get("/api/admin/qr/tables")
    assert r.status_code == 200
    tables = r.json()
    assert len(tables) >= 1
    first = tables[0]
    assert first["url"].endswith(f"/?table={first['numero']}")
    assert first["qr_url"] == f"/api/admin/qr/{first['numero']}"


def test_get_table_qr_png_and_download(admin):
    r = admin.get("/api/admin/qr/1")
    assert r.status_code == 200
    assert r.headers["content-type"] == "image/png"
    assert r.content.startswith(b"\x89PNG\r\n\x1a\n")

    dl = admin.get("/api/admin/qr/1?download=true")
    assert dl.status_code == 200
    assert "attachment" in dl.headers.get("content-disposition", "")
    assert 'filename="table-1-qr.png"' in dl.headers.get("content-disposition", "")


@pytest.mark.parametrize("table_num", [0, -1, 99999])
def test_get_table_qr_unknown_table_returns_404(admin, table_num):
    assert admin.get(f"/api/admin/qr/{table_num}").status_code == 404


def test_table_crud_and_qr_lifecycle(admin, login_as):
    assert login_as("serveur").post("/api/admin/qr/tables", json={"numero": 77, "capacite": 4}).status_code == 403

    created = admin.post("/api/admin/qr/tables", json={"numero": 77, "capacite": 6, "active": True})
    assert created.status_code == 201
    table = created.json()
    assert table["numero"] == 77 and table["capacite"] == 6 and table["active"] is True
    assert admin.get("/api/admin/qr/77").status_code == 200

    # Duplicate table number is rejected
    assert admin.post("/api/admin/qr/tables", json={"numero": 77, "capacite": 2}).status_code == 409

    # Update capacity and deactivate -> QR endpoint returns 404
    updated = admin.patch(f"/api/admin/qr/tables/{table['id']}", json={"capacite": 8, "active": False})
    assert updated.status_code == 200
    assert updated.json()["capacite"] == 8 and updated.json()["active"] is False
    assert admin.get("/api/admin/qr/77").status_code == 404

    assert admin.delete(f"/api/admin/qr/tables/{table['id']}").status_code == 204
    assert admin.patch(f"/api/admin/qr/tables/{table['id']}", json={"capacite": 2}).status_code == 404

    # Outrageous capacity or table number is rejected
    assert admin.post("/api/admin/qr/tables", json={"numero": 78, "capacite": 99}).status_code == 422
    assert admin.post("/api/admin/qr/tables", json={"numero": 999, "capacite": 4}).status_code == 422


def test_staff_qr_read_access(anon, login_as):
    assert anon.get("/api/staff/qr/tables").status_code == 401
    assert login_as("cuisinier").get("/api/staff/qr/tables").status_code == 403
    for role in ("serveur", "caissier", "gerant"):
        client = login_as(role)
        r = client.get("/api/staff/qr/tables")
        assert r.status_code == 200 and len(r.json()) >= 1
        png = client.get("/api/staff/qr/1")
        assert png.status_code == 200 and png.content.startswith(b"\x89PNG\r\n\x1a\n")
