import { PAUSED_COPY } from "./data-copy";
import { accountClosedCopy } from "./server-gate";
import type { ServerState } from "./server-state";

/**
 * What the Settings account buttons do for a given server answer. The buttons stay on screen so the deletion path is
 * always visible. They work only against a server that says ready, and say why when they cannot.
 */
export function accountActions(server: ServerState): { enabled: boolean; note: string | null; deleteClosed: string } {
  return {
    enabled: server.accountOpen,
    note: server.accountOpen ? null : accountClosedCopy(server),
    deleteClosed: PAUSED_COPY.deleteClosed,
  };
}
