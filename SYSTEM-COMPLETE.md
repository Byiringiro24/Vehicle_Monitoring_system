# ARTIC VMS — System Complete Reference

> **ARTIC Vehicle Management System** — Full-stack fleet & finance SaaS  
> Built by ARTIC Labs · Deployed in Rwanda · December 2026

---

## Table of Contents

1. [System Overview](#1-system-overview)
2. [Tech Stack](#2-tech-stack)
3. [Running Locally](#3-running-locally)
4. [Architecture](#4-architecture)
5. [Database Schema Summary](#5-database-schema-summary)
6. [Backend API Routes](#6-backend-api-routes)
7. [Frontend Pages & Roles](#7-frontend-pages--roles)
8. [13 User Roles](#8-13-user-roles)
9. [AI System (ARTIC AI)](#9-ai-system-artic-ai)
10. [Document Export Engine](#10-document-export-engine)
11. [GPS & Telemetry](#11-gps--telemetry)
12. [Contracts System](#12-contracts-system)
13. [Financial System](#13-financial-system)
14. [Git & Deployment](#14-git--deployment)

---

## 1. System Overview

ARTIC VMS is a multi-tenant fleet and business management platform designed for transport companies in Rwanda and across Africa. It manages:

| Domain | Coverage |
|--------|----------|
| 🚗 Vehicles | Full lifecycle: acquisition → GPS tracking → maintenance → disposal |
| 👤 Drivers | Hiring, contracts (AMASEZERANO), daily payments, debt tracking |
| 💰 Finance | Daily collections (AUTOEARN), monthly grid (FABU), P&L, expenses |
| 📋 Contracts | Driver (VERSEMENT/SALARY), investor agreement, customer rental |
| 📡 GPS/Telemetry | Real-time tracking, geofencing, speed alerts, route history |
| 🤖 AI Assistant | 5-language fleet & general knowledge assistant, document generation |
| 🔐 Access Control | 13 roles with strict page/data isolation per organisation |

**Languages supported:** English, Kinyarwanda, Français, Kiswahili, Arabic

---

## 2. Tech Stack

### Backend
| Layer | Technology |
|-------|-----------|
| Runtime | Node.js 20 + TypeScript |
| Framework | Express.js |
| ORM | Prisma 5 |
| Database | PostgreSQL 15 |
| Auth | JWT (access + refresh tokens) |
| GPS | MQTT broker + WebSocket |
| Cache | Redis (optional) |
| File storage | Local `uploads/` directory |
| AI — Tier 1 | Ollama (local LLM, llama3.2:3b) |
| AI — Tier 2 | Anthropic Claude (cloud, optional) |
| AI — Tier 3 | Built-in rule engine (always available) |
| Excel | ExcelJS (branded XLSX exports) |
| Word | docx library (branded DOCX contracts) |

### Frontend
| Layer | Technology |
|-------|-----------|
| Framework | Next.js 14 (App Router) |
| UI | Tailwind CSS + shadcn/ui |
| State | Zustand (auth + UI stores) |
| Data fetching | Axios (apiClient with auto-refresh) |
| Maps | Leaflet.js |
| Charts | Recharts |

---

## 3. Running Locally

### Prerequisites
- Node.js 20+
- PostgreSQL 15
- (Optional) Redis, Ollama

### Setup

```bash
# Clone
git clone https://github.com/Byiringiro24/Vehicle_Monitoring_system
cd "New folder (2)"

# Backend
cd backend
cp .env.example .env        # fill in DATABASE_URL, JWT_SECRET, etc.
npm install
npx prisma migrate deploy   # apply all migrations
npx prisma generate         # regenerate client
npm run dev                 # starts on port 4000

# Frontend (new terminal)
cd frontend
npm install
npm run dev                 # starts on port 3000
```

### Environment Variables (backend/.env)
```
DATABASE_URL=postgresql://artic_user:Artic$2026@localhost:5432/fleet_management
JWT_SECRET=your_jwt_secret_here
JWT_REFRESH_SECRET=your_refresh_secret_here
PORT=4000
CORS_ORIGIN=http://localhost:3000

# Optional
ANTHROPIC_API_KEY=sk-ant-...        # enables Claude AI tier
OLLAMA_HOST=http://127.0.0.1:11434  # Ollama local LLM
OLLAMA_MODEL=llama3.2:3b
REDIS_URL=redis://localhost:6379
```

---

## 4. Architecture

```
┌─────────────────────────────────────────┐
│           Next.js Frontend              │
│  App Router · Tailwind · Zustand        │
│  13 role-gated page groups              │
└──────────────┬──────────────────────────┘
               │ HTTP (Axios + JWT)
               │ WebSocket (GPS live)
┌──────────────▼──────────────────────────┐
│          Express.js Backend             │
│  REST API · Prisma ORM · JWT Auth       │
│  MQTT gateway · AI pipeline             │
└──────┬──────────────┬────────────────── ┘
       │              │
┌──────▼──────┐  ┌────▼──────────────────┐
│ PostgreSQL  │  │ ARTIC AI Pipeline     │
│  Prisma     │  │  Ollama → Claude →    │
│  Multi-org  │  │  Built-in engine      │
└─────────────┘  └───────────────────────┘
```

**Multi-tenancy:** Every database row is scoped to `organizationId`. No cross-org data leaks at the ORM level.

---

## 5. Database Schema Summary

### Core models

| Model | Description |
|-------|-------------|
| `Organization` | Tenant root. All data isolated by orgId |
| `User` | Auth entity. Roles: 13 possible values |
| `Vehicle` | Full vehicle lifecycle, GPS, documents |
| `Driver` | Regular (car) driver profile |
| `MotoDriver` | Motorcycle driver — VERSEMENT/SALARY contracts |
| `Fleet` | Named group of vehicles, assigned to Fleet Manager |
| `CashFlow` | Income entries |
| `VehicleExpense` | Expense entries (FUEL, MAINTENANCE, FINE, OTHER) |
| `DailyPayment` | Moto driver daily/weekly/monthly payment record |
| `Alert` | System alerts (speed, geofence, maintenance due) |
| `Document` | Compliance docs (insurance, TML, licence) |
| `GpsDevice` | Tracker device metadata |
| `Telemetry` | GPS coordinates + speed + heading stream |

### AI models (added December 2026)

| Model | Description |
|-------|-------------|
| `AiConversation` | 7-day rolling conversation sessions |
| `AiMessage` | Individual chat messages per conversation |
| `AiGeneratedDocument` | Documents generated by AI (Excel, DOCX) |

### Key migration files
```
prisma/migrations/
  20260701153751_init/
  20260701172739_add_vehicle_types_financial/
  20260701182331_full_financial_schema/
  20260701224615_server_full_schema/
  20260705120000_geofence_vehicle_ids/
  20260708_add_sim_number/
  20260709_data_plan_tracking/
  20261208_ai_conversations_docs/        ← AI history + document library
```

---

## 6. Backend API Routes

Base URL: `http://localhost:4000/api/v1`

### Auth
| Method | Path | Description |
|--------|------|-------------|
| POST | `/auth/register` | Register organisation |
| POST | `/auth/login` | Login (email/phone + password) |
| POST | `/auth/refresh` | Refresh access token |
| GET | `/auth/me` | Current user profile |
| POST | `/auth/logout` | Revoke refresh token |
| POST | `/auth/change-password` | Change password |

### Vehicles
| Method | Path | Description |
|--------|------|-------------|
| GET | `/vehicles` | List org vehicles |
| POST | `/vehicles` | Add vehicle |
| PUT | `/vehicles/:id` | Update vehicle |
| DELETE | `/vehicles/:id` | Delete vehicle |
| PATCH | `/vehicles/:id/lock` | Engine lock/unlock |
| POST | `/vehicles/:id/gps-ping` | Force GPS ping |
| GET | `/vehicles/:id/gps-history` | Route history |

### Drivers
| Method | Path | Description |
|--------|------|-------------|
| GET/POST | `/drivers` | List / add drivers |
| GET/PUT/DELETE | `/drivers/:id` | Driver CRUD |

### Fleet
| Method | Path | Description |
|--------|------|-------------|
| GET/POST | `/fleet` | List / create fleets |
| GET/PUT | `/fleet/:id` | Fleet management |
| POST | `/fleet/:id/assign-vehicles` | Bulk assign |

### Finance
| Method | Path | Description |
|--------|------|-------------|
| GET | `/financial/summary` | P&L summary |
| POST | `/financial/cashflow` | Add income entry |
| POST | `/financial/expenses` | Add expense |

### Reports
| Method | Path | Description |
|--------|------|-------------|
| GET | `/report/daily-collection` | AUTOEARN by date |
| GET | `/report/vehicle-profitability` | FABU grid |
| GET | `/report/income-statement` | P&L statement |
| GET | `/report/*/excel` | Excel download variants |

### AI
| Method | Path | Description |
|--------|------|-------------|
| GET | `/ai/status` | AI engine availability |
| POST | `/ai/chat` | Natural language query |
| POST | `/ai/execute` | Confirm AI action |
| POST | `/ai/document/review` | Upload for AI review |
| POST | `/ai/generate-document` | Generate document from AI |
| POST | `/ai/feedback` | Submit 👍👎⚠️ feedback |
| GET | `/ai/conversations` | List past conversations |
| GET | `/ai/conversations/:id/messages` | Load conversation |
| DELETE | `/ai/conversations/:id` | Delete conversation |
| PATCH | `/ai/conversations/:id/title` | Rename conversation |
| GET | `/ai/documents` | List AI-generated documents |
| GET | `/ai/documents/:id/download` | Download document |
| DELETE | `/ai/documents/:id` | Delete document |

---

## 7. Frontend Pages & Roles

### Page groups (role-gated)

| Path | Access |
|------|--------|
| `/dashboard` | All roles |
| `/vehicles` | ADMIN, FLEET_MANAGER, MECHANIC, COMPLIANCE_OFFICER, RENTAL_MANAGER, SALES_AGENT, AUDITOR |
| `/drivers` | ADMIN, FLEET_MANAGER, HR_MANAGER, FINANCE_MANAGER, AUDITOR |
| `/fleet` | ADMIN, FLEET_MANAGER |
| `/finance` | ADMIN, FINANCE_MANAGER, AUDITOR |
| `/vehicle-report` | ADMIN, FLEET_MANAGER, FINANCE_MANAGER, AUDITOR |
| `/reports` | ADMIN, FINANCE_MANAGER, AUDITOR |
| `/contracts` | ADMIN, HR_MANAGER |
| `/alerts` | ADMIN, FLEET_MANAGER, COMPLIANCE_OFFICER |
| `/geofence` | ADMIN, FLEET_MANAGER, COMPLIANCE_OFFICER |
| `/telemetry` | ADMIN, FLEET_MANAGER |
| `/users` | ADMIN |
| `/organization` | ADMIN |
| `/ai-documents` | ADMIN, FINANCE_MANAGER, FLEET_MANAGER, AUDITOR |
| `/platform` | SUPER_ADMIN, PLATFORM_SUPPORT |
| `/approvals` | ADMIN, HR_MANAGER |
| `/invoices` | ADMIN, FINANCE_MANAGER, SALES_AGENT |
| `/seller` | ADMIN, SALES_AGENT, RENTAL_MANAGER |

### Navigation structure

The sidebar is built from `frontend/src/lib/navigation.ts`. Sections:
- **Operations**: Dashboard, Vehicles, Drivers, Fleet Management
- **Finance**: Finance, Vehicle Report, Reports, Invoices
- **Business**: Contracts, Approvals, Seller/Rental
- **Safety**: Alerts, Geofence, Telemetry
- **Support**: AI Documents, Team, Settings
- **Platform** (SUPER_ADMIN only): Platform, System Logs

---

## 8. 13 User Roles

| Role | Key Access |
|------|-----------|
| `SUPER_ADMIN` | Platform-only. No company data. |
| `PLATFORM_SUPPORT` | Cross-org diagnostics. No company data. |
| `ADMIN` | Full access to their organisation. |
| `FLEET_MANAGER` | Vehicles, drivers, fleets, alerts, documents. |
| `FINANCE_MANAGER` | Finance, reports, vehicle report. |
| `HR_MANAGER` | Drivers, contracts, documents. |
| `MECHANIC` | Vehicles (maintenance), documents. |
| `COMPLIANCE_OFFICER` | Vehicles, documents, alerts, compliance. |
| `RENTAL_MANAGER` | Vehicles, rental agreements, customers. |
| `SALES_AGENT` | Vehicle availability, customers, quotations. |
| `AUDITOR` | Read-only: vehicles, drivers, finance, documents. |
| `DRIVER` | Own vehicle, own payments, own contract only. |
| `VIEWER` | Own vehicles only (investor/owner view). |

A user can hold **multiple roles** (`user.roles: string[]`). The active role is selected via the role switcher in the header. The sidebar and API access adapt to `activeRole`.

---

## 9. AI System (ARTIC AI)

### Three-tier fallback
```
Request → Ollama (local LLM) → Anthropic Claude → Built-in Engine
         (medium/high mode)    (high mode only)    (always available)
```

### Routing categories
| Route | When used | Engine |
|-------|-----------|--------|
| `FLEET_DATA` | Vehicle/driver/finance queries with specific data needs | Built-in with live DB context |
| `BUSINESS_AI` | Analysis, planning, comparisons, forecasts | LLM + DB context |
| `GENERAL_AI` | General knowledge, math, writing, any topic | LLM or generalFallback |

### AI features
- **5 languages**: EN, RW, FR, SW, AR — auto-detected from text
- **3 modes**: Simple (built-in only) / Medium (Ollama) / High (all tiers)
- **Conversation history**: 7-day rolling, persisted to PostgreSQL
- **Document generation from chat**: "generate AUTOEARN report" → real XLSX download
- **File attachment**: upload PDF/Word/Excel for AI review
- **Feedback system**: 👍👎⚠️ per message
- **Draggable widget**: move the chat panel anywhere on screen
- **Role-scoped data**: SUPER_ADMIN gets platform stats only; DRIVER gets own data only

### Supported document types (from AI)
| Type | File | Description |
|------|------|-------------|
| `daily-collection` | AUTOEARN-{date}.xlsx | Daily payment collection |
| `vehicle-profitability` | FABU-{from}-{to}.xlsx | Monthly profitability grid |
| `income-statement` | income-statement-{date}.xlsx | P&L statement |
| `driver-contract` | AMASEZERANO-{id}.docx | Driver contract |
| `investor-agreement` | investor-agreement-{plate}.docx | Investor agreement |

### Key service files
```
backend/src/services/
  aiProvider.service.ts      — Ollama / Claude / built-in engine
  aritcAi.service.ts         — routing, context building, main pipeline
  aiConversation.service.ts  — conversation history DB service
  spellCorrection.service.ts — 200+ typo corrections in 5 languages
  conversationMemory.service.ts — in-session context (last 5 turns)

frontend/src/components/
  ArcticAiAssistant.tsx      — floating chat widget with history panel

frontend/src/app/(dashboard)/
  ai-documents/page.tsx      — document library page
```

---

## 10. Document Export Engine

All exports use **ExcelJS** (XLSX) or **docx** (Word). The old `xlsx` library is fully replaced.

### Excel exports
Every branded Excel file includes:
- **Cover sheet**: org logo, company name, report title, date range, generated timestamp
- **Data sheet**: formatted columns, frozen header row, A4 print setup (landscape)
- Colour-coded status cells, number formatting with commas, date formatting in Africa/Kigali timezone

| Report | Generator function | File |
|--------|-------------------|------|
| AUTOEARN daily | `generateDailyCollectionExcel()` | `reportExport.service.ts` |
| FABU monthly | `generateVehicleProfitabilityExcel()` | same |
| Income statement | `generateIncomeStatementExcel()` | same |
| Vehicle report | `generateVehicleReportExcel()` | same |

### Word (DOCX) exports
| Document | Generator |
|----------|-----------|
| Driver contract (AMASEZERANO) | `generateAmasezeranoDocx()` |
| Investor agreement | `generateInvestorAgreementDocx()` |

**Logo in documents**: `getOrgBranding()` reads `uploads/logos/org-{id}-logo.*` from disk with 4-step fallback (file system → DB URL → default text → no logo).

---

## 11. GPS & Telemetry

### Device flow
1. GPS device sends MQTT message to topic `gps/{token}`
2. Backend MQTT subscriber validates token against `GpsDevice` table
3. Coordinates stored in `Telemetry` table
4. WebSocket pushes live update to frontend map
5. Alert engine checks for geofence violations, speeding, engine off

### GPS management
- `Vehicles → vehicle detail → GPS Ping` — force a data request from the device
- `Devices → SIM Status` — monitor SIM card data plan
- `Data Plan Tracking` — data usage per SIM

---

## 12. Contracts System

### Driver contracts (AMASEZERANO)
Two types:
- **VERSEMENT**: Driver pays fixed daily/weekly/monthly amount to company
- **SALARY**: Driver employed, receives monthly salary

Fields: `MotoDriverContractType`, `versementFrequency`, `versementAmount`, `salaryAmount`, `salaryPayDay`

Generated as branded `.docx` with Kinyarwanda legal text.

### Investor agreements
Covers vehicle owners who provide motorcycles and share revenue.

Fields: investor name/ID/phone, vehicle plate/model, agreed collection amount, management fee %, start date.

Generated as branded `.docx`.

### Where contracts live
- `backend/src/routes/contracts.routes.ts`
- `frontend/src/app/(dashboard)/contracts/`
- Contract generation: `backend/src/services/reportExport.service.ts`

---

## 13. Financial System

### Revenue tracking (CashFlow)
```prisma
model CashFlow {
  amount        Float
  description   String
  date          DateTime
  category      CashFlowCategory  // DAILY_COLLECTION, RENTAL_INCOME, etc.
  vehicleId     String?
  organizationId String
}
```

### Expense tracking (VehicleExpense)
```prisma
model VehicleExpense {
  amount        Float
  category      ExpenseCategory   // FUEL, MAINTENANCE, FINE, OTHER
  date          DateTime
  vehicleId     String
  organizationId String
}
```

### Key financial reports
| Report | Description |
|--------|-------------|
| AUTOEARN | Daily collection per moto driver |
| FABU | Monthly grid: each vehicle × each day |
| Income Statement | P&L: revenue − expenses = net |
| Expense Breakdown | By category and vehicle |

### Currency
Default: `RWF` (Rwandan Franc). Configurable per organisation. Stored in `Organization.currency`.

---

## 14. Git & Deployment

### Repository
```
https://github.com/Byiringiro24/Vehicle_Monitoring_system
```

### Key commits (chronological)
| Hash | Description |
|------|-------------|
| (various) | Initial schema, auth, vehicles, drivers |
| 147cd98 | Dark mode + professional ExcelJS exports + AI knowledge |
| cb1d64c | Date formatting, A4 print setup, freeze panes |
| 278f53b | Logo fix, branded P&L Excel, AI fallback improvements |
| (current) | AI history, document library, general knowledge expansion, ARTIC VMS system training |

### Docker
```bash
# Backend
cd backend
docker build -t artic-vms-backend .
docker run -p 4000:4000 --env-file .env artic-vms-backend

# Frontend
cd frontend
docker build -t artic-vms-frontend .
docker run -p 3000:3000 artic-vms-frontend
```

### Production checklist
- [ ] Set strong `JWT_SECRET` and `JWT_REFRESH_SECRET`
- [ ] Set `DATABASE_URL` to production PostgreSQL
- [ ] Set `CORS_ORIGIN` to production frontend URL
- [ ] Run `npx prisma migrate deploy` before first start
- [ ] Configure reverse proxy (nginx) with HTTPS
- [ ] Set up automated PostgreSQL backups
- [ ] Configure log rotation for `backend/logs/`

---

## Appendix: File Structure

```
New folder (2)/
├── backend/
│   ├── src/
│   │   ├── app.ts
│   │   ├── index.ts
│   │   ├── config/           database.ts, jwt.ts, redis.ts
│   │   ├── controllers/      alert, auth, dashboard, driver, geofence, telemetry, vehicle
│   │   ├── middleware/        auth, errorHandler, notFound, paginate, validate
│   │   ├── routes/            all API routes
│   │   ├── services/          AI, exports, auth, vehicles, drivers, finance...
│   │   └── knowledge/         ARTIC knowledge base
│   ├── prisma/
│   │   ├── schema.prisma
│   │   └── migrations/
│   └── uploads/               logos, ai-docs, attachments
├── frontend/
│   └── src/
│       ├── app/
│       │   ├── (auth)/        login, register
│       │   └── (dashboard)/   all protected pages
│       ├── components/        ArcticAiAssistant, ConversationHistory, etc.
│       ├── lib/               api.ts, navigation.ts, roles.ts
│       └── store/             authStore, uiStore
├── docs/
│   ├── HOW-THE-SYSTEM-WORKS.md
│   ├── DEPLOY-GUIDE.md
│   └── business docs/         AUTOEARN, FABU, AMASEZERANO templates
└── SYSTEM-COMPLETE.md         ← this file
```

---

*ARTIC VMS · Built by ARTIC Labs · Rwanda · 2026*
