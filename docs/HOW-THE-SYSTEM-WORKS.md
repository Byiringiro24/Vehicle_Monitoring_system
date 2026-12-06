# ARTIC VMS — Complete System Guide
## Who Uses What, How Every Workflow Works, and How to Use It

> **Repo:** https://github.com/Byiringiro24/Vehicle_Monitoring_system  
> **Local:** http://localhost:3000  
> **All passwords in this guide:** `Admin1234!`

---

## ▶️ HOW TO RUN LOCALLY

Open **two separate terminals**:

**Terminal 1 — Backend (API, port 4000):**
```powershell
cd "d:\Projectts 2026\SANO IRENE\New folder (2)\backend"
node_modules\.bin\tsx src/index.ts
```

**Terminal 2 — Frontend (App, port 3000):**
```powershell
cd "d:\Projectts 2026\SANO IRENE\New folder (2)\frontend"
node_modules\.bin\next dev --port 3000
```

Then open **http://localhost:3000** in your browser.

You will see a green `✓ Ready` in the second terminal when it is ready.

---

## PART 1 — THE 13 USER TYPES AND WHAT EACH ONE DOES

---

### 1. SUPER_ADMIN — Platform Owner

**Who this is:** The person who built and runs the ARTIC platform. There is only one or two of these.

**Login:** `admin@artic.io` / `Admin1234!`  
Or phone: `0787585826` / `Admin1234!`

**Lands on:** `/platform`

**What they do in the system:**

| Task | How |
|---|---|
| Approve a new company that just registered | Platform → Companies tab → click company → Approve |
| Reject a company (with reason) | Platform → Companies tab → click company → Reject |
| Create subscription plans (Free, Starter, Business) | Platform → Plans tab → Create Plan |
| Enable or disable features for a company | Platform → Features tab → select company → toggle features |
| See all companies and their status | Platform → Companies tab |
| View platform-wide audit log | Platform → Audit tab |
| Manage support tickets | Platform → Support Tickets |
| View system health (database, Redis, MQTT) | Platform → Health tab |

**What SUPER_ADMIN cannot do:**  
They cannot see any company's vehicles, drivers, payments, or finance. The platform and company data are completely separate.

---

### 2. PLATFORM_SUPPORT — Support Agent

**Who this is:** A team member who handles customer support tickets only.

**Login:** by email or phone, role PLATFORM_SUPPORT  
**Lands on:** `/platform/support`

**What they do:**
- View and respond to support tickets
- Update ticket status (Open → In Progress → Resolved)
- Cannot access platform management or company data

---

### 3. ADMIN — Company Administrator

**Who this is:** The manager who runs a transport company using ARTIC. This is the most powerful role within a company.

**Login:** `byiringirofabrice6@gmail.com` / `Admin1234!`  
Or phone: `0797585826` / `Admin1234!`

**Lands on:** `/dashboard`

**What they do — full list:**

| Task | How |
|---|---|
| **Create all team members** (Fleet Managers, Finance, HR, etc.) | Users → Add Member → fill name + phone/email + select roles |
| **Enable or disable a user account** | Users → toggle the switch on any user row |
| **Register a new vehicle** | Vehicles → + Add Vehicle |
| **Register a motorcycle driver** | Vehicle Report → + Add Driver |
| **Approve driver contracts** submitted by Fleet Manager | Vehicle Report → Contracts tab → Pending → Approve or Reject |
| **View full financial dashboard** | Finance → Dashboard |
| **Approve expense requisitions** | Approvals → Finance Queue |
| **Pay out investors** (vehicle owners) | Finance → Payouts → Create Payout |
| **View all audit logs** | Audit Log in sidebar |
| **Change company settings and logo** | Settings → Company Profile |
| **Assign vehicles to Fleet Managers** | Vehicles → Fleets → assign |
| **Generate any report** | Reports or Vehicle Report → Vehicle Reports |
| **See all contracts** | Vehicle Report → Contracts |
| **View all drivers and payments** | Vehicle Report |
| **Create customer agreements** | Agreements → Create Agreement |
| **Talk to ARTIC AI** | The chat button (bottom right of every page) |

---

### 4. FLEET_MANAGER — Operations Manager

**Who this is:** The person responsible for the day-to-day management of vehicles and drivers on the ground.

**Login example:** `david@testing.artic` or phone `0788001001` / `Admin1234!`  
**Lands on:** `/my-fleet`

**What they do — full daily workflow:**

#### Morning tasks:
1. **Check vehicle status** → My Fleet → see which vehicles are ACTIVE, in MAINTENANCE, or OFFLINE
2. **Check today's collection** → Vehicle Report → Daily Collection → see who hasn't paid yet
3. **Assign any unassigned driver** → Vehicle Report → find driver with no bike → Assign Bike

#### During the day:
4. **Record each driver's daily payment** → Vehicle Report → Daily Collection → click Record next to each driver → enter amount (phone + cash breakdown) → Save
5. **Mark unpaid drivers** → after 9 PM deadline, any who didn't pay get DEBT status
6. **Record garage expenses** → Vehicle Report → Garage → + Add Expense
7. **Record traffic fines** → Vehicle Report → Fines → + Add Fine → auto-added to driver debt

#### End of day:
8. **Generate daily report** → Vehicle Report → Daily Report → choose today's date → Print or Download Excel
9. **Check total collected vs expected** → seen on the Daily Collection page at the top

#### Registering a new driver:
1. Vehicle Report → + Add Driver
2. Fill: First name, Last name, Phone, National ID, License number, Address
3. Add 2 referral witnesses (required by AMASEZERANO contract)
4. Choose **Contract Type**: VERSEMENT (pays company) or SALARY (company pays them)
5. For VERSEMENT: set Daily Rate (e.g. 6,000 RWF) and Versement Frequency (Daily/Weekly/Monthly)
6. For SALARY: set Monthly Salary amount and Pay Day (day of month)
7. Assign bike plate number if they already have one
8. Click Add Driver

#### Generating a driver contract:
1. Vehicle Report → Contracts
2. Choose tab: **Versement Driver** or **Salary Driver**
3. Select the driver from dropdown
4. Set contract date and start date
5. System fills all details automatically from driver record
6. Click **Print** to print for signing → both parties sign + keep one copy each
7. Or click **PDF** to save a digital copy

#### Fleet Manager also:
- **My Fleet** → see all vehicles in their fleet with driver assignments
- **Dispatch** → manage trips
- **Maintenance** → log service records for vehicles
- **Compliance** → verify or flag documents
- **Alerts** → respond to GPS alerts
- **Geofences** → draw zones on map

---

### 5. FINANCE_MANAGER — Financial Controller

**Who this is:** Manages money — income, expenses, invoices, payouts.

**Login example:** `finance@testing.artic` / `Admin1234!`  
**Lands on:** `/finance`

**What they do:**

| Task | How |
|---|---|
| **View P&L (Profit & Loss)** | Finance → P&L tab |
| **View cash flow** | Finance → Cash Flow tab |
| **See which vehicle earns most** | Finance → Vehicle Profitability |
| **Record driver payments** | Vehicle Report → Daily Collection (same as Fleet Manager) |
| **Generate daily/weekly/monthly reports** | Vehicle Report → Vehicle Reports → set period |
| **Manage invoices** | Invoices in sidebar → view, search, print |
| **Approve expense requests** | Approvals → Finance Queue → Approve or Reject |
| **Create owner payouts** | Finance → Payouts → Create Payout |
| **Download Excel financial reports** | Reports → Download Excel |
| **View Documents** | Documents in sidebar |

---

### 6. HR_MANAGER — Human Resources

**Who this is:** Manages staff, attendance, driver qualifications.

**Login example:** `grace@testing.artic` or phone `0788001002` / `Admin1234!`  
**Lands on:** `/staff`

**What they do:**

| Task | How |
|---|---|
| **View all staff and drivers** | Staff → People tab |
| **Record attendance** | Staff → Attendance tab → Check In button per person |
| **See expiring driver licences** | Staff → Qualifications tab → shows days remaining |
| **View HR documents** | Documents in sidebar |
| **Also as AUDITOR:** View audit logs | Audit Log in sidebar |

---

### 7. MECHANIC — Workshop Technician

**Who this is:** Works in the garage, repairs vehicles.

**Login example:** phone `0788001003` / `Admin1234!`  
**Lands on:** `/workshop`

**What they do:**

| Task | How |
|---|---|
| **View workshop jobs** | Workshop → see assigned jobs |
| **Update job status** (In Progress, Completed) | Workshop → click job → update status |
| **View maintenance schedules** | Maintenance → Upcoming tab |
| **View vehicle list** (read-only) | Vehicles → cannot edit |
| **View documents** (read-only) | Documents |

---

### 8. COMPLIANCE_OFFICER — Document Verifier

**Who this is:** Checks that all vehicle and driver documents are valid.

**Login example:** This role is combined with Fleet Manager on `david@testing.artic`  
**Lands on:** `/compliance`

**What they do:**

| Task | How |
|---|---|
| **Review pending documents** | Compliance → Pending Verification |
| **Verify a document** (approve it) | Compliance → click document → Verify |
| **Reject a document** (with reason) | Compliance → click document → Reject |
| **See expiring documents** | Compliance → all documents with days-until-expiry badges |
| **View alerts** (read-only) | Alerts in sidebar |

---

### 9. RENTAL_MANAGER — Rental Coordinator

**Who this is:** Manages vehicle rentals — bookings, handovers, agreements.

**Login example:** phone `0788001004` / `Admin1234!`  
**Lands on:** `/rentals`

**What they do:**

| Task | How |
|---|---|
| **View rental calendar** | Rentals → Calendar tab |
| **Create a rental agreement** | Agreements → Create Agreement → type = RENTAL_DAILY/WEEKLY/MONTHLY |
| **Record vehicle handover** | Rentals → Handover tab → record condition at pickup and return |
| **View all customers** | Customers in sidebar |
| **Track rental payments** | Agreements → click agreement → Payments |

---

### 10. SALES_AGENT — Vehicle Sales

**Who this is:** Sells or lists vehicles for sale or long-term contracts.

**Login example:** `eric@testing.artic` / `Admin1234!`  
**Lands on:** `/sales`

**What they do:**

| Task | How |
|---|---|
| **View vehicle listings** | Sales → Your Listings |
| **Manage customers** | Customers in sidebar |
| **Create sale/hire-purchase agreements** | Agreements → Create Agreement → type = INSTALLMENT_SALE / HIRE_PURCHASE |
| **Track deal status** | Agreements → filter by status |

---

### 11. AUDITOR — Read-Only Reviewer

**Who this is:** Reviews records for audit or compliance — cannot change anything.

**Login example:** `ruth@testing.artic` / `Admin1234!`  
**Lands on:** `/audit-view`

**What they do:**

| Task | How |
|---|---|
| **View full audit log** | Audit Log → all actions by all users, with timestamp and IP |
| **View vehicle records** (read-only) | Vehicles → cannot add or edit |
| **View documents** (read-only) | Documents |
| **View reports** (read-only) | Reports |

---

### 12. DRIVER — Vehicle Operator

**Who this is:** The motorcycle or car driver who operates a vehicle each day.

**Login example:** phone `0789101002` / `Admin1234!`  
**Lands on:** `/rider`

**What they do (VERSEMENT driver):**

| Task | How |
|---|---|
| **See their assigned bike** | Rider Portal → top card shows plate, model, status |
| **See today's obligation** | Rider Portal → shows how much they owe today |
| **Record their daily payment** | Rider Portal → enter amount → Record Payment |
| **See their weekly calendar** | Rider Portal → This Week tab → Mon–Sun with PAID/DEBT colour codes |
| **View full payment history** | Rider Portal → History tab → every day, what was expected/paid |
| **View their contract** | Rider Portal → Agreement tab → contract details, daily rate |

**What they do (SALARY driver):**
- Same portal, but instead of recording payments, they see their salary schedule
- No debt tracking (company pays them, not the other way around)

**Driver cannot:**
- See other drivers' data
- See company finances
- Change their rate or contract terms

---

### 13. VIEWER — Personal Account (Investor / Customer)

**Who this is:** An investor who gave a vehicle to the company, or a personal vehicle owner.

**Login example:** `alice@testing.artic` / `Admin1234!`  
**Lands on:** `/owner`

**What they do:**

| Task | How |
|---|---|
| **See their vehicle(s)** | My Vehicles (/owner) → list of vehicles they own |
| **See monthly income per vehicle** | My Vehicles → each vehicle shows income, expenses, net |
| **View monthly statements** | My Vehicles → scroll down → monthly statement table |
| **Claim a vehicle** (link to their account) | My Vehicles → Claim a vehicle → select from dropdown → Claim |
| **View their rental agreements** | My Bookings (/customer) → all agreements where they are the customer |
| **Track their rented vehicle** | My Bookings → Active agreement → Track my vehicle → opens map |

---

## PART 2 — THE THREE TYPES OF PEOPLE IN THE BUSINESS

---

### DRIVERS (Abashoferi)

There are two kinds:

#### A. VERSEMENT drivers — they PAY the company
> Example: Driver Kalisa pays RWF 6,000/day to use a SPIRO motorcycle

**Who registers them:** Fleet Manager or Admin  
**Where:** Vehicle Report → + Add Driver → Contract Type: **VERSEMENT**

**Fields to fill:**
- Personal info (name, phone, national ID)
- Address (where they live)
- 2 referral witnesses (required by AMASEZERANO contract)
- Daily rate (default: 6,000 RWF — per your AMASEZERANO contract)
- Versement frequency: Daily / Weekly / Monthly
- Plate number and bike model (if already assigned)

**Who records daily payment:** Fleet Manager, Finance Manager, or Admin  
**Where:** Vehicle Report → Daily Collection → click Record

**Who generates their contract:** Fleet Manager or Admin  
**Where:** Vehicle Report → Contracts → Versement Driver tab → select driver → Print

#### B. SALARY drivers — the company PAYS them
> Example: Company driver Ntwali receives RWF 150,000/month salary

**Who registers them:** Fleet Manager or Admin  
**Where:** Vehicle Report → + Add Driver → Contract Type: **SALARY**

**Fields to fill:**
- Same personal info
- Monthly salary amount
- Pay day (which day of the month they get paid, e.g. day 25)

**Who generates their contract:** Fleet Manager or Admin  
**Where:** Vehicle Report → Contracts → Salary Driver tab → select driver → Print

---

### CUSTOMERS (Abakiriya) — people who borrow vehicles

> Example: Jean pays RWF 50,000/month to rent a Toyota Hiace for his business

**Who registers them:** Admin, Fleet Manager, Rental Manager, or Sales Agent  
**Where:** Customers → + Add Customer

**Who creates their agreement:** Same roles  
**Where:** Agreements → Create Agreement → choose:
- Customer: Jean
- Vehicle: RAB 002 B Toyota Hiace
- Contract type: RENTAL_MONTHLY
- Amount: 50,000 RWF/month
- Start and end dates

**Who records their payments:** Admin, Fleet Manager, Finance Manager, Rental Manager  
**Where:** Agreements → find Jean's agreement → Payments tab → Record Payment

**How the customer sees their own agreement:**
- Customer logs in with their VIEWER account
- Goes to My Bookings (`/customer`)
- Sees all agreements, what they paid, what is due, track the vehicle

---

### INVESTORS (Abashyize imari) — people who gave vehicles to the company

> Example: Alice gave her SPIRO motorcycle to the company. A VERSEMENT driver pays 6,000 RWF/day. After repairs and company fee, Alice receives her share each month.

**Who registers the investor:** Admin  
**Where:** Users → + Add Member → Role: VIEWER

**Who links vehicle to investor:** Admin  
**Where:** Vehicles → click vehicle → Edit → set Owner = Alice

**Who tracks earnings and payouts:** Admin or Finance Manager  
**Where:** 
- Finance → Vehicle Profitability (see income and expenses per vehicle)
- Finance → Payouts → Create Payout → select owner + vehicle + amount + date range

**How the investor sees their data:**
- Investor logs in with their VIEWER account
- Goes to My Vehicles (`/owner`)
- Sees each vehicle they own
- Sees monthly income (from driver payments) and expenses (repairs, fines, fuel)
- Sees net earnings per vehicle
- When Admin creates a payout → investor sees it too

---

## PART 3 — STEP-BY-STEP WORKFLOWS

---

### WORKFLOW 1: Register a vehicle and assign it to a VERSEMENT driver

**Who does this:** Fleet Manager or Admin

1. **Register vehicle:**
   - Vehicles → + Add Vehicle
   - Enter: Plate number (e.g. `RAE 010 M`), Name (e.g. `SPIRO M-100`), Type = MOTORCYCLE
   - Set Status = AVAILABLE
   - If investor owns it: set Owner = investor's user
   - Save

2. **Register driver:**
   - Vehicle Report → + Add Driver
   - Fill: First name, Last name, Phone, National ID, License number, Address
   - Add 2 referral witnesses (names and phones)
   - Contract Type = **VERSEMENT**
   - Daily rate = 6,000 RWF (or your agreed amount)
   - Versement frequency = DAILY
   - Plate number = RAE 010 M (the vehicle just registered)
   - Click Add Driver

3. **Generate and print contract:**
   - Vehicle Report → Contracts → Versement Driver tab
   - Select the driver from dropdown
   - Set contract date and start date
   - Click Print → both sign the contract

4. **Driver is now active:**
   - They appear in Vehicle Report → Daily Collection
   - Each day, Fleet Manager records their payment

---

### WORKFLOW 2: Record daily payments

**Who does this:** Fleet Manager, Finance Manager, or Admin  
**When:** Every day — before or after the 9 PM deadline

1. Vehicle Report → Daily Collection
2. At the top: see today's summary (total collected / total expected / collection rate %)
3. For each driver in the list:
   - **Status = NOT_RECORDED**: hasn't been processed yet
   - **Status = PAID**: already fully paid
4. Click **Record** next to a driver
5. Enter:
   - Amount received (pre-filled with their daily rate)
   - Via Mobile Money: (amount received on phone)
   - Via Cash: (amount received in hand)
   - Notes (optional)
6. Click Save
7. Driver's status updates to PAID, PARTIAL, or DEBT automatically:
   - Paid = amount ≥ daily rate
   - Partial = 0 < amount < daily rate
   - Debt = amount = 0

**At end of day:**
- Any driver still NOT_RECORDED → click **Mark all as Debt**
- Their debt accumulates in their `totalDebt` balance
- Next time they pay more than their daily rate, the extra goes to covering past debt

---

### WORKFLOW 3: Who hasn't paid — tracking unpaid drivers

**Who does this:** Fleet Manager or Admin  
**Where:** Vehicle Report → Daily Collection

**Visual tracking:**
- 🔴 Red badge = **DEBT** (didn't pay today)
- ⚫ Gray badge = **NOT_RECORDED** (not yet processed)
- 🟡 Yellow badge = **PARTIAL** (paid some but not all)
- 🟢 Green badge = **PAID** (fully paid)

**See total debt per driver:**
- Vehicle Report → find driver → their row shows **Debt: RWF X,XXX**
- Click driver name → scroll down → Payment History tab → see every unpaid day

**List of all debtors:**
- Ask ARTIC AI: "which drivers have debt?" → it lists everyone with outstanding balance
- Or: Vehicle Report → filter by status = DEBT

---

### WORKFLOW 4: Generate daily/weekly/monthly/yearly reports

**Who does this:** Fleet Manager, Finance Manager, or Admin

#### Daily report (AUTOEARN format — matches your AUTOEARN BY VALQUOR DAILY REPORT doc):
1. Vehicle Report → Daily Report
2. Choose date (default = today)
3. Report shows:
   - Each driver: expected / paid / difference / method (phone / cash)
   - Garage expenses for the day
   - Traffic fines for the day
   - Total collected, total expected, net
4. Click **Print** → formatted for A4, ready to sign
5. Click **Download Excel** → saves .xlsx file (3 sheets)

#### Weekly report (FABU format — matches your FABU.xlsx):
1. Vehicle Report → Vehicle Reports
2. Set Period = **Weekly**
3. Set date range (e.g. 01 Dec – 31 Dec)
4. Data groups by week automatically
5. Download Excel → 5 sheets (Summary, By Driver, By Date, Garage, Fines)

#### Monthly report:
1. Same page, Period = **Monthly**
2. Data groups by month
3. Download Excel

#### Custom date range (any period):
1. Same page
2. Enter From and To dates manually — works for 1 week, 1 month, 1 year, any range
3. Download Excel or CSV

#### Company-wide income report:
1. Finance → Dashboard → see P&L, cash flow, monthly comparisons
2. Finance → Vehicle Profitability → each vehicle's income, expenses, net
3. Reports → Download Excel → full company financial summary

---

### WORKFLOW 5: Track company income and profitability

**Who does this:** Admin or Finance Manager

**Daily income from motorcycle fleet:**
- Vehicle Report → Daily Collection → top bar shows today's collected total
- Compare to expected total → see collection rate

**Monthly total:**
- Finance → Dashboard → This Month cards
- Shows: Total Income, Total Expenses, Net Profit

**Per vehicle:**
- Finance → Vehicle Profitability
- Each vehicle shows: total collected from driver payments + rental income
- Minus: garage expenses, fines, fuel
- Net = what the vehicle actually earned

**Investor payout calculation:**
1. Finance → Vehicle Profitability → note vehicle net income
2. Finance → Payouts → Create Payout
3. Select: Investor (owner), vehicle, date range, amount (net income - management fee)
4. Approve the payout → investor sees it in their portal

---

### WORKFLOW 6: Customer agreement (rental/hire-purchase)

**Who does this:** Admin, Fleet Manager, Rental Manager, or Sales Agent

1. **Register customer** (if new):
   - Customers → + Add Customer
   - Fill: Name, Phone, Email, National ID, Address
   - Save

2. **Create agreement:**
   - Agreements → Create Agreement
   - Customer: select from list
   - Vehicle: select available vehicle
   - Contract type:
     - `RENTAL_DAILY` — pay per day
     - `RENTAL_WEEKLY` — pay per week
     - `RENTAL_MONTHLY` — pay per month
     - `HIRE_PURCHASE` — installment payments → customer eventually owns vehicle
     - `LEASE` — long-term lease
   - Amount per period (e.g. 50,000 RWF/month)
   - Start and end dates
   - Save → system assigns a contract number automatically

3. **Record payments as customer pays:**
   - Agreements → find agreement → Payments tab → + Record Payment
   - Balance Due decreases with each payment

4. **Customer self-service:**
   - Give customer their login credentials
   - They go to `/customer` → see their agreement, payment history, track vehicle

---

### WORKFLOW 7: Investor / vehicle owner management

**Who does this:** Admin (creates account), Finance Manager (creates payout)

1. **Create investor account:**
   - Users → + Add Member
   - Role: VIEWER
   - Give them login credentials

2. **Link their vehicle:**
   - Vehicles → click their vehicle → Edit
   - Set Owner = investor's name
   - Save

3. **Assign VERSEMENT driver to their vehicle:**
   - Vehicle Report → find driver → Assign Bike → enter vehicle plate
   - Or: register new driver and set plate = investor's vehicle

4. **Driver pays daily → system tracks:**
   - All daily payments for that vehicle are recorded
   - Finance → Vehicle Profitability → shows income for investor's vehicle

5. **Monthly payout to investor:**
   - Finance → Payouts → Create Payout
   - Owner: select investor
   - Vehicle: their vehicle
   - Amount: (income - expenses - management fee)
   - Investor gets notified → sees payout in `/owner`

6. **Investor logs in and sees:**
   - My Vehicles → their vehicle(s) with income/expense/net
   - Monthly statement with all numbers
   - Any payouts sent to them

---

## PART 4 — WHO CAN DO WHAT — COMPLETE PERMISSION TABLE

| Action | SUPER_ADMIN | ADMIN | FLEET_MANAGER | FINANCE_MANAGER | HR_MANAGER | MECHANIC | COMPLIANCE | RENTAL_MANAGER | SALES_AGENT | AUDITOR | DRIVER | VIEWER |
|---|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|:---:|
| Approve companies | ✅ | — | — | — | — | — | — | — | — | — | — | — |
| Create user accounts | — | ✅ | — | — | — | — | — | — | — | — | — | — |
| Register vehicles | — | ✅ | ✅ | — | — | — | — | — | — | — | — | — |
| Register drivers | — | ✅ | ✅ | — | — | — | — | — | — | — | — | — |
| Assign bike to driver | — | ✅ | ✅ | — | — | — | — | — | — | — | — | — |
| Record daily payment | — | ✅ | ✅ | ✅ | — | — | — | — | — | — | ✅ own | — |
| Generate daily report | — | ✅ | ✅ | ✅ | — | — | — | — | — | — | — | — |
| Generate weekly/monthly report | — | ✅ | ✅ | ✅ | — | — | — | — | — | ✅ read | — | — |
| View driver contracts | — | ✅ | ✅ | — | — | — | — | — | — | ✅ read | — | — |
| Print/generate contracts | — | ✅ | ✅ | — | — | — | — | — | — | — | — | — |
| Edit driver rate / contract | — | ✅ | ✅ | — | — | — | — | — | — | — | — | — |
| View finance dashboard | — | ✅ | — | ✅ | — | — | — | — | — | ✅ read | — | — |
| Create customer agreements | — | ✅ | ✅ | ✅ | — | — | — | ✅ | ✅ | — | — | — |
| Record customer payments | — | ✅ | ✅ | ✅ | — | — | — | ✅ | — | — | — | — |
| Create investor payouts | — | ✅ | — | ✅ | — | — | — | — | — | — | — | — |
| Manage workshop jobs | — | ✅ | ✅ | — | — | ✅ | — | — | — | — | — | — |
| Verify documents | — | ✅ | ✅ | — | — | — | ✅ | — | — | — | — | — |
| View staff / attendance | — | ✅ | — | — | ✅ | — | — | — | — | — | — | — |
| View own vehicle earnings | — | — | — | — | — | — | — | — | — | — | — | ✅ |
| View own contract | — | — | — | — | — | — | — | — | — | — | ✅ | ✅ |
| Talk to ARTIC AI | — | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | — |

---

## PART 5 — ARTIC AI — WHO USES IT AND WHAT THEY CAN ASK

ARTIC AI appears as a **chat button (bottom right)** on every dashboard page.  
It answers questions in **5 languages: English, Kinyarwanda, Français, Kiswahili, Arabic.**

**Three modes (pick in chat header):**
- **Simple** — built-in engine only (always works, fastest, uses your real database)
- **Medium** — Ollama local LLM + built-in (deeper analysis, needs Ollama installed)
- **High** — Anthropic Claude + Ollama + built-in (most capable, needs API key)

**What each role asks the AI:**

| Role | Good questions to ask |
|---|---|
| Admin | "Show finance summary" / "Which drivers have debt?" / "How many active vehicles?" |
| Fleet Manager | "Show vehicles in maintenance" / "Who hasn't paid today?" / "List my fleet vehicles" |
| Finance Manager | "Finance summary this month" / "Outstanding payments?" / "Show fuel expenses" |
| Driver | "My vehicle status?" / "My payment today?" / "My contract details?" |
| HR Manager | "How many drivers?" / "Driver license expiry soon?" |
| All | "Imodoka zingahe zirakora?" (Kinyarwanda) / "كم عدد السيارات؟" (Arabic) |

**AI also answers general questions:**
- "Explain how GPS works"
- "How do I improve driver payment rates?"
- "What is preventive maintenance?"
- "Calculate 6000 × 26" → "156,000"
- "Muraho" → greets back in Kinyarwanda
- "Uri inde?" → "Nitwa ARTIC AI..."

---

## PART 6 — LOGIN QUICK REFERENCE

All passwords: `Admin1234!`

| Who | Email or Phone | Role | Lands on |
|---|---|---|---|
| Platform Owner | `admin@artic.io` | SUPER_ADMIN | /platform |
| Company Admin | `byiringirofabrice6@gmail.com` or `0797585826` | ADMIN | /dashboard |
| Fleet Manager (David) | `david@testing.artic` or `0788001001` | FLEET_MANAGER | /my-fleet |
| Fleet Manager (Jean) | `fleet@testing.artic` | FLEET_MANAGER | /my-fleet |
| Finance Manager | `finance@testing.artic` | FINANCE_MANAGER | /finance |
| Sales+Finance (Eric) | `eric@testing.artic` or `0788001005` | SALES_AGENT + FINANCE_MANAGER | role picker |
| HR+Audit (Grace) | `grace@testing.artic` or `0788001002` | HR_MANAGER + AUDITOR | role picker |
| Mechanic (Patrick) | phone `0788001003` | MECHANIC | /workshop |
| Rental Manager (Agnes) | phone `0788001004` | RENTAL_MANAGER | /rentals |
| Auditor (Ruth) | `ruth@testing.artic` | AUDITOR | /audit-view |
| Driver (Uwera) | phone `0789101002` | DRIVER | /rider |
| Driver (Kalisa) | `kalisa@testing.artic` or `0789101001` | DRIVER | /rider |
| Investor/Owner (Alice) | `alice@testing.artic` or `0788001007` | VIEWER | /owner |

**Multi-role login:** Eric and Grace have two roles each. After login, they see a **role picker screen** — click the role they want to work in. While working, they can switch by clicking their role badge in the top bar.

---

## PART 7 — QUICK REFERENCE TABLE — WHERE IS EVERYTHING?

| I want to… | Go to… | Who can do it |
|---|---|---|
| Register a vehicle | Vehicles → + Add Vehicle | Admin, Fleet Manager |
| Register a motorcycle driver | Vehicle Report → + Add Driver | Admin, Fleet Manager |
| Assign bike to driver | Vehicle Report → [driver] → Assign Bike | Admin, Fleet Manager |
| Record today's daily payment | Vehicle Report → Daily Collection → Record | Admin, Fleet Manager, Finance Manager |
| See who hasn't paid today | Vehicle Report → Daily Collection (look for 🔴 DEBT or ⚫ NOT RECORDED) | Admin, Fleet Manager, Finance Manager |
| Generate daily report (print/Excel) | Vehicle Report → Daily Report → choose date → Print or Excel | Admin, Fleet Manager, Finance Manager |
| Generate weekly/monthly/yearly report | Vehicle Report → Vehicle Reports → set period → Excel | Admin, Fleet Manager, Finance Manager |
| View/print driver contract | Vehicle Report → Contracts → choose tab → select driver → Print | Admin, Fleet Manager |
| Edit driver rate or contract type | Vehicle Report → click driver name → Edit | Admin, Fleet Manager |
| See driver full payment history | Vehicle Report → click driver name → Payment History tab | Admin, Fleet Manager, Finance Manager |
| Track company total income | Finance → Dashboard | Admin, Finance Manager |
| See which vehicle earns most | Finance → Vehicle Profitability | Admin, Finance Manager |
| Pay out investor their share | Finance → Payouts → Create Payout | Admin, Finance Manager |
| Create customer rental agreement | Agreements → Create Agreement | Admin, Fleet Manager, Finance Manager, Rental Manager, Sales Agent |
| Track customer payment | Agreements → click agreement → Payments | Admin, Fleet Manager, Finance Manager, Rental Manager |
| Investor view vehicle earnings | /owner (investor logs in themselves) | VIEWER (investor) |
| Customer view their agreement | /customer (customer logs in themselves) | VIEWER (customer) |
| See vehicle full history | Vehicles → click vehicle → History | Admin, Fleet Manager |
| Approve a pending contract | Vehicle Report → Contracts → Pending tab → Approve | Admin only |
| Check expiring documents | Compliance or Staff → Qualifications | Admin, Compliance Officer, HR Manager |
| See all audit actions | Audit Log | Admin, Auditor |

---

*ARTIC VMS · Last updated: December 2026 · Repo: https://github.com/Byiringiro24/Vehicle_Monitoring_system*
