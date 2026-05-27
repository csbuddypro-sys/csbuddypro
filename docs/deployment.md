# Deployment Guide
## Render
- Use `render.yaml`
- Set env vars from `.env.example`

## Railway
- Use `railway.json`
- Attach Postgres service and set `DATABASE_URL`

## Docker
```bash
docker compose up -d --build
```

## VPS/Coolify
- Deploy compose stack
- Configure domain + TLS at reverse proxy
