import { useEffect, useState } from "react";
import { Text, View } from "react-native";
import { accountCheck, api } from "./api";
import { PAUSED_COPY } from "./data-copy";
import { accountClosedCopy } from "./server-gate";
import { UNKNOWN_STATE, type ServerState } from "./server-state";
import { colors, space, type } from "./theme";
import { Button, Card, ErrorCard, WordsField } from "./ui";

/** Works signed out when the server is ready. When it is not, the form is not shown and nothing is sent. */
export default function FeedbackForm({ context = "app", onDone }: { context?: string; onDone?: () => void }) {
  const [door, setDoor] = useState<ServerState>(UNKNOWN_STATE);
  const [checked, setChecked] = useState(false);
  const [text, setText] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  useEffect(() => {
    void accountCheck.recheck().then((s) => {
      setDoor(s);
      setChecked(true);
    });
  }, []);

  const send = async () => {
    setBusy(true);
    setError(null);
    try {
      await api.feedback(text.trim(), context, contact.trim() || undefined);
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not send. Try again.");
    } finally {
      setBusy(false);
    }
  };

  if (!checked) return <Card><Text style={type.body}>Checking the service...</Text></Card>;
  if (!door.accountOpen) {
    return (
      <Card>
        <Text style={type.bodyStrong}>{PAUSED_COPY.accountTitle}</Text>
        <Text style={[type.small, { marginTop: space.xs }]}>{accountClosedCopy(door)}</Text>
        {onDone ? <Button label="Done" onPress={onDone} style={{ marginTop: space.lg }} /> : null}
      </Card>
    );
  }
  if (sent) {
    return (
      <Card>
        <Text style={type.bodyStrong}>Thank you. We got it.</Text>
        {onDone ? <Button label="Done" onPress={onDone} style={{ marginTop: space.lg }} /> : null}
      </Card>
    );
  }
  return (
    <View style={{ gap: space.md }}>
      <Text style={type.body}>Tell us what went wrong or what would help. Do not include passwords or card numbers.</Text>
      <WordsField value={text} onChangeText={setText} maxLength={2000} placeholder="What happened?" accessibilityLabel="Your message" style={{ minHeight: 120 }} />
      <Text style={type.small}>{text.trim().length} of 2000</Text>
      <WordsField value={contact} onChangeText={setContact} maxLength={200} placeholder="Email or phone, only if you want a reply" accessibilityLabel="How to reach you" />
      <ErrorCard message={error} />
      <Button label="Send" onPress={() => void send()} busy={busy} disabled={text.trim().length < 3} />
      <Text style={[type.caption, { color: colors.muted }]}>Sent to the 2ndGlance desk. Kept up to 180 days.</Text>
    </View>
  );
}
