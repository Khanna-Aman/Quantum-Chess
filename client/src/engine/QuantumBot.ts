/**
 * QuantumBot - Client-side probability-aware chess AI for Quantum Chess.
 *
 * Uses Alpha-Beta pruning with MVV-LVA move ordering, Piece-Square Tables,
 * tactical split-move generation, and Expectimax branch valuation whenever
 * a move attacks a superposed enemy piece.
 */

import type { PieceSymbol } from 'chess.js';
import {
  findPieceAtSquare,
  getActiveSuperpositionCount,
  getLegalMoves,
  getLegalSplitTargets,
  isGameOver,
  makeMove,
  makeSplitMove,
  posToSquare,
  squareToPos,
  type PieceType,
  type Player,
  type QuantumGameState,
  type QuantumMove,
} from './ChessEngine';

export type BotDifficulty = 'casual' | 'club' | 'tactician';

export interface BotMoveDecision {
  move: QuantumMove;
  evaluation: number;
  nodesSearched: number;
  isSplit: boolean;
}

const PIECE_VALUES: Record<PieceType, number> = {
  pawn: 100,
  knight: 320,
  bishop: 330,
  rook: 500,
  queen: 900,
  king: 20000,
};

// Piece-square tables indexed from White's perspective: rank 7 (8th rank) down to rank 0 (1st rank)
const PST: Record<PieceType, number[]> = {
  pawn: [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 27, 27, 10, 5, 5,
    0, 0, 0, 24, 24, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
  ],
  knight: [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 12, 16, 16, 12, 0, -30,
    -30, 6, 16, 22, 22, 16, 6, -30,
    -30, 0, 16, 22, 22, 16, 0, -30,
    -30, 6, 12, 16, 16, 12, 6, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
  ],
  bishop: [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 8, 12, 12, 8, 0, -10,
    -10, 6, 8, 12, 12, 8, 6, -10,
    -10, 0, 12, 12, 12, 12, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 6, 0, 0, 0, 0, 6, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
  ],
  rook: [
    0, 0, 0, 0, 0, 0, 0, 0,
    6, 12, 12, 12, 12, 12, 12, 6,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    -5, 0, 0, 0, 0, 0, 0, -5,
    0, 0, 0, 6, 6, 0, 0, 0,
  ],
  queen: [
    -20, -10, -10, -5, -5, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 6, 6, 6, 6, 0, -10,
    -5, 0, 6, 6, 6, 6, 0, -5,
    0, 0, 6, 6, 6, 6, 0, -5,
    -10, 5, 6, 6, 6, 6, 0, -10,
    -10, 0, 5, 0, 0, 0, 0, -10,
    -20, -10, -10, -5, -5, -10, -10, -20,
  ],
  king: [
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -30, -40, -40, -50, -50, -40, -40, -30,
    -20, -30, -30, -40, -40, -30, -30, -20,
    -10, -20, -20, -20, -20, -20, -20, -10,
    20, 20, 0, 0, 0, 0, 20, 20,
    20, 30, 10, 0, 0, 10, 30, 20,
  ],
};

// Fixed LCG seeds matching ChessEngine.ts PRNG:
// seed 2 -> roll ~0.028 (< 0.5, capture succeeds)
// seed 1 -> roll ~0.514 (>= 0.5, target escapes)
const EXPECTIMAX_HIT_SEED = 2;
const EXPECTIMAX_MISS_SEED = 1;

function getPstBonus(type: PieceType, owner: Player, file: number, rank: number): number {
  const row = owner === 'white' ? 7 - rank : rank;
  return PST[type][row * 8 + file] ?? 0;
}

/**
 * Evaluate a QuantumGameState in centipawns from `perspective`'s point of view.
 */
export function evaluateState(state: QuantumGameState, perspective: Player): number {
  if (state.gameStatus === 'white_wins') {
    return perspective === 'white' ? 100000 : -100000;
  }
  if (state.gameStatus === 'black_wins') {
    return perspective === 'black' ? 100000 : -100000;
  }
  if (state.gameStatus !== 'active') {
    return 0;
  }

  let score = 0;
  let whiteBishops = 0;
  let blackBishops = 0;

  for (const [, piece] of state.pieces) {
    const sign = piece.owner === perspective ? 1 : -1;
    const baseVal = PIECE_VALUES[piece.type];

    if (piece.type === 'bishop') {
      if (piece.owner === 'white') whiteBishops++;
      else blackBishops++;
    }

    let expectedScore = 0;
    for (const qPos of piece.positions) {
      if (qPos.probability <= 0) continue;
      const pst = getPstBonus(piece.type, piece.owner, qPos.position.file, qPos.position.rank);
      expectedScore += qPos.probability * (baseVal + pst);
    }

    // Superposition creates dual tactical threats and forces 50% miss risk on capture
    if (piece.isInSuperposition && state.quantumMode) {
      const centralBranches = piece.positions.filter(
        p => p.position.file >= 2 && p.position.file <= 5 && p.position.rank >= 2 && p.position.rank <= 5
      ).length;
      expectedScore += 18 + centralBranches * 7;
    }

    score += sign * expectedScore;
  }

  // Bishop pair bonus
  if (whiteBishops >= 2) score += perspective === 'white' ? 25 : -25;
  if (blackBishops >= 2) score += perspective === 'black' ? 25 : -25;

  // Small bonus for putting opponent in check
  if (state.chess.isCheck()) {
    score += state.currentPlayer === perspective ? -22 : 22;
  }

  return Math.round(score);
}

interface ScoredCandidate {
  move: QuantumMove;
  orderScore: number;
  isCapture: boolean;
  isQuantumTarget: boolean;
  targetProbability: number;
}

/**
 * Generate ordered classical moves and high-value tactical split moves.
 */
function generateCandidates(
  state: QuantumGameState,
  includeSplits: boolean,
  maxSplitsPerPiece: number
): ScoredCandidate[] {
  const candidates: ScoredCandidate[] = [];
  const opponent: Player = state.currentPlayer === 'white' ? 'black' : 'white';
  const legalMoves = getLegalMoves(state);

  for (const m of legalMoves) {
    const attacker = findPieceAtSquare(state, m.from);
    const target = findPieceAtSquare(state, m.to);
    const isEnemyTarget = target !== null && target.owner === opponent;
    const isQuantumTarget = Boolean(isEnemyTarget && target.isInSuperposition && state.quantumMode);

    let orderScore = 0;
    if (m.san.includes('#')) {
      orderScore += 500000;
    } else if (m.san.includes('+')) {
      orderScore += 350;
    }
    if (isEnemyTarget && target) {
      const victimVal = PIECE_VALUES[target.type];
      const attackerVal = attacker ? PIECE_VALUES[attacker.type] : 100;
      orderScore += 1000 + victimVal * 10 - attackerVal;
      if (isQuantumTarget) {
        // Slightly discount quantum capture ordering relative to guaranteed captures
        orderScore -= Math.round(victimVal * 3);
      }
    }
    if (m.promotion) {
      orderScore += m.promotion === 'q' ? 850 : 200;
    }

    const toPos = squareToPos(m.to);
    if (attacker) {
      const fromPos = squareToPos(m.from);
      orderScore +=
        getPstBonus(attacker.type, attacker.owner, toPos.file, toPos.rank) -
        getPstBonus(attacker.type, attacker.owner, fromPos.file, fromPos.rank);
    }

    let targetProb = 1;
    if (isQuantumTarget && target) {
      const branch = target.positions.find(
        p => p.position.file === toPos.file && p.position.rank === toPos.rank
      );
      targetProb = branch?.probability ?? 0.5;
    }

    candidates.push({
      move: {
        type: 'classical',
        from: m.from,
        to: m.to,
        promotion: m.promotion as PieceSymbol | undefined,
      },
      orderScore,
      isCapture: isEnemyTarget || Boolean(m.captured),
      isQuantumTarget,
      targetProbability: targetProb,
    });
  }

  // Generate high-leverage tactical split candidates when quantum budget allows
  if (
    includeSplits &&
    state.quantumMode &&
    getActiveSuperpositionCount(state, state.currentPlayer) < (state.maxSuperpositions ?? 2)
  ) {
    let totalSplitsAdded = 0;
    for (const [, piece] of state.pieces) {
      if (
        piece.owner !== state.currentPlayer ||
        piece.isInSuperposition ||
        piece.type === 'king' ||
        piece.type === 'pawn'
      ) {
        continue;
      }

      const fromSq = posToSquare(piece.positions[0]!.position);
      const splitTargets = getLegalSplitTargets(state, fromSq);
      if (splitTargets.length < 2) continue;

      // Score destinations by positional quality
      const rankedTargets = splitTargets
        .map(sq => {
          const p = squareToPos(sq);
          return { sq, score: getPstBonus(piece.type, piece.owner, p.file, p.rank) };
        })
        .sort((a, b) => b.score - a.score)
        .slice(0, 3);

      let addedForPiece = 0;
      for (let i = 0; i < rankedTargets.length && addedForPiece < maxSplitsPerPiece; i++) {
        for (let j = i + 1; j < rankedTargets.length && addedForPiece < maxSplitsPerPiece; j++) {
          const t1 = rankedTargets[i]!;
          const t2 = rankedTargets[j]!;
          const avgScore = (t1.score + t2.score) / 2;
          candidates.push({
            move: {
              type: 'split',
              from: fromSq,
              to: t1.sq,
              to2: t2.sq,
            },
            orderScore: Math.round(avgScore + 35),
            isCapture: false,
            isQuantumTarget: false,
            targetProbability: 1,
          });
          addedForPiece++;
          totalSplitsAdded++;
          if (totalSplitsAdded >= 6) break;
        }
        if (totalSplitsAdded >= 6) break;
      }
      if (totalSplitsAdded >= 6) break;
    }
  }

  candidates.sort((a, b) => b.orderScore - a.orderScore);
  return candidates;
}

interface SearchContext {
  nodes: number;
  deadlineMs: number;
  timedOut: boolean;
  useExpectimax: boolean;
}

function applyCandidateMove(
  state: QuantumGameState,
  move: QuantumMove,
  seed: number
): QuantumGameState | null {
  if (move.type === 'split' && move.to2) {
    const res = makeSplitMove(state, move.from, move.to, move.to2);
    return res.success ? res.newState : null;
  }
  const res = makeMove(state, move.from, move.to, move.promotion, seed);
  return res.success ? res.newState : null;
}

function alphaBeta(
  state: QuantumGameState,
  depth: number,
  alpha: number,
  beta: number,
  perspective: Player,
  ply: number,
  ctx: SearchContext
): number {
  ctx.nodes++;
  if ((ctx.nodes & 63) === 0 && Date.now() >= ctx.deadlineMs) {
    ctx.timedOut = true;
    return evaluateState(state, perspective);
  }

  if (isGameOver(state)) {
    const base = evaluateState(state, perspective);
    // Prefer faster mates and slower losses
    if (base > 50000) return base - ply * 10;
    if (base < -50000) return base + ply * 10;
    return base;
  }

  if (depth <= 0) {
    return evaluateState(state, perspective);
  }

  const maximizing = state.currentPlayer === perspective;
  const allowSplits = depth >= 2 && ply === 0;
  const candidates = generateCandidates(state, allowSplits, 1);

  if (candidates.length === 0) {
    return evaluateState(state, perspective);
  }

  if (maximizing) {
    let best = -Infinity;
    for (const cand of candidates) {
      let val: number;
      if (ctx.useExpectimax && cand.isQuantumTarget && depth >= 1) {
        const hitState = applyCandidateMove(state, cand.move, EXPECTIMAX_HIT_SEED);
        const missState = applyCandidateMove(state, cand.move, EXPECTIMAX_MISS_SEED);
        if (!hitState && !missState) continue;
        const hitVal = hitState
          ? alphaBeta(hitState, depth - 1, alpha, beta, perspective, ply + 1, ctx)
          : -Infinity;
        const missVal = missState
          ? alphaBeta(missState, depth - 1, alpha, beta, perspective, ply + 1, ctx)
          : -Infinity;
        val =
          hitState && missState
            ? Math.round(cand.targetProbability * hitVal + (1 - cand.targetProbability) * missVal)
            : Math.max(hitVal, missVal);
      } else {
        const next = applyCandidateMove(state, cand.move, EXPECTIMAX_HIT_SEED);
        if (!next) continue;
        val = alphaBeta(next, depth - 1, alpha, beta, perspective, ply + 1, ctx);
      }

      if (val > best) best = val;
      if (best > alpha) alpha = best;
      if (beta <= alpha || ctx.timedOut) break;
    }
    return best === -Infinity ? evaluateState(state, perspective) : best;
  } else {
    let best = Infinity;
    for (const cand of candidates) {
      let val: number;
      if (ctx.useExpectimax && cand.isQuantumTarget && depth >= 1) {
        const hitState = applyCandidateMove(state, cand.move, EXPECTIMAX_HIT_SEED);
        const missState = applyCandidateMove(state, cand.move, EXPECTIMAX_MISS_SEED);
        if (!hitState && !missState) continue;
        const hitVal = hitState
          ? alphaBeta(hitState, depth - 1, alpha, beta, perspective, ply + 1, ctx)
          : Infinity;
        const missVal = missState
          ? alphaBeta(missState, depth - 1, alpha, beta, perspective, ply + 1, ctx)
          : Infinity;
        val =
          hitState && missState
            ? Math.round(cand.targetProbability * hitVal + (1 - cand.targetProbability) * missVal)
            : Math.min(hitVal, missVal);
      } else {
        const next = applyCandidateMove(state, cand.move, EXPECTIMAX_HIT_SEED);
        if (!next) continue;
        val = alphaBeta(next, depth - 1, alpha, beta, perspective, ply + 1, ctx);
      }

      if (val < best) best = val;
      if (best < beta) beta = best;
      if (beta <= alpha || ctx.timedOut) break;
    }
    return best === Infinity ? evaluateState(state, perspective) : best;
  }
}

function deterministicUnitRandom(seed: number): number {
  const next = (Math.abs(Math.floor(seed)) * 1103515245 + 12345) & 0x7fffffff;
  return next / 0x7fffffff;
}

/**
 * Choose a move (classical or quantum split) for the current side to move.
 */
export function chooseBotMove(
  state: QuantumGameState,
  difficulty: BotDifficulty = 'club',
  varietySeed?: number
): BotMoveDecision | null {
  if (isGameOver(state)) return null;

  const perspective = state.currentPlayer;
  const maxDepth = difficulty === 'casual' ? 1 : difficulty === 'club' ? 2 : 3;
  const budgetMs = difficulty === 'casual' ? 120 : difficulty === 'club' ? 260 : 450;

  const candidates = generateCandidates(
    state,
    state.quantumMode,
    difficulty === 'casual' ? 1 : 2
  );
  if (candidates.length === 0) return null;

  const deadlineMs = Date.now() + budgetMs;
  const useExpectimax = difficulty !== 'casual';
  let totalNodes = 0;
  let bestScored: Array<{ move: QuantumMove; score: number }> = [];

  // Iterative deepening ensures depth-1 tactics (mate in 1, hanging pieces) always complete
  for (let depth = 1; depth <= maxDepth; depth++) {
    const ctx: SearchContext = {
      nodes: 0,
      deadlineMs,
      timedOut: false,
      useExpectimax,
    };

    const currentScored: Array<{ move: QuantumMove; score: number }> = [];
    for (const cand of candidates) {
      let score: number;

      if (ctx.useExpectimax && cand.isQuantumTarget) {
        const hitState = applyCandidateMove(state, cand.move, EXPECTIMAX_HIT_SEED);
        const missState = applyCandidateMove(state, cand.move, EXPECTIMAX_MISS_SEED);
        if (!hitState && !missState) continue;
        const hitVal = hitState
          ? alphaBeta(hitState, depth - 1, -Infinity, Infinity, perspective, 1, ctx)
          : -Infinity;
        const missVal = missState
          ? alphaBeta(missState, depth - 1, -Infinity, Infinity, perspective, 1, ctx)
          : -Infinity;
        score =
          hitState && missState
            ? Math.round(cand.targetProbability * hitVal + (1 - cand.targetProbability) * missVal)
            : Math.max(hitVal, missVal);
      } else {
        const next = applyCandidateMove(state, cand.move, EXPECTIMAX_HIT_SEED);
        if (!next) continue;
        score = alphaBeta(next, depth - 1, -Infinity, Infinity, perspective, 1, ctx);
      }

      currentScored.push({ move: cand.move, score });
      if (ctx.timedOut && depth > 1) break;
    }

    totalNodes += ctx.nodes;
    if (currentScored.length > 0 && (!ctx.timedOut || bestScored.length === 0)) {
      currentScored.sort((a, b) => b.score - a.score);
      bestScored = currentScored;
      // Stop immediately if a forced mate is found
      if (bestScored[0]!.score >= 90000) break;
    }
    if (ctx.timedOut || Date.now() >= deadlineMs) break;
  }

  const scored = bestScored;
  if (scored.length === 0) return null;

  const randVal =
    varietySeed !== undefined ? deterministicUnitRandom(varietySeed) : Math.random();

  let chosen = scored[0]!;
  if (difficulty === 'casual') {
    const pool = scored.slice(0, Math.min(4, scored.length));
    const idx = Math.min(pool.length - 1, Math.floor(randVal * pool.length));
    chosen = pool[idx]!;
  } else if (difficulty === 'club') {
    const bestScore = scored[0]!.score;
    const nearBest = scored.filter(s => bestScore - s.score <= 18).slice(0, 3);
    const idx = Math.min(nearBest.length - 1, Math.floor(randVal * nearBest.length));
    chosen = nearBest[idx]!;
  } else {
    const bestScore = scored[0]!.score;
    const tied = scored.filter(s => bestScore - s.score <= 5).slice(0, 2);
    const idx = Math.min(tied.length - 1, Math.floor(randVal * tied.length));
    chosen = tied[idx]!;
  }

  return {
    move: chosen.move,
    evaluation: chosen.score,
    nodesSearched: totalNodes,
    isSplit: chosen.move.type === 'split',
  };
}
