
"""F3: dining-room and hall screen."""
from fastapi import APIRouter, Depends

from app.db import cursor
from app.order_status import change_status, publish_status_event
from app.security import require_role

router = APIRouter(prefix="/api/salle", tags=["salle"])

WAITER_ONLY = Depends(require_role("serveur"))


def _etat(commandes):
    if not commandes:
        return "libre"
    if all(c["statut"] == "servie" for c in commandes):
        return "a_payer"
    return "occupee"


@router.get("/tableau")
def tableau(_user=WAITER_ONLY):
    with cursor() as cur:
        cur.execute("SELECT id, numero FROM tables_restaurant WHERE active ORDER BY numero")
        tables = cur.fetchall()
        cur.execute("""
            SELECT id, numero, mode::text AS mode, statut::text AS statut, table_id,
                   client_nom, total::float AS total, paiement_statut::text AS paiement_statut
            FROM commandes
            WHERE statut NOT IN ('annulee', 'remboursee')
              AND (statut <> 'servie' OR (mode = 'sur_place' AND paiement_statut = 'en_attente'))
            ORDER BY created_at, id
        """)
        commandes = cur.fetchall()

    for t in tables:
        t["commandes"] = [c for c in commandes if c["mode"] == "sur_place" and c["table_id"] == t["id"]]
        t["etat"] = _etat(t["commandes"])

    return {
        "tables": tables,
        "a_emporter": [c for c in commandes if c["mode"] == "a_emporter"],
    }


@router.post("/commandes/{order_id}/servie")
def servir(order_id: int, user=WAITER_ONLY):
    with cursor() as cur:
        result = change_status(cur, order_id, "servie", user)

    # Publish only after the database transaction has committed.
    publish_status_event(result)

    return result
