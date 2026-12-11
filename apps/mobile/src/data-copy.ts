/**
 * Copy about the data behind the numbers. Two sets: what is true before the desk has proved real sold data by
 * hand, and what is true after. The app shows the second set only when the server says so (see server-state.ts).
 * No dash characters in any string here.
 */
export interface DataCopy {
  intro: string;
  stepTwoLead: string;
  stepTwoRest: string;
  paywallBenefit: string;
}

const NEUTRAL: DataCopy = {
  intro: "Photograph or scan an item and see whether the tag price leaves you a profit, after fees and shipping.",
  stepTwoLead: "See the sold price picture.",
  stepTwoRest: "The median and the range. Any screen with made up numbers says Sample data and Not real sales.",
  paywallBenefit: "Sold price math with fees and shipping. Sample data is always labeled.",
};

const VERIFIED: DataCopy = {
  intro: "Photograph or scan an item. See what it actually sold for, and whether the tag price leaves you a profit.",
  stepTwoLead: "See real sold prices.",
  stepTwoRest: "The median and the range, from recorded sales.",
  paywallBenefit: "Real sold prices, not asking prices.",
};

export const dataCopy = (soldVerified: boolean): DataCopy => (soldVerified ? VERIFIED : NEUTRAL);

/** The look around screen. Every number on it is made up and the screen says so. */
export const EXAMPLE = {
  title: "Example only",
  banner: "Made up numbers. Not a real item and not real sales. No scans are used here.",
  itemName: "Example: ceramic mixing bowl",
  tagLabel: "Tag price",
  tagPrice: 6,
  median: 24,
  low: 15,
  high: 34,
  saleCount: 14,
  callLabel: "Buy",
  explain: "This is the kind of answer you get after a scan: the middle sold price, the range, how many sales it is based on, and a call at the tag price after fees and shipping.",
  limits: "Looking around cannot scan, save history or buy anything. Sign in to use your 5 free scans.",
} as const;
