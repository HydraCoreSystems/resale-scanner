import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { syncOwnedPurchases } from "./sync-purchases";
import { purchases } from "./purchases";
import { serverCheck, ApiError, api, setSignedOutHandler, setToken, type DataSource, type Entitlement } from "./api";
import { ifRestoreOpen } from "./server-gate";

const TOKEN_KEY = "session-token";

interface Session {
  ready: boolean;
  signedIn: boolean;
  entitlement: Entitlement | null;
  /** True when the last read of the account failed with a dropped signal or a server error. The balance is then unknown, never zero. */
  unavailable: boolean;
  dataSources: Record<string, DataSource> | null;
  signIn: (identityToken: string, provider?: "apple" | "google") => Promise<void>;
  signOut: () => Promise<void>;
  refresh: () => Promise<void>;
  syncPurchases: () => Promise<void>;
  setEntitlement: (e: Entitlement) => void;
}

const Ctx = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [signedIn, setSignedIn] = useState(false);
  const [entitlement, setEntitlement] = useState<Entitlement | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [dataSources, setDataSources] = useState<Record<string, DataSource> | null>(null);

  const signOut = useCallback(async () => {
    setToken(null);
    await SecureStore.deleteItemAsync(TOKEN_KEY).catch(() => {});
    setSignedIn(false);
    setEntitlement(null);
    setUnavailable(false);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const me = await api.me();
      setEntitlement(me.entitlement);
      setDataSources(me.dataSources);
      setUnavailable(false);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) setUnavailable(true);
      throw e;
    }
  }, []);

  /** Rechecks owned store purchases so a renewal lands without a Restore tap. Quiet on every failure. */
  const syncPurchases = useCallback(async () => {
    // Gated here, in the one place every caller uses, so launch, sign in and paywall entry can never
    // send receipts to a server that will not grant them. The sync waits until that store is open.
    const gated = await ifRestoreOpen(() => serverCheck.recheck(), Platform.OS === "android" ? "google" : "apple", () => syncOwnedPurchases({
      owned: () => purchases.restore(),
      send: (receipt) => api.purchase(receipt),
      close: (receipt) => purchases.finishRestored?.(receipt) ?? Promise.resolve(),
    }));
    if (gated.sent && gated.value.entitlement) setEntitlement(gated.value.entitlement);
  }, []);

  useEffect(() => {
    setSignedOutHandler(() => {
      void signOut();
    });
    (async () => {
      try {
        const saved = await SecureStore.getItemAsync(TOKEN_KEY);
        if (saved) {
          setToken(saved);
          await refresh();
          setSignedIn(true);
          void syncPurchases();
        }
      } catch (e) {
        // A server that says the session is over signs out through the 401 handler. A dropped signal keeps the saved
        // session, so a short outage does not throw the shopper back to sign in.
        if (!(e instanceof ApiError) || e.status === 0 || e.status >= 500) {
          const saved = await SecureStore.getItemAsync(TOKEN_KEY).catch(() => null);
          if (saved) {
            setToken(saved);
            setSignedIn(true);
          }
        }
      } finally {
        setReady(true);
      }
    })();
  }, [refresh, signOut, syncPurchases]);

  const signIn = useCallback(async (identityToken: string, provider: "apple" | "google" = "apple") => {
    const r = await api.signIn(identityToken, provider);
    setToken(r.token);
    await SecureStore.setItemAsync(TOKEN_KEY, r.token);
    setEntitlement(r.entitlement);
    setDataSources(r.dataSources);
    setSignedIn(true);
    void syncPurchases();
  }, [syncPurchases]);

  const value = useMemo(
    () => ({ ready, signedIn, entitlement, unavailable, dataSources, signIn, signOut, refresh, syncPurchases, setEntitlement }),
    [ready, signedIn, entitlement, unavailable, dataSources, signIn, signOut, refresh, syncPurchases],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const v = useContext(Ctx);
  if (!v) throw new Error("SessionProvider missing");
  return v;
}
