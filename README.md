# CSBuddyPro

Open-source Customer Success Operating System (self-hostable SaaS) focused on accounts, health, onboarding, renewals, tickets, and customer portal collaboration.

## Screenshots
- _Add screenshots in `/docs/assets`._

## Features
- Account + contact lifecycle management
- Ticketing and portal collaboration
- Health scoring and CS automation
- Dashboard/admin metrics
- Modular extension model (`/modules`, `/plugins`)

## Architecture
- `frontend/`: frontend app boundary (current React app in `src/`, migration path documented)
- `backend/`: backend service boundary (current API in `server.ts`)
- `modules/`: installable domain modules
- `plugins/`: optional integrations
- `docker/`: container/runtime assets
- `docs/`: contributor and deployment guides

## Quick Start
```bash
cp .env.example .env
npm ci
docker compose up --build
```

## Local Development
```bash
npm ci
npm run dev
```

## Docker
- Backend image: `docker/Dockerfile.backend`
- Frontend image: `docker/Dockerfile.frontend`
- Compose stack: `docker-compose.yml`

## Module system
See `docs/module-development.md` and `modules/registry.json`.

## Plugin system
See `docs/plugin-development.md` and `plugins/registry.json`.

## Deployment
- Render: `render.yaml`
- Railway: `railway.json`
- Docker/VPS/Coolify: `docs/deployment.md`

## Contributing
See `CONTRIBUTING.md`.

## Roadmap
See `ROADMAP.md`.

## License
AGPL-3.0-or-later (`LICENSE`).
