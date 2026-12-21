# FIXTRIX • Tacoma repair studio

## Run the three projects together

Keep Admin, Backend and Frontend as siblings. Use Node 24 and npm. In a fresh checkout run the following from MBBREP in PowerShell.

```powershell
Set-Location Frontend
npm.cmd ci
npm.cmd run build
Set-Location ../Backend
npm.cmd ci
npm.cmd run setup -- owner@example.com
npm.cmd start
```

Skip setup in the current workspace. Backend/.env already contains a randomly generated password and authenticator secret for owner@fixtrix.local. Open it privately. Add ADMIN_TOTP manually as a time-based key in your authenticator app. Use ADMIN_EMAIL, ADMIN_PASSWORD and a current six-digit code at http://localhost:4100/admin. Each code works once. Use a separate browser profile for a customer at http://localhost:4100. Server restart signs everyone out. For new installations run setup once, before accepting registrations. Never commit .env or data.

For frontend hot reload run npm.cmd run dev in Frontend alongside the default API. Use port 4100 for Stripe returns and the staff console. Rebuild Frontend after changing its settings. Run npm.cmd test in Backend for the isolated API suite or node test.mjs --browser with Edge installed for the mobile check. Tests use separate data/test-* directories and generated credentials.

## Owner workflow

1. In Services, add an image from Photos, title, description and dollar amount. Save to publish. Expand a saved service to edit or delete. Replace the seed estimates before taking requests. Estimates are per service, independent of model and storage.
2. Customers register, select a device, storage, issue and Pacific time, then request pickup or drop-off. By default, one appointment per hour is available Monday through Saturday from 10 am through 5 pm for the next 30 days. The request reserves the slot. Customers can reschedule or cancel until inspection advances to a quote.
3. Approve or reject in Bookings. Save the intake notes and image before sending a final quote. Customer approval records authorization and time. Start repair, check Power, Display and Function, mark Ready, collect balance, then complete. Only check the cash box if payment was actually collected. Completion starts 90-day coverage. Customer downloads include payment entries and warranty as text.
4. Use the support thread for changes, questions or refund requests. Review and publish completed-job feedback. Under Payments, refund a full Stripe payment after review. Cancellation does not automatically refund. For cash, return the money first and record the full refund once. Partial and pending provider refunds need manual reconciliation. Use Inventory to record stock counts and expenses separately. Reports show lifetime totals before processor fees and taxes.

## Launch dependencies

* Set PUBLIC_URL in Backend/.env to the exact HTTPS origin without a trailing slash. Configure DNS and run Caddy with the supplied Caddyfile and FIXTRIX_DOMAIN environment variable. Keep the app on loopback behind Caddy. Verify certificate renewal, mobile access, trusted proxy rate limits and device behavior on a real iPhone before accepting customers.
* Set STRIPE_KEY to a test key first. Checkout offers up to $25 deposit after requesting a booking, then the remaining balance after quote approval. Stripe-hosted checkout handles card entry. Test Apple Pay and Google Pay with eligible accounts, browsers and devices. Payments reconcile on return and by polling each minute. Test delayed payments, abandoned sessions, refunds and receipts. Enable provider receipts. Add signed webhooks and reconciliation alerts before large-scale use.
* Resend email uses RESEND_KEY and EMAIL_FROM. Twilio uses TWILIO_SID, TWILIO_TOKEN, SMS_FROM and WHATSAPP_FROM (including whatsapp: prefix). Use approved senders and templates as required. Confirm consent, opt-out handling and delivery before launch. Unconfigured channels leave messages queued. Inspect old notices before adding live keys and start production with a clean DATA_DIR. Failed delivery attempts stop at five. Reminders run the day before confirmed appointments while the service is running.
* Open Admin Settings to enter the public email, phone, address and full Instagram profile URL. Set the working days, opening and closing hours and closure dates there. Existing reservations remain unchanged. VITE_EMAIL, VITE_PHONE and VITE_INSTAGRAM in Frontend/.env.local are optional fallbacks. In that file VITE_GA_ID enables analytics and VITE_SEARCH_VERIFICATION sets a verification tag. Review consent before enabling analytics. Verify domain ownership and indexing separately. The frontend builds separate HTML entry points for public pages, policies and blog articles. A content editor and an Instagram feed are outside this build.
* Confirm actual location, hours, price list, supported models, deposits, tax handling, pickup radius and 90-day warranty. Model and capacity choices are intake labels. Have Washington counsel review policy drafts and authorization language. Never collect a device passcode in messages or reports.
* The current single-process SQLite deployment stores photos in records and sessions in memory. Protect the data directory. Startup and daily snapshots rotate by weekday locally. Schedule encrypted off-site backups separately and test restore into a new directory with the server stopped. Review retention and access. Before expansion, move photos to private object storage, paginate the job list, add staff roles and audit logs, use shared sessions and a transactional database with per-location scheduling. Add email verification, account recovery, security review and monitoring before a public rollout.



