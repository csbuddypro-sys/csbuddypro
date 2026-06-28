# Docker Setup Guide

## Start locally
```bash
cp .env.example .env
docker compose up --build
```

## Stop
```bash
docker compose down
```

## Reset database volume
```bash
docker compose down -v
docker compose up --build
```

## Service map
- Frontend: `http://localhost:8080`
- Backend: `http://localhost:10000`
- Database: `postgres:16-alpine`

## Troubleshooting
- If frontend cannot reach backend, confirm `BACKEND_URL`.
- If backend fails on boot, check `docker compose logs backend`.
