import { DATA_COPY, PAUSED_COPY } from "./data-copy";
import type { ServerState } from "./server-state";

export interface SignInView {
  intro: string;
  steps: { lead: string; rest: string }[];
  showFreePill: boolean;
  footnote: string;
}

/** The how it works steps and the free scan pill appear only when the server says scanning is open. A paused app never sells the paused job. */
export function signInView(server: ServerState): SignInView {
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
