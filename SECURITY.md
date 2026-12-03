# Security Policy

## Reporting a Vulnerability

If you find a security issue in the Quantum Chess client, WebRTC signaling layer, or FastAPI backend, please report it privately via GitHub Security Advisories on this repository rather than opening a public issue.

## Security Model and Scope

- **Client-side isolation:** The static client sets a Content Security Policy (CSP) meta tag restricting script execution, object embeds, and outbound network origins to local development and configured signaling hosts.
- **Signaling server hardening:** The FastAPI signaling service (`server/main.py`) disables CORS credentials, enforces per-IP room creation rate limits, caps total active rooms in memory, and periodically reaps stale rooms.
- **Peer-to-peer trust boundary:** Online matches exchange moves and collapse seeds directly over a WebRTC data channel with no authoritative server referee. It is designed for casual play rather than rated competitive matchmaking.
