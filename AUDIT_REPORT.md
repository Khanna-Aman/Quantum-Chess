# 🔍 Quantum Chess — End-to-End Codebase Audit

**Auditor:** Senior Engineer (independent review)
**Date:** 2026-07-12
**Scope:** Full repository — engine(s), React client, FastAPI signaling server, deployment, docs, and the three GitHub repositories.
**Live URL (claimed):** https://qc-game.vercel.app
**Repos:** `qc-game` (origin), `Quantum-Chess`, `quantum-chess-server`

---

> ## ✅ RESOLVED — this is a historical record
>
> **This report documents the state at audit time. The findings below have since been fixed.** In summary:
> - **Deployment restored** — live at https://khanna-aman.github.io/Quantum-Chess/ (GitHub Pages) + a free Render signaling server. The dead Vercel link is gone.
> - **Single engine** — standardized on `client/src/engine/ChessEngine.ts`; the unused pure engine and all `@engine` coupling were deleted, so the repo is self-contained.
> - **Real tests** — 20 Vitest tests for the shipped engine + 11 pytest tests for the server; CI runs typecheck/lint/test/build on every push.
> - **Server hardened** — CORS fixed, per-IP rate limiting, capacity cap, grace-period cleanup; a Windows startup crash and a room-reaping race were also fixed.
> - **Docs corrected** — see [README.md](README.md) for the current, accurate state and [TESTING.md](TESTING.md) for verification.
> - **Repos consolidated** — everything now lives in the single `Quantum-Chess` repo.
>
> The one item intentionally *not* "fixed" is the quantum check/checkmate limitation, which is a design constraint documented in the README — not a regression.

---

## 0. TL;DR — Executive Summary

Quantum Chess is a genuinely creative project with a lot of polished surface area (clocks, lobby, rematch, animations, accessibility attributes). But under the hood there are **three structural problems that undermine confidence in the whole thing**, plus a **P0 deployment blocker**:

| # | Severity | Issue |
|---|----------|-------|
| 1 | 🔴 **P0 — Blocker** | **The live site is gone.** `qc-game.vercel.app` now serves a *different, unrelated app* (a Chinese "Quality Control manager" game). The Vercel project was deleted and the free subdomain recycled. The "PLAY NOW" badge in the README is effectively hijacked. |
| 2 | 🔴 **Critical** | **Two engines. The tested one isn't the shipped one.** The client runs `client/src/engine/ChessEngine.ts` (a chess.js wrapper). The 60 passing tests, the QA report, and the README architecture diagram all describe a *completely different* engine in `src/engine/` that **is not imported by the app and is `.gitignore`d out of every deployed repo.** The shipped engine has **zero tests**. |
| 3 | 🟠 **High** | **Quantum ↔ chess.js state divergence.** Because chess.js only ever tracks *one* branch of a split piece, check/checkmate/stalemate/draw detection operate on a fictional board. Games can end incorrectly. |
| 4 | 🟠 **High** | **Repo sprawl.** Three public repos all named some variant of "quantum chess", each with a full client+server copy, all diverged. Nobody (including you) can tell which is canonical. |

None of these are unfixable, and several are quick wins. Ratings and a prioritized action plan follow.

**Overall score: 5.4 / 10** — Strong product imagination and front-end craft, dragged down by architectural duplication, an untested production engine, and broken deployment.

---

## 1. Repository & Deployment Reality Check

You said you weren't sure which repo is used and that "Vercel seems to have closed." Here is the ground truth:

### 1.1 Which repo is live?

| Repo | Last push | Homepage set | HEAD commit | Verdict |
|------|-----------|--------------|-------------|---------|
| **`qc-game`** | 2025-12-26 | `qc-game.vercel.app` | `6a69684` (= your local HEAD) | ✅ **This is the canonical/deployed one.** Your local working copy tracks it via `origin`. |
| `Quantum-Chess` | 2026-01-05 | — | `ea96f5b` "Update README.md" | ⚠️ Diverged duplicate (your local `quantum-chess` remote). Has the nicer repo description but a *different, non-shared history*. Stale. |
| `quantum-chess-server` | 2025-12-20 | `quantum-chess-server.vercel.app` | `dde4e7d` "Initial commit" | ⚠️ Oldest. **Misnamed** — despite "server" it contains the *full client+server*, not just the server. Abandoned first attempt. |

**Recommendation:** Pick `qc-game` as the single source of truth. **Archive** `Quantum-Chess` and `quantum-chess-server` on GitHub (Settings → Archive) or delete them. Three diverged copies of the same project is the #1 reason you're confused about what's live.

### 1.2 The Vercel blocker — root cause

I fetched `https://qc-game.vercel.app`. It **no longer serves Quantum Chess** — it returns a Chinese-language *"Great PQCM Adventure / Quality Control manager"* game. The interpretation is unambiguous:

- The Vercel project for Quantum Chess was **deleted** (or the account/project was removed).
- Vercel free `*.vercel.app` subdomains are released when a project is deleted, and **`qc-game` was subsequently claimed by another Vercel user** whose "QC" stands for Quality Control.
- Your README badge and repo homepage now point at a stranger's app.

**This is not recoverable by "un-pausing"** — the name is taken. Path forward:

1. Create a fresh Vercel project from the `qc-game` repo, **root directory = `client`**, build command `vite build`, output `dist` (already in `client/vercel.json`).
2. You'll get a **new** subdomain (e.g. `quantum-chess-xyz.vercel.app`). Update the README badge + repo homepage to it.
3. **Set `VITE_SERVER_URL`** in Vercel env vars to your Render signaling-server URL — otherwise the client silently falls back to `http://localhost:8000` (see `client/src/App.tsx:14`) and no one can connect.
4. Redeploy the FastAPI server on Render (per `server/render.yaml`) if it also spun down. **Confirm the Render URL is HTTPS** — a Vercel HTTPS page calling an `http://` server is blocked by the browser as mixed content.

> ⚠️ **Backend caveat:** the signaling server holds **persistent WebSocket connections** and **in-memory room state**. It *cannot* run on Vercel serverless (no long-lived sockets) — Render/Fly/Railway only. The dangling `quantum-chess-server.vercel.app` homepage suggests someone may have tried; make sure the real backend is on Render.

---

## 2. Architecture — Rating: 4 / 10

### The core problem: a ghost engine

```
src/engine/            ← "Canonical" engine: pure, deterministic, SeededRNG,
  ├─ types, board,        hashState, entanglement, proper legal-move gen.
  ├─ legalMoves,          60 tests pass. A QA report was written about it.
  ├─ moveExecution,       ★ NOT imported by the app.
  ├─ collapse, hash,      ★ .gitignore'd — absent from ALL deployed repos.
  └─ rng                  ★ Effectively dead, local-only code.

client/src/engine/ChessEngine.ts   ← What ACTUALLY ships. Wraps chess.js.
                                       0 tests. Messier. Has the real bugs.
```

Evidence:
- `client/src/App.tsx:9` imports `useChessGame`, which imports `../engine/ChessEngine` — **not** `@engine/*`.
- `client/src/hooks/useQuantumGame.ts` *does* import `@engine/index` (`hashState`, etc.) but **`useQuantumGame` is never used** by any component. It's a parallel, dead hook.
- Root `.gitignore` explicitly excludes `/src/`, `/vitest.config.ts`, `/QA_REPORT*.md`, `/package.json` with the comment *"keep offline for dev use."* So the tested engine, its tests, and the QA report **never reach GitHub or production.**

**Why this matters:** Every quality signal you have (60 green tests, a formal QA report with a GO decision, the README's architecture section) is measuring code that **does not run**. The engine users actually play against is untested and structurally weaker. This is the single most important thing to fix conceptually.

**Options (pick one):**
- **(A) Adopt the good engine.** Un-ignore `src/engine`, port the client to it via the existing `@engine/*` alias + `useQuantumGame`, delete `ChessEngine.ts`. Highest effort, highest payoff — you get correct check detection, hashing-based desync protection, and real test coverage.
- **(B) Commit to chess.js.** Delete `src/engine`, the root test suite, `useQuantumGame`, and the QA report; write real tests for `ChessEngine.ts`. Lower effort, but you keep the quantum/chess.js divergence bug (§3) forever.

Do **not** keep both. The current state is the worst of both worlds.

Other architecture notes:
- Client, engine, and server are cleanly separated at the folder level — good instinct.
- The `@engine`/`@` path aliases are set in both `vite.config.ts` and `tsconfig.app.json` — consistent, nice.
- No shared package boundary: the client re-declares all the quantum types inside `ChessEngine.ts` instead of importing them, so the "shared engine between peers" story in the README isn't real.

---

## 3. Correctness — Game & Quantum Logic — Rating: 5 / 10

The shipped engine (`ChessEngine.ts`) is clever but fights chess.js the whole way.

### 3.1 🟠 Quantum ↔ chess.js divergence (High)
When a piece splits, `makeSplitMove` calls `newChess.move({from, to: to1})` — chess.js is told the piece is **fully** at `to1` and knows nothing about `to2` (`ChessEngine.ts:619-620`). Consequences:
- **Check/checkmate/stalemate/draw all derive from `state.chess`**, i.e. a board where every superposition piece sits 100% on its `to1` square. A king can be declared checkmated by a threat that's only 50% real, or allowed to walk into a square attacked only by the invisible `to2` branch.
- Moving the *other* branch (`to2`) relies on a fragile "temporarily `remove`+`put` the piece" hack (`getLegalMovesFromSquare`, and again in `makeMove:295-324`). The leftover `fenParts`/`pieceNotation` locals there (flagged by lint) are remnants of this struggle.

This is inherent to wrapping a classical engine. The `src/engine` version was built to handle it properly with probability-aware move generation — another reason (A) above is attractive.

### 3.2 🟠 Timeout is never signaled to the opponent (High)
`useChessGame.ts:586-599`: when a clock hits 0, only the **local** `gameState` is set to a win/loss. There is no `timeout` message type. Both clients rely on independently reaching 0 via `time_sync` drift correction. Under lag/drift the two players can disagree on *whether* and *who* flagged. Add an explicit `{type:'timeout', color}` message, authoritative from the flagging client.

### 3.3 🟡 Clocks are unauthenticated & drift-prone (Medium)
Time is tracked with `Date.now()` deltas on a 100ms `setInterval` on each peer independently, reconciled by a heuristic (`useChessGame.ts:182` guesses who moved from `whiteTimeMs > prev - 200`). Background-tab throttling, GC pauses, and clock skew all corrupt this. Acceptable for casual P2P, but it is *not* a real chess clock and shouldn't be advertised as competitive time control.

### 3.4 🟡 No turn/ownership validation on inbound moves (Medium)
`handleMessage` applies any peer `move`/`split` through `makeMove`. chess.js rejects wrong-color moves (partial protection), but there's no check that the sender owns the move or that it's their turn beyond that. Combined with the README's honest "a malicious client could cheat," this is fine for friendly play but should be stated plainly.

### 3.5 🟢 Good bits
- Castling correctly moves the rook in the quantum layer (`ChessEngine.ts:368-392`).
- En-passant capture square is handled (`:400-404`).
- Promotion, resignation, threefold/insufficient/50-move draw mapping are all present.
- Split legality (no capture, no king/pawn, max-superposition cap) is enforced.

---

## 4. Testing & QA — Rating: 3 / 10

- ✅ 60 tests pass in 0.8s. Well-written, adversarial, cover invariants (probability conservation, determinism, serialization round-trips).
- 🔴 **They test the dead engine.** The production engine (`ChessEngine.ts`), all React hooks, the WebRTC layer, and the server have **no automated tests at all.**
- 🔴 **No CI.** There is no `.github/workflows/`. Nothing runs `tsc`, `eslint`, `vitest`, or the build on push — so regressions (like the current type error, §7) ship freely.
- 🟡 The QA report (`QA_REPORT_SECTION1.md`) says "GO / Ready for launch" based entirely on the ghost engine, and its "Next Section: P2P Networking Testing" was apparently never done.

**Actions:** add a GitHub Actions workflow (typecheck + lint + test + build on PR); write tests against whichever engine you keep; test the WebRTC message reducer with mocked channels.

---

## 5. Security — Rating: 6 / 10

Reasonable for a hobby P2P game; a few real issues.

- 🟠 **CORS is `allow_origins=["*"]` *with* `allow_credentials=True`** (`server/main.py:145-151`). This combination is invalid per the Fetch spec (browsers reject wildcard + credentials) and is a code smell. Since you don't use cookies, set `allow_credentials=False` and, ideally, restrict `allow_origins` to your Vercel domain.
- 🟡 **No rate limiting / abuse controls** on `POST /api/rooms` or the WebSocket. Anyone can create unlimited rooms or open games; `list_open_games` will happily serve them. A trivial script could exhaust the free-tier server's memory.
- 🟡 **Unbounded in-memory state.** `rooms` grows until the hourly `cleanup_old_rooms()` (only triggered on create/join/list calls, not on a timer). A burst with no subsequent calls leaves rooms resident.
- 🟢 **No secrets committed** — only `client/.env.example` is tracked; `.env` is ignored. Good.
- 🟢 No `eval`, no `dangerouslySetInnerHTML`, no `any` types in the client.
- 🟢 STUN-only WebRTC (`WebRTCConnection.ts:24-30`) — no TURN server means connections **fail behind symmetric NATs / strict corporate firewalls**. Not a security bug, but a real connectivity gap worth documenting (or add a TURN server).

---

## 6. Networking / P2P Robustness — Rating: 6 / 10

- 🟢 Clean WebRTC lifecycle, idempotent disconnect notification (`notifyDisconnect`), pending-ICE queueing, ordered data channel.
- 🟡 **Desync is detected but never repaired.** The `fen` message just `console.warn`s on mismatch (`useChessGame.ts:130-138`) — expected to differ under quantum moves, so it's essentially a no-op. There's no state hash exchange (the good engine's `hashState` would give you exactly this) and no resync path. Once two peers diverge, they silently play different games.
- 🟡 **Signaling relays raw JSON between peers with no schema validation** (`server/main.py:297-303`) — fine for trusted play, but a malformed peer can throw unhandled parse errors client-side.
- 🟡 Reconnection isn't supported: any drop ends the game (by design, but brutal on mobile networks).

---

## 7. Code Quality & Build Health — Rating: 5 / 10

- 🔴 **Typecheck fails.** `client/src/components/ParticleField/ParticleField.tsx:28` — `useRef<number>()` with no argument (`error TS2554`, React 19 typing). The app only ships because `vercel.json` uses `vite build`, which **skips `tsc`**. So you're shipping with a broken type-check and no one notices. Either fix the error and switch the build to `tsc -b && vite build`, or you'll keep accumulating type debt.
- 🔴 **27 ESLint errors** (`npx eslint .`): unused imports (`useEffect`, `useState`, `_seed`), `prefer-const` on `newChess`, dead locals `fenParts`/`pieceNotation` in `ChessEngine.ts`, and `react-hooks/purity` violations from calling `Math.random()` in render (`QuantumAnimation.tsx:67`). Lint is clearly not enforced.
- 🟡 32 `console.*` calls ship to production (`client/src`). Wrap in a debug flag or strip on build.
- 🟢 Only 1 TODO/FIXME in the whole tree; no `any` casts; components are small and single-responsibility. The React code itself reads cleanly.
- 🟡 `useChessGame.ts` is a 640-line mega-hook doing networking + timers + rematch + game state. Consider splitting (e.g. `useGameClock`, `useP2PGame`).

---

## 8. Performance & Bundle — Rating: 6 / 10

- Production JS bundle: **469 kB (148 kB gzip)**, single chunk, **no code-splitting**. Acceptable but not lean for a chess board.
- 🟠 **Dead heavy dependencies.** `three` (~600 kB), `@react-three/fiber`, and `@react-three/drei` are in `client/package.json` but have **0 import sites** in `src`. They bloat installs and lockfile (141 kB `package-lock.json`) for nothing. Remove them — the bundle already tree-shook them out, so it's pure dead weight in the manifest.
- 🟡 `ParticleField` (30 animated DOM particles + mouse tracking) and multiple always-on CSS/framer-motion animations will tax low-end mobile. Consider `prefers-reduced-motion` and pausing when offscreen.
- 🟢 462 modules, 1.3s build — fast, healthy Vite setup.

---

## 9. Deployment & DevOps — Rating: 3 / 10

- 🔴 Live URL dead & subdomain lost (§1.2).
- 🔴 No CI/CD; production build skips typecheck.
- 🟡 `render.yaml` uses the **free plan** → server cold-starts (~30-60s), which the README honestly warns about but which kills first-impressions. In-memory rooms are also wiped on every spin-down.
- 🟡 The `dist/` folders are present locally but git-ignored (correct); however root `dist/engine` and `client/dist` lingering on disk suggests manual build steps.
- 🟢 `vercel.json` SPA rewrite is correct; `Procfile` + `render.yaml` are both provided.

---

## 10. Documentation — Rating: 7 / 10

- 🟢 README is genuinely excellent — playful, clear rules, architecture diagram, quick-start, deployment notes, contribution ideas. Best-in-class for a hobby project.
- 🔴 But it **describes the ghost engine** (the `src/engine/*` file tree in the architecture section doesn't ship) and links a **dead "PLAY NOW"** badge.
- 🟡 Claims not matched by shipped code: *"State Verification: Hash-based state verification prevents desync"* (the shipped client never hashes state) and *"Deterministic RNG ensures both peers see identical results"* (true only for collapse seeds, not full state).
- 🟡 No `CONTRIBUTING.md`, no architecture decision record explaining the two-engine situation.

---

## 11. UX & Accessibility — Rating: 7 / 10

- 🟢 Strong: `role`, `aria-label`, `aria-live`, `aria-modal` used throughout `App.tsx`; timer has `role="timer"`; check warning is `aria-live="assertive"`. Toasts, rematch modal, resign confirm, disconnect overlay — thoughtful states.
- 🟠 **`maximum-scale=1.0, user-scalable=no`** in `index.html` disables pinch-zoom — a WCAG failure and mobile-hostile. Remove it.
- 🟡 Default Vite favicon (`/vite.svg`) and **no SEO/OG meta** (`<meta name="description">`, Open Graph, Twitter card). A social share shows nothing. Easy win for a "play now" game.
- 🟡 Color-only cues for move types (green/purple dots) — add shape/labels for color-blind users.

---

## 📊 KPI Scorecard

| KPI | Score | One-line rationale |
|-----|:-----:|--------------------|
| Architecture & Organization | **4 / 10** | Two engines; the tested one is dead and git-ignored. |
| Correctness (game/quantum) | **5 / 10** | Clever, but chess.js divergence breaks endgame detection; timeout desync. |
| Testing & QA | **3 / 10** | 60 tests — all on non-shipped code. Production engine & networking untested. No CI. |
| Security | **6 / 10** | No secrets/`any`; but invalid CORS combo, no rate limiting, STUN-only. |
| Networking / P2P | **6 / 10** | Solid WebRTC plumbing; desync detected but never repaired. |
| Code Quality & Build Health | **5 / 10** | Failing typecheck + 27 lint errors ship because build skips `tsc`. |
| Performance & Bundle | **6 / 10** | 148 kB gzip, no splitting; 3 unused heavy deps in manifest. |
| Deployment & DevOps | **3 / 10** | Live URL lost to another app; no CI; free-tier cold starts. |
| Documentation | **7 / 10** | Great README, but documents the wrong engine and a dead link. |
| UX & Accessibility | **7 / 10** | Thoughtful ARIA; zoom disabled, default favicon, no SEO. |
| Dependency Hygiene | **6 / 10** | Modern, pinned; but `three`/`@react-three/*` are dead weight. |
| **Overall** | **5.4 / 10** | Great idea & front-end polish undercut by duplication, untested prod code, broken deploy. |

---

## ✅ Prioritized Action Plan

### P0 — Do this week (get it playable again)
1. **Re-deploy the client** on a new Vercel project from `qc-game` (root=`client`), get a fresh subdomain, update README badge + repo homepage.
2. **Set `VITE_SERVER_URL`** in Vercel to the live Render URL (HTTPS). Verify the Render server is up.
3. **Archive `Quantum-Chess` and `quantum-chess-server`** repos. Declare `qc-game` canonical.

### P1 — Structural integrity (next)
4. **Resolve the two-engine problem.** Preferably adopt `src/engine` (un-ignore it, wire `useQuantumGame`, delete `ChessEngine.ts`); otherwise delete `src/engine`+tests+QA report and test `ChessEngine.ts`. **Update the README to match reality.**
5. **Add CI** (`.github/workflows/ci.yml`): `tsc -b`, `eslint`, `vitest`, `vite build` on every PR.
6. **Fix the failing typecheck** (`ParticleField.tsx:28 → useRef<number>(0)`) and switch the Vercel build to `tsc -b && vite build`.

### P2 — Correctness & robustness
7. Add an explicit `timeout` P2P message; stop relying on independent flag detection (§3.2).
8. Exchange state hashes each move and add a resync/forfeit path on divergence (§6).
9. `allow_credentials=False` + restrict CORS origins; add basic rate limiting + a periodic room-cleanup task (§5).

### P3 — Polish
10. Remove `three`, `@react-three/fiber`, `@react-three/drei` from `client/package.json`.
11. Clear the 27 lint errors; gate `console.*` behind a debug flag.
12. Remove `user-scalable=no`; add favicon + SEO/OG meta.
13. Consider a TURN server (or document the symmetric-NAT limitation).

---

*Prepared as a senior-level review. Every claim above is backed by a file/line reference or a reproduced command (tests, `tsc`, `eslint`, `vite build`, live-URL fetch). Happy to pair on any of the P0/P1 items.*
