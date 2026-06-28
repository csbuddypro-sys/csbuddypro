# Deployment Guide

## Common prerequisites
1. Copy `.env.example` to `.env` and fill values.
2. Ensure `DATABASE_URL` points to managed Postgres.
3. Set strong `JWT_SECRET` and `NEXTAUTH_SECRET`.

## Docker (self-hosted)
```bash
docker compose up -d --build
```
Troubleshooting:
- Port in use: change `FRONTEND_PORT`/`BACKEND_PORT`.
- DB connection: verify `DATABASE_URL_DOCKER` uses host `db`.

## Render
- Use `render.yaml`.
- Add env vars from `.env.example`.
- Attach a Postgres instance and map `DATABASE_URL`.

## Railway
- Use `railway.json` for service configuration.
- Provision Postgres plugin and set `DATABASE_URL`.
- Set public frontend/backend URLs for CORS/session.

## VPS
1. Install Docker + Compose plugin.
2. Clone repo and prepare `.env`.
3. Start stack:
```bash
docker compose up -d --build
```
4. Put Nginx/Caddy in front for TLS.

## Coolify
- Import repository.
- Select Docker Compose deployment.
- Provide environment variables.
- Attach persistent storage to postgres volume.
