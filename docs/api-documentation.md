# API Documentation
## Auth
- Session/JWT based depending on endpoint.

## Core endpoints
- `GET /api/accounts`
- `POST /api/accounts`
- `PATCH /api/accounts/:id`
- `GET /api/dashboard`

## Error format
```json
{ "error": "message", "reason": "optional details" }
```

## Rate limiting
Recommend reverse-proxy rate limiting in production.

## OpenAPI scaffold
See `docs/openapi.yaml`.
