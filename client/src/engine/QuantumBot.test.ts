/**
 * Tests for QuantumBot.ts: evaluation symmetry, tactical accuracy,
 * Expectimax handling of superposed targets, split move legality, and difficulty tiers.
 */

import { describe, it, expect } from 'vitest';
import type { Square } from 'chess.js';
import {
  createGame,
  makeMove,
  makeSplitMove,
  setQuantumMode,
  type QuantumGameState,
} from './ChessEngine';
import { chooseBotMove, evaluateState, type BotDifficulty } from './QuantumBot';

function play(state: QuantumGameState, moves: [Square, Square][]): QuantumGameState {
  let s = state;
  for (const [from, to] of moves) {
    const res = makeMove(s, from, to, undefined, 2);
    if (!res.success) throw new Error(`Illegal move ${from}->${to}: ${res.error}`);
    s = res.newState;
  }
  return s;
}

describe('evaluateState', () => {
  it('scores the symmetric opening position at 0 for both sides', () => {
    const s = createGame();
    expect(evaluateState(s, 'white')).toBe(0);
    expect(evaluateState(s, 'black')).toBe(0);
  });

  it('scores checkmate maximally for the winning side', () => {
    const mate = play(createGame(), [
      ['f2', 'f3'], ['e7', 'e5'],
      ['g2', 'g4'], ['d8', 'h4'],
    ]);
    expect(evaluateState(mate, 'black')).toBe(100000);
    expect(evaluateState(mate, 'white')).toBe(-100000);
  });
});

describe('chooseBotMove', () => {
  it.each<BotDifficulty>(['casual', 'club', 'tactician'])(
    'returns a legal executable move for %s difficulty',
    difficulty => {
      const s = createGame(true, 2);
      const decision = chooseBotMove(s, difficulty, 42);
      expect(decision).not.toBeNull();
      expect(decision!.nodesSearched).toBeGreaterThan(0);

      const move = decision!.move;
      if (move.type === 'split' && move.to2) {
        const res = makeSplitMove(s, move.from, move.to, move.to2);
        expect(res.success).toBe(true);
      } else {
        const res = makeMove(s, move.from, move.to, move.promotion, 42);
        expect(res.success).toBe(true);
      }
    }
  );

  it('finds checkmate in 1 reliably on club and tactician', () => {
    // 1.f3 e5 2.g4 -> Black has Qh4#
    const preMate = play(createGame(), [
      ['f2', 'f3'], ['e7', 'e5'],
      ['g2', 'g4'],
    ]);
    for (const diff of ['club', 'tactician'] as const) {
      const decision = chooseBotMove(preMate, diff, 7);
      expect(decision).not.toBeNull();
      expect(decision!.move.from).toBe('d8');
      expect(decision!.move.to).toBe('h4');
    }
  });

  it('captures a hanging queen instead of ignoring it', () => {
    // 1.e4 d5 2.Qh5?? Nf6? -> wait, simplest: 1.e4 d5 2.Qf3 dxe4 3.Qxe4 -> no, hang White queen on f5:
    // 1.e4 e5 2.Qg4 d6 -> Black's c8 bishop can capture White's queen on g4!
    const hangingQueen = play(createGame(), [
      ['e2', 'e4'], ['e7', 'e5'],
      ['d1', 'g4'], ['d7', 'd6'],
      ['a2', 'a3'], // White ignores the attack on g4
    ]);
    const decision = chooseBotMove(hangingQueen, 'club', 11);
    expect(decision).not.toBeNull();
    expect(decision!.move.to).toBe('g4');
  });

  it('never generates split moves when quantum mode is disabled', () => {
    const s = setQuantumMode(createGame(), false);
    const decision = chooseBotMove(s, 'tactician', 19);
    expect(decision).not.toBeNull();
    expect(decision!.isSplit).toBe(false);
    expect(decision!.move.type).toBe('classical');
  });

  it('evaluates positions with superposed enemy pieces via Expectimax cleanly', () => {
    let s = play(createGame(), [
      ['e2', 'e4'], ['e7', 'e5'],
      ['g1', 'f3'], ['d7', 'd6'],
    ]);
    s = makeSplitMove(s, 'f3', 'd4', 'g5').newState; // White knight superposed at d4/g5, Black to move

    const decision = chooseBotMove(s, 'tactician', 5);
    expect(decision).not.toBeNull();
    const m = decision!.move;
    const applied =
      m.type === 'split' && m.to2
        ? makeSplitMove(s, m.from, m.to, m.to2)
        : makeMove(s, m.from, m.to, m.promotion, 5);
    expect(applied.success).toBe(true);
  });

  it('returns null when the game is already over', () => {
    const mate = play(createGame(), [
      ['f2', 'f3'], ['e7', 'e5'],
      ['g2', 'g4'], ['d8', 'h4'],
    ]);
    expect(chooseBotMove(mate, 'club')).toBeNull();
  });
});
