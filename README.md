<div align="center">

# ♟️⚛️ Quantum Chess

### *Where Schrödinger meets Kasparov*

**Split pieces into superposition. Collapse probabilities on capture. Outsmart your opponent in two realities at once.**

[![Play Now](https://img.shields.io/badge/▶%20PLAY%20NOW-00C853?style=for-the-badge&logo=googlechrome&logoColor=white)](https://khanna-aman.github.io/Quantum-Chess/)
[![CI](https://github.com/Khanna-Aman/Quantum-Chess/actions/workflows/ci.yml/badge.svg)](https://github.com/Khanna-Aman/Quantum-Chess/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg?style=for-the-badge)](LICENSE)

![TypeScript](https://img.shields.io/badge/TypeScript-007ACC?style=flat&logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?style=flat&logo=react&logoColor=61DAFB)
![WebRTC](https://img.shields.io/badge/WebRTC-333333?style=flat&logo=webrtc&logoColor=white)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=flat&logo=fastapi&logoColor=white)

---

*"God does not play dice with the universe... but we do play dice with chess."*

</div>

> ⚠️ **First time playing?** The signaling server runs on a free tier and may take **30–60 seconds to wake up** on the first connection. If you see "Failed to fetch", wait a moment and try again — it works once the server spins up.
>
> ℹ️ **The Play Now link** points at the GitHub Pages deployment (`khanna-aman.github.io/Quantum-Chess`). If you fork this, update the badge URL and see [Deployment](#-deployment).

---

## 🎲 The Quantum Twist

| Classical Chess | Quantum Chess |
|-----------------|---------------|
| Pieces occupy one square | Pieces can exist in **superposition** across two squares |
| Captures are certain | Capturing a superposed piece triggers **measurement** — it might not be there! |
| What you see is what you get | Reality is uncertain until observed 👀 |

---

## 🎮 Features

- **Split Moves** — Queen, Rook, Bishop, and Knight can split into two squares at once (50/50 superposition).
- **Measurement / Collapse** — Capturing a superposed piece rolls the dice: it's either really there (captured) or it escapes to its other square.
- **Deterministic collapse** — The collapse RNG is seeded and the seed is exchanged over the data channel, so both peers see identical results.
- **Real chess rules** — Powered by [chess.js]: legal moves, castling, en passant, promotion, check, checkmate, stalemate, threefold, insufficient material, and the 50-move rule.
- **P2P Multiplayer** — Direct browser-to-browser play via WebRTC. After the handshake, no server touches the game.
- **Chess clocks** — Configurable time control (minutes + increment) with low-time warnings.
- **Lobby** — Create private room codes or list a public "open challenge" others can join.
- **Rematch, resign, and connection-loss handling.**

## 🏗️ Architecture

```
Quantum-Chess/
├── client/                          # React + Vite frontend (the app that ships)
│   └── src/
│       ├── engine/ChessEngine.ts    # Quantum layer built on top of chess.js
│       ├── engine/ChessEngine.test.ts
│       ├── components/              # Board, Lobby, clocks, modals, animations…
│       ├── hooks/useChessGame.ts    # Game state, timers, rematch, P2P wiring
│       ├── hooks/useToast.ts
│       └── networking/WebRTCConnection.ts
├── server/                          # FastAPI WebRTC signaling server
│   ├── main.py
│   ├── test_main.py                 # pytest integration tests
│   └── requirements*.txt
└── .github/workflows/               # CI (tests) + GitHub Pages deploy
```

**How the pieces fit together**

1. The **signaling server** (`server/`) does matchmaking (create/join room codes, list open games) and relays the WebRTC handshake (SDP/ICE) between two browsers.
2. Once the **WebRTC data channel** is open, all game messages (moves, splits, clocks, resign, rematch) flow **directly peer-to-peer** — the server is no longer involved.
3. Each client runs the **same engine** (`ChessEngine.ts`). Moves are re-applied on both sides; the collapse seed travels with each move so both peers stay in sync.

## 🚀 Quick Start

### Prerequisites
- Node.js 20+
- Python 3.12+

### Run locally

**Terminal 1 — signaling server:**
```bash
cd server
pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8000
```

**Terminal 2 — client:**
```bash
cd client
npm install
npm run dev
```

Open http://localhost:5173. The Vite dev server proxies `/api` and `/ws` to the local server automatically, so no `.env` is needed for local play.

### How to play

1. **Player 1:** Create a room → share the room code (or make it public so it shows in Open Challenges).
2. **Player 2:** Enter the code → Join (or click a public game).
3. Click a piece to select it, click a destination to move. Toggle **⚛️ Split Move** to put a piece in superposition across two squares.

## 🧪 Testing

```bash
# Engine + client logic (Vitest)
cd client && npm test

# Signaling server (pytest)
cd server && pip install -r requirements-dev.txt && pytest
```

CI runs typecheck, lint, the Vitest suite, a production build, and the server tests on every push and PR.

## 📦 Deployment

Everything here can run on **free tiers**. The client is static; the signaling server needs a host that supports **persistent WebSockets** (so *not* Vercel/Netlify functions — those can't hold a socket open).

### 1. Client → GitHub Pages (free)

A workflow is included at `.github/workflows/deploy-pages.yml`.

1. In your repo: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
2. **Settings → Secrets and variables → Actions → Variables → New variable**: `VITE_SERVER_URL` = your deployed server URL (e.g. `https://quantum-chess-server.onrender.com`). Without it the client falls back to `localhost` and can't connect in production.
3. Push to `main`. The site deploys to `https://<your-username>.github.io/<repo>/`.

> Prefer Vercel? It also works for the static client — import the repo, set **Root Directory = `client`**, and add the `VITE_SERVER_URL` env var. The included `client/vercel.json` handles the SPA rewrite. (You still need the signaling server elsewhere.)

### 2. Signaling server → Render or Hugging Face (free, no card)

- **Render:** New → Web Service → point at this repo, root `server/`. `render.yaml` is provided (free plan). Optionally set `ALLOWED_ORIGINS` to your Pages URL to lock down CORS.
- **Hugging Face Spaces:** create a Docker Space running `uvicorn main:app --host 0.0.0.0 --port 7860`.

Both free tiers **sleep when idle**, which is the 30–60s cold start mentioned above. In-memory rooms are cleared on restart — that's fine, since rooms are ephemeral.

## 🎯 Rules

### Superposition & split moves
- Queen, Rook, Bishop, or Knight can **split** into two legal destination squares (50% probability each).
- **Kings and pawns cannot split.**
- **Splits cannot capture** — both target squares must be free of enemy pieces.
- A limited number of pieces per player may be in superposition at once (configurable, 1–7).

### Measurement (collapse)
- Capturing a superposed piece triggers **measurement**:
  - If it collapses to the attacked square → **capture succeeds**.
  - If it collapses elsewhere → **the piece escapes!** (your attacker still moves to the target square.)
- The result is driven by a seeded RNG whose seed is shared with your opponent, so both browsers compute the same outcome.

### Winning
- **Checkmate** the opponent's king to win — standard chess win conditions apply.
- Draws: stalemate, threefold repetition, insufficient material, and the 50-move rule.
- Resignation and time-forfeit (flag) are also supported.

## 🔒 Security & Fair Play

- **Move validation:** every move is re-validated by chess.js on both peers.
- **Deterministic collapse:** collapse seeds are exchanged per move so results match on both sides.
- **Server hardening:** the signaling server disables CORS credentials (wildcard-safe), rate-limits room creation per IP, caps total rooms, and periodically reaps stale rooms.
- **Limitations (be honest):**
  - This is **peer-to-peer with no referee** — a modified client could cheat. It's built for friendly play, not ranked competition.
  - **Check/checkmate detection uses chess.js**, which only tracks one branch of a superposed piece. In rare positions involving a piece in superposition, check/checkmate/stalemate can be judged on the "collapsed" board rather than across both branches. Fixing this fully would require a bespoke probabilistic-check engine.
  - Clocks are client-side and reconciled over the data channel; they're not authoritative.
  - WebRTC uses public STUN servers only (no TURN), so connections can fail behind strict/symmetric NATs.

## 📄 License

MIT — fork it, break it, make it weirder.

## 🤝 Contributing

PRs welcome! Some wild ideas:
- 🔗 **Quantum Entanglement** — link two pieces so measuring one affects the other
- 👁️ **Spectator Mode** — watch live games
- 🤖 **Quantum AI** — minimax that thinks in probabilities
- 🌐 **Direct Connect** — a serverless copy-paste signaling mode (zero backend)

---

<div align="center">

**Built with ❤️ and uncertainty**

TypeScript • React • WebRTC • FastAPI • chess.js

⭐ Star this repo if quantum mechanics broke your brain (in a good way)

</div>

[chess.js]: https://github.com/jhlywa/chess.js
