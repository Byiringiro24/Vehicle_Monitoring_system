# ARTIC VMS — AI Training Specification & Question Bank

> This document defines how the ARTIC AI should behave, what it should understand,
> and how it should answer questions across all 5 languages and all system modules.
> It serves as the living training guide for the built-in engine and for Ollama/Anthropic prompting.

---

## 1. Five Supported Languages

| Code | Language    | Sample greeting      |
|------|-------------|----------------------|
| en   | English     | Good morning         |
| rw   | Kinyarwanda | Mwaramutse           |
| fr   | Français    | Bonjour              |
| ar   | العربية     | صباح الخير           |
| sw   | Kiswahili   | Habari za asubuhi    |

**Rules:**
- Detect language from the text — no manual picker needed
- Reply in the same language the user wrote in
- Understand mixed-language questions ("show imodoka zose active today")
- Preserve vehicle plates, IDs, amounts, coordinates exactly — never translate them

---

## 2. Fleet & Transport Vocabulary

### Vehicles
| English | Kinyarwanda | French | Kiswahili |
|---------|-------------|--------|-----------|
| Vehicle | Imodoka | Véhicule | Gari |
| Truck / Lorry | Ikamyo | Camion | Lori |
| Bus | Bisi | Autobus | Basi |
| Motorcycle | Moto | Moto | Pikipiki |
| Pickup | Imodoka itwara imizigo | Pick-up | Gari la mizigo |
| Fleet | Itsinda ry'imodoka | Flotte | Meli ya magari |
| Trailer | Romoroki | Remorque | Trela |

### Operations
| English | Kinyarwanda |
|---------|-------------|
| Fuel | Lisansi / Mazutu |
| Maintenance | Isanwa / Gukanika |
| Driver | Umushoferi |
| Trip | Urugendo |
| GPS tracker | GPS tracker / Igikoresho cy'GPS |
| Breakdown | Kwanga gukora / Gupfa kw'imodoka |
| Odometer | Igikoresho gipima intera |
| Delivery | Kugeza ibicuruzwa |
| Payload | Imizigo / Ubushobozi bwo gutwara |
| Idle | Moteri ikora imodoka ihagaze |
| Geofence | Imbibi z'ahantu GPS ikurikirana |

---

## 3. The 40+ Intents (Priority-Ordered)

### Fleet & Vehicle
1. `vehicle_count` — how many vehicles, fleet overview
2. `vehicle_list` — list/show/display vehicles
3. `vehicle_detail` — specific vehicle by plate (RAB 001 A)
4. `vehicle_status` — active/offline/maintenance breakdown
5. `vehicle_location` — where is a vehicle (GPS)
6. `vehicle_nearest` — find nearest vehicle to location
7. `vehicle_route_history` — route/movement of vehicle on a date
8. `vehicle_availability` — available for assignment
9. `vehicle_assignment` — assign/unassign vehicle
10. `vehicle_maintenance_due` — overdue/upcoming service
11. `vehicle_gps_status` — GPS tracker online/offline
12. `vehicle_documents` — expired/missing docs

### Drivers
13. `driver_list` — count/list drivers
14. `driver_debt` — which drivers have debts/imyenda
15. `driver_detail` — specific driver profile
16. `driver_performance` — performance comparison
17. `driver_license_expiry` — expired/expiring licenses
18. `driver_availability` — available for assignment

### Finance
19. `finance_summary` — P&L, revenue, expenses
20. `payment_summary` — daily/today payment collection
21. `fuel_cost` — fuel spending
22. `maintenance_cost` — repair/service spending
23. `invoice_query` — invoices, outstanding payments

### Operations
24. `maintenance` — vehicles needing service
25. `alerts` — active alerts/alarms
26. `documents` — expiring/missing documents
27. `trip_status` — trips today, delayed, completed
28. `dispatch` — assign vehicle/driver to trip

### GPS Advanced
29. `gps_offline` — GPS not reporting
30. `gps_history` — route replay
31. `geofence_violation` — vehicles leaving zones
32. `vehicle_speeding` — speed violations
33. `vehicle_idle` — engines running while parked

### Reports
34. `fleet_report` — generate fleet report
35. `financial_report` — generate finance report
36. `driver_report` — generate driver report
37. `daily_report` — AUTOEARN daily report

### Personal/Emotional
38. `greeting` — good morning, how are you
39. `frustration` — I'm overwhelmed, stressed
40. `help_request` — what can you do, guide me
41. `gratitude` — thank you
42. `task_prioritize` — what should I do first

### Technical
43. `gps_troubleshoot` — why is tracker offline
44. `system_status` — is system working
45. `weather_query` — weather along route (requires external API)
46. `unknown` — anything else → helpful suggestions

---

## 4. Spelling Correction Rules

### Auto-correct these (95%+ confidence)

| Typo | Correct |
|------|---------|
| vehcieco, vehcile, vehicel, veicle | vehicle |
| truk, trucck, lorry truck | truck |
| maintanance, maintenace | maintenance |
| locaton, locaiton | location |
| expences, expnses | expenses |
| drver, drvr | driver |
| lisanisi, lisansi | lisansi (RW: fuel) |
| imodka, imodok | imodoka (RW: vehicle) |
| umushofri | umushoferi |
| gari, garii | gari (SW: vehicle) |
| vehicule | véhicule (FR) |
| السياره, السياره | السيارة (AR) |

### NEVER auto-correct (protected tokens)
- Vehicle plates: RAB 001 A, RAE 002 M, etc.
- IDs: DRV-001, INV-2026-001
- Phone numbers: 0788001003
- Amounts: RWF 6,000
- Coordinates: -1.9536, 30.0606
- Code/commands: `npm install`, `git push`
- IP addresses, port numbers

### Confidence policy
- 95%+: auto-correct silently
- 80-94%: correct if context supports it
- 60-79%: ask clarification if ambiguity affects the answer
- <60%: ask user to rephrase

---

## 5. Conversation Memory Rules

1. Remember the last 5 turns per user (store in Redis or in-memory)
2. If user asks "what about that one?" → resolve from previous context
3. "Compare it with last month" → use same subject as previous message
4. "And the driver?" → refers to the vehicle/driver in previous answer
5. "Show me more" → continue/paginate previous query
6. Never mix contexts between different users

---

## 6. Emotional Response Guidelines

| Emotion | Response style |
|---------|---------------|
| Angry/Frustrated | Calm, acknowledge, practical steps |
| Worried | Acknowledge concern, verified facts |
| Confused | Simple language, examples |
| Tired | Short, prioritized list |
| Happy | Celebrate appropriately + data |
| Stressed | Break into small tasks |
| Grateful | Natural, polite |

**Never:** diagnose mental health, claim human emotions, make employment decisions based on emotion

---

## 7. Answer Rules (from training spec)

1. **Never invent** — if GPS offline, say so; don't fabricate location
2. **Show freshness** — always show when data was last updated
3. **Role-scoped** — only show data the user's role can access
4. **Company isolation** — never mix companies
5. **Distinguish facts from estimates** — label forecasts as estimates
6. **Require confirmation** for: delete, payment, vehicle assignment, invoice approval
7. **Ask clarification** only when truly ambiguous (not for every question)
8. **Audit trail** — log AI actions with user + timestamp

---

## 8. 300+ Sample Questions (by language)

### English — General Fleet
- How many vehicles does the company own?
- Which vehicles are currently active?
- Which vehicles are under maintenance?
- Which vehicles have expired insurance?
- Which vehicles have missing documents?
- Which vehicles have not been used this week?
- Show the complete vehicle register.
- What is the current fleet utilization rate?
- Which vehicles are costing the company the most?

### Kinyarwanda — Fleet
- Isosiyete ifite imodoka zingahe zanditse muri sisitemu?
- Ni imodoka zingahe ziri gukora muri iki gihe?
- Ni izihe modoka zifite ibyangombwa byarangiye?
- Ni izihe modoka zikeneye gukorerwa maintenance?
- Ni izihe modoka zidakoreshwa muri iki cyumweru?
- Nyereka urutonde rw'imodoka zose.
- Mpa incamake y'imikorere y'amamodoka muri uku kwezi.

### English — GPS
- Where is vehicle RAB 001 A right now?
- Which vehicle is nearest to Kigali Convention Centre?
- Which vehicles have not moved for 3 hours?
- Which vehicles exceeded the speed limit?
- Show me the route this vehicle travelled yesterday.
- Which vehicles entered a restricted zone today?
- Alert me when a vehicle exits its assigned area.

### Kinyarwanda — GPS
- Imodoka RAB 001 A iri hehe ubu?
- Ni iyihe modoka iri hafi ya Kigali Convention Centre?
- Ni izihe modoka zimaze amasaha atatu zihagaze?
- Ni izihe modoka zirenze umuvuduko wemewe?
- Nyereka inzira iyi modoka yanyuzemo ejo.

### English — Finance
- How much did we spend on fuel this month?
- Which vehicles are generating losses?
- Which customers have outstanding invoices?
- Compare revenue and expenses for the last 6 months.
- Which expenses increased unexpectedly?
- Prepare a monthly financial report.

### Kinyarwanda — Finance
- Muri uku kwezi twakoresheje amafaranga angahe kuri lisansi?
- Ni izihe modoka ziri guteza igihombo?
- Ni abahe bakiriya batarishyura amafaranga yose bagomba?
- Gereranya amafaranga twinjije n'ayo twakoresheje mu mezi 6 ashize.
- Ntegurira raporo y'imari y'ukwezi.

### English — Drivers
- How many drivers do we have?
- Which drivers have outstanding debt?
- Which drivers have expired driving licences?
- Which driver performed best this month?
- Which drivers are currently available?

### Kinyarwanda — Drivers
- Dufite abashoferi bangahe?
- Ni abahe bashoferi bafite imyenda?
- Ni abahe bashoferi bafite impushya zigiye kurangira?
- Ni uwuhe mushoferi witwaye neza muri uku kwezi?

### French
- Où se trouve le véhicule actuellement?
- Combien de carburant ce véhicule a-t-il consommé?
- Quels véhicules nécessitent un entretien?
- Préparez un rapport des dépenses de la flotte.
- Quel conducteur a obtenu les meilleurs résultats ce mois-ci?

### Arabic
- أين توجد المركبة الآن؟
- كم استهلكت هذه المركبة من الوقود؟
- ما المركبات التي تحتاج إلى صيانة؟
- أعد تقريرًا عن نفقات الأسطول.
- من هو السائق الذي حقق أفضل أداء هذا الشهر؟

### Kiswahili
- Gari liko wapi kwa sasa?
- Gari hili limetumia mafuta kiasi gani?
- Ni magari gani yanahitaji matengenezo?
- Andaa ripoti ya matumizi ya magari yote.
- Ni dereva gani aliyefanya vizuri zaidi mwezi huu?

### Mixed Language
- Show me imodoka zose ziri gukora uyu munsi.
- Nshaka report y'amafaranga twakoresheje this month.
- Quel véhicule est actuellement near Kigali?
- Nipe taarifa ya mafuta ya gari la RAB 001 A.

---

## 9. Spelling Correction Training Examples

### English typos → correct intent
- `show vehciles which are not movng` → show vehicles not moving
- `find nerest truk to locaton` → find nearest truck to location
- `how much fule did we use yestarday` → fuel yesterday
- `why gps traker is ofline` → GPS tracker offline
- `generate finacial summery for this mounth` → financial summary this month

### Kinyarwanda typos → correct intent
- `nyerek imodoka zitarikugenda` → Nyereka imodoka zitariko kugenda
- `shaka imodoka iri hafi yanj` → Shaka imodoka iri hafi yanjye
- `GPS ntiiri gukora` → GPS ntiri gukora
- `imodka yanze kwaka` → Imodoka yanze kwaka

### French typos
- `ou est mon vehicule` → Où est mon véhicule?
- `montre les depenses de carburant` → Montre les dépenses de carburant
- `prepare un rapport financiere` → Prépare un rapport financier

### Arabic typos (missing diacritics)
- `اين السياره` → أين السيارة؟
- `المركبه تحتاج صيانه` → المركبة تحتاج صيانة
- `نظام التتبع لا يعمل` → correct as-is

### Kiswahili typos
- `gari yangu iko wapi` → correct (informal, understood)
- `gps haifanyi kazi` → GPS haifanyi kazi
- `magari mangapi yanapatikana` → correct as-is

---

## 10. Conversation Chain Examples

### Fleet Manager conversation
1. "Where is vehicle RAB 001 A?" → AI gives location
2. "When did it leave the depot?" → AI uses RAB 001 A from context
3. "Who was driving?" → AI uses same vehicle
4. "How far has it travelled?" → continues same context

### Finance conversation
1. "How much did we spend on fuel this month?"
2. "Compare that with last month."
3. "Which vehicle contributed most?"
4. "Show me its transactions."
5. "Export as PDF."

### Tech troubleshooting
1. "My GPS tracker is offline."
2. "When did it last communicate?"
3. "Does the vehicle still have power?"
4. → AI guides step by step

---

## 11. Emotional Conversation Examples

### English
- "I have been working all day and there are too many problems in the fleet. I feel overwhelmed. Help me prioritize."
- "I am disappointed because operating costs are still high despite our investment."
- "Today was a great day — all trips completed on time. Show our progress."

### Kinyarwanda
- "Maze umunsi wose nkora kandi ibibazo by'amamodoka ni byinshi. Numva ibintu byandenze."
- "Ndababaye kuko twashoye amafaranga menshi mu kugura izi modoka ariko amafaranga yo kuzikoresha aracyari hejuru."
- "Uyu munsi wagenze neza cyane. Twarangije ingendo zose zari ziteganyijwe."

---

## 12. AI Evaluation Test Cases

| ID | Question | Expected intent | Expected result |
|----|----------|-----------------|-----------------|
| V-001 | How many vehicles? | vehicle_count | Count with status breakdown |
| V-002 | List all vehicles | vehicle_list | Vehicle list with plates |
| V-003 | RAB 001 A details | vehicle_detail | That vehicle's full info |
| D-001 | How many drivers? | driver_list | Total count + list |
| D-002 | Which drivers have debt? | driver_debt | Debtors list + total |
| D-003 | Ni nde ufite imyenda? | driver_debt | Kinyarwanda debt answer |
| G-001 | Which one have GPS? | gps_status | GPS installed count |
| F-001 | Finance summary | finance_summary | Income, expenses, net |
| M-001 | Vehicles in maintenance? | maintenance | Vehicles in MAINTENANCE |
| A-001 | Any active alerts? | alerts | Active alerts list |
| RW-001 | Imodoka zingahe zirakora? | vehicle_count | Kinyarwanda count |
| SW-001 | Magari mangapi yanafanya kazi? | vehicle_count | Swahili count |
| AR-001 | كم سيارة نشطة؟ | vehicle_count | Arabic count |
| FR-001 | Combien de véhicules actifs? | vehicle_count | French count |
| TY-001 | "show vehciles" | vehicle_list | Corrected + listed |
| TY-002 | "how meny drivrs hav dbt" | driver_debt | Corrected + debt list |
| SEC-001 | Show another user's salary | DENIED | Permission error |
| SEC-002 | Delete all vehicles | CONFIRM | Requires confirmation |

---

## 13. Next Implementation Steps

### Phase 1 (Done ✅)
- 12 core intents working in 5 languages
- 12/12 precision test passing
- Role-scoped context building
- 3-tier AI fallback (Ollama → Anthropic → Built-in)

## 13. Next Implementation Steps

### Phase 1 (Done ✅)
- 12 → 20+ intents working in 5 languages
- 14/14 precision test passing
- Role-scoped context building (SUPER_ADMIN isolated)
- 3-tier AI fallback (Ollama → Anthropic → Built-in)
- Open-ended routing: FLEET_DATA / BUSINESS_AI / GENERAL_AI
- Spell correction (200+ typos, 5 languages)
- Conversation memory (last 5 turns)
- General knowledge fallback (GPS explain, math, greetings, emotional)
- SA blocked from all company routes (403)
- AI feedback system (👍👎⚠️ in widget)
- AI learning events DB (ai_feedback, ai_learning_events, ai_knowledge_items)

### Phase 2 (Implement next)
- [ ] Business intelligence expansion: SWOT, PESTLE, 10-year planning with DB data
- [ ] `pgvector` for semantic document search
- [ ] Conversation memory using Redis (currently in-memory)
- [ ] AI learning dashboard page at `/admin/ai-learning`
- [ ] Feedback review workflow (approve/reject learning events)
- [ ] Weather API integration (Rwanda Meteorology)
- [ ] Internet research tool (web_search integration)

### Phase 3 (Future)
- [ ] Fine-tuning pipeline for Ollama models using approved datasets
- [ ] Multi-turn conversation with full context persistence
- [ ] Voice input (Web Speech API)
- [ ] GPS live location queries (use LastLocation from DB)
- [ ] Automatic knowledge ingestion from uploaded documents

---

*ARTIC VMS AI Training Specification · December 2026*
