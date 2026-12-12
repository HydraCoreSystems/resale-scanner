import { useRouter } from "expo-router";
import { ScrollView, Text, View } from "react-native";
import { PRIVACY, TERMS } from "../src/legal-text";
import { layout, space, type } from "../src/theme";
import { Button } from "../src/ui";

export default function Legal() {
  const router = useRouter();
  const block = (title: string, sections: { head: string; body: string }[]) => (
    <View style={{ marginTop: space.xl }}>
      <Text style={type.screenTitle}>{title}</Text>
      {sections.map((s) => (
        <View key={s.head} style={{ marginTop: space.lg }}>
          <Text style={type.bodyStrong}>{s.head}</Text>
          <Text style={[type.body, { marginTop: space.xs }]}>{s.body}</Text>
        </View>
      ))}
    </View>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: layout.screenPad, paddingBottom: layout.sectionGap * 2 }}>
      {block("Privacy", PRIVACY)}
      {block("Terms", TERMS)}
      <Button label="Questions or problems? Tell us" kind="quiet" onPress={() => router.push({ pathname: "/feedback", params: { context: "legal" } })} style={{ marginTop: space.xl }} />
    </ScrollView>
  );
}
