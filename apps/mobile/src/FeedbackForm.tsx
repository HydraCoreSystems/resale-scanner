import { Text } from "react-native";
import { space, type } from "./theme";
import { Button, Card } from "./ui";

export default function FeedbackForm({ onDone }: { onDone?: () => void }) {
  return (
    <Card>
      <Text style={type.body}>Feedback is paused while the service is checked.</Text>
      {onDone ? <Button label="Done" onPress={onDone} style={{ marginTop: space.lg }} /> : null}
    </Card>
  );
}
