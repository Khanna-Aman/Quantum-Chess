# Quantum Chess Architecture

This document explains how the quantum rules engine, client-side probability-aware AI, UI state machine, and optional WebRTC peer-to-peer layer fit together.

## System Overview

```mermaid
flowchart LR
  UI["React Tabletop Studio\n(Dark/Light, Responsive Board,\nWavefunction Monitor, Replay)"]
  Hook["useChessGame Hook\n(Mode Router, Clocks, Snapshots)"]
  Engine["ChessEngine.ts\n(chess.js + Quantum State Layer)"]
  Bot["QuantumBot.ts\n(Alpha-Beta + Expectimax AI)"]
  RTC["WebRTCConnection.ts\n(Data Channel P2P)"]
  Sig["FastAPI Signaling Server\n(REST Matchmaking + WS Relay)"]

  UI --> Hook
  Hook --> Engine
  Hook --> Bot
  Bot --> Engine
  Hook --> RTC
  RTC <--> Sig
```

## 1. Quantum Rules Engine (`client/src/engine/ChessEngine.ts`)

`ChessEngine.ts` maintains two synchronized structures inside `QuantumGameState`:

- `pieces: Map<string, QuantumPiece>` tracks every piece by stable ID (`wN0`, `bQ0`, etc.) along with its array of `{ position, probability }` branches and `isInSuperposition` flag.
- `chess: Chess` wraps `chess.js` for castling rights, en passant, promotions, check/checkmate, stalemate, threefold repetition, insufficient material, and 50-move draw detection.

### Key Invariants

1. **No Friendly Overlap on Ghost Squares:** `getLegalMovesFromSquare()` and `makeSplitMove()` block friendly pieces from moving or splitting onto any square occupied by a friendly classical piece or a friendly superposition ghost branch. Because both branches remain free of overlap, a piece that escapes measurement collapse is always guaranteed an empty escape square.
2. **Ghost-Branch Legality and Pawn Captures:** Because `chess.js` only stores one physical branch per superposed piece, `getLegalMovesFromSquare()` builds a temporary probe board whenever an enemy piece holds a ghost branch not shown on `state.chess`. That allows diagonal pawn captures onto ghost squares with full pin and legality checking.
3. **Deterministic Seeded Measurement:** Before executing a capture onto a superposed enemy piece, `makeMove()` runs a linear congruential PRNG seeded by `collapseSeed`:
   - **Hit (`roll < probability`):** The target is materialized at the attacked square on `chess.js`, `chess.move()` captures it natively, and the piece is removed from `pieces`.
   - **Escape (`roll >= probability`):** The target collapses to its alternate branch at 100% probability on both `pieces` and `chess.js`, while the attacker still occupies the target square (with a clean FEN transition for diagonal pawn captures onto the vacated square).
4. **Synchronized Direct Collapse:** `collapsePiece()` updates both `pieces` and `chess.js` so callers never observe stale board state.

## 2. Client-Side Quantum AI (`client/src/engine/QuantumBot.ts`)

`QuantumBot.ts` runs locally in the browser with zero network calls:

- **Evaluation (`evaluateState`):** Computes probability-weighted material plus Piece-Square Table (PST) scores across all branches of every piece, bishop-pair bonuses, check pressure, and a superposition bonus for dual tactical threats.
- **Iterative Deepening Alpha-Beta:** Searches depth 1 (`casual`), depth 2 (`club`), or depth 3 (`tactician`) within strict per-move time budgets (120 ms to 450 ms). Move ordering prioritizes checkmates (`#`), checks (`+`), MVV-LVA captures, promotions, and top-ranked split candidates.
- **Expectimax on Quantum Captures:** On `club` and `tactician`, whenever a candidate move attacks an enemy superposed piece, the search deterministically evaluates both the capture-hit branch (`seed = 2`) and escape branch (`seed = 1`) and combines them as `p * score_hit + (1 - p) * score_escape`.

## 3. Unified Game Hook (`client/src/hooks/useChessGame.ts`)

`useChessGame` drives three game modes behind one interface:

- **vs Quantum AI (`bot`):** Instant solo play with asynchronous turn scheduling, configurable difficulty/side/clocks/superposition cap, and instant rematch.
- **Pass & Play (`local`):** Two-player single-device tabletop with optional auto-flip after each move.
- **Online PvP (`p2p`):** Uses `server/main.py` for room creation, open challenges, and WebSocket SDP/ICE relay; once the WebRTC `RTCDataChannel` opens, moves and collapse seeds flow directly peer-to-peer.

Every executed move appends a lightweight `BoardSnapshot` (piece map, superposition overlays, last-move squares) so `MoveNotation` can step through any point in the match without mutating live state.

## 4. Known Scope Boundaries

- Check and checkmate detection delegates to `chess.js` on the primary board branch; full multi-world quantum entanglement and probabilistic check trees are outside the current scope.
- Online WebRTC uses public Google STUN servers (no TURN relay), so peers behind strict symmetric NATs may not connect directly.
- Online P2P has no server-side referee; clocks and move validation run locally on both peers for casual play.
