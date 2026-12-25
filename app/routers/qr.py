"""F11: table management and QR codes in the manager and staff areas."""
import io
from typing import Optional
import psycopg2.errors as pgerr
import qrcode
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, Field
from app.db import cursor
from app.security import require_role

router = APIRouter(tags=["qr"])
_gerant_only = [Depends(require_role("gerant"))]
_staff_qr = [Depends(require_role("gerant", "serveur", "caissier"))]


class TableIn(BaseModel):
    numero: int = Field(ge=1, le=200)
    capacite: int = Field(2, ge=1, le=20)
    active: bool = True


class TableUpdate(BaseModel):
    numero: Optional[int] = Field(None, ge=1, le=200)
    capacite: Optional[int] = Field(None, ge=1, le=20)
    active: Optional[bool] = None


def build_table_url(request: Request, table_number: int) -> str:
    base = str(request.base_url).rstrip("/")
    return f"{base}/?table={table_number}"


def make_qr_png(target_url: str) -> bytes:
    qr = qrcode.QRCode(
        version=None,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=10,
        border=2,
    )
    qr.add_data(target_url)
    qr.make(fit=True)
    img = qr.make_image(fill_color="#181512", back_color="#ffffff")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _format_table(request: Request, row: dict, prefix: str = "/api/admin/qr") -> dict:
    return {
        "id": row["id"],
        "numero": row["numero"],
        "capacite": row["capacite"],
        "active": row["active"],
        "url": build_table_url(request, row["numero"]),
        "qr_url": f"{prefix}/{row['numero']}",
    }


def _serve_qr_png(table_number: int, request: Request, download: bool) -> Response:
    if table_number < 1:
        raise HTTPException(404, "Table introuvable")
    with cursor() as cur:
        cur.execute("SELECT numero FROM tables_restaurant WHERE numero = %s AND active", (table_number,))
        if not cur.fetchone():
            raise HTTPException(404, "Table introuvable")
    png = make_qr_png(build_table_url(request, table_number))
    disposition = f'attachment; filename="table-{table_number}-qr.png"' if download else "inline"
    return Response(
        content=png,
        media_type="image/png",
        headers={"Content-Disposition": disposition},
    )


@router.get("/api/admin/qr/tables", dependencies=_gerant_only)
def list_table_qrs(request: Request):
    with cursor() as cur:
        cur.execute("SELECT id, numero, capacite, active FROM tables_restaurant ORDER BY numero")
        rows = cur.fetchall()
    return [_format_table(request, r) for r in rows]


@router.post("/api/admin/qr/tables", status_code=201, dependencies=_gerant_only)
def create_table(b: TableIn, request: Request):
    try:
        with cursor() as cur:
            cur.execute(
                """INSERT INTO tables_restaurant (numero, capacite, active)
                   VALUES (%s, %s, %s)
                   RETURNING id, numero, capacite, active""",
                (b.numero, b.capacite, b.active),
            )
            row = cur.fetchone()
    except pgerr.UniqueViolation:
        raise HTTPException(409, f"La table {b.numero} existe déjà")
    return _format_table(request, row)


@router.patch("/api/admin/qr/tables/{table_id}", dependencies=_gerant_only)
def update_table(table_id: int, b: TableUpdate, request: Request):
    sets, vals = [], []
    if b.numero is not None:
        sets.append("numero = %s")
        vals.append(b.numero)
    if b.capacite is not None:
        sets.append("capacite = %s")
        vals.append(b.capacite)
    if b.active is not None:
        sets.append("active = %s")
        vals.append(b.active)
    if not sets:
        raise HTTPException(400, "Rien à modifier")
    try:
        with cursor() as cur:
            cur.execute(
                f"UPDATE tables_restaurant SET {', '.join(sets)} WHERE id = %s RETURNING id, numero, capacite, active",
                (*vals, table_id),
            )
            row = cur.fetchone()
    except pgerr.UniqueViolation:
        raise HTTPException(409, f"La table {b.numero} existe déjà")
    if not row:
        raise HTTPException(404, "Table introuvable")
    return _format_table(request, row)


@router.delete("/api/admin/qr/tables/{table_id}", status_code=204, dependencies=_gerant_only)
def delete_table(table_id: int):
    try:
        with cursor() as cur:
            cur.execute("DELETE FROM tables_restaurant WHERE id = %s", (table_id,))
            if cur.rowcount == 0:
                raise HTTPException(404, "Table introuvable")
    except pgerr.ForeignKeyViolation:
        raise HTTPException(409, "Cette table a déjà des commandes : désactivez-la plutôt que de la supprimer")


@router.get("/api/admin/qr/{table_number}", dependencies=_gerant_only)
def get_table_qr(table_number: int, request: Request, download: bool = False):
    return _serve_qr_png(table_number, request, download)


# ---------- lecture seule pour salle / caisse ----------
@router.get("/api/staff/qr/tables", dependencies=_staff_qr)
def list_staff_table_qrs(request: Request):
    with cursor() as cur:
        cur.execute("SELECT id, numero, capacite, active FROM tables_restaurant WHERE active ORDER BY numero")
        rows = cur.fetchall()
    return [_format_table(request, r, prefix="/api/staff/qr") for r in rows]


@router.get("/api/staff/qr/{table_number}", dependencies=_staff_qr)
def get_staff_table_qr(table_number: int, request: Request, download: bool = False):
    return _serve_qr_png(table_number, request, download)
