import { useState } from "react";
import { Text, View } from "react-native";
import { api } from "./api";
import { colors, space, type } from "./theme";
import { Button, Card, ErrorCard, WordsField } from "./ui";

/** Works signed out, so someone stuck at the door can still reach us. */
export default function FeedbackForm({ context, onDone }: { context: string; onDone?: () => void }) {
  const [text, setText] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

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
