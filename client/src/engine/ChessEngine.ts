/**
 * ChessEngine - Wraps chess.js for chess rules with a quantum mechanics layer.
 *
 * Quantum features:
 * - Split moves: non-king, non-pawn pieces can split into a 50/50 superposition across two empty squares.
 * - Probability tracking: each piece tracks its positions and probabilities.
 * - Deterministic measurement collapse: capturing a superposed piece triggers seeded collapse.
 * - Consistent chess.js sync: ghost branches cannot overlap friendly pieces, diagonal pawn captures
 *   onto ghost branches are legal, and collapsePiece keeps chess.js synchronized.
 */

import { Chess } from 'chess.js';
import type { Square, Move as ChessMove, PieceSymbol } from 'chess.js';

export type Player = 'white' | 'black';
export type PieceType = 'king' | 'queen' | 'rook' | 'bishop' | 'knight' | 'pawn';

export interface Position {
  file: number; // 0-7 (a-h)
  rank: number; // 0-7 (1-8)
}

export interface QuantumPosition {
  position: Position;
  probability: number;
}

export interface QuantumPiece {
  id: string;
  type: PieceType;
  owner: Player;
  positions: QuantumPosition[];
  isInSuperposition: boolean;
}

export interface QuantumGameState {
  pieces: Map<string, QuantumPiece>;
  currentPlayer: Player;
  turnNumber: number;
  gameStatus: GameStatus;
  moveHistory: MoveRecord[];
  quantumMode: boolean;
  maxSuperpositions: number;
  lastCollapseResult?: CollapseResult;
  chess: Chess;
  result?: 'white_wins' | 'black_wins' | 'draw';
  resultReason?:
    | 'checkmate'
    | 'stalemate'
    | 'resignation'
    | 'timeout'
    | 'agreement'
    | 'repetition'
    | 'insufficient_material'
    | '50_move';
}

export type GameStatus =
  | 'active'
  | 'white_wins'
  | 'black_wins'
  | 'draw_stalemate'
  | 'draw_50_move'
  | 'draw_agreement'
  | 'draw_repetition'
  | 'draw_insufficient';

export interface MoveRecord {
  from: string;
  to: string;
  to2?: string;
  piece: string;
  type: 'classical' | 'split' | 'merge' | 'capture' | 'quantum_capture';
  san?: string;
  captured?: string;
  promotion?: PieceType;
  collapseResult?: CollapseResult;
}

export interface CollapseResult {
  pieceId: string;
  collapsedTo: Square;
  probability: number;
  wasCapture: boolean;
}

export interface QuantumMove {
  type: 'classical' | 'split';
  from: Square;
  to: Square;
  to2?: Square;
  promotion?: PieceSymbol;
}

// Seeded PRNG for deterministic collapse across peers
let rngSeed = Date.now() & 0x7fffffff;
export function setRngSeed(seed: number): void {
  rngSeed = (Math.abs(Math.floor(seed)) || 1) & 0x7fffffff;
}

function seededRandom(): number {
  rngSeed = (rngSeed * 1103515245 + 12345) & 0x7fffffff;
  return rngSeed / 0x7fffffff;
}

export function posToSquare(pos: Position): Square {
  const files = 'abcdefgh';
  return `${files[pos.file]}${pos.rank + 1}` as Square;
}

export function squareToPos(square: Square): Position {
  const file = square.charCodeAt(0) - 'a'.charCodeAt(0);
  const rank = parseInt(square[1], 10) - 1;
  return { file, rank };
}

function chessPieceToType(piece: PieceSymbol): PieceType {
  const map: Record<PieceSymbol, PieceType> = {
    k: 'king',
    q: 'queen',
    r: 'rook',
    b: 'bishop',
    n: 'knight',
    p: 'pawn',
  };
  return map[piece];
}

function pieceTypeToSymbol(type: PieceType): PieceSymbol {
  const map: Record<PieceType, PieceSymbol> = {
    king: 'k',
    queen: 'q',
    rook: 'r',
    bishop: 'b',
    knight: 'n',
    pawn: 'p',
  };
  return map[type];
}

function playerToColor(player: Player): 'w' | 'b' {
  return player === 'white' ? 'w' : 'b';
}

function findChessSquareForPiece(chess: Chess, piece: QuantumPiece): Square | null {
  const color = playerToColor(piece.owner);
  const sym = pieceTypeToSymbol(piece.type);
  for (const qPos of piece.positions) {
    if (qPos.probability <= 0) continue;
    const sq = posToSquare(qPos.position);
    const onBoard = chess.get(sq);
    if (onBoard && onBoard.color === color && onBoard.type === sym) {
      return sq;
    }
  }
  return null;
}

/**
 * Relocate a piece on a chess.js instance from its current represented branch
 * to targetSquare, keeping the chess.js board valid.
 */
function relocatePieceOnChess(chess: Chess, piece: QuantumPiece, targetSquare: Square): boolean {
  const currentSq = findChessSquareForPiece(chess, piece);
  if (currentSq === targetSquare) {
    return true;
  }
  if (chess.get(targetSquare)) {
    return false;
  }
  const color = playerToColor(piece.owner);
  const sym = pieceTypeToSymbol(piece.type);
  if (currentSq) {
    chess.remove(currentSq);
  }
  return chess.put({ type: sym, color }, targetSquare);
}

/**
 * Remove all squares of a piece from chess.js (handles superposition cleanup).
 */
function removePieceFromChess(chess: Chess, piece: QuantumPiece): void {
  const color = playerToColor(piece.owner);
  const sym = pieceTypeToSymbol(piece.type);
  for (const qPos of piece.positions) {
    const sq = posToSquare(qPos.position);
    const onBoard = chess.get(sq);
    if (onBoard && onBoard.color === color && onBoard.type === sym) {
      chess.remove(sq);
    }
  }
}

/**
 * Evaluate standard game termination conditions from a chess.js instance.
 */
function evaluateGameStatus(chess: Chess, mover: Player): GameStatus {
  if (chess.isCheckmate()) {
    return mover === 'white' ? 'white_wins' : 'black_wins';
  }
  if (chess.isStalemate()) {
    return 'draw_stalemate';
  }
  if (chess.isDraw()) {
    if (chess.isThreefoldRepetition()) return 'draw_repetition';
    if (chess.isInsufficientMaterial()) return 'draw_insufficient';
    return 'draw_50_move';
  }
  return 'active';
}

/**
 * Advance chess.js state manually for the rare quantum edge case where a pawn
 * attempts a diagonal capture onto a superposed enemy piece that escapes to its
 * other square (so the target square is now empty).
 */
function applyManualPawnEscapeMove(
  chess: Chess,
  from: Square,
  to: Square,
  mover: Player,
  promotion?: PieceSymbol
): boolean {
  const color = playerToColor(mover);
  const rankNum = parseInt(to[1], 10);
  const isPromoRank = (mover === 'white' && rankNum === 8) || (mover === 'black' && rankNum === 1);
  const placedType: PieceSymbol = isPromoRank ? (promotion ?? 'q') : 'p';

  chess.remove(from);
  if (!chess.put({ type: placedType, color }, to)) {
    return false;
  }

  const parts = chess.fen().split(' ');
  const nextTurn = mover === 'white' ? 'b' : 'w';
  const fullMove = parseInt(parts[5] ?? '1', 10) + (mover === 'black' ? 1 : 0);
  const updatedFen = `${parts[0]} ${nextTurn} ${parts[2]} - 0 ${fullMove}`;
  chess.load(updatedFen);
  return true;
}

/**
 * Collect all squares occupied (classically or as a ghost branch) by a player.
 */
function getOccupiedSquaresByPlayer(
  state: QuantumGameState,
  player: Player,
  excludePieceId?: string
): Set<Square> {
  const occupied = new Set<Square>();
  for (const [id, piece] of state.pieces) {
    if (piece.owner !== player || id === excludePieceId) continue;
    for (const qPos of piece.positions) {
      if (qPos.probability > 0) {
        occupied.add(posToSquare(qPos.position));
      }
    }
  }
  return occupied;
}

/**
 * Create initial game state.
 */
export function createGame(quantumMode: boolean = true, maxSuperpositions: number = 2): QuantumGameState {
  const chess = new Chess();
  const pieces = new Map<string, QuantumPiece>();

  const board = chess.board();
  const pieceCount: Record<string, number> = {};

  for (let rank = 0; rank < 8; rank++) {
    for (let file = 0; file < 8; file++) {
      const square = board[7 - rank]?.[file];
      if (square) {
        const owner: Player = square.color === 'w' ? 'white' : 'black';
        const type = chessPieceToType(square.type);
        const prefix = owner === 'white' ? 'w' : 'b';
        const pieceChar = type === 'knight' ? 'N' : type[0].toUpperCase();
        const key = `${prefix}${pieceChar}`;
        pieceCount[key] = pieceCount[key] || 0;
        const id = `${key}${pieceCount[key]++}`;

        pieces.set(id, {
          id,
          type,
          owner,
          positions: [{ position: { file, rank }, probability: 1.0 }],
          isInSuperposition: false,
        });
      }
    }
  }

  return {
    pieces,
    currentPlayer: 'white',
    turnNumber: 1,
    gameStatus: 'active',
    moveHistory: [],
    quantumMode,
    maxSuperpositions,
    chess,
  };
}

/**
 * Find piece at a given square (prefers classical pieces if any overlap ever existed).
 */
export function findPieceAtSquare(state: QuantumGameState, square: Square): QuantumPiece | null {
  const pos = squareToPos(square);
  let quantumMatch: QuantumPiece | null = null;

  for (const [, piece] of state.pieces) {
    for (const qPos of piece.positions) {
      if (qPos.position.file === pos.file && qPos.position.rank === pos.rank && qPos.probability > 0) {
        if (!piece.isInSuperposition) {
          return piece;
        }
        quantumMatch = piece;
      }
    }
  }
  return quantumMatch;
}

/**
 * Find a specific owner's piece at a square.
 */
function findPieceAtSquareByOwner(
  state: QuantumGameState,
  square: Square,
  owner: Player
): QuantumPiece | null {
  const pos = squareToPos(square);
  for (const [, piece] of state.pieces) {
    if (piece.owner !== owner) continue;
    for (const qPos of piece.positions) {
      if (qPos.position.file === pos.file && qPos.position.rank === pos.rank && qPos.probability > 0) {
        return piece;
      }
    }
  }
  return null;
}

/**
 * Count how many pieces a player currently has in superposition.
 */
export function getActiveSuperpositionCount(state: QuantumGameState, player: Player): number {
  let count = 0;
  for (const [, piece] of state.pieces) {
    if (piece.owner === player && piece.isInSuperposition) {
      count++;
    }
  }
  return count;
}

/**
 * Check whether the piece at square is eligible to initiate a split move.
 */
export function canSplitPiece(state: QuantumGameState, square: Square): boolean {
  if (!state.quantumMode || state.gameStatus !== 'active') return false;
  const piece = findPieceAtSquareByOwner(state, square, state.currentPlayer);
  if (!piece) return false;
  if (piece.type === 'king' || piece.type === 'pawn') return false;
  if (piece.isInSuperposition) return false;
  const maxSuperpositions = state.maxSuperpositions ?? 2;
  if (getActiveSuperpositionCount(state, state.currentPlayer) >= maxSuperpositions) return false;
  return getLegalSplitTargets(state, square).length >= 2;
}

/**
 * Get superposition pieces for UI display.
 */
export function getSuperpositionPieces(state: QuantumGameState): Array<{
  square: Square;
  pieceType: string;
  probability: number;
  pieceId: string;
}> {
  const result: Array<{ square: Square; pieceType: string; probability: number; pieceId: string }> = [];

  for (const [, piece] of state.pieces) {
    if (piece.isInSuperposition) {
      for (const qPos of piece.positions) {
        if (qPos.probability > 0.01) {
          const square = posToSquare(qPos.position);
          const color = piece.owner === 'white' ? 'w' : 'b';
          const typeChar = piece.type === 'knight' ? 'N' : piece.type[0].toUpperCase();
          result.push({
            square,
            pieceType: `${color}${typeChar}`,
            probability: qPos.probability,
            pieceId: piece.id,
          });
        }
      }
    }
  }

  return result;
}

/**
 * Get legal moves for a piece at a specific square, accounting for:
 * - Superposed friendly pieces moving from either branch
 * - Blocking moves onto friendly ghost branches (no friendly overlap)
 * - Capturing enemy superposed pieces on ghost branches (including diagonal pawn captures)
 */
export function getLegalMovesFromSquare(state: QuantumGameState, square: Square): ChessMove[] {
  if (state.gameStatus !== 'active') return [];

  const piece = findPieceAtSquareByOwner(state, square, state.currentPlayer);
  if (!piece) return [];

  const baseChess = new Chess(state.chess.fen());
  if (piece.isInSuperposition) {
    if (!relocatePieceOnChess(baseChess, piece, square)) {
      return [];
    }
  }

  const friendlyOccupied = getOccupiedSquaresByPlayer(state, state.currentPlayer, piece.id);
  const movesByKey = new Map<string, ChessMove>();

  for (const m of baseChess.moves({ square, verbose: true })) {
    if (friendlyOccupied.has(m.to)) continue;
    movesByKey.set(`${m.to}:${m.promotion ?? ''}`, m);
  }

  // Probe enemy ghost branches that chess.js does not currently show on baseChess.
  // This enables diagonal pawn captures (and accurate capture flags) onto ghost squares.
  const opponent: Player = state.currentPlayer === 'white' ? 'black' : 'white';
  for (const [, enemy] of state.pieces) {
    if (enemy.owner !== opponent || !enemy.isInSuperposition) continue;
    for (const qPos of enemy.positions) {
      if (qPos.probability <= 0) continue;
      const ghostSq = posToSquare(qPos.position);
      if (baseChess.get(ghostSq) || friendlyOccupied.has(ghostSq)) continue;

      const probe = new Chess(baseChess.fen());
      if (!relocatePieceOnChess(probe, enemy, ghostSq)) continue;

      for (const pm of probe.moves({ square, verbose: true })) {
        if (pm.to !== ghostSq) continue;
        const key = `${pm.to}:${pm.promotion ?? ''}`;
        if (!movesByKey.has(key)) {
          movesByKey.set(key, pm);
        }
      }
    }
  }

  return Array.from(movesByKey.values());
}

/**
 * Get all legal classical/quantum-capture moves for the current player across
 * all classical and superposed piece branches.
 */
export function getLegalMoves(state: QuantumGameState): ChessMove[] {
  if (state.gameStatus !== 'active') return [];

  const allMoves: ChessMove[] = [];
  const visitedSquares = new Set<Square>();

  for (const [, piece] of state.pieces) {
    if (piece.owner !== state.currentPlayer) continue;
    for (const qPos of piece.positions) {
      if (qPos.probability <= 0) continue;
      const sq = posToSquare(qPos.position);
      if (visitedSquares.has(sq)) continue;
      visitedSquares.add(sq);
      allMoves.push(...getLegalMovesFromSquare(state, sq));
    }
  }

  return allMoves;
}

/**
 * Get all legal empty destination squares for a split move from a given square.
 */
export function getLegalSplitTargets(state: QuantumGameState, from: Square): Square[] {
  if (!state.quantumMode || state.gameStatus !== 'active') return [];
  const piece = findPieceAtSquareByOwner(state, from, state.currentPlayer);
  if (!piece) return [];
  if (piece.type === 'king' || piece.type === 'pawn' || piece.isInSuperposition) return [];

  const maxSuperpositions = state.maxSuperpositions ?? 2;
  if (getActiveSuperpositionCount(state, state.currentPlayer) >= maxSuperpositions) return [];

  const targets = new Set<Square>();
  for (const move of getLegalMovesFromSquare(state, from)) {
    if (findPieceAtSquare(state, move.to) === null) {
      targets.add(move.to);
    }
  }
  return Array.from(targets);
}

/**
 * Check if a move from -> to is legal (quantum-aware).
 */
export function isLegalMove(state: QuantumGameState, from: Square, to: Square): boolean {
  return getLegalMovesFromSquare(state, from).some(m => m.to === to);
}

/**
 * Make a classical move (handles superposed movers and quantum captures with collapse).
 */
export function makeMove(
  state: QuantumGameState,
  from: Square,
  to: Square,
  promotion?: PieceSymbol,
  collapseSeed?: number
): { success: boolean; newState: QuantumGameState; error?: string; collapseResult?: CollapseResult } {
  try {
    if (state.gameStatus !== 'active') {
      return { success: false, newState: state, error: 'Game is already over' };
    }

    const movingPiece = findPieceAtSquareByOwner(state, from, state.currentPlayer);
    if (!movingPiece) {
      return { success: false, newState: state, error: 'No valid piece at source square' };
    }

    // Prevent moving onto any friendly piece (classical or ghost branch)
    const friendlyAtTarget = findPieceAtSquareByOwner(state, to, state.currentPlayer);
    if (friendlyAtTarget && friendlyAtTarget.id !== movingPiece.id) {
      return { success: false, newState: state, error: 'Cannot move onto a friendly piece' };
    }

    // Validate legality BEFORE consuming any RNG or mutating state
    const legalFromSquare = getLegalMovesFromSquare(state, from);
    const matchingMove = legalFromSquare.find(
      m => m.to === to && (!promotion || !m.promotion || m.promotion === promotion)
    );
    if (!matchingMove) {
      return { success: false, newState: state, error: 'Invalid move' };
    }

    const fromPos = squareToPos(from);
    const toPos = squareToPos(to);
    const opponent: Player = state.currentPlayer === 'white' ? 'black' : 'white';
    const newChess = new Chess(state.chess.fen());

    // If moving piece is in superposition, collapse its board position to `from`
    if (movingPiece.isInSuperposition) {
      if (!relocatePieceOnChess(newChess, movingPiece, from)) {
        return { success: false, newState: state, error: 'Could not materialize superposed piece' };
      }
    }

    // Identify target piece at destination (or en passant square)
    const isEnPassant = matchingMove.flags.includes('e');
    const capturedPos = isEnPassant ? { file: toPos.file, rank: fromPos.rank } : toPos;
    const capturedSquare = posToSquare(capturedPos);
    const targetPiece = findPieceAtSquareByOwner(state, capturedSquare, opponent);

    const newPieces = new Map(state.pieces);
    let collapseResult: CollapseResult | undefined;
    let executedMove: ChessMove | null = null;
    let appliedPromotion: PieceType | undefined;
    let wasClassicalCapture = false;

    if (targetPiece && targetPiece.isInSuperposition && state.quantumMode) {
      // Deterministic measurement before board transition
      if (collapseSeed !== undefined) setRngSeed(collapseSeed);
      const roll = seededRandom();

      const atCapturePos = targetPiece.positions.find(
        p => p.position.file === capturedPos.file && p.position.rank === capturedPos.rank
      );
      const hitProb = atCapturePos?.probability ?? 0.5;

      if (roll < hitProb) {
        // Capture succeeds: materialize target at capturedSquare so chess.js validates cleanly
        relocatePieceOnChess(newChess, targetPiece, capturedSquare);
        executedMove = newChess.move({ from, to, promotion });
        if (!executedMove) {
          return { success: false, newState: state, error: 'Invalid quantum capture move' };
        }
        newPieces.delete(targetPiece.id);
        collapseResult = {
          pieceId: targetPiece.id,
          collapsedTo: capturedSquare,
          probability: hitProb,
          wasCapture: true,
        };
      } else {
        // Target escapes to its other branch
        const otherPositions = targetPiece.positions.filter(
          p => p.position.file !== capturedPos.file || p.position.rank !== capturedPos.rank
        );
        const escaped = otherPositions[0];
        if (!escaped) {
          return { success: false, newState: state, error: 'Invalid superposition state' };
        }
        const escapeSquare = posToSquare(escaped.position);

        // Move target cleanly to its escape branch on chess.js
        removePieceFromChess(newChess, targetPiece);
        const targetColor = playerToColor(targetPiece.owner);
        const targetSym = pieceTypeToSymbol(targetPiece.type);
        newChess.put({ type: targetSym, color: targetColor }, escapeSquare);

        newPieces.set(targetPiece.id, {
          ...targetPiece,
          positions: [{ position: escaped.position, probability: 1.0 }],
          isInSuperposition: false,
        });

        // Attacker still moves onto the now-vacated target square
        try {
          executedMove = newChess.move({ from, to, promotion });
        } catch {
          executedMove = null;
        }

        if (!executedMove) {
          // Diagonal pawn capture onto a square whose target just escaped
          if (movingPiece.type === 'pawn') {
            const rankNum = parseInt(to[1], 10);
            const isPromoRank =
              (state.currentPlayer === 'white' && rankNum === 8) ||
              (state.currentPlayer === 'black' && rankNum === 1);
            const ok = applyManualPawnEscapeMove(newChess, from, to, state.currentPlayer, promotion);
            if (!ok) {
              return { success: false, newState: state, error: 'Failed to apply pawn escape move' };
            }
            if (isPromoRank) {
              appliedPromotion = chessPieceToType(promotion ?? 'q');
            }
          } else {
            return { success: false, newState: state, error: 'Invalid move after escape' };
          }
        }

        collapseResult = {
          pieceId: targetPiece.id,
          collapsedTo: escapeSquare,
          probability: escaped.probability,
          wasCapture: false,
        };
      }
    } else {
      // Standard classical move or classical capture
      executedMove = newChess.move({ from, to, promotion });
      if (!executedMove) {
        return { success: false, newState: state, error: 'Invalid move' };
      }

      if (targetPiece) {
        newPieces.delete(targetPiece.id);
        wasClassicalCapture = true;
      }
    }

    // Update moved piece (collapsing it to `to` if it had been in superposition)
    const promotedType =
      executedMove?.promotion ? chessPieceToType(executedMove.promotion) : appliedPromotion;
    const updatedMovedPiece: QuantumPiece = {
      ...movingPiece,
      type: promotedType ?? movingPiece.type,
      positions: [{ position: toPos, probability: 1.0 }],
      isInSuperposition: false,
    };
    newPieces.set(updatedMovedPiece.id, updatedMovedPiece);

    // Handle castling rook update
    if (executedMove && (executedMove.flags.includes('k') || executedMove.flags.includes('q'))) {
      const isKingside = executedMove.flags.includes('k');
      const rank = state.currentPlayer === 'white' ? 0 : 7;
      const rookFromFile = isKingside ? 7 : 0;
      const rookToFile = isKingside ? 5 : 3;

      for (const [id, piece] of newPieces) {
        if (piece.type === 'rook' && piece.owner === state.currentPlayer) {
          const rookPos = piece.positions.find(
            p => p.position.file === rookFromFile && p.position.rank === rank
          );
          if (rookPos) {
            newPieces.set(id, {
              ...piece,
              positions: [{ position: { file: rookToFile, rank }, probability: 1.0 }],
              isInSuperposition: false,
            });
            break;
          }
        }
      }
    }

    const gameStatus = evaluateGameStatus(newChess, state.currentPlayer);
    const moveSan =
      executedMove?.san ??
      (movingPiece.type === 'pawn'
        ? `${from[0]}x${to}${promotedType ? `=${pieceTypeToSymbol(promotedType).toUpperCase()}` : ''}`
        : `${from}-${to}`);

    const newState: QuantumGameState = {
      pieces: newPieces,
      currentPlayer: opponent,
      turnNumber: state.turnNumber + 1,
      gameStatus,
      moveHistory: [
        ...state.moveHistory,
        {
          from,
          to,
          piece: updatedMovedPiece.id,
          type: collapseResult
            ? 'quantum_capture'
            : executedMove?.captured || wasClassicalCapture
              ? 'capture'
              : 'classical',
          san: moveSan,
          captured:
            collapseResult?.wasCapture || executedMove?.captured || wasClassicalCapture
              ? 'captured'
              : undefined,
          promotion: promotedType,
          collapseResult,
        },
      ],
      quantumMode: state.quantumMode,
      maxSuperpositions: state.maxSuperpositions,
      lastCollapseResult: collapseResult,
      chess: newChess,
    };

    return { success: true, newState, collapseResult };
  } catch (error) {
    return {
      success: false,
      newState: state,
      error: error instanceof Error ? error.message : 'Unknown error',
    };
  }
}

/**
 * Make a split move: piece enters quantum superposition across two empty legal squares.
 */
export function makeSplitMove(
  state: QuantumGameState,
  from: Square,
  to1: Square,
  to2: Square
): { success: boolean; newState: QuantumGameState; error?: string } {
  if (state.gameStatus !== 'active') {
    return { success: false, newState: state, error: 'Game is already over' };
  }

  if (!state.quantumMode) {
    return { success: false, newState: state, error: 'Quantum mode is disabled' };
  }

  if (to1 === to2) {
    return { success: false, newState: state, error: 'Split targets must be different' };
  }

  const piece = findPieceAtSquareByOwner(state, from, state.currentPlayer);
  if (!piece) {
    return { success: false, newState: state, error: 'No valid piece at source' };
  }

  if (piece.type === 'king') {
    return { success: false, newState: state, error: 'Kings cannot enter superposition' };
  }

  if (piece.type === 'pawn') {
    return { success: false, newState: state, error: 'Pawns cannot enter superposition' };
  }

  if (piece.isInSuperposition) {
    return { success: false, newState: state, error: 'Piece is already in superposition' };
  }

  // Validate both targets are legal moves from source
  const moves = getLegalMovesFromSquare(state, from);
  const move1Valid = moves.some(m => m.to === to1);
  const move2Valid = moves.some(m => m.to === to2);
  if (!move1Valid || !move2Valid) {
    return { success: false, newState: state, error: 'Invalid split move targets' };
  }

  // Split targets must be completely unoccupied (no enemy pieces and no friendly ghosts)
  const pieceAtTo1 = findPieceAtSquare(state, to1);
  const pieceAtTo2 = findPieceAtSquare(state, to2);
  if (pieceAtTo1 && pieceAtTo1.owner !== state.currentPlayer) {
    return { success: false, newState: state, error: 'Cannot split to a square with an enemy piece' };
  }
  if (pieceAtTo2 && pieceAtTo2.owner !== state.currentPlayer) {
    return { success: false, newState: state, error: 'Cannot split to a square with an enemy piece' };
  }
  if (pieceAtTo1 || pieceAtTo2) {
    return { success: false, newState: state, error: 'Cannot split to an occupied square' };
  }

  const maxSuperpositions = state.maxSuperpositions ?? 2;
  if (getActiveSuperpositionCount(state, state.currentPlayer) >= maxSuperpositions) {
    return {
      success: false,
      newState: state,
      error: `Max ${maxSuperpositions} pieces in superposition allowed`,
    };
  }

  const newPieces = new Map(state.pieces);
  newPieces.set(piece.id, {
    ...piece,
    positions: [
      { position: squareToPos(to1), probability: 0.5 },
      { position: squareToPos(to2), probability: 0.5 },
    ],
    isInSuperposition: true,
  });

  // Track primary branch in chess.js
  const newChess = new Chess(state.chess.fen());
  const branchMove = newChess.move({ from, to: to1 });
  if (!branchMove) {
    return { success: false, newState: state, error: 'Invalid split move' };
  }

  const gameStatus = evaluateGameStatus(newChess, state.currentPlayer);
  const pieceLetter = piece.type === 'knight' ? 'N' : piece.type[0].toUpperCase();

  const newState: QuantumGameState = {
    pieces: newPieces,
    currentPlayer: state.currentPlayer === 'white' ? 'black' : 'white',
    turnNumber: state.turnNumber + 1,
    gameStatus,
    moveHistory: [
      ...state.moveHistory,
      {
        from,
        to: to1,
        to2,
        piece: piece.id,
        type: 'split',
        san: `${pieceLetter}${from}->${to1}|${to2}`,
      },
    ],
    quantumMode: state.quantumMode,
    maxSuperpositions: state.maxSuperpositions,
    chess: newChess,
  };

  return { success: true, newState };
}

/**
 * Collapse a superposition piece deterministically and synchronize chess.js.
 */
export function collapsePiece(
  state: QuantumGameState,
  pieceId: string,
  seed?: number
): { newState: QuantumGameState; collapsedTo: Square; probability: number } | null {
  const piece = state.pieces.get(pieceId);
  if (!piece || !piece.isInSuperposition) return null;

  if (seed !== undefined) setRngSeed(seed);
  const roll = seededRandom();

  let cumulative = 0;
  let chosenPos = piece.positions[0]!;
  for (const qPos of piece.positions) {
    cumulative += qPos.probability;
    if (roll < cumulative) {
      chosenPos = qPos;
      break;
    }
  }

  const collapsedSquare = posToSquare(chosenPos.position);
  const newPieces = new Map(state.pieces);
  newPieces.set(pieceId, {
    ...piece,
    positions: [{ position: chosenPos.position, probability: 1.0 }],
    isInSuperposition: false,
  });

  // Synchronize chess.js so the collapsed piece sits at collapsedSquare
  const newChess = new Chess(state.chess.fen());
  removePieceFromChess(newChess, piece);
  newChess.put(
    { type: pieceTypeToSymbol(piece.type), color: playerToColor(piece.owner) },
    collapsedSquare
  );

  return {
    newState: { ...state, pieces: newPieces, chess: newChess },
    collapsedTo: collapsedSquare,
    probability: chosenPos.probability,
  };
}

export function isGameOver(state: QuantumGameState): boolean {
  return state.gameStatus !== 'active';
}

export function isInCheck(state: QuantumGameState): boolean {
  return state.chess.isCheck();
}

export function isPieceInSuperposition(state: QuantumGameState, square: Square): boolean {
  const piece = findPieceAtSquare(state, square);
  return piece?.isInSuperposition ?? false;
}

export function getProbabilityAtSquare(state: QuantumGameState, square: Square): number {
  const pos = squareToPos(square);
  for (const [, piece] of state.pieces) {
    for (const qPos of piece.positions) {
      if (qPos.position.file === pos.file && qPos.position.rank === pos.rank) {
        return qPos.probability;
      }
    }
  }
  return 0;
}

/**
 * Get board position for react-chessboard: { [square]: { pieceType: "wK" } }.
 */
export function getBoardPosition(state: QuantumGameState): Record<string, { pieceType: string }> {
  const position: Record<string, { pieceType: string }> = {};
  const classicalSquares = new Set<string>();

  for (const [, piece] of state.pieces) {
    if (!piece.isInSuperposition) {
      for (const qPos of piece.positions) {
        if (qPos.probability > 0.01) {
          const square = posToSquare(qPos.position);
          const color = piece.owner === 'white' ? 'w' : 'b';
          const typeChar = piece.type === 'knight' ? 'N' : piece.type[0].toUpperCase();
          position[square] = { pieceType: `${color}${typeChar}` };
          classicalSquares.add(square);
        }
      }
    }
  }

  for (const [, piece] of state.pieces) {
    if (piece.isInSuperposition) {
      for (const qPos of piece.positions) {
        if (qPos.probability > 0.01) {
          const square = posToSquare(qPos.position);
          if (!classicalSquares.has(square)) {
            const color = piece.owner === 'white' ? 'w' : 'b';
            const typeChar = piece.type === 'knight' ? 'N' : piece.type[0].toUpperCase();
            position[square] = { pieceType: `${color}${typeChar}` };
          }
        }
      }
    }
  }

  return position;
}

/**
 * Clone game state cleanly.
 */
export function cloneState(state: QuantumGameState): QuantumGameState {
  return {
    pieces: new Map(
      Array.from(state.pieces.entries()).map(([k, v]) => [
        k,
        {
          ...v,
          positions: v.positions.map(p => ({ ...p, position: { ...p.position } })),
        },
      ])
    ),
    currentPlayer: state.currentPlayer,
    turnNumber: state.turnNumber,
    gameStatus: state.gameStatus,
    moveHistory: [...state.moveHistory],
    quantumMode: state.quantumMode,
    maxSuperpositions: state.maxSuperpositions,
    lastCollapseResult: state.lastCollapseResult ? { ...state.lastCollapseResult } : undefined,
    chess: new Chess(state.chess.fen()),
    result: state.result,
    resultReason: state.resultReason,
  };
}

export function setQuantumMode(state: QuantumGameState, enabled: boolean): QuantumGameState {
  return { ...state, quantumMode: enabled };
}

/**
 * Generate Quantum FEN: STANDARD_FEN | TURN | QUANTUM_DATA.
 */
export function toQuantumFEN(state: QuantumGameState): string {
  const standardFen = state.chess.fen().split(' ').slice(0, 2).join(' ');

  const quantumParts: string[] = [];
  for (const [id, piece] of state.pieces) {
    if (piece.isInSuperposition) {
      const positions = piece.positions
        .map(p => `${posToSquare(p.position)}@${Math.round(p.probability * 100)}`)
        .join(',');
      quantumParts.push(`${id}:${positions}`);
    }
  }

  const quantumData = quantumParts.length > 0 ? quantumParts.join(';') : '-';
  return `${standardFen} | ${state.turnNumber} | ${quantumData}`;
}

/**
 * Get a human-readable game log.
 */
export function getGameLog(state: QuantumGameState): string {
  const lines: string[] = [
    '=== Quantum Chess Game Log ===',
    `Turn: ${state.turnNumber}`,
    `Current Player: ${state.currentPlayer}`,
    `Status: ${state.gameStatus}`,
    `Quantum Mode: ${state.quantumMode ? 'ON' : 'OFF'}`,
    '',
    `QFEN: ${toQuantumFEN(state)}`,
    '',
    '=== Move History ===',
  ];

  for (let i = 0; i < state.moveHistory.length; i++) {
    const move = state.moveHistory[i];
    let moveStr = `${i + 1}. ${move.piece} ${move.from}->${move.to}`;
    if (move.type === 'split' && move.to2) {
      moveStr = `${i + 1}. ${move.piece} SPLIT ${move.from}->${move.to}/${move.to2}`;
    } else if (move.type === 'quantum_capture' && move.collapseResult) {
      const cr = move.collapseResult;
      moveStr += ` [COLLAPSE: ${cr.pieceId} -> ${cr.collapsedTo} (${Math.round(cr.probability * 100)}%) ${cr.wasCapture ? 'Captured' : 'Escaped'}]`;
    } else if (move.captured) {
      moveStr += ` x${move.captured}`;
    }
    lines.push(moveStr);
  }

  lines.push('');
  lines.push('=== Superposition Pieces ===');
  for (const [id, piece] of state.pieces) {
    if (piece.isInSuperposition) {
      const positions = piece.positions
        .map(p => `${posToSquare(p.position)}(${Math.round(p.probability * 100)}%)`)
        .join(' + ');
      lines.push(`${id}: ${positions}`);
    }
  }

  return lines.join('\n');
}
