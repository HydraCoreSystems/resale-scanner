// The Google sign in library is for the Android sign in route only. iOS keeps Sign in with Apple and must not link it.
module.exports = {
  dependencies: {
    "@react-native-google-signin/google-signin": { platforms: { ios: null } },
  },
};
