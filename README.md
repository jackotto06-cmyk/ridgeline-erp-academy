# Ridgeline ERP Academy

An educational web game that teaches supply chain and ERP concepts to college students.
Players join **Ridgeline Bikes**, a fictional bicycle maker, and learn each ERP process through a loop:

1. **Lesson**: a short, plain-language explanation of one concept.
2. **Activity**: apply it inside the simulated company.
3. **Consequence**: the simulation runs forward and shows what the decisions caused.

Module 1, **Master data**, comes first: 4 lessons and 3 activities on materials, suppliers, customers and BOMs, including a record audit and a decision about a supplier lead time that has gone stale.
Module 2, **Procure-to-pay**, runs end to end: 4 lessons, 4 activities and a six-week run-the-business round.
Module 3, **Order-to-cash**, follows it: 4 lessons and 3 activities on sales orders, deliveries, billing, OTIF and OS&D claims.
Module 4, **Planning**, brings MRP: 3 lessons and 3 activities on BOM explosion, safety stock, reorder points and order sizes, including an eight-week round where the system reorders on the settings the student chooses.
Module 5, **Production**, puts the shop on production orders: 3 lessons and 3 activities on releasing orders, capacity, overtime, scrap and backflushing, ending in a six-week shop floor round.
Module 6, **Integration**, ties it together: 3 lessons and 3 activities on ripple effects, root cause and end-to-end KPIs, ending in an eight-week capstone where the student runs purchasing, payables and production at once.

Next to the modules are **topic courses**: short, standalone paths through one topic (about 15 to 25 minutes) that run in any order.
The hands-on ones open the **Workbench**, Ridgeline's own ERP system with a launchpad, transaction codes, value help, a status bar and document flow.
Its screens show the matching SAP transaction (ME21N, MIGO, MIRO, VA01, VL01N, VF01, MD01N, MD04, CS03, MM01, BP...) as a reference, and the command field accepts those codes too.
Ridgeline is not affiliated with SAP SE; SAP and S/4HANA are trademarks of SAP SE.

## Run it

```bash
npm install
npm run dev        # local dev server
npm test           # engine + content tests (Vitest)
npm run build      # type-check and build to dist/
```

Progress is saved in the browser's localStorage. There is no backend.

## How the code is organized

```
src/
  engine/      Pure TypeScript simulation. No React. Fully unit-tested.
    types.ts       Master data, documents (PR, PO, shipment, GR, invoice, SO, delivery, bill, claim, stock movement), SimState, KPIs
    state.ts       createInitialState(master, scenario) and helpers
    actions.ts     Every player decision
    reducer.ts     applyAction(state, action) -> { state, events, error? }
    tick.ts        advanceWeek(state) -> { state, events }
    kpis.ts        Weekly KPIs and run summaries (OTIF, fill rate, turns, cost, cash)
    docFlow.ts     buildDocFlows(state): requisition -> PO -> shipment -> GR -> invoice -> payment, with a status per step
    salesFlow.ts   buildSalesFlows(state): sales order -> delivery -> goods issue -> POD/claim -> billing -> customer payment
    debrief.ts     explainRun(state): cause chains from each bad outcome back to the decision behind it
    replay.ts      replayToWeek(initial, actionLog, week): rebuild a run so the player can retry from week N
    processes/     procureToPay (3-way match, terms), orderToCash (availability, partial and priority shipping, POD, claims), production (production orders, capacity, scrap, backflushing), planning (MRP, reorder points, EOQ)
  content/     Data, not code
    schema.ts      Zod schemas for modules, lessons, activities, scenarios
    loader.ts      Loads and validates every JSON file, cross-checks ids
    scoring.ts     Turns simulation results into activity scores
    company/       Shared master data: materials, vendors, customers, BOMs
    modules/NN-*/  module.json, lessons/, activities/, scenarios/
    courses/<id>/  course.json, plus labs/, scenarios/ and lessons/ that belong to the course
  courses/     Lab setup and task checks (lab.ts), ten-digit document numbers (docNo.ts), course progress
  ui/          React screens, activity renderers, ERP-style panels
    workbench/     The Workbench: shell, launchpad and one screen per transaction
  progress/    localStorage progress store (versioned) and unlock rules
```

The engine is deterministic: a scenario's seed plus the same decisions always give the same result.
Customer demand and supplier behavior use separate random streams, so a purchasing decision never changes demand.

## Adding content

- **A lesson**: add `src/content/modules/<module>/lessons/<id>.json` (2 to 4 screens) and list it in that module's `module.json` `sequence`.
- **An activity**: add a JSON file under `activities/` with one of five types:
  `process-order`, `scenario-decision`, `exception-hunt`, `run-the-business`, `record-audit`. See the Module 2 files for examples, and Module 1 for `record-audit`.
- **A diagram in a lesson**: add `"diagram": { "type": "docflow", "steps": [...], "highlight": [...], "caption": "..." }` to a screen.
- **Debrief tips**: `run-the-business` activities take `"debrief": { "tips": [{ "kpi", "text", "lessonId", "screen" }] }`
  (one per KPI target; `screen` is 0-based). `scenario-decision` activities take one `"debrief": { "text", "lessonId", "screen" }`.
- **A topic course**: add `src/content/courses/<id>/course.json` with `steps` of type `lesson`, `activity`, `check` (multiple-choice quick check) or `lab`.
  A course with `"status": "coming-soon"` and no steps shows on the Courses page as a preview.
- **A Workbench lab**: add `courses/<id>/labs/<lab>.json` with a `scenarioId`, a `briefing` and `tasks`. Each task's `done` is checked against the simulation
  (`requisition`, `po`, `receipt`, `invoice`, `salesOrder`, `delivery`, `billing`, `claim`, `stock`, `movement`, `material`, `vendor`, `mrpRun`, `plannedOrder`, `productionOrder`, `schedule`, `overtime`) or the apps opened (`opened`), so any valid path counts. `penalties` take points off for bad habits.
  Lab scenarios usually set `"manualInvoiceEntry": true` so supplier invoices wait in accounts payable until the student posts them,
  and `"manualOrderToCash": true` so customer orders wait for the student to deliver, post goods issue and bill them.
- **A scenario**: a starting state (inventory, open POs and orders, demand, vendor overrides) under `scenarios/`.
  Planning scenarios can also set a `forecast`, `materialOverrides` (MRP type, safety stock, reorder point, lot size, missing views),
  `extraMaterials`, and `autoReorder`, `autoPayInvoices` and `orderCostPerPo` in `config`.
  Production scenarios set `"productionOrders": true` (the shop builds only released production orders), with `scrapRate`,
  `overtimeCapacity` and `overtimeCostPerUnit` in `config`, and can start with `openProductionOrders`.

`npm test` validates every file against the schemas and checks that all ids resolve, that exception-hunt answer keys
agree with the engine's 3-way match, and that every scenario-decision option runs cleanly.
