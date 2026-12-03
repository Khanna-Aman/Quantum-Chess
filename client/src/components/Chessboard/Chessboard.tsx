import { useCallback, useEffect, useMemo, useState } from 'react';
import { Chessboard as ReactChessboard } from 'react-chessboard';
import type { PieceSymbol, Square } from 'chess.js';
import type { QuantumGameState } from '../../engine/ChessEngine';
import {
  canSplitPiece,
  findPieceAtSquare,
  getBoardPosition,
  getLegalMovesFromSquare,
  getLegalSplitTargets,
  getSuperpositionPieces,
} from '../../engine/ChessEngine';
import type { BoardSnapshot } from '../../hooks/useChessGame';
import './Chessboard.css';

interface ChessboardProps {
  gameState: QuantumGameState;
  boardOrientation: 'white' | 'black';
  activeControlColor: 'white' | 'black';
  isMyTurn: boolean;
  onMove: (from: Square, to: Square, promotion?: string) => boolean;
  splitMode?: boolean;
  splitFrom?: Square | null;
  splitTo1?: Square | null;
  onSplitSelection?: (square: Square) => void;
  historySnapshot?: BoardSnapshot | null;
  lastMove?: { from: Square; to: Square; to2?: Square };
}

interface PendingPromotion {
  from: Square;
  to: Square;
  color: 'white' | 'black';
}

const SUPERPOSITION_PALETTE = [
  { r: 20, g: 184, b: 166 }, // Optical teal
  { r: 139, g: 92, b: 246 }, // Spectral violet
  { r: 245, g: 158, b: 11 }, // Amber gold
  { r: 59, g: 130, b: 246 }, // Cobalt
  { r: 236, g: 72, b: 153 }, // Magenta
  { r: 16, g: 185, b: 129 }, // Emerald
];

function getColorForPiece(pieceId: string) {
  let hash = 0;
  for (let i = 0; i < pieceId.length; i++) {
    hash = ((hash << 5) - hash + pieceId.charCodeAt(i)) | 0;
  }
  return SUPERPOSITION_PALETTE[Math.abs(hash) % SUPERPOSITION_PALETTE.length]!;
}

const PROMOTION_OPTIONS: Array<{ symbol: PieceSymbol; label: string; whiteGlyph: string; blackGlyph: string }> = [
  { symbol: 'q', label: 'Queen', whiteGlyph: '♕', blackGlyph: '♛' },
  { symbol: 'r', label: 'Rook', whiteGlyph: '♖', blackGlyph: '♜' },
  { symbol: 'b', label: 'Bishop', whiteGlyph: '♗', blackGlyph: '♝' },
  { symbol: 'n', label: 'Knight', whiteGlyph: '♘', blackGlyph: '♞' },
];

export function Chessboard({
  gameState,
  boardOrientation,
  activeControlColor,
  isMyTurn,
  onMove,
  splitMode = false,
  splitFrom = null,
  splitTo1 = null,
  onSplitSelection,
  historySnapshot = null,
  lastMove,
}: ChessboardProps) {
  const [moveFrom, setMoveFrom] = useState<Square | null>(null);
  const [pendingPromotion, setPendingPromotion] = useState<PendingPromotion | null>(null);

  const isViewingHistory = historySnapshot !== null;
  const canInteract = isMyTurn && !isViewingHistory && !pendingPromotion;

  // Clear local selection when turn or mode shifts
  useEffect(() => {
    const t = setTimeout(() => {
      setMoveFrom(null);
      setPendingPromotion(null);
    }, 0);
    return () => clearTimeout(t);
  }, [gameState.turnNumber, splitMode, isViewingHistory]);

  const superpositionPieces = historySnapshot
    ? historySnapshot.superpositions
    : getSuperpositionPieces(gameState);

  const boardPosition = historySnapshot
    ? historySnapshot.boardPosition
    : getBoardPosition(gameState);

  const activeLastMove = historySnapshot ? historySnapshot.lastMove : lastMove;

  // Legal targets for the currently selected piece (normal mode)
  const legalTargets = useMemo(() => {
    if (!moveFrom || splitMode || !canInteract) return new Map<Square, boolean>();
    const moves = getLegalMovesFromSquare(gameState, moveFrom);
    const map = new Map<Square, boolean>();
    for (const m of moves) {
      const targetPiece = findPieceAtSquare(gameState, m.to);
      const isCap = Boolean(m.captured) || (targetPiece !== null && targetPiece.owner !== activeControlColor);
      map.set(m.to, isCap);
    }
    return map;
  }, [moveFrom, splitMode, canInteract, gameState, activeControlColor]);

  // Valid split targets when in split mode
  const splitTargets = useMemo(() => {
    if (!splitMode || !splitFrom || !canInteract) return new Set<Square>();
    return new Set(getLegalSplitTargets(gameState, splitFrom));
  }, [splitMode, splitFrom, canInteract, gameState]);

  const checkNeedsPromotion = useCallback(
    (from: Square, to: Square): boolean => {
      const piece = findPieceAtSquare(gameState, from);
      if (!piece || piece.type !== 'pawn') return false;
      return (piece.owner === 'white' && to[1] === '8') || (piece.owner === 'black' && to[1] === '1');
    },
    [gameState]
  );

  const handlePieceDrop = useCallback(
    ({
      sourceSquare,
      targetSquare,
    }: {
      piece: { isSparePiece: boolean; position: string; pieceType: string };
      sourceSquare: string;
      targetSquare: string | null;
    }): boolean => {
      if (!canInteract || splitMode || !targetSquare) return false;
      const from = sourceSquare as Square;
      const to = targetSquare as Square;

      const moves = getLegalMovesFromSquare(gameState, from);
      if (!moves.some(m => m.to === to)) return false;

      if (checkNeedsPromotion(from, to)) {
        setPendingPromotion({ from, to, color: activeControlColor });
        setMoveFrom(null);
        return false;
      }

      const success = onMove(from, to);
      setMoveFrom(null);
      return success;
    },
    [canInteract, splitMode, gameState, checkNeedsPromotion, activeControlColor, onMove]
  );

  const handleSquareClick = useCallback(
    ({ square }: { piece: { pieceType: string } | null; square: string }) => {
      if (!canInteract) return;
      const sq = square as Square;

      // Split mode 3-step selection: piece -> target 1 -> target 2
      if (splitMode && onSplitSelection) {
        if (!splitFrom) {
          if (canSplitPiece(gameState, sq)) {
            onSplitSelection(sq);
          }
          return;
        }
        if (sq === splitFrom) {
          // Clicking source resets split selection via parent toggle or no-op
          return;
        }
        if (splitTargets.has(sq) && sq !== splitTo1) {
          onSplitSelection(sq);
        }
        return;
      }

      // If clicking a legal target for the selected piece, execute the move
      if (moveFrom && legalTargets.has(sq)) {
        if (checkNeedsPromotion(moveFrom, sq)) {
          setPendingPromotion({ from: moveFrom, to: sq, color: activeControlColor });
          setMoveFrom(null);
          return;
        }
        onMove(moveFrom, sq);
        setMoveFrom(null);
        return;
      }

      // Clicking the same selected square deselects
      if (moveFrom === sq) {
        setMoveFrom(null);
        return;
      }

      // Select our own piece if present
      const piece = findPieceAtSquare(gameState, sq);
      if (piece && piece.owner === activeControlColor) {
        setMoveFrom(sq);
      } else {
        setMoveFrom(null);
      }
    },
    [
      canInteract,
      splitMode,
      onSplitSelection,
      splitFrom,
      splitTo1,
      splitTargets,
      gameState,
      moveFrom,
      legalTargets,
      checkNeedsPromotion,
      activeControlColor,
      onMove,
    ]
  );

  const handleConfirmPromotion = (symbol: PieceSymbol) => {
    if (!pendingPromotion) return;
    onMove(pendingPromotion.from, pendingPromotion.to, symbol);
    setPendingPromotion(null);
  };

  // Build square styles layer
  const customSquareStyles: Record<string, React.CSSProperties> = {};

  // 1. Last move highlight
  if (activeLastMove) {
    const tint = 'rgba(245, 158, 11, 0.24)';
    customSquareStyles[activeLastMove.from] = { backgroundColor: tint };
    customSquareStyles[activeLastMove.to] = { backgroundColor: tint };
    if (activeLastMove.to2) {
      customSquareStyles[activeLastMove.to2] = { backgroundColor: tint };
    }
  }

  // 2. Superposition piece borders
  const pieceColorMap = new Map<string, (typeof SUPERPOSITION_PALETTE)[number]>();
  for (const sp of superpositionPieces) {
    if (!pieceColorMap.has(sp.pieceId)) {
      pieceColorMap.set(sp.pieceId, getColorForPiece(sp.pieceId));
    }
    const c = pieceColorMap.get(sp.pieceId)!;
    customSquareStyles[sp.square] = {
      ...customSquareStyles[sp.square],
      boxShadow: `inset 0 0 0 2.5px rgba(${c.r}, ${c.g}, ${c.b}, 0.9), inset 0 0 14px rgba(${c.r}, ${c.g}, ${c.b}, 0.32)`,
    };
  }

  // 3. King in check highlight (live view only)
  if (!isViewingHistory && gameState.chess.isCheck()) {
    const turn = gameState.chess.turn();
    const board = gameState.chess.board();
    for (let r = 0; r < 8; r++) {
      for (let f = 0; f < 8; f++) {
        const p = board[r]?.[f];
        if (p?.type === 'k' && p.color === turn) {
          const kingSq = `${'abcdefgh'[f]}${8 - r}`;
          customSquareStyles[kingSq] = {
            ...customSquareStyles[kingSq],
            background:
              'radial-gradient(circle, rgba(239, 68, 68, 0.65) 0%, rgba(239, 68, 68, 0.28) 70%, transparent 100%)',
          };
        }
      }
    }
  }

  // 4. Selected square and crisp legal move indicators
  if (moveFrom && !splitMode) {
    customSquareStyles[moveFrom] = {
      ...customSquareStyles[moveFrom],
      backgroundColor: 'rgba(20, 184, 166, 0.36)',
      boxShadow: 'inset 0 0 0 2.5px rgba(20, 184, 166, 0.9)',
    };
    legalTargets.forEach((isCapture, sq) => {
      customSquareStyles[sq] = {
        ...customSquareStyles[sq],
        background: isCapture
          ? 'radial-gradient(circle, transparent 54%, rgba(239, 68, 68, 0.58) 56%, rgba(239, 68, 68, 0.58) 70%, transparent 72%)'
          : 'radial-gradient(circle, rgba(15, 118, 110, 0.45) 21%, transparent 24%)',
      };
    });
  }

  // 5. Split mode highlights
  if (splitMode && !isViewingHistory) {
    if (!splitFrom && canInteract) {
      // Gently highlight splittable friendly pieces
      for (const [, piece] of gameState.pieces) {
        if (piece.owner !== activeControlColor || piece.isInSuperposition) continue;
        const sq = `${'abcdefgh'[piece.positions[0]!.position.file]}${piece.positions[0]!.position.rank + 1}` as Square;
        if (canSplitPiece(gameState, sq)) {
          customSquareStyles[sq] = {
            ...customSquareStyles[sq],
            boxShadow: 'inset 0 0 0 2.5px rgba(139, 92, 246, 0.78)',
          };
        }
      }
    }
    if (splitFrom) {
      customSquareStyles[splitFrom] = {
        ...customSquareStyles[splitFrom],
        backgroundColor: 'rgba(139, 92, 246, 0.42)',
        boxShadow: 'inset 0 0 0 3px rgba(139, 92, 246, 0.95)',
      };
      splitTargets.forEach(sq => {
        if (sq === splitTo1) return;
        customSquareStyles[sq] = {
          ...customSquareStyles[sq],
          background:
            'radial-gradient(circle, rgba(139, 92, 246, 0.45) 24%, transparent 27%)',
        };
      });
    }
    if (splitTo1) {
      customSquareStyles[splitTo1] = {
        ...customSquareStyles[splitTo1],
        backgroundColor: 'rgba(20, 184, 166, 0.44)',
        boxShadow: 'inset 0 0 0 3px rgba(20, 184, 166, 0.95)',
      };
    }
  }

  return (
    <div className="chessboard-wrapper">
      {splitMode && !isViewingHistory && (
        <div className="split-mode-banner" role="status" aria-live="polite">
          <span className="split-banner-tag">SPLIT</span>
          {!splitFrom && <span>Select a Knight, Bishop, Rook, or Queen to split</span>}
          {splitFrom && !splitTo1 && (
            <span>
              From <strong>{splitFrom}</strong>: pick 1st empty target square
            </span>
          )}
          {splitFrom && splitTo1 && (
            <span>
              <strong>{splitFrom}</strong> to <strong>{splitTo1}</strong> + pick 2nd target
            </span>
          )}
        </div>
      )}

      {isViewingHistory && (
        <div className="history-banner" role="status">
          Inspecting historical position (read-only)
        </div>
      )}

      <div className="board-stage">
        <ReactChessboard
          options={{
            position: boardPosition,
            onPieceDrop: handlePieceDrop,
            onSquareClick: handleSquareClick,
            boardOrientation,
            squareStyles: customSquareStyles,
            animationDurationInMs: 180,
            allowDragging: canInteract && !splitMode,
            boardStyle: {
              borderRadius: '10px',
              width: '100%',
              height: '100%',
            },
            darkSquareStyle: { backgroundColor: 'var(--board-dark)' },
            lightSquareStyle: { backgroundColor: 'var(--board-light)' },
          }}
        />

        {/* Responsive percentage-positioned probability badges */}
        {superpositionPieces.map((sp, idx) => {
          const c = pieceColorMap.get(sp.pieceId) || SUPERPOSITION_PALETTE[0]!;
          const coords = getPercentBadgePosition(sp.square, boardOrientation);
          return (
            <div
              key={`${sp.pieceId}-${sp.square}-${idx}`}
              className="probability-badge"
              style={{
                background: `rgb(${c.r}, ${c.g}, ${c.b})`,
                top: coords.top,
                left: coords.left,
              }}
              title={`${sp.pieceId}: ${Math.round(sp.probability * 100)}% probability on ${sp.square}`}
            >
              {Math.round(sp.probability * 100)}%
            </div>
          );
        })}

        {/* Pawn Promotion Picker */}
        {pendingPromotion && (
          <div className="promotion-overlay" role="dialog" aria-label="Choose promotion piece">
            <div className="promotion-dialog">
              <div className="promotion-title">Promote pawn on {pendingPromotion.to}</div>
              <div className="promotion-choices">
                {PROMOTION_OPTIONS.map(opt => (
                  <button
                    key={opt.symbol}
                    type="button"
                    className="promotion-choice-btn"
                    onClick={() => handleConfirmPromotion(opt.symbol)}
                    aria-label={`Promote to ${opt.label}`}
                  >
                    <span className="promotion-glyph">
                      {pendingPromotion.color === 'white' ? opt.whiteGlyph : opt.blackGlyph}
                    </span>
                    <span className="promotion-name">{opt.label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                className="promotion-cancel-btn"
                onClick={() => setPendingPromotion(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Percentage coordinates for top-right corner of any square, staying locked
 * to the square at every responsive viewport width.
 */
function getPercentBadgePosition(
  square: string,
  orientation: 'white' | 'black'
): { top: string; left: string } {
  const file = square.charCodeAt(0) - 97;
  const rank = parseInt(square[1] ?? '1', 10) - 1;

  const col = orientation === 'white' ? file : 7 - file;
  const row = orientation === 'white' ? 7 - rank : rank;

  return {
    top: `calc(${row * 12.5}% + 3px)`,
    left: `calc(${(col + 1) * 12.5}% - 3px)`,
  };
}
