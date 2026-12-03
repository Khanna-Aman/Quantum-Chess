/**
 * useChessGame - Unified game state hook supporting:
 * - Solo play vs QuantumBot (instant client-side AI)
 * - Local Pass & Play (2 players on one device)
 * - Online P2P multiplayer via WebRTC + FastAPI signaling server
 */

import { useState, useCallback, useRef, useEffect } from 'react';
import { type Square, type PieceSymbol } from 'chess.js';
import {
  createGame,
  getBoardPosition,
  getSuperpositionPieces,
  isGameOver,
  makeMove,
  makeSplitMove,
  setQuantumMode as setEngineQuantumMode,
  type CollapseResult,
  type Player,
  type QuantumGameState,
} from '../engine/ChessEngine';
import { chooseBotMove, type BotDifficulty } from '../engine/QuantumBot';
import { WebRTCConnection, type ConnectionState } from '../networking';

export type GameMode = 'bot' | 'local' | 'p2p';

export interface GameMessage {
  type:
    | 'move'
    | 'split'
    | 'fen'
    | 'resign'
    | 'rematch_request'
    | 'rematch_accept'
    | 'rematch_decline'
    | 'time_sync'
    | 'timeout';
  from?: string;
  to?: string;
  to2?: string;
  promotion?: string;
  collapseSeed?: number;
  fen?: string;
  color?: 'white' | 'black';
  whiteTimeMs?: number;
  blackTimeMs?: number;
}

export interface TimeControl {
  minutes: number; // 0 = untimed
  increment: number;
}

export interface TimerState {
  whiteTimeMs: number;
  blackTimeMs: number;
  activeColor: 'white' | 'black' | null;
  lastTickTime: number;
}

export interface BoardSnapshot {
  boardPosition: Record<string, { pieceType: string }>;
  superpositions: Array<{
    square: Square;
    pieceType: string;
    probability: number;
    pieceId: string;
  }>;
  lastMove?: { from: Square; to: Square; to2?: Square };
}

export interface StartBotOptions {
  difficulty: BotDifficulty;
  playerSide: Player | 'random';
  maxSuperpositions: number;
  quantumMode: boolean;
  timeControl: TimeControl;
}

export interface StartLocalOptions {
  maxSuperpositions: number;
  quantumMode: boolean;
  timeControl: TimeControl;
  autoFlip: boolean;
}

interface UseChessGameOptions {
  serverUrl: string;
}

function buildSnapshot(
  state: QuantumGameState,
  lastMove?: { from: Square; to: Square; to2?: Square }
): BoardSnapshot {
  return {
    boardPosition: getBoardPosition(state),
    superpositions: getSuperpositionPieces(state),
    lastMove,
  };
}

export function useChessGame({ serverUrl }: UseChessGameOptions) {
  const [gameMode, setGameMode] = useState<GameMode>('bot');
  const [gameState, setGameState] = useState<QuantumGameState | null>(null);
  const [snapshots, setSnapshots] = useState<BoardSnapshot[]>([]);
  const [playerColor, setPlayerColor] = useState<Player>('white');
  const [botDifficulty, setBotDifficulty] = useState<BotDifficulty>('club');
  const [botThinking, setBotThinking] = useState(false);
  const [autoFlipLocal, setAutoFlipLocal] = useState(false);

  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [roomId, setRoomId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastCollapse, setLastCollapse] = useState<CollapseResult | null>(null);
  const [splitMode, setSplitMode] = useState(false);
  const [splitFrom, setSplitFrom] = useState<Square | null>(null);
  const [splitTo1, setSplitTo1] = useState<Square | null>(null);

  const [rematchRequested, setRematchRequested] = useState(false);
  const [rematchReceived, setRematchReceived] = useState(false);
  const [peerDisconnected, setPeerDisconnected] = useState(false);

  const [timeControl, setTimeControl] = useState<TimeControl>({ minutes: 5, increment: 0 });
  const [timerState, setTimerState] = useState<TimerState>({
    whiteTimeMs: 5 * 60 * 1000,
    blackTimeMs: 5 * 60 * 1000,
    activeColor: null,
    lastTickTime: 0,
  });
  const [flaggedPlayer, setFlaggedPlayer] = useState<'white' | 'black' | null>(null);

  const timerIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const botTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const timeoutHandledRef = useRef(false);
  const connectionRef = useRef<WebRTCConnection | null>(null);
  const maxSuperpositionsRef = useRef(2);
  const quantumModeRef = useRef(true);
  const timeControlRef = useRef<TimeControl>({ minutes: 5, increment: 0 });

  const initializeTimer = useCallback((minutes: number, increment: number) => {
    const initialTimeMs = minutes > 0 ? minutes * 60 * 1000 : 0;
    const tc = { minutes, increment };
    timeControlRef.current = tc;
    setTimeControl(tc);
    setTimerState({
      whiteTimeMs: initialTimeMs,
      blackTimeMs: initialTimeMs,
      activeColor: null,
      lastTickTime: 0,
    });
    setFlaggedPlayer(null);
    timeoutHandledRef.current = false;
  }, []);

  const handleMoveTimer = useCallback((movingColor: 'white' | 'black') => {
    const tc = timeControlRef.current;
    if (tc.minutes <= 0) return;

    setTimerState(prev => {
      const now = Date.now();
      if (prev.activeColor === null && movingColor === 'white') {
        return {
          ...prev,
          activeColor: 'black',
          lastTickTime: now,
        };
      }

      const incrementMs = tc.increment * 1000;
      const newWhiteTime =
        movingColor === 'white' ? prev.whiteTimeMs + incrementMs : prev.whiteTimeMs;
      const newBlackTime =
        movingColor === 'black' ? prev.blackTimeMs + incrementMs : prev.blackTimeMs;

      return {
        whiteTimeMs: newWhiteTime,
        blackTimeMs: newBlackTime,
        activeColor: movingColor === 'white' ? 'black' : 'white',
        lastTickTime: now,
      };
    });
  }, []);

  const resetSplitSelection = useCallback(() => {
    setSplitMode(false);
    setSplitFrom(null);
    setSplitTo1(null);
  }, []);

  const clearBotTimer = useCallback(() => {
    if (botTimerRef.current) {
      clearTimeout(botTimerRef.current);
      botTimerRef.current = null;
    }
    setBotThinking(false);
  }, []);

  // Handle incoming WebRTC P2P messages
  const handleMessage = useCallback((data: unknown) => {
    const message = data as GameMessage;

    switch (message.type) {
      case 'move':
        if (message.from && message.to) {
          setGameState(prev => {
            if (!prev) return prev;
            const result = makeMove(
              prev,
              message.from as Square,
              message.to as Square,
              message.promotion as PieceSymbol | undefined,
              message.collapseSeed
            );
            if (!result.success) {
              return prev;
            }
            if (result.collapseResult) {
              setLastCollapse(result.collapseResult);
            }
            const snap = buildSnapshot(result.newState, {
              from: message.from as Square,
              to: message.to as Square,
            });
            setSnapshots(s => [...s, snap]);
            return result.newState;
          });
        }
        break;

      case 'split':
        if (message.from && message.to && message.to2) {
          setGameState(prev => {
            if (!prev) return prev;
            const result = makeSplitMove(
              prev,
              message.from as Square,
              message.to as Square,
              message.to2 as Square
            );
            if (!result.success) {
              return prev;
            }
            const snap = buildSnapshot(result.newState, {
              from: message.from as Square,
              to: message.to as Square,
              to2: message.to2 as Square,
            });
            setSnapshots(s => [...s, snap]);
            return result.newState;
          });
        }
        break;

      case 'fen':
        break;

      case 'resign':
        setGameState(prev => {
          if (!prev) return prev;
          const winnerStatus = message.color === 'white' ? 'black_wins' : 'white_wins';
          return {
            ...prev,
            gameStatus: winnerStatus,
            result: winnerStatus,
            resultReason: 'resignation',
          };
        });
        break;

      case 'rematch_request':
        setRematchReceived(true);
        break;

      case 'rematch_accept': {
        setRematchRequested(false);
        setRematchReceived(false);
        setLastCollapse(null);
        setPlayerColor(prev => (prev === 'white' ? 'black' : 'white'));
        const fresh = createGame(true, maxSuperpositionsRef.current);
        setGameState(fresh);
        setSnapshots([buildSnapshot(fresh)]);
        initializeTimer(timeControlRef.current.minutes, timeControlRef.current.increment);
        break;
      }

      case 'rematch_decline':
        setRematchRequested(false);
        break;

      case 'timeout':
        setGameState(prev => {
          if (!prev || prev.gameStatus !== 'active') return prev;
          const winnerStatus = message.color === 'white' ? 'black_wins' : 'white_wins';
          return {
            ...prev,
            gameStatus: winnerStatus,
            result: winnerStatus,
            resultReason: 'timeout',
          };
        });
        break;

      case 'time_sync':
        if (message.whiteTimeMs !== undefined && message.blackTimeMs !== undefined) {
          setTimerState(prev => {
            const wasWhiteMove = message.whiteTimeMs! > prev.whiteTimeMs - 200;
            const newActiveColor = wasWhiteMove ? 'black' : 'white';
            return {
              whiteTimeMs: message.whiteTimeMs!,
              blackTimeMs: message.blackTimeMs!,
              activeColor: prev.activeColor === null ? 'black' : newActiveColor,
              lastTickTime: Date.now(),
            };
          });
        }
        break;
    }
  }, [initializeTimer]);

  const handleGameSeed = useCallback((_seed: number) => {
    const fresh = createGame(true, maxSuperpositionsRef.current);
    setGameState(fresh);
    setSnapshots([buildSnapshot(fresh)]);
    setLastCollapse(null);
  }, []);

  const createConnection = useCallback(() => {
    return new WebRTCConnection({
      onStateChange: setConnectionState,
      onMessage: handleMessage,
      onGameSeed: handleGameSeed,
      onPeerDisconnected: () => {
        setPeerDisconnected(true);
      },
    });
  }, [handleMessage, handleGameSeed]);

  // Start instant solo game vs QuantumBot
  const startBotGame = useCallback(
    (options: StartBotOptions) => {
      clearBotTimer();
      connectionRef.current?.disconnect();
      connectionRef.current = null;

      const chosenColor: Player =
        options.playerSide === 'random'
          ? Math.random() < 0.5
            ? 'white'
            : 'black'
          : options.playerSide;

      maxSuperpositionsRef.current = options.maxSuperpositions;
      quantumModeRef.current = options.quantumMode;

      const fresh = createGame(options.quantumMode, options.maxSuperpositions);
      setGameMode('bot');
      setBotDifficulty(options.difficulty);
      setPlayerColor(chosenColor);
      setRoomId(null);
      setConnectionState('connected');
      setPeerDisconnected(false);
      setRematchRequested(false);
      setRematchReceived(false);
      setError(null);
      setLastCollapse(null);
      resetSplitSelection();
      initializeTimer(options.timeControl.minutes, options.timeControl.increment);
      setGameState(fresh);
      setSnapshots([buildSnapshot(fresh)]);
    },
    [clearBotTimer, initializeTimer, resetSplitSelection]
  );

  // Start instant Local Pass & Play game
  const startLocalGame = useCallback(
    (options: StartLocalOptions) => {
      clearBotTimer();
      connectionRef.current?.disconnect();
      connectionRef.current = null;

      maxSuperpositionsRef.current = options.maxSuperpositions;
      quantumModeRef.current = options.quantumMode;

      const fresh = createGame(options.quantumMode, options.maxSuperpositions);
      setGameMode('local');
      setAutoFlipLocal(options.autoFlip);
      setPlayerColor('white');
      setRoomId(null);
      setConnectionState('connected');
      setPeerDisconnected(false);
      setRematchRequested(false);
      setRematchReceived(false);
      setError(null);
      setLastCollapse(null);
      resetSplitSelection();
      initializeTimer(options.timeControl.minutes, options.timeControl.increment);
      setGameState(fresh);
      setSnapshots([buildSnapshot(fresh)]);
    },
    [clearBotTimer, initializeTimer, resetSplitSelection]
  );

  // Create online P2P room
  const createRoom = useCallback(
    async (
      maxSuperpositions: number = 2,
      isPublic: boolean = false,
      timeControlParam: TimeControl = { minutes: 5, increment: 0 }
    ) => {
      try {
        clearBotTimer();
        maxSuperpositionsRef.current = maxSuperpositions;
        quantumModeRef.current = true;
        setGameMode('p2p');
        setError(null);

        const response = await fetch(`${serverUrl}/api/rooms`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seed: Date.now(),
            maxSuperpositions,
            isPublic,
            timeControl: timeControlParam,
          }),
        });

        if (!response.ok) throw new Error('Failed to create room');

        const data = await response.json();
        setRoomId(data.room_id);
        setPlayerColor(data.player_color as Player);
        initializeTimer(data.time_control_minutes, data.time_control_increment);

        connectionRef.current = createConnection();
        await connectionRef.current.connect(serverUrl, data.room_id);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to create room');
      }
    },
    [serverUrl, clearBotTimer, createConnection, initializeTimer]
  );

  // Join online P2P room
  const joinRoom = useCallback(
    async (targetRoomId: string) => {
      try {
        clearBotTimer();
        setGameMode('p2p');
        setError(null);

        const response = await fetch(`${serverUrl}/api/rooms/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ room_id: targetRoomId, seed: Date.now() }),
        });

        if (!response.ok) {
          const data = await response.json().catch(() => ({}));
          throw new Error((data as { detail?: string }).detail || 'Failed to join room');
        }

        const data = await response.json();
        setRoomId(data.room_id);
        setPlayerColor(data.player_color as Player);
        const maxSup = data.max_superpositions ?? 2;
        maxSuperpositionsRef.current = maxSup;
        quantumModeRef.current = true;
        const fresh = createGame(true, maxSup);
        setGameState(fresh);
        setSnapshots([buildSnapshot(fresh)]);
        setLastCollapse(null);

        initializeTimer(data.time_control_minutes, data.time_control_increment);

        connectionRef.current = createConnection();
        await connectionRef.current.connect(serverUrl, data.room_id);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to join room');
      }
    },
    [serverUrl, clearBotTimer, createConnection, initializeTimer]
  );

  // Execute classical / quantum-capture move
  const executeMove = useCallback(
    (from: Square, to: Square, promotion?: string): boolean => {
      if (!gameState || botThinking) return false;
      if (gameMode === 'bot' && gameState.currentPlayer !== playerColor) return false;
      if (gameMode === 'p2p' && gameState.currentPlayer !== playerColor) return false;

      const movingColor = gameState.currentPlayer;
      const collapseSeed = Math.floor(Math.random() * 0x7fffffff) || 1;
      const result = makeMove(
        gameState,
        from,
        to,
        promotion as PieceSymbol | undefined,
        collapseSeed
      );
      if (!result.success) {
        return false;
      }

      setError(null);
      if (result.collapseResult) {
        setLastCollapse(result.collapseResult);
      }

      setGameState(result.newState);
      setSnapshots(prev => [...prev, buildSnapshot(result.newState, { from, to })]);
      handleMoveTimer(movingColor);

      if (gameMode === 'p2p') {
        connectionRef.current?.send({ type: 'move', from, to, promotion, collapseSeed });
        connectionRef.current?.send({ type: 'fen', fen: result.newState.chess.fen() });
        setTimerState(current => {
          connectionRef.current?.send({
            type: 'time_sync',
            whiteTimeMs: current.whiteTimeMs,
            blackTimeMs: current.blackTimeMs,
          });
          return current;
        });
      }

      resetSplitSelection();
      return true;
    },
    [gameState, botThinking, gameMode, playerColor, handleMoveTimer, resetSplitSelection]
  );

  // Execute quantum split move
  const executeSplitMove = useCallback(
    (from: Square, to1: Square, to2: Square): boolean => {
      if (!gameState || botThinking) return false;
      if (gameMode === 'bot' && gameState.currentPlayer !== playerColor) return false;
      if (gameMode === 'p2p' && gameState.currentPlayer !== playerColor) return false;

      const movingColor = gameState.currentPlayer;
      const result = makeSplitMove(gameState, from, to1, to2);
      if (!result.success) {
        setError(result.error || 'Invalid split move');
        return false;
      }

      setError(null);
      setGameState(result.newState);
      setSnapshots(prev => [...prev, buildSnapshot(result.newState, { from, to: to1, to2 })]);
      handleMoveTimer(movingColor);

      if (gameMode === 'p2p') {
        connectionRef.current?.send({ type: 'split', from, to: to1, to2 });
        setTimerState(current => {
          connectionRef.current?.send({
            type: 'time_sync',
            whiteTimeMs: current.whiteTimeMs,
            blackTimeMs: current.blackTimeMs,
          });
          return current;
        });
      }

      resetSplitSelection();
      return true;
    },
    [gameState, botThinking, gameMode, playerColor, handleMoveTimer, resetSplitSelection]
  );

  // Trigger QuantumBot turn automatically when it's the bot's move
  useEffect(() => {
    if (
      gameMode !== 'bot' ||
      !gameState ||
      isGameOver(gameState) ||
      gameState.currentPlayer === playerColor
    ) {
      return;
    }

    const activeState = gameState;
    const botColor = activeState.currentPlayer;
    const delayMs = botDifficulty === 'casual' ? 280 : botDifficulty === 'club' ? 320 : 360;

    const startThinkTimer = setTimeout(() => {
      setBotThinking(true);
    }, 0);

    botTimerRef.current = setTimeout(() => {
      const decision = chooseBotMove(activeState, botDifficulty);
      if (!decision) {
        setBotThinking(false);
        return;
      }

      const m = decision.move;
      if (m.type === 'split' && m.to2) {
        const res = makeSplitMove(activeState, m.from, m.to, m.to2);
        if (res.success) {
          setGameState(res.newState);
          setSnapshots(prev => [
            ...prev,
            buildSnapshot(res.newState, { from: m.from, to: m.to, to2: m.to2 }),
          ]);
          handleMoveTimer(botColor);
        }
      } else {
        const collapseSeed = Math.floor(Math.random() * 0x7fffffff) || 1;
        const res = makeMove(activeState, m.from, m.to, m.promotion, collapseSeed);
        if (res.success) {
          if (res.collapseResult) {
            setLastCollapse(res.collapseResult);
          }
          setGameState(res.newState);
          setSnapshots(prev => [...prev, buildSnapshot(res.newState, { from: m.from, to: m.to })]);
          handleMoveTimer(botColor);
        }
      }

      setBotThinking(false);
    }, delayMs);

    return () => {
      clearTimeout(startThinkTimer);
      if (botTimerRef.current) {
        clearTimeout(botTimerRef.current);
        botTimerRef.current = null;
      }
    };
  }, [gameMode, gameState, playerColor, botDifficulty, handleMoveTimer]);

  const toggleSplitMode = useCallback(() => {
    setSplitMode(prev => !prev);
    setSplitFrom(null);
    setSplitTo1(null);
  }, []);

  const handleSplitSelection = useCallback(
    (square: Square): 'from' | 'to1' | 'complete' | 'cancelled' => {
      if (!splitFrom) {
        setSplitFrom(square);
        return 'from';
      } else if (!splitTo1) {
        setSplitTo1(square);
        return 'to1';
      } else {
        const success = executeSplitMove(splitFrom, splitTo1, square);
        if (success) {
          return 'complete';
        }
        resetSplitSelection();
        return 'cancelled';
      }
    },
    [splitFrom, splitTo1, executeSplitMove, resetSplitSelection]
  );

  const toggleQuantumMode = useCallback(() => {
    if (!gameState) return;
    setGameState(setEngineQuantumMode(gameState, !gameState.quantumMode));
  }, [gameState]);

  const resign = useCallback(() => {
    if (!gameState || isGameOver(gameState)) return;
    clearBotTimer();

    const resigningColor: Player =
      gameMode === 'local' ? gameState.currentPlayer : playerColor;

    if (gameMode === 'p2p' && connectionRef.current) {
      connectionRef.current.send({ type: 'resign', color: resigningColor });
    }

    const winnerStatus = resigningColor === 'white' ? 'black_wins' : 'white_wins';
    setGameState(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        gameStatus: winnerStatus,
        result: winnerStatus,
        resultReason: 'resignation',
      };
    });
  }, [gameState, gameMode, playerColor, clearBotTimer]);

  const disconnect = useCallback(() => {
    clearBotTimer();
    if (timerIntervalRef.current) {
      clearInterval(timerIntervalRef.current);
      timerIntervalRef.current = null;
    }
    connectionRef.current?.disconnect();
    connectionRef.current = null;
    setConnectionState('disconnected');
    setRoomId(null);
    setGameState(null);
    setSnapshots([]);
    setLastCollapse(null);
    setError(null);
    resetSplitSelection();
    setRematchRequested(false);
    setRematchReceived(false);
    setPeerDisconnected(false);
    setFlaggedPlayer(null);
  }, [clearBotTimer, resetSplitSelection]);

  // Request rematch (instant restart for bot/local; WebRTC negotiation for p2p)
  const requestRematch = useCallback(() => {
    if (gameMode === 'bot' || gameMode === 'local') {
      clearBotTimer();
      const nextColor: Player =
        gameMode === 'bot' ? (playerColor === 'white' ? 'black' : 'white') : 'white';
      const fresh = createGame(quantumModeRef.current, maxSuperpositionsRef.current);
      setPlayerColor(nextColor);
      setGameState(fresh);
      setSnapshots([buildSnapshot(fresh)]);
      setLastCollapse(null);
      setError(null);
      resetSplitSelection();
      initializeTimer(timeControlRef.current.minutes, timeControlRef.current.increment);
      return;
    }

    if (!connectionRef.current) return;
    connectionRef.current.send({ type: 'rematch_request' });
    setRematchRequested(true);
  }, [gameMode, playerColor, clearBotTimer, resetSplitSelection, initializeTimer]);

  const acceptRematch = useCallback(() => {
    if (!connectionRef.current) return;
    connectionRef.current.send({ type: 'rematch_accept' });
    setRematchReceived(false);
    setRematchRequested(false);
    setLastCollapse(null);
    setPlayerColor(prev => (prev === 'white' ? 'black' : 'white'));
    const fresh = createGame(true, maxSuperpositionsRef.current);
    setGameState(fresh);
    setSnapshots([buildSnapshot(fresh)]);
    initializeTimer(timeControlRef.current.minutes, timeControlRef.current.increment);
  }, [initializeTimer]);

  const declineRematch = useCallback(() => {
    if (!connectionRef.current) return;
    connectionRef.current.send({ type: 'rematch_decline' });
    setRematchReceived(false);
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      connectionRef.current?.disconnect();
      if (timerIntervalRef.current) clearInterval(timerIntervalRef.current);
      if (botTimerRef.current) clearTimeout(botTimerRef.current);
    };
  }, []);

  // Chess clock tick interval (disabled when untimed: minutes === 0)
  useEffect(() => {
    if (
      !gameState ||
      timeControl.minutes <= 0 ||
      timerState.activeColor === null ||
      flaggedPlayer ||
      isGameOver(gameState)
    ) {
      return;
    }

    timerIntervalRef.current = setInterval(() => {
      setTimerState(prev => {
        if (prev.activeColor === null) return prev;
        const now = Date.now();
        const elapsed = prev.lastTickTime > 0 ? now - prev.lastTickTime : 0;

        let newWhiteTime = prev.whiteTimeMs;
        let newBlackTime = prev.blackTimeMs;

        if (prev.activeColor === 'white') {
          newWhiteTime = Math.max(0, prev.whiteTimeMs - elapsed);
          if (newWhiteTime === 0) setFlaggedPlayer('white');
        } else {
          newBlackTime = Math.max(0, prev.blackTimeMs - elapsed);
          if (newBlackTime === 0) setFlaggedPlayer('black');
        }

        return {
          ...prev,
          whiteTimeMs: newWhiteTime,
          blackTimeMs: newBlackTime,
          lastTickTime: now,
        };
      });
    }, 100);

    return () => {
      if (timerIntervalRef.current) {
        clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    };
  }, [gameState, timeControl.minutes, timerState.activeColor, flaggedPlayer]);

  // Handle time flag
  useEffect(() => {
    if (!flaggedPlayer || !gameState || gameState.gameStatus !== 'active') return;

    if (!timeoutHandledRef.current) {
      timeoutHandledRef.current = true;
      if (gameMode === 'p2p') {
        connectionRef.current?.send({ type: 'timeout', color: flaggedPlayer });
      }
    }

    const winnerStatus = flaggedPlayer === 'white' ? 'black_wins' : 'white_wins';
    const timeoutId = setTimeout(() => {
      setGameState(prev => {
        if (!prev || prev.gameStatus !== 'active') return prev;
        return {
          ...prev,
          gameStatus: winnerStatus,
          result: winnerStatus,
          resultReason: 'timeout',
        };
      });
    }, 0);

    return () => clearTimeout(timeoutId);
  }, [flaggedPlayer, gameState, gameMode]);

  const isGameActive = gameState !== null && !isGameOver(gameState);
  const isMyTurn =
    isGameActive &&
    !botThinking &&
    (gameMode === 'local' ? true : gameState.currentPlayer === playerColor);

  const boardOrientation: Player =
    gameMode === 'local'
      ? autoFlipLocal && gameState
        ? gameState.currentPlayer
        : 'white'
      : playerColor;

  return {
    // Mode & State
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
    isConnected: connectionState === 'connected',
    isGameOver: gameState ? isGameOver(gameState) : false,
    quantumMode: gameState?.quantumMode ?? false,
    lastCollapse,

    // Split mode state
    splitMode,
    splitFrom,
    splitTo1,

    // Rematch state
    rematchRequested,
    rematchReceived,
    peerDisconnected,

    // Timer state
    timerState,
    timeControl,
    flaggedPlayer,

    // Actions
    startBotGame,
    startLocalGame,
    createRoom,
    joinRoom,
    executeMove,
    executeSplitMove,
    disconnect,
    toggleSplitMode,
    handleSplitSelection,
    toggleQuantumMode,
    resign,
    requestRematch,
    acceptRematch,
    declineRematch,
  };
}
