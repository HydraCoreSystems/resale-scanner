/**
 * What the app reads from the server's GET /health, and what it is allowed to say because of it.
 *
 * Rule: the app calls sold prices "real recorded sales" only when the server says sold data is live AND verified
 * (the desk sets SOLD_DATA_VERIFIED=1 only after hand checks against real sales). Anything else, including a server
 * that cannot be reached or an older server that answers only {"ok":true}, gets the neutral wording.
 */
export interface ServerState {
  /** True only when the server reports sold data live and verified by hand. */
  soldVerified: boolean;
  /** False only when the server says purchases are not safe to offer. Unknown (older server, no answer) is true, so nothing is blocked by silence. */
  purchasesOpen: { apple: boolean; google: boolean };
  /** True when the server says it has no sold price data or is still setting up. Scanning is not offered a promise then. */
  dataUnavailable: boolean;
  known: boolean;
}

export const UNKNOWN_STATE: ServerState = { soldVerified: false, purchasesOpen: { apple: true, google: true }, dataUnavailable: false, known: false };

export function interpretHealth(body: unknown): ServerState {
  if (!body || typeof body !== "object") return UNKNOWN_STATE;
  const b = body as { ready?: unknown; providers?: { soldVerified?: unknown; sold?: unknown; naming?: unknown }; purchasesOpen?: { apple?: unknown; google?: unknown } };
  const open = b.purchasesOpen;
  return {
    soldVerified: b.providers?.soldVerified === true,
    purchasesOpen: {
      apple: open?.apple === false ? false : true,
      google: open?.google === false ? false : true,
    },
    dataUnavailable: b.ready === false || b.providers?.sold === "unavailable",
    known: !!b.providers || !!open,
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
