import { DEFAULT_SETTINGS, type VerdictSettings } from "@rs/core";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import Constants from "expo-constants";
import { Alert, Linking, Platform, ScrollView, Share, Text, View } from "react-native";
import { accountCheck, api } from "../src/api";
import { accountActions } from "../src/account-actions";
import { balanceView } from "../src/balance";
import { UNKNOWN_STATE, type ServerState } from "../src/server-state";
import { RULES, parseSetting } from "../src/settings-validate";
import { manageSubscriptionsUrl } from "../src/platform-copy";
import { useSession } from "../src/session";
import { useVerdictSettings } from "../src/settings";
import { colors, layout, space, type } from "../src/theme";
import { Button, Card, ErrorCard, FieldBox, Pill, SectionLabel } from "../src/ui";

type Field = { key: keyof VerdictSettings; label: string; unit: "$" | "%"; help: string };

const FIELDS: Field[] = [
  { key: "feePercent", label: "Selling fee", unit: "%", help: "eBay's rate for most categories is 13.6% as of Nov 2026. Some categories differ." },
  { key: "shipping", label: "Your shipping cost", unit: "$", help: "What you expect to pay to ship one sale. It starts as a flat guess, so change it to fit what you sell." },
  { key: "buyerShipping", label: "Shipping the buyer pays", unit: "$", help: "eBay also charges its fee on this. Use 0 if you offer free shipping." },
  { key: "otherCosts", label: "Other costs per sale", unit: "$", help: "Packaging, supplies, promoted listings. Starts at 0." },
  { key: "minProfit", label: "Buy needs profit of at least", unit: "$", help: "Dollars you want left after fees, shipping and the tag." },
  { key: "minReturnPercent", label: "Buy needs return of at least", unit: "%", help: "Profit as a share of what you pay." },
];

export default function Settings() {
  const router = useRouter();
  const { settings, loaded, update } = useVerdictSettings();
  const { entitlement, signOut, unavailable } = useSession();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [problems, setProblems] = useState<Record<string, string>>({});
  const [door, setDoor] = useState<ServerState>(UNKNOWN_STATE);
  const [accountError, setAccountError] = useState<string | null>(null);
  const actions = accountActions(door);

  useEffect(() => {
    void accountCheck.recheck().then(setDoor);
  }, []);

  useEffect(() => {
    if (loaded) setDraft(Object.fromEntries(FIELDS.map((f) => [f.key, String(settings[f.key] ?? "")])));
  }, [loaded, settings]);

  const commit = (f: Field) => {
    const rule = RULES.find((r) => r.key === f.key);
    if (!rule) return;
    const r = parseSetting(draft[f.key] ?? "", rule);
    if (!r.ok) {
      // Keep the old value, show it again, and say why.
      setProblems((p) => ({ ...p, [f.key]: r.message }));
      setDraft((d) => ({ ...d, [f.key]: String(settings[f.key] ?? "") }));
      return;
    }
    setProblems((p) => ({ ...p, [f.key]: "" }));
    void update({ ...settings, [f.key]: r.value });
  };

  const exportData = async () => {
    setAccountError(null);
    try {
      const all = await api.exportAll();
      const share = () => Share.share({ message: JSON.stringify(all, null, 2), title: "2ndGlance export" });
      if (all.truncated || all.missingScans) {
        Alert.alert("Partial export", all.note, [
          { text: "Cancel", style: "cancel" },
          { text: "Share partial export", onPress: () => void share().catch(() => setAccountError("Could not share the export.")) },
        ]);
      } else await share();
    } catch (e) {
      setAccountError(e instanceof Error ? e.message : "Could not export. Try again.");
    }
  };
  const deleteAccount = () =>
    Alert.alert(
      "Delete your account?",
      "This removes your account and every saved scan from our server. It cannot be undone. It does not cancel a store subscription.",
      [
        { text: "Keep my account", style: "cancel" },
        {
          text: "Delete",
          style: "destructive",
          onPress: () => {
            setAccountError(null);
            void api
              .deleteAccount()
              .then(() => signOut())
              .catch((e: Error) => setAccountError(`${e.message} Check your account before trying again.`));
          },
        },
      ],
    );

  const paid = entitlement?.plan === "paid";

  return (
    <ScrollView
      contentContainerStyle={{ padding: layout.screenPad, paddingBottom: layout.sectionGap * 2 }}
      keyboardShouldPersistTaps="handled"
      automaticallyAdjustKeyboardInsets
    >
      <Text style={type.screenTitle}>Your call settings</Text>
      <Text style={[type.small, { marginTop: space.sm }]}>
        These change how the Buy, Close call and Pass answer is worked out. Calls need at least {settings.minSales} sold listings. Every number here is an estimate you control.
      </Text>

      <Card style={{ marginTop: space.xl, gap: space.xxl }}>
        {FIELDS.map((f) => (
          <View key={f.key}>
            <SectionLabel>{f.label}</SectionLabel>
            <FieldBox
              value={draft[f.key] ?? ""}
              onChangeText={(t) => setDraft((d) => ({ ...d, [f.key]: t }))}
              onEndEditing={() => commit(f)}
              keyboardType="decimal-pad"
              prefix={f.unit === "$" ? "$" : undefined}
              suffix={f.unit === "%" ? "%" : undefined}
              accessibilityLabel={f.label}
            />
            <Text style={[type.small, { marginTop: space.sm }]}>{f.help}</Text>
            <Text style={[type.small, { marginTop: 2 }]}>{RULES.find((r) => r.key === f.key)?.range}</Text>
            {problems[f.key] ? <Text style={[type.small, { marginTop: 2, color: colors.errorText }]}>{problems[f.key]}</Text> : null}
          </View>
        ))}
      </Card>

      <Button label="Reset to starting values" kind="quiet" onPress={() => void update(DEFAULT_SETTINGS)} style={{ marginTop: space.xl }} />

      <View style={{ marginTop: layout.sectionGap }}>
        <SectionLabel>Account</SectionLabel>
        <Card>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: space.md }}>
            <Text style={type.bodyStrong}>{paid ? "Subscribed" : "Free plan"}</Text>
            <Pill
              label={balanceView(entitlement, unavailable, door.scansOpen).text}
              ground={paid ? colors.accentTint : colors.field}
              textColor={paid ? colors.accent : colors.muted}
            />
          </View>
        </Card>
      </View>

      <View style={{ marginTop: space.md, gap: space.md }}>
        <Button label="Get more scans" onPress={() => router.push("/paywall")} />
        {Platform.OS === "android" && paid ? (
          <Button
            label="Manage subscription"
            kind="quiet"
            onPress={() => void Linking.openURL(manageSubscriptionsUrl("android", Constants.expoConfig?.android?.package)).catch(() => {})}
          />
        ) : null}
        <Button label="Privacy and terms" kind="quiet" onPress={() => router.push("/legal")} />
        {actions.note ? <Text style={type.body}>{actions.note}</Text> : null}
        <Button label="Send feedback or get help" kind="quiet" disabled={!actions.enabled} onPress={() => router.push({ pathname: "/feedback", params: { context: "settings" } })} />
        <Button label="Export my data" kind="quiet" disabled={!actions.enabled} onPress={() => void exportData()} />
        <ErrorCard message={accountError} />
        <Button label="Sign out" kind="quiet" onPress={() => void signOut()} />
        <Button
          label="Sign out of every device"
          kind="quiet"
          disabled={!actions.enabled}
          onPress={() => {
            setAccountError(null);
            void api
              .signOutEverywhere()
              .then(() => signOut())
              .catch((e: Error) => setAccountError(e.message));
          }}
        />
        <Button label="Delete my account" kind="dangerQuiet" disabled={!actions.enabled} onPress={deleteAccount} />
      </View>

      <Text style={[type.caption, { marginTop: space.lg }]}>
        When scanning is open, photos for scans go to an image matching service. They are not saved in your account. Scan results are saved to your account so you can find them again.
      </Text>
    </ScrollView>
  );
}
