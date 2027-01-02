# FIXTRIX production access and configuration

Production uses the restricted YearlyVM receiver. Keep server settings outside the release archive. Never copy local environment files into production.

| Integration | Observed | Missing or unverified | Owner action |
|---|---|---|---|
| CloudOnFire Virtualizor | Pinned SSH receiver with backup and restart permissions | General shell access is outside the deployment role | Use the existing release workflow in LAUNCH.md. |
| Database | SQLite at /var/www/mbbrep/backend/data/shop.db and uploads at /var/www/mbbrep/uploads | Verify off-site retention separately | Keep both paths outside releases. Never restore the database automatically during code rollback. |
| SMS | Twilio messaging and Verify adapters | No local TWILIO_SID, TWILIO_TOKEN, SMS_FROM or TWILIO_VERIFY_SID | Use an approved sender and a Verify service with SMS enabled. WhatsApp additionally requires WHATSAPP_FROM. |
| Google | Spaceship DNS and optional HTML verification | No verified Search Console access | Add the property-specific TXT value at @ as described in SEO.md. |
| Bing | Verification tag support | No verified site access | Import the verified Google property or set BING_SITE_VERIFICATION on the server. |
| Maps | Census place coordinates, OpenStreetMap tiles, browser GPS | No paid key required for this implementation. Public tile availability and device permissions are external. | Keep attribution. Review tile usage before scaling. Grant location access only for an assigned active trip. |

## Access and privacy

Existing account login uses a normalized mobile and a random customer ID. A six-digit PIN is hashed with a distinct salt and scrypt. New repair bookings do not require an account. Account and IP limits persist in the database for the current single-instance deployment. Restart clears PIN sessions and rotates rider passwords. Accepted rider sessions retain their token until assignment expiry. GPS fixes are never restored. Use TRUST_LOCAL_PROXY=1 only behind the verified loopback proxy. Verify the server is bound to loopback and PUBLIC_URL is https://fixtrix.net. Never use a matching phone or email as proof of ownership. SMS recovery requires an approved Twilio Verify response.

Use Settings to configure public contact details. Booking saves the request before opening a customer email draft. The customer chooses whether to send it. Staff notes stay private.

Service points come from the [US Census Washington place gazetteer](https://www2.census.gov/geo/docs/maps-data/data/gazetteer/2024_Gazetteer/2024_gaz_place_53.txt). They identify areas, not business addresses. Rider coordinates remain on the first-party relative map and expire after 60 seconds.

## YearlyVM recovery and retention

The active release runs through /var/www/mbbrep/current/backend as fixtrix-app. Keep the previous release and protected shared configuration available for rollback. Verify database integrity and rehearse restores outside live paths.

Use a separate unprivileged service identity. Keep secrets and database outside the release tree, inaccessible to fixtrix-deploy. Set the verified absolute DATA_DIR or MONGODB_URI and UPLOAD_DIR through a protected systemd environment file. The service working directory must resolve through current/backend. The backend reads frontend and Admin relative to its working directory, so each changed combined release needs a restart. Do not restart for a duplicate manifest.

For SQLite only, install the validated backup helper and root-owned settings per LAUNCH.md after migration. Enable fixtrix-backup.timer with its matching unit only after testing a manual snapshot and restore. For MongoDB require a verified native backup gate first. Monitor free space daily. Keep at least two verified recent snapshots locally when capacity allows. Send snapshots to a separate encrypted restic repository with independent, restricted credentials. Retain 14 daily, 8 weekly and 12 monthly snapshots off-site. Test isolated restores monthly. Never prune an existing backup automatically before verifying its off-site copy.

Production promotion is automatic for verified main revisions. A failed promotion requires investigation before retrying. Check the receiver backup path and rollback outcome, then compare the public health release ID with the artifact manifest.
