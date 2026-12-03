/**
 * Tests for ChessEngine.ts: classical chess rules, quantum split/superposition,
 * deterministic collapse, ghost-branch captures, collision invariants, castling,
 * real promotion, checkmate, and serialization.
 */

import { describe, it, expect } from 'vitest';
import type { Square } from 'chess.js';
import {
  createGame,
  makeMove,
  makeSplitMove,
  collapsePiece,
  getBoardPosition,
  getSuperpositionPieces,
  getLegalMovesFromSquare,
  getLegalSplitTargets,
  isLegalMove,
  canSplitPiece,
  findPieceAtSquare,
  posToSquare,
  squareToPos,
  isGameOver,
  toQuantumFEN,
  setQuantumMode,
  type QuantumGameState,
  type QuantumPiece,
} from './ChessEngine';

function findSuperposition(state: QuantumGameState): QuantumPiece | undefined {
  for (const [, p] of state.pieces) {
    if (p.isInSuperposition) return p;
  }
  return undefined;
}

function play(state: QuantumGameState, moves: [Square, Square][], seed = 1): QuantumGameState {
  let s = state;
  for (const [from, to] of moves) {
    const res = makeMove(s, from, to, undefined, seed);
    if (!res.success) throw new Error(`Illegal move ${from}->${to}: ${res.error}`);
    s = res.newState;
  }
  return s;
}

describe('coordinate helpers', () => {
  it('round-trips every square', () => {
    const files = 'abcdefgh';
    for (let f = 0; f < 8; f++) {
      for (let r = 0; r < 8; r++) {
        const sq = `${files[f]}${r + 1}` as Square;
        expect(posToSquare({ file: f, rank: r })).toBe(sq);
        expect(squareToPos(sq)).toEqual({ file: f, rank: r });
      }
    }
  });
});

describe('createGame', () => {
  it('starts with 32 uniquely-identified pieces, white to move', () => {
    const s = createGame();
    expect(s.pieces.size).toBe(32);
    expect(new Set([...s.pieces.keys()]).size).toBe(32);
    expect(s.currentPlayer).toBe('white');
    expect(s.gameStatus).toBe('active');
    expect(s.turnNumber).toBe(1);
  });

  it('places kings on e1 and e8 at full probability', () => {
    const s = createGame();
    const wk = findPieceAtSquare(s, 'e1');
    const bk = findPieceAtSquare(s, 'e8');
    expect(wk?.type).toBe('king');
    expect(wk?.owner).toBe('white');
    expect(bk?.type).toBe('king');
    expect(bk?.owner).toBe('black');
    expect(wk?.positions[0]?.probability).toBe(1);
  });
});

describe('classical moves', () => {
  it('allows a legal pawn move and alternates the turn', () => {
    const s = createGame();
    const res = makeMove(s, 'e2', 'e4');
    expect(res.success).toBe(true);
    expect(res.newState.currentPlayer).toBe('black');
    expect(findPieceAtSquare(res.newState, 'e4')?.type).toBe('pawn');
    expect(findPieceAtSquare(res.newState, 'e2')).toBeNull();
  });

  it('rejects an illegal move without mutating state', () => {
    const s = createGame();
    const res = makeMove(s, 'e2', 'e5');
    expect(res.success).toBe(false);
    expect(res.newState).toBe(s);
  });

  it('records classical captures', () => {
    let s = play(createGame(), [['e2', 'e4'], ['d7', 'd5']]);
    const res = makeMove(s, 'e4', 'd5');
    expect(res.success).toBe(true);
    s = res.newState;
    expect(findPieceAtSquare(s, 'd5')?.owner).toBe('white');
    expect(s.pieces.size).toBe(31);
  });

  it('promotes a pawn on the 8th rank to queen or knight', () => {
    // Reach 8th rank legally: 1.a4 b5 2.axb5 a6 3.bxa6 Bb7 4.axb7 Nc6 5.bxa8=Q
    const prePromo = play(createGame(), [
      ['a2', 'a4'], ['b7', 'b5'],
      ['a4', 'b5'], ['a7', 'a6'],
      ['b5', 'a6'], ['c8', 'b7'],
      ['a6', 'b7'], ['b8', 'c6'],
    ]);
    const promoQ = makeMove(prePromo, 'b7', 'a8', 'q');
    expect(promoQ.success).toBe(true);
    expect(findPieceAtSquare(promoQ.newState, 'a8')?.type).toBe('queen');
    expect(promoQ.newState.chess.get('a8')?.type).toBe('q');

    const promoN = makeMove(prePromo, 'b7', 'a8', 'n');
    expect(promoN.success).toBe(true);
    expect(findPieceAtSquare(promoN.newState, 'a8')?.type).toBe('knight');
    expect(promoN.newState.chess.get('a8')?.type).toBe('n');
  });
});

describe('castling', () => {
  it('kingside castling moves both king and rook', () => {
    let s = play(createGame(), [
      ['e2', 'e4'], ['e7', 'e5'],
      ['g1', 'f3'], ['b8', 'c6'],
      ['f1', 'c4'], ['f8', 'c5'],
    ]);
    const res = makeMove(s, 'e1', 'g1');
    expect(res.success).toBe(true);
    s = res.newState;
    expect(findPieceAtSquare(s, 'g1')?.type).toBe('king');
    expect(findPieceAtSquare(s, 'f1')?.type).toBe('rook');
    expect(findPieceAtSquare(s, 'h1')).toBeNull();
  });
});

describe('checkmate detection', () => {
  it("declares black_wins on Fool's mate", () => {
    const s = play(createGame(), [
      ['f2', 'f3'], ['e7', 'e5'],
      ['g2', 'g4'], ['d8', 'h4'],
    ]);
    expect(s.gameStatus).toBe('black_wins');
    expect(isGameOver(s)).toBe(true);
    // Further moves after checkmate are rejected
    expect(makeMove(s, 'e2', 'e4').success).toBe(false);
  });
});

describe('quantum split (superposition)', () => {
  it('splits a knight into two 50/50 positions', () => {
    const s = play(createGame(), [['g1', 'f3'], ['g8', 'f6']]);
    const res = makeSplitMove(s, 'f3', 'd4', 'g5');
    expect(res.success).toBe(true);
    const sp = findSuperposition(res.newState)!;
    expect(sp.type).toBe('knight');
    expect(sp.isInSuperposition).toBe(true);
    expect(sp.positions).toHaveLength(2);
    expect(sp.positions.map(p => p.probability)).toEqual([0.5, 0.5]);
    const squares = sp.positions.map(p => posToSquare(p.position)).sort();
    expect(squares).toEqual(['d4', 'g5']);
  });

  it('forbids kings and pawns from splitting', () => {
    const s = createGame();
    expect(makeSplitMove(s, 'e2', 'e3', 'e4').success).toBe(false);
    expect(canSplitPiece(s, 'e2')).toBe(false);

    const s2 = play(createGame(), [
      ['e2', 'e4'], ['e7', 'e5'],
      ['e1', 'e2'], ['b8', 'c6'],
    ]);
    const res = makeSplitMove(s2, 'e2', 'e3', 'f3');
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/king/i);
    expect(canSplitPiece(s2, 'e2')).toBe(false);
  });

  it('forbids splitting onto an enemy piece (splits cannot capture)', () => {
    const s = play(createGame(), [['g1', 'f3'], ['e7', 'e5']]);
    const res = makeSplitMove(s, 'f3', 'e5', 'd4');
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/enemy/i);
    expect(getLegalSplitTargets(s, 'f3')).not.toContain('e5');
  });

  it('rejects splitting a piece already in superposition', () => {
    let s = play(createGame(), [['g1', 'f3'], ['g8', 'f6']]);
    s = makeSplitMove(s, 'f3', 'd4', 'g5').newState;
    s = makeMove(s, 'e7', 'e5').newState;
    const res = makeSplitMove(s, 'd4', 'c6', 'e6');
    expect(res.success).toBe(false);
  });

  it('enforces the max-superposition limit', () => {
    const s = createGame();
    s.maxSuperpositions = 1;
    let st = play(s, [['g1', 'f3'], ['g8', 'f6']]);
    st = makeSplitMove(st, 'f3', 'd4', 'g5').newState;
    st = makeMove(st, 'e7', 'e5').newState;
    const res = makeSplitMove(st, 'b1', 'a3', 'c3');
    expect(res.success).toBe(false);
    expect(res.error).toMatch(/max/i);
    expect(getLegalSplitTargets(st, 'b1')).toEqual([]);
  });

  it('is disabled when quantum mode is off', () => {
    const s = setQuantumMode(play(createGame(), [['g1', 'f3'], ['g8', 'f6']]), false);
    expect(makeSplitMove(s, 'f3', 'd4', 'g5').success).toBe(false);
  });
});

describe('quantum invariants and regression fixes', () => {
  it('prevents friendly pieces from moving or splitting onto a friendly ghost branch', () => {
    // White splits knight f3 -> d4 (primary) and g5 (ghost).
    let s = play(createGame(), [
      ['e2', 'e4'], ['a7', 'a6'],
      ['g1', 'f3'], ['h7', 'h6'],
    ]);
    s = makeSplitMove(s, 'f3', 'd4', 'g5').newState;
    s = makeMove(s, 'b7', 'b6').newState;

    // White's c1 bishop can see g5, but g5 holds White's own knight ghost!
    expect(isLegalMove(s, 'c1', 'g5')).toBe(false);
    expect(makeMove(s, 'c1', 'g5').success).toBe(false);
    expect(getLegalSplitTargets(s, 'c1')).not.toContain('g5');
    expect(makeSplitMove(s, 'c1', 'd2', 'g5').success).toBe(false);
  });

  it('allows diagonal pawn capture onto an enemy ghost branch (to2) with both collapse outcomes', () => {
    // Setup: Black pawn on f5, White knight splits f3 -> d4 (primary) / g5 (ghost).
    // Wait: a Black pawn on h6 attacks g5 diagonally!
    let s = play(createGame(), [
      ['g1', 'f3'], ['h7', 'h6'],
    ]);
    s = makeSplitMove(s, 'f3', 'd4', 'g5').newState; // d4 primary, g5 ghost; Black to move
    const sp = findSuperposition(s)!;

    // Verify g5 is recognized as a legal diagonal capture for Black's h6 pawn
    expect(isLegalMove(s, 'h6', 'g5')).toBe(true);
    expect(getLegalMovesFromSquare(s, 'h6').some(m => m.to === 'g5')).toBe(true);

    let sawCapture = false;
    let sawEscape = false;
    for (let seed = 1; seed <= 30 && !(sawCapture && sawEscape); seed++) {
      const res = makeMove(s, 'h6', 'g5', undefined, seed);
      expect(res.success).toBe(true);
      expect(res.collapseResult).toBeDefined();
      if (res.collapseResult!.wasCapture) {
        sawCapture = true;
        expect(res.newState.pieces.has(sp.id)).toBe(false);
        expect(res.newState.chess.get('d4')).toBeUndefined();
        expect(res.newState.chess.get('g5')?.color).toBe('b');
        expect(res.newState.chess.get('g5')?.type).toBe('p');
      } else {
        sawEscape = true;
        const survivor = res.newState.pieces.get(sp.id)!;
        expect(survivor.isInSuperposition).toBe(false);
        expect(posToSquare(survivor.positions[0]!.position)).toBe('d4');
        // chess.js must stay completely synchronized after pawn escape!
        expect(res.newState.chess.get('d4')?.type).toBe('n');
        expect(res.newState.chess.get('d4')?.color).toBe('w');
        expect(res.newState.chess.get('g5')?.type).toBe('p');
        expect(res.newState.chess.get('g5')?.color).toBe('b');
        expect(res.newState.currentPlayer).toBe('white');
        // White can legally continue from the synchronized state
        expect(makeMove(res.newState, 'e2', 'e4').success).toBe(true);
      }
    }
    expect(sawCapture).toBe(true);
    expect(sawEscape).toBe(true);
  });

  it('recognizes moves from a superposed ghost branch in isLegalMove and moves cleanly', () => {
    let s = play(createGame(), [['g1', 'f3'], ['g8', 'f6']]);
    s = makeSplitMove(s, 'f3', 'd4', 'g5').newState;
    s = makeMove(s, 'e7', 'e6').newState;

    // White's ghost knight at g5 can jump to e4 or f7
    expect(isLegalMove(s, 'g5', 'e4')).toBe(true);
    const res = makeMove(s, 'g5', 'e4');
    expect(res.success).toBe(true);
    expect(findPieceAtSquare(res.newState, 'e4')?.type).toBe('knight');
    expect(findPieceAtSquare(res.newState, 'd4')).toBeNull();
    expect(res.newState.chess.get('e4')?.type).toBe('n');
    expect(res.newState.chess.get('d4')).toBeUndefined();
  });

  it('keeps chess.js synchronized when collapsePiece resolves to the ghost branch', () => {
    const base = makeSplitMove(
      play(createGame(), [['g1', 'f3'], ['g8', 'f6']]),
      'f3', 'd4', 'g5'
    ).newState;
    const sp = findSuperposition(base)!;

    let collapsedToGhost = false;
    for (let seed = 1; seed <= 30; seed++) {
      const res = collapsePiece(base, sp.id, seed)!;
      if (res.collapsedTo === 'g5') {
        collapsedToGhost = true;
        expect(res.newState.chess.get('g5')?.type).toBe('n');
        expect(res.newState.chess.get('g5')?.color).toBe('w');
        expect(res.newState.chess.get('d4')).toBeUndefined();
        break;
      }
    }
    expect(collapsedToGhost).toBe(true);
  });
});

describe('deterministic collapse', () => {
  it('collapsePiece is reproducible for a fixed seed', () => {
    const base = makeSplitMove(
      play(createGame(), [['g1', 'f3'], ['g8', 'f6']]),
      'f3', 'd4', 'g5'
    ).newState;
    const sp = findSuperposition(base)!;
    const a = collapsePiece(base, sp.id, 42);
    const b = collapsePiece(base, sp.id, 42);
    expect(a).not.toBeNull();
    expect(a!.collapsedTo).toBe(b!.collapsedTo);
    expect(a!.probability).toBe(0.5);
    const collapsed = a!.newState.pieces.get(sp.id)!;
    expect(collapsed.isInSuperposition).toBe(false);
    expect(collapsed.positions).toHaveLength(1);
    expect(collapsed.positions[0]!.probability).toBe(1);
  });

  function superposedKnightUnderAttack(): QuantumGameState {
    let s = play(createGame(), [
      ['e2', 'e4'], ['e7', 'e5'],
      ['g1', 'f3'], ['d7', 'd6'],
    ]);
    s = makeSplitMove(s, 'f3', 'd4', 'g5').newState;
    return s;
  }

  it('collapse on capture is deterministic and produces a valid outcome', () => {
    const pre = superposedKnightUnderAttack();
    const sp = findSuperposition(pre)!;
    const r1 = makeMove(pre, 'e5', 'd4', undefined, 123);
    const r2 = makeMove(pre, 'e5', 'd4', undefined, 123);
    expect(r1.success && r2.success).toBe(true);
    expect(r1.collapseResult).toBeDefined();
    expect(r1.collapseResult!.pieceId).toBe(sp.id);
    expect(r1.collapseResult!.probability).toBe(0.5);
    expect(r1.collapseResult!.wasCapture).toBe(r2.collapseResult!.wasCapture);
    expect(r1.collapseResult!.collapsedTo).toBe(r2.collapseResult!.collapsedTo);
  });

  it('both capture and escape outcomes are reachable across seeds', () => {
    const pre = superposedKnightUnderAttack();
    const sp = findSuperposition(pre)!;
    let sawCapture = false;
    let sawEscape = false;
    for (let seed = 1; seed <= 40 && !(sawCapture && sawEscape); seed++) {
      const res = makeMove(pre, 'e5', 'd4', undefined, seed);
      const cr = res.collapseResult!;
      if (cr.wasCapture) {
        sawCapture = true;
        expect(res.newState.pieces.has(sp.id)).toBe(false);
      } else {
        sawEscape = true;
        const survivor = res.newState.pieces.get(sp.id)!;
        expect(survivor.isInSuperposition).toBe(false);
        expect(posToSquare(survivor.positions[0]!.position)).toBe('g5');
        expect(findPieceAtSquare(res.newState, 'd4')?.owner).toBe('black');
      }
    }
    expect(sawCapture).toBe(true);
    expect(sawEscape).toBe(true);
  });
});

describe('board rendering', () => {
  it('surfaces classical and superposition pieces accurately', () => {
    const s = makeSplitMove(
      play(createGame(), [['g1', 'f3'], ['g8', 'f6']]),
      'f3', 'd4', 'g5'
    ).newState;
    const pos = getBoardPosition(s);
    expect(pos['d4']?.pieceType).toBe('wN');
    expect(pos['g5']?.pieceType).toBe('wN');
    expect(pos['e1']?.pieceType).toBe('wK');
    const sp = getSuperpositionPieces(s);
    expect(sp.map(x => x.square).sort()).toEqual(['d4', 'g5']);
  });
});

describe('serialization', () => {
  it('emits a quantum FEN capturing superposition data', () => {
    const s = makeSplitMove(
      play(createGame(), [['g1', 'f3'], ['g8', 'f6']]),
      'f3', 'd4', 'g5'
    ).newState;
    const qfen = toQuantumFEN(s);
    expect(qfen).toContain('|');
    expect(qfen).toMatch(/d4@50/);
    expect(qfen).toMatch(/g5@50/);
  });
});
