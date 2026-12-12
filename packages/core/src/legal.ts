/**
 * Plain in app privacy and terms, shared by the phone and the hosted pages. No dash characters. Kept honest to what the
 * server does, and written so it is true in every state: whether scanning is open or paused, whether the account service
 * is up or down. The live state is shown beside it, never baked into it.
 */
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
    body: "Your scans stay while your account exists. Feedback notes, including any contact detail you choose to add, are kept for up to 180 days. A price lookup cache can keep the item words and returned rows for up to 3 days. We have not confirmed how long the photo, barcode or price data services keep a request when scanning is open.",
  },
  {
    head: "Export and deletion",
    body: "Settings has Export my data and Delete my account. They work while the account service is running, and the app says when it is not. Export gives your account summary and saved scans. It does not include feedback notes, sign in subject identifiers, transaction identifiers or the price lookup cache. Export holds up to your newest 5000 scans and says so in the file if it had to leave older ones out. Account deletion removes your account, your sign in keys and every saved scan from our server. Feedback notes can stay for up to 180 days. A transaction record tied to an internal account identifier can stay so the same purchase cannot be used twice. A price lookup cache can stay for up to 3 days. Deleting your account does not cancel a store subscription. Cancel it in Google Play or the App Store.",
  },
  {
    head: "Who sees it",
    body: "We do not sell your data and we show no ads. The services named above receive only what is needed for a scan. 2ndGlance is hosted on Vercel. Vercel terms allow Vercel to use content submitted through its services to provide and improve its services and develop new products. AI model training is switched off in our Vercel team settings. Account, scan, purchase and feedback records are stored with Upstash, which processes them to provide the database service. 2ndGlance records sit in a database that also holds records for another Gathering Moss app, under separate record names.",
  },
  {
    head: "Earlier versions",
    body: "An earlier version of the service had no durable account store. We cannot promise that an old account, old saved scans or an old scan balance carried into the current service.",
  },
];

export const TERMS: Section[] = [
  {
    head: "Estimates, not promises",
    body: "When scanning is open, price results come from a data service that lists past sales of similar items. That data has not been checked by hand against real sales, so it is not presented as proof of what any item sold for. Any middle price, call or estimated profit is an estimate. It is not an appraisal, a promise of resale value or financial advice. Fees and costs are the numbers in your settings. No price answer is offered while scanning is paused.",
  },
  {
    head: "Scans",
    body: "Scans are offered only when the app says scanning is open. If you are offered a free allowance, a plan or a pack, the app and the store show what it gives before you use or buy it. Nothing is offered while scanning is paused. A scan is used only when you get a usable answer. No match, too few sales or a service problem gives it back.",
  },
  {
    head: "Purchases",
    body: "Purchases are made and managed in Google Play or the App Store, and only when the app says they are open. Prices are the ones the store shows you. Refunds follow the store's rules.",
  },
  {
    head: "Use",
    body: "Use the app for your own buying and selling. Do not misuse the service or try to break it. The app is provided as it is, and the service may be unavailable at times.",
  },
];
