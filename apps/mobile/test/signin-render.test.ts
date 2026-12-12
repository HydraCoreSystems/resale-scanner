import React from "react";

import { expect, it, vi } from "vitest";
import SignIn from "../src/SignIn";
import { interpretHealth, UNKNOWN_STATE } from "../src/server-state";

vi.stubGlobal("React", React);
vi.mock("react-native", () => ({
  Platform: { OS: "android" }, ScrollView: "div", Text: "span", View: "div", useWindowDimensions: () => ({ height: 800 }),
}));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "div" }));
vi.mock("expo-apple-authentication", () => ({}));
vi.mock("../src/ui", () => ({ Card: "div", ErrorCard: () => null, Button: () => null }));
vi.mock("../src/session", () => ({ useSession: () => ({}) }));
vi.mock("../src/api", () => ({}));
vi.mock("../src/FeedbackForm", () => ({ default: () => null }));
vi.mock("../src/GoogleButton", () => ({ default: () => "GOOGLE_BUTTON" }));
vi.mock("../src/google-signin", () => ({ GOOGLE_WEB_CLIENT_ID: "fixture" }));
vi.mock("../src/legal-text", () => ({ PRIVACY: [], TERMS: [] }));

// Supply the two independent health reads while rendering the real screen without native modules.
const reads = vi.hoisted(() => [] as unknown[]);
vi.mock("react", async importOriginal => {
  const react = await importOriginal<typeof React>();
  return { ...react, useEffect: () => {}, useState: (initial: unknown) => [initial === UNKNOWN_STATE ? reads.shift() : initial, vi.fn()] };
});

function visible(node: React.ReactNode): string {
  if (Array.isArray(node)) return node.map(visible).join(" ");
  if (!React.isValidElement<{ children?: React.ReactNode }>(node)) return typeof node === "string" ? node : "";
  if (typeof node.type === "function") return visible((node.type as Function)(node.props));
  return visible(node.props.children);
}

it("renders no invitation, steps, feedback or button when account health contradicts scan health", () => {
  const open = interpretHealth({ ready: true, storeAnswered: true, providers: { sold: "live", soldVerified: true }, signIn: { google: "configured" } });
  reads.push(open, UNKNOWN_STATE);
  const closed = visible(SignIn());
  expect(closed).toContain("Sign in is not available");
  expect(closed).not.toMatch(/GOOGLE_BUTTON|Trouble signing in|free scans|Name the item|You can sign in|Scanning is paused/i);
  reads.push(open, open);
  const ready = visible(SignIn());
  expect(ready).toContain("GOOGLE_BUTTON");
  expect(ready).toContain("Name the item");
});
