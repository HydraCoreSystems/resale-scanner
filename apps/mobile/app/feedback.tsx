import { useRouter } from "expo-router";
import { ScrollView } from "react-native";
import FeedbackForm from "../src/FeedbackForm";
import { layout } from "../src/theme";

export default function Feedback() {
  const router = useRouter();
  return (
    <ScrollView contentContainerStyle={{ padding: layout.screenPad }} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
      <FeedbackForm context="settings" onDone={() => router.back()} />
    </ScrollView>
  );
}
