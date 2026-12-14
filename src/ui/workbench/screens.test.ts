// Every Workbench screen renders without throwing, for every lab's starting state
// and again after a week of order-to-cash work, so a missing field shows up here
// and not as a blank screen in the browser.

import { describe, expect, it } from 'vitest';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { advanceWeek, applyAction, type ScenarioSpec, type SimState } from '../../engine';
import { getScenario, labs, masterData } from '../../content/loader';
import { createLabState } from '../../courses/lab';
import { APPS } from './apps';
import { WbContext, type WbApi } from './context';
import { SCREENS } from './Workbench';

function renderAll(state: SimState) {
  for (const app of APPS) {
    const Screen = SCREENS[app.id];
    const api: WbApi = { state, run: (a) => applyAction(state, a) as ReturnType<WbApi['run']>, say: () => {}, open: () => {} };
    const html = renderToString(createElement(WbContext.Provider, { value: api }, createElement(Screen)));
    expect(html.length, app.id).toBeGreaterThan(0);
  }
}

describe('Workbench screens', () => {
  for (const lab of labs.values()) {
    it(`all render in the ${lab.id} lab`, () => {
      const state = createLabState(lab, getScenario(lab.scenarioId) as ScenarioSpec, masterData);
      renderAll(state);
      renderAll(advanceWeek(state).state);
    });
  }
});

describe('Planning and master data screens', () => {
  it('render with a material picked, after an MRP run', () => {
    const lab = [...labs.values()][0];
    let state = createLabState(lab, getScenario(lab.scenarioId) as ScenarioSpec, masterData);
    state = applyAction(state, { type: 'createSalesOrder', customerId: 'C-METRO', lines: [{ materialId: 'BIKE-CITY', qty: 40 }], requestedWeek: state.week + 3 }).state!;
    state = applyAction(state, { type: 'runMrp' }).state!;
    expect(state.docs.plannedOrders.length).toBeGreaterThan(0);
    for (const [id, param] of [['mrp-run', ''], ['mrp-list', 'FRM-CITY'], ['mrp-list', 'BIKE-CITY'], ['bom', 'BIKE-CITY'], ['mat-change', 'WHL-SET'], ['bp', 'V-APEX']] as const) {
      const api: WbApi = { state, run: (a) => applyAction(state, a) as ReturnType<WbApi['run']>, say: () => {}, open: () => {}, param: param || undefined };
      const html = renderToString(createElement(WbContext.Provider, { value: api }, createElement(SCREENS[id])));
      expect(html, id).toContain(param ? param : 'Planned order');
    }
  });
});
