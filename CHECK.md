# Tagit services, maps and delivery

Checked items are implemented locally. Hosted release and device checks are tracked separately below.

## 1. Home discovery
- [x] Single-photo feed cards use the full card width and adjust height to the photo on load, including older uploads without dimensions in the URL.
- [x] All mixes services with the existing product feed. Products excludes services.
- [x] Home → Services shows a service-only feed with a Find a service link to the directory. Following includes services from followed sellers. The feed previews up to 32 active listings. Classic Home, Search and Store retain their directory links.
- [x] Product feed remains usable when the services backend is unavailable.

## 2. Categories and search
- [x] Main app → Find a service. Added category icons, quick links, collapsible filters, GPS distance sorting and responsive service cards. Simulated category selection, GPS, detail navigation and one to three columns.
- [ ] Check the directory on a device with live listings and location permissions.
- [x] Seed ten service categories with examples and provider-defined specialties.
- [x] Filter by keyword, category, mode and town. Rank by distance when both parties supply coordinates.
- [x] Rank recommendations using recent categories on the device, followed sellers, ratings and paid placement.

## 3. Seller tools
- [x] Offer a service and Edit use six steps with validation, progress, Back, discard confirmation and editable review. Changes stay in memory until submission or exit.
- [ ] Check the wizard on a device with real media, pin selection and a test seller account.
- [x] Seller catalog links to Service Studio and bookings.
- [x] Create, edit, pause and resume listings with portfolio photos, video and booking requirements.
- [x] Support fixed, starting, hourly, daily, package and quote rates.
- [x] Set deposit percentage, weekly hours, duration, coverage radius and service modes.

## 4. Service details
- [x] Share active services using the same tag icon as product feed cards. On cards the tag sits after Book now or Get quote. Home, directory, details, related listings and Studio use the service URL with a browser clipboard fallback. Native share, browser share and clipboard checks used simulated APIs.
- [ ] Publish the customer web route `/services/:id` and association files, rebuild Android for the new intent filter, and test shared links on devices. Confirm the Apple application identifier prefix and bundle ID in `public/.well-known/apple-app-site-association` against the signed iOS build. The existing identifier differs from the current bundle ID.
- [x] Show portfolio, verified provider profile, reviews, pricing, related listings and chat.
- [x] Show free slots in Ghana time for up to 91 days. One appointment occupies the provider across all listings.
- [x] Restrict reviews to completed bookings.

## 5. Bookings and negotiation
- [x] Direct requests, quote requests, private job photos, counteroffers, approval, cancellation and delivery.
- [x] Open current offers from both chat screens. Check the latest quote and availability server-side.
- [x] Customer completion, review and dispute workflows.

## 6. Database
- [x] Create migration `supabase/migrations/20261227194808_service_marketplace.sql` with RLS, private attachment storage and booking/payment functions.
- [x] Run the migration and `supabase/tests/services/flows.sql` against disposable PostgreSQL 17 fixtures. This covers access controls, double booking, payments, upgrades, refunds, disputes and reviews.
- [x] Applied `20261227194808_service_marketplace.sql` and `20261227201050_restrict_service_action.sql` to ExpressMart production (`meiljgoztnhnyvtfkzuh`) on 2026-12-27. Three unrelated older migrations remain untouched.
- [x] Verified both versions in hosted migration history, RLS on all 11 tables, 10 categories and the private service-requests bucket. Public API checks returned 200 for categories, listings and slots. The anonymous role cannot read bookings or run service actions. No live listings were added.

## 7. Monetization
- [x] Paystack deposit and balance checkout, provider subaccount splits and platform commission.
- [x] Seven-day featured and sponsored placements, manually renewable 30-day premium access, and paid verification requests with admin review.
- [x] Keep commission at zero and paid upgrades disabled until admins configure rates.
- [x] Reserve disputed charges before requesting full refunds and confirm provider status before changing paid totals.

## 8. Administration, Tag AI and release
- [x] Admin → Moderation → Services or Providers opens pending requests first. Search, filter by status and confirm a decision. Android export and simulated approval, blocking and rejection checks passed.
- [x] Admin Settings → Service marketplace retains map pins, rates, review moderation, disputes, payments and analytics.
- [ ] Verify the new queues on a device with a signed-in admin and test records.
- [x] Tag AI can search listings and open service results or a specific provider listing. Customers control booking and checkout.
- [x] Type-check the three changed Edge Functions with Deno. Export Admin Android.
- [x] Export customer Android, iOS and web. All eight Node tests passed.
- [ ] Deploy the payment reference guard in `payment`, then `service-payment` and `ai-assistant`. No function deployment is included in the database migration.
- [ ] Verify Paystack test-mode split settlement, deposit, balance, failure recovery, refund and signed webhook routing. Keep existing webhooks intact. The app also provides manual payment verification.
- [ ] Test real account roles, uploads, nearby results, chat, AI responses, admin moderation and both apps on devices before publication.
- [ ] Publish customer and admin builds.

### Operating notes
The provider payout uses the existing Paystack subaccount at checkout. This flow does not hold funds until job completion. The service directory filters loaded results by town or coordinates. Nearby queries the database by radius. A refund with an uncertain provider response must be reconciled by reference before retrying. Use the fixture file only in an empty disposable test database.

## 9. Maps and delivery • 2026-12-27

See [Deploy Tagit migrations and Edge Functions](DEPLOYMENT.md) for release commands and checks.

Implemented locally in the customer app, Tagit Admin, storefront and Supabase. The production migration history is confirmed below. Function and client releases remain unverified.

### Discovery and addresses
- [x] Home → Nearby and Services → Nearby map. Start in Accra, use GPS on request, search an address, drag a pin or pan and choose Search this area.
- [x] Show published shops and active services with public coordinates, preview a result and open its listing or directions. Filter by name/category text, type, 4+ stars, same-day appointments and 1/5/10/25/50 km. PostGIS returns up to 150 results per type before local filters. Distance here is straight-line.
- [x] Save a delivery pin, GhanaPost GPS code and landmark/instructions in Addresses and Checkout. The storefront supports a pin for the current order. GhanaPost GPS is a text reference. Road routing uses the coordinates.
- [x] Seller catalog → Business location, pickup and delivery rates. Public business pins are separate from delivery addresses. Set a public service-area pin in Service Studio.
- [x] Admin Settings → Service marketplace → Map pins. Review seller pins on the native map, open directions and block/unblock the pin. Private trip locations remain limited to participants.

### Pricing and checkout
- [x] Authenticated `maps` Edge Function for Geoapify address search, driving distance and duration, and trip ETA. Limit requests per account and reuse recent distances for matching endpoints from that account.
- [x] Each published, unblocked seller with a delivery rate, base fee, free threshold or radius replaces product shipping with one delivery charge per seller. Base plus road kilometres × rate, rounded to pesewas. A positive free threshold uses that seller’s subtotal before coupons. Zero radius means unlimited. A radius alone means free delivery inside that radius. Other sellers retain per-item shipping.
- [x] Pickup applies to the whole cart when every seller allows it. Pickup costs zero. App checkout still selects a saved address for contact details. Storefront pickup asks for name and phone.
- [x] Validate ownership, destination, origin, rates and 15-minute expiry server-side. Paystack uses the initialized seller breakdown on verification. Pay on delivery rechecks inside the existing order transaction.
- [x] Require a home-visit pin. Use the published business origin, business radius and separate visit rate. Add travel once to fixed bookings or accepted offers. Service-area locations are for discovery.

### Tracking
- [x] Open a shipped order as seller to share location or invite a rider. Nearby → Join a delivery as rider accepts a one-use 15-minute code and lists resumable assignments. Assignment access lasts up to eight hours and can be revoked.
- [x] Confirmed home visits allow provider sharing from two hours before start through two hours after end. Foreground sharing is opt-in and stops on leaving the screen or backgrounding. No background tracking.
- [x] Store the latest point per job. Realtime updates plus 15-second refresh, on-demand arrival estimates, two-minute visibility cutoff and cleanup on status change. Stale points left by a crashed client are removed on subsequent map requests.

### Local verification
- [x] All 15 Node tests passed across `tests/*.mjs`, including pin validation, rounding, visit pricing, radius, free delivery and pickup.
- [x] Deno checked `maps`, `payment`, `pay-on-delivery` and `service-payment`. Expo exports passed for customer and Admin on Android, iOS and web. Storefront TypeScript and ESLint passed for the checkout changes.
- [x] Disposable PGlite tests passed for service regression, map roles and moderation, rider invitation/resume/revocation, quote changes, visit fees and a mixed two-seller pay-on-delivery checkout including retry. Docker was inaccessible. Local spatial functions were test doubles, so these results do not validate PostGIS distances or production schemas.

### Release checklist
- [ ] Run SQL on a disposable PostGIS-enabled PostgreSQL database. In order, load `supabase/tests/services/fixture.sql`, both service migrations, `supabase/tests/maps/fixture.sql`, `20261227201530_maps_delivery_tracking.sql`, then both suites’ `flows.sql`. Never apply fixtures to a shared database.
- [x] Switched customer, Admin and storefront maps to [OpenFreeMap Positron](https://openfreemap.org/quick_start/) and MapLibre GL JS on 2026-12-28. No map key or Google billing is required. External directions use OpenStreetMap.
- [x] Verified dependency lockfiles, pin handling and route conversion with simulated MapLibre and Geoapify responses. Checked missing credentials, quota failures and missing routes.
- [x] Full-screen maps on 2026-12-28. Nearby opens with floating search, filters and a collapsible results list. App and storefront pickers save on Confirm pin. Trip tracking and Admin pin review expand from previews.
- [x] Simulated Back and Confirm in both pin pickers. Checked zoom preservation, explicit recentering and attribution positioning in the map tests.
- [x] Customer, Admin and storefront maps start in 2D. The 3D button tilts the camera and zooms to at least level 16. Building shapes and heights depend on OpenFreeMap coverage. The map follows the active theme in either view. The right-hand controls run vertically in the order 2D, 3D, light/dark toggle, +, −. The sun or moon switches only the current map until the app theme changes or the map reopens.
- [x] Simulated mode changes verified building visibility, zoom restoration, control order and automatic theme changes while in 3D. Storefront TypeScript and map lint checks passed.
- [ ] Verify 3D buildings, control placement, marker visibility and night contrast on devices and browsers.
- [ ] Test live tiles, pan/drag, GPS and attribution on Android, iOS and browsers. MapLibre runs in an Expo WebView on mobile and a sandboxed iframe on web. Internet access, WebGL and access to jsDelivr and OpenFreeMap are required.
- [ ] Set `GEOAPIFY_API_KEY` in Supabase secrets for search, road quotes and trip ETA. Confirm real Ghana addresses and routes. Without the key, pin placement, GPS, nearby results, sharing, pickup and ordinary per-item shipping remain independent of Geoapify. Leave road pricing and radius rules off until routing works.
- [x] On 2026-12-28 the production CLI showed `20261227201530` in remote history and reported the database up to date. The three November files remain local-only in migration history.
- [ ] Rerun `pnpm run db:deploy` to verify PostGIS, grants, RLS and Realtime publication. The original verification hit SQLSTATE 42501 when calling nearby_places as the CLI reader. The updated check inspects client grants.
- [ ] Deploy `maps`, `payment`, `pay-on-delivery` and the pending service functions before enabling seller rates. Existing clients cannot supply route quotes or home-visit pins.
- [ ] Verify test-mode Paystack splits, deferred verification, price changes, expired quotes, denied GPS, pickup, multiple sellers, navigation, rider revocation, backgrounding and stale positions on real devices. Review retention of address snapshots in route quotes before production. Quote expiry limits checkout validity and does not delete the row.
- [ ] Build new native clients with the maps dependencies, release both apps and publish the storefront. No OTA-only rollout to clients missing native modules.
