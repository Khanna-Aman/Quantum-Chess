import type { GameStatus } from '../../engine/ChessEngine';
import type { GameMode } from '../../hooks/useChessGame';
import { ArrowLeftIcon, RefreshIcon, ShieldIcon, TrophyIcon } from '../Icons';
import './GameEndScreen.css';

interface GameEndScreenProps {
  gameStatus: GameStatus;
  resultReason?:
    | 'checkmate'
    | 'stalemate'
    | 'resignation'
    | 'timeout'
    | 'agreement'
    | 'repetition'
    | 'insufficient_material'
    | '50_move';
  playerColor: 'white' | 'black';
  gameMode: GameMode;
  moveCount: number;
  rematchRequested: boolean;
  onRematch: () => void;
  onBackToLobby: () => void;
  onDismiss: () => void;
}

function getReasonText(
  gameStatus: GameStatus,
  resultReason?: GameEndScreenProps['resultReason']
): string {
  if (resultReason === 'resignation') return 'by resignation';
  if (resultReason === 'timeout') return 'on time';
  if (resultReason === 'checkmate') return 'by checkmate';
  if (resultReason === 'stalemate' || gameStatus === 'draw_stalemate') return 'by stalemate';
  if (resultReason === 'repetition' || gameStatus === 'draw_repetition') return 'by threefold repetition';
  if (resultReason === 'insufficient_material' || gameStatus === 'draw_insufficient') {
    return 'by insufficient material';
  }
  if (resultReason === '50_move' || gameStatus === 'draw_50_move') return 'by 50-move rule';
  if (gameStatus === 'white_wins' || gameStatus === 'black_wins') return 'by checkmate';
  return '';
}

export function GameEndScreen({
  gameStatus,
  resultReason,
  playerColor,
  gameMode,
  moveCount,
  rematchRequested,
  onRematch,
  onBackToLobby,
  onDismiss,
}: GameEndScreenProps) {
  const isDraw = gameStatus.startsWith('draw');
  const winner =
    gameStatus === 'white_wins' ? 'white' : gameStatus === 'black_wins' ? 'black' : null;
  const didPlayerWin = winner === playerColor;
  const reason = getReasonText(gameStatus, resultReason);

  const headline = isDraw
    ? 'Draw'
    : gameMode === 'local'
      ? `${winner === 'white' ? 'White' : 'Black'} Wins`
      : didPlayerWin
        ? 'Victory'
        : 'Defeat';

  const variant = isDraw
    ? 'draw'
    : gameMode === 'local' || didPlayerWin
      ? 'win'
      : 'loss';

  return (
    <div className="game-end-overlay" onClick={onDismiss}>
      <div
        className={`game-end-card ${variant}`}
        role="dialog"
        aria-modal="true"
        aria-label="Game result"
        onClick={e => e.stopPropagation()}
      >
        <div className="end-icon-wrap">
          {variant === 'win' ? <TrophyIcon size={30} /> : <ShieldIcon size={28} />}
        </div>

        <h2 className="end-headline">{headline}</h2>
        <p className="end-sub">
          {winner ? `${winner === 'white' ? 'White' : 'Black'} wins ${reason}` : `Game drawn ${reason}`}
        </p>

        <div className="end-stats">
          <div className="end-stat">
            <span className="end-stat-label">Plies</span>
            <span className="end-stat-val">{moveCount}</span>
          </div>
          <div className="end-stat">
            <span className="end-stat-label">Mode</span>
            <span className="end-stat-val">
              {gameMode === 'bot' ? 'Quantum AI' : gameMode === 'local' ? 'Pass & Play' : 'WebRTC PvP'}
            </span>
          </div>
        </div>

        <div className="end-actions">
          <button
            type="button"
            className="end-btn primary"
            onClick={onRematch}
            disabled={rematchRequested}
          >
            <RefreshIcon size={16} />
            <span>
              {rematchRequested
                ? 'Waiting for opponent...'
                : gameMode === 'p2p'
                  ? 'Request Rematch'
                  : 'Play Again'}
            </span>
          </button>

          <button type="button" className="end-btn secondary" onClick={onDismiss}>
            Inspect Board
          </button>

          <button type="button" className="end-btn ghost" onClick={onBackToLobby}>
            <ArrowLeftIcon size={15} />
            <span>Back to Lobby</span>
          </button>
        </div>
      </div>
    </div>
  );
}
