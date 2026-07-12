"""
Integration tests for the Quantum Chess signaling server.
Covers REST matchmaking endpoints and the WebSocket signaling relay.
"""

import pytest
from fastapi.testclient import TestClient

import main
from main import app


@pytest.fixture(autouse=True)
def clean_rooms():
    """Each test starts with an empty room table and fresh rate buckets."""
    main.rooms.clear()
    main._rate_buckets.clear()
    yield
    main.rooms.clear()
    main._rate_buckets.clear()


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_health(client):
    r = client.get("/api/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_root_lists_endpoints(client):
    r = client.get("/")
    assert r.status_code == 200
    assert "endpoints" in r.json()


def test_create_room_defaults_and_clamping(client):
    r = client.post("/api/rooms", json={"seed": 123, "maxSuperpositions": 99})
    assert r.status_code == 200
    data = r.json()
    assert data["player_color"] == "white"
    assert data["max_superpositions"] == 7  # clamped to 1..7
    assert len(data["room_id"]) > 0
    assert data["time_control_minutes"] == 5  # default


def test_create_room_clamps_time_control(client):
    r = client.post("/api/rooms", json={
        "seed": 1,
        "timeControl": {"minutes": 9999, "increment": 999},
    })
    data = r.json()
    assert data["time_control_minutes"] == 180  # clamped max
    assert data["time_control_increment"] == 60  # clamped max


def test_join_room_shares_xor_seed(client):
    host_seed = 0b1010
    guest_seed = 0b0110
    created = client.post("/api/rooms", json={"seed": host_seed}).json()
    room_id = created["room_id"]

    joined = client.post("/api/rooms/join", json={"room_id": room_id, "seed": guest_seed})
    assert joined.status_code == 200
    jd = joined.json()
    assert jd["player_color"] == "black"
    assert jd["game_seed"] == host_seed ^ guest_seed


def test_join_missing_room_404(client):
    r = client.post("/api/rooms/join", json={"room_id": "NOPE", "seed": 1})
    assert r.status_code == 404


def test_join_is_case_insensitive(client):
    created = client.post("/api/rooms", json={"seed": 1}).json()
    lower = created["room_id"].lower()
    r = client.post("/api/rooms/join", json={"room_id": lower, "seed": 2})
    assert r.status_code == 200


def test_open_games_lists_only_public_waiting(client):
    # Private room should NOT appear
    client.post("/api/rooms", json={"seed": 1, "isPublic": False})
    # Public room SHOULD appear once a host is connected (waiting)
    public = client.post("/api/rooms", json={"seed": 2, "isPublic": True}).json()

    # No host connected yet -> not "waiting" -> not listed
    assert client.get("/api/rooms/open").json() == []

    with client.websocket_connect(f"/ws/{public['room_id']}") as _host:
        open_games = client.get("/api/rooms/open").json()
        assert len(open_games) == 1
        assert open_games[0]["room_id"] == public["room_id"]


def test_rate_limit_blocks_room_spam(client):
    main.RATE_LIMIT_MAX  # ensure attribute exists
    last_status = 200
    # Fire more than the limit; expect a 429 eventually.
    for _ in range(main.RATE_LIMIT_MAX + 5):
        last_status = client.post("/api/rooms", json={"seed": 1}).status_code
    assert last_status == 429


def test_websocket_signaling_relay_and_disconnect(client):
    created = client.post("/api/rooms", json={"seed": 1}).json()
    room_id = created["room_id"]

    with client.websocket_connect(f"/ws/{room_id}") as host:
        hello_host = host.receive_json()
        assert hello_host["type"] == "connected"
        assert hello_host["role"] == "host"

        with client.websocket_connect(f"/ws/{room_id}") as guest:
            # Guest gets its own "connected"; host is told a peer joined
            hello_guest = guest.receive_json()
            assert hello_guest["type"] == "connected"
            assert hello_guest["role"] == "guest"

            peer_joined = host.receive_json()
            assert peer_joined["type"] == "peer_joined"

            # Relay: host -> guest
            host.send_json({"type": "offer", "sdp": "x"})
            relayed = guest.receive_json()
            assert relayed == {"type": "offer", "sdp": "x"}

            # Relay: guest -> host
            guest.send_json({"type": "answer", "sdp": "y"})
            assert host.receive_json() == {"type": "answer", "sdp": "y"}

        # Guest disconnected -> host should be notified
        notice = host.receive_json()
        assert notice["type"] == "peer_disconnected"


def test_websocket_unknown_room_closes(client):
    with pytest.raises(Exception):
        with client.websocket_connect("/ws/DOESNOTEXIST") as ws:
            ws.receive_json()
