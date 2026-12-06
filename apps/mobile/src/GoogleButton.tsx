import { View } from "react-native";

/** Google's own sign in button. Android only, so the library is loaded here and nowhere iOS reaches. */
export default function GoogleButton({ onPress, disabled }: { onPress: () => void; disabled?: boolean }) {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { GoogleSigninButton } = require("@react-native-google-signin/google-signin") as typeof import("@react-native-google-signin/google-signin");
  return (
    <View style={{ alignItems: "stretch" }} accessibilityLabel="Sign in with Google">
      <GoogleSigninButton
        style={{ width: "100%", height: 56 }}
        size={GoogleSigninButton.Size.Wide}
        color={GoogleSigninButton.Color.Dark}
        onPress={onPress}
        disabled={disabled}
      />
    </View>
  );
}
