# TelcoPay rollout

Paystack is the default for all nine routes. Admin settings affect new checkouts on updated clients. Old clients continue to use Paystack. Update the backend before publishing either app.

## Configuration

1. Rotate any credentials previously pasted into messages. Set TELCOPAY_API_KEY and TELCOPAY_WEBHOOK_SECRET in Supabase Edge Function secrets. Keep the existing Paystack keys. Use separate test credentials and a separate Supabase project for sandbox payments. The production project rejects test keys.
2. In the main app directory, run `bash supabase/deploy-telcopay.sh` to preview. The script targets ExpressMart production. After testing on staging, `bash supabase/deploy-telcopay.sh --apply` applies only the TelcoPay migration and deploys payment and service-payment. The latter receives both providers' callbacks and verifies signatures or caller tokens internally.
3. Set the TelcoPay webhook URL to `https://meiljgoztnhnyvtfkzuh.supabase.co/functions/v1/service-payment` for production. Use the corresponding project host on staging. Subscribe to collection and disbursement success and failure events. Leave the existing Paystack webhook configured.
4. Publish the updated main app and preview Admin. Under Settings → Payment gateways enable individual routes. Start with a single platform fee. Keep the secret TELCOPAY_MARKETPLACE_ENABLED unset until seller collections, settlement terms and fees have been confirmed. Set it to `true` to unlock product and service splits and payout release. Refresh Admin after secret changes.
5. In staging verify a collection, an interrupted checkout, the callback and status payloads, an invalid signature, an external refund, and one MoMo and bank payout. Confirm status responses include data.reference, type, currency, amount and status. Confirm the account lookup returns account_name or name. The integration refuses mismatches.

## Operations

- For a new eligible checkout an enabled route uses TelcoPay Mobile Money. Paystack handles coupons, custom product prices, unverified payout methods and seller shares above GH₵10,000. Existing service bookings still require a connected seller account for regular provider payments.
- After successful collection, the database stores one held share per seller. Each share includes delivery and deducts the commission snapshot. The platform absorbs gateway costs. The commission shown is gross before those costs.
- Admin → Settings → Payment gateways → Payouts shows held shares. Check the collection reference and available merchant balance first. Select the seller's registered network or enter their TelcoPay bank code. Verify the returned name and last four digits against the seller's details. Send only after delivery or service completion. Check status if no callback arrives.
- An ambiguous transfer stays in sending. Reconcile against the TelcoPay portal using the share ID and payout reference. Never issue another transfer just because the first response was lost. Failed or reversed transfers require manual review.
- For disputed service payments, return funds externally and record the receipt under Collections. Recording a receipt does not move money. Resolve the dispute afterwards if it remains open. Product refunds and already released payouts need separate reconciliation.
- Switch a route off to return new payments to Paystack. Check outstanding prompts before retrying. Keep credentials and callbacks active until pending transfers are reconciled.

## Local checks

Run `deno test --no-lock --node-modules-dir=none --allow-env=TELCOPAY_API_KEY,TELCOPAY_WEBHOOK_SECRET,SUPABASE_URL,TELCOPAY_MARKETPLACE_ENABLED supabase/functions/_shared/telco_test.ts supabase/functions/payment/commission_test.ts`. Tests mock the network. SQL fixtures under supabase/tests/telco are for a disposable database with the service fixture and migrations already loaded. Run fixture.sql, the TelcoPay migration and flows.sql in that order.
