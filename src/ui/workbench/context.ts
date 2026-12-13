import { createContext, useContext } from 'react';
import type { Action, SimState } from '../../engine';
import type { AppId } from './apps';

export type MsgKind = 'ok' | 'err' | 'warn' | 'info';
export type Msg = { text: string; kind: MsgKind };

export type WbApi = {
  state: SimState;
  /** Apply an engine action. Returns the new state, or the error text if the system refused it. */
  run: (action: Action) => { state: SimState; error?: undefined } | { state?: undefined; error: string };
  say: (text: string, kind?: MsgKind) => void;
  open: (app: AppId | 'home', param?: string) => void;
  /** Optional value the app was opened with (a PO id for the document flow, for example). */
  param?: string;
};

export const WbContext = createContext<WbApi | null>(null);

export function useWb(): WbApi {
  const api = useContext(WbContext);
  if (!api) throw new Error('useWb outside the Workbench');
  return api;
}

export const money = (n: number) => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Engine notes start with a lowercase material name; a status line starts with a capital. */
export const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** Parse an amount the way a user types it: "3,780", "$3780.00". */
export function parseAmount(text: string): number | null {
  const v = text.replace(/[$,\s]/g, '');
  if (!v) return null;
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : null;
}
