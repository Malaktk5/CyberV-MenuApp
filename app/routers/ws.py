import asyncio
import contextlib
import json
import os
from uuid import UUID

import redis as sync_redis
import redis.asyncio as aioredis
from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from fastapi.responses import HTMLResponse

from app import config
from app.db import cursor
from app.security import read_token

router = APIRouter()

CHANNEL = "ws:broadcast"


def publish_event(event_type: str, **data) -> None:
    """Publie un événement JSON sur Redis Pub/Sub pour les clients autorisés."""
    payload = json.dumps({"type": event_type, **data}, ensure_ascii=False)
    client = sync_redis.Redis.from_url(
        os.getenv("REDIS_URL", "redis://localhost:6379"),
        decode_responses=True,
        socket_connect_timeout=0.5,
        socket_timeout=0.5,
    )
    try:
        client.publish(CHANNEL, payload)
    except Exception:
        # Redis is best-effort: an unavailable broker must not block an order.
        pass
    finally:
        client.close()


def _websocket_access(websocket: WebSocket):
    """Return ('staff', None) or ('customer', order_id); otherwise None."""
    tracking_token = websocket.query_params.get("token")

    if tracking_token is not None:
        try:
            tracking_token = str(UUID(tracking_token))
        except (TypeError, ValueError, AttributeError):
            return None

        with cursor() as cur:
            cur.execute(
                "SELECT id FROM commandes WHERE suivi_token = %s",
                (tracking_token,),
            )
            order = cur.fetchone()

        if not order:
            return None

        return "customer", order["id"]

    session = read_token(websocket.cookies.get(config.COOKIE, ""))
    if not session:
        return None

    with cursor() as cur:
        cur.execute(
            """
            SELECT id
            FROM employes
            WHERE id = %s AND actif = TRUE
            """,
            (session["id"],),
        )
        employee = cur.fetchone()

    if not employee:
        return None

    return "staff", None


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket):
    """Authenticated staff and order-specific customer WebSocket endpoint."""
    access = _websocket_access(websocket)

    if not access:
        await websocket.close(code=1008, reason="Authentification requise")
        return

    access_type, customer_order_id = access

    redis = aioredis.from_url(
        os.getenv("REDIS_URL", "redis://localhost:6379"),
        decode_responses=True,
    )
    pubsub = redis.pubsub()

    try:
        await pubsub.subscribe(CHANNEL)
        await websocket.accept()

        async def relay():
            async for item in pubsub.listen():
                if item["type"] != "message":
                    continue

                message = item["data"]

                if access_type == "customer":
                    try:
                        event = json.loads(message)
                    except (TypeError, ValueError):
                        continue

                    # Customers may only receive events belonging to their order.
                    if event.get("id") != customer_order_id:
                        continue

                    if event.get("type") not in (
                        "order_status_changed",
                        "order_paid",
                    ):
                        continue

                await websocket.send_text(message)

        task = asyncio.create_task(relay())

        try:
            while True:
                message = await websocket.receive_text()

                if message == "ping":
                    await websocket.send_text("pong")
                else:
                    # Clients are listeners, never publishers.
                    await websocket.close(
                        code=1008,
                        reason="Publication client interdite",
                    )
                    break
        except WebSocketDisconnect:
            pass
        finally:
            task.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await task

    finally:
        await pubsub.aclose()
        await redis.aclose()


TEST_PAGE = """<!DOCTYPE html>
<html lang="fr">
<head><meta charset="utf-8"><title>Test WebSocket</title></head>
<body>
  <h1>Test WebSocket</h1>
  <p>Etat : <strong id="status" style="color:red">deconnecte</strong></p>
  <p>Cette page nécessite une session employé valide.</p>
  <button id="ping">Ping</button>
  <pre id="log"></pre>
  <script>
    const proto = location.protocol === "https:" ? "wss://" : "ws://";
    const url = proto + location.host + "/ws";
    const status = document.getElementById("status");
    const log = document.getElementById("log");
    const ws = new WebSocket(url);

    ws.onopen = () => {
      status.textContent = "connecte";
      status.style.color = "green";
    };
    ws.onmessage = (event) => log.append("recu : " + event.data + "\\\\n");
    ws.onclose = () => {
      status.textContent = "deconnecte";
      status.style.color = "red";
    };
    document.getElementById("ping").onclick = () => {
      if (ws.readyState === WebSocket.OPEN) ws.send("ping");
    };
  </script>
</body>
</html>
"""


@router.get("/ws-test", response_class=HTMLResponse)
def ws_test_page():
    """Serve the public WebSocket test page."""
    return TEST_PAGE.replace("__WS_URL__", os.getenv("WS_PUBLIC_URL", ""))
