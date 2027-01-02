import pytest

from app.db import cursor


@pytest.fixture
def table(purge):
    with cursor() as cur:
        cur.execute("INSERT INTO tables_restaurant (numero, capacite) VALUES (190, 2)")
    yield 190
    purge()  # les commandes d'abord, puis la table
    with cursor() as cur:
        cur.execute("DELETE FROM tables_restaurant WHERE numero = 190")


def etat(client, numero):
    tables = client.get("/api/salle/tableau").json()["tables"]
    return next(t["etat"] for t in tables if t["numero"] == numero)


def test_salle_reservee_au_serveur(anon, login_as):
    assert anon.get("/api/salle/tableau").status_code == 401
    assert login_as("cuisinier").get("/api/salle/tableau").status_code == 403


def test_etats_et_service(login_as, make_order, table):
    serveur = login_as("serveur")
    assert etat(serveur, table) == "libre"
    order = make_order(statut="prete", table_numero=table)
    assert etat(serveur, table) == "occupee"
    assert serveur.post(f"/api/salle/commandes/{order['id']}/servie").status_code == 200
    assert etat(serveur, table) == "a_payer"


@pytest.mark.parametrize("statut", ["recue", "en_preparation"])
def test_refuse_si_pas_prete(statut, login_as, make_order):
    order = make_order(statut=statut)
    r = login_as("serveur").post(f"/api/salle/commandes/{order['id']}/servie")
    assert r.status_code == 409


def test_a_emporter(login_as, make_order, get_order):
    serveur = login_as("serveur")
    order = make_order(statut="prete", mode="a_emporter")
    ids = [c["id"] for c in serveur.get("/api/salle/tableau").json()["a_emporter"]]
    assert order["id"] in ids
    assert serveur.post(f"/api/salle/commandes/{order['id']}/servie").status_code == 200
    assert get_order(order["id"])["statut"] == "servie"
