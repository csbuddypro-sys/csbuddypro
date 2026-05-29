# API Management Module

The API Management module is scaffolded for Phase 2 and is disabled by default in `modules/registry.json`.

## Planned capabilities

- API key creation, regeneration, and revocation.
- Per-key permissions such as account read/write, contact read/write, dashboard read, health score read, and knowledge base read.
- Usage tracking and audit logs.
- API-key authentication and rate-limiting middleware.
- OpenAPI documentation for public REST endpoints.

## Planned endpoint groups

```text
GET    /api/accounts
GET    /api/accounts/:id
POST   /api/accounts
PUT    /api/accounts/:id
DELETE /api/accounts/:id

GET    /api/contacts
GET    /api/contacts/:id
POST   /api/contacts
PUT    /api/contacts/:id
DELETE /api/contacts/:id

GET    /api/dashboard
GET    /api/kb/articles
GET    /api/kb/categories
```

## Security checklist

- Require API key authentication for public integration keys.
- Validate permissions per endpoint.
- Apply rate limits per key and IP.
- Write audit logs for writes and key lifecycle events.
