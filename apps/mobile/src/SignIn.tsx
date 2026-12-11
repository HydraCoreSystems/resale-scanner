import * as AppleAuthentication from "expo-apple-authentication";
import { useEffect, useState } from "react";
import { Platform, ScrollView, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { API_URL } from "./api";
import { EXAMPLE, dataCopy } from "./data-copy";
import FeedbackForm from "./FeedbackForm";
import { PRIVACY, TERMS } from "./legal-text";
import GoogleButton from "./GoogleButton";
import { GoogleSignInFailure, googleIdToken, realGoogleSignIn } from "./google-signin";
import { fetchServerState, UNKNOWN_STATE, type ServerState } from "./server-state";
import { useSession } from "./session";
import { signInRoute } from "./signin-route";
import { colors, radius, shadow, space, type } from "./theme";
import { Button, Card, ErrorCard, SamplePill, money } from "./ui";

export default function SignIn() {
  const { signIn } = useSession();
  const { height } = useWindowDimensions();
  const provider = signInRoute(Platform.OS);
  const [appleOk, setAppleOk] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [lookAround, setLookAround] = useState(false);
  const [panel, setPanel] = useState<null | "legal" | "feedback">(null);
  const [server, setServer] = useState<ServerState>(UNKNOWN_STATE);

  useEffect(() => {
    void fetchServerState(API_URL).then(setServer);
  }, []);

  const copy = dataCopy(server.soldVerified);
  const STEPS: { lead: string; rest: string }[] = [
    { lead: "Name the item.", rest: "A photo, a barcode, or typed words." },
    { lead: copy.stepTwoLead, rest: copy.stepTwoRest },
    { lead: "Get the call.", rest: "Buy, Close call, or Pass at the tag price, after fees and shipping." },
  ];

  useEffect(() => {
    if (provider === "apple") void AppleAuthentication.isAvailableAsync().then(setAppleOk);
  }, [provider]);

  // Android route. The account is keyed on Google's id only. No name or email is read.
  const withGoogle = async () => {
    setError(null);
    setBusy(true);
    try {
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

  const dev = async () => {
    setError(null);
    setBusy(true);
    try {
      await signIn("dev:phil");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Sign in failed.");
    } finally {
      setBusy(false);
    }
  };

  if (panel === "legal" || panel === "feedback") {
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

  if (lookAround) {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.page }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, paddingHorizontal: 24, paddingTop: 24 }}>
          <Text style={type.screenTitle}>{EXAMPLE.title}</Text>
          <SamplePill source="mock" style={{ marginTop: space.md }} />
          <Text style={[type.small, { marginTop: space.md }]}>{EXAMPLE.banner}</Text>
          <Card style={{ marginTop: space.lg, gap: space.sm }}>
            <Text style={type.bodyStrong}>{EXAMPLE.itemName}</Text>
            <Text style={type.small}>Middle sold price</Text>
            <Text style={type.priceFigure}>{money(EXAMPLE.median)}</Text>
            <Text style={type.body}>
              Range {money(EXAMPLE.low)} to {money(EXAMPLE.high)}, from {EXAMPLE.saleCount} sales
            </Text>
            <Text style={type.body}>
              {EXAMPLE.tagLabel} {money(EXAMPLE.tagPrice)}. Call: {EXAMPLE.callLabel}
            </Text>
          </Card>
          <Text style={[type.body, { marginTop: space.lg }]}>{EXAMPLE.explain}</Text>
          <Text style={[type.small, { marginTop: space.md }]}>{EXAMPLE.limits}</Text>
          <View style={{ marginTop: space.xl }}>
            <Button label="Back to sign in" onPress={() => setLookAround(false)} />
          </View>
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
          {copy.intro}
        </Text>
        <View style={{ alignSelf: "flex-start", marginTop: space.lg, backgroundColor: colors.freePill, borderRadius: radius.pill, paddingVertical: 8, paddingHorizontal: 14 }}>
          <Text style={type.freePillText}>You get 5 free scans in total. They do not renew. No card needed.</Text>
        </View>

        <Card style={{ marginTop: 28, gap: 14 }}>
          {STEPS.map((s, i) => (
            <View key={s.lead} style={{ flexDirection: "row", alignItems: "flex-start", gap: space.md }}>
              <View style={{ width: 28, height: 28, borderRadius: radius.pill, backgroundColor: colors.accentTint, alignItems: "center", justifyContent: "center" }}>
                <Text style={type.stepNumber}>{i + 1}</Text>
              </View>
              <Text style={[type.body, { flex: 1, paddingTop: 2 }]}>
                <Text style={type.bodyStrong}>{s.lead}</Text> {s.rest}
              </Text>
            </View>
          ))}
        </Card>

        {server.dataUnavailable ? (
          <Card style={{ marginTop: 28 }}>
            <Text style={type.bodyStrong}>Sold price data is not available right now</Text>
            <Text style={[type.small, { marginTop: space.xs }]}>Scans cannot finish until it is back, and a scan that cannot finish is never charged. You can still sign in.</Text>
          </Card>
        ) : null}
        <ErrorCard message={error} style={{ marginTop: 28 }} />
        <View style={{ marginTop: 28, gap: space.md }}>
          {provider === "google" ? <GoogleButton onPress={() => void withGoogle()} disabled={busy} /> : null}
          {provider === "apple" && appleOk ? (
            <AppleAuthentication.AppleAuthenticationButton
              buttonType={AppleAuthentication.AppleAuthenticationButtonType.CONTINUE}
              buttonStyle={AppleAuthentication.AppleAuthenticationButtonStyle.BLACK}
              cornerRadius={radius.button}
              style={{ height: 56 }}
              onPress={withApple}
            />
          ) : null}
          <Button label="Look around first" kind="quiet" onPress={() => setLookAround(true)} />
          {__DEV__ ? <Button label="Dev sign in (test builds only)" kind="quiet" onPress={dev} busy={busy} /> : null}
        </View>

        <View style={{ flex: 1, minHeight: space.xxl }} />
        <Text style={[type.caption, { textAlign: "center", marginBottom: space.xxl }]}>
          A photo goes to an image matching service for one scan and is not saved in your account. Scan results are saved to your account so you can find them again.
        </Text>
        <Text style={[type.caption, { textAlign: "center", marginBottom: space.xxl }]} onPress={() => setPanel("legal")}>
          Privacy and terms
        </Text>
        <Text style={[type.caption, { textAlign: "center", marginBottom: space.xxl, color: colors.accent }]} onPress={() => setPanel("feedback")}>
          Trouble signing in? Tell us
        </Text>
      </ScrollView>
    </SafeAreaView>
  );
}
