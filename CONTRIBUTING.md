# Contributing to CSBuddyPro

## Setup
1. Fork and clone.
2. Copy `.env.example` to `.env`.
3. Run `npm ci`.
4. Run `npm run dev`.

## Branch naming
- `feat/<short-name>`
- `fix/<short-name>`
- `docs/<short-name>`

## Coding standards
- Keep changes small and modular.
- Prefer backend-driven business logic.
- Add/update docs for behavior changes.

## Pull requests
- Link issue.
- Describe scope, risk, and rollback.
- Include validation steps.

## Issues
- Provide reproduction steps.
- Include logs/screenshots.

## Modules & plugins
- Add metadata (`module.json` / `plugin.json`).
- Include version + permissions + migration notes.
- Keep APIs backward compatible.
