import { useEffect } from 'react';
import { CloseIcon } from '../Icons';
import './RulesModal.css';

interface RulesModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function RulesModal({ isOpen, onClose }: RulesModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div className="rules-modal-overlay" onClick={onClose}>
      <div
        className="rules-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rules-modal-title"
        onClick={e => e.stopPropagation()}
      >
        <div className="rules-modal-header">
          <h2 id="rules-modal-title">How to Play Quantum Chess</h2>
          <button
            type="button"
            className="rules-close-btn"
            onClick={onClose}
            aria-label="Close rules"
          >
            <CloseIcon size={18} />
          </button>
        </div>

        <div className="rules-content">
          <section className="rules-section">
            <h3>1. Split Moves (Superposition)</h3>
            <p>
              Toggle <strong>Split Move</strong>, pick a Knight, Bishop, Rook, or Queen, and select
              <strong> two empty legal target squares</strong>. The piece enters a 50/50 quantum
              superposition across both squares at once.
            </p>
            <div className="rules-callout">
              <strong>Restrictions:</strong> Kings and pawns cannot split. Splits cannot capture or
              land on occupied squares. Each player can hold up to the configured superposition limit.
            </div>
          </section>

          <section className="rules-section">
            <h3>2. Measurement and Collapse</h3>
            <p>
              Attacking any branch of an enemy superposed piece triggers a deterministic seeded
              measurement:
            </p>
            <ul>
              <li>
                <strong>Capture succeeds (50%):</strong> The piece collapses onto the attacked
                square and is captured.
              </li>
              <li>
                <strong>Piece escapes (50%):</strong> The piece collapses to its alternate square at
                100% certainty, while your attacker still moves onto the target square.
              </li>
            </ul>
          </section>

          <section className="rules-section">
            <h3>3. Moving a Superposed Piece</h3>
            <p>
              Moving one of your own superposed pieces from either of its two branches collapses it
              deterministically onto the destination square at 100% probability.
            </p>
          </section>

          <section className="rules-section">
            <h3>4. Modes and Fair Play</h3>
            <ul>
              <li>
                <strong>vs Quantum AI:</strong> Instant client-side Alpha-Beta + Expectimax engine
                across Casual, Club, and Tactician tiers.
              </li>
              <li>
                <strong>Pass &amp; Play:</strong> Two-player local tabletop with optional auto-flip.
              </li>
              <li>
                <strong>Online PvP:</strong> Direct WebRTC data-channel multiplayer with shared
                collapse seeds so both peers observe identical measurements.
              </li>
            </ul>
          </section>
        </div>

        <div className="rules-footer">
          <button type="button" className="rules-got-it-btn" onClick={onClose}>
            Got It
          </button>
        </div>
      </div>
    </div>
  );
}
