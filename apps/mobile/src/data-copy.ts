/**
 * Copy about the data behind the numbers. This build makes no claim that the shown prices are proved real sales,
 * because the desk has not proved real sold data in production. No dash characters in any string here.
 */
export interface DataCopy {
  intro: string;
  stepTwoLead: string;
  stepTwoRest: string;
  paywallBenefit: string;
}

export const DATA_COPY: DataCopy = {
  intro: "Photograph or scan an item and see whether the tag price leaves you a profit, after fees and shipping.",
  stepTwoLead: "See the price picture.",
  stepTwoRest: "The middle price and the range, when the data service finds enough matching sales.",
  paywallBenefit: "Price math with fees and shipping.",
};

/**
 * What the screens say while the server state is closed. Every line promises nothing, sells nothing and names no
 * price, pack or plan, because none of it is proved yet.
 */
export const PAUSED_COPY = {
  scanTitle: "Scanning is paused",
  scanBody: "The service is being checked, so no scans are offered and nothing is charged. No photo, barcode or typed words are sent while scanning is paused.",
  scanUnreachable: "The app could not reach the server, so no scans are offered right now and nothing is charged. Check your connection and try again.",
  purchaseTitle: "Purchases are paused",
  purchaseBody: "Purchases are paused until the price data and the purchase service are checked. Nothing is charged.",
  restorePaused: "Restore purchases is paused too. It stays off until the store connection is checked, and we cannot promise that an earlier account, scan balance or subscription carried over.",
  signInIntroPaused: "Scanning is paused right now, so there is no scan to run. You can sign in to manage your account and settings.",
  signInFootnotePaused: "No photo, barcode or typed words are sent while scanning is paused.",
  signInIntroAccountClosed: "Sign in is not available right now, so no account can be opened and no scan can run. Nothing is charged.",
  signInFootnoteAccountClosed: "No photo, barcode or typed words are sent while sign in is unavailable.",
  purchaseUnreachable: "The app could not reach the server. Purchases are paused and nothing is charged.",
  buyBlocked: "Purchases are paused right now, so nothing was charged. Try again later.",
  restoreBlocked: "Restore purchases is paused until the server is ready.",
  accountTitle: "Sign in is paused",
  accountBody: "The service is being updated, so sign in, saved history, export, account deletion and feedback are paused. Nothing is charged and nothing is sent from your phone.",
  accountUnreachable: "The app could not reach the server, so sign in, saved history, export, account deletion and feedback are paused. Check your connection and try again.",
  deleteClosed: "Account deletion is paused until the service is ready. Nothing was deleted.",
  spareScans: "Scanning is paused, so this scan was not used.",
};
