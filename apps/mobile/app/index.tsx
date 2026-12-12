import { CameraView, useCameraPermissions } from "expo-camera";
import * as ImageManipulator from "expo-image-manipulator";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useRef, useState } from "react";
import { AppState, Linking, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { serverCheck, ApiError, api } from "../src/api";
import type { ServerState } from "../src/server-state";
import { ifScansOpen, scansClosedCopy } from "../src/server-gate";
import { useSession } from "../src/session";
import { WORDS_MAX, wordsCount, wordsProblem } from "../src/words";
import { colors, layout, opacity, radius, space, type } from "../src/theme";
import { Button, Card, ErrorCard, FieldBox } from "../src/ui";

const MAX_BYTES = 480 * 1024; // the photo match service takes 500 KB at most
const CORNER_ARM = 26;
const CORNER_THICK = 4;

async function shrinkToLimit(uri: string): Promise<string> {
  const attempts: { width: number; compress: number }[] = [
    { width: 1000, compress: 0.6 },
    { width: 900, compress: 0.45 },
    { width: 800, compress: 0.35 },
    { width: 640, compress: 0.3 },
  ];
  for (const a of attempts) {
    const out = await ImageManipulator.manipulateAsync(uri, [{ resize: { width: a.width } }], {
      compress: a.compress,
      format: ImageManipulator.SaveFormat.JPEG,
      base64: true,
    });
    const b64 = out.base64 ?? "";
    if (b64.length * 0.75 <= MAX_BYTES) return b64;
  }
  throw new Error("Could not make the photo small enough. Try again closer to the item.");
}

/** Four corner marks and a label. Never blocks touches. */
function FramingGuide({ mode }: { mode: "photo" | "barcode" }) {
  const { width } = useWindowDimensions();
  const w = mode === "photo" ? width * 0.8 : width * 0.84;
  const h = mode === "photo" ? w * 0.62 : 120;
  const corner = { position: "absolute" as const, width: CORNER_ARM, height: CORNER_ARM, borderColor: colors.scrimText };
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, { alignItems: "center", justifyContent: "center" }]}>
      <View style={{ width: w, height: h }}>
        <View style={[corner, { top: 0, left: 0, borderTopWidth: CORNER_THICK, borderLeftWidth: CORNER_THICK, borderTopLeftRadius: radius.guide }]} />
        <View style={[corner, { top: 0, right: 0, borderTopWidth: CORNER_THICK, borderRightWidth: CORNER_THICK, borderTopRightRadius: radius.guide }]} />
        <View style={[corner, { bottom: 0, left: 0, borderBottomWidth: CORNER_THICK, borderLeftWidth: CORNER_THICK, borderBottomLeftRadius: radius.guide }]} />
        <View style={[corner, { bottom: 0, right: 0, borderBottomWidth: CORNER_THICK, borderRightWidth: CORNER_THICK, borderBottomRightRadius: radius.guide }]} />
        {mode === "barcode" ? (
          <View style={{ position: "absolute", left: 0, right: 0, top: h / 2 - 1, height: 2, backgroundColor: colors.goldLine }} />
        ) : null}
      </View>
      <View style={styles.guideLabel}>
        <Text style={type.chromeLabel}>{mode === "photo" ? "Center the item" : "Fit the barcode in the frame"}</Text>
      </View>
    </View>
  );
}

export default function ScanScreen() {
  const router = useRouter();
  const { entitlement, setEntitlement } = useSession();
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState<"photo" | "barcode">("photo");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [typed, setTyped] = useState("");
  const [typing, setTyping] = useState(false);
  const [server, setServer] = useState<ServerState | null>(null);
  const camera = useRef<CameraView>(null);

  // Rechecked every time this screen is entered, never carried over from sign in or an earlier visit.
  // Null means the check has not answered yet, and that is closed too. A saved session changes nothing here.
  const recheck = useCallback(async () => {
    const next = await serverCheck.recheck();
    setServer((previous) => serverCheck.isCurrent(next) ? next : previous);
    return next;
  }, []);
  useFocusEffect(
    useCallback(() => {
      const refresh = () => {
        setServer(null);
        void recheck();
      };
      refresh();
      const subscription = AppState.addEventListener("change", (state) => {
        if (state === "active") refresh();
      });
      return () => subscription.remove();
    }, [recheck]),
  );
  const lastCode = useRef<string>("");

  const fail = useCallback(
    (e: unknown) => {
      if (e instanceof ApiError && e.status === 402) {
        router.push("/paywall");
        return;
      }
      setNotice(e instanceof Error ? e.message : "Something went wrong. Try again.");
    },
    [router],
  );

  const goConfirm = (scanId: string, solid: boolean) => router.push({ pathname: "/confirm", params: { scanId, solid: solid ? "1" : "0" } });

  const takePhoto = async () => {
    if (busy || !camera.current || !server?.scansOpen) return;
    setBusy(true);
    setNotice(null);
    try {
      // Fresh check before the camera even fires, so no photo is taken for, or sent to, a closed server.
      const gated = await ifScansOpen(recheck, async (state) => {
        if (!serverCheck.isCurrent(state) || !camera.current) throw new Error(scansClosedCopy(state));
        const shot = await camera.current.takePictureAsync({ quality: 0.8, skipProcessing: false });
        if (!shot?.uri) throw new Error("The camera did not return a photo.");
        return api.scanPhoto(state, await shrinkToLimit(shot.uri), "image/jpeg");
      });
      if (!gated.sent) return;
      const r = gated.value;
      setEntitlement(r.entitlement);
      goConfirm(r.scanId, !r.nothingSolid);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const onCode = async (data: string) => {
    if (busy || data === lastCode.current || !server?.scansOpen) return;
    lastCode.current = data;
    setBusy(true);
    setNotice(null);
    try {
      const gated = await ifScansOpen(recheck, (state) => api.scanBarcode(state, data));
      if (!gated.sent) {
        lastCode.current = "";
        return;
      }
      const r = gated.value;
      setEntitlement(r.entitlement);
      if (!r.found) {
        setNotice(r.message);
        lastCode.current = "";
        return;
      }
      goConfirm(r.scanId, true);
    } catch (e) {
      lastCode.current = "";
      fail(e);
    } finally {
      setBusy(false);
    }
  };

  const lookUpTyped = async () => {
    const problem = wordsProblem(typed);
    if (problem) {
      setNotice(problem);
      return;
    }
    if (!server?.scansOpen) return;
    setBusy(true);
    setNotice(null);
    try {
      const gated = await ifScansOpen(recheck, (state) => api.scanText(state, typed.trim()));
      if (!gated.sent) return;
      const r = gated.value;
      setEntitlement(r.entitlement);
      goConfirm(r.scanId, true);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  };


  // Closed comes before the camera and before any permission ask. History, settings and balances stay reachable.
  if (!server?.scansOpen) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.page, padding: layout.screenPad, justifyContent: "center", gap: layout.cardGap }}>
        <Text style={type.screenTitle}>Scanning is paused</Text>
        <Text style={type.body}>{server === null ? "Checking the service. No scan is sent and nothing is charged while this checks." : scansClosedCopy(server)}</Text>
        <Button label="Check again" onPress={() => { setServer(null); void recheck(); }} />
        <View style={{ flexDirection: "row", gap: space.md }}>
          <Button label="History" kind="quiet" onPress={() => router.push("/history")} style={{ flex: 1 }} />
          <Button label="Settings" kind="quiet" onPress={() => router.push("/settings")} style={{ flex: 1 }} />
          <Button label="Scans" kind="quiet" onPress={() => router.push("/paywall")} style={{ flex: 1 }} />
        </View>
        <ErrorCard message={notice} />
      </SafeAreaView>
    );
  }
  if (!permission) return <View style={{ flex: 1, backgroundColor: colors.page }} />;
  if (!permission.granted) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.page, padding: layout.screenPad, justifyContent: "center", gap: layout.cardGap }}>
        <Text style={type.screenTitle}>Camera access</Text>
        <Text style={type.body}>The camera reads barcodes and takes the photo that names an item. When scanning is open, photos for scans go to an image matching service. They are not saved in your account.</Text>
        <Button label="Continue" onPress={() => void ifScansOpen(recheck, async (state) => {
          if (!serverCheck.isCurrent(state)) return;
          await requestPermission().catch(fail);
        })} />
        {permission.canAskAgain === false ? (
          <Button label="Open phone settings" kind="quiet" onPress={() => void Linking.openSettings().catch(() => {})} />
        ) : null}
        <Button label="Type the item instead" kind="quiet" onPress={() => setTyping(true)} />
        <View style={{ flexDirection: "row", gap: space.md }}>
          <Button label="History" kind="quiet" onPress={() => router.push("/history")} style={{ flex: 1 }} />
          <Button label="Settings" kind="quiet" onPress={() => router.push("/settings")} style={{ flex: 1 }} />
          <Button label="Scans" kind="quiet" onPress={() => router.push("/paywall")} style={{ flex: 1 }} />
        </View>
        {typing ? (
          <Card>
            <TypedBox typed={typed} setTyped={setTyped} onGo={lookUpTyped} busy={busy} />
          </Card>
        ) : null}
        <ErrorCard message={notice} />
      </SafeAreaView>
    );
  }

  const left = entitlement?.totalRemaining;
  return (
    <View style={{ flex: 1, backgroundColor: colors.cameraGround }}>
      <CameraView
        ref={camera}
        style={StyleSheet.absoluteFill}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "upc_a", "upc_e"] }}
        onBarcodeScanned={mode === "barcode" ? (e) => void onCode(e.data) : undefined}
      />
      {!typing ? <FramingGuide mode={mode} /> : null}
      <SafeAreaView style={{ flex: 1, justifyContent: "space-between" }} pointerEvents="box-none">
        <View style={{ margin: space.lg }} pointerEvents="box-none">
          <View style={styles.topBar}>
            <Pressable accessibilityRole="button" accessibilityLabel="History" onPress={() => router.push("/history")} style={styles.topLinkBox}>
              <Text style={type.chromeLink}>History</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Scans left" onPress={() => router.push("/paywall")} hitSlop={8}>
              <View style={styles.countPill}>
                <Text style={type.chromePill}>{left === undefined ? "Scans" : `${left} ${left === 1 ? "scan" : "scans"} left`}</Text>
              </View>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityLabel="Settings" onPress={() => router.push("/settings")} style={[styles.topLinkBox, { alignItems: "flex-end" }]}>
              <Text style={type.chromeLink}>Settings</Text>
            </Pressable>
          </View>
          <ErrorCard message={notice} compact style={{ marginTop: space.md }} />
        </View>

        <View style={{ paddingHorizontal: layout.screenPad, paddingBottom: space.lg, gap: space.lg }} pointerEvents="box-none">
          {typing ? (
            <Card style={{ borderRadius: radius.sheetTop }}>
              <TypedBox typed={typed} setTyped={setTyped} onGo={lookUpTyped} busy={busy} />
            </Card>
          ) : null}

          {!typing && mode === "photo" ? (
            <View style={{ alignItems: "center" }}>
              <Pressable
                accessibilityLabel="Take photo"
                accessibilityRole="button"
                onPress={takePhoto}
                disabled={busy}
                style={[styles.shutter, busy && { opacity: opacity.disabled }]}
              >
                <View style={styles.shutterInner} />
              </Pressable>
              <Text style={[type.shutterWord, { marginTop: space.sm }]}>Scan</Text>
            </View>
          ) : null}
          {!typing && mode === "barcode" && busy ? (
            <View style={{ alignItems: "center" }}>
              <View style={styles.lookingUp}>
                <Text style={type.lookingUp}>Looking up</Text>
              </View>
            </View>
          ) : null}

          <View style={styles.segmented}>
            {(["photo", "barcode", "type"] as const).map((m) => {
              const on = m === "type" ? typing : !typing && mode === m;
              return (
                <Pressable
                  key={m}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on }}
                  onPress={() => {
                    if (m === "type") setTyping(true);
                    else {
                      setTyping(false);
                      setMode(m);
                    }
                  }}
                  style={[styles.segment, on && { backgroundColor: colors.accent }]}
                >
                  <Text style={on ? type.segmentOn : type.segment}>{m === "photo" ? "Photo" : m === "barcode" ? "Barcode" : "Type"}</Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      </SafeAreaView>
    </View>
  );
}

function TypedBox({ typed, setTyped, onGo, busy }: { typed: string; setTyped: (s: string) => void; onGo: () => void; busy: boolean }) {
  return (
    <View style={{ gap: space.md }}>
      <FieldBox
        value={typed}
        onChangeText={setTyped}
        placeholder="Brand, name, model number"
        maxLength={WORDS_MAX + 40}
        height={56}
        inputStyle={type.body}
        autoCapitalize="none"
        returnKeyType="search"
        onSubmitEditing={onGo}
        accessibilityLabel="Item words"
      />
      <Text style={type.small}>{wordsProblem(typed) && typed.trim().length > 0 ? wordsProblem(typed) : wordsCount(typed)}</Text>
      <Button label="Look it up" onPress={onGo} busy={busy} disabled={wordsProblem(typed) !== null} />
    </View>
  );
}

const styles = StyleSheet.create({
  topBar: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    backgroundColor: colors.barGround,
    borderRadius: radius.button,
    paddingVertical: 10,
    paddingHorizontal: space.lg,
  },
  topLinkBox: { minHeight: layout.minTouch, minWidth: 72, justifyContent: "center" },
  countPill: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingVertical: 6, paddingHorizontal: space.md },
  guideLabel: { backgroundColor: colors.chipGround, borderRadius: radius.pill, paddingVertical: 6, paddingHorizontal: space.md, marginTop: space.lg },
  segmented: { flexDirection: "row", backgroundColor: colors.chipGround, borderRadius: radius.pill, padding: 4 },
  segment: { flex: 1, height: layout.minTouch, borderRadius: radius.pill, alignItems: "center", justifyContent: "center" },
  shutter: { width: 84, height: 84, borderRadius: radius.pill, borderWidth: 4, borderColor: colors.scrimText, alignItems: "center", justifyContent: "center" },
  shutterInner: { width: 64, height: 64, borderRadius: radius.pill, backgroundColor: colors.scrimText },
  lookingUp: { backgroundColor: colors.chipGround, borderRadius: radius.pill, paddingVertical: space.md, paddingHorizontal: space.xl },
});
