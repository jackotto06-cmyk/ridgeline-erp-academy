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
