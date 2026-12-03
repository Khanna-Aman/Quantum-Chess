# Testing Guide

## Automated Test Suites

### Client: Quantum Engine and AI (Vitest)

```bash
cd client
npm ci
npm run typecheck
npx eslint . --max-warnings 0
npm test -- --run
npm run build
```

Test coverage in `client/src/engine/`:
- `ChessEngine.test.ts` (24 tests): coordinate helpers, classical moves, 8th-rank promotions (queen and knight), castling, checkmate, split rules, superposition limits, friendly ghost collision blocking, diagonal pawn captures onto enemy ghost branches with both hit and escape outcomes, moves from ghost branches, `collapsePiece` board sync, deterministic collapse seeds, and QFEN serialization.
- `QuantumBot.test.ts` (10 tests): evaluation symmetry, checkmate scoring, legal move generation across `casual`, `club`, and `tactician` tiers, mate-in-1 detection, hanging queen capture, quantum-off classical play, and Expectimax evaluation over superposed enemy pieces.

### Signaling Server: Matchmaking and WebSocket Relay (pytest)

```bash
cd server
pip install -r requirements.txt -r requirements-dev.txt
pytest -v
```

Test coverage in `server/test_main.py` (11 tests): health/root endpoints, room creation clamping, XOR seed sharing, case-insensitive joins, 404 handling, open public challenge listing, per-IP rate limiting (429), bidirectional WebSocket SDP/ICE relay, disconnect notifications, and unknown room closure.

## Manual QA Checklist

- [ ] Instant Solo Match vs Quantum AI works with zero backend running (`Casual`, `Club`, `Tactician`).
- [ ] Local Pass & Play works with optional Auto-Flip board toggle.
- [ ] Split Move highlights valid empty targets, displays 50% badges on both branches, and populates the Wavefunction State ket readout.
- [ ] Move Log replay (`|<`, `<`, `>`, `Live`) inspects past board snapshots including earlier superpositions.
- [ ] Dark and Light themes toggle cleanly with zero horizontal overflow at `1280x800`, `700x900`, and `375x812`.
- [ ] Online PvP creates/joins rooms and synchronizes deterministic collapse outcomes over WebRTC when the signaling server is online.
