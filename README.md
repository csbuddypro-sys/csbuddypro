# CSBuddyPro

CSBuddyPro is a full-stack Customer Success platform that combines:
- account and lifecycle management,
- customer support ticketing (internal + portal),
- task and notification workflows,
- QBR and health tracking,
- AI-assisted prioritization,
- public feedback / handoff forms,
- and operational admin controls.

---

## Table of Contents

1. [Product Overview](#product-overview)
2. [Core Modules](#core-modules)
3. [Tech Stack](#tech-stack)
4. [Project Structure](#project-structure)
5. [Getting Started](#getting-started)
6. [Environment Configuration](#environment-configuration)
7. [Available Scripts](#available-scripts)
8. [Authentication Model](#authentication-model)
9. [API Surface (High-Level)](#api-surface-high-level)
10. [Data Model (High-Level)](#data-model-high-level)
11. [Ticketing Workflow](#ticketing-workflow)
12. [Health Scoring & Automation](#health-scoring--automation)
13. [Deployment Notes](#deployment-notes)
14. [Troubleshooting](#troubleshooting)

---

## Product Overview

CSBuddyPro is designed for Customer Success teams that need one workspace for:
- account coverage and assignment,
- risk/churn monitoring,
- support collaboration with customers,
- and action-oriented follow-through (tasks, playbooks, notifications).

The app includes both:
- an **internal CS interface** for Admin/CSA users, and
- a **customer portal** for customer contacts to create and follow tickets.

---

## Core Modules

- **Accounts**
  - account records, attributes, lifecycle data, custom fields
  - assignment of Primary/Secondary/Payroll CS roles
- **Contacts**
  - account-linked contacts + persona mapping
  - audit tracking for contact create/update/delete
- **Ticketing**
  - internal ticket queue with modal-based detail workflow
  - portal ticket creation and customer comment flow
- **Tasks & Notifications**
  - proactive task generation and in-app notification stream
- **QBR & Health**
  - QBR tracking and health history
  - factor-based health scoring and breakdown
- **AI Prioritization**
  - heuristic/AI scoring for churn risk and expansion focus
- **Admin & Configuration**
  - users, field configuration, playbook setup, AI configuration, portal setup
- **Forms**
  - customer feedback and sales handoff capture

---

## Tech Stack

- **Frontend:** React + TypeScript + Vite + Tailwind CSS
- **Backend:** Node.js + Express + TypeScript
- **Database Layer:** Drizzle ORM (PostgreSQL-oriented schema)
- **Auth:** cookie-based session + JWT for portal flow
- **CSV Handling:** PapaParse

---

## Project Structure

```bash
.
├── src/
│   ├── components/      # Reusable UI components
│   ├── pages/           # Route-level pages
│   ├── db/              # Drizzle schema + DB wiring
│   ├── services/        # Domain services (e.g. health scoring)
│   └── ...
├── server.ts            # Express server and API routes
├── package.json
└── README.md
```

---

## Getting Started

### Prerequisites

- Node.js 18+ (recommended)
- npm 9+
- A PostgreSQL database reachable by your runtime

### Install

```bash
npm install
```

### Run in development

```bash
npm run dev
```

This starts the Vite frontend + server runtime as configured in the project.

### Type-check

```bash
npm run lint
```

### Production build

```bash
npm run build
```

### Production start

```bash
npm run start
```

---

## Environment Configuration

Use environment variables for runtime configuration (examples):

- `HOST` – server bind host (default falls back in code)
- `PORT` – server bind port
- `NEXTAUTH_SECRET` – JWT/cookie signing fallback secret used in auth flow
- database connection variables required by your Drizzle/DB setup
- AI provider key(s) if using AI-enabled prioritization

> Note: exact DB env names depend on your deployment/database adapter configuration.

---

## Available Scripts

- `npm run dev` – start local development runtime
- `npm run lint` – TypeScript no-emit check
- `npm run build` – production frontend build
- `npm run start` – production server start

---

## Authentication Model

CSBuddyPro supports two access contexts:

1. **Internal users (Admin/CSA)**  
   Access internal routes and operational modules.

2. **Portal users (Customer contacts)**  
   Login to the customer portal and manage ticket requests/comments scoped to their account.

---

## API Surface (High-Level)

The backend exposes APIs for:

- authentication and bootstrap
- accounts, contacts, assignments, activity
- support tickets and ticket comments (internal + portal)
- tasks and notifications
- QBR and health config/history
- AI prioritization and AI settings
- portal users and quick links
- form sharing/submissions (customer feedback, sales handoff)

All APIs are defined in `server.ts`.

---

## Data Model (High-Level)

The schema includes tables for:

- users, portal users
- accounts, account assignments, assignment logs
- account contacts, personas, contact audit logs
- support tickets, support ticket comments
- tasks, notifications
- QBR, account health history, health config
- feedback/handoff/public form related entities
- playbook config and AI config

See `src/db/schema.ts` for full table definitions.

---

## Ticketing Workflow

### Internal (CSA/Admin)
- searchable/filterable ticket queue
- modal-based create and detail editing flow
- comments with role/timestamp context
- assignment + prioritization controls

### Customer Portal
- create/view tickets scoped to customer account
- add comments and attachments (URL-based field)
- view ticket status/progress updates

### Sync behavior
- polling fallback is implemented to refresh ticket/comment data periodically for near-real-time updates.

---

## Health Scoring & Automation

Health scoring is factor-driven and uses operational signals such as:

- QBR execution
- support activity
- interaction recency
- sentiment/feedback signals
- renewal timing and adoption signals

Automation logic can generate operational tasks and notifications based on thresholds/workflows.

---

## Deployment Notes

- Ensure production build artifacts are available before starting in production mode.
- Configure `HOST` and `PORT` for your hosting environment.
- Provide secure secrets and DB credentials using environment variables.
- If AI prioritization is enabled, ensure provider key/config is set in admin settings.

---

## Troubleshooting

### App does not start
- Verify dependencies are installed: `npm install`
- Verify Node/npm versions
- Check server logs for missing environment values

### Type-check errors
- Run `npm run lint` and resolve TS issues shown in output

### API errors in UI
- Confirm backend process is running
- Verify auth session/cookies and role permissions
- Check browser devtools + server logs for failing endpoint details

---

If you want, I can also generate:
- an **API reference README** (`docs/API.md`) with endpoint-by-endpoint request/response formats, and
- a **deployment runbook** (`docs/DEPLOYMENT.md`) for Render/Railway/Vercel-style environments.
