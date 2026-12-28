"""Tests for the cashier screen API (/api/caisse)."""
import pytest


def listing(client):
    r = client.get("/api/caisse/commandes")
    assert r.status_code == 200
    return {key: {o["id"]: o for o in value} for key, value in r.json().items()}


def pay(client, order):
    return client.post(f"/api/caisse/commandes/{order['id']}/paiement")


def cancel(client, order):
    return client.post(f"/api/caisse/commandes/{order['id']}/annuler")


@pytest.mark.parametrize("method,path", [
    ("get", "/api/caisse/commandes"),
    ("post", "/api/caisse/commandes/1/paiement"),
    ("post", "/api/caisse/commandes/1/annuler"),
])
def test_routes_require_cashier_role(method, path, anon, login_as):
    assert getattr(anon, method)(path).status_code == 401
    for role in ("serveur", "cuisinier", "gerant"):
        assert getattr(login_as(role), method)(path).status_code == 403


def test_list_separates_amounts_due_from_paid_orders(login_as, make_order, make_plat):
    cashier = login_as("caissier")
    cash = make_order(plat=make_plat(prix=700), quantite=2)
    online = make_order(paiement_mode="en_ligne")
    served_unpaid = make_order(statut="servie", created_at="2026-01-01 10:00:00+00")
    old_served_paid = make_order(statut="servie", paiement_mode="en_ligne", created_at="2026-01-01 10:00:00+00")
    cancelled = make_order(statut="annulee")

    data = listing(cashier)
    assert data["a_encaisser"][cash["id"]]["total"] == 1400
    assert data["a_encaisser"][cash["id"]]["lignes"][0]["quantite"] == 2
    assert served_unpaid["id"] in data["a_encaisser"]
    assert online["id"] in data["payees"] and online["id"] not in data["a_encaisser"]
    shown = set(data["a_encaisser"]) | set(data["payees"])
    assert not shown & {old_served_paid["id"], cancelled["id"]}


def test_validate_cash_payment_once(login_as, make_order, get_order):
    cashier = login_as("caissier")
    order = make_order(statut="prete")

    r = pay(cashier, order)
    assert r.status_code == 200 and r.json()["paiement_statut"] == "paye"
    saved = get_order(order["id"])
    assert (saved["paiement_statut"], saved["statut"]) == ("paye", "prete")
    assert order["id"] in listing(cashier)["payees"]
    assert pay(cashier, order).status_code == 409


@pytest.mark.parametrize("kwargs", [
    {"paiement_mode": "en_ligne"},
    {"paiement_mode": "en_ligne", "paiement_statut": "en_attente"},
    {"statut": "annulee"},
])
def test_payment_refused(kwargs, login_as, make_order, get_order):
    order = make_order(**kwargs)
    assert pay(login_as("caissier"), order).status_code == 409
    assert get_order(order["id"])["paiement_statut"] == order["paiement_statut"]


def test_payment_of_unknown_order(login_as):
    assert pay(login_as("caissier"), {"id": 99999999}).status_code == 404


@pytest.mark.parametrize("paiement_mode,expected", [("especes", "en_attente"), ("en_ligne", "rembourse")])
def test_cancel_received_order(paiement_mode, expected, login_as, make_order, get_order, get_history):
    cashier = login_as("caissier")
    order = make_order(paiement_mode=paiement_mode)

    assert cancel(cashier, order).status_code == 200
    saved = get_order(order["id"])
    assert (saved["statut"], saved["paiement_statut"]) == ("annulee", expected)
    assert get_history(order["id"])[-1]["employe_id"] == cashier.employe["id"]


def test_cancel_after_cash_payment_refunds(login_as, make_order, get_order):
    cashier = login_as("caissier")
    order = make_order()
    assert pay(cashier, order).status_code == 200
    assert cancel(cashier, order).status_code == 200
    assert get_order(order["id"])["paiement_statut"] == "rembourse"


@pytest.mark.parametrize("statut", ["en_preparation", "prete", "servie", "annulee"])
def test_cancel_refused_once_not_received(statut, login_as, make_order, get_order):
    order = make_order(statut=statut)
    assert cancel(login_as("caissier"), order).status_code == 409
    assert get_order(order["id"])["statut"] == statut
