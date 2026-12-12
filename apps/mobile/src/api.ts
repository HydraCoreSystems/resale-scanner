import Constants from "expo-constants";
import type { SoldRow, SoldStats } from "@rs/core";
import { parsePlayReceipt } from "./play-receipt";
import { createServerCheck, fetchServerState, type ServerState } from "./server-state";
import { accountClosedCopy, ifAccountOpen, scansClosedCopy } from "./server-gate";

const extra = (Constants.expoConfig?.extra ?? {}) as { apiUrl?: string };
/** Longest a call may take. Price lookups can widen the window, so they get longer than the rest. */
export const REQUEST_TIMEOUT_MS = 30000;
export const API_URL = process.env.EXPO_PUBLIC_API_URL || extra.apiUrl || "https://resale-scanner-server.vercel.app";

export interface Entitlement {
  plan: "free" | "paid";
  freeRemaining: number;
  allowanceRemaining: number;
  packBalance: number;
  totalRemaining: number;
  renewsOrExpires: string | null;
}

export type DataSource = "real" | "mock";

/** True when a response carries sample data anywhere in its source fields. The app refuses it instead of showing it. */
export function sendsSampleData(json: unknown): boolean {
  if (!json || typeof json !== "object") return false;
  const o = json as { dataSource?: unknown; dataSources?: Record<string, unknown>; scans?: { dataSource?: unknown }[] };
  if (o.dataSource === "mock") return true;
  if (o.dataSources && Object.values(o.dataSources).includes("mock")) return true;
  return !!o.scans?.some((x) => x?.dataSource === "mock");
}

export interface NameResult {
  scanId: string;
  candidates: string[];
  nothingSolid?: boolean;
  /** False when the scan was refunded because nothing usable came back. */
  charged?: boolean;
  dataSource: DataSource;
  entitlement: Entitlement;
}

export type BarcodeResult =
  | ({ found: true } & NameResult)
  | { found: false; message: string; entitlement: Entitlement };

export interface PriceResult {
  scanId: string;
  words: string;
  stats: SoldStats;
  listings: SoldRow[];
  lookbackDays: number;
  thin: boolean;
  charged: boolean;
  /** A plain sentence about the numbers, for example that the look back stayed short. */
  note: string | null;
  /** True when the vendor returned as many sales as it ever returns, so more may exist. */
  possiblyMore: boolean;
  rowLimit: number;
  cached: boolean;
  fetchedAt: string | null;
  dataSource: DataSource;
  entitlement: Entitlement;
}

export interface ScanSummary {
  id: string;
  createdAt: string;
  kind: "photo" | "barcode" | "text";
  name: string;
  median: number | null;
  count: number | null;
  tagPrice: number | null;
  call: string | null;
  dataSource: DataSource;
}

export interface ScanDetail extends ScanSummary {
  candidates: string[];
  stats: SoldStats | null;
  listings: SoldRow[];
  lookbackDays: number | null;
  note: string | null;
  possiblyMore: boolean;
  fetchedAt: string | null;
  thin: boolean;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

let sessionToken: string | null = null;
let onSignedOut: (() => void) | null = null;
export const setToken = (t: string | null) => {
  sessionToken = t;
};
export const setSignedOutHandler = (fn: () => void) => {
  onSignedOut = fn;
};

async function request<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? (init.body ? "POST" : "GET"),
      headers: {
        "content-type": "application/json",
        ...(sessionToken ? { authorization: `Bearer ${sessionToken}` } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (e) {
    if (e instanceof Error && e.name === "TimeoutError") {
      throw new ApiError("The scan service is taking too long. Check your history and account before trying again.", 0);
    }
    throw new ApiError("No signal to the scan service. Check your connection and try again.", 0);
  }
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (res.status === 401 && path !== "/v1/auth/apple" && path !== "/v1/auth/google") onSignedOut?.();
  if (!res.ok) throw new ApiError(json.error ?? "Something went wrong. Try again.", res.status);
  if (sendsSampleData(json)) throw new ApiError("The server sent sample data. This app never shows sample data, so nothing was used or saved.", 502);
  return json as T;
}

export const serverCheck = createServerCheck(() => fetchServerState(API_URL));
/** Its own check, so an account call can never invalidate the state a scan in progress was authorized with. */
export const accountCheck = createServerCheck(() => fetchServerState(API_URL));

function assertScanAllowed(state: ServerState) {
  if (!state.scansOpen || !serverCheck.isCurrent(state)) throw new Error(scansClosedCopy(state));
}

/**
 * Every call that touches the account (sign in, saved scans, export, deletion, feedback) rechecks the server first and
 * sends nothing unless it says ready exactly true. An older server, silence or a server still being set up gets no request.
 */
async function account<T>(call: () => Promise<T>): Promise<T> {
  const gated = await ifAccountOpen(() => accountCheck.recheck(), call);
  if (!gated.sent) throw new ApiError(accountClosedCopy(gated.server), 503);
  return gated.value;
}

export const api = {
  signIn: (identityToken: string, provider: "apple" | "google" = "apple") =>
    account(() => request<{ token: string; entitlement: Entitlement; dataSources: Record<string, DataSource> }>(
      provider === "google" ? "/v1/auth/google" : "/v1/auth/apple",
      { body: provider === "google" ? { idToken: identityToken } : { identityToken } },
    )),
  me: () => account(() => request<{ accountId: string; entitlement: Entitlement; dataSources: Record<string, DataSource> }>("/v1/me")),
  // These four spend a scan. The gate is checked here, not only in a screen, so a deep link or a resumed screen
  // cannot reach the server while scanning is closed.
  scanPhoto: (state: ServerState, imageBase64: string, mime: "image/jpeg") => {
    assertScanAllowed(state);
    return request<NameResult>("/v1/scans/photo", { body: { imageBase64, mime } });
  },
  scanBarcode: (state: ServerState, code: string) => {
    assertScanAllowed(state);
    return request<BarcodeResult>("/v1/scans/barcode", { body: { code } });
  },
  scanText: (state: ServerState, words: string) => {
    assertScanAllowed(state);
    return request<NameResult>("/v1/scans/text", { body: { words } });
  },
  price: (state: ServerState, scanId: string, words: string, wholeItem = true) => {
    assertScanAllowed(state);
    return request<PriceResult>(`/v1/scans/${scanId}/price`, { body: { words, wholeItem } });
  },
  history: async (cursor?: string) => {
    const r = await account(() => request<{ scans: ScanSummary[]; nextCursor?: string | null; nextBefore: string | null; missingScans?: number }>(`/v1/scans?limit=50${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`));
    // A server without the value cursor would silently end history at page one. Refuse it plainly instead.
    if (!Array.isArray(r.scans) || !(r.nextCursor === null || (typeof r.nextCursor === "string" && r.nextCursor.length > 0 && r.nextCursor !== cursor))
      || typeof r.missingScans !== "number" || !Number.isSafeInteger(r.missingScans) || r.missingScans < 0) throw new ApiError("Your history needs a newer service than the one that answered. Nothing was changed. Try again later.", 502);
    return { ...r, nextCursor: r.nextCursor, missingScans: r.missingScans };
  },
  exportAll: async () => {
    const r = await account(() => request<{
      scans: unknown[]; scansIncluded: number; missingScans: number; missingScansComplete: boolean; truncated: boolean; note: string;
    }>("/v1/export"));
    if (!Array.isArray(r.scans) || r.scans.length !== r.scansIncluded || !Number.isSafeInteger(r.missingScans)
      || r.missingScans < 0 || typeof r.truncated !== "boolean" || r.missingScansComplete !== !r.truncated
      || typeof r.note !== "string" || !r.note.trim()) {
      throw new ApiError("The service could not confirm the export contents. Nothing was shared.", 502);
    }
    return r;
  },
  deleteAccount: () => account(() => request<{ ok: true; message: string }>("/v1/me", { method: "DELETE", body: { confirm: true } })),
  signOutEverywhere: () => account(() => request<{ ok: true }>("/v1/auth/signout-all", { method: "POST", body: {} })),
  feedback: (text: string, context: string, contact?: string) =>
    account(() => request<{ ok: true }>("/v1/feedback", { body: { text, context, ...(contact ? { contact } : {}) } })),
  scan: (id: string) => account(() => request<ScanDetail>(`/v1/scans/${id}`)),
  saveCall: (id: string, tagPrice: number, call: string) =>
    account(() => request<ScanSummary>(`/v1/scans/${id}`, { method: "PATCH", body: { tagPrice, call } })),
  remove: (id: string) => account(() => request<{ ok: true }>(`/v1/scans/${id}`, { method: "DELETE" })),
  /**
   * An Apple signed transaction goes to the Apple route unchanged. A Google Play receipt goes to the Google Play
   * route. Once the store returns a receipt, submit it even if new purchases have since paused.
   */
  purchase: async (receipt: string) => {
    const play = parsePlayReceipt(receipt);
    try {
      return await (play
        ? request<{ entitlement?: Entitlement; pending?: boolean; message?: string }>("/v1/purchases/google", { body: { productId: play.productId, purchaseToken: play.purchaseToken } })
        : request<{ entitlement?: Entitlement; pending?: boolean; message?: string }>("/v1/purchases", { body: { signedTransaction: receipt } }));
    } catch {
      throw new Error("We could not verify the store receipt. Try Restore purchases when the service is ready.");
    }
  },
};
