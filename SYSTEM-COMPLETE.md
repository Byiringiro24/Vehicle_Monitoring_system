# ARTIC VMS — Complete System Reference
## ARTIC Vehicle Monitoring System · Full Technical & User Guide

> **Repo:** https://github.com/Byiringiro24/Vehicle_Monitoring_system  
> **Local:** http://localhost:3000 (frontend) · http://localhost:4000 (backend API)  
> **Production:** https://articvms.ddnsgeek.com  
> **All passwords:** `Admin1234!`  
> **Latest commit:** b7cfb47

---

## ▶️ HOW TO RUN LOCALLY

### Prerequisites
- Node.js 18+
- PostgreSQL running (`fleet_management` database, user `artic_user`, pass `Artic$2026`)
- Redis (optional — system works without it)

### Terminal 1 — Backend (port 4000)
```powershell
cd "d:\Projectts 2026\SANO IRENE\New folder (2)\backend"
node_modules\.bin\tsx src/index.ts
```

### Terminal 2 — Frontend (port 3000)
```powershell
cd "d:\Projectts 2026\SANO IRENE\New folder (2)\frontend"
node_modules\.bin\next dev --port 3000
```

### Open in browser
- **App:** http://localhost:3000
- **API:** http://localhost:4000
- **API health:** http://localhost:4000/api/v1/health

### Quick login test accounts
| Role | Email | Phone | Password |
|------|-------|-------|----------|
| SUPER_ADMIN | admin@artic.io | 0787585826 | Admin1234! |
| ADMIN | byiringirofabrice6@gmail.com | 0797585826 | Admin1234! |
| FLEET_MANAGER | — | 0788000001 | Admin1234! |
| FINANCE_MANAGER | — | 0788000002 | Admin1234! |
| DRIVER | — | 0788000006 | Admin1234! |

> All 27 test users use password `Admin1234!`. Full list in `users.md`.

---

```
Frontend (Next.js 14, TypeScript, Tailwind)
        │
        ▼
Backend (Node.js + Express, TypeScript, Prisma)
        │
        ├── PostgreSQL 18 (fleet_management database)
        ├── Redis (session cache, optional)
        └── MQTT (GPS device telemetry, optional)

AI Layer (3-tier automatic fallback)
        1. Ollama local LLM (llama3.2:3b)
        2. Anthropic Claude (if ANTHROPIC_API_KEY set)
        3. Built-in rule engine (always available, no dependency)
```

**Start commands:**
```bash
# Backend (port 4000)
cd backend && node_modules\.bin\tsx src/index.ts

# Frontend (port 3000)
cd frontend && node_modules\.bin\next dev --port 3000
```

---

## 1. System Architecture

### SUPER_ADMIN — Platform only
- **Lives at:** `/platform`
- **Can do:** Approve/reject company registrations, manage subscription plans, enable/disable features per company, view all organisations, audit platform logs
- **Cannot do:** View any company's vehicles, drivers, finance, or operational data
- **Login:** `admin@artic.io` or `fabricebyiringiro67@gmail.com` or phone `0787585826`

### PLATFORM_SUPPORT
- **Lives at:** `/platform/support`
- **Can do:** Handle support tickets only

### ADMIN (Company Admin)
- **Lives at:** `/dashboard`
- **Can do:** Everything within their company — create users, manage all roles, approve contracts, view all vehicles/drivers/finance/reports
- **Login:** `byiringirofabrice6@gmail.com` / phone `0797585826`

### FLEET_MANAGER
- **Lives at:** `/my-fleet`
- **Can do:** Register vehicles (auto-assigned to their fleet), assign drivers, record payments, record garage expenses, add fines, submit contracts for approval, manage dispatch, geofences, maintenance, compliance
- **Login:** `fleet@testing.artic` or `david@testing.artic` (phone `0788001001`)

### FINANCE_MANAGER
- **Lives at:** `/finance`
- **Can do:** Full financial dashboard, expenses, invoices, payouts, approval of requisitions, driver payment records, vehicle report (read), reports
- **Login:** `finance@testing.artic` or `eric@testing.artic` (phone `0788001005`)

### HR_MANAGER
- **Lives at:** `/staff`
- **Can do:** Staff attendance, driver qualifications, compliance documents, HR records
- **Login:** `grace@testing.artic` (phone `0788001002`)

### MECHANIC
- **Lives at:** `/workshop`
- **Can do:** View workshop jobs, maintenance schedules, vehicle list (read), documents (read)
- **Login:** phone only `0788001003`

### COMPLIANCE_OFFICER
- **Lives at:** `/compliance`
- **Can do:** Verify/reject documents, compliance records, alerts (read)
- **Login:** Combined with FLEET_MANAGER on `david@testing.artic`

### RENTAL_MANAGER
- **Lives at:** `/rentals`
- **Can do:** Rental calendar, vehicle handovers, agreements, customers
- **Login:** phone only `0788001004`

### SALES_AGENT
- **Lives at:** `/sales`
- **Can do:** Vehicle listings, customers, agreements, quotations
- **Login:** `eric@testing.artic` (phone `0788001005`) — multi-role with FINANCE_MANAGER

### AUDITOR
- **Lives at:** `/audit-view`
- **Can do:** Read-only audit logs, documents, vehicles, reports
- **Login:** `ruth@testing.artic`

### DRIVER
- **Lives at:** `/rider`
- **Can do:** View assigned vehicle, record remittance payments, view contract, trip history
- **Login:** `kalisa@testing.artic`, `ntwali@testing.artic`, or phone `0789101002` etc.

### VIEWER (Personal account)
- **Lives at:** `/dashboard` → `/owner`
- **Can do:** View own vehicles, bookings, agreements
- **Login:** `alice@testing.artic` (phone `0788001007`)

---

## 3. All Pages & Routes — What Each Button Does

### `/platform` (SUPER_ADMIN only)

| Tab | What it does |
|-----|-------------|
| **Overview** | Total orgs, active plans, revenue stats |
| **Organizations** | List all orgs — click to approve/reject/view details |
| **Plans** | Create/edit subscription plans (Free/Starter/Business/Enterprise) |
| **Features** | Toggle features on/off per organisation |
| **Audit** | Platform-level audit log — who changed what |

**Buttons:**
- `Approve Org` → Sets org status to ACTIVE, assigns plan
- `Reject Org` → Sets status to REJECTED with reason
- `Create Plan` → Opens plan creation form
- `Grant Feature` → Enables a feature key for one org

---

### `/dashboard` (ADMIN + most roles)

Shows live stats: vehicle count, active/idle/offline, alerts, trips, fuel, maintenance.  
Stats are **live queries** — no cache — changes appear immediately.

**Key widgets:**
- Vehicle status breakdown (donut chart)
- Recent alerts list
- Monthly income vs expenses
- 7-day vehicle activity (line chart)

---

### `/vehicles` (ADMIN, FLEET_MANAGER, RENTAL_MANAGER, SALES_AGENT, AUDITOR)

| Button | Action |
|--------|--------|
| **Add Vehicle** | Opens VehicleModal — creates vehicle, auto-assigns to FM's fleet if FM creates it |
| **Edit (pencil)** | Edit vehicle details including status, GPS flag |
| **Delete (trash)** | Deletes vehicle (confirms first) |
| **Lock/Unlock (relay icon)** | Opens plate-confirmation modal → sends MQTT command to GPS device |
| **Eye icon** | Opens vehicle detail page `/vehicles/[id]` |
| **GPS toggle** | `PATCH /vehicles/:id/gps-installed` — marks GPS hardware as installed |

**Filters:** Search by name/plate, filter by status  
**Pagination:** 20 per page

**Vehicle statuses explained:**
- `ACTIVE` = Vehicle is operational (may or may not have GPS)
- `GPS Active` badge = `gpsInstalled: true` — GPS hardware confirmed installed
- These are independent — a vehicle can be ACTIVE without GPS

---

### `/my-fleet` (ADMIN, FLEET_MANAGER)

The Fleet Manager's primary workspace.

| Feature | How it works |
|---------|-------------|
| **Fleet tabs** | Switch between fleets (Admin sees all, FM sees only theirs) |
| **Filter bar** | Filter by status, vehicle type, GPS installed, search name/driver |
| **Assign Driver button** | Opens modal — search drivers, click to assign. System auto-closes previous assignment, creates `DriverAssignment` record |
| **History button** | Shows full driver assignment history for that vehicle — each period, driver details, expenses and fines incurred during that period |
| **Excel export** | Well-designed: navy header, indigo columns, alternating rows, totals |
| **PDF export** | Branded PDF with org logo, indigo headers, page numbers |
| **Print** | Print-optimised layout with signature lines |

**Admin assigns vehicle to fleet manager:**  
`/vehicles` → `Fleets` → Create fleet → Assign manager → Bulk-assign vehicles  
OR: Fleet Manager creates a vehicle → auto-assigned to their fleet

---

### `/vehicle-report` and sub-pages

**All accessible by: ADMIN, FLEET_MANAGER, FINANCE_MANAGER**

| Page | Description |
|------|------------|
| `/vehicle-report` | Dashboard — today's paid/unpaid/active count |
| `/vehicle-report/payments` | Record daily payments for motorcycle/e-moto drivers |
| `/vehicle-report/daily-report` | AUTOEARN printable report — paid, unpaid, garage, fines; Excel + Print |
| `/vehicle-report/garage` | Log garage/repair expenses |
| `/vehicle-report/fines` | Log traffic fines → auto-added to driver's totalDebt |
| `/vehicle-report/reports` | Charts + data: payment trends, collection rate |
| `/vehicle-report/contract` | AMASEZERANO contract generator — select driver, auto-fills details, Kinyarwanda + English, Print + PDF |

**Payment status logic:**
- `PAID` = amount paid ≥ daily rate
- `PARTIAL` = 0 < amount paid < daily rate
- `DEBT` = amount paid = 0
- `OVERDUE` = previous day unpaid

---

### `/drivers` (ADMIN, FLEET_MANAGER)

| Button | Action |
|--------|--------|
| **Add Driver** | Multi-step modal — personal info, license class (multi-select), upload license photo |
| **Assign Vehicle** | Dropdown of real vehicles, records `DriverAssignment` with start date |
| **Deactivate** | Sets `driver.status = INACTIVE` and `user.isActive = false` |
| **View** | Opens driver detail with assignments history |

---

### `/finance` (ADMIN, FINANCE_MANAGER)

Tabs: Dashboard | P&L | Cash Flow | Vehicle Profitability | Driver Payments | Payroll | Owner Payouts

**Shared data:** Every payment, expense, and income record is scoped by `organizationId` — all finance users in the same company see identical numbers in real-time.

---

### `/reports` (ADMIN, FLEET_MANAGER, FINANCE_MANAGER, AUDITOR)

Tabs: Summary | Fleet | Vehicles | Drivers | Financial | Daily Payments

| Export button | Output |
|--------------|--------|
| **Excel** | Uses `exportUtils.ts` — styled: navy/indigo headers, alternating rows, RWF currency format, totals row |
| **PDF** | jsPDF + autoTable — branded header with org logo, page numbers |
| **CSV** | Raw data export |

---

### `/users` (SUPER_ADMIN — SA-level users only; ADMIN — company team)

**As SUPER_ADMIN:** Manage SA accounts, approve org admins  
**As ADMIN:**
- Create team members: name + phone or email + password + role(s)
- Multi-role supported — user gets role picker on login
- Enable/disable users (disabled = cannot log in)
- Reset password for any user

**How users log in:**
- By email: `email@domain.com` + password
- By phone: `0788001003` + password (phone-only accounts have placeholder emails)
- Multi-role: role picker screen after login; switch via TopBar dropdown

---

### `/compliance` (ADMIN, FLEET_MANAGER, COMPLIANCE_OFFICER)

**Verify** or **Reject** documents.  
Document categories: Insurance, Road Tax, Inspection, License, Registration, etc.  
Expiring documents (< 30 days) flagged automatically.

---

### `/documents` (ADMIN, FLEET_MANAGER, FINANCE_MANAGER, COMPLIANCE_OFFICER, AUDITOR, HR_MANAGER)

Upload, view, verify, reject documents.  
Linked to: Vehicle, Driver, User, Organisation, Customer, Supplier  
Supports: PDF, images, any file type

---

### `/audit-view` (ADMIN, AUDITOR)

Read-only audit log. Records every significant action with:
- Who (userId, role)
- What (action name, target type/ID)
- When (timestamp)
- IP address
- Before/after data snapshot

---

### `/approvals` (ADMIN, FINANCE_MANAGER)

Pending requisitions (expense reimbursements, advances, driver advances).  
`Approve` → status = APPROVED; `Reject` → requires reason.

---

## 4. Contract Approval Workflow

```
FLEET_MANAGER submits contract
  ↓ PATCH /moto/drivers/:id/contract/submit
  (sets contractStatus = PENDING, records dailyRate)
        ↓
ADMIN reviews pending contracts at /approvals
  ↓ PATCH /moto/drivers/:id/contract/approve
  (sets contractStatus = APPROVED, rate locked in)
        ↓
Daily payments use the APPROVED rate for debt calculation
```

---

## 5. ARTIC AI — How It Works

### Three-tier engine (fully automatic, no user setup needed)

```
User types question (any language)
        ↓
Backend /api/v1/ai/chat
        ↓
Tier 1: Try Ollama (local LLM) ─── if available → LLM response
        ↓ (if Ollama offline)
Tier 2: Try Anthropic Claude ────── if key set → Claude response
        ↓ (if no key)
Tier 3: Built-in rule engine ────── always works → precise answer from DB
```

### Language auto-detection (no picker needed)

The backend `detectAiLanguage()` function detects from text patterns:
- Arabic characters → `ar`
- Kinyarwanda keywords (muraho, imodoka, umushoferi...) → `rw`
- Swahili keywords (habari, magari, dereva...) → `sw`
- French keywords (bonjour, véhicule, chauffeur...) → `fr`
- Default → `en`

### Intent classification (12 intents, priority-ordered)

| Intent | Example question | Trigger |
|--------|-----------------|---------|
| `driver_debt` | "which drivers have debt?" | debt/imyenda + driver |
| `gps_status` | "which one have gps?" | gps/tracker keyword |
| `finance_summary` | "show finance summary" | finance/revenue/income |
| `payment_summary` | "today's payments?" | payment + today/daily |
| `maintenance` | "vehicles in maintenance?" | maintenance + vehicle |
| `alerts` | "any active alerts?" | alert/alarm |
| `documents` | "expiring insurance?" | document/expir/insurance |
| `driver_list` | "how many drivers?" | count/list + driver(s) |
| `vehicle_list` | "list all vehicles" | list/show + vehicle(s) |
| `vehicle_status` | "which are active?" | active/offline + vehicle |
| `vehicle_detail` | "RAB 001 A details" | plate number pattern |
| `vehicle_count` | "how many vehicles?" | count + vehicle (last/most general) |

### Role-scoped data

Each user's context is built from their role's allowed data:
- `SUPER_ADMIN/ADMIN` → vehicles + drivers + finance + moto + alerts + documents + users + reports
- `FLEET_MANAGER` → vehicles + drivers + moto + alerts + documents
- `FINANCE_MANAGER` → vehicles + finance + moto + reports
- etc.

### AI endpoints

| Endpoint | Method | Body | Returns |
|----------|--------|------|---------|
| `/api/v1/ai/status` | GET | — | `{ available, engine, message }` |
| `/api/v1/ai/chat` | POST | `{ prompt }` | `{ answer, action?, requiresConfirmation }` |
| `/api/v1/ai/execute` | POST | `{ action }` | `{ success, message }` |
| `/api/v1/ai/document/review` | POST | multipart `file` | `{ summary, records }` |

### ARTIC AI widget (bottom-right of every dashboard page)

- Shows engine: `● Ollama (llama3.2:3b)` / `● Claude (cloud)` / `● Built-in engine`
- Suggestions rotate through all 5 languages every minute
- Attach PDF/TXT/CSV for document review
- Action confirmation buttons for destructive actions (e.g. vehicle assignment)

### Training guidelines (from AI training document)

The built-in engine applies these principles:
1. **Never invent data** — all answers come from live database queries
2. **Classify intent before querying** — 12 strict intents prevent wrong answers
3. **Role-scoped context** — user only sees data their role allows
4. **Multi-language support** — same intent, 5 language responses
5. **RAG approach** — real DB data embedded in every LLM prompt as context
6. **Graceful fallback** — always gives an answer (built-in engine as last resort)
7. **Clear suggestions** — unknown intents get helpful examples, not errors

**To improve AI further (from training guidelines):**
- Add `pgvector` to PostgreSQL for semantic document search
- Create evaluation datasets (expected Q→A pairs) in `backend/src/ai-eval/`
- Implement conversation memory (store last 5 turns per user in Redis)
- Add more intents: trip management, customer queries, specific vehicle by plate
- Fine-tune with Ollama using ARTIC-specific training examples

---

## 6. GPS Status — Active vs GPS Active

**Key distinction:**
- `status: ACTIVE` = Vehicle is in operation (assigned, working)
- `gpsInstalled: true` = GPS hardware is physically installed in the vehicle

A vehicle can be ACTIVE without GPS installed.  
A vehicle can have GPS installed but be in MAINTENANCE.

**How it works:**
1. SUPER_ADMIN or ADMIN marks `gpsInstalled = true` on a vehicle
2. Fleet Manager can confirm GPS on vehicles in their fleet
3. The vehicles page shows a 📡 GPS badge when `gpsInstalled = true` OR when a `GpsDevice` record exists
4. MQTT telemetry is separate — it comes from the actual GPS hardware sending data

**Endpoint:** `PATCH /api/v1/vehicles/:id/gps-installed`  
**Body:** `{ gpsInstalled: true }`

---

## 7. Fleet Groups (Fleet Model)

```
Organisation
  └── Fleet (group, has name + color + manager)
        └── Vehicle (fleetId → Fleet)
              └── Driver (currentVehicleId → Vehicle)
```

**Company Admin assigns vehicles to Fleet Manager:**
1. Go to `Vehicles` page → see `Fleets` section (or use AI: "assign RAB 001 A to Jean")
2. `POST /api/v1/fleets/:id/assign-vehicles` with `{ vehicleIds: [...] }`
3. `POST /api/v1/fleets/:id/assign-manager` with `{ managerId: "..." }`

**Fleet Manager registering a vehicle:** Auto-assigned to their fleet.  
**Super Admin bulk assignment:** `POST /api/v1/fleets/:id/assign-vehicles`  
**Move vehicle between fleets:** `POST /api/v1/fleets/:fromId/move-vehicle`

---

## 8. Driver Assignment History

Every time a driver is assigned or reassigned to a vehicle, a `DriverAssignment` record is created with:
- `driverId` + `vehicleId`
- `startDate` (when assigned)
- `endDate` (when removed/reassigned)
- `notes` (who assigned, when)

The `/my-fleet` History button shows the full timeline per vehicle, plus:
- Total expenses during that driver's period
- Total fines during that period
- Expense count

**API:** `GET /api/v1/vehicles/:id/assignment-history`

---

## 9. Excel & PDF Export

### Excel (`exportUtils.ts`)
Every Excel file has:
- Row 1: Organisation name (navy, large)
- Row 2: Report title (white on navy background)
- Row 3: Generated date + subtitle
- Row 5: Column headers (white on indigo-600)
- Data rows: Alternating indigo-50 / white
- Totals row: Blue-100 background, bold navy text
- Currency columns: `RWF #,##0` number format, right-aligned
- Auto column widths based on content

### PDF (`exportUtils.ts`)
Every PDF has:
- Navy header bar with org logo (uploaded logo, falls back to text)
- Org name (white, uppercase) + report title
- Generated timestamp (right-aligned)
- Indigo-600 table headers
- Alternating indigo-50 rows
- Totals row in blue-100
- Page numbers + org name + date in footer

---

## 10. Dark Mode

Three states, controlled by TopBar toggle (cycles: Light → Dark → System):
- **Light**: White background, navy/blue accents
- **Dark**: Deep navy (#08111d) background, blue-tinted cards
- **System**: Detects OS setting automatically (`prefers-color-scheme`)

Default: **System** (detects computer setting on first load)

---

## 11. All API Endpoints

### Authentication
| Method | Path | Description |
|--------|------|-------------|
| POST | `/api/v1/auth/login` | Login by email or phone |
| POST | `/api/v1/auth/register` | Register new company |
| POST | `/api/v1/auth/refresh` | Refresh access token |
| POST | `/api/v1/auth/logout` | Logout + revoke token |
| GET | `/api/v1/auth/me` | Current user profile |
| POST | `/api/v1/auth/change-password` | Change own password |

### Vehicles
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/vehicles` | List (paginated, filtered by org) |
| POST | `/api/v1/vehicles` | Create vehicle |
| PUT | `/api/v1/vehicles/:id` | Update (status, GPS, all fields) |
| DELETE | `/api/v1/vehicles/:id` | Delete |
| PATCH | `/api/v1/vehicles/:id/lock` | Lock/unlock engine relay |
| PATCH | `/api/v1/vehicles/:id/gps-installed` | Mark GPS installed |
| GET | `/api/v1/vehicles/:id/assignment-history` | Driver history with stats |
| POST | `/api/v1/vehicles/:id/gps-ping` | Ping GPS device |

### Fleet Groups
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/fleets` | List fleets (FM sees own only) |
| GET | `/api/v1/fleets/my` | FM's fleets with full vehicle detail |
| POST | `/api/v1/fleets` | Create fleet (Admin/SA) |
| PUT | `/api/v1/fleets/:id` | Update fleet |
| DELETE | `/api/v1/fleets/:id` | Delete fleet |
| POST | `/api/v1/fleets/:id/assign-manager` | Assign fleet manager |
| POST | `/api/v1/fleets/:id/assign-vehicles` | Bulk assign vehicles |
| POST | `/api/v1/fleets/:id/move-vehicle` | Move vehicle to another fleet |
| GET | `/api/v1/fleets/:id/vehicles` | Vehicles in fleet (filtered) |
| PATCH | `/api/v1/fleets/:id/vehicles/:vid/assign-driver` | FM assigns driver |

### Drivers
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/drivers` | List drivers |
| POST | `/api/v1/drivers` | Create driver |
| PATCH | `/api/v1/drivers/:id/assign` | Assign vehicle to driver |

### Motorcycle/Vehicle Report (Moto)
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/moto/drivers` | List moto drivers |
| POST | `/api/v1/moto/drivers` | Create moto driver |
| PUT | `/api/v1/moto/drivers/:id` | Update moto driver |
| POST | `/api/v1/moto/payments` | Record daily payment |
| GET | `/api/v1/moto/payments/today` | Today's summary |
| POST | `/api/v1/moto/garage` | Add garage expense |
| POST | `/api/v1/moto/fines` | Add fine (auto-adds to totalDebt) |
| PATCH | `/api/v1/moto/drivers/:id/contract/submit` | FM submits contract |
| PATCH | `/api/v1/moto/drivers/:id/contract/approve` | Admin approves contract |

### Finance
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/financial/dashboard` | P&L, cash flow, stats |
| GET | `/api/v1/financial/vehicle-profitability` | Per-vehicle income/expenses |
| GET | `/api/v1/financial/cash-flow` | Income + expense records |
| GET | `/api/v1/financial/statement` | P&L statement |

### AI
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/ai/status` | Engine availability |
| POST | `/api/v1/ai/chat` | Chat (auto-detects language) |
| POST | `/api/v1/ai/execute` | Execute confirmed action |
| POST | `/api/v1/ai/document/review` | Upload + analyse document |

### Users
| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/v1/users` | Company users (Admin) |
| POST | `/api/v1/users` | Create user |
| PUT | `/api/v1/users/:id` | Update user (roles, name) |
| PATCH | `/api/v1/users/:id/status` | Enable/disable user |
| POST | `/api/v1/users/:id/reset-password` | Force reset password |

### Documents, Reports, Alerts, Geofences, Maintenance, Telemetry, Audit, Platform
All follow the same pattern: authenticated, org-scoped, role-checked.  
Full list: `app.ts` registers 35+ route groups.

---

## 12. Shared Data Architecture

**Key rule:** Every database query filters by `organizationId`.  
All users in the same company (`b37655d8` = Testing Company) see identical data.

```
User A (FLEET_MANAGER) creates vehicle
  → Vehicle.organizationId = "b37655d8"

User B (FINANCE_MANAGER) queries vehicles
  → WHERE organizationId = "b37655d8"
  → Sees same vehicle immediately (no cache, live query)

User C (AUDITOR) queries
  → Same data, read-only
```

**Verified in smoke test:**
- Fleet Manager changed VW Passat to MAINTENANCE → Finance Manager saw it instantly
- Fleet Manager recorded RWF 6,000 payment → Finance Manager saw `totalCollected: 6000, paidCount: 1`

---

## 13. Users Credential Sheet

> Full list in `users.md`. Summary:

| Role | Login | Password |
|------|-------|----------|
| SUPER_ADMIN | `admin@artic.io` | `Admin1234!` |
| SUPER_ADMIN | `fabricebyiringiro67@gmail.com` / `0787585826` | `Admin1234!` |
| ADMIN | `byiringirofabrice6@gmail.com` / `0797585826` | `Admin1234!` |
| FLEET_MANAGER | `fleet@testing.artic` | `Admin1234!` |
| FLEET_MANAGER+COMPLIANCE | `david@testing.artic` / `0788001001` | `Admin1234!` |
| FLEET_MANAGER+MECHANIC+DRIVER | `0788001006` (phone only) | `Admin1234!` |
| FINANCE_MANAGER | `finance@testing.artic` | `Admin1234!` |
| SALES_AGENT+FINANCE_MANAGER | `eric@testing.artic` / `0788001005` | `Admin1234!` |
| HR_MANAGER+AUDITOR | `grace@testing.artic` / `0788001002` | `Admin1234!` |
| MECHANIC | `0788001003` (phone only) | `Admin1234!` |
| RENTAL_MANAGER | `0788001004` (phone only) | `Admin1234!` |
| AUDITOR | `ruth@testing.artic` | `Admin1234!` |
| DRIVER (×6) | `kalisa@testing.artic`, `ntwali@testing.artic`, etc. | `Admin1234!` |
| VIEWER | `alice@testing.artic` / `0788001007` | `Admin1234!` |

---

## 14. AI Training Guidelines Applied

Based on the comprehensive AI training document, here is what is implemented and what is next:

### ✅ Implemented
- **RAG approach** — Live DB data embedded in every LLM prompt as context
- **3-tier fallback** — Ollama → Anthropic → Built-in (always available)
- **Intent classification** — 12 intents, priority-ordered, plurals handled
- **5 language support** — EN, FR, RW, SW, AR with auto-detection
- **Role-scoped data** — context built per role from authorized tables
- **No data invention** — built-in engine only answers from real DB data
- **Graceful degradation** — unknown intents get helpful suggestions
- **Modular separation** — `aiProvider.service.ts` (providers) + `aritcAi.service.ts` (domain logic)

### 🔄 Next Steps (from training guidelines)
- **Conversation memory** — Store last 5 turns per user in Redis for follow-up questions
- **More intents** — Trip management, customer queries, specific vehicle by plate (RAB 001 A)
- **Feedback loop** — Thumbs up/down on answers → stored in `ai_feedback` table (not auto-training)
- **Evaluation dataset** — Create `backend/src/ai-eval/` with known Q→A pairs and run weekly
- **pgvector** — Add document embedding for semantic document search
- **Tool registry** — Expand from 1 action type (`ASSIGN_VEHICLES`) to full tool set per training spec
- **GPS questions** — Connect to live GPS data for "where is vehicle X?" queries
- **Document generation** — AI-triggered report generation from natural language

---

## 15. Known Issues & Pre-existing Errors

| File | Error | Status |
|------|-------|--------|
| `driver.controller.ts:57` | `licenseNumber` not a unique key in `DriverWhereUniqueInput` | Pre-existing, non-blocking |
| `attendance.routes.ts:61` | `userId_date` compound key not in schema | Pre-existing, non-blocking |
| `utils/seed.ts:88` | `licensePlate` alone not valid unique input | Pre-existing, non-blocking |

These 3 TypeScript errors existed before this project and do not affect runtime functionality.

---

## 16. How to Re-seed the Database

```bash
cd "d:\Projectts 2026\SANO IRENE\New folder (2)\backend"
node_modules\.bin\tsx src/utils/seed-demo.ts
```

This is idempotent — safe to run multiple times.

---

*ARTIC VMS · Last updated: December 2026 · Commit: b7cfb47*
