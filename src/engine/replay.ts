// Replays a run's logged actions from its starting state. The engine is
// deterministic (random streams live in the state), so replaying the same
// actions gives the same company, which lets a player retry from any week.

import type { LoggedAction, SimState } from './types';
import { applyAction } from './reducer';
import { advanceWeek } from './tick';

/**
 * Rebuild the state at the START of `week`: every logged action from earlier
 * weeks is applied in order and the weeks in between are simulated.
 * Actions from `week` onward are dropped, so the player can redo them.
 */
export function replayToWeek(initial: SimState, log: LoggedAction[], week: number): SimState {
  let s = initial;
  while (s.week < week) {
    for (const entry of log) {
      if (entry.week !== s.week) continue;
      const r = applyAction(s, entry.action);
      if (r.error) throw new Error(`Replay failed in week ${entry.week}: ${r.error}`);
      s = r.state;
    }
    s = advanceWeek(s).state;
  }
  return s;
}
