
"""F4: cashier payments and order cancellations."""
import logging
from datetime import datetime, time

from fastapi import APIRouter, Depends, HTTPException

from app import config
from app.db import cursor
from app.order_status import change_status, publish_status_event
from app.routers.ws import publish_event
from app.security import require_role

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/caisse", tags=["caisse"])

CASHIER_ONLY = Depends(require_role("caissier"))


def _with_lines(cur, orders: list) -> list:
    """Attach its lines to each order, using a single query."""
    cur.execute(
        """
        SELECT commande_id, nom_plat, quantite, total_ligne::float AS total
        FROM lignes_commande
        WHERE commande_id = ANY(%s)
        ORDER BY id
        """,
        ([o["id"] for o in orders],),
    )
    lines = {}
    for line in cur.fetchall():
        lines.setdefault(line.pop("commande_id"), []).append(line)
    for order in orders:
        order["lignes"] = lines.get(order["id"], [])
    return orders


@router.get("/commandes")
def list_cashier_orders(_user=CASHIER_ONLY):
    """Commandes à encaisser en espèces et commandes déjà payées, les plus anciennes en premier.

    Une commande servie mais non payée reste à encaisser. Une commande servie et payée
    disparaît le lendemain.
    """
    today = datetime.combine(
        datetime.now(config.LOCAL_TZ).date(),
        time.min,
        tzinfo=config.LOCAL_TZ,
    )
    with cursor() as cur:
        cur.execute(
            """
            SELECT c.id, c.numero, c.mode::text AS mode, c.statut::text AS statut,
                   c.paiement_mode::text AS paiement_mode,
                   c.paiement_statut::text AS paiement_statut,
                   c.total::float AS total, c.client_nom, c.created_at,
                   t.numero AS table_numero
            FROM commandes c
            LEFT JOIN tables_restaurant t ON t.id = c.table_id
            WHERE c.statut NOT IN ('annulee', 'remboursee')
              AND (
                    (c.paiement_mode = 'especes' AND c.paiement_statut = 'en_attente')
                 OR (c.paiement_statut = 'paye' AND (c.statut <> 'servie' OR c.created_at >= %s))
              )
            ORDER BY c.created_at, c.id
            """,
            (today,),
        )
        orders = _with_lines(cur, cur.fetchall())

    return {
        "a_encaisser": [o for o in orders if o["paiement_statut"] == "en_attente"],
        "payees": [o for o in orders if o["paiement_statut"] == "paye"],
    }


@router.post("/commandes/{order_id}/paiement")
def validate_cash_payment(order_id: int, user=CASHIER_ONLY):
    """Valide le paiement en espèces d'une commande."""
    with cursor() as cur:
        # FOR UPDATE: a double click or a simultaneous cancellation must wait here.
        cur.execute(
            """
            SELECT numero, statut::text AS statut, paiement_mode::text AS paiement_mode,
                   paiement_statut::text AS paiement_statut, total::float AS total
            FROM commandes
            WHERE id = %s
            FOR UPDATE
            """,
            (order_id,),
        )
        order = cur.fetchone()
        if not order:
            raise HTTPException(404, "Commande introuvable")
        if order["statut"] in ("annulee", "remboursee"):
            raise HTTPException(409, "Cette commande est annulée")
        if order["paiement_mode"] != "especes":
            raise HTTPException(409, "Cette commande est payée en ligne")
        if order["paiement_statut"] != "en_attente":
            raise HTTPException(409, "Cette commande est déjà payée")

        cur.execute(
            "UPDATE commandes SET paiement_statut = 'paye' WHERE id = %s",
            (order_id,),
        )

    # Published after the commit, so that screens reload the new state.
    logger.info("Cash payment validated order_id=%s employee_id=%s", order_id, user["id"])
    publish_event("order_paid", id=order_id, numero=order["numero"])

    return {
        "id": order_id,
        "numero": order["numero"],
        "paiement_statut": "paye",
        "total": order["total"],
    }


@router.post("/commandes/{order_id}/annuler")
def cancel_order(order_id: int, user=CASHIER_ONLY):
    """Annule une commande tant qu'elle est « reçue » (un paiement déjà encaissé passe à « remboursé »)."""
    with cursor() as cur:
        result = change_status(cur, order_id, "annulee", user)

    # Publish only after the database transaction has committed.
    publish_status_event(result)

    return result
