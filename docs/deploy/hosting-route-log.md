# Hosting route log, December 11, 2026

Goal: a server running the proved package (deploy branch deploy/2ndglance-server, commit c23614da13b92e770bb92d58dda5640f29524a7d, six files, hashes match PR 4 at 05f530fb72960bf1ff3b4ba243393a592fd16509) and public privacy, terms and deletion pages. No spend, no new account, no plan change, no console step for Phil. Nothing was written to any Vercel project.

SERVER ROUTES

1. Vercel inventory (team gathering-moss, team_x7AQ3B3o0PIapsNGMOmHr8Ar). Four projects, read by name only: gm-commerce (Next.js, production domains gm-commerce-ten.vercel.app and two more), skrybix-webapp (Next.js, skrybix-webapp.vercel.app), gathering-moss-finance (no framework, gathering-moss-finance.vercel.app), gathering-moss-marketplace (Next.js, gathering-moss-marketplace.vercel.app). Each is another live product with its own repo link. None is this server and none is an unused project made for this app. All four have Vercel Auth on for non custom domains, which would block public legal pages and app calls. Not touched, not overwritten.
2. Old project resale-scanner-server (id prj_eA6WwXLj0G93CcWbhohqlYI7326e): get project by name and by id answer 404 not_found "Project not found". Fetch of its live address through the connection answers 404, deployment not found or connection lacks access. It sits outside this connection's team.
3. Create project 2ndglance-server (POST /v11/projects): 403 forbidden, "You don't have permission to create the project."
4. Git import and deployment creation for branch deploy/2ndglance-server at sha c23614da13b92e770bb92d58dda5640f29524a7d (POST /v13/deployments, github source, no project link): 403 forbidden, "You don't have permission to create a project."
5. Team authorization link (authorize_team_access): returns requires_user_action with a one time consent link. It is a console approval, so it was not relayed to Phil and was not used. Note: it was generated once by mistake while probing and expires in 10 minutes. It grants nothing by itself.
6. Git deployment context: the team's linked projects are the four above, all linked to other repositories. No Cursor Origin connections.
7. Repo workflows: android-build.yml and android-release.yml only. No deploy workflow, and no Vercel token among repo secrets that Claude may read (the secrets list answers failed). A deploy workflow would need a new credential.
8. Shell: live host refused by the agent proxy, vercel command line not installed, GitHub hooks and deployments paths blocked by the proxy.
9. Other hosting reachable by existing connections: Shopify (storefront pages only, no code runtime), Google Drive, Docs and Sheets (documents, no runtime), Claude artifacts (private pages, sharing cannot be changed from here), Gmail. None runs the Node package. No other runtime was found, so none was tried.

THE SMALLEST ACCESS GRANT THAT WOULD UNBLOCK THE SERVER

One of these, either of which the desk or Phil can give without new spend:
1. Add the permission to create projects for the Vercel connection on team gathering-moss (a role that can create projects on the existing Hobby plan). Then Claude creates 2ndglance-server and deploys the branch with no Git link.
2. Or point the connection at an existing empty project in that team made for this server, and say its name. Claude deploys into it.
Either way the environment names to set are in docs/deploy/redeploy-package.md. SOLD_DATA_VERIFIED and PURCHASES_VERIFIED stay unset.

LEGAL PAGES (the hosting independent part, done)

Phil already keeps app privacy and deletion pages on the Gathering Moss Shopify store, so these went there through the Shopify connection:
1. https://gatheringmoss.shop/pages/2ndglance-privacy-policy: updated (it was published November 8 and said photos are never kept, deletion by email is confirmed, and said nothing about paused scanning or unconfirmed vendor retention). The old body is saved in docs/deploy/shopify-2ndglance-privacy-before-dec11.html for rollback.
2. https://gatheringmoss.shop/pages/2ndglance-terms: created.
3. https://gatheringmoss.shop/pages/2ndglance-delete-account: created. It names the in app route (Settings, Delete my account, working only while the service runs), says a message cannot find an account because none holds a name or email, and lists what stays. It does not claim web deletion can identify an account.
4. All three are marked published in the Shopify admin (read back through the Admin API, updated 2026-12-11 21:32 UTC). Whether the public storefront serves them could not be read: the public fetch from this session failed with client_error (privacy and delete account) and a permission wait (terms). Treat as unproved publicly until the desk opens them.
5. Each page carries a dated State of the service line saying scanning and purchases are paused. When the server lands and opens, the text must be updated by hand. Until then it is true.
6. These pages are not on the server, so the server's own /privacy, /terms and /delete-account stay as a second copy once it is deployed. Play should be given the Shopify addresses now.

NOT DONE BECAUSE NO SERVER LANDED

Health and unauthenticated v1 probes on a new domain, pointing the app at a new domain, a new versionCode, a new signed bundle. versionCode 6 (hash d5c9f8d112de9ad1e1ee2c294bbb1770c3e245ec2abb313636d6c4abfdc07599) remains the latest and still points at resale-scanner-server.vercel.app.
