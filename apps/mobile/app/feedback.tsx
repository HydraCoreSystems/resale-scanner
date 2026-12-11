import { useLocalSearchParams, useRouter } from "expo-router";
import { ScrollView } from "react-native";
import FeedbackForm from "../src/FeedbackForm";
import { layout } from "../src/theme";

export default function Feedback() {
  const router = useRouter();
  const { context } = useLocalSearchParams<{ context?: string }>();
  return (
    <ScrollView contentContainerStyle={{ padding: layout.screenPad }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <FeedbackForm context={context ?? "settings"} onDone={() => router.back()} />
    </ScrollView>
  );
}
