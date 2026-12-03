# Contributing to Quantum Chess

Contributions, bug reports, and engine improvements are welcome.

## Development Workflow

1. Fork and clone the repository.
2. Install client dependencies (`cd client && npm ci`) and server dependencies (`cd server && pip install -r requirements.txt -r requirements-dev.txt`).
3. Create a feature branch for your changes.
4. Run the full verification suite before opening a pull request:
   - `cd client && npm run typecheck`
   - `cd client && npx eslint . --max-warnings 0`
   - `cd client && npm test -- --run`
   - `cd client && npm run build`
   - `cd server && pytest -v`
5. Keep changes focused, avoid breaking the WebRTC message schema (`move`, `split`, `resign`, `rematch_*`, `time_sync`, `timeout`), and add regression tests for any engine or AI change.
