import { DATA_COPY, PAUSED_COPY } from "./data-copy";
import type { ServerState } from "./server-state";

export interface SignInView {
  intro: string;
  steps: { lead: string; rest: string }[];
  showFreePill: boolean;
  footnote: string;
}

/**
 * The how it works steps and the free scan pill appear only when the server says scanning is open. A paused app never
 * sells the paused job. The intro follows the account door too: it may say a person can sign in only when the same
 * account check that shows the button says accountOpen. The screen runs two checks, so both states are passed in and
 * a closed account wins over every other line, including a scans state read a moment earlier.
 */
export function signInView(server: ServerState, account: ServerState = server): SignInView {
  if (!account.accountOpen) {
    return { intro: PAUSED_COPY.signInIntroAccountClosed, steps: [], showFreePill: false, footnote: PAUSED_COPY.signInFootnoteAccountClosed };
  }
  if (!server.scansOpen) {
    return { intro: PAUSED_COPY.signInIntroPaused, steps: [], showFreePill: false, footnote: PAUSED_COPY.signInFootnotePaused };
  }
  return {
    intro: DATA_COPY.intro,
    steps: [
      { lead: "Name the item.", rest: "A photo, a barcode, or typed words." },
      { lead: DATA_COPY.stepTwoLead, rest: DATA_COPY.stepTwoRest },
      { lead: "Get the call.", rest: "Buy, Close call, or Pass at the tag price, after fees and shipping." },
    ],
    showFreePill: true,
    footnote: "A photo goes to an image matching service for one scan and is not saved in your account. Scan results are saved to your account so you can find them again.",
  };
}

export function signInAvailable(state: ServerState, provider: "google" | "apple", deviceReady: boolean) {
  return state.accountOpen && deviceReady && state.signInConfigured?.[provider] === true;
}
