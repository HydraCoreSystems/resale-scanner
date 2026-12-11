/**
 * What the app reads from the server's GET /health, and what it is allowed to say because of it.
 *
 * Rule: scans and purchases are offered only when the server says so in plain terms. Silence, an unreachable server
 * or an older server that answers only {"ok":true} means closed. The desk sets SOLD_DATA_VERIFIED=1 and
 * PURCHASES_VERIFIED=1 only after hand checks, and the server then reports purchasesOpen.
 */
export interface ServerState {
  /** True only when the server reports sold data live and verified by hand. */
  soldVerified: boolean;
  /** True only when the server says so. Unknown (older server, no answer) is closed. */
  purchasesOpen: { apple: boolean; google: boolean };
  /** True when the server says it has no sold price data or is still setting up. Scanning is not offered a promise then. */
  dataUnavailable: boolean;
  known: boolean;
  /** Scans are promised only when the server is ready, sold data is live and the desk has verified it. */
  scansOpen: boolean;
  /** Restore and the sync of earlier purchases for existing buyers: needs a ready server, not a verified purchase chain. */
  restoreOpen: boolean;
}

export const UNKNOWN_STATE: ServerState = { soldVerified: false, purchasesOpen: { apple: false, google: false }, dataUnavailable: false, known: false, scansOpen: false, restoreOpen: false };

export function interpretHealth(body: unknown): ServerState {
  if (!body || typeof body !== "object") return UNKNOWN_STATE;
  const b = body as { ready?: unknown; providers?: { soldVerified?: unknown; sold?: unknown; naming?: unknown }; purchasesOpen?: { apple?: unknown; google?: unknown } };
  const open = b.purchasesOpen;
  const soldVerified = b.providers?.soldVerified === true;
  const dataUnavailable = b.ready === false || b.providers?.sold === "unavailable";
  const known = !!b.providers || !!open;
  const scansOpen = known && soldVerified && !dataUnavailable;
  return {
    soldVerified,
    purchasesOpen: {
      apple: scansOpen && open?.apple === true,
      google: scansOpen && open?.google === true,
    },
    dataUnavailable,
    known,
    scansOpen,
    restoreOpen: known && b.ready !== false,
  };
}

export async function fetchServerState(apiUrl: string, doFetch: typeof fetch = fetch, timeoutMs = 6000): Promise<ServerState> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await doFetch(`${apiUrl.replace(/\/+$/, "")}/health`, { signal: ctl.signal });
    if (!res.ok) return UNKNOWN_STATE;
    return interpretHealth(await res.json());
  } catch {
    return UNKNOWN_STATE;
  } finally {
    clearTimeout(timer);
  }
}
