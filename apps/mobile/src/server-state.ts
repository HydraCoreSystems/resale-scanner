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
  /** True when a server answered at all. An older server answering only ok true is answered but not known, never "could not reach". */
  answered: boolean;
  /** Scans are promised only when the server is ready, sold data is live and the desk has verified it. */
  scansOpen: boolean;
  /**
   * Restore and the sync of earlier purchases, per store. Open only when the server is ready, that store's verifier is
   * configured and the desk has verified the purchase chain, because the server grants nothing otherwise. A closed
   * door is never shown as an enabled button.
   */
  restoreOpen: { apple: boolean; google: boolean };
  /**
   * Sign in, history, export, deletion, sign out of every device and feedback. Needs a server that says ready exactly true
   * together with storeAnswered exactly true, which means its store really answered a write and a read just now. It does not need sold data or purchases to be verified.
   */
  accountOpen: boolean;
  signInConfigured?: { apple: boolean; google: boolean };
}

export const UNKNOWN_STATE: ServerState = { soldVerified: false, purchasesOpen: { apple: false, google: false }, dataUnavailable: false, known: false, answered: false, scansOpen: false, restoreOpen: { apple: false, google: false }, accountOpen: false };

export function interpretHealth(body: unknown): ServerState {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ...UNKNOWN_STATE, answered: true };
  const b = body as { signIn?: { apple?: unknown; google?: unknown }; ready?: unknown; storeAnswered?: unknown; providers?: { soldVerified?: unknown; sold?: unknown; naming?: unknown }; purchasesOpen?: { apple?: unknown; google?: unknown }; purchases?: { apple?: unknown; google?: unknown } };
  const open = b.purchasesOpen;
  // ready counts only with storeAnswered exactly true: the server just wrote and read its store. An older server that
  // reports ready from variable presence alone, or a malformed answer, is not ready here, so every door stays closed.
  const ready = b.ready === true && b.storeAnswered === true;
  const soldVerified = b.providers?.soldVerified === true;
  const dataUnavailable = b.ready === false || b.providers?.sold === "unavailable";
  const known = [b.providers, open].some((value) => value != null && typeof value === "object" && !Array.isArray(value));
  // Ready must be exactly true. A missing ready, or the word true as text, is closed.
  const scansOpen = known && ready && soldVerified && b.providers?.sold === "live";
  return {
    soldVerified,
    purchasesOpen: {
      apple: scansOpen && open?.apple === true,
      google: scansOpen && open?.google === true,
    },
    dataUnavailable,
    known,
    answered: true,
    scansOpen,
    restoreOpen: {
      apple: known && ready && b.purchases?.apple === "configured" && open?.apple === true,
      google: known && ready && b.purchases?.google === "configured" && open?.google === true,
    },
    accountOpen: known && ready,
    signInConfigured: { apple: b.signIn?.apple === "configured", google: b.signIn?.google === "configured" },
  };
}

export async function fetchServerState(apiUrl: string, doFetch: typeof fetch = fetch, timeoutMs = 6000): Promise<ServerState> {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await doFetch(`${apiUrl.replace(/\/+$/, "")}/health`, { signal: ctl.signal, headers: { "Cache-Control": "no-cache" } });
    // A server that answers with an error was reached. Only silence is unreachable.
    if (!res.ok) return { ...UNKNOWN_STATE, answered: true };
    const body = await res.json().catch(() => null);
    return body && typeof body === "object" ? interpretHealth(body) : { ...UNKNOWN_STATE, answered: true };
  } catch {
    return UNKNOWN_STATE;
  } finally {
    clearTimeout(timer);
  }
}

/** Only the newest started check can authorize a request or supply the displayed state. */
export function createServerCheck(fetchState: () => Promise<ServerState>) {
  let generation = 0;
  let latest: Promise<ServerState>;
  let current: ServerState = UNKNOWN_STATE;
  return {
    async recheck(): Promise<ServerState> {
      const id = ++generation;
      current = UNKNOWN_STATE;
      latest = fetchState().then((state) => {
        if (id !== generation) return latest;
        current = { ...state };
        return current;
      });
      return latest;
    },
    isCurrent(state: ServerState): boolean {
      return state === current;
    },
  };
}
