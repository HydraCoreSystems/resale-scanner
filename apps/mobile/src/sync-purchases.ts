import type { Entitlement } from "./api";

export interface SyncDeps {
  /** What the store says this phone owns right now. */
  owned(): Promise<string[]>;
  /** Sends one receipt to the server. */
  send(receipt: string): Promise<{ entitlement?: Entitlement; pending?: boolean }>;
  /** Closes out a purchase the server has accepted. A failure must never undo the grant. */
  close?(receipt: string): Promise<void>;
}

export interface SyncResult {
  entitlement: Entitlement | null;
  sent: number;
  failed: number;
  pending: number;
}

/**
 * Rechecks every purchase the store says the phone owns, so a renewal moves the stored expiry without a Restore tap.
 * Runs on launch and when the paywall opens. One bad receipt never stops the others.
 */
export async function syncOwnedPurchases(d: SyncDeps): Promise<SyncResult> {
  let owned: string[];
  try {
    owned = await d.owned();
  } catch {
    return { entitlement: null, sent: 0, failed: 0, pending: 0 };
  }
  let entitlement: Entitlement | null = null;
  let failed = 0;
  let pending = 0;
  for (const r of owned) {
    try {
      const out = await d.send(r);
      if (out.pending) pending++;
      else if (out.entitlement) {
        entitlement = out.entitlement;
        await d.close?.(r).catch(() => {});
      }
    } catch {
      failed++;
    }
  }
  return { entitlement, sent: owned.length, failed, pending };
}
