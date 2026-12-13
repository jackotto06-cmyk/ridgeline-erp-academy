# Ridgeline ERP Academy

An educational web game that teaches supply chain and ERP concepts to college students.
Players join **Ridgeline Bikes**, a fictional bicycle maker, and learn each ERP process through a loop:

1. **Lesson**: a short, plain-language explanation of one concept.
2. **Activity**: apply it inside the simulated company.
3. **Consequence**: the simulation runs forward and shows what the decisions caused.

Milestone 1 ships Module 2, **Procure-to-pay**, end to end: 4 lessons, 4 activities and a six-week run-the-business round.
Modules 1 and 3 to 6 appear on the module map as coming soon.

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
    types.ts       Master data, documents (PR, PO, shipment, GR, invoice, SO), SimState, KPIs
    state.ts       createInitialState(master, scenario) and helpers
    actions.ts     Every player decision
    reducer.ts     applyAction(state, action) -> { state, events, error? }
    tick.ts        advanceWeek(state) -> { state, events }
    kpis.ts        Weekly KPIs and run summaries (OTIF, fill rate, turns, cost, cash)
    docFlow.ts     buildDocFlows(state): requisition -> PO -> shipment -> GR -> invoice -> payment, with a status per step
    debrief.ts     explainRun(state): cause chains from each bad outcome back to the decision behind it
    replay.ts      replayToWeek(initial, actionLog, week): rebuild a run so the player can retry from week N
    processes/     procureToPay (3-way match, terms), orderToCash, production
  content/     Data, not code
    schema.ts      Zod schemas for modules, lessons, activities, scenarios
    loader.ts      Loads and validates every JSON file, cross-checks ids
    scoring.ts     Turns simulation results into activity scores
    company/       Shared master data: materials, vendors, customers, BOMs
    modules/NN-*/  module.json, lessons/, activities/, scenarios/
  ui/          React screens, activity renderers, ERP-style panels
  progress/    localStorage progress store (versioned) and unlock rules
```

The engine is deterministic: a scenario's seed plus the same decisions always give the same result.
Customer demand and supplier behavior use separate random streams, so a purchasing decision never changes demand.

## Adding content

- **A lesson**: add `src/content/modules/<module>/lessons/<id>.json` (2 to 4 screens) and list it in that module's `module.json` `sequence`.
- **An activity**: add a JSON file under `activities/` with one of four types:
  `process-order`, `scenario-decision`, `exception-hunt`, `run-the-business`. See the Module 2 files for examples.
- **A diagram in a lesson**: add `"diagram": { "type": "docflow", "steps": [...], "highlight": [...], "caption": "..." }` to a screen.
- **Debrief tips**: `run-the-business` activities take `"debrief": { "tips": [{ "kpi", "text", "lessonId", "screen" }] }`
  (one per KPI target; `screen` is 0-based). `scenario-decision` activities take one `"debrief": { "text", "lessonId", "screen" }`.
- **A scenario**: a starting state (inventory, open POs and orders, demand, vendor overrides) under `scenarios/`.

`npm test` validates every file against the schemas and checks that all ids resolve, that exception-hunt answer keys
agree with the engine's 3-way match, and that every scenario-decision option runs cleanly.
