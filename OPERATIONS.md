# FIXTRIX production access and configuration

Local inventory only. Production values are unverified until the restricted receiver and an authorized server administrator can check the host. Keep server values in its existing protected environment file. Never copy local environment files into the release.

| Integration | Observed | Missing or unverified | Owner action |
|---|---|---|---|
| Hostinger | GitHub production has VPS_DEPLOY_KEY, VPS_HOST, VPS_KNOWN_HOSTS, VPS_PORT and VPS_USER | SSH denied on port 22. Receiver, backup and restart permissions unverified | Use the matching release receiver in the Hostinger administrator console. Require successful verify before approval. See LAUNCH.md. |
| Database | Local SQLite tests and a separate local MongoDB configuration | Active production engine and path unknown | Retain current DATA_DIR or MONGODB_URI. Verify SQLite backup.json or configure and test provider-native backup for MongoDB before promotion. No contact-based account merging. |
| Card payments | Stripe checkout, reconciliation and full refund code | No local STRIPE_KEY or STRIPE_WEBHOOK_SECRET | Configure the appropriate Stripe account and signed endpoint below. Verify in test mode before live use. |
| SMS | Twilio messaging and Verify adapters | No local TWILIO_SID, TWILIO_TOKEN, SMS_FROM or TWILIO_VERIFY_SID | Use an approved sender and a Verify service with SMS enabled. WhatsApp additionally requires WHATSAPP_FROM. |
| Email | Resend adapter | No local RESEND_KEY or EMAIL_FROM | Verify sender domain in Resend and configure the server key and sender. Check provider delivery logs. |
| Google | Spaceship DNS and optional HTML verification | No verified Search Console access | Add the property-specific TXT value at @ as described in SEO.md. |
| Bing | Verification tag support | No verified site access | Import the verified Google property or set BING_SITE_VERIFICATION on the server. |
| Maps | Census place coordinates, OpenStreetMap tiles, browser GPS | No paid key required for this implementation. Public tile availability and device permissions are external. | Keep attribution. Review tile usage before scaling. Grant location access only for an assigned active trip. |

## Payment events

In Stripe Workbench create a webhook destination at https://fixtrix.net/api/stripe/webhook for checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed and checkout.session.expired. Use its signing secret in the same mode as the API key. Checkout reconciliation retrieves the provider session and checks the payment intent. Verify successful and failed checkouts, duplicate delivery and refunds against a test account before enabling real payments. Issue refunds through Admin and reconcile any changes made directly in Stripe.

## Access and privacy

New accounts use a normalized mobile and a random customer ID. A six-digit PIN is hashed with a distinct salt and scrypt. The account and IP gates are in memory for the current single server process. Restart clears these gates and PIN sessions. Use TRUST_LOCAL_PROXY=1 only behind the verified loopback proxy. Verify the server is bound to loopback and PUBLIC_URL is https://fixtrix.net. Existing email and guest bookings stay separate. Never use a matching phone or email as proof of ownership. SMS recovery requires an approved Twilio Verify response. Initial account creation does not verify possession of the phone.

Use Settings to inspect provider configuration and the notification queue. Provider acceptance is distinct from delivery. Staff notes stay private. Customer messages and history appear in My bookings.

Service points come from the [US Census Washington place gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_gaz_place_53.txt). They identify areas, not business addresses. Rider coordinates remain on the first-party relative map and expire after 60 seconds.
