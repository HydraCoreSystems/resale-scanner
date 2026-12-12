import * as AppleAuthentication from "expo-apple-authentication";
import { useEffect, useState } from "react";
import { Platform, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { accountCheck, serverCheck } from "./api";
import { PAUSED_COPY } from "./data-copy";
import { signInView, signInAvailable } from "./signin-view";
import FeedbackForm from "./FeedbackForm";
import { PRIVACY, TERMS } from "./legal-text";
import GoogleButton from "./GoogleButton";
import { GOOGLE_WEB_CLIENT_ID, GoogleSignInFailure, googleIdToken, realGoogleSignIn } from "./google-signin";
import { UNKNOWN_STATE, type ServerState } from "./server-state";
import { accountClosedCopy, scansClosedCopy } from "./server-gate";
import { useSession } from "./session";
import { signInRoute } from "./signin-route";
import { colors, radius, shadow, space, type } from "./theme";
import { Button, Card, ErrorCard } from "./ui";

export default function SignIn() {
  const { signIn } = useSession();
  const { height } = useWindowDimensions();
  const provider = signInRoute(Platform.OS);
  const [appleOk, setAppleOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<null | "legal" | "feedback">(null);
  const [server, setServer] = useState<ServerState>(UNKNOWN_STATE);
  const [account, setAccount] = useState<ServerState>(UNKNOWN_STATE);

  useEffect(() => {
    void serverCheck.recheck().then(setServer);
    void accountCheck.recheck().then(setAccount);
  }, []);

  const deviceReady = provider === "google" ? !!GOOGLE_WEB_CLIENT_ID.trim() : appleOk;
  const available = signInAvailable(account, provider, deviceReady);
  const view = available ? signInView(server, account) : signInView(server, UNKNOWN_STATE);

  useEffect(() => {
    if (provider === "apple") void AppleAuthentication.isAvailableAsync().then(setAppleOk).catch(() => setAppleOk(false));
  }, [provider]);

  // Android route. The account is keyed on Google's id only. No name or email is read.
  const withGoogle = async () => {
    setError(null);
    setBusy(true);
    try {
      const door = await accountCheck.recheck();
      setAccount(door);
      if (!door.accountOpen) throw new Error(accountClosedCopy(door));
      if (!signInAvailable(door, provider, deviceReady)) throw new Error("Sign in is unavailable on this device.");
      await signIn(await googleIdToken(realGoogleSignIn()), "google");
    } catch (e) {
      if (!(e instanceof GoogleSignInFailure && e.cancelled)) setError(e instanceof Error ? e.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  const withApple = async () => {
    setError(null);
    setBusy(true);
    try {
      const door = await accountCheck.recheck();
      setAccount(door);
      if (!door.accountOpen) throw new Error(accountClosedCopy(door));
      if (!signInAvailable(door, provider, deviceReady)) throw new Error("Sign in is unavailable on this device.");
      // No name or email requested. The account is keyed on Apple's private id only.
      const cred = await AppleAuthentication.signInAsync({ requestedScopes: [] });
      if (!cred.identityToken) throw new Error("Apple did not return a sign in token.");
      await signIn(cred.identityToken);
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (code !== "ERR_REQUEST_CANCELED") setError(e instanceof Error ? e.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  if (panel === "legal" || (panel === "feedback" && account.accountOpen)) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.page }}>
        <ScrollView contentContainerStyle={{ padding: 24 }} keyboardShouldPersistTaps="handled">
          {panel === "feedback" ? (
            <FeedbackForm context="signin" onDone={() => setPanel(null)} />
          ) : (
            [...PRIVACY, ...TERMS].map((x) => (
              <View key={x.head} style={{ marginBottom: space.lg }}>
                <Text style={type.bodyStrong}>{x.head}</Text>
                <Text style={[type.body, { marginTop: space.xs }]}>{x.body}</Text>
              </View>
            ))
          )}
          <Button label="Back to sign in" kind="quiet" onPress={() => setPanel(null)} style={{ marginTop: space.lg }} />
        </ScrollView>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.page }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: height * 0.12 - 40 > 0 ? height * 0.12 - 40 : 12 }}>
        <View
          style={[
            { width: 60, height: 60, borderRadius: radius.tile, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
            shadow.card,
          ]}
        >
          <Text style={type.tileLetters}>2G</Text>
        </View>
        <Text style={[type.wordmark, { marginTop: space.lg }]}>2ndGlance</Text>
        <Text style={[type.body, { color: colors.muted, marginTop: space.md }]}>
          {view.intro}
        </Text>
        {view.showFreePill ? (
          <View style={{ alignSelf: "flex-start", marginTop: space.lg, backgroundColor: colors.freePill, borderRadius: radius.pill, paddingVertical: 8, paddingHorizontal: 14 }}>
            <Text style={type.freePillText}>You get 5 free scans in total. They do not renew. No card needed.</Text>
          </View>
        ) : null}

        {view.steps.length > 0 ? <Card style={{ marginTop: 28, gap: 14 }}>
          {view.steps.map((s, i) => (
            <View key={s.lead} style={{ flexDirection: "row", alignItems: "flex-start", gap: space.md }}>
              <View style={{ width: 28, height: 28, borderRadius: radius.pill, backgroundColor: colors.accentTint, alignItems: "center", justifyContent: "center" }}>
                <Text style={type.stepNumber}>{i + 1}</Text>
              </View>
              <Text style={[type.body, { flex: 1, paddingTop: 2 }]}>
                <Text style={type.bodyStrong}>{s.lead}</Text> {s.rest}
              </Text>
            </View>
          ))}
        </Card> : null}

        {!server.scansOpen ? (
          <Card style={{ marginTop: 28 }}>
            <Text style={type.bodyStrong}>Scanning is paused</Text>
            <Text style={[type.small, { marginTop: space.xs }]}>
              {scansClosedCopy(server)}
            </Text>
          </Card>
        ) : null}
        <ErrorCard message={error} style={{ marginTop: 28 }} />
        {!available ? (
          <Card style={{ marginTop: 28 }}>
            <Text style={type.bodyStrong}>{PAUSED_COPY.accountTitle}</Text>
            <Text style={[type.small, { marginTop: space.xs }]}>{account.accountOpen ? "Sign in is unavailable on this device." : accountClosedCopy(account)}</Text>
            <Button
              label="Check again"
              kind="quiet"
              style={{ marginTop: space.md }}
              onPress={() => {
                void serverCheck.recheck().then(setServer);
                void accountCheck.recheck().then(setAccount);
              }}
            />
          </Card>
        ) : null}
        <View style={{ marginTop: 28, gap: space.md }}>
          {account.accountOpen && provider === "google" && available ? <GoogleButton onPress={() => void withGoogle()} disabled={busy} /> : null}
          {account.accountOpen && provider === "apple" && available ? (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={radius.button}
              style={{ height: 56 }}
              onPress={withApple}
            />
          ) : null}
        </View>

        <View style={{ flex: 1, minHeight: space.xxl }} />
        <Text style={[type.caption, { textAlign: "center", marginBottom: space.xxl }]}>
          {view.footnote}
        </Text>
        <Text style={[type.caption, { textAlign: "center", marginBottom: space.xxl }]} onPress={() => setPanel("legal")}>
          Privacy and terms
        </Text>
        {account.accountOpen ? (
          <Text style={[type.caption, { textAlign: "center", marginBottom: space.xxl, color: colors.accent }]} onPress={() => setPanel("feedback")}>
            Trouble signing in? Tell us
          </Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
