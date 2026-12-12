import { PAUSED_COPY } from "./data-copy";
import type { ServerState } from "./server-state";

/**
 * What the paywall shows for a server answer and a store. Restore is a button only when the server will actually
 * accept a receipt for that store. Otherwise it is words, never an enabled button that can only fail.
 */
export function paywallView(server: ServerState, store: keyof ServerState["purchasesOpen"]) {
  const purchasesClosed = !server.purchasesOpen[store];
  const restoreClosed = !server.restoreOpen[store];
  const base = server.answered ? PAUSED_COPY.purchaseBody : PAUSED_COPY.purchaseUnreachable;
  const closedBody = restoreClosed && server.answered ? `${base} ${PAUSED_COPY.restorePaused}` : base;
  return { purchasesClosed, restoreClosed, showRestoreButton: !restoreClosed, closedBody };
}
