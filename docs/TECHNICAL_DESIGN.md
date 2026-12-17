# RMC Cloud Phase 1 — Technical Design Document (TDD)

**Version:** 1.0  
**Date:** December 17, 2026  
**Source:** RMC Cloud Phase 1 Functional Requirements Document v1.0  
**Target Deployment:** Vercel (Free Hobby Tier) + Neon Serverless PostgreSQL (Free Tier) — Demo & Pilot Ready

---

## 1. Executive Summary & Hosting Strategy

### 1.1 Objective
Design a multi-tenant, production-structured **RMC Cloud Phase 1** web and mobile application covering the full ready-mix concrete (RMC) operating day — **Order Scheduling → Site-Ready Gate → Batching → Live Shelf-Life Control → GPS Trip Tracking & e-POD → Material Stock Ledger → Reports & Build RMC Exports** — that can be **deployed and demonstrated live on Vercel at $0/month** while retaining a clean upgrade path to pilot/production.

### 1.2 Recommended Free Hosting Stack

| Layer | Recommended Choice (Free Tier) | Why It Fits RMC Cloud Phase 1 | Production Upgrade Path |
|---|---|---|---|
| **App & API Hosting** | **Vercel (Hobby — Free)** | Zero-config Next.js SSR + API routes, HTTPS preview URLs, already linked to `novitates` Vercel team | Vercel Pro ($20/mo) for 1-min native cron & higher limits |
| **Database** | **Neon Serverless PostgreSQL (Free: 0.5 GB, pooled)** | Strong ACID transactions for stock deductions, `company_id` tenant isolation, JSONB audit diffs, exact parity with `NovitatesCRM` | Neon Launch ($19/mo) with point-in-time recovery |
| **ORM & Migrations** | **Prisma ORM** | Type-safe schema for 28+ domain models, declarative migrations, easy seeding | Same |
| **Mobile Apps (Driver / FO / PM / Stores)** | **Next.js Mobile-First PWA (`/m/*`)** | Works on any Android phone & in browser demo without Play Store approval; supports Service Worker + IndexedDB offline queue (`FR-TRP-10`) | Wrap `/m/*` with **Capacitor** for native Android background GPS & FCM |
| **Maps & Routing / ETA** | **Leaflet + OpenStreetMap + OSRM** | 100% free, zero API keys required for demo; supports custom geofence circles, colour-coded truck pins, and route ETA | Swap `RoutingProvider` adapter to Google Maps Distance Matrix (live traffic) |
| **File Storage (e-POD / Challan Photos)** | **Vercel Blob (Free: 1 GB)** or compressed WebP Data URL fallback | Zero external setup for client-compressed (`< 150 KB`) photos and signatures | Cloudflare R2 / S3 |
| **Notifications (Push / SMS / WhatsApp / Email)** | **Pluggable Provider Adapters + Built-in Demo Outbox** | Demo works immediately with in-app preview of WhatsApp/SMS/Email/Push + delivery log (`FR-NTF-04`); zero paid accounts needed for demo | Plug in FCM (Push), MSG91/Twilio (SMS), Gupshup/Interakt (WhatsApp), Resend (Email) |
| **Background Ticker (60s SLA)** | **Piggyback Reconciler + Optional `cron-job.org` (Free)** | Overcomes Vercel Hobby's 1x/day cron limit (see Section 1.4) | Vercel Pro Cron / QStash / Upstash Workflow |

### 1.3 Alternative Hosting Comparison

| Option | Monthly Cost (Demo) | Pros | Cons / Trade-offs |
|---|---|---|---|
| **1. Vercel + Neon Postgres (Recommended)** | **$0** | Instant HTTPS URL, no cold sleep on frontend, existing team setup, full SQL transactions | Hobby cron is 1x/day (solved via piggyback reconciler + external 1-min ping); no persistent WebSockets (solved via 4s delta polling) |
| **2. Vercel + Supabase** | **$0** | Includes Postgres + Realtime WebSockets + File Storage in one free account | Free Supabase projects pause after 7 days of inactivity (bad for surprise client demos) |
| **3. Render / Railway** | $0–$5 | Persistent Node process (native WebSockets & `setInterval` cron) | Render free tier sleeps after 15 min (30–50s cold start); Railway free tier is trial-capped |

### 1.4 Mitigating Vercel Serverless Constraints
1. **Live Updates (`FR-RPT-01`: ≤ 5 seconds without refresh; `P2`: 30 seconds):**
   - Use **TanStack Query** with a lightweight `GET /api/dispatch/board?since=<iso>` endpoint polling every **4 seconds** (with ETag/304 support) and **1-second client-side countdown ticking** derived deterministically from `load.batchTime`.
   - Every mutation immediately invalidates local queries for instant UI feedback.
2. **Continuous 60-Second At-Risk / Age-Threshold / Escalation Engine (`FR-SLF-02/03`, `FR-NTF-08`):**
   - Implement an idempotent `reconcileCompanyState(companyId)` service guarded by a Postgres advisory lock (`pg_try_advisory_xact_lock`) and a `lastReconciledAt` throttle (runs at most once per 15 seconds per company).
   - Triggered automatically on: (a) every Dispatch Board / Batch Queue poll, (b) every stage/location/site-status mutation, and (c) an authenticated `POST /api/cron/tick` endpoint callable every 60s by a free external scheduler (e.g. `cron-job.org`) for unattended operation.

---

## 2. System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Surfaces (Single Next.js 15 App on Vercel)"]
        WEB["Web Portal (/app/*)\nW1-W13: Dispatch, Orders, Batch Queue,\nStock, Reports, Master Data, Settings"]
        PWA["Mobile PWA (/m/*)\nM1-M10: Driver, Field Officer,\nPlant Mgr, Stores + IndexedDB Offline Queue"]
        PUB["Public Customer Links (/c/*)\nP1: Site Ready | P2: Live Truck Tracking"]
        DEMO["Demo Control Drawer\nRole Switcher, GPS/Time Sim,\nWhatsApp/SMS Preview Inbox"]
    end

    subgraph API["Next.js App Router API Layer (/api/*)"]
        AUTH["Auth & Tenant Guard\n(JWT Cookie + companyId + RBAC + Plant Scope)"]
        ENG["Domain Engines\nFeasibility | Load Planner | State Machine\nShelf-Life Predictor | Stock Ledger | Notifier"]
        RECON["Idempotent Reconciler\n(Age Transitions, At-Risk, Escalations, SMS Fallback)"]
        XLS["Excel/CSV Import & Export\n(ExcelJS + Zod Row Validator)"]
    end

    subgraph Data["Data & External Adapters"]
        PG[("Neon PostgreSQL\n(Prisma ORM, Multi-tenant)")]
        BLOB[("Vercel Blob\n(e-POD & Challan Photos)")]
        MAP["RoutingProvider\n(OSRM Free / Google Maps)"]
        NTF["NotificationProviders\n(Demo Outbox | FCM | MSG91 | Gupshup | Resend)"]
    end

    WEB & PWA & PUB & DEMO --> AUTH
    AUTH --> ENG & RECON & XLS
    ENG & RECON & XLS --> PG
    ENG --> BLOB & MAP & NTF
    RECON --> NTF
```

### 2.1 Repository Structure
```text
RMCCloud/
├── docs/
│   └── TECHNICAL_DESIGN.md          # This document
├── prisma/
│   ├── schema.prisma                # Full 28-model multi-tenant schema
│   ├── migrations/
│   └── seed.ts                      # Seeds Section 16.1 demo company + Company B (AC-29)
├── public/
│   ├── manifest.json                # Android PWA manifest
│   ├── sw.js                        # Service worker (offline shell + audio assets)
│   └── sounds/                      # Plant alert chimes (site-hold.mp3, batch-due.mp3)
├── src/
│   ├── app/
│   │   ├── (auth)/login/            # W1 / M1 Mobile + OTP + Language login
│   │   ├── (web)/                   # W2-W13 Desktop/Tablet screens
│   │   │   ├── dispatch/            # W2 Live Dispatch Board
│   │   │   ├── orders/              # W3 List/Create/Import, W4 Order Detail
│   │   │   ├── batch-queue/         # W5 Plant Tablet Batch Queue
│   │   │   ├── stock/               # W8 Stock Overview, W9 Stock Count
│   │   │   ├── reports/             # W10 Daily Report & Trends, W11 Exports
│   │   │   ├── master-data/         # W12 Plants, Customers, Sites, Mix Designs, Vehicles, Users
│   │   │   └── settings/            # W13 Settings, Notification Rules, Delivery Log
│   │   ├── m/                       # M1-M10 Mobile-First Android PWA screens
│   │   │   ├── driver/              # M2 Home, M3 Active Trip, M4 e-POD
│   │   │   ├── field/               # M5 Home, M6 Site Status, M7 Order Live View
│   │   │   ├── manager/             # M9 Plant Manager Mobile View
│   │   │   ├── stores/              # M10 Material Receipt
│   │   │   └── alerts/              # M8 In-App Notifications
│   │   ├── c/                       # Public Customer Links (No Login)
│   │   │   ├── site-ready/[token]/  # P1 Site Ready / Hold Page
│   │   │   └── track/[token]/       # P2 Live Truck Tracking + Delivery OTP
│   │   └── api/                     # REST Route Handlers
│   ├── lib/
│   │   ├── auth/                    # OTP, JWT session, RBAC matrix, plant scope, site tokens
│   │   ├── domain/                  # Pure business logic (tested with Vitest)
│   │   │   ├── settings.ts          # Hierarchical shelf-life resolver (FR-CFG-01..06)
│   │   │   ├── lifecycles.ts        # Order/Site/Load state machines (FR-LIF-01..03)
│   │   │   ├── planning.ts          # Feasibility (7.1), Load Plan (7.2), Rec Batch Time (8.1)
│   │   │   ├── shelf-life.ts        # At-risk (10.1), Diversion (10.2), Rejection Cost (10.3)
│   │   │   ├── geofence.ts          # Haversine crossing, stage guards, clock skew, waiting time
│   │   │   ├── stock.ts             # Atomic ledger, forecasting, shortage dedup, stock count
│   │   │   └── reconciler.ts        # Periodic & event-driven threshold/escalation evaluator
│   │   ├── notifications/           # Rule resolver, EN/TE/HI templates, retry & SMS fallback
│   │   ├── providers/               # Routing (OSRM/Google), Messaging (Demo/Twilio/Gupshup/FCM)
│   │   ├── offline/                 # IndexedDB queue + conflict resolver for /m/*
│   │   ├── excel/                   # Build RMC importer (row-error preview) & billing exporter
│   │   └── i18n/                    # English, Telugu, Hindi dictionaries (UI + messages)
│   └── components/                  # Shared UI, Maps (Leaflet), Countdown Badge, Demo Drawer
└── tests/
    ├── unit/                        # Domain rule tests covering AC-01..AC-30
    └── e2e/                         # Section 16.1 end-to-end scenario test
```

---

## 3. Multi-Tenancy, Authentication & RBAC

### 3.1 Strict Multi-Tenant Isolation (`Section 1.3`, `AC-29`)
- Every business table includes a mandatory indexed `companyId` foreign key.
- A Prisma Client extension (`getTenantDb(companyId)`) automatically injects `where: { companyId }` on all reads/updates/deletes and stamps `companyId` on all creates, preventing accidental cross-tenant leakage.
- Route handlers derive `companyId` **exclusively** from the verified HTTP-only session cookie (never from request body or query params).
- Public customer routes (`/c/site-ready/[token]`, `/c/track/[token]`) resolve `companyId` and `orderId` solely from a signed, single-purpose `SiteToken` record.

### 3.2 Authentication (`Section 2`, `FR-ROL-02/03`)
- **Flow:** User enters `mobile` (+91 10-digit) → `POST /api/auth/request-otp` generates a 6-digit OTP (5-min TTL, bcrypt-hashed in `OtpCode`, rate-limited to 5/15min) → `POST /api/auth/verify-otp` issues an `HttpOnly`, `SameSite=Lax`, `Secure` JWT cookie (`rmc_session`, 12-hour sliding expiry) and logs a `LOGIN` entry in `AuditEntry`.
- **Demo Mode (`NEXT_PUBLIC_DEMO_MODE=true`):**
  - Displays the generated OTP in a helper banner (and accepts `123456` for seeded demo accounts).
  - Provides a **Demo Role Switcher** in the Demo Control Drawer to switch between any seeded role (Admin, Dispatcher, Batching Operator, Driver, Field Officer, Plant Manager, Plant Stores, QC, MD) or Company B (to verify `AC-29` tenant isolation live).
- **Customer Secure Links (`FR-ROL-02`):**
  - 32-byte cryptographically random URL-safe token stored as SHA-256 hash in `SiteToken`.
  - Scoped to `{ companyId, orderId, purpose: 'SITE_READY' | 'TRACK_TRUCK', expiresAt }` where `expiresAt` is `23:59:59` of `order.pourDate` in `company.timeZone`.
  - No login required; exposes **only** order summary / site-ready actions (`P1`) or truck position, ETA, load number, concrete age, and delivery OTP when `status == AT_SITE | POURING | POURED` (`P2`). Never exposes prices, costs, or other customers' data.

### 3.3 Role & Plant-Scope Enforcement (`FR-ROL-01`, `AC-30`)
A central `can(user, action, context)` guard is used both **server-side** (in every API handler, returning `403 Forbidden`) and **client-side** (to hide/disable controls):
- **Roles:** `ADMIN`, `DISPATCHER`, `BATCHING_OPERATOR`, `DRIVER`, `FIELD_OFFICER`, `PLANT_MANAGER`, `PLANT_STORES`, `QC`, `MD`. Users can hold multiple roles (permissions are the union of their roles).
- **Plant Scoping:** Non-global roles (`DISPATCHER`, `BATCHING_OPERATOR`, `DRIVER`, `FIELD_OFFICER`, `PLANT_MANAGER`, `PLANT_STORES`, `QC`) are filtered by `user.plantIds` on every list, detail, dashboard, report, and export (`FR-RPT-06`).
- **Record Ownership Scoping:**
  - `DRIVER`: can only view/tap/e-POD loads where `load.driverId === user.id`.
  - `FIELD_OFFICER`: can only confirm site ready/hold, tap pour start/end, capture e-POD, or reject on orders where `order.fieldOfficerId === user.id`.
  - `PLANT_MANAGER`: master data / settings writes limited to their assigned `plantIds`.

### 3.4 Immutable Audit Trail (`FR-ROL-03`, `FR-CFG-06`)
- `AuditEntry(id, companyId, actorUserId, actorLabel, action, entityType, entityId, oldValues Json?, newValues Json?, metadata Json?, createdAt)`.
- Append-only: no API route exposes `PUT`/`PATCH`/`DELETE` on `AuditEntry`. Every login, create, update, status transition, setting change, and override writes an `AuditEntry` inside the same database transaction as the mutation.

---

## 4. Database Schema (PostgreSQL + Prisma)

### 4.1 Core Entity Overview (All 24 FRD Section 15 Entities + Supporting Tables)

```mermaid
erDiagram
    Company ||--o{ Plant : has
    Company ||--o{ User : has
    Company ||--o{ Customer : has
    Company ||--o{ Grade : has
    Company ||--o{ Material : has
    Customer ||--o{ Site : owns
    Site ||--o{ SiteContact : has
    Plant ||--o{ PlantMaterial : stocks
    Plant ||--o{ MixDesign : defines
    Grade ||--o{ MixDesign : for_grade
    MixDesign ||--o{ MixDesignLine : contains
    Plant ||--o{ Vehicle : home_plant
    Vehicle ||--o{ DriverAssignment : assigned
    Plant ||--o{ Order : fulfills
    Site ||--o{ Order : delivers_to
    Order ||--o{ Load : split_into
    Load ||--o{ LoadEvent : logs
    Load ||--o| EPod : verified_by
    Load ||--o{ Rejection : records
    Load ||--o{ TruckLocation : tracks
    Plant ||--o{ StockMovement : ledger
    Plant ||--o{ MaterialReceipt : receives
    Plant ||--o{ StockCount : audits
    StockCount ||--o{ StockCountLine : lines
```

### 4.2 Key Schema Design Decisions & Constraints

| Model | Critical Columns & Constraints | FRD Mapping |
|---|---|---|
| `Company` | `id`, `name`, `timeZone` (default `Asia/Kolkata`), `settings Json` (Section 3 defaults), `baselines Json` (trend report baselines) | Sec 3, 15, `FR-RPT-03` |
| `Plant` | `id`, `companyId`, `code` (unique per company), `name`, `lat`, `lng`, `geofenceRadiusM` (150), `capacityM3PerHr`, `address`, `isActive`, `settingOverrides Json` | `FR-SET-01`, `FR-CFG-01` |
| `User` | `id`, `companyId`, `name`, `mobile` (unique per company), `language` (`EN`/`TE`/`HI`), `roles String[]`, `quietHoursStart` (`22:00`), `quietHoursEnd` (`05:00`), `isActive`; join table `UserPlant(userId, plantId)` | `FR-SET-09`, `FR-NTF-05` |
| `Customer` / `Site` / `SiteContact` | `Site` requires non-null `lat`, `lng` (`FR-SET-02`), optional `geofenceRadiusM`, `accessNotes`; `SiteContact` has `receivesWhatsapp Boolean` | `FR-SET-02/03` |
| `Grade` | `code` (unique per company), `description`, `shelfLifeMin?`, `amberMin?`, `redMin?`, `materialCostPerM3 Decimal(12,2)`, `isActive` | `FR-SET-04`, `FR-CFG-02` |
| `Material` / `PlantMaterial` | `Material(code, name, unit: KG/TONNE/LITRE, category)`; `PlantMaterial(plantId, materialId, storageLocation, safetyBufferQty, currentStockCache)` | `FR-SET-05`, `FR-STK-01` |
| `MixDesign` / `MixDesignLine` | `plantId`, `gradeId`, `version Int`, `status` (`DRAFT`/`APPROVED`/`SUPERSEDED`), `approvedById`, `approvedAt`; partial unique index `(plantId, gradeId) WHERE status = 'APPROVED'` guarantees at most one active approved version | `FR-SET-06`, `FR-BAT-08` |
| `Vehicle` / `DriverAssignment` | `Vehicle(type: TRANSIT_MIXER/PUMP, registration, capacityM3?, homePlantId, status: AVAILABLE/MAINTENANCE/INACTIVE)`; `DriverAssignment(driverId, vehicleId, shiftDate, shiftName)` | `FR-SET-07/08` |
| `Order` | `orderNo` (`<PLANT>-<YYMMDD>-<NNN>`, unique per company), `plantId`, `customerId`, `siteId`, `gradeId`, `orderedQtyM3`, `pourDate`, `pourStartAt`, `pourRateM3PerHr`, `pumpRequired`, `pumpVehicleId?`, `fieldOfficerId`, `structure?`, `instructions?`, `status`, `previousStatus?` (for On-Hold restore), `siteStatus` (`UNKNOWN`/`READY`/`HOLD`), `siteReadyChecks Json`, `siteHoldReason?`, `siteStatusUpdatedById`, `siteStatusUpdatedAt`, `feasibilityStatus` (`FEASIBLE`/`WARNING`), `feasibilityNeededMin`, `feasibilityProceededAnyway`, `buildRmcRef?`, `closeReason?` | `FR-SCH-01..09`, Sec 5.1–5.2 |
| `Load` | `loadNo` (`<orderNo>-<NN>`), `orderId`, `sequenceNo`, `plannedQtyM3`, `batchedQtyM3?`, `deliveredQtyM3?`, `truckVehicleId?`, `driverId?`, `plannedBatchAt`, `recommendedBatchAt`, `status`, `batchTime?`, `leftPlantAt?`, `reachedSiteAt?`, `pourStartedAt?`, `pourEndedAt?`, `deliveredAt?`, `leftSiteAt?`, `returnedAt?`, `effectiveShelfLifeMin?`, `effectiveAmberMin?`, `effectiveRedMin?`, `ageState` (`GREEN`/`AMBER`/`RED`/`EXPIRED`), `ageFrozenAt?`, `isAtRisk Boolean`, `atRiskNotifiedAt?`, `predictedArrivalAt?`, `predictedPourEndAt?`, `liveEtaMin?`, `waitingMin?`, `billableWaitingMin?`, `divertedFromOrderId?`, `retarderExtensionMin` (0), `retarderApprovedById?`, `overrideReason?`, `deliveryOtpHash?`, `deliveryOtpPlain?` (shown on `P2` only when at site), `locationUnavailable Boolean` | Sec 5.3–5.4, 8, 9, 10 |
| `LoadEvent` | `loadId`, `eventType`, `occurredAt`, `receivedAt`, `source` (`AUTOMATIC`/`TAP`/`SYSTEM`), `actorUserId?`, `lat?`, `lng?`, `clockSkewFlag Boolean`, `clientEventId String? @unique` (for offline idempotency `Sec 17`) | `FR-TRP-02/03/10`, Sec 15 |
| `EPod` | `loadId @unique`, `receivedQtyM3`, `otpVerified Boolean`, `signatureUrl?`, `photoUrl?`, `slumpMm?`, `receiverName`, `capturedById`, `capturedAt` | `FR-TRP-09` |
| `Rejection` | `loadId`, `type` (`REJECTED`/`DIVERTED`/`PART_RETURNED`), `concreteAgeMin`, `quantityM3`, `reason`, `responsibleParty` (`PLANT`/`TRANSPORT`/`CUSTOMER_SITE`/`UNKNOWN`), `notes?`, `photoUrl?`, `materialCostInr`, `tripCostInr`, `divertedToOrderId?`, `recordedById`, `createdAt` | `FR-SLF-08`, Sec 17 |
| `TruckLocation` | `companyId`, `vehicleId`, `driverId`, `loadId?`, `recordedAt`, `lat`, `lng`, `speedKmh?`, `accuracyM?`; indexed on `(loadId, recordedAt DESC)`; 90-day retention cleanup job | `FR-TRP-06`, Sec 15 |
| `StockMovement` | **Append-only**: `companyId`, `plantId`, `materialId`, `qtyDelta Decimal(14,3)`, `type` (`OPENING`/`RECEIPT`/`BATCH`/`ADJUSTMENT`), `referenceType`, `referenceId`, `notes?`, `createdById`, `createdAt` | `FR-STK-01..10` |
| `MaterialReceipt` | `plantId`, `materialId`, `supplier`, `vehicleNo`, `challanQty`, `receivedQty`, `challanPhotoUrl?`, `recordedById`, `receivedAt` | `FR-STK-05` |
| `StockCount` / `StockCountLine` | `StockCount(plantId, status: DRAFT/APPROVED, startedById, approvedById?, startedAt, approvedAt?)`; `StockCountLine(materialId, systemQty, countedQty, varianceQty, variancePct, flagged Boolean)` | `FR-STK-08` |
| `Notification` / `NotificationRule` | `Notification(companyId, eventType, recipientUserId?, recipientPhone?, channel, language, title, body, status: QUEUED/SENT/DELIVERED/FAILED, attempts, dedupeKey? @unique, sentAt?, deliveredAt?, smsFallbackAt?, orderId?, loadId?)`; `NotificationRule(companyId, plantId?, eventType, recipientRoles[], includeSiteContacts, channels[], isActive)` | `FR-NTF-01..09` |
| `DailySequence` | `(companyId, plantId, dateKey YYMMDD)` with atomic `UPDATE ... SET seq = seq + 1 RETURNING seq` for gapless order numbering (`FR-SCH-03`) | `FR-SCH-03` |

*Soft-delete rule (`FR-SET-11`):* Master entities (`Plant`, `Customer`, `Site`, `Grade`, `Material`, `Vehicle`, `User`) have `isActive Boolean @default(true)`. Deletion is blocked once referenced by any order/load; only deactivation is allowed.

---

## 5. Core Domain Engines & Business Rules

All calculation and transition logic lives in pure TypeScript modules under `src/lib/domain/` so every formula is unit-tested against `AC-01`..`AC-30`.

### 5.1 Hierarchical Settings Resolver (`FR-CFG-01..06`)
- **Resolution order** for `{ shelfLifeMin, amberMin, redMin }`:
  1. `Grade` overrides (if set)
  2. `Plant.settingOverrides` (if set)
  3. `Company.settings` (defaults: `120 / 90 / 105`)
- **Auto-derivation (`FR-CFG-04`):** If only `shelfLifeMin` is provided at a level, compute `amberMin = Math.round(shelfLifeMin * 0.75)` and `redMin = Math.round(shelfLifeMin * 0.875)`.
- **Validation (`FR-CFG-03`, `AC-18`):** Reject unless `0 < amber < red < shelfLife && shelfLife <= 360`, returning exact error: `"Amber must be less than red, and red less than the shelf life."`
- **Snapshot on Batch (`FR-CFG-05`, `AC-17`):** When marked `BATCHED`, copy resolved values onto `Load.effectiveShelfLifeMin`, `effectiveAmberMin`, `effectiveRedMin`. Subsequent settings edits never alter already-batched loads.

### 5.2 Strict Status State Machines (`FR-LIF-01..03`)
Every transition passes through `assertTransition(entity, from, to)` — any disallowed transition returns `409 Conflict` with `"Cannot move from <current> to <target>."`
- **Order:** `SCHEDULED → IN_PROGRESS` (auto on 1st batch), `SCHEDULED|IN_PROGRESS ↔ ON_HOLD` (preserves `previousStatus`), `IN_PROGRESS → COMPLETED` (auto when all loads final & `deliveredQty >= orderedQty - 0.5`), `IN_PROGRESS → SHORT_CLOSED` (reason mandatory; cancels planned/queued loads), `SCHEDULED → CANCELLED` (reason mandatory; blocks if any load is in-transit until diverted/rejected per Sec 17).
- **Site Status:** `UNKNOWN → READY ↔ HOLD`. `READY` requires all 3 booleans `{ pumpReady, accessClear, labourPresent }` (`FR-BAT-01`, `AC-05`). `HOLD` requires reason from `{ PUMP_NOT_READY, SLAB_NOT_READY, LABOUR_UNAVAILABLE, ACCESS_BLOCKED, CUSTOMER_REQUEST, OTHER }` (note mandatory for `OTHER`).
- **Load:** `PLANNED → QUEUED → BATCHED → IN_TRANSIT → AT_SITE → POURING → POURED → DELIVERED → RETURNED`, plus `PLANNED → BATCHED` (override with mandatory reason), `BATCHED|IN_TRANSIT|AT_SITE → DIVERTED`, `BATCHED|IN_TRANSIT|AT_SITE|POURING → REJECTED` (still records `returnedAt` on plant re-entry without changing status), `PLANNED|QUEUED → CANCELLED`.
- **Auto-Replacement (`FR-LIF-02`, `AC-21`):** On `DIVERTED` or `REJECTED`, automatically append a new `PLANNED` load to the original order for the undelivered quantity (unless the dispatcher short-closes the order).
- **Concrete Age State (`FR-LIF-03`):** Computed as `ageMin = floor(((ageFrozenAt ?? now) - batchTime) / 60000)`. Freezes at `pourEndedAt`.
  - `< amber` → `GREEN`
  - `[amber, red)` → `AMBER`
  - `[red, shelfLife)` → `RED`
  - `>= shelfLife` → `EXPIRED` (dark red; requires dispatcher outcome `REJECTED` or `POURED_WITH_NOTE` before closing per `FR-SLF-09`).

### 5.3 Scheduling, Feasibility & Load Planning (`FR-SCH-01..09`, Rules 7.1, 7.2, 8.1)
- **Feasibility Check (Rule 7.1, `AC-01`, `AC-02`):**
  - `unloadingMin = (defaultTruckCap / pourRate) * 60`
  - `neededMin = batchToDepartureMin + travelTimeMin + siteSetupMin + unloadingMin`
  - `FEASIBLE` if `neededMin <= effectiveShelfLifeMin`, else `WARNING` (save requires `proceedAnyway: true` checkbox; warning badge persists everywhere).
- **Load Plan (Rule 7.2, `AC-03`):**
  - `numLoads = Math.ceil(orderedQty / truckCap)`; loads `1..n-1` get `truckCap`, load `n` gets remainder.
  - `intervalMin = (truckCap / pourRate) * 60`
  - `plannedArrival(k) = pourStart + (k - 1) * intervalMin`
  - `plannedBatch(k) = plannedArrival(k) - travelTimeMin - batchToDepartureMin`
- **Dynamic Truck Re-plan (`FR-SCH-08`):** Assigning a truck whose capacity differs from `load.plannedQtyM3` sets that load to `min(truck.capacityM3, remainingUnbatchedQty)` and recalculates subsequent unbatched loads.
- **Overlap Warning (`FR-SCH-07`):** Warn if the selected truck or driver has another non-final load whose `[plannedBatchAt, plannedBatchAt + roundTripEst]` overlaps.
- **Recommended Batch Time (Rule 8.1):**
  - Load 1: `plannedBatchAt`.
  - Load `k > 1`: `max(plannedBatchAt, prevLoad.predictedPourEnd - unloadingMin - travelTimeMin - batchToDepartureMin)`.

### 5.4 Site-Ready Gate & Batching (`FR-BAT-01..10`)
- Load moves `PLANNED → QUEUED` automatically when it is the next load of its order, truck is assigned, and `(siteStatus === 'READY' || order has ≥ 1 batched load && siteStatus !== 'HOLD')`.
- **Batching Guard (`FR-BAT-08`, `AC-09`):** Verify an `APPROVED` `MixDesign` exists for `(plantId, gradeId)`; else reject with `"No approved mix design for <grade> at <plant>. Contact the plant manager."`
- **Atomic Batch Transaction (`FR-BAT-07`, `AC-08`):** Inside one Postgres transaction: confirm/update truck → set `status = BATCHED`, `batchTime = now`, snapshot shelf life & thresholds → if first load, move order to `IN_PROGRESS` → insert negative `StockMovement` rows (`-mixQty * loadQty`) and update `PlantMaterial.currentStockCache` → generate 4-digit delivery OTP → write `AuditEntry` → enqueue notifications (Driver, Field Officer, Site Contacts) + run stock shortage check.
- **Plant Tablet Audio (`FR-BAT-09/10`):** Web Audio API chime triggered on Batch Queue screen whenever a queued load transitions to `due` (`now >= recommendedBatchAt`) or when an order receives a `HOLD` event (immediately removing its remaining loads from the queue).

### 5.5 Geofencing, Trip Tracking & e-POD (`FR-TRP-01..11`)
- **Haversine Distance:** `distanceMeters(lat1, lng1, lat2, lng2)` checked against `plant.geofenceRadiusM` (default 150m) and `site.geofenceRadiusM ?? company.siteGeofenceRadiusM` (default 100m).
- **Stage Transition Guards (`FR-TRP-04`, Sec 17):**
  - `BATCHED` + exits plant radius → `IN_TRANSIT` (`leftPlantAt`)
  - `IN_TRANSIT` + enters **only the load's own site** radius → `AT_SITE` (`reachedSiteAt`). Ignored if `leftPlantAt` is null (handles nearby sites).
  - `DELIVERED` or `REJECTED` + exits site radius (`leftSiteAt`) + enters plant radius → `RETURNED` (`returnedAt`, keeping status `REJECTED` if rejected).
- **Earliest-Timestamp Merge (`FR-TRP-03`, `AC-12`):** If both automatic and manual tap arrive for the same stage, retain `min(existingTime, incomingTime)` with no duplicate event.
- **Clock Skew Protection (`Sec 17`):** If `|clientOccurredAt - serverNow| > 10 minutes`, substitute `serverNow` and set `clockSkewFlag = true`.
- **Waiting Time (`FR-TRP-08`, `AC-13`):** `waitingMin = Math.round((pourStartedAt - reachedSiteAt) / 60000)`; `billableWaitingMin = Math.max(0, waitingMin - freeWaitingMin)`.
- **e-POD (`FR-TRP-09`, `AC-14`):** Requires valid 4-digit OTP (verified against `load.deliveryOtpHash`) **or** drawn signature image (when site contact has no phone/WhatsApp), plus `receivedQtyM3`, `receiverName`, `photoUrl`, optional `slumpMm`. If `receivedQtyM3 < batchedQtyM3`, automatically create a `PART_RETURNED` `Rejection` record for the difference (`Sec 17`) without altering material stock (`FR-STK-03`).

### 5.6 Shelf-Life Control & At-Risk Prediction (`FR-SLF-01..09`, Rules 10.1–10.3)
- **Predicted Pour End (Rule 10.1, `AC-19`):**
  - `predictedArrival`:
    - `BATCHED`: `max(now, batchTime + batchToDepartureMin) + travelTimeMin`
    - `IN_TRANSIT`: `now + liveEtaMin`
    - `AT_SITE`: `now`
  - `predictedPourStart = max(predictedArrival, prevLoadAtSite?.predictedPourEnd ?? 0)`
  - `predictedPourEnd = predictedPourStart + (loadQty / order.pourRateM3PerHr) * 60`
  - `isAtRisk = (predictedPourEnd > batchTime + effectiveShelfLifeMin - safetyMarginMin) || (order.siteStatus === 'HOLD' && status in [BATCHED, IN_TRANSIT, AT_SITE])`
  - Fire `AT_RISK` alert **once** when `isAtRisk` flips `false → true` (`atRiskNotifiedAt`).
- **Diversion Candidates (Rule 10.2, `FR-SLF-05`, `AC-20`):**
  - Query today's active orders (`SCHEDULED | IN_PROGRESS`, `siteStatus = READY`, same `gradeId`, `id != currentOrderId`, `remainingQty > 0`).
  - For each candidate, compute `etaToCandidate` from truck's last GPS position (or plant if still batched) and check:
    `now + etaToCandidate + (loadQty / candidate.pourRate) * 60 <= batchTime + effectiveShelfLifeMin - safetyMarginMin`.
  - Sort ascending by `etaToCandidate`, return top **5** with `{ order, etaMin, shelfLifeLeftOnArrivalMin }`.
- **Diversion Execution (`FR-SLF-06`, `AC-21`):**
  - Move `load.orderId = targetOrderId`, store `divertedFromOrderId = originalOrderId`, keep `batchTime`, `truckVehicleId`, `driverId`, no new stock movement; record `Rejection(type='DIVERTED')`; add replacement `PLANNED` load to `originalOrderId`; notify driver, both field officers, and new site contacts.
- **Retarder Approval (`FR-SLF-07`, `AC-22`):** Only `PLANT_MANAGER` or `QC`. Extension `1..60` min (default `30`, cumulative max `60`). Adds extension to `effectiveShelfLifeMin`, `effectiveAmberMin`, `effectiveRedMin` and recalculates `ageState` and `isAtRisk`.
- **Rejection Cost (Rule 10.3, `AC-23`):** `materialCostInr = rejectedQty * grade.materialCostPerM3`; `tripCostInr = plantOverrideTripCost ?? companyTripCost`.

### 5.7 Material Stock Ledger & Forecasting (`FR-STK-01..10`)
- **Immutable Ledger (`FR-STK-10`):** Every change inserts a `StockMovement` row and atomically increments `PlantMaterial.currentStockCache` inside a DB transaction with row-level lock (`SELECT ... FOR UPDATE`).
- **Requirement Forecasting (`FR-STK-06`):**
  - `todayRemainingReq(plant, material) = Σ (unbatched today load qty × active mixDesign qty/m³)`
  - `tomorrowReq(plant, material) = Σ (tomorrow scheduled order qty × active mixDesign qty/m³)`
  - `daysOfCover = currentStock / avgDailyBatchConsumptionLast7Days`
- **Shortage Alert (`FR-STK-07`, `AC-24`):**
  - `projectedBalance = currentStock - todayRemainingReq - tomorrowReq`
  - If `projectedBalance < safetyBufferQty`: `shortfall = safetyBufferQty - projectedBalance`.
  - Send alert at most once per `(plantId, materialId, date)`, re-sending only if `newShortfall > lastAlertedShortfall * 1.10`.
- **Stock Count (`FR-STK-08`, `AC-25`):**
  - Starting a count snapshots `systemQty` for all plant materials into `StockCountLine`.
  - On `PLANT_MANAGER` approval: posts `ADJUSTMENT` movements for non-zero variances, flags lines where `|varianceQty / systemQty| * 100 > stockCountVarianceAlertPct` (default 3%), and emails Plant Manager + MD.

### 5.8 Notifications, Escalations & i18n (`FR-NTF-01..09`)
- **Rule-Driven Dispatcher:** Reads `NotificationRule` (plant override → company default) for each of the 18 events in Section 12.1. Excludes the actor who triggered the event (`FR-NTF-02`).
- **Quiet Hours (`FR-NTF-05`):** Suppresses non-critical pushes during user's `[quietHoursStart, quietHoursEnd]`. Critical events (`LOAD_AMBER`, `LOAD_RED`, `LOAD_AT_RISK`, `LOAD_EXPIRED`, `SITE_READY_ESCALATION`) **always bypass quiet hours**.
- **SMS Fallback (`FR-NTF-03`, `AC-26`):** For field-user critical pushes, if `deliveredAt` is still null after `smsFallbackDelaySec` (60s), the reconciler automatically dispatches the identical localized message via SMS.
- **Retries & Delivery Log (`FR-NTF-04`):** Failed deliveries retry up to 3 times with exponential backoff, then surface in Settings → Delivery Log (`W13`). In-app notifications (`M8` / web bell) are always written directly to Postgres so they never fail even if external providers are down (`Sec 17`).
- **Site-Ready Escalation (`FR-NTF-08`, `AC-27`):**
  - Level 1 at `pourStartAt - siteReadyReminderLeadMin` (default 15m): notify Field Officer + Dispatcher.
  - Level 2 at Level 1 + 10 min: notify Plant Manager.
  - Automatically cancelled once `siteStatus === 'READY'` or order is `CANCELLED`.
- **Localization (`FR-NTF-09`):** All 12 message templates (Section 12.2) and mobile/web UI strings ship in **English (`EN`)**, **Telugu (`TE`)**, and **Hindi (`HI`)** JSON dictionaries.

---

## 6. REST API Surface (`/api/*`)

All endpoints validate input with **Zod**, enforce JWT + `companyId` + RBAC + Plant Scope, and return consistent JSON `{ data, error }`.

| Group | Endpoints | Key Capabilities |
|---|---|---|
| **Auth** | `POST /api/auth/request-otp`, `POST /api/auth/verify-otp`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/demo/switch-user` | Mobile+OTP, language preference, Demo Role Switcher |
| **Settings & Rules** | `GET/PATCH /api/settings`, `GET/PATCH /api/notification-rules`, `GET /api/notifications/delivery-log`, `GET /api/notifications/mine`, `PATCH /api/notifications/[id]/read` | Company/plant/grade settings (`FR-CFG-01..06`), delivery log, in-app inbox |
| **Master Data** | CRUD + `PATCH /deactivate` for `/api/plants`, `/api/customers`, `/api/sites`, `/api/grades`, `/api/materials`, `/api/mix-designs` (`POST /approve`), `/api/vehicles`, `/api/driver-assignments`, `/api/users`; `POST /api/imports/master` (`preview` + `commit`) | Full Section 6 setup + Excel import with row-error preview (`FR-SET-10`) |
| **Orders** | `GET/POST /api/orders`, `POST /api/orders/feasibility`, `POST /api/orders/import`, `GET/PATCH /api/orders/[id]`, `POST /api/orders/[id]/site-status`, `POST /api/orders/[id]/cancel`, `POST /api/orders/[id]/short-close` | Feasibility preview, load plan, Build RMC Excel/CSV import, site ready/hold |
| **Batching & Loads** | `GET /api/batch-queue`, `POST /api/loads/[id]/assign`, `POST /api/loads/[id]/batch`, `POST /api/loads/[id]/stage`, `POST /api/loads/[id]/epod`, `GET /api/loads/[id]/diversion-candidates`, `POST /api/loads/[id]/divert`, `POST /api/loads/[id]/retarder`, `POST /api/loads/[id]/reject`, `POST /api/loads/[id]/expire-outcome` | Batch queue, override batching, stage taps, e-POD, diversion, retarder, rejection |
| **Tracking & Offline** | `POST /api/tracking/location`, `POST /api/sync/batch` | 60s GPS ingestion + geofence evaluation; ordered idempotent offline action sync |
| **Dispatch & Reports** | `GET /api/dispatch/board`, `GET /api/reports/daily`, `GET /api/reports/trends`, `GET /api/exports/loads` (`.xlsx`), `GET /api/exports/stock` (`.xlsx`) | Live board (4s poll + reconciler), daily/trend KPIs, Build RMC Excel exports |
| **Stock** | `GET /api/stock`, `GET /api/stock/movements`, `POST /api/stock/opening`, `POST /api/stock/receipts`, `POST /api/stock/counts`, `PATCH /api/stock/counts/[id]`, `POST /api/stock/counts/[id]/approve` | Stock dashboard, receipts, stock counts & approval |
| **Public Customer Links** | `GET/POST /api/public/site-ready/[token]`, `GET /api/public/track/[token]` | `P1` Site Ready/Hold & `P2` Live Map + ETA + Delivery OTP |
| **Reconciler / Demo Sim** | `POST /api/cron/tick`, `POST /api/demo/simulate` (move truck along route, fast-forward load age, reset demo data) | Unattended 60s ticker + 5-minute interactive client demo controls |

---

## 7. Screen Architecture & UI/UX Plan

### 7.1 Shared UI Standards (`Section 14`)
- **Unified Age Colour Tokens:** `GREEN` (`#16A34A`), `AMBER` (`#D97706`), `RED` (`#DC2626`), `EXPIRED` (`#7F1D1D` dark red with pulse). Always paired with numeric minutes (`42m / 78m left`).
- **List Standard:** Search, Plant filter, Date filter, and clear empty state on every table/list.
- **Confirmation Modals:** Required with mandatory reason for overrides, rejections, cancellations, short-closures, and deactivations.
- **Mobile Field Ergonomics (`/m/*`):** Minimum 48px touch targets, bottom tab bar, large single-tap stage buttons, live persistent **"All synced" / "N actions waiting"** badge, and instant EN/TE/HI toggle.

### 7.2 Screen Inventory Mapping
- **Web (`W1–W13`):**
  - `W1` Login | `W2` Live Dispatch Board (KPI strip, At-Risk priority rail with Divert/Retarder/Reject buttons, Leaflet map with plant/sites/age-coloured trucks, today's orders grid) | `W3` Orders List, Create Form with Map Picker + Live Feasibility + Load Plan Preview + Build RMC Excel Import | `W4` Order Detail (Live Timeline, Load cards, Truck/Driver assignment, Site Ready/Hold) | `W5` Plant Tablet Batch Queue (large typography, countdown to batch, sound alerts, Batched confirmation modal) | `W6` Divert Dialog | `W7` Reject Dialog (live INR cost preview) | `W8` Stock Overview | `W9` Stock Count | `W10` Daily Report & 30-Day Trends vs Baseline (Recharts) | `W11` Excel Exports | `W12` Master Data (with Leaflet geofence circle preview & Mix Design approval workflow) | `W13` Settings, Notification Rules & Delivery Log.
- **Mobile PWA (`M1–M10`):**
  - `M1` Login | `M2` Driver Home | `M3` Driver Active Trip (giant colour-coded countdown, Google Maps Navigate deep link, auto+manual stage buttons, diversion banner) | `M4` e-POD Capture (OTP / Canvas Signature + Camera Photo + Slump) | `M5` Field Officer Home | `M6` Site Status (3 checkboxes / Hold reason) | `M7` Order Live View | `M8` Alerts Inbox | `M9` Plant Manager Mobile Dashboard | `M10` Material Receipt.
- **Customer Public Pages (`P1–P2`):**
  - `P1` Site Ready/Hold Confirmation | `P2` Live Truck Map (30s refresh, ETA, age badge, Delivery OTP revealed on arrival).

---

## 8. Offline-First Mobile PWA & Sync Protocol (`FR-TRP-10/11`, `AC-28`)

1. **Client Storage (IndexedDB via `idb`):**
   - Caches active trip/order payload so `M2–M7` render and the concrete-age countdown keeps ticking from `batchTime` with zero network.
   - Outgoing mutations (`STAGE_TAP`, `SITE_STATUS`, `EPOD`, `REJECT`) are appended to `offline_queue` with `{ clientEventId: uuid(), actionType, payload, clientOccurredAt, createdAt }`.
2. **Automatic Ordered Flush:**
   - Listening to `window.addEventListener('online')` and a 15-second retry loop, the client sends queued actions sequentially to `POST /api/sync/batch`.
   - Server deduplicates via unique `clientEventId` (`Sec 17`: same action sent twice recorded once).
3. **Conflict Handling (`FR-TRP-11`):**
   - If server state diverged while offline (e.g., load was diverted or rejected), `POST /api/sync/batch` returns `{ status: 'CONFLICT', currentLoadState, explanation }`.
   - The app **never silently discards** the action; it surfaces a clear conflict card showing what happened on the server and lets the user acknowledge and refresh to the new state.

---

## 9. Interactive Demo Mode & Client Walkthrough (Vercel)

To make the Vercel deployment immediately compelling for stakeholder demos without needing 4 physical trucks or paid SMS/WhatsApp accounts:

1. **Pre-Seeded Demo Environment (`prisma/seed.ts`):**
   - **Company A ("Deccan ReadyMix Pvt Ltd", IST):** 1 Pilot Plant (`HYD-01`, Hyderabad coordinates), 4 × 7 m³ Transit Mixers (`TS09UA1001..1004`), 1 Boom Pump (`TS09P001`), 3 Grades (`M20`, `M25`, `M30`) with approved Mix Designs, opening material stock (Cement, Sand, 20mm/12mm Aggregate, Admixture), 3 Customers, 5 Sites (`S1`–`S5` with realistic Hyderabad map pins & travel times), and users for all 9 roles.
   - **Company B ("Apex Concrete Ltd"):** Separate seeded tenant with its own plant/orders to demonstrate `AC-29` multi-tenant isolation.
2. **Floating "Demo Control Drawer" (visible when `NEXT_PUBLIC_DEMO_MODE=true`):**
   - **Instant Role Switcher:** 1-click switch between Dispatcher, Batching Operator, Driver, Field Officer, Plant Manager, QC, Plant Stores, Admin, MD, or Company B.
   - **Customer Link Opener:** Direct buttons to open `P1` (Site Ready) and `P2` (Track Truck) in a new tab for any active order.
   - **GPS & Trip Simulator:** Step a batched truck through *Leave Plant → Mid-route → Traffic Delay (triggers At-Risk) → Enter Site → Back at Plant* using real geofence coordinates.
   - **Time / Age Fast-Forward:** Shift a load's `batchTime` back by +30/+90/+105/+120 min to demonstrate live Amber → Red → Expired alerts and SMS fallback on demand.
   - **Simulated Messaging Outbox:** View generated WhatsApp, SMS, Push, and Email notifications in EN / TE / HI in real time.
   - **One-Click "Reset Demo Data":** Restores the clean Section 16.1 starting state before each client presentation.

---

## 10. Verification & Acceptance Test Plan

| Coverage Area | Verification Method | FRD Mapping |
|---|---|---|
| **Domain Rules & Math** | Vitest unit tests covering feasibility, load plan, recommended batch time, shelf-life inheritance/validation, at-risk prediction, diversion ranking, rejection costing, stock deduction & shortage dedup | `AC-01`..`AC-25` |
| **RBAC & Multi-Tenancy** | API integration tests verifying Company A cannot read/export Company B data and Driver cannot access Dispatch Board or Divert | `AC-29`, `AC-30` |
| **Notifications & Escalations** | Unit + integration tests for 60s SMS fallback, quiet hours bypass, 2-level site-ready escalation, and cancellation on Ready | `AC-26`, `AC-27` |
| **Offline Queue & Edge Cases** | Automated tests for offline ordered sync, duplicate `clientEventId` idempotency, conflict banner, clock skew > 10m, nearby site arrival guard, partial delivery | `AC-28`, Sec 17 (all 14 cases) |
| **End-to-End Demo Flow** | Playwright E2E test executing the exact **Section 16.1** scenario (60 m³ M25 at S1 → 9 loads → Site Ready → Batch → Geofence Transit → e-POD OTP → Hold during Load 4 → Divert to S2 → Replacement Load → Completed → Daily Report shows 10 loads: 9 delivered, 1 diverted, exact stock deduction) | Sec 16.1 |

---

## 11. Phased Implementation Plan (Zero to Live Vercel Demo)

| Milestone | Scope | Deliverable |
|---|---|---|
| **M1: Foundation & Master Data** | Next.js 15 + Prisma + Neon setup, Multi-tenant auth (Mobile+OTP + Demo switcher), RBAC, Audit Trail, Settings (`W13`), Master Data (`W12`) + Excel Import, Seed script | Deployed Vercel skeleton with login, master data & settings |
| **M2: Scheduling, Gate & Batching** | Feasibility & Load Plan engines, Orders (`W3`/`W4`) + Build RMC Import, Site Ready/Hold (`M6`/`P1`), Plant Batch Queue (`W5`) with audio alerts & atomic stock deduction | Full order-to-batch flow live on Vercel |
| **M3: Tracking, Shelf-Life & Stock** | Geofence ingestion, Driver & FO PWA (`M2–M7`) with IndexedDB offline queue, Live Dispatch Board (`W2`) with Leaflet map, At-Risk + Divert (`W6`) + Retarder + Reject (`W7`), Customer Track (`P2`), Material Stock & Counts (`W8`/`W9`/`M10`) | Complete operational lifecycle + stock ledger |
| **M4: Notifications, Reports & Demo Polish** | 18-event Notification Engine (EN/TE/HI) + SMS fallback + Escalations, Daily Report & Trends (`W10`), Build RMC Excel Exports (`W11`), Demo Control Drawer, `AC-01`..`AC-30` & Sec 16.1 E2E verification | Client-ready Vercel demo URL + full test suite |

---

## 12. Open Client Decisions (From FRD Section 18.3 — Non-Blocking for Demo)
All six open items have sensible configurable defaults for the Vercel demo and can be updated on screen in `W12`/`W13` before pilot go-live:
1. Per-grade/plant/season shelf-life overrides (default 120/90/105, configurable per company/plant/grade).
2. Site-ready confirmation authority (currently enabled for Field Officer, Dispatcher, and Customer Site Contact via `P1`).
3. Exact Build RMC Excel/CSV column headers (demo ships with a standard mapping + downloadable template).
4. Chargeable waiting time & free waiting threshold (default 15 min, configurable).
5. Pilot plant mix designs, opening stock, grade material costs, and trip cost (demo seeded with realistic Hyderabad INR figures).
6. Trend report baseline values (configurable in `W13`).
