
"""Tests de la route WebSocket /ws : authentification, ping/pong et déconnexion."""

import time

import pytest
from fastapi.testclient import TestClient
from starlette.websockets import WebSocketDisconnect

from app.main import app
from app.routers.ws import CHANNEL
from tests.ws_utils import deadline, get_redis


@pytest.fixture
def client():
    return TestClient(app)


@pytest.fixture
def r():
    redis_client = get_redis()
    yield redis_client
    redis_client.close()


def numsub(redis_client):
    """Nombre d'abonnés actuellement sur le canal."""
    return redis_client.pubsub_numsub(CHANNEL)[0][1]


def test_anonymous_connection_is_rejected(client):
    with pytest.raises(WebSocketDisconnect):
        with client.websocket_connect("/ws"):
            pass


def test_authenticated_staff_can_connect(login_as):
    staff = login_as("serveur")

    with staff.websocket_connect("/ws") as ws:
        ws.send_text("ping")

        with deadline():
            assert ws.receive_text() == "pong"


def test_several_pings_on_same_connection(login_as):
    staff = login_as("serveur")

    with staff.websocket_connect("/ws") as ws:
        for _ in range(3):
            ws.send_text("ping")

            with deadline():
                assert ws.receive_text() == "pong"


def test_other_message_is_rejected(login_as):
    staff = login_as("serveur")

    with staff.websocket_connect("/ws") as ws:
        ws.send_text("unauthorized-publication")

        with pytest.raises(WebSocketDisconnect):
            with deadline():
                ws.receive_text()


def test_can_reconnect_after_disconnect(login_as):
    staff = login_as("serveur")

    for _ in range(2):
        with staff.websocket_connect("/ws") as ws:
            ws.send_text("ping")

            with deadline():
                assert ws.receive_text() == "pong"


def test_connection_subscribes_then_cleans_up_on_disconnect(login_as, r):
    staff = login_as("serveur")
    base = numsub(r)

    with staff.websocket_connect("/ws") as ws:
        for _ in range(30):
            if numsub(r) == base + 1:
                break
            time.sleep(0.1)

        assert numsub(r) == base + 1

        ws.send_text("ping")

        with deadline():
            assert ws.receive_text() == "pong"

    for _ in range(30):
        if numsub(r) == base:
            break
        time.sleep(0.1)

    assert numsub(r) == base


def test_ws_test_page_is_public(client):
    response = client.get("/ws-test")

    assert response.status_code == 200
    assert "Test WebSocket" in response.text
