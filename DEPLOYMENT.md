# Deploy Tagit migrations and Edge Functions

Run these Bash commands from the **customer app** directory containing [supabase/config.toml](supabase/config.toml). The customer app, Admin and storefront share this backend. The examples use Supabase CLI **3.5.0** and explicitly target ExpressMart **production**. For staging, substitute its project reference in step 1.

## Deploy with pnpm

Use the terminal where you signed into Supabase. Check the account and secrets in steps 1 and 2 before the first release. Run the database deployment first, review its preview and confirm only the expected migrations. Continue to functions after verification succeeds.

```bash
cd /run/media/stephenj/4D95FDD44D7E4AC2/Projects/tagit/tagit
pnpm run db:deploy
pnpm run functions:deploy
```

| Command | Scope |
| --- | --- |
| `pnpm run db:deploy --dry-run` | Check remote history and preview pending migrations without applying them |
| `pnpm run db:deploy` | Preview and push pending migrations, then verify maps, RLS and Realtime |
| `pnpm run functions:deploy` | Deploy maps, payment, pay-on-delivery, service-payment and ai-assistant in order |
| `pnpm run functions:deploy maps` | Deploy only maps. Multiple function names also work. |
| `pnpm run functions:deploy --all` | Deploy every local Edge Function with an index.ts entry point, including unrelated functions |

The default project is **ExpressMart production**. Set `SUPABASE_PROJECT_REF` in the shell to override it for both scripts. The manual commands below use `PROJECT_REF` instead. For staging, set both variables to the same staging reference.

The [database script](supabase/deploy-db.sh) expects an existing Tagit database with both December service migrations recorded. It excludes the three November migrations when absent from hosted history. The [function script](supabase/deploy-functions.sh) uses server-side bundling and stops at the first failure. The older `pnpm run deploy:functions` command still defaults to all functions. The combined `bash supabase/deploy-maps.sh` runs both deployment steps in order.

Steps 3 and 4 below are the manual alternative. After pnpm succeeds, go to step 5.

### If permission is denied

- **42501 on nearby_places after an up-to-date push** came from the old verification query invoking the app RPC as the CLI reader. Rerun `pnpm run db:deploy` with the updated script. It checks the grants for `anon` and `authenticated` through PostgreSQL metadata. No change to the CLI role is needed.

- **AccessTokenRequiredError** means this CLI session cannot read a login. Run `supabase login` and `supabase projects list` as the same OS user in the terminal running pnpm. Avoid `sudo`. Check for a stale `SUPABASE_ACCESS_TOKEN` override without printing its value.
- **Project absent or forbidden** means you should confirm the account, project reference and role with the project owner. Access through a connected Supabase app is separate from a terminal login.
- **Shell permission denied** when executing a script directly can come from the executable bit or mount options. The pnpm commands invoke Bash explicitly.
- **DNS or network failures** require connectivity to `api.supabase.com`. Repeating login cannot fix name resolution.

## 1. Check the account and project

```bash
cd /run/media/stephenj/4D95FDD44D7E4AC2/Projects/tagit/tagit
supabase --version
supabase login
supabase projects list
```

Skip login if already signed in. Confirm that the intended project appears under the correct account. Use the same terminal for the rest of the guide.

```bash
export PROJECT_REF=meiljgoztnhnyvtfkzuh
supabase link --project-ref "$PROJECT_REF"
supabase migration list --remote="$PROJECT_REF"
supabase functions list --remote="$PROJECT_REF"
supabase secrets list --remote="$PROJECT_REF"
```

Enter the database password if prompted. In this CLI version, omitting `--remote` from database commands targets the local database. If your CLI rejects these flags, check `supabase db push --help` and `supabase functions deploy --help` before proceeding.

## 2. Check Edge Function secrets

[OpenFreeMap](https://openfreemap.org/quick_start/) supplies the map and [MapLibre](https://maplibre.org/) renders it. No payment card, account or key is needed to display maps, use GPS or position pins. Keep the on-map attribution visible. If your site uses a content security policy, test the isolated map frame, including jsDelivr scripts and CSS, OpenFreeMap resources and blob workers.

For address search and road calculations, create a [Geoapify free account and API key](https://myprojects.geoapify.com/). The [free plan](https://www.geoapify.com/pricing/) allows commercial use with attribution and includes 3,000 credits per day and up to five requests per second as checked on 2026-12-28. Credits are shared across users. A multi-seller checkout may need several routes. Monitor usage before enabling seller rates. If the key is missing or the quota is exhausted, uncached road quotes fail instead of charging an estimated fee.

If the database and other functions are already current, redeploy only `maps` with the single-function command in step 4. No provider-specific SQL migration is needed. Rebuild the apps and publish the storefront to replace the previous client maps. Keep the map document in sync across all three repositories.

Keep existing values unless you intend to change them. Use the project's **Edge Functions → Secrets** dashboard or the CLI. Changing shared payment keys affects existing functions immediately.

| Name | Used by |
| --- | --- |
| `GEOAPIFY_API_KEY` | Geoapify address search, road quotes and ETA. Required before enabling distance-based delivery, business radius limits or visit rates. |
| `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY` | Existing Paystack integration. Keep the pair in the same environment. |
| `STOREFRONT_URL` | Storefront callback validation. Use the deployed storefront origin including HTTPS. |
| `PAYSTACK_CALLBACK_URL` | Optional default payment return URL. Preserve existing routing. |
| `OPENROUTER_API_KEY` | Tag AI service discovery and product photo drafts. |
| `PRODUCT_VISION_MODEL` | Optional OpenRouter image model ID for `product-vision`. Overrides `express_settings.ai_model` for product drafts only. Leave unset to follow the admin setting. |

To add only the Geoapify server key without putting its value in shell history, run the following in Bash.

```bash
(
  set -e
  umask 077
  secret_file=$(mktemp)
  trap 'rm -f "$secret_file"' EXIT
  read -rsp "Geoapify server key: " maps_key
  printf '\n'
  test -n "$maps_key"
  printf 'GEOAPIFY_API_KEY=%s\n' "$maps_key" > "$secret_file"
  supabase secrets set --remote="$PROJECT_REF" --env-file "$secret_file"
)
supabase secrets list --remote="$PROJECT_REF"
```

Keep server keys out of client builds and Git. Supabase supplies the hosted runtime credentials. The mobile and web clients need no map keys. See [Supabase function secrets](https://supabase.com/docs/guides/functions/secrets).

## 3. Preview and apply migrations

Confirm a recent backup and test on a staging copy with PostGIS first. The migrations in this repository extend an existing marketplace database. Never run the disposable fixtures under `supabase/tests` on a shared project.

[CHECK.md](CHECK.md) records the December 27 service migrations as applied to production. Check the remote history again before running a push.

| Version | Production history |
| --- | --- |
| `20261227194808` | Service marketplace already applied |
| `20261227201050` | Service action permissions already applied |
| `20261227201530` | Maps, delivery pricing and tracking recorded remotely on 2026-12-28 |

Three older November files may appear only in local history. The maps SQL replaces an existing pay-on-delivery function. Confirm its six-argument signature and the service function exist before the first maps push.

```bash
supabase db query --remote="$PROJECT_REF" --read-only "
select
  to_regprocedure('public.place_pay_on_delivery_order(uuid,uuid,text,jsonb,numeric,uuid)') as existing_checkout,
  to_regprocedure('tagit_private.service_action(text,jsonb)') as service_action,
  exists(select 1 from pg_available_extensions where name='postgis') as postgis_available;"
supabase db push --remote="$PROJECT_REF" --skip-vault --dry-run
```

**Review the preview before proceeding.** For the first production maps release, expect only [20261227201530_maps_delivery_tracking.sql](supabase/migrations/20261227201530_maps_delivery_tracking.sql). Both functions should be present and PostGIS available. If the maps version is already remote, skip the push and use the verification queries below. After migration the checkout function has seven arguments.

If the CLI reports missing history, unexpected SQL or a missing prerequisite, stop and compare the hosted schema with the migration files. Avoid `--include-all`, history repair and database resets as shortcuts. Recover missing migration files from version control or reconcile the specific discrepancy first. A dry run lists pending files without testing their SQL.

Once the preview matches the intended release, apply it and review the confirmation prompt.

```bash
supabase db push --remote="$PROJECT_REF" --skip-vault
supabase migration list --remote="$PROJECT_REF"
supabase db push --remote="$PROJECT_REF" --skip-vault --dry-run
```

Check that version `20261227201530` appears remotely and no intended changes remain pending. See [Supabase database migrations](https://supabase.com/docs/guides/deployment/database-migrations).

## 4. Deploy the affected functions

The database push and function deployments are separate. From the same app directory, deploy these five functions for the combined maps and services release. The payment guard must precede service checkout. The block stops on the first failure.

```bash
(
  set -e
  for name in maps payment pay-on-delivery service-payment ai-assistant; do
    supabase functions deploy "$name" --remote="${PROJECT_REF:?Set PROJECT_REF first}" --use-api
  done
)
```

For a later change to only one function, replace `maps` with its directory name under `supabase/functions`.

```bash
supabase functions deploy maps --remote="$PROJECT_REF" --use-api
```

The API bundles functions without local Docker. Keep the JWT settings in [config.toml](supabase/config.toml). The maps handler checks the user token internally. Service payments validate signed Paystack webhooks or authenticate the caller. Preserve the existing webhook routing. Avoid applying `--no-verify-jwt` globally.

The repository also has [deploy-functions.sh](supabase/deploy-functions.sh). Running it without a function name deploys **all local functions** and defaults to production. Prefer the scoped commands above for this release. See [Supabase function deployment](https://supabase.com/docs/guides/functions/deploy).

## 5. Verify the release

```bash
supabase functions list --remote="$PROJECT_REF"
supabase db query --remote="$PROJECT_REF" --read-only "
select
  (select extversion from pg_extension where extname='postgis') as postgis,
  to_regprocedure('public.place_pay_on_delivery_order(uuid,uuid,text,jsonb,numeric,uuid,uuid)') as checkout,
  has_function_privilege('anon', to_regprocedure('public.nearby_places(float8,float8,int)'), 'EXECUTE') as nearby_anon,
  has_function_privilege('authenticated', to_regprocedure('public.nearby_places(float8,float8,int)'), 'EXECUTE') as nearby_authenticated,
  exists(select 1 from pg_publication_tables where pubname='supabase_realtime'
    and schemaname='public' and tablename='express_trip_points') as trip_realtime,
  (select count(*) from pg_class where relnamespace='public'::regnamespace and relrowsecurity
    and relname in ('express_store_maps','express_route_quotes','express_trip_points')) as protected_tables;"
curl -i -X POST "https://${PROJECT_REF}.supabase.co/functions/v1/maps" \
  -H 'Content-Type: application/json' -d '{}'
```

- Confirm the five functions are active with updated versions. Expect a PostGIS version, a checkout signature, `trip_realtime = true` and `protected_tables = 3`. Both nearby permission checks should be true. Test Nearby from the app to verify actual results.
- The unsigned maps request should return HTTP 401 with `Sign in first`. This checks rejection only. Sign in through the app to test address search, route quotes and ETA.
- In staging, verify a mixed-seller cart, pay on delivery, Paystack test-mode payment and verification, home-visit fees and rider revocation. Check **Edge Functions → Logs** for the failing function if a test fails.
- Release the storefront and native builds separately. Older clients cannot submit home-visit pins or delivery quotes. Keep seller map pricing disabled until compatible clients are available.

If a function deployment fails, fix the first error and rerun the affected function and any remaining steps. For a regression, redeploy a known-good compatible function revision. Correct an already-applied migration with a new forward migration. Record the verified project, migration versions and function versions in [CHECK.md](CHECK.md).
