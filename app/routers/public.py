from fastapi import APIRouter
from app.db import cursor

router = APIRouter(prefix="/api", tags=["public"])


@router.get("/menu")
def menu():
    """Menu client : catégories et plats non archivés (les plats indisponibles sont renvoyés pour être grisés)."""
    with cursor() as cur:
        cur.execute("""
            SELECT c.id AS cat_id, c.nom AS cat_nom, p.id, p.nom, p.description, p.prix::float AS prix,
                   p.photo_url, p.temps_preparation, p.disponible, p.menu_du_jour,
                   coalesce((
                       SELECT json_agg(
                           json_build_object('id', o.id, 'nom', o.nom, 'prix', o.prix::float)
                           ORDER BY o.id
                       )
                       FROM options_plat o WHERE o.plat_id = p.id AND o.actif
                   ), '[]'::json) AS options
            FROM categories c LEFT JOIN plats p ON p.categorie_id = c.id AND NOT p.archive
            ORDER BY c.ordre, c.id, p.ordre, p.nom""")
        rows = cur.fetchall()
    cats = {}
    for r in rows:
        c = cats.setdefault(r["cat_id"], {"id": r["cat_id"], "nom": r["cat_nom"], "plats": []})
        if r["id"]:
            fields = (
                "id", "nom", "description", "prix", "photo_url",
                "temps_preparation", "disponible", "menu_du_jour", "options",
            )
            c["plats"].append({k: r[k] for k in fields})
    return [c for c in cats.values() if c["plats"]]
