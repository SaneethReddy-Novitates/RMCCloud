# RMC Cloud — Phase 1

Dispatch, live shelf-life control, GPS trip tracking, e-POD, and automated material stock management for Ready-Mix Concrete (RMC) batching plants.

- **Technical Design Document:** [`docs/TECHNICAL_DESIGN.md`](docs/TECHNICAL_DESIGN.md)
- **Stack:** Next.js 15 (App Router, TypeScript), React 19, Tailwind CSS, Prisma ORM, PostgreSQL (Neon), Leaflet + OpenStreetMap
- **Hosting:** Vercel (Hobby Free Tier) + Neon Serverless PostgreSQL

## Quick Start

```bash
cp .env.example .env
npm install
npx prisma db push
npx prisma db seed
npm run dev
```
