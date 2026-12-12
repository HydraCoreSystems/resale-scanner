# 2ndGlance Android versionCode 6 build report

1. Commit: 0b37bb255207fa3f59ce6d811e76baea89a14ec7 on claude/audit-fix-2 (PR 4). Build run 48856635891, success.
2. Bundle: 2ndglance-1.0.0-6.aab, versionCode 6, 80,316,467 bytes, SHA 256 d5c9f8d112de9ad1e1ee2c294bbb1770c3e245ec2abb313636d6c4abfdc07599. Verify script result AAB CHECK: PASS, signed with the upload key, not the debug key.
3. Tests run in the sandbox: core 28, server 135, mobile 157 passed. Verify script tests 60 passed. tsc clean in all three packages. Hosted bundle check matched (id 29fd6dce0529). Local redeploy proof PASS.
4. Desk blockers traced:
   1. Redeploy: not done from this session. Vercel connection returns 403 on listing deployments and 404 on the project. One step: authorize the connection for team team_x7AQ3B3o0PIapsNGMOmHr8Ar and project resale-scanner-server, or deploy the five api files per docs/deploy/redeploy-package.md, then run node scripts/prove-redeploy.mjs with the remote option against the live host.
   2. Sign in, history and me are gated on a ready server. Tested against an old server that answers only ok true: only /health is called.
   3. Export, delete account, sign out everywhere and feedback have a visible path in Settings, enabled only when the server is ready, with real routes tested against a ready server.
   4. Privacy, terms and delete account pages are served by the fixed server. Not live until redeployed. Web deletion cannot identify an account, which is a policy call for the desk.
   5. Listing corrections prepared in docs/drafts/2ndglance-listing-copy-draft.md. Play console and catalog not read.
   6. Test counts above.
5. Only read, not run: live server health, a real phone, Play license tester flow, vendor data, real Redis, the new pages live, independent audit.
