# FIXTRIX • Tacoma repair studio

## Run the three projects together

Keep admin, backend and frontend as siblings on Linux. The original capitalized layout also works. Use Node 24 and npm. In a fresh checkout run the following from MBBREP in PowerShell.

```powershell
Set-Location Frontend
npm.cmd ci
npm.cmd run build:live
Set-Location ../Backend
npm.cmd ci
npm.cmd run setup -- owner@example.com
npm.cmd start
```

For existing installations preserve the environment and data directory. Never run setup on the live host. Use separate browser profiles for staff and customers. Restarting clears staff sessions and active rider assignments. Never commit environment files or data.

For frontend hot reload run npm.cmd run dev in Frontend alongside the default API. Use port 4100 for Stripe returns and the staff console. Rebuild Frontend after changing its settings. Run npm.cmd test in Backend for the isolated API suite or node test.mjs --browser with Edge installed for the mobile check. Tests use separate data/test-* directories and generated credentials.

## Owner workflow

The development site at http://localhost:5180 and the server at http://localhost:4100 use the connected booking wizard. The default static build served independently on Vercel or with npm run preview stays in demo mode. Demo appointments are local to that browser. Use the Backend server for shared bookings and the staff dashboard. Keep the customer and staff sessions in separate browser profiles.

The seven steps are device, model, storage, repair, time, contact details and review. Booking progress reaches 100% once a request is saved. Repair progress is a separate indicator on the dashboard and starts at 0% until staff confirm the appointment. The staff booking list can be searched by model, capacity, repair ID or customer, and filtered by status and appointment date.

1. In Services, add an image from Photos, title, description and dollar amount. Save to publish. Expand a saved service to edit or delete. Replace the seed estimates before taking requests. Estimates are per service, independent of model and storage.
2. Customers create a mobile PIN at checkout. Existing email accounts and guest sessions keep their previous access. Never merge bookings by matching contact fields. They select a device, storage, issue and Pacific time, then request pickup or drop-off. By default, one appointment per hour is available Monday through Saturday from 10 am through 5 pm for the next 30 days. The request reserves the slot. An address is required. Customers may reschedule or cancel in Requested or Confirmed status. Only staff acceptance confirms a booking.
3. Approve or reject in Bookings. For pickup, dispatch a rider, mark arrival and record receipt. For in-store drop-off, record receipt directly. Set a repair estimate of 1 to 15 days. Save the intake notes and image before sending a final quote. Customer approval records authorization and time. Start repair, check Power, Display and Function, mark Ready, dispatch a return rider and mark arrival (or arrange in-store collection for drop-offs), collect balance, then complete. Only check the cash box if payment was actually collected. Completion starts one-year coverage. Customer downloads include payment entries and warranty as text.
4. Use the support thread for changes, questions or refund requests. Review and publish completed-job feedback. Under Payments, refund a full Stripe payment after review. Cancellation does not automatically refund. For cash, return the money first and record the full refund once. Partial and pending provider refunds need manual reconciliation. Use Inventory to record stock counts and expenses separately. Reports show lifetime totals before processor fees and taxes.

## Launch dependencies

* Set PUBLIC_URL in Backend/.env to the exact HTTPS origin without a trailing slash. Configure DNS and run Caddy with the supplied Caddyfile for fixtrix.net and www.fixtrix.net after both DNS records point to the VPS. Keep the app on loopback behind Caddy. Verify certificate renewal, mobile access, trusted proxy rate limits and device behavior on a real iPhone before accepting customers.
* Set STRIPE_KEY to a test key first. Checkout offers up to $25 deposit after confirmation, then the remaining balance after quote approval. Stripe-hosted checkout handles card entry. Test Apple Pay and Google Pay with eligible accounts, browsers and devices. Payments reconcile on return and by polling each minute. Test delayed payments, abandoned sessions, refunds and receipts. Enable provider receipts. Configure the signed webhook in OPERATIONS.md.
* Resend email uses RESEND_KEY and EMAIL_FROM. Twilio uses TWILIO_SID, TWILIO_TOKEN, SMS_FROM and WHATSAPP_FROM (including whatsapp: prefix). Use approved senders and templates as required. Confirm consent, opt-out handling and delivery before launch. Unconfigured channels leave messages queued. Review pending notices before enabling integrations and preserve the existing DATA_DIR on upgrades. Failed delivery attempts stop at five. Reminders run the day before confirmed appointments while the service is running.
* Open Admin Settings to enter the public email, phone, address and full Instagram profile URL. Set the working days, opening and closing hours and closure dates there. Existing reservations remain unchanged. Verify domain ownership and indexing separately. The frontend builds separate HTML entry points for public pages, policies and blog articles. A content editor and an Instagram feed are outside this build.
* Confirm actual location, hours, price list, supported models, deposits, tax handling, pickup radius and one-year warranty. Model choices are intake labels. Have Washington counsel review policy drafts and authorization language. Never collect a device passcode in messages or reports.
* The current single-process SQLite deployment stores references to new photos in records and account sessions in memory. Protect the data directory. Startup and daily snapshots rotate by weekday locally. Schedule encrypted off-site backups separately and test restore into a new directory with the server stopped. Review retention and access. Before expansion, paginate the job list, add staff roles and audit logs, use shared sessions and a transactional database with per-location scheduling. Add email verification, account recovery, security review and monitoring before a public rollout.

## Rider dispatch and live location

Use one shared HTTPS backend on all devices. Localhost works for testing on one machine. The standalone static demo has no shared tracking.

Enter the rider name, phone and ETA. Copy login details and share privately with that rider. Each password opens one assignment at /rider. Reassign to revoke access. After acceptance both sides can call each other. The rider can open directions in Google Maps and opt into live GPS while the page stays open. Mark arrival in Admin to close access.

Customers open My repairs. A pin added at the service address during booking enables straight-line distance. Staff can adjust the arrival estimate during the trip. The customer tracking view does not estimate traffic.

Mark arrival only after verifying it. This closes the link and clears the latest position. A fresh link is required for return delivery. GPS fixes expire after 60 seconds. Links expire after eight hours or a server restart. Reissue a link from the active job if needed.

## Controlled production release

The production release workflow follows successful Backend main CI and polls every five minutes for new Frontend or Admin main revisions. GitHub may delay scheduled runs. It checks each exact push result, tests the combined bundle and requests production promotion. The environment reviewer gate stays in force during bootstrap. Reject stale pending promotions before approving a newer candidate. Use manual dispatch with deploy selected to retry a failed release. Promotion rechecks the three main heads after approval. Manual dispatch with deploy disabled runs the combined browser suite without promoting. The public repositories use the built-in read-only token. For private repos supply RELEASE_READ_TOKEN with read-only Contents and Actions on all three. Restrict the production environment to main and require approval of the three SHAs printed in the job summary. Set VPS_HOST, VPS_PORT, VPS_USER, VPS_DEPLOY_KEY and VPS_KNOWN_HOSTS there. Verify the SSH fingerprint separately. Never use a root key.

Before activation, verify the actual service paths under /var/www/mbbrep and back up and restore-test the database off-host. A dedicated restricted account must have a forced receiver for the command 'promote SHA256 RELEASE_ID' with no shell, forwarding or PTY. The workflow sends the verified gzip archive on stdin. The receiver is a server prerequisite. It must check the SHA256, unpack only allowlisted regular files under a fresh releases directory, run npm ci --omit=dev in backend and preserve the existing external environment and data directory. Refuse if the live layout is not prepared. Record the previous symlink target and atomically switch current only after staging. Restart only fixtrix-backend. Verify systemctl is-active, local /admin, /booking, /rider and POST /api with JSON action state and the production Origin. Confirm public HTTPS and static assets. On any failure restore the previous target and restart fixtrix-backend before returning failure.

Emergency rollback for the prepared symlink layout only, as the authorized server operator. Confirm the previous target, no incompatible migrations and no active trips first. Never run this on a plain checkout.

```sh
set -eu
cd /var/www/mbbrep
test -L current && test -L previous || exit 1
prior=$(realpath -e previous)
case "$prior" in /var/www/mbbrep/releases/*) ;; *) exit 1 ;; esac
test -f "$prior/backend/server.mjs"
ln -s "$prior" "rollback.$$"
mv -T "rollback.$$" current
sudo systemctl restart fixtrix-backend
systemctl is-active fixtrix-backend
curl -fsS https://fixtrix.net/admin -o /dev/null
curl -fsS -H 'Content-Type: application/json' -H 'Origin: https://fixtrix.net' -d '{"action":"state"}' https://fixtrix.net/api -o /dev/null
```

Guest repairs require the original cookie for up to 30 days. Keep the repair ID before clearing cookies. Review the published policy wording with the owner. TRUST_LOCAL_PROXY=1 requires a loopback-only backend and verified Caddy forwarding configuration. Otherwise visitors may share one rate limit.

Install the reviewed receive.py outside the writable project as a root-owned /usr/local/libexec/fixtrix-receive.py. Use the host-pinned --install-access mode from the administrator console to enroll the verification and Actions keys. It does not enable deployment, change systemd, or grant sudo. The verification key can only run verify. The Actions key uses a separate forced command ending in actions. Both require the exact fixtrix-deploy identity. Grant that account only sudo -n /usr/bin/systemctl restart fixtrix-backend and release directory/link management. Run the app as a separate unprivileged service account. Confirm current/backend is the working directory, the environment file and absolute DATA_DIR are outside releases, or the existing MongoDB configuration is retained, and Caddy targets loopback port 4100. Do not enable on an unprepared host. The operator must verify backups, service configuration and the initial previous release before use.

## Persistent uploads and the backup gate

The production upload root is /var/www/mbbrep/uploads, independent of the release. Set UPLOAD_DIR to that absolute path in the systemd service environment and allow the service user to write only its data and upload directories. Never serve uploads directly through Caddy. Route /media/ and /api through the application. Keep the root and repairs, inspection, profiles and general subdirectories private to the service account. Existing embedded images remain readable. New service images are public only while referenced. Inspection images require the job owner or staff. Inventory images are staff only. Profiles is reserved for future use. WebP conversion strips metadata. Limit original uploads to JPG, PNG or WebP under 5 MiB and 16 megapixels.

Install backup.py root-owned, executable, as /usr/local/sbin/fixtrix-backup. The receiver requires sudo permission for that exact command without arguments in addition to the scoped restart. A trusted operator must set /etc/fixtrix/backup.json (root only) with verified absolute sqlite, environment and config paths, for example {"sqlite":"/var/lib/fixtrix/shop.db","environment":"/etc/fixtrix/app.env","config":["/etc/caddy/Caddyfile","/etc/systemd/system/fixtrix-backend.service"]}. Do not use the example paths without confirming the service. For MongoDB replace the backup gate with a verified provider-native backup. Never switch database engines. Keep the constrained account unable to modify the helper or its configuration. Test restore on an isolated host, preserve the originals and retain an encrypted off-host copy.
