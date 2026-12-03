import { useEffect, useRef } from 'react';
import type { MoveRecord } from '../../engine/ChessEngine';
import './MoveNotation.css';

interface MoveNotationProps {
  moveHistory: MoveRecord[];
  viewingMoveIndex: number | null; // null = live position; 0..N-1 = move index
  onSelectMove: (index: number | null) => void;
}

function formatMove(move: MoveRecord): string {
  if (move.type === 'split' && move.to2) {
    const pieceLetter = move.piece.slice(1, 2);
    const prefix = pieceLetter === 'P' ? '' : pieceLetter;
    return `${prefix}${move.from}->${move.to}|${move.to2}`;
  }

  if (move.type === 'quantum_capture' && move.collapseResult) {
    const tag = move.collapseResult.wasCapture ? 'hit' : 'esc';
    const base = move.san ?? `${move.from}x${move.to}`;
    return `${base} (${tag})`;
  }

  if (move.san) {
    return move.san;
  }

  const pieceLetter = move.piece.slice(1, 2);
  const pieceSymbol = pieceLetter === 'P' ? '' : pieceLetter;
  const captureChar = move.captured ? 'x' : '';
  return `${pieceSymbol}${captureChar}${move.to}`;
}

export function MoveNotation({
  moveHistory,
  viewingMoveIndex,
  onSelectMove,
}: MoveNotationProps) {
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (listRef.current && viewingMoveIndex === null) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
  }, [moveHistory.length, viewingMoveIndex]);

  const movePairs: Array<{
    moveNumber: number;
    white?: { move: MoveRecord; index: number };
    black?: { move: MoveRecord; index: number };
  }> = [];

  for (let i = 0; i < moveHistory.length; i += 2) {
    movePairs.push({
      moveNumber: Math.floor(i / 2) + 1,
      white: moveHistory[i] ? { move: moveHistory[i], index: i } : undefined,
      black: moveHistory[i + 1] ? { move: moveHistory[i + 1], index: i + 1 } : undefined,
    });
  }

  const totalMoves = moveHistory.length;
  const currentIndex = viewingMoveIndex ?? totalMoves - 1;
  const isAtStart = totalMoves === 0 || currentIndex <= 0;
  const isAtLive = viewingMoveIndex === null;

  const handleFirst = () => {
    if (totalMoves > 0) onSelectMove(0);
  };

  const handlePrev = () => {
    if (totalMoves === 0) return;
    if (viewingMoveIndex === null) {
      onSelectMove(Math.max(0, totalMoves - 2));
    } else if (viewingMoveIndex > 0) {
      onSelectMove(viewingMoveIndex - 1);
    }
  };

  const handleNext = () => {
    if (viewingMoveIndex === null) return;
    if (viewingMoveIndex >= totalMoves - 2) {
      onSelectMove(null);
    } else {
      onSelectMove(viewingMoveIndex + 1);
    }
  };

  const handleLive = () => {
    onSelectMove(null);
  };

  return (
    <section className="move-notation" aria-label="Move History">
      <div className="notation-header">
        <span className="notation-title">Move Log</span>
        <span className="move-total">
          {totalMoves} {totalMoves === 1 ? 'ply' : 'plies'}
        </span>
      </div>

      <div className="notation-body" ref={listRef}>
        {movePairs.length === 0 ? (
          <div className="notation-empty">Make a move to begin recording</div>
        ) : (
          movePairs.map(pair => (
            <div key={pair.moveNumber} className="notation-row">
              <span className="move-num">{pair.moveNumber}.</span>
              {pair.white ? (
                <button
                  type="button"
                  className={`move-cell white-move ${
                    pair.white.move.type === 'split' || pair.white.move.type === 'quantum_capture'
                      ? 'quantum'
                      : ''
                  } ${viewingMoveIndex === pair.white.index ? 'viewing' : ''}`}
                  onClick={() =>
                    onSelectMove(
                      pair.white!.index === totalMoves - 1 ? null : pair.white!.index
                    )
                  }
                >
                  {formatMove(pair.white.move)}
                </button>
              ) : (
                <span className="move-cell-empty" />
              )}

              {pair.black ? (
                <button
                  type="button"
                  className={`move-cell black-move ${
                    pair.black.move.type === 'split' || pair.black.move.type === 'quantum_capture'
                      ? 'quantum'
                      : ''
                  } ${viewingMoveIndex === pair.black.index ? 'viewing' : ''}`}
                  onClick={() =>
                    onSelectMove(
                      pair.black!.index === totalMoves - 1 ? null : pair.black!.index
                    )
                  }
                >
                  {formatMove(pair.black.move)}
                </button>
              ) : (
                <span className="move-cell-empty" />
              )}
            </div>
          ))
        )}
      </div>

      <div className="notation-nav" aria-label="Replay navigation">
        <button
          type="button"
          onClick={handleFirst}
          disabled={isAtStart}
          title="First move"
          aria-label="Jump to first move"
        >
          |&lt;
        </button>
        <button
          type="button"
          onClick={handlePrev}
          disabled={isAtStart}
          title="Previous move"
          aria-label="Previous move"
        >
          &lt;
        </button>
        <button
          type="button"
          onClick={handleNext}
          disabled={isAtLive}
          title="Next move"
          aria-label="Next move"
        >
          &gt;
        </button>
        <button
          type="button"
          onClick={handleLive}
          disabled={isAtLive}
          className={!isAtLive ? 'live-return-btn' : ''}
          title="Return to live board"
          aria-label="Return to live board"
        >
          Live
        </button>
      </div>
    </section>
  );
}
