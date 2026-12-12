import { PAUSED_COPY } from "./data-copy";
import type { ServerState } from "./server-state";

/**
 * The one door every scan, price and purchase sync request goes through.
 *
 * The request function is called only after a fresh server check says the door is open, so an older
 * server, an unknown answer, unavailable data or silence means nothing is sent at all. Refusing a
 * sample answer after the call is not failing closed; this is. Screens also hide the controls, but
 * the gate here is what holds if a screen was left open or reached with a saved session.
 */
export type Gated<T> = { sent: true; server: ServerState; value: T } | { sent: false; server: ServerState };

async function ifOpen<T>(getState: () => Promise<ServerState>, open: (s: ServerState) => boolean, request: (server: ServerState) => Promise<T>): Promise<Gated<T>> {
  const server = await getState();
  if (!open(server)) return { sent: false, server };
  return { sent: true, server, value: await request(server) };
}

/** Photo, barcode, typed and price requests. */
export function ifScansOpen<T>(getState: () => Promise<ServerState>, request: (server: ServerState) => Promise<T>): Promise<Gated<T>> {
  return ifOpen(getState, (s) => s.scansOpen, request);
}

/** The sync of purchases already owned. The server grants nothing while purchases are closed for that store, so the phone sends nothing either. */
export function ifRestoreOpen<T>(getState: () => Promise<ServerState>, store: keyof ServerState["restoreOpen"], request: (server: ServerState) => Promise<T>): Promise<Gated<T>> {
  return ifOpen(getState, (s) => s.restoreOpen[store], request);
}

/** Sign in, history, saved scans, export, deletion, sign out of every device and feedback. Needs a ready server. */
export function ifAccountOpen<T>(getState: () => Promise<ServerState>, request: (server: ServerState) => Promise<T>): Promise<Gated<T>> {
  return ifOpen(getState, (s) => s.accountOpen, request);
}

/** Authorize the sheet only. Receipt submission still runs after the store returns. */
export async function buyAndVerify<T>(
  getState: () => Promise<ServerState>,
  store: keyof ServerState["purchasesOpen"],
  buy: () => Promise<string>,
  submit: (receipt: string) => Promise<T>,
): Promise<Gated<{ receipt: string; result: T }>> {
  const purchase = await ifOpen(getState, (s) => s.purchasesOpen[store], buy);
  if (!purchase.sent) return purchase;
  return { ...purchase, value: { receipt: purchase.value, result: await submit(purchase.value) } };
}

/**
 * Why scanning is paused, in words that match what actually happened. A server that answered, even an
 * older one that answers only ok true, was reached and is never called unreachable. Nothing here
 * promises that sign in, history or restore will work against a server the app does not know.
 */
export function scansClosedCopy(server: ServerState): string {
  return server.answered ? PAUSED_COPY.scanBody : PAUSED_COPY.scanUnreachable;
}

/** Why the account door is closed, matching what happened. */
export function accountClosedCopy(server: ServerState): string {
  return server.answered ? PAUSED_COPY.accountBody : PAUSED_COPY.accountUnreachable;
}
