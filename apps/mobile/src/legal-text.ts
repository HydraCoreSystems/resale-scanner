/** Plain in app privacy and terms. No dash characters. Kept honest to what the server does. */
export interface Section {
  head: string;
  body: string;
}

export const PRIVACY: Section[] = [
  {
    head: "What we keep",
    body: "An account number tied to your Google or Apple sign in. Each scan you make: the words for the item, the price results the data service returned, your tag price and the call. Your purchase history from the store, so scans are granted once. Your call settings stay on your phone only.",
  },
  {
    head: "Photos and typed words",
    body: "When scanning is open and you take a photo for a scan, the photo is sent to SerpApi, which passes it to Google Lens to name the item. We do not save the photo in your account. We have not confirmed how long SerpApi or Google keeps the photo or search request. While scanning is paused, no photo, barcode or typed words are sent for a scan. When scanning is open, barcode numbers go to the UPCitemdb product database and the words for the item go to a data service that lists past sales of similar items. We have not confirmed retention periods for those services.",
  },
  {
    head: "How long we keep it",
    body: "Your scans stay while your account exists. Feedback notes are kept up to 180 days.",
  },
  {
    head: "Export and deletion",
    body: "Export and account deletion in Settings are paused while the service is checked. When available, account deletion removes your account and every saved scan from our server. A purchase record with no personal details stays so the same purchase cannot be used twice. Deleting does not cancel a store subscription. Cancel it in Google Play or the App Store.",
  },
  {
    head: "Who sees it",
    body: "We do not sell your data and we show no ads. The services named above receive only what is needed for a scan.",
  },
];

export const TERMS: Section[] = [
  {
    head: "Estimates, not promises",
    body: "Prices come from a data service that lists past sales of similar items. It has not yet been checked by hand against real sales. The middle price, the call and the estimated profit are estimates. They are not an appraisal, a promise of resale value or financial advice. Fees and costs are the numbers in your settings.",
  },
  {
    head: "Scans",
    body: "Scans are offered only while the service is running, and the app says when they are paused. When they are offered, you get 5 free scans in total, and what a paid plan or pack gives is shown in the store before you buy. A scan is used only when you get a usable answer. No match, too few sales or a service problem gives it back.",
  },
  {
    head: "Purchases",
    body: "Purchases are made and managed in Google Play or the App Store, and only when the app says they are open. Prices are the ones the store shows you. Refunds follow the store's rules. Anything you already bought stays yours.",
  },
  {
    head: "Use",
    body: "Use the app for your own buying and selling. Do not misuse the service or try to break it. The app is provided as it is, and the service may be unavailable at times.",
  },
];
