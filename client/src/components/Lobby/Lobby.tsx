import { useState, useEffect, useRef } from 'react';
import type { ConnectionState } from '../../networking';
import type { BotDifficulty } from '../../engine/QuantumBot';
import type {
  StartBotOptions,
  StartLocalOptions,
  TimeControl,
} from '../../hooks/useChessGame';
import { OpenGames } from '../OpenGames';
import { QuantumAnimation } from '../QuantumAnimation';
import { QuantumTitle } from '../QuantumTitle';
import { ParticleField } from '../ParticleField';
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  CpuIcon,
  GlobeIcon,
  HelpIcon,
  MoonIcon,
  SunIcon,
  UsersIcon,
} from '../Icons';
import './Lobby.css';

type LobbyTab = 'bot' | 'local' | 'online';

interface LobbyProps {
  roomId: string | null;
  connectionState: ConnectionState;
  error: string | null;
  serverUrl: string;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onStartBot: (options: StartBotOptions) => void;
  onStartLocal: (options: StartLocalOptions) => void;
  onCreateRoom: (maxSuperpositions: number, isPublic: boolean, timeControl: TimeControl) => void;
  onJoinRoom: (roomId: string) => void;
  onCancel: () => void;
  onOpenRules: () => void;
}

const LOCAL_TIME_PRESETS: Array<{ label: string; minutes: number; increment: number }> = [
  { label: 'Untimed', minutes: 0, increment: 0 },
  { label: '3+2', minutes: 3, increment: 2 },
  { label: '5+0', minutes: 5, increment: 0 },
  { label: '10+0', minutes: 10, increment: 0 },
];

const ONLINE_TIME_PRESETS: Array<{ label: string; minutes: number; increment: number }> = [
  { label: '1+0', minutes: 1, increment: 0 },
  { label: '3+2', minutes: 3, increment: 2 },
  { label: '5+0', minutes: 5, increment: 0 },
  { label: '10+0', minutes: 10, increment: 0 },
  { label: '15+10', minutes: 15, increment: 10 },
];

const DIFFICULTIES: Array<{ id: BotDifficulty; name: string; detail: string }> = [
  { id: 'casual', name: 'Casual', detail: 'Depth 1, relaxed splits' },
  { id: 'club', name: 'Club', detail: 'Depth 2 Alpha-Beta' },
  { id: 'tactician', name: 'Tactician', detail: 'Depth 3 Expectimax' },
];

export function Lobby({
  roomId,
  connectionState,
  error,
  serverUrl,
  theme,
  onToggleTheme,
  onStartBot,
  onStartLocal,
  onCreateRoom,
  onJoinRoom,
  onCancel,
  onOpenRules,
}: LobbyProps) {
  const [activeTab, setActiveTab] = useState<LobbyTab>('bot');

  // Solo AI settings
  const [difficulty, setDifficulty] = useState<BotDifficulty>('club');
  const [playerSide, setPlayerSide] = useState<'white' | 'black' | 'random'>('white');
  const [botMaxSup, setBotMaxSup] = useState(2);
  const [botQuantumOn, setBotQuantumOn] = useState(true);
  const [botTimeIdx, setBotTimeIdx] = useState(0); // Untimed by default

  // Local Pass & Play settings
  const [localMaxSup, setLocalMaxSup] = useState(2);
  const [localQuantumOn, setLocalQuantumOn] = useState(true);
  const [localTimeIdx, setLocalTimeIdx] = useState(0);
  const [autoFlip, setAutoFlip] = useState(false);

  // Online P2P settings
  const [joinCode, setJoinCode] = useState('');
  const [copied, setCopied] = useState(false);
  const [isMainAreaHovered, setIsMainAreaHovered] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [modalMaxSup, setModalMaxSup] = useState(2);
  const [modalIsPublic, setModalIsPublic] = useState(true);
  const [selectedPreset, setSelectedPreset] = useState(2); // 5+0
  const [isCustomTime, setIsCustomTime] = useState(false);
  const [customMinutes, setCustomMinutes] = useState(5);
  const [customIncrement, setCustomIncrement] = useState(0);

  // Online signaling health (checked lazily when Online tab is active or room waiting)
  const [serverStatus, setServerStatus] = useState<'checking' | 'online' | 'offline'>('checking');
  const [wakeSeconds, setWakeSeconds] = useState(0);
  const wakeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (activeTab !== 'online' && !roomId) return;

    let cancelled = false;
    let retryTimeout: ReturnType<typeof setTimeout> | null = null;

    const checkServer = async () => {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 6000);
        const response = await fetch(`${serverUrl}/api/health`, {
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (cancelled) return;
        if (response.ok) {
          setServerStatus('online');
          if (wakeTimerRef.current) {
            clearInterval(wakeTimerRef.current);
            wakeTimerRef.current = null;
          }
          return;
        }
        // Non-OK status (502/503 while Render spins up) triggers retry instead of hanging
        setServerStatus('offline');
      } catch {
        if (cancelled) return;
        setServerStatus('offline');
      }

      if (!cancelled) {
        retryTimeout = setTimeout(checkServer, 3000);
      }
    };

    checkServer();

    wakeTimerRef.current = setInterval(() => {
      setWakeSeconds(s => s + 1);
    }, 1000);

    return () => {
      cancelled = true;
      if (retryTimeout) clearTimeout(retryTimeout);
      if (wakeTimerRef.current) {
        clearInterval(wakeTimerRef.current);
        wakeTimerRef.current = null;
      }
    };
  }, [activeTab, roomId, serverUrl]);

  const handleJoinSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (joinCode.trim()) {
      onJoinRoom(joinCode.trim().toUpperCase());
    }
  };

  const handleCopyCode = () => {
    if (!roomId) return;
    navigator.clipboard?.writeText(roomId);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleConfirmCreateRoom = () => {
    setShowCreateModal(false);
    const tc: TimeControl = isCustomTime
      ? { minutes: customMinutes, increment: customIncrement }
      : {
          minutes: ONLINE_TIME_PRESETS[selectedPreset]!.minutes,
          increment: ONLINE_TIME_PRESETS[selectedPreset]!.increment,
        };
    onCreateRoom(modalMaxSup, modalIsPublic, tc);
  };

  const isWaiting = Boolean(roomId && connectionState === 'connecting');

  return (
    <div className="lobby">
      <QuantumAnimation />

      <div className="lobby-topbar">
        <div className="lobby-brand-pill">
          <span className="brand-dot" />
          <span>Tabletop Superposition Engine</span>
        </div>
        <div className="lobby-topbar-actions">
          <button
            type="button"
            className="icon-pill-btn"
            onClick={onToggleTheme}
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
          >
            {theme === 'dark' ? <SunIcon size={16} /> : <MoonIcon size={16} />}
            <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
          </button>
          <button
            type="button"
            className="icon-pill-btn"
            onClick={onOpenRules}
            aria-label="Open Quantum Chess Rules"
            title="How to Play"
          >
            <HelpIcon size={16} />
            <span>Rules</span>
          </button>
        </div>
      </div>

      <main className="lobby-card-wrapper">
        {isWaiting ? (
          <div className="lobby-card waiting">
            <ParticleField particleCount={16} />
            <QuantumTitle />
            <div className="waiting-section">
              <div className="spinner" aria-hidden="true" />
              <h2>Waiting for opponent</h2>
              <p className="waiting-hint">Share this room code to start a WebRTC peer connection</p>
              <div className="room-code-display">
                <code>{roomId}</code>
                <button type="button" onClick={handleCopyCode} className="copy-btn">
                  {copied ? <CheckIcon size={15} /> : <CopyIcon size={15} />}
                  <span>{copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <button type="button" onClick={onCancel} className="secondary-btn">
                Cancel Room
              </button>
            </div>
          </div>
        ) : (
          <div className="lobby-card">
            <ParticleField particleCount={18} />

            <div
              className="lobby-main-area"
              onMouseEnter={() => setIsMainAreaHovered(true)}
              onMouseLeave={() => setIsMainAreaHovered(false)}
            >
              <QuantumTitle isObserved={isMainAreaHovered} />

              <p className="subtitle">
                Split pieces into 50/50 superposition. Trigger deterministic collapse on capture.
              </p>

              {/* Mode Switcher Tabs */}
              <div className="mode-tabs" role="tablist" aria-label="Game mode">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'bot'}
                  className={`mode-tab ${activeTab === 'bot' ? 'active' : ''}`}
                  onClick={() => setActiveTab('bot')}
                >
                  <CpuIcon size={16} />
                  <span>vs Quantum AI</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'local'}
                  className={`mode-tab ${activeTab === 'local' ? 'active' : ''}`}
                  onClick={() => setActiveTab('local')}
                >
                  <UsersIcon size={16} />
                  <span>Pass &amp; Play</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeTab === 'online'}
                  className={`mode-tab ${activeTab === 'online' ? 'active' : ''}`}
                  onClick={() => setActiveTab('online')}
                >
                  <GlobeIcon size={16} />
                  <span>Online PvP</span>
                </button>
              </div>

              {error && (
                <div className="error-message" role="alert">
                  {error}
                </div>
              )}

              {/* TAB 1: SOLO VS QUANTUM AI */}
              {activeTab === 'bot' && (
                <div className="mode-panel" role="tabpanel">
                  <div className="field-group">
                    <div className="field-label-row">
                      <span className="field-label">AI Strength</span>
                      <span className="field-hint">Runs locally in your browser</span>
                    </div>
                    <div className="segmented-grid cols-3">
                      {DIFFICULTIES.map(item => (
                        <button
                          key={item.id}
                          type="button"
                          className={`segment-btn ${difficulty === item.id ? 'active' : ''}`}
                          onClick={() => setDifficulty(item.id)}
                        >
                          <span className="segment-title">{item.name}</span>
                          <span className="segment-sub">{item.detail}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field-row-2col">
                    <div className="field-group">
                      <span className="field-label">Play As</span>
                      <div className="segmented-grid cols-3 compact">
                        {(['white', 'random', 'black'] as const).map(side => (
                          <button
                            key={side}
                            type="button"
                            className={`segment-btn ${playerSide === side ? 'active' : ''}`}
                            onClick={() => setPlayerSide(side)}
                          >
                            <span className="segment-title">
                              {side === 'white' ? 'White' : side === 'black' ? 'Black' : 'Random'}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="field-group">
                      <span className="field-label">Clock</span>
                      <div className="segmented-grid cols-2 compact">
                        {LOCAL_TIME_PRESETS.map((p, idx) => (
                          <button
                            key={p.label}
                            type="button"
                            className={`segment-btn ${botTimeIdx === idx ? 'active' : ''}`}
                            onClick={() => setBotTimeIdx(idx)}
                          >
                            <span className="segment-title">{p.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>

                  <div className="field-group">
                    <div className="field-label-row">
                      <label htmlFor="bot-sup-slider" className="field-label">
                        Max Superpositions per Player: <strong>{botQuantumOn ? botMaxSup : 0}</strong>
                      </label>
                      <label className="inline-toggle">
                        <input
                          type="checkbox"
                          checked={botQuantumOn}
                          onChange={e => setBotQuantumOn(e.target.checked)}
                        />
                        <span>Quantum Rules</span>
                      </label>
                    </div>
                    <input
                      id="bot-sup-slider"
                      type="range"
                      min={1}
                      max={5}
                      value={botMaxSup}
                      disabled={!botQuantumOn}
                      onChange={e => setBotMaxSup(Number(e.target.value))}
                      className="studio-slider"
                    />
                  </div>

                  <button
                    type="button"
                    className="primary-btn start-cta"
                    onClick={() =>
                      onStartBot({
                        difficulty,
                        playerSide,
                        maxSuperpositions: botMaxSup,
                        quantumMode: botQuantumOn,
                        timeControl: {
                          minutes: LOCAL_TIME_PRESETS[botTimeIdx]!.minutes,
                          increment: LOCAL_TIME_PRESETS[botTimeIdx]!.increment,
                        },
                      })
                    }
                  >
                    Start Match vs Quantum AI
                  </button>
                </div>
              )}

              {/* TAB 2: LOCAL PASS & PLAY */}
              {activeTab === 'local' && (
                <div className="mode-panel" role="tabpanel">
                  <p className="panel-intro">
                    Two players sharing one board, zero network latency. Perfect for testing split tactics side by side.
                  </p>

                  <div className="field-group">
                    <span className="field-label">Clock</span>
                    <div className="segmented-grid cols-4 compact">
                      {LOCAL_TIME_PRESETS.map((p, idx) => (
                        <button
                          key={p.label}
                          type="button"
                          className={`segment-btn ${localTimeIdx === idx ? 'active' : ''}`}
                          onClick={() => setLocalTimeIdx(idx)}
                        >
                          <span className="segment-title">{p.label}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="field-group">
                    <div className="field-label-row">
                      <label htmlFor="local-sup-slider" className="field-label">
                        Max Superpositions per Player: <strong>{localQuantumOn ? localMaxSup : 0}</strong>
                      </label>
                      <label className="inline-toggle">
                        <input
                          type="checkbox"
                          checked={localQuantumOn}
                          onChange={e => setLocalQuantumOn(e.target.checked)}
                        />
                        <span>Quantum Rules</span>
                      </label>
                    </div>
                    <input
                      id="local-sup-slider"
                      type="range"
                      min={1}
                      max={5}
                      value={localMaxSup}
                      disabled={!localQuantumOn}
                      onChange={e => setLocalMaxSup(Number(e.target.value))}
                      className="studio-slider"
                    />
                  </div>

                  <label className="checkbox-row">
                    <input
                      type="checkbox"
                      checked={autoFlip}
                      onChange={e => setAutoFlip(e.target.checked)}
                    />
                    <span>Auto-flip board after each turn</span>
                  </label>

                  <button
                    type="button"
                    className="primary-btn start-cta"
                    onClick={() =>
                      onStartLocal({
                        maxSuperpositions: localMaxSup,
                        quantumMode: localQuantumOn,
                        timeControl: {
                          minutes: LOCAL_TIME_PRESETS[localTimeIdx]!.minutes,
                          increment: LOCAL_TIME_PRESETS[localTimeIdx]!.increment,
                        },
                        autoFlip,
                      })
                    }
                  >
                    Start Local Pass &amp; Play
                  </button>
                </div>
              )}

              {/* TAB 3: ONLINE P2P (WEBRTC) */}
              {activeTab === 'online' && (
                <div className="mode-panel" role="tabpanel">
                  <div className={`server-status ${serverStatus}`}>
                    <span className="status-dot" />
                    <span className="status-text">
                      {serverStatus === 'checking' && 'Connecting to WebRTC signaling server...'}
                      {serverStatus === 'offline' &&
                        `Signaling server waking up (${wakeSeconds}s, free-tier cold start takes 30-60s)...`}
                      {serverStatus === 'online' && 'Signaling server connected (WebRTC P2P ready)'}
                    </span>
                  </div>

                  <div className="online-actions">
                    <button
                      type="button"
                      onClick={() => setShowCreateModal(true)}
                      className="primary-btn"
                      disabled={serverStatus !== 'online'}
                    >
                      Create Online Room
                    </button>

                    <form onSubmit={handleJoinSubmit} className="join-form">
                      <input
                        type="text"
                        placeholder="Enter room code"
                        value={joinCode}
                        onChange={e => setJoinCode(e.target.value.toUpperCase())}
                        maxLength={8}
                        aria-label="Room code"
                        disabled={serverStatus !== 'online'}
                      />
                      <button
                        type="submit"
                        className="secondary-btn"
                        disabled={!joinCode.trim() || serverStatus !== 'online'}
                      >
                        Join
                      </button>
                    </form>
                  </div>

                  <OpenGames
                    serverUrl={serverUrl}
                    onJoinGame={onJoinRoom}
                    disabled={serverStatus !== 'online'}
                  />
                </div>
              )}
            </div>

            {/* Compact Rules Reference */}
            <div className="lobby-footer">
              <div className="rule-chip">
                <strong>Split:</strong> Q, R, B, N branch into 50/50 superposition
              </div>
              <div className="rule-chip">
                <strong>Collapse:</strong> Capturing a superposed piece triggers measurement
              </div>
            </div>
          </div>
        )}
      </main>

      {/* Online Create Room Modal */}
      {showCreateModal && (
        <div className="modal-overlay" onClick={() => setShowCreateModal(false)}>
          <div
            className="create-game-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="create-room-title"
            onClick={e => e.stopPropagation()}
          >
            <button
              type="button"
              className="modal-close"
              onClick={() => setShowCreateModal(false)}
              aria-label="Close modal"
            >
              <CloseIcon size={18} />
            </button>

            <h2 id="create-room-title">Create Online Room</h2>
            <p className="modal-subtitle">Moves flow directly peer-to-peer over WebRTC after handshake.</p>

            <div className="modal-setting">
              <label htmlFor="modal-sup">
                Max Superpositions per Player: <strong>{modalMaxSup}</strong>
              </label>
              <input
                id="modal-sup"
                type="range"
                min={1}
                max={7}
                value={modalMaxSup}
                onChange={e => setModalMaxSup(Number(e.target.value))}
                className="studio-slider"
              />
            </div>

            <div className="modal-setting">
              <span className="field-label">Time Control</span>
              <div className="time-control-presets">
                {ONLINE_TIME_PRESETS.map((preset, idx) => (
                  <button
                    key={preset.label}
                    type="button"
                    className={`time-preset-btn ${!isCustomTime && selectedPreset === idx ? 'active' : ''}`}
                    onClick={() => {
                      setSelectedPreset(idx);
                      setIsCustomTime(false);
                    }}
                  >
                    {preset.label}
                  </button>
                ))}
                <button
                  type="button"
                  className={`time-preset-btn ${isCustomTime ? 'active' : ''}`}
                  onClick={() => setIsCustomTime(true)}
                >
                  Custom
                </button>
              </div>

              {isCustomTime && (
                <div className="custom-time-inputs">
                  <div className="time-input-group">
                    <label htmlFor="custom-mins">Minutes</label>
                    <input
                      id="custom-mins"
                      type="number"
                      min={1}
                      max={180}
                      value={customMinutes}
                      onChange={e =>
                        setCustomMinutes(Math.max(1, Math.min(180, Number(e.target.value) || 1)))
                      }
                    />
                  </div>
                  <div className="time-input-group">
                    <label htmlFor="custom-inc">Increment (s)</label>
                    <input
                      id="custom-inc"
                      type="number"
                      min={0}
                      max={60}
                      value={customIncrement}
                      onChange={e =>
                        setCustomIncrement(Math.max(0, Math.min(60, Number(e.target.value) || 0)))
                      }
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="modal-setting">
              <span className="field-label">Room Visibility</span>
              <div className="segmented-grid cols-2 compact">
                <button
                  type="button"
                  className={`segment-btn ${modalIsPublic ? 'active' : ''}`}
                  onClick={() => setModalIsPublic(true)}
                >
                  <span className="segment-title">Public Challenge</span>
                </button>
                <button
                  type="button"
                  className={`segment-btn ${!modalIsPublic ? 'active' : ''}`}
                  onClick={() => setModalIsPublic(false)}
                >
                  <span className="segment-title">Private Code</span>
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={handleConfirmCreateRoom}
              className="primary-btn modal-create-btn"
            >
              Launch WebRTC Room
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
