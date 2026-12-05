# Tannin: status

**Updated:** 2026-12-05 17:45 CET (full handoff refresh; includes change log, wine sections and printed food menu, all live 2026-12-02).

Read this first, then docs/project-notes.md and docs/hosting-cloudflare.md. They beat any Claude memory.

## Working preferences (Sacha)
- Always give links as full clickable URLs (https://...), never a bare PR number. Sacha is often on a phone.
- Workflow: branch, PR, squash-merge to main. STATUS.md changes go through small PRs too.
- Commits and files: no co-author trailers, session links, tool names or em dashes.
- Sacha merges PRs from the phone and deploys from the Mac (see Deploy). Sacha iterates visually: send screenshots before merging visual changes.

## What is live
- **ta-nnin.be (+ www, 301 to apex)** -> Worker `tannin-web`; **admin.ta-nnin.be** -> Worker `tannin-admin` (crons 06:00 and 07:00 UTC). Cloudflare Workers Paid, account tannin@18diam.com, since 2026-11-25. Registrar Easyhost, DNS zone in that Cloudflare account. Old WordPress URLs redirect.
- **Database:** Supabase `vbtscmnskepilywenquu` (eu-central-1, Tannin account). Migrations through 0061 run on live.
- **Weekly database backup works** since 2026-11-30: GitHub Actions "Database backup", Mondays 02:30 UTC, artifact kept 90 days. Secret `SUPABASE_DB_URL` = Session pooler URI (port 5432). The apps do not use the DB password, so resetting it is safe. https://github.com/tanninantwerp/tannin/actions/runs/46351829870
- **Stripe LIVE** (account Ta-nnin x Ce-llar) on ta-nnin.be, webhook `tannin-web-live` -> https://ta-nnin.be/api/stripe/webhook. Vouchers 10000-10007 are test purchases.
- **Email:** Brevo HTTP API (`BREVO_API_KEY` on both Workers).
- **Bookings:** Zenchef only. In-house booking is off (`IN_HOUSE_BOOKING_ENABLED = false` in packages/core/src/booking.ts), code kept. No /demo pages in this repo.
- **Demo only:** repo szaidman55/Tannin + https://tannin-web.vercel.app on the OLD Supabase `otkngcakummnuwnqnqvg`, Stripe TEST. Changes there never reach the live site.

## Done (newest first)
- **New bar sections are wine by the glass (merged 2026-12-05; NOT live until migration 0063 runs and admin deploys):** https://github.com/tanninantwerp/tannin/pull/61. Every section added in Admin > Bar is created with `is_wine = true` (no tick, Sacha's choice). Migration 0063 marks sections staff added earlier (e.g. Coravin) the same way; the original 14 keep their setting.
- **Wines by the glass (merged 2026-12-05; NOT live until migration 0062 runs and admin + web deploy):** https://github.com/tanninantwerp/tannin/pull/59. Admin > Bar: an opened drink shows a Section picker to move it; adding to a wine section offers Scan the label / Add the back label and Suggest a tasting note. Glass wines get an optional tasting note (`drinks.tasting_note`, migration 0062), shown on the website under the pour. '+ Add to bar list' on a bottle copies its tasting note. No new Sweet or Chilled red sections (Sacha). Screenshots: project files `admin-v2/glass-*`.
- **Add a wine per section + Add sheet (LIVE: admin deployed 2026-12-05 16:50 CET):** https://github.com/tanninantwerp/tannin/pull/57. Each section heading in Admin > Wine has '+ Add a wine', which opens the form filled in for that section (section, its usual colour, its country when all bottles share one). The Add form is a sheet over the list: one centred column on iPad and desktop, full screen on phone.
- **Sign-in tidy (merged 2026-12-05, admin NOT deployed yet):** https://github.com/tanninantwerp/tannin/pull/55. No 'old admin' link on the sign-in page (still on the home page foot and at /old); the PIN shows 6 dots.
- **New admin becomes the main admin (LIVE: admin deployed 2026-12-05 00:25 CET):** https://github.com/tanninantwerp/tannin/pull/54. The v2 admin moves to https://admin.ta-nnin.be/ and the original admin to https://admin.ta-nnin.be/old. Old links redirect (/v2/* to /*, /menu to /food, /staff to /people, /closures to /hours, booking screens to /old/...). Print sheets stay at /print/food, /print/night, /print/wine. No migration.
- **Scan the label (LIVE: admin deployed 2026-12-04 23:30 CET):** https://github.com/tanninantwerp/tannin/pull/51. Follow-up https://github.com/tanninantwerp/tannin/pull/52 (LIVE 2026-12-05 00:10 CET) adds 'Add the back label': fills only empty fields and writes the tasting note from what the back label says about taste. 'Scan the label' at the top of Add a wine in Admin > Wine (old admin and /v2): take or pick a label photo and Workers AI fills in producer, wine, year, colour, country and region. Price is never read; nothing is saved until 'Add to the list'. Needs the `drinks` permission. No migration, no new secret. Screenshots: project files `label-scan/`.
- **Suggest a tasting note (merged 2026-12-04, admin NOT deployed yet):** https://github.com/tanninantwerp/tannin/pull/48. Button under the tasting note in Admin > Wine (old admin, /v2 and the Add form): searches the web with Tavily (free plan, 1,000 searches a month) and writes a short English note (1-2 sentences, max 25 words since https://github.com/tanninantwerp/tannin/pull/50; starts with the body, Light to Full, since https://github.com/tanninantwerp/tannin/pull/53) with Cloudflare Workers AI (Llama 4 Scout, free tier). Nothing is saved until 'Use this note'. Needs the `drinks` permission. Gemini was rejected (its free terms exclude EU users). No migration; wrangler.jsonc adds the `AI` binding. Screenshots: project files `tasting-note/`.
- **Admin v2 at https://admin.ta-nnin.be/v2 (merged 2026-12-04, LIVE: /v2 answers 200 at 20:20 CET):** https://github.com/tanninantwerp/tannin/pull/46. A second admin next to the old one (old admin at / unchanged), from the UX review (project files `admin-ux-review/`, `admin-v2/`). New sign-in page with round keypad, Day / Night / Auto switch, 16px text, status colours (green on list, amber last bottle, red sold out, grey off menu). Home: 'Find an item' search across food, bar and wine; Wine / Bar / Food / Vouchers; Print menus / Order; Settings. Wine, Food and Bar have tap-to-edit rows with labelled fields; other pages reuse the old screens. No migration. Next: staff try v2; if they like it, make it the default.
- **Same menu on every page + home hero 30px higher on phones (merged 2026-12-04, web NOT deployed yet):** https://github.com/tanninantwerp/tannin/pull/44. New `MainNav` (3 rows: Wine list/Drinks/Food buttons, Gift vouchers + Book a table, then Events/CE-LLAR/About/Visit) on the home hero and every page via `SiteNav`; other pages show logo left, language switcher top right. On phones the hero shifts up so the last link row clears Safari's bottom bar; desktop unchanged. Screenshot: project files `homepage-wine-tabs/11-hero-up-30px.png`.
- **Home button rows + wine list tabs (merged 2026-12-03 23:31 CET, web LIVE ~23:40 CET):** https://github.com/tanninantwerp/tannin/pull/43. Home hero: row 1 Wine list / Drinks / Food menu, row 2 Gift vouchers + Book a table, row 3 Events, CE-LLAR, About, Visit. /drinks labelled Drinks (Dranken, Boissons); /wine has Bottles / By the glass tabs (By the glass = bar sections with is_wine, /wine#glass opens it). CE-LLAR nav link is red neon text. New texts in EN/NL/FR. No migration. Screenshots: project files `homepage-wine-tabs/`. A new bar section added in admin is not a wine section unless is_wine is set in the database.
- **Bar list sections staff add and reorder (merged 2026-12-03, migration 0061 run on live 21:41 CET; web side live with the 23:40 web deploy; admin deploy not confirmed):** https://github.com/tanninantwerp/tannin/pull/40. Bar section ids are now text (was a fixed enum) with NL/FR titles; a section with drinks can't be deleted. Admin > Bar > Sections: one dropdown ('+ Add a section', then the sections) to rename EN/NL/FR, move Earlier/Later, Delete when empty; while open, each drink gets a section picker. Website /drinks reads titles from the database and hides empty sections.
- **Admin wine Sections dropdown + section headings (LIVE 2026-12-03 ~14:35 CET):** https://github.com/tanninantwerp/tannin/pull/36, https://github.com/tanninantwerp/tannin/pull/38. Admin > Wine > Sections opens one dropdown ('+ Add a section' first, then the sections in order): edit titles (EN/NL/FR), New page when printed, move earlier/later, delete. The bottle list hides while Sections is open and shows a heading where each section starts.
- **Printed wine list page breaks + print one page (LIVE 2026-12-03 ~13:45 CET, migration 0060):** https://github.com/tanninantwerp/tannin/pull/34. Same 18 pages as Sacha's paper list: `wine_sections.new_page` and `wines.page_break_before`, editable in Admin > Wine ('New page' per section, 'Page break before' per bottle). Every print page has a page picker next to Print (all pages or one page).
- **Wine sections + Last bottle (LIVE 2026-12-02 ~22:15 CET, migration 0059):** https://github.com/tanninantwerp/tannin/pull/30. `wine_sections` (EN/NL/FR title, position) with Sacha's 19 sections from the November wine list (project files `wine-sections-2026-12/`); every on-menu bottle has `wines.section_id`; `wines.last_bottle`. Website /wine and the printed wine list group by section, Last bottles at the foot. Admin > Wine: Sections panel, section picker, Last bottle button; new bottles get a section by colour + country.
- **Printed food menu spaced out (LIVE 2026-12-02, same deploy):** https://github.com/tanninantwerp/tannin/pull/29. Larger logo and QR, more space between dishes and sections, QR at the foot of the right column. Follow-up https://github.com/tanninantwerp/tannin/pull/32 (merged 2026-12-03) moves the last-call and allergen note back to the bottom-left corner; live with the 2026-12-03 13:45 admin deploy. Dish notes on all print menus are black italic. Matches Sacha's 'MENU TANNIN DEC 26' PDF; December names and prices on ta-nnin.be/menu checked against it.
- **Change log / Logs tile (LIVE 2026-12-02, migrations 0057 + 0058):** https://github.com/tanninantwerp/tannin/pull/25, https://github.com/tanninantwerp/tannin/pull/26. `audit_log` filled by triggers on every public table (not `booking_throttle`) and on PIN changes: who, what (section, item, fields old -> new), when (Antwerp time). Admin /logs + hub tile, only for logins `tawat` and `sacha` (`is_log_viewer()`, RLS). Swipe left erases an entry from the list (kept in the database; no Erased list, Sacha's choice). New tables must call `select audit_enable('<table>');` (a test checks).
- **Login `sacha` (2026-12-02):** Sacha's old Gmail admin account was renamed to sacha@staff.ta-nnin.be, PIN set, all permissions. No real inbox on it.
- **Lightspeed till research (2026-12-01)**, notes in docs/lightspeed.md, PR still open: https://github.com/tanninantwerp/tannin/pull/23. Till is Lightspeed Restaurant **L-Series**. API access is approval only (partner or selected customer), cost unknown. Menu sync admin -> till is doable (link our items to Lightspeed item ids, push name, price and hidden on save). Vouchers only partly: external apps can spend Lightspeed gift cards but cannot create or top them up. Partial spends already work in our admin (Vouchers); staff close the bill in Lightspeed with an "Online gift voucher" payment type. Real voucher sync only on K-Series. Nothing built.
- **Backup fixed (2026-11-30):** https://github.com/tanninantwerp/tannin/pull/22
- **Menu printing on iPad (admin deployed 2026-11-29), tested OK on the iPad:** Print opens a prebuilt PDF of the sheets at the menu's page size (Share > Print). Food A4 landscape (fold), after-hours ONE A5 card on the right half of A4 landscape (fold, not cut), wine A4 portrait. Admin favicon is Ta-nnin's. https://github.com/tanninantwerp/tannin/pull/17, https://github.com/tanninantwerp/tannin/pull/19, https://github.com/tanninantwerp/tannin/pull/20, status https://github.com/tanninantwerp/tannin/pull/21
- **My PIN page (admin deployed 2026-11-29):** https://admin.ta-nnin.be/account lets anyone signed in change their own PIN; setting someone else's stays People-only. https://github.com/tanninantwerp/tannin/pull/12
- **Print menus no longer blank (2026-11-29):** https://github.com/tanninantwerp/tannin/pull/9
- **Texts editor fixes:** https://github.com/tanninantwerp/tannin/pull/3, https://github.com/tanninantwerp/tannin/pull/8
- **Wine country filter (2026-11-27):** Cyprus and Slovakia added (packages/core/src/origin.ts, wines.ts).
- **Printed food menu (2026-11-26):** price follows the last word on two-line dishes; print QR points to ta-nnin.be/drinks. https://github.com/tanninantwerp/tannin/pull/7
- **Menus updated to November 2026 (2026-11-26):** food, bar, wine. Change list and SQL in project files `menu-update-2026-11/`.
- **"Not on the menu" flag (2026-11-25, migration 0056):** `on_menu` on menu_items, drinks, wines; hidden on website and print, kept in admin. https://github.com/tanninantwerp/tannin/pull/5
- **Content editor (2026-11-25, migration 0055):** admin Texts (EN/NL/FR, DeepL Translate) and Pages; needs the `marketing` permission. https://github.com/tanninantwerp/tannin/pull/1
- **Move to Cloudflare + new Supabase (2026-11-25):** see What is live and docs/hosting-cloudflare.md.

## Open PRs
- https://github.com/tanninantwerp/tannin/pull/23 Lightspeed research notes: ready to merge.
- https://github.com/tanninantwerp/tannin/pull/11, https://github.com/tanninantwerp/tannin/pull/28: older STATUS-only PRs, superseded by this file. Close them.
- https://github.com/tanninantwerp/tannin/pull/27 (Workers Builds auto-deploy) was closed without merging; deploys stay manual.

## Needs Sacha
0. **Wines by the glass:** run migration 0062 (`drinks.tasting_note`, project files `admin-v2/0062_drink_tasting_note.sql`) in the live SQL editor FIRST, then deploy admin AND web. Also run migration 0063 (project files `admin-v2/0063_new_bar_sections_are_wine.sql`) before that admin deploy.
0. **Voucher reset:** you want all voucher purchases deleted and numbering restarted at 10000. Check, then run, project file `gift-vouchers/reset-vouchers.sql` in the live Supabase SQL editor. Not run yet.
0. **Deploy web + admin** from current main: web ships the same menu on every page (https://github.com/tanninantwerp/tannin/pull/44); admin + web ship wines by the glass (https://github.com/tanninantwerp/tannin/pull/59, after migration 0062), the sign-in tidy (https://github.com/tanninantwerp/tannin/pull/55) if not yet live and, if not yet live, Suggest a tasting note (https://github.com/tanninantwerp/tannin/pull/48; first run `wrangler secret put TAVILY_API_KEY --name tannin-admin`) and the bar Sections editor (https://github.com/tanninantwerp/tannin/pull/40) if not already deployed.
1. Try the new things signed in: the Logs tile, the Last bottle button, and printing one page of the wine list on the iPad.
2. **Lightspeed:** ask Tawat to ask the Lightspeed account manager about custom API access, its cost, and whether a move to K-Series is planned. Add an "Online gift voucher" payment type in Lightspeed so staff can close bills paid with an online voucher.
3. Try a PIN change at https://admin.ta-nnin.be/account with a user without People rights.
4. Try Admin > Texts and Admin > Pages signed in (incl. one Translate click).
5. Move the Workers Paid billing to the owner's card (Cloudflare Billing > Payment info).
6. CE-LLAR hero logo decision (old branch `cellar-logo` in szaidman55/Tannin; not copied here).
7. Confirm the live Stripe account is in the owner's name with the right bank account; voucher VAT with the accountant. Optional: one small real purchase + refund.
8. Cancel the old Fraai WordPress hosting in writing (at least 3 months before the contract year ends).

## Next steps
1. Fill the 57 missing French texts in Admin > Texts (the whole /fr/gift page shows raw keys).
2. Connect this repo to Cloudflare Workers Builds so merging deploys.
3. Re-point the table QR codes from one2three to https://ta-nnin.be/drinks (then the admin is the only bar list).
4. Lightspeed menu sync, only once API access is granted (plan in docs/lightspeed.md).
5. Maybe Instagram sync (needs a Meta app ID/secret; not connected anywhere today).
6. Smaller: native French check; Brevo domain auth for bookings@ta-nnin.be; About team photos; floor plan; Vouni Panayia 'Woman in the Wine Press' region should be empty; search off-menu wines for more Cypriot bottles; delete the disabled Vercel webhook `tannin-web-vercel-live`; optional Google Search Console.

## Deploy (nothing is wired to GitHub; merging deploys nothing)
- From Sacha's Mac: fresh `git clone --depth 1` of main into `~/tannin-deploy-<date>`, `source ~/.config/tannin-cf/build-env.sh`, `npm ci --include=dev` (the Mac's npm omits dev), then `npm run cf:deploy` in apps/web and/or apps/admin. Wrangler for this account needs `XDG_CONFIG_HOME=~/.config/tannin-cf`.
- Mac auto mode blocks Claude from merging its own PRs and from deploying. Sacha merges from the phone and writes "deploy admin" (or "deploy web") in the working thread to unblock a deploy.
- Do not deploy from `~/Documents/GitHub/tannin-cloudflare`: it is behind main and would remove the content editor.

## Watch out
- In szaidman55/Tannin, pushing main deploys the Vercel demo (old database). Don't work there.
- `secrets/web.env` / `admin.env` on the Mac hold the OLD Supabase key; the live one is `NEW_SUPABASE_SECRET_KEY` in `secrets/supabase.env`.
- The Supabase connector in Claude sees only the OLD project, so it cannot read live data.
- Never write secrets, keys or payment details here.
