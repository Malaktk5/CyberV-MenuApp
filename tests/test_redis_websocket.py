"""Tests Redis Pub/Sub -> WebSocket : diffusion et isolation des commandes clients."""

import json
import uuid

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.routers.ws import CHANNEL
from tests.ws_utils import deadline, get_redis, receive_until


@pytest.fixture
def client():
    """Create a FastAPI test client."""
    return TestClient(app)


@pytest.fixture
def r():
    """Provide a Redis client and close it after the test."""
    redis_client = get_redis()
    yield redis_client
    redis_client.close()


def wait_ready(ws):
    """Un ping/pong garantit que la boucle de réception fonctionne."""
    ws.send_text("ping")

    with deadline():
        assert ws.receive_text() == "pong"


def test_message_published_in_redis_reaches_staff(login_as, r):
    """Verify that Redis messages reach an authenticated staff connection."""
    staff = login_as("serveur")
    message = f"redis-{uuid.uuid4().hex}"

    with staff.websocket_connect("/ws") as ws:
        wait_ready(ws)

        receivers = r.publish(CHANNEL, message)

        assert receivers >= 1
        assert receive_until(ws, message) == message


def test_json_payload_is_forwarded_unchanged(login_as, r):
    """Verify that JSON event payloads are forwarded unchanged."""
    staff = login_as("serveur")
    payload = json.dumps(
        {
            "type": "nouvelle_commande",
            "id": 42,
            "note": "Crème brûlée",
        },
        ensure_ascii=False,
    )

    with staff.websocket_connect("/ws") as ws:
        wait_ready(ws)
        r.publish(CHANNEL, payload)

        received = receive_until(ws, payload)

        assert json.loads(received) == {
            "type": "nouvelle_commande",
            "id": 42,
            "note": "Crème brûlée",
        }


def test_messages_arrive_in_publication_order(login_as, r):
    """Verify that messages preserve Redis publication order."""
    staff = login_as("serveur")
    tag = uuid.uuid4().hex
    messages = [f"{tag}-{i}" for i in range(3)]

    with staff.websocket_connect("/ws") as ws:
        wait_ready(ws)

        for message in messages:
            r.publish(CHANNEL, message)

        with deadline():
            received = [ws.receive_text() for _ in messages]

        assert received == messages


def test_message_reaches_every_connected_staff_client(login_as, r):
    """Verify that each connected staff client receives broadcasts."""
    staff1 = login_as("serveur")
    staff2 = login_as("gerant")
    message = f"multi-{uuid.uuid4().hex}"

    with staff1.websocket_connect("/ws") as ws1:
        with staff2.websocket_connect("/ws") as ws2:
            wait_ready(ws1)
            wait_ready(ws2)

            assert r.publish(CHANNEL, message) >= 2

            assert receive_until(ws1, message) == message
            assert receive_until(ws2, message) == message


def test_customer_receives_own_order_event(make_order, client, r):
    """Verify that a customer receives events for their own order."""
    order = make_order()
    payload = json.dumps(
        {
            "type": "order_status_changed",
            "id": order["id"],
            "statut": "preparation",
        }
    )

    with client.websocket_connect(
        f"/ws?token={order['suivi_token']}"
    ) as ws:
        wait_ready(ws)
        r.publish(CHANNEL, payload)

        received = receive_until(ws, payload)

        assert json.loads(received)["id"] == order["id"]


def test_customer_does_not_receive_another_order_event(
    make_order, client, r
):
    """Verify that customer connections cannot receive another order’s events."""
    customer_order = make_order()
    another_order = make_order()

    foreign_payload = json.dumps(
        {
            "type": "order_status_changed",
            "id": another_order["id"],
            "statut": "preparation",
        }
    )

    own_payload = json.dumps(
        {
            "type": "order_status_changed",
            "id": customer_order["id"],
            "statut": "preparation",
        }
    )

    with client.websocket_connect(
        f"/ws?token={customer_order['suivi_token']}"
    ) as ws:
        wait_ready(ws)

        r.publish(CHANNEL, foreign_payload)
        r.publish(CHANNEL, own_payload)

        # If the foreign event is incorrectly forwarded, receive_until()
        # will consume it and still find the expected own event.
        # Therefore inspect the first received event directly.
        with deadline():
            received = ws.receive_text()

        assert received == own_payload


def test_customer_does_not_receive_staff_only_events(make_order, client, r):
    """Verify that customer connections do not receive staff-only events."""
    order = make_order()

    staff_event = json.dumps(
        {
            "type": "order_created",
            "numero": "CMD-TEST",
            "statut": "recue",
        }
    )

    own_event = json.dumps(
        {
            "type": "order_paid",
            "id": order["id"],
            "numero": "CMD-TEST",
        }
    )

    with client.websocket_connect(
        f"/ws?token={order['suivi_token']}"
    ) as ws:
        wait_ready(ws)

        r.publish(CHANNEL, staff_event)
        r.publish(CHANNEL, own_event)

        with deadline():
            received = ws.receive_text()

        assert received == own_event


def test_invalid_customer_token_is_rejected(client):
    """Verify that an invalid customer tracking token is rejected."""
    with pytest.raises(Exception):
        with client.websocket_connect(
            "/ws?token=not-a-valid-token"
        ):
            pass
