# Quick Start
1. `cp .env.example .env`
2. `docker compose up --build`
3. Open app at `http://localhost:8080`

## Troubleshooting
- Port conflicts: change compose ports.
- DB errors: remove volume and retry `docker compose down -v`.
