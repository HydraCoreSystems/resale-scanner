import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Platform, Pressable, ScrollView, Text, View } from "react-native";
import { serverCheck, api } from "../src/api";
import { buyAndVerify, ifRestoreOpen } from "../src/server-gate";
import { DATA_COPY, PAUSED_COPY } from "../src/data-copy";
import { UNKNOWN_STATE, type ServerState } from "../src/server-state";
import { platformCopy } from "../src/platform-copy";
import { loadProductsState } from "../src/paywall-model";
import { purchases, type StoreProduct } from "../src/purchases";
import { useSession } from "../src/session";
import { colors, layout, space, type } from "../src/theme";
import { Button, Card, CheckMark, ErrorCard } from "../src/ui";

const benefits = () => [
  DATA_COPY.paywallBenefit,
  "A clear call at the tag price, after fees and shipping.",
  "Your scan history, saved for the register.",
];

const copy = platformCopy(Platform.OS === "android" ? "android" : "ios");

export default function Paywall() {
  const router = useRouter();
  const { entitlement, setEntitlement } = useSession();
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const storeBusy = useRef(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [server, setServer] = useState<ServerState>(UNKNOWN_STATE);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [pending, setPending] = useState<string | null>(null);
  const { syncPurchases } = useSession();

  const loadProducts = () => {
    setLoading(true);
    setLoadFailed(false);
    void loadProductsState(() => purchases.products()).then((r) => {
      setProducts(r.products);
      setLoadFailed(r.status === "error");
      setLoading(false);
    });
  };

  useEffect(() => {
    loadProducts();
    void serverCheck.recheck().then(setServer);
    // Owned purchases are rechecked whenever this screen opens, so a renewal never needs a Restore tap.
    void syncPurchases();
  }, []);

  // The server says when it cannot yet save purchases safely. Buying is closed then, before any charge happens.
  const storeKey = Platform.OS === "android" ? "google" : "apple";
  const purchasesClosed = !server.purchasesOpen[storeKey];
  const restoreClosed = !server.restoreOpen;

  const recheck = async () => {
    const state = await serverCheck.recheck();
    setServer((previous) => serverCheck.isCurrent(state) ? state : previous);
    return state;
  };

  const buy = async (id: string) => {
    if (storeBusy.current) return;
    storeBusy.current = true;
    setError(null);
    setBusyId(id);
    try {
      const gated = await buyAndVerify(recheck, storeKey, () => purchases.buy(id), api.purchase);
      if (!gated.sent) {
        setError(PAUSED_COPY.buyBlocked);
        return;
      }
      const { receipt, result: r } = gated.value;
      if (r.pending || !r.entitlement) {
        setPending(r.message ?? "Your payment is still pending. Scans are added as soon as it completes. Nothing was granted yet.");
        return;
      }
      await purchases.finish?.(receipt);
      setEntitlement(r.entitlement);
      router.back();
    } catch (e) {
      setError(e instanceof Error ? e.message : "The purchase status could not be confirmed.");
    } finally {
      storeBusy.current = false;
      setBusyId(null);
    }
  };

  const restore = async () => {
    if (storeBusy.current) return;
    storeBusy.current = true;
    setError(null);
    setBusyId("restore");
    try {
      const gated = await ifRestoreOpen(recheck, () => purchases.restore());
      if (!gated.sent) {
        setError(PAUSED_COPY.restoreBlocked);
        return;
      }
      const all = gated.value;
      let last = entitlement;
      for (const s of all) {
        const out = await api.purchase(s);
        if (out.pending || !out.entitlement) {
          setPending(out.message ?? "A payment is still pending.");
          continue;
        }
        last = out.entitlement;
        // Android: close out an owned pack or an unacknowledged plan the server has now accepted. A failure here must not undo the grant.
        await purchases.finishRestored?.(s).catch(() => {});
      }
      if (last) setEntitlement(last);
      if (all.length === 0) setError(copy.nothingToRestore);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Restore did not work.");
    } finally {
      storeBusy.current = false;
      setBusyId(null);
    }
  };

  return (
    <ScrollView contentContainerStyle={{ padding: layout.screenPad, paddingBottom: layout.sectionGap * 2 }}>
      <Text style={type.screenTitle}>{purchasesClosed ? "Your scans" : entitlement && entitlement.totalRemaining === 0 ? "You are out of scans" : "Get more scans"}</Text>
      <Text style={[type.body, { color: colors.muted, marginTop: space.sm }]}>{entitlement?.totalRemaining ?? 0} scans left right now.</Text>
      {entitlement ? (
        <Card style={{ marginTop: space.lg }}>
          <Text style={type.bodyStrong}>Your balances</Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            Free scans: {entitlement.freeRemaining}.{purchasesClosed ? "" : " The 5 free scans are a one time gift and do not come back."}
          </Text>
          <Text style={[type.small, { marginTop: space.xs }]}>
            Subscription scans: {entitlement.allowanceRemaining}.{purchasesClosed ? "" : " A subscription gives 100 scans in each 30 day window, starting with your first scan after the last window ended."}
            {entitlement.renewsOrExpires ? ` Current plan runs to ${new Date(entitlement.renewsOrExpires).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}.` : ""}
          </Text>
          <Text style={[type.small, { marginTop: space.xs }]}>Pack scans: {entitlement.packBalance}. They never expire and are used last.</Text>
          {purchasesClosed ? null : <Text style={[type.small, { marginTop: space.xs }]}>A scan is only used when you get a usable answer. No match, too few sales or a service problem gives it back.</Text>}
        </Card>
      ) : null}

      {purchasesClosed ? null : <View style={{ marginTop: space.xl, gap: space.md }}>
        {benefits().map((b) => (
          <View key={b} style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
            <CheckMark />
            <Text style={[type.body, { flex: 1 }]}>{b}</Text>
          </View>
        ))}
      </View>}

      <ErrorCard message={error} style={{ marginTop: space.xxl }} />
      {pending ? (
        <Card style={{ marginTop: space.lg }}>
          <Text style={type.bodyStrong}>Payment pending</Text>
          <Text style={[type.small, { marginTop: 6 }]}>{pending}</Text>
        </Card>
      ) : null}
      {purchasesClosed ? (
        <Card style={{ marginTop: space.xxl }}>
          <Text style={type.bodyStrong}>Purchases are paused</Text>
          <Text style={[type.small, { marginTop: 6 }]}>
            {server.answered ? PAUSED_COPY.purchaseBody : PAUSED_COPY.purchaseUnreachable}
            {restoreClosed ? " Restore purchases is paused too until the service is checked, so the button below is off for now." : " Restore purchases is available for earlier purchases."}
          </Text>
        </Card>
      ) : null}

      {purchasesClosed ? null : <View style={{ marginTop: space.xxl, gap: layout.cardGap }}>
        {loading ? (
          <Card style={{ alignItems: "center", padding: space.xl }}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[type.small, { marginTop: space.sm }]}>Asking the store for prices...</Text>
          </Card>
        ) : null}
        {!loading && (loadFailed || products.length === 0) ? (
          <Card>
            <Text style={type.bodyStrong}>The store did not send any prices</Text>
            <Text style={[type.small, { marginTop: 6 }]}>
              {loadFailed ? "The store could not be reached." : "Nothing is for sale right now."} Prices come only from the store, so none are shown. Nothing was charged.
            </Text>
            <Button label="Try again" kind="quiet" onPress={loadProducts} style={{ marginTop: space.md }} />
          </Card>
        ) : null}
        {products.map((p) => (
          <Card key={p.id}>
            <Text style={type.bodyStrong}>{p.title}</Text>
            <Text style={[type.priceFigure, { marginTop: 6 }]}>{p.priceText}</Text>
            <Text style={[type.small, { marginTop: 6 }]}>{p.detail}</Text>
            <Button label="Buy" onPress={() => void buy(p.id)} busy={busyId === p.id} disabled={busyId !== null || purchasesClosed} style={{ marginTop: space.lg }} />
          </Card>
        ))}
      </View>}

      <Button label="Restore purchases" kind="quiet" onPress={() => void restore()} busy={busyId === "restore"} disabled={busyId !== null || restoreClosed} style={{ marginTop: space.sm + 6 }} />

      <View style={{ marginTop: space.lg, gap: space.xs }}>
        {purchasesClosed ? null : (
          <>
            <Text style={[type.caption, { lineHeight: 18 }]}>{copy.renewalNotice}</Text>
            <Text style={[type.caption, { lineHeight: 18 }]}>Scan packs are one time purchases and do not expire.</Text>
          </>
        )}
        <Pressable accessibilityRole="button" onPress={() => router.push({ pathname: "/feedback", params: { context: "paywall" } })} style={{ minHeight: layout.minTouch, justifyContent: "center" }}>
          <Text style={[type.bodyStrong, { color: colors.accent }]}>Feedback status</Text>
        </Pressable>
        <Pressable accessibilityRole="button" onPress={() => router.push("/legal")} style={{ minHeight: layout.minTouch, justifyContent: "center" }}>
          <Text style={[type.bodyStrong, { color: colors.accent }]}>Privacy and terms</Text>
        </Pressable>
      </View>
    </ScrollView>
  );
}
