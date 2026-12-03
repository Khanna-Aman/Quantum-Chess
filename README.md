# Quantum Chess

[![Play Live](https://img.shields.io/badge/Play_Live-0f766e?style=flat-square&logo=googlechrome&logoColor=white)](https://khanna-aman.github.io/Quantum-Chess/)
[![CI](https://github.com/Khanna-Aman/Quantum-Chess/actions/workflows/ci.yml/badge.svg)](https://github.com/Khanna-Aman/Quantum-Chess/actions/workflows/ci.yml)
[![Deploy Pages](https://github.com/Khanna-Aman/Quantum-Chess/actions/workflows/deploy-pages.yml/badge.svg)](https://github.com/Khanna-Aman/Quantum-Chess/actions/workflows/deploy-pages.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-39465a?style=flat-square)](LICENSE)

A tabletop Quantum Chess application where pieces branch into 50/50 superposition and collapse deterministically when measured on capture. Play immediately against a client-side **Expectimax Quantum AI**, share a board in **Local Pass & Play**, or challenge a friend over **WebRTC peer-to-peer multiplayer**.

![Quantum Chess active board in dark mode with 50/50 superposition and wavefunction monitor](docs/assets/board-dark.png)

## Highlights

- **Instant Solo Play vs QuantumBot:** Client-side iterative-deepening Alpha-Beta + Expectimax engine (`Casual`, `Club`, `Tactician`) that evaluates quantum captures across both hit and escape branches with zero server wait.
- **Local Pass & Play + WebRTC Online PvP:** Play two-player locally with optional board auto-flip, or create/join WebRTC rooms via the FastAPI signaling server (`server/main.py`) with seeded collapse sync across peers.
- **Quantum Tabletop Engine:** Built on `chess.js` with split moves for Queens, Rooks, Bishops, and Knights, ghost-branch diagonal pawn captures, collision-free escape invariants, pawn promotion picker, and QFEN export.
- **Wavefunction Studio UI:** Live Dirac ket monitor (`|ψ⟩ = 50% |a3⟩ + 50% |c3⟩`), collapse telemetry, interactive move-history snapshot replay, and responsive Dark and Light themes verified down to `375px` mobile.

## Interface Preview

| Lobby (Dark Mode) | Active Match (Light Mode) |
|---|---|
| ![Quantum Chess lobby with AI, Pass and Play, and Online PvP tabs](docs/assets/lobby-dark.png) | ![Quantum Chess board in light mode with superposition badges and move log](docs/assets/board-light.png) |

## Quick Start

### Client Only (Quantum AI & Pass & Play)

Requires Node.js 20+.

```bash
cd client
npm ci
npm run dev
```

Open `http://localhost:5173`. Solo AI and Pass & Play work immediately with no backend required.

### Full Stack (with Online WebRTC Signaling)

Requires Python 3.12+ in a second terminal:

```bash
cd server
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

Vite automatically proxies `/api` and `/ws` to `http://localhost:8000` during local development.

## Quantum Rules Summary

1. **Split Move:** Toggle **Split Move**, choose an unsplit Queen, Rook, Bishop, or Knight, and select two empty legal target squares. The piece enters a 50/50 superposition across both squares. Kings and pawns cannot split, and splits cannot capture.
2. **Measurement Collapse:** Capturing either branch of an enemy superposed piece rolls a deterministic seeded measurement. On a hit, the piece is captured; on an escape, it collapses to its alternate branch at 100% certainty while the attacker moves onto the attacked square.
3. **Moving a Superposed Piece:** Moving your own superposed piece from either branch collapses it onto the destination square.
4. **Win Conditions:** Standard checkmate, stalemate, threefold repetition, insufficient material, 50-move rule, resignation, and optional chess clocks.

## Verification

```bash
# Client: typecheck, zero-warning lint, 34 Vitest unit tests, production build
cd client
npm run typecheck
npx eslint . --max-warnings 0
npm test -- --run
npm run build

# Server: 11 pytest integration tests (REST matchmaking + WebSocket relay)
cd server
pip install -r requirements-dev.txt
pytest -v
```

## Project Layout

```text
Quantum-Chess/
├── client/                  # React 19 + TypeScript + Vite static app
│   └── src/
│       ├── engine/          # ChessEngine.ts, QuantumBot.ts, and 34 Vitest tests
│       ├── hooks/           # useChessGame.ts (AI, Local, WebRTC, clocks, snapshots)
│       ├── components/      # Responsive Chessboard, Lobby, MoveNotation, modals
│       └── networking/      # WebRTCConnection.ts (RTCPeerConnection + DataChannel)
├── server/                  # FastAPI WebRTC signaling server + 11 pytest tests
├── docs/
│   ├── architecture.md      # Engine invariants, Expectimax AI, and protocol details
│   └── assets/              # Verified 1280x800 Dark and Light screenshots
└── .github/workflows/       # SHA-pinned CI and GitHub Pages deployment
```

## Deployment & Architecture

- **GitHub Pages:** `.github/workflows/deploy-pages.yml` builds `client/` with the repository variable `VITE_SERVER_URL` and publishes to GitHub Pages.
- **Signaling Server:** Deploy `server/` on any persistent WebSocket host (Render `render.yaml` included). Free-tier hosts sleep when idle, so Online PvP handles 30-60s cold starts without blocking Solo AI or Pass & Play.
- **Deep Dive:** See [docs/architecture.md](docs/architecture.md), [TESTING.md](TESTING.md), [SECURITY.md](SECURITY.md), and [CONTRIBUTING.md](CONTRIBUTING.md).

## License

MIT License. See [LICENSE](LICENSE).
