# Testing

This project is verified at three levels: **automated unit/integration tests**, **live smoke tests**, and a **manual end-to-end checklist** for the browser-only peer-to-peer gameplay.

---

## 1. Automated tests (run in CI on every push/PR)

### Client — engine & logic (Vitest)
```bash
cd client
npm test            # run once
npm run test:watch  # watch mode
npm run test:coverage
```
`src/engine/ChessEngine.test.ts` (20 tests) covers the engine that actually ships:
- coordinate round-trips, initial setup, turn alternation
- legal/illegal classical moves, captures, promotion plumbing
- castling (king + rook both move)
- **checkmate** detection (Fool's mate → `black_wins`)
- quantum **split**: 50/50 superposition, king/pawn/enemy-square/duplicate/limit/quantum-off rejections
- **deterministic collapse**: same seed → same outcome; both capture *and* escape outcomes reachable; piece removed on capture, survives + relocates on escape
- board rendering priority and quantum-FEN serialization

### Server — signaling & matchmaking (pytest)
```bash
cd server
pip install -r requirements.txt -r requirements-dev.txt
pytest
```
`test_main.py` (11 tests) covers:
- health/root endpoints
- room creation with clamping (superpositions 1–7, time control)
- join → shared XOR seed, case-insensitive room codes, 404 on missing
- open-games listing (public-and-waiting only)
- **per-IP rate limiting** (429 on room spam)
- **WebSocket signaling end-to-end**: two peers connect, `peer_joined`, bidirectional relay, `peer_disconnected` on drop
- unknown room closes the socket

### Also enforced in CI
`npm run typecheck`, `npm run lint`, `npm run build` (client) — see `.github/workflows/ci.yml`.

---

## 2. Live smoke test (local)

```bash
# Terminal 1
cd server && uvicorn main:app --port 8000
# Terminal 2
cd client && npm run dev
```
Verified flow (also scripted during development):
- `GET /api/health` → `{"status":"ok"}`
- `POST /api/rooms` clamps settings and returns a room code
- `POST /api/rooms/join` returns the XOR-combined game seed
- production build (`npm run build` + `npm run preview`) serves with relative asset paths (works on a GitHub Pages subpath)

---

## 3. Manual end-to-end checklist (two browsers)

WebRTC data channels only exist in a real browser, so the full P2P game is verified manually. Open the client in **two windows** (e.g. a normal window + an incognito window), or two devices.

> Tip: run the server locally and the client via `npm run dev` in both windows.

**Connection**
- [ ] Window A: Create Room → a room code appears.
- [ ] Window B: enter the code → Join. Both windows show "Connected / Game started".
- [ ] Public game: create with "public" on → it appears in Window B's **Open Challenges**; joining works.

**Classical play**
- [ ] A move made in Window A appears in Window B (and vice-versa).
- [ ] Turn indicator flips correctly; you can't move on the opponent's turn.
- [ ] Castling moves both king and rook on both screens.
- [ ] Pawn reaching the last rank promotes (to a queen) on both screens.
- [ ] Check shows the "⚠️ Check!" warning; **checkmate** ends the game with the correct winner on both screens.

**Quantum play**
- [ ] Click **⚛️ Split Move**, pick a Queen/Rook/Bishop/Knight and two empty targets → the piece renders on both squares with 50% badges on both screens.
- [ ] Kings/pawns can't split; you can't split onto an enemy piece.
- [ ] Capture a superposed piece: sometimes it's **captured**, sometimes it **escapes** — and the outcome is identical on both screens (deterministic collapse).

**Clocks & endgame**
- [ ] Clocks tick for the side to move; increment is added after a move.
- [ ] Let one clock hit 0 → both screens agree the flagged player lost on time (**timeout** message).
- [ ] Resign → opponent sees the win.
- [ ] Rematch → colors swap, clocks reset, new game starts on both screens.
- [ ] Close one window → the other shows "Connection Lost".

---

## Known limitation (documented, not a regression)

Check/checkmate/stalemate are evaluated by chess.js, which only tracks **one branch** of a superposed piece. In rare positions involving superposition, these can be judged on the collapsed board rather than across both branches. A full fix requires a bespoke probabilistic-check engine. See the README's *Security & Fair Play* section.
