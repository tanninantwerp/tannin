# Lightspeed (till) integration: research

Researched 2026-12-01. Nothing is built yet. Goal (Sacha): when a dish, drink or wine is changed or hidden in the admin, the same change lands in Lightspeed; and online gift vouchers (Stripe) can be spent at the till, with partial spends reducing the balance.

## Which Lightspeed

Sacha says Tannin uses "Lightspeed L for restaurants". Lightspeed sells two restaurant tills in Belgium, with different APIs:

- **L-Series** (the original Ghent-built Posios till). Back office "Restaurant Manager". App icon: red logo on white.
- **K-Series** (ex-iKentoo). Back office https://manager.lsk.lightspeed.app. App icon: white logo on red.

Lightspeed now sells and promotes K-Series in Belgium and offers L-Series customers an upgrade (https://www.lightspeedhq.com/fr/legal/spring-promo-fr/). No European end date for L-Series found.

**Confirmed 2026-12-01 (Sacha): Tannin is on L-Series.** So the L-Series API applies, and voucher option 2 below (K-Series web extension) is not available unless Tannin moves to K-Series.

## API access

- **L-Series:** REST API, OAuth2 (authorization code). Access only for partners and "pre-selected developers/customers", approved by Lightspeed's Partnerships team (alliances@lightspeedhq.com) or Hospitality Product team; sign the API Terms of Use; build on a staging account; then a validation meeting (live demo) before production access. Base URLs https://test.lightspeedapis.com/resto/ and https://lightspeedapis.com/resto/. Docs: https://developers.lightspeedhq.com/resto-api/introduction/gettingstarted/ and Postman https://www.postman.com/lightspeedhq/workspace/l-series-api/overview (collection not public). The public pages do not list the product endpoints; older L-Series docs used `rest/inventory/productgroup` and `rest/inventory/product` (name, price, visible). To confirm on staging.
- **K-Series:** public docs https://api-docs.lsk.lightspeed.app (Items, Menus integration v2, Rich item, Financial, Order and Pay, webhooks). Also partner/approval gated (https://api-portal.lsk.lightspeed.app).
- Cost: no public API fee found for either; ask Lightspeed (may depend on the subscription plan).

## Menu sync (feasible)

One-way push, admin -> Lightspeed, on save. Needed on our side:
- A link from each `menu_items` / `drinks` / `wines` row to its Lightspeed item id (new column or link table), filled once by a matching run (export Lightspeed items, match by name, fix by hand).
- Mapping: `name`, `price`; `on_menu=false` -> hidden/not visible on the till; `sold_out` probably stays out (the till has its own). Website-only fields (notes, grapes, allergens, position) are not pushed.
- Differences: ranged prices (`price`/`price_mid`/`price_max`, e.g. Iberico 11/16/19) are separate items or variants in Lightspeed; a wine with `glass` and `bottle` is two till items. New items in Lightspeed also need a tax rate and accounting group, so creating items from the admin is phase 2; first only edit/hide items that are linked.
- Runs from the admin Worker (Cloudflare) with the OAuth token stored as a secret plus a refresh token in the database; a sync log so a failed push is visible and retried.

## Gift vouchers (partly feasible)

Key limit, stated in Lightspeed's K-Series docs (https://api-portal.lsk.lightspeed.app/guides/integration-guides/gift-cards/understanding-gift-cards): **creating gift cards or adding money to them by API is not supported, only redemption.** So a Stripe-sold voucher cannot be pushed into Lightspeed's own gift card balance automatically.

Options:
1. **No API (works today):** keep our admin as the voucher ledger (`gift_vouchers`, `redeem_gift_voucher` already handles partial spends and balance). At the till: look up the code in admin.ta-nnin.be > Vouchers, redeem the amount, and close the bill in Lightspeed with a payment type "Online gift voucher". Two screens, no build.
2. **K-Series only:** a Lightspeed Web Extension (a small web page inside the till) that asks for the voucher code, calls our API to check and deduct, and adds the payment to the bill (`pos_addPayment`, partial spends supported). Fully synced, one screen. Same pattern Gift Up uses (https://help.giftup.com/article/228-lightspeed-k-series).
3. **L-Series native gift cards:** L-Series can import gift cards from a CSV (Restaurant Manager > Payments > Gift Cards). We could export paid online vouchers for import, then the till handles partial spends itself; but import is manual and our admin balance would no longer be the truth.

## Recommendation

1. (done) Tannin is on L-Series.
2. Tawat (account owner) asks his Lightspeed account manager: API access as a customer for a custom integration (menu items + gift card redemption), cost, and whether an L-Series to K-Series move is planned. If a move is coming, build for K-Series only.
3. Meanwhile use voucher option 1 (needs only a payment type in Lightspeed).
4. Once access is granted: build the menu push (link table, matching run, push on save), then the voucher web extension if on K-Series.
