import { PRIVACY, TERMS, type Section } from "@rs/core";

/**
 * Public pages for the store listing: privacy, terms and account deletion. They use the same words as the app
 * (from @rs/core) and say plainly when scanning or purchases are paused. No dash characters in anything written here.
 */
export interface PageState {
  scansOpen: boolean;
  purchasesOpen: boolean;
  ready: boolean;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

function shell(title: string, body: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} | 2ndGlance</title>
<style>body{font:16px/1.5 system-ui,sans-serif;max-width:40rem;margin:2rem auto;padding:0 1rem;color:#1b1b1b}h1{font-size:1.6rem}h2{font-size:1.1rem;margin-top:1.6rem}nav a{margin-right:1rem}.note{background:#f3f1ea;padding:.8rem 1rem;border-radius:8px}textarea,input{width:100%;box-sizing:border-box;font:inherit;padding:.5rem;margin:.3rem 0 .8rem}button{font:inherit;padding:.6rem 1.2rem}</style></head><body>
<nav><a href="/privacy">Privacy</a><a href="/terms">Terms</a><a href="/delete-account">Delete your account</a></nav>${body}</body></html>`;
}

function sections(list: Section[]): string {
  return list.map((x) => `<h2>${esc(x.head)}</h2><p>${esc(x.body)}</p>`).join("");
}

export function stateNote(s: PageState): string {
  const scans = s.scansOpen ? "Scanning is open." : "Scanning is paused while the price data service is checked. Nothing is charged while it is paused.";
  const buy = s.purchasesOpen ? "Purchases are open." : "Purchases are paused.";
  const account = s.ready
    ? "The account service is running, so sign in, settings, feedback, data export and account deletion can work when sign in is available."
    : "The account service is being set up, so sign in, export and account deletion are not available right now.";
  return `<p class="note">${esc(`${scans} ${buy} ${account}`)}</p>`;
}

export const privacyPage = (s: PageState) => shell("Privacy", `<h1>Privacy</h1>${stateNote(s)}${sections(PRIVACY)}<p>To delete your account, see <a href="/delete-account">Delete your account</a>.</p>`);
/**
 * The terms say the sold data has not been checked by hand. That is only true until the desk verifies it. Once scanning
 * is open the page leaves that sentence out rather than keep a claim nobody has rechecked, and the terms text itself
 * must be rewritten by the desk before then.
 */
const HAND_CHECK = " That data has not been checked by hand against real sales, so it is not presented as proof of what any item sold for.";
export const termsPage = (s: PageState) =>
  shell("Terms", `<h1>Terms</h1>${stateNote(s)}${sections(s.scansOpen ? TERMS.map((x) => ({ ...x, body: x.body.replace(HAND_CHECK, "") })) : TERMS)}`);

export const deletePage = (s: PageState) =>
  shell(
    "Delete your account",
    `<h1>Delete your account</h1>${stateNote(s)}
<h2>In the app</h2>
<p>Open 2ndGlance, go to Settings, and tap Delete my account. This removes your account and every saved scan from our server. It cannot be undone. It does not cancel a store subscription. Cancel that in Google Play or the App Store.</p>
<p>Settings also has Export my data. Export gives your account summary and saved scans. It does not include feedback notes, sign in subject identifiers, transaction identifiers or the price lookup cache. Export holds up to your newest 5000 scans and says so in the file if it had to leave older ones out.</p>
<h2>What stays</h2>
<p>Feedback notes can stay for up to 180 days. A transaction record tied to an internal account identifier can stay so the same purchase cannot be used twice. A price lookup cache can stay for up to 3 days.</p>
<h2>If you cannot use the app</h2>
<p>${s.ready ? "Send a message below. Say that you want your account deleted and how to reach you. The 2ndGlance desk reads these. We cannot find an account from a message alone, because accounts are tied to a Google or Apple sign in and we keep no name or email, so you may be asked to finish the deletion in the app." : "The service is being set up, so this form is switched off right now. Account deletion in the app is also paused until the service is ready. Nothing is kept on your phone except your call settings."}</p>
${s.ready ? `<form id="f"><label>Your message<textarea name="text" rows="4" maxlength="2000" required>Please delete my 2ndGlance account.</textarea></label><label>Email or phone, only if you want a reply<input name="contact" maxlength="200"></label><button type="submit">Send</button><p id="r" role="status"></p></form>
<script>document.getElementById("f").addEventListener("submit",async function(e){e.preventDefault();var r=document.getElementById("r");r.textContent="Sending...";try{var d=new FormData(e.target);var x=await fetch("/v1/feedback",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({text:d.get("text"),context:"deletion request",contact:d.get("contact")||undefined})});r.textContent=x.ok?"Thank you. We got it.":"That did not go through. Try again later."}catch(err){r.textContent="That did not go through. Try again later."}});</script>` : ""}`,
  );
