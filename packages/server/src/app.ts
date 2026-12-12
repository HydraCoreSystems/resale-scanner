import { deletePage, privacyPage, termsPage } from "./legal-pages";
import { createHmac, randomBytes, randomUUID } from "node:crypto";
import { Hono, type Context, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { assessQuery, cleanRows, computeStats, type SoldRow } from "@rs/core";
import { GoogleNotConfiguredError, type IdentityVerifier, type Sessions } from "./auth";
import { PurchasePendingError, PurchaseUnavailableError, type GooglePlayVerifier } from "./google-play";
import { pickCandidates } from "./naming";
import type { BarcodeProvider, NamingProvider, SoldProvider } from "./providers/types";
import { VendorError } from "./providers/types";
import type { ServerStatus } from "./health";
import { entitlement, refundScan, spendScan, type SpendFrom } from "./quota";
import { PurchaseNotConfiguredError, packScans, type PurchaseVerifier, type VerifiedTransaction } from "./subscriptions";
import { decodeScanCursor, encodeScanCursor, type Account, type ScanCursor, type ScanRecord, type Store } from "./store";

export interface Deps {
  store: Store;
  naming: NamingProvider;
  barcode: BarcodeProvider;
  sold: SoldProvider;
  identity: IdentityVerifier;
  /** Sign in with Google. Left out, the Google route answers 503 and signs nobody in. */
  googleIdentity?: IdentityVerifier;
  sessions: Sessions;
  purchases: PurchaseVerifier;
  /** Google Play purchase verification. Left out, the Google Play route answers 503 and grants nothing. */
  googlePlay?: GooglePlayVerifier;
  /**
   * What the server can say about its own state, shown on GET /health. Also the durability guard: with a real
   * verifier configured but history held only in memory, purchases are refused so nobody pays into a store that
   * a cold start wipes. Left out (tests, local runs), nothing is guarded and /health says only ok.
   */
  status?: ServerStatus;
  /** A live round trip to the store. When given, ready is true only while it answers. */
  probe?: () => Promise<boolean>;
  /** How long the probe may take before the store counts as silent. Default 2500 ms. */
  probeTimeoutMs?: number;
  /** Secret that hashes network addresses for the feedback limit. Default: random per process. */
  rateSecret?: string;
  now?: () => Date;
  cacheTtlMs?: number;
}

/** Notes an hour from one network, and from everyone together. */
/** Most scans one export holds. The response says so when it cuts. */
const EXPORT_CAP = 5000;
const FEEDBACK_PER_NETWORK = 5;
const FEEDBACK_GLOBAL = 120;
const MAX_IMAGE_BYTES = 500 * 1024;
/** The most sold rows the vendor call asks for. When a search returns this many, more sales may exist. */
export const SOLD_ROW_LIMIT = 240;
const MAX_PRICE_CALLS = 4;
const MIN_SALES = 5;
const LOOKBACKS = [90, 365] as const;

type Env = { Variables: { account: Account } };

const err = (c: Context, status: 400 | 401 | 402 | 404 | 409 | 413 | 415 | 429 | 502 | 503, message: string) => c.json({ error: message }, status);

export function createApp(deps: Deps) {
  const app = new Hono<Env>();
  const now = deps.now ?? (() => new Date());
  const rateSecret = deps.rateSecret ?? randomBytes(32).toString("hex");
  const ttl = deps.cacheTtlMs ?? 24 * 3600 * 1000;

  const sources = () => ({
    naming: deps.naming.dataSource,
    barcode: deps.barcode.dataSource,
    sold: deps.sold.dataSource,
    purchases: deps.purchases.dataSource,
  });
  const newAccount = (keys: { appleSub?: string; googleSub?: string }): Account => ({
    id: randomUUID(),
    ...keys,
    createdAt: now().toISOString(),
    freeUsed: 0,
    subscription: null,
    monthUsed: 0,
    monthStart: null,
    packBalance: 0,
    seenTransactions: [],
  });

  // The store check: a bounded real round trip, remembered for 30 seconds when it answers and 5 when it does not,
  // so health cannot be used to burn the store's quota. Hosted only. Silent store means ready false.
  let probed: { at: number; ok: boolean } | undefined;
  let probing: Promise<boolean> | undefined;
  const storeAnswered = (): Promise<boolean> => {
    const probe = deps.probe;
    if (!probe) return Promise.resolve(true);
    if (probed && now().getTime() - probed.at < (probed.ok ? 30_000 : 5_000)) return Promise.resolve(probed.ok);
    probing ??= (async () => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let ok = false;
      try {
        ok = await Promise.race([probe(), new Promise<boolean>((r) => (timer = setTimeout(() => r(false), deps.probeTimeoutMs ?? 2500)))]);
      } catch {
        ok = false;
      }
      if (timer) clearTimeout(timer);
      probed = { at: now().getTime(), ok: ok === true };
      probing = undefined;
      return probed.ok;
    })();
    return probing;
  };
  const currentStatus = async (): Promise<ServerStatus | undefined> => {
    const st = deps.status;
    if (!st || !st.hosted || !deps.probe) return st;
    if (await storeAnswered()) return { ...st, storeAnswered: true };
    return { ...st, ready: false, storeAnswered: false, purchasesOpen: { apple: false, google: false } };
  };

  app.onError((e, c) => {
    console.error(`[server] request failed: ${e instanceof Error ? e.name : "error"}`);
    return c.json({ error: "The service had a problem. Nothing was charged. Try again soon." }, 500);
  });

  app.get("/health", async (c) => c.json((await currentStatus()) ?? { ok: true }));
  // Public pages for the store listing. They read the same status as /health, so they never promise what is paused.
  const pageState = async () => {
    const st = ((await currentStatus()) ?? {}) as { ready?: boolean; providers?: { sold?: string; soldVerified?: boolean }; purchasesOpen?: { apple?: boolean; google?: boolean } };
    const ready = st.ready === true;
    const scansOpen = ready && st.providers?.soldVerified === true && st.providers?.sold === "live";
    return { ready, scansOpen, purchasesOpen: scansOpen && (st.purchasesOpen?.apple === true || st.purchasesOpen?.google === true) };
  };
  app.get("/privacy", async (c) => c.html(privacyPage(await pageState())));
  app.get("/terms", async (c) => c.html(termsPage(await pageState())));
  app.get("/delete-account", async (c) => c.html(deletePage(await pageState())));

  /** Read, change, and save an account so that two requests at the same moment cannot overwrite each other. */
  async function mutate<T>(id: string, fn: (a: Account) => { save: boolean; value: T }): Promise<{ value: T; account: Account }> {
    for (let i = 0; i < 8; i++) {
      const a = await deps.store.getAccount(id);
      if (!a) throw new Error("account gone");
      const r = fn(a);
      if (!r.save) return { value: r.value, account: a };
      if (await deps.store.putAccountIfRev(a)) return { value: r.value, account: a };
    }
    throw new Error("busy");
  }
  const spend = (id: string) =>
    mutate(id, (a) => {
      const from = spendScan(a, now());
      return { save: from !== null, value: from };
    });
  const refund = (id: string, from: SpendFrom) =>
    mutate(id, (a) => {
      refundScan(a, from);
      return { save: true, value: null };
    });

  // A hosted server with no durable store or no session secret refuses everything, so nothing is created that a cold start loses.
  app.use("/v1/*", async (c, next) => {
    const st = await currentStatus();
    if (st && st.ready === false) {
      return err(c, 503, "The scan service is finishing setup. Nothing was charged. Try again soon.");
    }
    return next();
  });

  const requireScansOpen: MiddlewareHandler<Env> = async (c, next) => {
    const status = await currentStatus();
    if (status?.hosted && (status.ready !== true || status.providers?.sold !== "live" || status.providers?.soldVerified !== true)) {
      return err(c, 503, "Scanning is paused. No scan was used.");
    }
    return next();
  };

  const PAUSED = "Purchases are paused while the server finishes setting up saved history. Nothing was granted.";
  /** True when a real purchase verifier is on but history would only live in memory. */
  const purchasesPaused = (store: "apple" | "google") =>
    !!deps.status && deps.status.store === "memory" && deps.status.purchases[store] === "configured";

  /** Grants follow the same desk switches health shows. A hosted server grants nothing while purchases are closed for that store. */
  const requirePurchasesOpen = (store: "apple" | "google"): MiddlewareHandler<Env> => async (c, next) => {
    const st = await currentStatus();
    if (st?.hosted && st.purchasesOpen?.[store] !== true) return err(c, 503, "Purchases are paused. Nothing was granted.");
    return next();
  };

  app.post("/v1/auth/apple", async (c) => {
    const body = z.object({ identityToken: z.string().min(5) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Missing identity token.");
    let sub: string;
    try {
      sub = (await deps.identity.verify(body.data.identityToken)).sub;
    } catch {
      return err(c, 401, "Sign in with Apple could not be verified.");
    }
    let account = await deps.store.getAccountByApple(sub);
    if (!account) {
      account = newAccount({ appleSub: sub });
      await deps.store.putAccount(account);
    }
    return c.json({ token: await deps.sessions.issue(account.id), entitlement: entitlement(account, now()), dataSources: sources() });
  });

  // Sign in with Google. A Google account is keyed on the Google subject alone, under its own key, so it can never be
  // the same account as an Apple one. There is no linking between the two: a Google sign in creates and loads its own account.
  app.post("/v1/auth/google", async (c) => {
    const body = z.object({ idToken: z.string().min(5) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Missing identity token.");
    if (!deps.googleIdentity) return err(c, 503, "Sign in with Google is not switched on at the server yet.");
    let sub: string;
    try {
      sub = (await deps.googleIdentity.verify(body.data.idToken)).sub;
    } catch (e) {
      if (e instanceof GoogleNotConfiguredError) return err(c, 503, "Sign in with Google is not switched on at the server yet.");
      return err(c, 401, "Sign in with Google could not be verified.");
    }
    let account = await deps.store.getAccountByGoogle(sub);
    if (!account) {
      account = newAccount({ googleSub: sub });
      await deps.store.putAccount(account);
    }
    return c.json({ token: await deps.sessions.issue(account.id), entitlement: entitlement(account, now()), dataSources: sources() });
  });

  /** Feedback works without signing in, so a shopper stuck at the door can still reach the desk. */
  app.post("/v1/feedback", async (c) => {
    const body = z
      .object({ text: z.string().trim().min(3).max(2000), contact: z.string().trim().max(200).optional(), context: z.string().trim().max(60).optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Write a few words, up to 2000 characters.");
    // Limit by a keyed hash of the network address (never the address itself), plus one ceiling for everybody.
    const ip = (c.req.header("x-forwarded-for") ?? "").split(",")[0]?.trim() || c.req.header("x-real-ip") || "unknown";
    const who = createHmac("sha256", rateSecret).update(ip).digest("hex").slice(0, 24);
    const nowMs = now().getTime();
    if ((await deps.store.hit(`fb:${who}`, 3600, nowMs)) > FEEDBACK_PER_NETWORK || (await deps.store.hit("fb:all", 3600, nowMs)) > FEEDBACK_GLOBAL) {
      return err(c, 429, "Too many notes were sent just now. Please try again in about an hour.");
    }
    const h = c.req.header("Authorization") ?? "";
    const t = h.startsWith("Bearer ") ? await deps.sessions.check(h.slice(7)) : null;
    await deps.store.putFeedback({ id: randomUUID(), at: now().toISOString(), ...body.data, ...(t ? { accountId: t } : {}) });
    return c.json({ ok: true });
  });

  app.use("/v1/*", async (c, next) => {
    if (c.req.path === "/v1/auth/apple" || c.req.path === "/v1/auth/google" || c.req.path === "/v1/feedback") return next();
    const h = c.req.header("Authorization") ?? "";
    const token = h.startsWith("Bearer ") ? h.slice(7) : "";
    const t = token ? await deps.sessions.checkFull(token) : null;
    const account = t ? await deps.store.getAccount(t.sub) : undefined;
    if (!account || !t) return err(c, 401, "Please sign in again.");
    if (account.sessionsValidAfter && t.issuedAtMs < account.sessionsValidAfter) return err(c, 401, "Please sign in again.");
    c.set("account", account);
    return next();
  });

  app.get("/v1/me", (c) => {
    const a = c.get("account");
    return c.json({ accountId: a.id, entitlement: entitlement(a, now()), dataSources: sources() });
  });

  /** Ends every other session. The phone that asked signs in again. */
  app.post("/v1/auth/signout-all", async (c) => {
    const id = c.get("account").id;
    const stamp = Math.floor(now().getTime() / 1000) * 1000 + 1000;
    await mutate(id, (a) => {
      a.sessionsValidAfter = stamp;
      return { save: true, value: null };
    });
    return c.json({ ok: true });
  });

  /** Real account deletion: the account, its sign in keys and every saved scan are removed. */
  app.delete("/v1/me", async (c) => {
    const body = z.object({ confirm: z.literal(true) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Confirm the deletion first.");
    const a = c.get("account");
    await deps.store.deleteAccount(a.id);
    return c.json({
      ok: true,
      message:
        "Your account and saved scans are deleted. A store subscription is not cancelled by this. Cancel it in Google Play or the App Store so it does not renew.",
    });
  });

  /** Everything the app keeps about the account, as one download. */
  app.get("/v1/export", async (c) => {
    const a = c.get("account");
    const all: ScanRecord[] = [];
    let cursor: ScanCursor | undefined;
    let truncated = false;
    let missing = 0;
    // Pages by a value cursor of created time and scan id, so scans made in the same millisecond are never dropped
    // at a page edge, a deleted cursor scan cannot end the export, and scans added or removed while it runs cannot
    // shift a page into a duplicate or a skip. Sample data is left out exactly as in history. An index entry whose
    // record cannot be read is counted and said plainly, never treated as the end of the list. Not a snapshot: a
    // scan deleted before its page is read is gone, and a newer scan made during the export is not included.
    for (;;) {
      const page = await deps.store.scanPage(a.id, cursor, 100);
      missing += page.missing;
      for (const s of page.scans) {
        if (s.dataSource === "mock") continue;
        if (all.length >= EXPORT_CAP) { truncated = true; break; }
        all.push(s);
      }
      if (truncated || !page.hasMore || !page.nextCursor) break;
      cursor = page.nextCursor;
    }
    // Paging stops at the cap, so missing is only a floor then, and unreadable records mean the cap holds the
    // newest readable scans, never simply the newest scans.
    const capNote = truncated ? `This export holds your newest ${EXPORT_CAP} readable scans. Older scans were left out.` : "";
    const missingNote = missing ? `${truncated ? "At least " : ""}${missing} saved scan ${missing === 1 ? "record" : "records"} could not be read and ${missing === 1 ? "is" : "are"} not in this export.` : "";
    return c.json({
      exportedAt: now().toISOString(),
      account: { id: a.id, createdAt: a.createdAt, entitlement: entitlement(a, now()), purchasesApplied: a.seenTransactions.length },
      scanLimit: EXPORT_CAP,
      scansIncluded: all.length,
      missingScans: missing,
      missingScansComplete: !truncated,
      truncated,
      note: [capNote, missingNote].filter(Boolean).join(" ") || "This export holds every saved scan.",
      scans: all.map((s) => ({ ...summary(s), candidates: s.candidates, stats: s.stats ?? null, listings: s.listings ?? [], lookbackDays: s.lookbackDays ?? null })),
    });
  });

  // scans: start

  const outOfScans = (c: Context) =>
    err(c, 402, "You are out of scans. Pick up a scan pack or subscribe to keep scanning.");

  /** True when the bytes really are the image type the phone said they were. */
  function imageMatches(bytes: Buffer, mime: string): boolean {
    if (mime === "image/jpeg") return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (mime === "image/png") return bytes.length > 8 && bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    if (mime === "image/webp") return bytes.length > 12 && bytes.subarray(0, 4).toString("latin1") === "RIFF" && bytes.subarray(8, 12).toString("latin1") === "WEBP";
    return false;
  }

  const vendorDown = (e: unknown) => e instanceof VendorError && e.status === 503;

  app.post("/v1/scans/photo", requireScansOpen, async (c) => {
    const account = c.get("account");
    const body = z
      .object({ imageBase64: z.string().min(100), mime: z.enum(["image/jpeg", "image/png", "image/webp"]) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Send one JPG, PNG or WebP photo.");
    const bytes = Buffer.from(body.data.imageBase64, "base64");
    if (bytes.byteLength > MAX_IMAGE_BYTES) return err(c, 413, "Photo is over 500 KB. Shrink it and try again.");
    if (!imageMatches(bytes, body.data.mime)) return err(c, 415, "That file is not a real photo. Take a new one and try again.");

    const spent = await spend(account.id);
    if (!spent.value) return outOfScans(c);

    let matches;
    try {
      matches = await deps.naming.matchImage(new Uint8Array(bytes), body.data.mime);
    } catch (e) {
      await refund(account.id, spent.value);
      if (vendorDown(e)) return err(c, 503, "Photo matching is not available right now. You were not charged. You can type the item's words instead.");
      return err(c, 502, e instanceof VendorError ? "The photo match service did not answer. You were not charged." : "Could not read that photo. You were not charged.");
    }
    const cand = pickCandidates(matches);
    let from: SpendFrom | null = spent.value;
    let account2 = spent.account;
    if (cand.nothingSolid) {
      account2 = (await refund(account.id, spent.value)).account;
      from = null;
    }
    const scan: ScanRecord = {
      id: randomUUID(),
      accountId: account.id,
      createdAt: now().toISOString(),
      kind: "photo",
      candidates: cand.names,
      dataSource: deps.naming.dataSource,
      priceCalls: 0,
      spentFrom: from,
      ...(from === null ? { refundReason: "no solid match" } : {}),
    };
    await deps.store.putScan(scan);
    return c.json({
      scanId: scan.id,
      candidates: cand.names,
      nothingSolid: cand.nothingSolid,
      charged: from !== null,
      dataSource: scan.dataSource,
      entitlement: entitlement(account2, now()),
    });
  });

  app.post("/v1/scans/barcode", requireScansOpen, async (c) => {
    const account = c.get("account");
    const body = z.object({ code: z.string().regex(/^\d{8,14}$/) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "That does not look like a barcode number.");

    const spent = await spend(account.id);
    if (!spent.value) return outOfScans(c);

    let product;
    try {
      product = await deps.barcode.lookup(body.data.code);
    } catch (e) {
      await refund(account.id, spent.value);
      return err(c, vendorDown(e) ? 503 : 502, "The barcode lookup did not answer. You were not charged.");
    }
    if (!product) {
      const r = await refund(account.id, spent.value);
      return c.json({
        found: false,
        message: "That barcode is not in the database. Take a photo or type the item's words. You were not charged.",
        entitlement: entitlement(r.account, now()),
      });
    }
    const names = [product.title];
    const alt = [product.brand, product.model].filter(Boolean).join(" ");
    if (alt && !product.title.toLowerCase().includes(alt.toLowerCase())) names.push(alt);
    const scan: ScanRecord = {
      id: randomUUID(),
      accountId: account.id,
      createdAt: now().toISOString(),
      kind: "barcode",
      code: body.data.code,
      candidates: names,
      dataSource: deps.barcode.dataSource,
      priceCalls: 0,
      spentFrom: spent.value,
    };
    await deps.store.putScan(scan);
    return c.json({ found: true, scanId: scan.id, candidates: names, charged: true, dataSource: scan.dataSource, entitlement: entitlement(spent.account, now()) });
  });

  /** Typed words with no photo or code. Charged like any other scan, and refunded if the sales are thin. */
  app.post("/v1/scans/text", requireScansOpen, async (c) => {
    const account = c.get("account");
    const body = z.object({ words: z.string().trim().min(3).max(120) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Type at least a few words for the item.");
    const spent = await spend(account.id);
    if (!spent.value) return outOfScans(c);
    const scan: ScanRecord = {
      id: randomUUID(),
      accountId: account.id,
      createdAt: now().toISOString(),
      kind: "text",
      candidates: [body.data.words],
      dataSource: deps.sold.dataSource,
      priceCalls: 0,
      spentFrom: spent.value,
    };
    await deps.store.putScan(scan);
    return c.json({ scanId: scan.id, candidates: scan.candidates, charged: true, dataSource: scan.dataSource, entitlement: entitlement(spent.account, now()) });
  });

  // scans: price

  async function soldRows(keyword: string, days: number): Promise<{ rows: SoldRow[]; cached: boolean; fetchedAt: number }> {
    const key = `${deps.sold.id}|${days}|${keyword.toLowerCase().replace(/\s+/g, " ").trim()}`;
    const hit = await deps.store.getCache(key);
    if (hit && now().getTime() - hit.fetchedAt < ttl) return { rows: hit.rows, cached: true, fetchedAt: hit.fetchedAt };
    const rows = await deps.sold.fetchSold({ keyword, lookbackDays: days });
    await deps.store.putCache(key, { rows, fetchedAt: now().getTime(), vendor: deps.sold.id });
    return { rows, cached: false, fetchedAt: now().getTime() };
  }

  app.post("/v1/scans/:id/price", requireScansOpen, async (c) => {
    const account = c.get("account");
    const scan = await deps.store.getScan(c.req.param("id"));
    if (!scan || scan.accountId !== account.id) return err(c, 404, "Scan not found.");
    const body = z
      .object({ words: z.string().trim().min(3).max(120), wholeItem: z.boolean().optional() })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Confirm or type the item's words first.");
    if (scan.priceCalls >= MAX_PRICE_CALLS) return err(c, 429, "That is enough tries for one scan. Start a new scan.");

    const words = body.data.words;
    const check = assessQuery(words);
    if (!check.ok) {
      if (scan.spentFrom) {
        await refund(account.id, scan.spentFrom);
        scan.spentFrom = null;
        scan.refundReason = "needs brand and model";
        await deps.store.putScan(scan);
      }
      return err(c, 400, "Add the brand and the model number so sold prices can be matched to your item.");
    }
    let usedDays: number = LOOKBACKS[0];
    let cleaned: SoldRow[] = [];
    let cached = true;
    let rawMax = 0;
    let fetchedAt = now().getTime();
    let note: string | undefined;
    let haveFirst = false;
    for (const days of LOOKBACKS) {
      let got;
      try {
        got = await soldRows(words, days);
      } catch (e) {
        if (!haveFirst) {
          if (scan.spentFrom) {
            await refund(account.id, scan.spentFrom);
            scan.spentFrom = null;
            scan.refundReason = "service failure";
            await deps.store.putScan(scan);
          }
          if (vendorDown(e)) return err(c, 503, "Sold price data is not available right now. You were not charged.");
          const msg = e instanceof VendorError && e.status === 429 ? "Sold price data is at its limit right now. You were not charged. Try again later." : "The sold price service did not answer. You were not charged. Try again.";
          return err(c, 502, msg);
        }
        note = `The longer look back could not be loaded, so this shows the last ${usedDays} days only.`;
        break;
      }
      cached = cached && got.cached;
      fetchedAt = Math.min(fetchedAt, got.fetchedAt);
      rawMax = Math.max(rawMax, got.rows.length);
      const cutoff = new Date(now().getTime() - days * 86400000).toISOString().slice(0, 10);
      const inWindow = got.rows.filter((r) => r.soldDate.slice(0, 10) >= cutoff);
      cleaned = cleanRows(inWindow, { query: words, wholeItem: body.data.wholeItem ?? true }).rows;
      usedDays = days;
      haveFirst = true;
      if (cleaned.length >= MIN_SALES) break;
    }

    cleaned.sort((a, b) => b.soldDate.localeCompare(a.soldDate));
    const stats = computeStats(cleaned);
    const thin = stats.count < MIN_SALES;

    // Charge only for value. Thin or empty answers are free. A scan refunded earlier is charged now if it turned out solid.
    let acct = account;
    if (thin && scan.spentFrom) {
      acct = (await refund(account.id, scan.spentFrom)).account;
      scan.spentFrom = null;
      scan.refundReason = stats.count === 0 ? "no sales found" : "too few sales";
    } else if (!thin && scan.spentFrom === null) {
      const again = await spend(account.id);
      if (!again.value) return outOfScans(c);
      scan.spentFrom = again.value;
      scan.refundReason = undefined;
      acct = again.account;
    } else {
      acct = (await deps.store.getAccount(account.id)) ?? account;
    }

    // The previous verdict belongs to the previous set of comps.
    delete scan.call;
    scan.confirmedWords = words;
    scan.stats = stats;
    scan.listings = cleaned;
    scan.lookbackDays = usedDays;
    scan.priceCalls += 1;
    scan.note = note;
    scan.possiblyMore = rawMax >= SOLD_ROW_LIMIT;
    scan.fetchedAt = new Date(fetchedAt).toISOString();
    if (deps.sold.dataSource === "mock") scan.dataSource = "mock";
    await deps.store.putScan(scan);

    return c.json({
      scanId: scan.id,
      words,
      stats,
      listings: scan.listings,
      lookbackDays: usedDays,
      thin,
      charged: scan.spentFrom !== null,
      note: note ?? null,
      possiblyMore: scan.possiblyMore,
      rowLimit: SOLD_ROW_LIMIT,
      cached,
      fetchedAt: scan.fetchedAt,
      dataSource: deps.sold.dataSource,
      entitlement: entitlement(acct, now()),
    });
  });

  // history

  const summary = (s: ScanRecord) => ({
    id: s.id,
    createdAt: s.createdAt,
    kind: s.kind,
    name: s.confirmedWords ?? s.candidates[0] ?? "Unnamed scan",
    median: s.stats && s.stats.count >= MIN_SALES ? s.stats.median : null,
    count: s.stats?.count ?? null,
    tagPrice: s.tagPrice ?? null,
    call: s.call ?? null,
    dataSource: s.dataSource,
    charged: s.spentFrom !== null,
  });

  app.get("/v1/scans", async (c) => {
    const limit = Math.min(100, Math.max(1, Math.floor(Number(c.req.query("limit") ?? 50) || 50)));
    const raw = c.req.query("cursor");
    const before = c.req.query("before");
    const marker = raw ?? before;
    const accountId = c.get("account").id;
    let cursor: ScanCursor | undefined;
    if (marker !== undefined) {
      const value = marker.split(".")[0]!;
      if (deps.sessions.historyMarker(accountId, value) === marker) cursor = decodeScanCursor(value);
      // Older apps return nextBefore unchanged. Accept legacy ISO times only in before.
      else if (raw === undefined && z.string().datetime({ offset: true }).safeParse(marker).success && Number.isFinite(Date.parse(marker))) {
        cursor = { createdAtMs: Date.parse(marker), id: "" };
      }
      if (!cursor || (raw !== undefined && before !== undefined)) return err(c, 400, "Invalid history page marker. Start from the top of your history.");
    }
    // Sample data never reaches a customer's history, in any build, and neither sample rows nor unreadable records
    // may shorten a page or end the list early: keep reading until the page is full or the index really ends.
    const rows: ScanRecord[] = [];
    let hasMore = false;
    let missingScans = 0;
    for (;;) {
      const page = await deps.store.scanPage(c.get("account").id, cursor, limit - rows.length);
      missingScans += page.missing;
      rows.push(...page.scans.filter((s) => s.dataSource !== "mock"));
      hasMore = page.hasMore;
      if (!page.nextCursor) break;
      cursor = page.nextCursor;
      if (rows.length >= limit || !hasMore) break;
    }
    const nextCursor = hasMore && cursor ? deps.sessions.historyMarker(accountId, encodeScanCursor(cursor)) : null;
    return c.json({ scans: rows.map(summary), nextCursor, nextBefore: nextCursor, missingScans });
  });

  app.get("/v1/scans/:id", async (c) => {
    const s = await deps.store.getScan(c.req.param("id"));
    if (!s || s.accountId !== c.get("account").id) return err(c, 404, "Scan not found.");
    return c.json({
      ...summary(s),
      candidates: s.candidates,
      stats: s.stats ?? null,
      listings: s.listings ?? [],
      lookbackDays: s.lookbackDays ?? null,
      note: s.note ?? null,
      possiblyMore: s.possiblyMore ?? false,
      fetchedAt: s.fetchedAt ?? null,
      thin: s.stats ? s.stats.count < MIN_SALES : false,
    });
  });

  app.patch("/v1/scans/:id", async (c) => {
    const s = await deps.store.getScan(c.req.param("id"));
    if (!s || s.accountId !== c.get("account").id) return err(c, 404, "Scan not found.");
    const body = z
      .object({ tagPrice: z.number().min(0).max(100000), call: z.enum(["buy", "close_call", "pass", "not_enough_sales"]) })
      .safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Bad tag price or call.");
    s.tagPrice = body.data.tagPrice;
    s.call = body.data.call;
    await deps.store.putScan(s);
    return c.json(summary(s));
  });

  app.delete("/v1/scans/:id", async (c) => {
    const s = await deps.store.getScan(c.req.param("id"));
    if (!s || s.accountId !== c.get("account").id) return err(c, 404, "Scan not found.");
    await deps.store.deleteScan(s.id);
    return c.json({ ok: true });
  });

  // purchases

  /**
   * Applies a verified purchase once. A store transaction is recorded in a global ledger first, so it can belong to one
   * account only, and then applied to that account inside a compare and set, so a double tap or a second phone cannot
   * grant it twice.
   */
  const grant = async (account: Account, tx: VerifiedTransaction): Promise<Account | "owned_elsewhere"> => {
    const owner = await deps.store.claimTransaction(tx.transactionId, account.id);
    if (owner !== account.id) return "owned_elsewhere";
    const r = await mutate(account.id, (a) => {
      if (a.seenTransactions.includes(tx.transactionId)) return { save: false, value: null };
      a.seenTransactions.push(tx.transactionId);
      const scans = packScans(tx.productId);
      if (scans > 0) a.packBalance += scans;
      if (tx.expiresAt) {
        const cur = a.subscription ? new Date(a.subscription.expiresAt).getTime() : 0;
        if (new Date(tx.expiresAt).getTime() > cur) a.subscription = { productId: tx.productId, expiresAt: tx.expiresAt };
      }
      return { save: true, value: null };
    });
    return r.account;
  };
  const ELSEWHERE = "That purchase already belongs to a different account. Sign in with the account that made it.";

  // Apple purchases

  app.post("/v1/purchases", requirePurchasesOpen("apple"), async (c) => {
    const account = c.get("account");
    const body = z.object({ signedTransaction: z.string().min(5) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Missing purchase receipt.");
    if (purchasesPaused("apple")) return err(c, 503, PAUSED);
    let tx;
    try {
      tx = await deps.purchases.verify(body.data.signedTransaction);
    } catch (e) {
      if (e instanceof PurchaseNotConfiguredError) return err(c, 503, "Purchases are not switched on at the server yet.");
      return err(c, 400, "That purchase could not be verified.");
    }
    const out = await grant(account, tx);
    if (out === "owned_elsewhere") return err(c, 409, ELSEWHERE);
    return c.json({ entitlement: entitlement(out, now()) });
  });

  // Google Play purchases. Verified with Google; the phone's word alone grants nothing.
  app.post("/v1/purchases/google", requirePurchasesOpen("google"), async (c) => {
    const account = c.get("account");
    const body = z.object({ productId: z.string().min(3).max(100), purchaseToken: z.string().min(5).max(4096) }).safeParse(await c.req.json().catch(() => null));
    if (!body.success) return err(c, 400, "Missing purchase receipt.");
    if (!deps.googlePlay) return err(c, 503, "Purchases are not switched on at the server yet.");
    if (purchasesPaused("google")) return err(c, 503, PAUSED);
    let tx;
    try {
      tx = await deps.googlePlay.verify(body.data.productId, body.data.purchaseToken);
    } catch (e) {
      if (e instanceof PurchaseNotConfiguredError) return err(c, 503, "Purchases are not switched on at the server yet.");
      if (e instanceof PurchasePendingError) return c.json({ pending: true, message: "Your payment is still pending. Scans are added as soon as it completes. Nothing was granted yet." }, 202);
      if (e instanceof PurchaseUnavailableError) return err(c, 502, "Google Play did not answer. You were not charged twice. Try again in a minute.");
      return err(c, 400, "That purchase could not be verified.");
    }
    const out = await grant(account, tx);
    if (out === "owned_elsewhere") return err(c, 409, ELSEWHERE);
    return c.json({ entitlement: entitlement(out, now()) });
  });

  return app;
}
