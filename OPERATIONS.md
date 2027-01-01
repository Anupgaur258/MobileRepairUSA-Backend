# FIXTRIX production access and configuration

Local inventory only. Production values are unverified until the restricted receiver and an authorized server administrator can check the host. Keep server values in its existing protected environment file. Never copy local environment files into the release.

| Integration | Observed | Missing or unverified | Owner action |
|---|---|---|---|
| CloudOnFire Virtualizor | GitHub production has VPS_DEPLOY_KEY, VPS_HOST, VPS_KNOWN_HOSTS, VPS_PORT and VPS_USER | SSH denied on port 22. Receiver, backup and restart permissions unverified | Use the matching release receiver in the CloudOnFire Virtualizor administrator console. Require successful verify before approval. See LAUNCH.md. |
| Database | Local SQLite tests and a separate local MongoDB configuration | Active production engine and path unknown | Retain current DATA_DIR or MONGODB_URI. Verify SQLite backup.json or configure and test provider-native backup for MongoDB before promotion. No contact-based account merging. |
| SMS | Twilio messaging and Verify adapters | No local TWILIO_SID, TWILIO_TOKEN, SMS_FROM or TWILIO_VERIFY_SID | Use an approved sender and a Verify service with SMS enabled. WhatsApp additionally requires WHATSAPP_FROM. |
| Google | Spaceship DNS and optional HTML verification | No verified Search Console access | Add the property-specific TXT value at @ as described in SEO.md. |
| Bing | Verification tag support | No verified site access | Import the verified Google property or set BING_SITE_VERIFICATION on the server. |
| Maps | Census place coordinates, OpenStreetMap tiles, browser GPS | No paid key required for this implementation. Public tile availability and device permissions are external. | Keep attribution. Review tile usage before scaling. Grant location access only for an assigned active trip. |

## Access and privacy

Existing account login uses a normalized mobile and a random customer ID. A six-digit PIN is hashed with a distinct salt and scrypt. New repair bookings do not require an account. Account and IP limits persist in the database for the current single-instance deployment. Restart clears PIN sessions and rotates rider passwords. Accepted rider sessions retain their token until assignment expiry. GPS fixes are never restored. Use TRUST_LOCAL_PROXY=1 only behind the verified loopback proxy. Verify the server is bound to loopback and PUBLIC_URL is https://fixtrix.net. Never use a matching phone or email as proof of ownership. SMS recovery requires an approved Twilio Verify response.

Use Settings to configure the public phone, address and service ZIP used by booking and WhatsApp handoff. Email notices and Stripe card checkout are disabled. Staff notes stay private. Customer messages and history appear in My bookings.

Service points come from the [US Census Washington place gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_gaz_place_53.txt). They identify areas, not business addresses. Rider coordinates remain on the first-party relative map and expire after 60 seconds.

## YearlyVM migration gate

The original flat deployment is outside the receiver layout. Never run the receiver installer as a substitute for migration. First run yearlyvm_inspect.py privately and review any unexplained source edits. Back up the whole original tree including Git metadata, modifications, environment, service definitions, Caddy configuration and external uploads. Confirm database engine and take a consistent database-native snapshot. Restore into an isolated directory, check integrity, compare record counts and media checksums, and rehearse return to the original service before switching. Keep the original paths intact.

Use a separate unprivileged service identity. Keep secrets and database outside the release tree, inaccessible to fixtrix-deploy. Set the verified absolute DATA_DIR or MONGODB_URI and UPLOAD_DIR through a protected systemd environment file. The service working directory must resolve through current/backend. The backend reads frontend and Admin relative to its working directory, so each changed combined release needs a restart. Do not restart for a duplicate manifest.

For SQLite only, install the validated backup helper and root-owned settings per LAUNCH.md after migration. Enable fixtrix-backup.timer with its matching unit only after testing a manual snapshot and restore. For MongoDB require a verified native backup gate first. Monitor free space daily. Keep at least two verified recent snapshots locally when capacity allows. Send snapshots to a separate encrypted restic repository with independent, restricted credentials. Retain 14 daily, 8 weekly and 12 monthly snapshots off-site. Test isolated restores monthly. Never prune an existing backup automatically before verifying its off-site copy.

Keep the production approval until restricted verify, backup and restore, rollback, approved SMS enrollment and a supervised release succeed. Then restrict the GitHub production environment to protected main and remove only the required reviewer gate. Frontend and Admin main pushes start their own CI. The backend scheduled reconciler checks all three exact CI results every five minutes, subject to Actions scheduling, and backend CI also triggers reconciliation directly. A failed promotion requires a retry or manual dispatch of the verified revisions.
