# ARTIC VMS — Complete System Guide
## How Every Workflow Works, Who Is Who, and How to Use It

---

## ▶️ HOW TO RUN LOCALLY

### Open two terminals:

**Terminal 1 — Backend (port 4000):**
```powershell
cd "d:\Projectts 2026\SANO IRENE\New folder (2)\backend"
node_modules\.bin\tsx src/index.ts
```

**Terminal 2 — Frontend (port 3000):**
```powershell
cd "d:\Projectts 2026\SANO IRENE\New folder (2)\frontend"
node_modules\.bin\next dev --port 3000
```

**Open:** http://localhost:3000

**Login (all use password `Admin1234!`):**
| Who | Login |
|-----|-------|
| Company Admin | `byiringirofabrice6@gmail.com` |
| Fleet Manager | phone `0788001001` |
| Finance Manager | phone `0788001005` |
| Driver | phone `0789101002` |
| Investor/Owner (Viewer) | phone `0788001007` |

---

## 1. THE THREE TYPES OF PEOPLE IN THIS SYSTEM

The system has three distinct categories of people, all completely separate:

---

### TYPE 1 — DRIVERS (Abashoferi)

Drivers are the people who operate the vehicles day-to-day.

There are **two kinds of drivers:**

#### A. VERSEMENT drivers (most common — the AMASEZERANO model)
- The driver pays the company a fixed daily/weekly/monthly fee to use a vehicle
- The vehicle belongs to the company (or an investor who gave it to the company)
- Example from your AMASEZERANO contract: **RWF 6,000/day** or **RWF 7,000 for 6 days/week**
- Payment is due before **9:00 PM** each day
- If they don't pay → debt accumulates → contract can be terminated
- System tracks: daily payment, debt balance, payment history
- Contract: **AMASEZERANO YO GUKORESHA MOTO** (auto-generated from the system)

#### B. SALARY drivers
- The company pays the driver a fixed monthly salary
- Driver operates the vehicle on behalf of the company
- No daily payment from driver — instead, driver RECEIVES money
- Contract: Employment contract (also auto-generated from the system)

**Where drivers are managed:**
- Register: **Vehicle Report → Add Driver** (or **Drivers** in sidebar)
- Daily payments: **Vehicle Report → Daily Collection**
- Driver detail + history: click any driver name
- Contracts: **Vehicle Report → Contracts** (auto-generates AMASEZERANO or employment contract)

---

### TYPE 2 — CUSTOMERS (Abakiriya)

Customers are people who **borrow/rent a vehicle from the company** for a period.

- They sign a **rental agreement** (not an AMASEZERANO — a different contract type)
- They pay a periodic fee (daily/weekly/monthly) to use the vehicle
- The vehicle belongs to the company
- They return it at the end of the agreement

**Contract types for customers:**
- `RENTAL_DAILY` — pay per day
- `RENTAL_WEEKLY` — pay per week
- `RENTAL_MONTHLY` — pay per month
- `HIRE_PURCHASE` — pay installments and eventually own the vehicle
- `LEASE` — long-term lease

**Where customers are managed:**
- Register: **Customers** in sidebar → Add Customer
- Agreements: **Agreements** in sidebar → Create Agreement (choose vehicle + customer + contract type + rate)
- Payment tracking: **Agreements** → click agreement → Payments tab
- Customer portal: Customers log in and see their own agreements at **/customer**

---

### TYPE 3 — INVESTORS (Abashyize imari / Vehicle Owners)

Investors are people who **own vehicles and gave them to the company to manage**.

- They don't drive the vehicle themselves
- The company assigns a driver to their vehicle
- An agreed amount is collected from the driver each day/week
- After deducting company fees and expenses, the remaining is paid to the investor
- They can log in and see exactly what their vehicle earned and what expenses were deducted

**How the investor model works:**
1. Investor brings a vehicle → registered in system with `ownerUserId` = investor's user ID
2. Vehicle is assigned to a VERSEMENT driver (driver pays company daily)
3. System tracks all income (driver payments) and expenses (repairs, fines, fuel) for that vehicle
4. Each month: **Owner Payouts** page shows what is owed to each investor
5. Investor logs in at **/owner** and sees their vehicle's monthly income/expense/net

**Where investors are managed:**
- Create investor account: **Users → Add User** → Role = VIEWER
- Link their vehicle: on the vehicle record, set **Owner** = that user (or use "Claim vehicle" on /owner portal)
- Monthly statement: **Finance → Payouts** (admin creates payout for each investor)
- Investor self-service portal: **/owner** (they log in and see it themselves)

---

## 2. HOW TO REGISTER A VEHICLE

### Step-by-step (Admin or Fleet Manager):

1. Go to **Vehicles** in the sidebar (left menu)
2. Click **+ Add Vehicle** (top right)
3. Fill in:
   - **Plate number** (mandatory) — e.g. `RAB 456 B`
   - **Vehicle name** — e.g. `SPIRO M-100`
   - **Type** — Motorcycle, Car, Truck, etc.
   - **Status** — usually starts as `AVAILABLE`
   - **GPS installed?** — tick if GPS hardware is installed
   - **Owner** — leave blank (company-owned) OR set to an investor user
4. Click **Save**

**What happens automatically:**
- If a Fleet Manager creates it, it's auto-assigned to their fleet
- If Admin creates it, they can then assign it to a fleet manager's fleet

**After registration — assign to a driver:**
1. Go to **Vehicle Report** (motorcycle fleet) OR **Vehicles** (car fleet)
2. Find the vehicle
3. Click **Assign Driver** → search the driver → click to assign
4. System creates a `DriverAssignment` record with start date

**OR register the driver first:**
1. **Vehicle Report → Add Driver** → fill form → choose **Contract Type: VERSEMENT or SALARY**
2. Set **Daily rate** (for VERSEMENT) or **Monthly salary** (for SALARY)
3. Click **Add Driver**
4. Then click **Assign Bike** on the driver row → type plate number

---

## 3. HOW DRIVER CONTRACTS WORK

### VERSEMENT driver — AMASEZERANO contract

When you register a VERSEMENT driver and they start using a vehicle, the contract is auto-generated.

**To generate and print the contract:**
1. Go to **Vehicle Report → Contracts** (in sidebar under Vehicle Report)
2. Select tab: **Versement Driver**
3. Choose the driver from the dropdown
4. Set contract date and start date
5. The system fills in ALL their details automatically:
   - Full name, national ID, phone
   - Assigned vehicle plate and model
   - Daily rate (from their driver record)
   - Two referral witnesses
   - All 7 articles from the AMASEZERANO template
6. Click **Print** or **PDF**
7. Both parties sign — keep one copy each

**Contract includes (from your AMASEZERANO template):**
- Article 1: Purpose — driver uses motorcycle for passenger transport
- Article 2: Daily payment — RWF 6,000/day or 7,000 for 6 days (editable per driver)
- Article 3: Maintenance responsibility
- Article 4: Usage rules (Rwanda only, no subletting)
- Article 5: Duration and termination (7-day notice from driver, immediate from company for breach)
- Article 6: Return of vehicle
- Article 7: Dispute resolution

**To edit contract terms:**
1. Go to **Vehicle Report → [driver name]** (click the driver)
2. Click **Edit** (pencil icon)
3. Change daily rate, versement frequency, payment deadline
4. Click Save → regenerate contract from **Vehicle Report → Contracts**

### SALARY driver — Employment contract

1. Register driver with **Contract Type: SALARY**
2. Set monthly salary amount and pay day
3. Go to **Vehicle Report → Contracts**
4. Select tab: **Salary Driver**
5. Choose driver → system fills employment contract automatically
6. Print and sign

---

## 4. HOW TO RECORD DAILY PAYMENTS (VERSEMENT drivers)

This is the core daily operation for the motorcycle fleet.

### Daily collection process:

1. Go to **Vehicle Report → Daily Collection** (sidebar: Vehicle Report → Daily Collection)
2. See all active drivers with their status for today:
   - 🟢 **PAID** — already paid full amount
   - 🟡 **PARTIAL** — paid less than the daily rate
   - 🔴 **DEBT** — not paid
   - ⚫ **NOT RECORDED** — no record yet

3. For each driver who pays:
   - Click **Record** button on their row
   - Enter amount paid (pre-filled with their daily rate)
   - Enter how much was via **Mobile Money** vs **Cash**
   - Add notes if needed
   - Click **Save**

4. System automatically:
   - Marks them PAID, PARTIAL, or DEBT
   - Updates their `totalDebt` balance
   - Creates a `DailyPayment` record

### Who hasn't paid?

Look for drivers with status **DEBT** or **NOT_RECORDED** — these are your unpaid drivers.

You can also:
- Click **Mark all unrecorded as Debt** → bulk marks everyone not yet recorded
- Use the **Daily Report** to see the full picture for any date

---

## 5. HOW TO SEE DRIVER DETAILS AND ASSIGNED VEHICLES

### View a specific driver:

1. **Vehicle Report** → click any driver name in the table
2. OR **Drivers** in sidebar → click driver

**On the driver detail page you see:**
- Personal info (name, phone, national ID, address)
- Referral witnesses (from contract)
- **Assigned bike** (plate + model + assignment date)
- **Contract type** (VERSEMENT or SALARY) with badge
- **Rate** (daily rate for VERSEMENT, monthly salary for SALARY)
- **Payment history** tab: every day's payment record — expected, paid, difference, status, notes
- **Fines** tab: all traffic fines recorded for this driver
- **Summary**: total collected, total debt, total days

### View all vehicles and their assigned drivers:

1. **My Fleet** (Fleet Manager) or **Vehicles** (Admin)
2. Each vehicle shows: assigned driver name, assignment date
3. Click **History** button → full timeline of which driver had it and when

---

## 6. HOW TO TRACK WHO PAID AND WHO DIDN'T

### Method 1 — Daily Collection page (live):
**Vehicle Report → Daily Collection**
- Shows every driver's status for TODAY
- Filter by PAID / PARTIAL / DEBT / NOT_RECORDED
- Color-coded at a glance

### Method 2 — Daily Report (printable):
**Vehicle Report → Daily Report**
- Choose any date
- See exactly:
  - Who paid (with amount, via phone or cash)
  - Who didn't pay
  - Who is in garage (bike under repair)
  - Total collected vs total expected
  - Collection rate %
  - Garage expenses
  - Fines
- Export as Excel (3 sheets) or Print

### Method 3 — Reports (trends over time):
**Vehicle Report → Vehicle Reports**
- Choose period: Daily / Weekly / Monthly
- Choose driver or plate filter
- Choose date range
- Download as Excel (FABU format — same as your FABU.xlsx spreadsheet)

---

## 7. HOW TO GENERATE REPORTS

### Daily report:
1. **Vehicle Report → Daily Report**
2. Pick any date using the calendar
3. Click **Print** or **Download Excel**
4. Format: matches AUTOEARN BY VALQUOR DAILY REPORT exactly

### Weekly report:
1. **Vehicle Report → Vehicle Reports**
2. Set Period = **Weekly**
3. Choose date range (e.g. 1 Dec – 31 Dec)
4. Data groups by week automatically
5. Download Excel

### Monthly report:
1. Same page, Period = **Monthly**
2. Data groups by month
3. Download Excel → matches FABU.xlsx format (5 sheets)

### Custom date range:
1. Same page
2. Enter **From** and **To** dates manually
3. Works for any range: 1 week, 1 month, 1 year, any period

### What each Excel report contains (FABU format):
- **Sheet 1 — Summary**: total collected, expected, collection rate, net profit after expenses
- **Sheet 2 — By Driver**: each driver's total paid, expected, debt, days active
- **Sheet 3 — By Date**: daily breakdown with running totals
- **Sheet 4 — Garage**: all maintenance/repair expenses in the period
- **Sheet 5 — Fines**: all traffic fines in the period

---

## 8. HOW TO KNOW COMPANY INCOME

### Quick view — Finance Dashboard:
**Finance** in sidebar (Admin / Finance Manager only)
- Total income (all sources)
- Total expenses
- Net profit
- This month vs last month comparison
- Vehicle profitability breakdown

### Motorcycle fleet income specifically:
**Vehicle Report → Daily Collection** → top KPI cards:
- Today's collected amount
- Today's expected amount
- Collection rate %
- Total outstanding debt

### Income by vehicle (for investor reporting):
**Finance → Vehicle Profitability**
- Each vehicle shows: total income earned, total expenses, net
- Click a vehicle → full history

### Monthly statement for investors:
**Finance → Payouts**
- For each investor/vehicle owner:
  - Total collected from their vehicle's driver
  - Deduct: repairs, fines, company management fee
  - Net payout = what investor receives
- Create payout → investor sees it in their **/owner** portal

---

## 9. VEHICLE HISTORY AND AUDIT TRAIL

For any vehicle, you can see its full history:

1. **Vehicles** or **My Fleet** → click vehicle
2. Click **History** button

**Shows:**
- Each driver who was assigned (with dates)
- Expenses during each driver's period
- Fines during each driver's period
- When GPS was installed/removed
- Status changes (ACTIVE → MAINTENANCE → ACTIVE)

---

## 10. CUSTOMER AGREEMENTS (Rental / Hire-Purchase)

Customers who borrow vehicles follow a different flow from drivers:

### Create a customer agreement:
1. **Customers** → Add Customer (if new) → fill name, phone, email, national ID
2. **Agreements** → Create Agreement
3. Choose:
   - **Customer** (from dropdown)
   - **Vehicle** (from dropdown)
   - **Contract type**: RENTAL_DAILY / RENTAL_MONTHLY / HIRE_PURCHASE / LEASE
   - **Amount per period** and **currency**
   - **Start date** and **end date**
4. System generates agreement with contract number
5. Customer signs → contract can be printed from Agreements page

### Track customer payments:
1. **Agreements** → find the agreement → click it
2. **Payments tab** → record each payment received
3. Balance due updates automatically

### Customer self-service portal:
If the customer has a login (VIEWER role):
- They go to **/customer** after logging in
- See all their active agreements
- See what they've paid and what's due
- Track their rented vehicle on the map (if GPS installed)

---

## 11. THE FULL MONEY FLOW — HOW IT ALL CONNECTS

```
VERSEMENT DRIVER
  pays daily to company
        ↓
Daily Payment recorded
        ↓
Company income increases
        ↓
Deduct: vehicle repairs + fines + fuel
        ↓
Net = what goes to investor (if investor-owned vehicle)
        ↓
OR: Net = company profit (if company-owned vehicle)


SALARY DRIVER
  Company pays driver monthly
        ↓
Company expense increases (salary)
        ↓
Driver operates vehicle → income comes from customers/fares
        ↓
Company net = trip income - driver salary - expenses


CUSTOMER
  pays company for rental/hire-purchase
        ↓
Agreement payment recorded
        ↓
Company income increases
        ↓
Agreement balance decreases until fully paid


INVESTOR
  owns vehicle, gave it to company
        ↓
Company assigns VERSEMENT driver to that vehicle
        ↓
Driver pays daily → company collects
        ↓
Company deducts management fee + repairs + fines
        ↓
Remaining → payout to investor each month
        ↓
Investor sees all of this on /owner portal
```

---

## 12. QUICK REFERENCE — WHERE IS EVERYTHING?

| I want to… | Go to… |
|---|---|
| Register a vehicle | **Vehicles → + Add Vehicle** |
| Register a motorcycle driver | **Vehicle Report → + Add Driver** |
| Assign vehicle to driver | **Vehicle Report → [driver] → Assign Bike** |
| Record daily payment | **Vehicle Report → Daily Collection** |
| See who didn't pay today | **Vehicle Report → Daily Collection** (filter: DEBT/NOT_RECORDED) |
| Generate daily report | **Vehicle Report → Daily Report → choose date → Print/Excel** |
| Generate weekly/monthly report | **Vehicle Report → Vehicle Reports → set period** |
| View driver contract | **Vehicle Report → Contracts → select driver** |
| Edit driver rate/contract | **Vehicle Report → [driver name] → Edit** |
| See driver payment history | **Vehicle Report → [driver name] → Payment History tab** |
| Track company income | **Finance → Dashboard** |
| See vehicle profitability | **Finance → Vehicle Profitability** |
| Pay out investor | **Finance → Payouts** |
| Investor views their vehicle | **/owner** (investor logs in) |
| Create customer agreement | **Agreements → Create Agreement** |
| Track customer payment | **Agreements → [agreement] → Payments** |
| Customer views their contract | **/customer** (customer logs in) |
| See vehicle full history | **Vehicles → [vehicle] → History** |

---

## 13. PROMPTS ANSWERED — STATUS CHECK

All major prompts from previous sessions have been implemented:

| Prompt | Status |
|--------|--------|
| AI widget — remove Ollama/API key messages | ✅ Done (commit 741e41b) |
| AI mode selector Simple/Medium/High | ✅ Done |
| File attachment picker (categorized like ChatGPT) | ✅ Done |
| VERSEMENT vs SALARY driver distinction | ✅ Done — schema + UI + contract generator |
| Auto-generate AMASEZERANO contract | ✅ Done — Vehicle Report → Contracts |
| Auto-generate employment contract (SALARY) | ✅ Done — same page, Salary tab |
| Differentiate customer vs driver contracts | ✅ Done — 3 tabs in contract generator |
| Role-based sidebar — 13 roles, activeRole switching | ✅ Done (commit 0d9692a) |
| Collapsible sidebar | ✅ Done (commit b7cfb47) |
| Ctrl+K global search | ✅ Done |
| Feature launcher (app grid) | ✅ Done |
| Breadcrumbs | ✅ Done |
| Platform page reads ?tab= from URL | ✅ Done (commit 3ce19bc) |
| /moto → /vehicle-report redirect | ✅ Done (commit efb4cde) |
| /invoices missing index page | ✅ Done |
| /seller real data not hardcoded | ✅ Done |
| AI real answers (not canned menu) | ✅ Done (commit e95935e) |
| Draggable AI widget | ✅ Done |
| Knowledge base integration | ✅ Done |
| All logins verified | ✅ 8/8 confirmed working |

---

*ARTIC VMS · Last updated: December 2026 · Repo: https://github.com/Byiringiro24/Vehicle_Monitoring_system*
