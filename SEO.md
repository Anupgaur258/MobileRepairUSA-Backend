# FIXTRIX search publishing

Use the live build behind server.mjs. The server renders public paths, robots.txt, sitemap.xml and brand PNGs. Do not publish dist alone. Keep PUBLIC_URL set to https://fixtrix.net. Install the matching receiver before promoting the release because the archive now includes backend/seo.mjs. Back up production first as described in LAUNCH.md. Check both DNS names and validate the Caddyfile before applying its redirects.

## Search ownership

In [Search Console](https://search.google.com/search-console), choose Add property → Domain → fixtrix.net → Continue. Copy Google's entire TXT value. Open Spaceship → Advanced DNS → fixtrix.net → Add record → TXT. Set host to @ and paste the value. Save and return to Google to verify. Retain existing TXT records and leave the verification record in place.

Alternatively, for a URL-prefix property use the HTML tag method and set GOOGLE_SITE_VERIFICATION to the content value only. BING_SITE_VERIFICATION supports the Bing HTML tag method. Restart through the release process and check the public source before verification.

## After deployment

Verify the canonical homepage, /robots.txt and /sitemap.xml return 200, www redirects to the apex, and URL Inspection's live test sees the correct heading and canonical. Check the service graph and breadcrumbs in the [Schema Markup Validator](https://validator.schema.org/). In Search Console → Sitemaps submit https://fixtrix.net/sitemap.xml. Use URL Inspection → Request indexing for these pages first, following any redirects after slug changes.

- https://fixtrix.net/
- https://fixtrix.net/services
- https://fixtrix.net/pricing
- https://fixtrix.net/booking
- https://fixtrix.net/pickup
- https://fixtrix.net/tracking
- https://fixtrix.net/about
- https://fixtrix.net/contact
- https://fixtrix.net/faq
- https://fixtrix.net/blog

Import the verified property into [Bing Webmaster Tools](https://www.bing.com/webmasters/). Check Sitemaps and submit the same URL if absent. Check Google Page indexing and Bing Site Explorer separately for actual inclusion.

## Editing

In Admin → SEO select the page and save. The homepage stays at /. Old slugs redirect. Leave canonical blank for the current URL. Only indexable, self-canonical pages enter the sitemap. Social images are public. Never upload private repair photos there.

IndexNow runs two minutes after startup and every 15 minutes at the production origin outside test mode. It verifies the public key URL before posting changed and removed URLs. Only 200 and 202 responses advance the seo-indexnow checkpoint. These responses do not confirm indexing. Set INDEXNOW_ENABLED=0 to pause. Run node seo.test.mjs to exercise this behavior without public requests.
