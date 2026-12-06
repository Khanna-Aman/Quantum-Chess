import { useState, useEffect, useCallback } from 'react';
import './OpenGames.css';

interface OpenGame {
  room_id: string;
  max_superpositions: number;
  created_at: number;
  age_seconds: number;
}

interface OpenGamesProps {
  serverUrl: string;
  onJoinGame: (roomId: string) => void;
  disabled?: boolean;
}

export function OpenGames({ serverUrl, onJoinGame, disabled }: OpenGamesProps) {
  const [games, setGames] = useState<OpenGame[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchOpenGames = useCallback(async () => {
    try {
      const response = await fetch(`${serverUrl}/api/rooms/open`);
      if (!response.ok) throw new Error('Failed to load open challenges');
      const data = await response.json();
      setGames(data);
      setError(null);
    } catch {
      setError('Unable to fetch open challenges');
    } finally {
      setLoading(false);
    }
  }, [serverUrl]);

  useEffect(() => {
    if (disabled) return;
    const initial = setTimeout(fetchOpenGames, 0);
    const interval = setInterval(fetchOpenGames, 4000);
    return () => {
      clearTimeout(initial);
      clearInterval(interval);
    };
  }, [fetchOpenGames, disabled]);

  const formatAge = (seconds: number): string => {
    if (seconds < 60) return `${seconds}s ago`;
    const mins = Math.floor(seconds / 60);
    return `${mins}m ago`;
  };

  return (
    <div className="open-games">
      <div className="open-games-header">
        <h3>Open Challenges</h3>
        <span className="game-count">
          {games.length} {games.length === 1 ? 'room' : 'rooms'}
        </span>
      </div>

      {disabled ? (
        <div className="open-games-empty">Waiting for signaling server...</div>
      ) : loading ? (
        <div className="open-games-empty">Scanning open rooms...</div>
      ) : error ? (
        <div className="open-games-error">{error}</div>
      ) : games.length === 0 ? (
        <div className="open-games-empty">
          <p>No public rooms waiting right now.</p>
          <p className="open-games-sub">Create a public room or switch to vs Quantum AI to play immediately.</p>
        </div>
      ) : (
        <div className="open-games-list">
          {games.map(game => (
            <div key={game.room_id} className="open-game-item">
              <div className="game-details">
                <span className="room-code">{game.room_id}</span>
                <span className="game-meta">
                  Max {game.max_superpositions} splits | {formatAge(game.age_seconds)}
                </span>
              </div>
              <button
                type="button"
                className="join-game-btn"
                onClick={() => onJoinGame(game.room_id)}
                disabled={disabled}
              >
                Join
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
