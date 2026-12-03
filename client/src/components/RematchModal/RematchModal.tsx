import { CheckIcon, CloseIcon, RefreshIcon } from '../Icons';
import './RematchModal.css';

interface RematchModalProps {
  onAccept: () => void;
  onDecline: () => void;
}

export function RematchModal({ onAccept, onDecline }: RematchModalProps) {
  return (
    <div className="rematch-modal-overlay">
      <div className="rematch-modal" role="dialog" aria-modal="true" aria-label="Rematch request">
        <div className="rematch-icon">
          <RefreshIcon size={24} />
        </div>
        <h2>Rematch Request</h2>
        <p>Your opponent wants a rematch with swapped colors.</p>
        <div className="rematch-actions">
          <button type="button" className="rematch-accept-btn" onClick={onAccept}>
            <CheckIcon size={16} />
            <span>Accept</span>
          </button>
          <button type="button" className="rematch-decline-btn" onClick={onDecline}>
            <CloseIcon size={16} />
            <span>Decline</span>
          </button>
        </div>
      </div>
    </div>
  );
}
