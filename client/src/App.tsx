import { useState, useEffect, useCallback, useMemo } from 'react';
import { useChessGame } from './hooks/useChessGame';
import { useToast } from './hooks/useToast';
import { Lobby } from './components/Lobby';
import { Chessboard } from './components/Chessboard';
import { RematchModal } from './components/RematchModal';
import { RulesModal } from './components/RulesModal';
import { MoveNotation } from './components/MoveNotation';
import { GameEndScreen } from './components/GameEndScreen';
import { ToastContainer } from './components/Toast';
import {
  ArrowLeftIcon,
  AtomIcon,
  CheckIcon,
  CopyIcon,
  FlagIcon,
  FlipIcon,
  HelpIcon,
  MoonIcon,
  RefreshIcon,
  SplitIcon,
  SunIcon,
} from './components/Icons';
import {
  getActiveSuperpositionCount,
  getGameLog,
  posToSquare,
  toQuantumFEN,
} from './engine/ChessEngine';
import './App.css';

const SERVER_URL =
  import.meta.env.VITE_SERVER_URL ||
  (import.meta.env.DEV ? window.location.origin : 'http://localhost:8000');

function formatClock(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (totalSeconds < 10) {
    const tenths = Math.floor((ms % 1000) / 100);
    return `${minutes}:${seconds.toString().padStart(2, '0')}.${tenths}`;
  }
  return `${minutes}:${seconds.toString().padStart(2, '0')}`;
}

function getInitialTheme(): 'dark' | 'light' {
  try {
    const saved = window.localStorage.getItem('quantum-chess-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // Ignore storage access restrictions
  }
  return 'dark';
}

export function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(getInitialTheme);
  const [showResignConfirm, setShowResignConfirm] = useState(false);
  const [showRulesModal, setShowRulesModal] = useState(false);
  const [endScreenDismissed, setEndScreenDismissed] = useState(false);
  const [viewingMoveIndex, setViewingMoveIndex] = useState<number | null>(null);
  const [copiedLog, setCopiedLog] = useState(false);

  const { toasts, addToast, removeToast } = useToast();

  const {
    gameMode,
    gameState,
    snapshots,
    playerColor,
    boardOrientation,
    botDifficulty,
    botThinking,
    autoFlipLocal,
    setAutoFlipLocal,
    connectionState,
    roomId,
    error,
    isMyTurn,
    isConnected,
    isGameOver,
    quantumMode,
    lastCollapse,
    splitMode,
    splitFrom,
    splitTo1,
    rematchRequested,
    rematchReceived,
    peerDisconnected,
    timerState,
    timeControl,
    startBotGame,
    startLocalGame,
    createRoom,
    joinRoom,
    executeMove,
    disconnect,
    toggleSplitMode,
    handleSplitSelection,
    resign,
    requestRematch,
    acceptRematch,
    declineRematch,
  } = useChessGame({ serverUrl: SERVER_URL });

  // Sync theme attribute to <html>
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem('quantum-chess-theme', theme);
    } catch {
      // Ignore storage access restrictions
    }
  }, [theme]);

  const toggleTheme = useCallback(() => {
    setTheme(prev => (prev === 'dark' ? 'light' : 'dark'));
  }, []);

  // Reset history view and dismissed end-screen whenever move count resets or advances
  const moveCount = gameState?.moveHistory.length ?? 0;
  useEffect(() => {
    const t = setTimeout(() => {
      setViewingMoveIndex(null);
      if (moveCount === 0) {
        setEndScreenDismissed(false);
      }
    }, 0);
    return () => clearTimeout(t);
  }, [moveCount]);

  // Keyboard shortcuts: Escape closes overlays/split mode, Left/Right step history
  useEffect(() => {
    if (!gameState) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showResignConfirm) setShowResignConfirm(false);
        else if (showRulesModal) setShowRulesModal(false);
        else if (splitMode) toggleSplitMode();
        return;
      }

      if (showResignConfirm || showRulesModal || rematchReceived) return;
      const total = gameState.moveHistory.length;
      if (total === 0) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setViewingMoveIndex(prev => {
          if (prev === null) return Math.max(0, total - 2);
          return Math.max(0, prev - 1);
        });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setViewingMoveIndex(prev => {
          if (prev === null) return null;
          if (prev >= total - 2) return null;
          return prev + 1;
        });
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [gameState, showResignConfirm, showRulesModal, rematchReceived, splitMode, toggleSplitMode]);

  const handleCopyLog = useCallback(() => {
    if (!gameState) return;
    const log = getGameLog(gameState);
    navigator.clipboard?.writeText(log).then(() => {
      setCopiedLog(true);
      addToast('success', 'Game log and QFEN copied to clipboard', 2400);
      setTimeout(() => setCopiedLog(false), 1800);
    });
  }, [gameState, addToast]);

  const handleCopyQfen = useCallback(() => {
    if (!gameState) return;
    const qfen = toQuantumFEN(gameState);
    navigator.clipboard?.writeText(qfen).then(() => {
      addToast('info', 'Quantum FEN copied to clipboard', 2200);
    });
  }, [gameState, addToast]);

  const activeWavefunctions = useMemo(() => {
    if (!gameState) return [];
    const list: Array<{
      id: string;
      owner: 'white' | 'black';
      type: string;
      ket: string;
    }> = [];
    for (const [, piece] of gameState.pieces) {
      if (!piece.isInSuperposition) continue;
      const terms = piece.positions
        .filter(p => p.probability > 0.01)
        .map(p => `${Math.round(p.probability * 100)}% |${posToSquare(p.position)}⟩`)
        .join(' + ');
      list.push({
        id: piece.id,
        owner: piece.owner,
        type: piece.type,
        ket: terms,
      });
    }
    return list;
  }, [gameState]);

  const inLobby = !isConnected || !gameState;

  if (inLobby) {
    return (
      <>
        <a href="#main-content" className="skip-link">
          Skip to main content
        </a>
        <div id="main-content">
          <Lobby
            roomId={roomId}
            connectionState={connectionState}
            error={error}
            serverUrl={SERVER_URL}
            theme={theme}
            onToggleTheme={toggleTheme}
            onStartBot={startBotGame}
            onStartLocal={startLocalGame}
            onCreateRoom={createRoom}
            onJoinRoom={joinRoom}
            onCancel={disconnect}
            onOpenRules={() => setShowRulesModal(true)}
          />
        </div>
        <RulesModal isOpen={showRulesModal} onClose={() => setShowRulesModal(false)} />
        <ToastContainer toasts={toasts} onDismiss={removeToast} />
      </>
    );
  }

  const activeControlColor =
    gameMode === 'local' ? gameState.currentPlayer : playerColor;
  const topColor: 'white' | 'black' = boardOrientation === 'white' ? 'black' : 'white';
  const bottomColor: 'white' | 'black' = boardOrientation;

  const isTimed = timeControl.minutes > 0;
  const topTimeMs = topColor === 'white' ? timerState.whiteTimeMs : timerState.blackTimeMs;
  const bottomTimeMs = bottomColor === 'white' ? timerState.whiteTimeMs : timerState.blackTimeMs;

  const topLabel =
    gameMode === 'bot'
      ? topColor === playerColor
        ? `You (${topColor})`
        : `QuantumBot (${botDifficulty})`
      : gameMode === 'local'
        ? `${topColor === 'white' ? 'White' : 'Black'} Player`
        : topColor === playerColor
          ? `You (${topColor})`
          : `Opponent (${topColor})`;

  const bottomLabel =
    gameMode === 'bot'
      ? bottomColor === playerColor
        ? `You (${bottomColor})`
        : `QuantumBot (${botDifficulty})`
      : gameMode === 'local'
        ? `${bottomColor === 'white' ? 'White' : 'Black'} Player`
        : bottomColor === playerColor
          ? `You (${bottomColor})`
          : `Opponent (${bottomColor})`;

  const activeSuperpositionsForMover = getActiveSuperpositionCount(
    gameState,
    activeControlColor
  );
  const splitLimitReached = activeSuperpositionsForMover >= gameState.maxSuperpositions;

  const historySnapshot =
    viewingMoveIndex !== null && snapshots[viewingMoveIndex + 1]
      ? snapshots[viewingMoveIndex + 1]
      : null;

  const latestSnapshot = snapshots[snapshots.length - 1];

  const modeBadgeLabel =
    gameMode === 'bot'
      ? `Quantum AI (${botDifficulty})`
      : gameMode === 'local'
        ? 'Pass & Play'
        : `WebRTC Room ${roomId ?? ''}`;

  const statusText = isGameOver
    ? 'Match Complete'
    : botThinking
      ? 'QuantumBot thinking...'
      : gameMode === 'local'
        ? `${gameState.currentPlayer === 'white' ? 'White' : 'Black'} to move`
        : isMyTurn
          ? 'Your turn'
          : "Opponent's turn";

  return (
    <div className="game-shell">
      <a href="#board-main" className="skip-link">
        Skip to chessboard
      </a>

      {/* Studio Top Bar */}
      <header className="studio-topbar">
        <div className="topbar-left">
          <button
            type="button"
            className="topbar-btn"
            onClick={disconnect}
            aria-label="Back to lobby"
          >
            <ArrowLeftIcon size={15} />
            <span>Lobby</span>
          </button>
          <div className="topbar-mode-chip">
            <AtomIcon size={15} />
            <span>{modeBadgeLabel}</span>
          </div>
        </div>

        <div className="topbar-center">
          <span
            className={`status-pill ${
              isGameOver
                ? 'ended'
                : botThinking
                  ? 'thinking'
                  : isMyTurn
                    ? 'active-turn'
                    : 'waiting-turn'
            }`}
            role="status"
            aria-live="polite"
          >
            {statusText}
          </span>
          {gameState.chess.isCheck() && !isGameOver && (
            <span className="check-pill" role="alert">
              CHECK
            </span>
          )}
        </div>

        <div className="topbar-right">
          <button
            type="button"
            className="topbar-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <SunIcon size={15} /> : <MoonIcon size={15} />}
            <span className="hide-xs">{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          <button
            type="button"
            className="topbar-btn"
            onClick={() => setShowRulesModal(true)}
            aria-label="Open rules"
          >
            <HelpIcon size={15} />
            <span className="hide-xs">Rules</span>
          </button>
        </div>
      </header>

      {/* Main Tabletop + Studio Sidebar */}
      <main id="board-main" className="studio-workspace">
        <div className="board-column">
          {/* Top Player Bar */}
          <div
            className={`player-bar ${
              !isGameOver && gameState.currentPlayer === topColor ? 'is-turn' : ''
            }`}
          >
            <div className="player-ident">
              <span className={`color-swatch ${topColor}`} aria-hidden="true" />
              <span className="player-name">{topLabel}</span>
            </div>
            {isTimed ? (
              <div
                className={`clock-readout ${
                  timerState.activeColor === topColor ? 'running' : ''
                } ${topTimeMs < 30000 ? 'low' : ''} ${topTimeMs < 10000 ? 'critical' : ''}`}
              >
                {formatClock(topTimeMs)}
              </div>
            ) : (
              <span className="untimed-tag">Untimed</span>
            )}
          </div>

          {/* Responsive Chessboard */}
          <Chessboard
            gameState={gameState}
            boardOrientation={boardOrientation}
            activeControlColor={activeControlColor}
            isMyTurn={isMyTurn}
            onMove={executeMove}
            splitMode={splitMode}
            splitFrom={splitFrom}
            splitTo1={splitTo1}
            onSplitSelection={handleSplitSelection}
            historySnapshot={historySnapshot}
            lastMove={latestSnapshot?.lastMove}
          />

          {/* Bottom Player Bar */}
          <div
            className={`player-bar ${
              !isGameOver && gameState.currentPlayer === bottomColor ? 'is-turn' : ''
            }`}
          >
            <div className="player-ident">
              <span className={`color-swatch ${bottomColor}`} aria-hidden="true" />
              <span className="player-name">{bottomLabel}</span>
            </div>
            {isTimed ? (
              <div
                className={`clock-readout ${
                  timerState.activeColor === bottomColor ? 'running' : ''
                } ${bottomTimeMs < 30000 ? 'low' : ''} ${bottomTimeMs < 10000 ? 'critical' : ''}`}
              >
                {formatClock(bottomTimeMs)}
              </div>
            ) : (
              <span className="untimed-tag">Untimed</span>
            )}
          </div>

          {/* Action Bar */}
          <div className="action-bar">
            {quantumMode && !isGameOver && (
              <button
                type="button"
                className={`action-btn split-action ${splitMode ? 'active' : ''}`}
                onClick={toggleSplitMode}
                disabled={!isMyTurn || viewingMoveIndex !== null || (!splitMode && splitLimitReached)}
                title={
                  splitLimitReached
                    ? `Active superposition limit (${gameState.maxSuperpositions}) reached`
                    : 'Split a piece into 50/50 superposition'
                }
              >
                <SplitIcon size={16} />
                <span>
                  {splitMode
                    ? 'Cancel Split'
                    : `Split Move (${activeSuperpositionsForMover}/${gameState.maxSuperpositions})`}
                </span>
              </button>
            )}

            {gameMode === 'local' && (
              <button
                type="button"
                className={`action-btn ${autoFlipLocal ? 'toggled' : ''}`}
                onClick={() => setAutoFlipLocal(prev => !prev)}
                title="Toggle auto-flip board between turns"
              >
                <FlipIcon size={15} />
                <span>{autoFlipLocal ? 'Auto-Flip: On' : 'Auto-Flip: Off'}</span>
              </button>
            )}

            {!isGameOver ? (
              <button
                type="button"
                className="action-btn danger-action"
                onClick={() => setShowResignConfirm(true)}
              >
                <FlagIcon size={15} />
                <span>Resign</span>
              </button>
            ) : (
              <button
                type="button"
                className="action-btn primary-action"
                onClick={() => {
                  setEndScreenDismissed(false);
                  requestRematch();
                }}
                disabled={rematchRequested}
              >
                <RefreshIcon size={15} />
                <span>
                  {rematchRequested
                    ? 'Rematch Requested...'
                    : gameMode === 'p2p'
                      ? 'Request Rematch'
                      : 'Play Again'}
                </span>
              </button>
            )}
          </div>
        </div>

        {/* Studio Telemetry & Notation Column */}
        <aside className="studio-sidebar" aria-label="Quantum state and notation">
          {/* Wavefunction Monitor */}
          <section className="wavefunction-card">
            <div className="card-header">
              <div className="card-title-row">
                <AtomIcon size={16} />
                <h2>Wavefunction State</h2>
              </div>
              <span className="quantum-cap-badge">
                {quantumMode ? `Cap ${gameState.maxSuperpositions}/side` : 'Classical'}
              </span>
            </div>

            {activeWavefunctions.length === 0 ? (
              <p className="wf-empty">
                No pieces currently in superposition. Click <strong>Split Move</strong> to branch a
                Knight, Bishop, Rook, or Queen across two squares.
              </p>
            ) : (
              <ul className="wf-list">
                {activeWavefunctions.map(item => (
                  <li key={item.id} className="wf-item">
                    <span className={`wf-piece-tag ${item.owner}`}>{item.id}</span>
                    <code className="wf-ket">|ψ⟩ = {item.ket}</code>
                  </li>
                ))}
              </ul>
            )}

            {lastCollapse && (
              <div
                className={`collapse-telemetry ${lastCollapse.wasCapture ? 'hit' : 'escaped'}`}
                role="status"
                aria-live="polite"
              >
                <span className="collapse-tag">
                  {lastCollapse.wasCapture ? 'MEASURED HIT' : 'ESCAPED'}
                </span>
                <span>
                  <strong>{lastCollapse.pieceId}</strong> collapsed to{' '}
                  <code>{lastCollapse.collapsedTo}</code> (
                  {Math.round(lastCollapse.probability * 100)}%)
                </span>
              </div>
            )}
          </section>

          {/* Move History with Snapshot Replay */}
          <MoveNotation
            moveHistory={gameState.moveHistory}
            viewingMoveIndex={viewingMoveIndex}
            onSelectMove={setViewingMoveIndex}
          />

          {/* Utilities */}
          <div className="sidebar-utilities">
            <button type="button" className="util-btn" onClick={handleCopyQfen}>
              <CopyIcon size={14} />
              <span>Copy QFEN</span>
            </button>
            <button type="button" className="util-btn" onClick={handleCopyLog}>
              {copiedLog ? <CheckIcon size={14} /> : <CopyIcon size={14} />}
              <span>{copiedLog ? 'Copied Log' : 'Copy Log'}</span>
            </button>
          </div>
        </aside>
      </main>

      {/* Resign Confirmation */}
      {showResignConfirm && (
        <div className="modal-overlay" onClick={() => setShowResignConfirm(false)}>
          <div
            className="confirm-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Confirm resignation"
            onClick={e => e.stopPropagation()}
          >
            <h3>Resign this match?</h3>
            <p>Your opponent will be awarded the win immediately.</p>
            <div className="confirm-buttons">
              <button
                type="button"
                className="confirm-danger"
                onClick={() => {
                  setShowResignConfirm(false);
                  setEndScreenDismissed(false);
                  resign();
                }}
              >
                Resign
              </button>
              <button
                type="button"
                className="confirm-cancel"
                onClick={() => setShowResignConfirm(false)}
              >
                Keep Playing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Rematch Modal (WebRTC PvP) */}
      {rematchReceived && (
        <RematchModal onAccept={acceptRematch} onDecline={declineRematch} />
      )}

      {/* Peer Disconnected Modal */}
      {peerDisconnected && (
        <div className="modal-overlay">
          <div className="confirm-dialog" role="dialog" aria-modal="true">
            <h3>Opponent Disconnected</h3>
            <p>The WebRTC peer connection closed and the match ended.</p>
            <button type="button" className="confirm-primary" onClick={disconnect}>
              Return to Lobby
            </button>
          </div>
        </div>
      )}

      {/* Game End Summary */}
      {isGameOver && !endScreenDismissed && (
        <GameEndScreen
          gameStatus={gameState.gameStatus}
          resultReason={gameState.resultReason}
          playerColor={playerColor}
          gameMode={gameMode}
          moveCount={gameState.moveHistory.length}
          rematchRequested={rematchRequested}
          onRematch={() => {
            setEndScreenDismissed(false);
            requestRematch();
          }}
          onBackToLobby={disconnect}
          onDismiss={() => setEndScreenDismissed(true)}
        />
      )}

      <RulesModal isOpen={showRulesModal} onClose={() => setShowRulesModal(false)} />
      <ToastContainer toasts={toasts} onDismiss={removeToast} />
    </div>
  );
}

export default App;
