import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";

const domain = "https://fixtrix.net";
const homeTitle = "FIXTRIX | Phone, Tablet & Laptop Repair Services";
const logo = "/brand/logo.png",
  cover = "/brand/share.png";
const logoAlt = "FIXTRIX phone, tablet and laptop repair";
const catalog = {
  home: [
    "FIXTRIX phone, tablet and laptop repair",
    "Explore FIXTRIX repair services in Tacoma. Check starting prices, request pickup or drop-off, book an appointment and track your repair online.",
  ],
  about: [
    "About FIXTRIX",
    "Learn how FIXTRIX handles device inspections, customer approval, quality checks and repair updates in Tacoma.",
  ],
  services: [
    "Phone, tablet and laptop repair services",
    "Explore screen replacement, battery service, charging port repair and diagnostics for phones, tablets and laptops at FIXTRIX.",
  ],
  pricing: [
    "Repair pricing and estimates",
    "Compare starting prices for common device repairs at FIXTRIX and learn when you’ll receive a final quote.",
  ],
  booking: [
    "Book a repair appointment",
    "Choose your device, repair and appointment time at FIXTRIX. Request pickup or drop-off and use your mobile number and six-digit PIN.",
  ],
  pickup: [
    "Device pickup and drop-off",
    "See how FIXTRIX pickup, handover, repair approval and return delivery work in the Tacoma area.",
  ],
  tracking: [
    "Track my repair",
    "Find your FIXTRIX booking, check repair progress, review a quote or follow your pickup from the customer portal.",
  ],
  contact: [
    "Contact FIXTRIX",
    "Contact FIXTRIX about a repair in Tacoma, check the shop’s contact details or open your existing booking for support.",
  ],
  faq: [
    "Device repair questions",
    "Get answers about FIXTRIX repair times, booking changes, device backups, inspection and repair approval.",
  ],
  blog: [
    "Device care and repair guides",
    "Read practical FIXTRIX guides to battery use, data backups and everyday care for your phone, tablet or laptop.",
  ],
  policies: [
    "Repair policies",
    "Find the FIXTRIX privacy policy, repair terms, refund policy and limited warranty in one place.",
  ],
  privacy: [
    "Privacy policy",
    "Learn how FIXTRIX uses contact details, device information, location pins and browser cookies during a repair.",
  ],
  terms: [
    "Repair terms and conditions",
    "Read the FIXTRIX terms for inspection, quote approval, device backups and the limits of data recovery.",
  ],
  refund: [
    "Refund and cancellation policy",
    "Check how FIXTRIX handles cancellations and charges for work performed or parts installed after approval.",
  ],
  warranty: [
    "Limited repair warranty",
    "Display and battery repairs have a 6-month limited warranty from handover. Physical damage is not covered.",
  ],
  "blog/battery-care": [
    "How to investigate fast battery drain",
    "Use your device’s battery report to tell a busy day from a recurring power problem before requesting battery service.",
  ],
  "blog/device-data": [
    "How to back up a device before repair",
    "Check your phone or laptop backup, protect access to important accounts and prepare your device for inspection.",
  ],
  "blog/device-care": [
    "Everyday care for phones and laptops",
    "Reduce cable strain, avoid pressure on screens and keep laptop vents clear with these simple device care habits.",
  ],
};
const content = {
  home: [
    [
      "Repair options",
      "Choose a phone, tablet or laptop and tell us what needs fixing. Compare starting prices, then choose a time for pickup or drop-off.",
    ],
    [
      "Follow your repair",
      "Review the inspection quote before work begins. Use the customer portal to check progress and contact the shop.",
    ],
  ],
  about: [
    [
      "From inspection to return",
      "FIXTRIX handles electronics repairs in Tacoma, Washington. Your booking receives a repair ID. After inspection you can review the quote, follow the repair and check the handover details.",
    ],
  ],
  services: [
    [
      "Mobile repair",
      "Select your iPhone, Samsung or other Android model for a screen, battery, camera or charging issue.",
    ],
    [
      "Tablets and laptops",
      "Tell us the model and symptoms. If the problem is unclear, choose a diagnostic or describe it in the booking form.",
    ],
  ],
  booking: [
    [
      "Before you book",
      "Have your device model handy. Select a service, time and handover method. A booking requests inspection. Wait for confirmation before travelling. Enable JavaScript to use the appointment form.",
    ],
  ],
  pickup: [
    [
      "Request pickup",
      "Select pickup and enter your service address when booking. Confirm the time and location with the shop.",
    ],
    [
      "Drop-off and collection",
      "For drop-off, wait for confirmation and check the shop address. Review the quote online before work begins.",
    ],
  ],
  tracking: [
    [
      "Open your repairs",
      "Sign in with your mobile number and six-digit PIN. Older bookings still use your email login or original guest browser. Select the repair ID to check updates, approve quotes or review messages.",
    ],
    [
      "Need help finding a booking?",
      "Keep your repair ID handy and contact the shop if you changed browsers or cleared your cookies.",
    ],
  ],
  faq: [
    [
      "How long will it take?",
      "Timing depends on the fault and parts. The shop provides an estimate after inspection.",
    ],
    [
      "How do I prepare?",
      "Back up your device first. Do not send passwords or device unlock codes through repair messages.",
    ],
    [
      "Can I change my appointment?",
      "Open tracking to change or cancel a requested or confirmed appointment.",
    ],
  ],
  privacy: [
    [
      "Information used for your repair",
      "We use contact details, device information, inspection photos and repair messages to manage bookings and support. An optional location pin helps coordinate pickup.",
    ],
    [
      "Account access",
      "A session connects your bookings to your account. Older guest bookings remain linked to the original browser. Keep your repair ID before clearing cookies. Contact the shop about your information.",
    ],
  ],
  terms: [
    [
      "Inspection and authorization",
      "Booking authorizes inspection only. We ask you to approve the quote before repairs begin. Display and battery repairs have a 6-month limited warranty from handover. Physical damage is not covered.",
    ],
    [
      "Your data",
      "Back up your device first if possible. Physical or liquid damage can prevent restoration. Repair success and data recovery cannot be guaranteed.",
    ],
  ],
  refund: [
    [
      "Before work begins",
      "You may cancel before work begins. Contact the shop if you cannot make the change in tracking.",
    ],
    [
      "After approval",
      "Once approved repairs start, charges for work performed and parts installed are nonrefundable except where required by law. This does not limit warranty or statutory rights.",
    ],
  ],
  warranty: [
    [
      "6-month display and battery warranty",
      "For 6 months from handover, we will fix defects in our display or battery repairs at no charge. Only the repaired display or battery is covered.",
    ],
    [
      "Exclusions and claims",
      "Physical damage, including cracks, drops and impact damage, is not covered. Liquid damage, normal wear and unrelated faults are also excluded. Contact FIXTRIX with your repair ID for help.",
    ],
  ],
  "blog/battery-care": [
    [
      "Start with the activity report",
      "Open Battery in Settings. Compare screen time with background activity for the same period. A navigation app using power on a long trip tells a different story from the same app running overnight.",
    ],
    [
      "Change one thing at a time",
      "Note the charge at the start and end of a normal day. Try reducing background activity for one nonessential app and repeat under similar conditions. Avoid changing several settings at once or you won’t know what helped.",
    ],
    [
      "What to bring to a diagnostic",
      "Record unexpected shutdowns, the charge percentage at the time and whether the problem occurs on more than one cable. These details help distinguish a charging issue from a runtime issue.",
    ],
  ],
  "blog/device-data": [
    [
      "Make a short inventory",
      "List the things you cannot replace. Photos may sync automatically while downloads, local notes and app projects stay on the device. Check each important app for its own backup or export option.",
    ],
    [
      "Verify the copy",
      "Run a fresh backup and check the completion time. Open a few recent files on another device. A thumbnail alone does not tell you that the original file is available.",
    ],
    [
      "Plan for sign-in",
      "Before leaving a phone at the shop, check that you can access essential accounts without that phone. Keep recovery codes private and separate from the repair description.",
    ],
  ],
  "blog/device-care": [
    [
      "Give the charging cable room",
      "Leave a loose curve near the connector. If the cable bends sharply against a desk edge, move the device or change which side the cable approaches from. Pull by the connector when unplugging.",
    ],
    [
      "Protect the screen in transit",
      "Check the keyboard for pens and small objects before closing a laptop. Use a separate pocket for keys and chargers so they cannot press into a tablet screen.",
    ],
    [
      "Check the workspace",
      "Use a firm surface that leaves laptop vents clear. If the fan becomes unusually loud, note what was running and whether it happens again on a clear desk. Take those observations to a diagnostic appointment.",
    ],
  ],
};
const escape = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const safeJSON = (value) => JSON.stringify(value).replaceAll("<", "\\u003c");
const pathFor = (id) => (id === "home" ? "/" : "/" + id);
const aliases = {
  "/home": "home",
  "/index.html": "home",
  "/fixtrix.html": "home",
  "/book": "booking",
  "/track": "tracking",
};
const defaults = Object.entries(catalog).map(
  ([id, [heading, description]]) => ({
    id,
    heading,
    description,
    title:
      id === "home"
        ? homeTitle
        : heading.includes("FIXTRIX")
          ? heading
          : heading + " | FIXTRIX",
    slug: pathFor(id),
    canonical: "",
    index: true,
    image: cover,
    alt: logoAlt,
    previous: [],
  }),
);
const articles = Object.keys(catalog).filter((k) => k.startsWith("blog/"));
const policies = ["privacy", "terms", "refund", "warranty"];
function routes(pages) {
  return Object.fromEntries(pages.map((p) => [p.id, p.slug]));
}
const graphics = new Map();
async function brandImage(path) {
  if (!graphics.has(path)) {
    const wide = path === cover,
      width = wide ? 1200 : 512,
      height = wide ? 630 : 512;
    const mark =
      '<path fill="#fff" d="M0 0h144v38H44v42h82v38H44v72H0z"/><path fill="#427aff" d="M50 144h76v46H50z"/>';
    const word =
      '<path fill="none" stroke="#fff" stroke-width="18" d="M0 110V0h70M0 52h55M100 -9v119M132 0l74 110m0-110l-74 110"/><path fill="none" stroke="#427aff" stroke-width="18" d="M230 0h84m-42 0v110m69 0V0h37a28 28 0 0 1 0 56h-37m34 0 40 54M448 -9v119M478 0l75 110m0-110-75 110"/>';
    graphics.set(
      path,
      await sharp(
        Buffer.from(
          `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#101827" rx="48"/><g transform="${wide ? "translate(180 234) scale(1.52)" : "translate(126 85) scale(1.8)"}">${wide ? word : mark}</g></svg>`,
        ),
      )
        .png()
        .toBuffer(),
    );
  }
  return graphics.get(path);
}
const included = (p) =>
  p.index && (!p.canonical || p.canonical === domain + p.slug);
const reserved =
  /^\/(?:api|media|admin|rider|account|portal|assets|brand|healthz|home|track|book|customer|login|sitemap|robots|uploads)(?:\/|$)/;
export function changes(previous, current) {
  return [
    ...new Set([...Object.keys(previous), ...Object.keys(current)]),
  ].filter((k) => previous[k] !== current[k]);
}

export async function createSEO({
  get,
  save,
  all,
  jobList,
  settings,
  check,
  media,
  frontendRoot,
  env,
  releaseId,
  request = fetch,
}) {
  let pages = defaults.map((p) => ({ ...p }));
  const stored = await get("seo-config");
  if (stored)
    pages = defaults.map((p) => ({
      ...p,
      ...stored.pages.find((x) => x.id === p.id),
    }));
  const key = stored?.key || randomBytes(24).toString("hex");
  if (!stored) await save("meta", { id: "seo-config", key, pages: [] });
  let writing = false;
  async function update(b, image) {
    check(!writing, "Another editor is saving. Retry shortly.");
    writing = true;
    try {
      const old = pages.find((p) => p.id === b.id);
      check(old, "Select a public page.");
      const value = (k, n) => {
        check(
          typeof b[k] === "string" && b[k].trim() && b[k].length <= n,
          "Check " + k + " and its length.",
        );
        return b[k].trim();
      };
      const slug = value("slug", 100);
      check(
        old.id === "home"
          ? slug === "/"
          : /^\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)?$/.test(
              slug,
            ) && !reserved.test(slug),
        "Use a unique lowercase path such as /repair-prices. The homepage stays at /.",
      );
      const title = value("title", 100),
        description = value("description", 320);
      check(
        !pages.some(
          (p) =>
            p.id !== old.id &&
            [p.slug, pathFor(p.id), ...p.previous].includes(slug),
        ),
        "This path belongs to another page.",
      );
      check(
        !pages.some(
          (p) =>
            p.id !== old.id &&
            (p.title.toLowerCase() === title.toLowerCase() ||
              p.description.toLowerCase() === description.toLowerCase()),
        ),
        "Choose a unique title and description.",
      );
      const canonical = (b.canonical || "").trim();
      const next = {
        ...old,
        slug,
        title,
        description,
        alt: value("alt", 200),
        index: b.index === true || b.index === "on",
        canonical: canonical === domain + slug ? "" : canonical,
        previous: [...new Set([...old.previous, old.slug])].filter(
          (s) => s !== slug,
        ),
      };
      const list = pages.map((p) =>
        p.id === old.id
          ? next
          : p.canonical === domain + old.slug
            ? { ...p, canonical: domain + slug }
            : p,
      );
      for (const p of list)
        check(
          !p.canonical ||
            list.some(
              (t) =>
                t.id !== p.id && included(t) && p.canonical === domain + t.slug,
            ),
          "Canonical must point to another indexable FIXTRIX page, or leave it blank for this page.",
        );
      if (image)
        next.image = await media.store(
          "general",
          "seo-" + old.id.replace("/", "-"),
          image,
        );
      else if (b.resetImage) next.image = cover;
      await save("meta", {
        id: "seo-config",
        pages: list.map(({ heading, ...entry }) => entry),
        key,
      });
      pages = list;
      return {};
    } finally {
      writing = false;
    }
  }
  const lookupImage = (id) =>
    pages.find((p) => "seo-" + p.id.replace("/", "-") === id);
  const active =
    env.PUBLIC_URL === domain && !env.TEST_MODE && env.INDEXNOW_ENABLED !== "0";
  let running = false;
  async function notify() {
    if (!active || running) return;
    running = true;
    try {
      const last = await get("seo-indexnow");
      const state = {},
        data = await settings(),
        services = await all("service");
      for (const p of pages.filter(included)) {
        const extra =
          p.id === "contact"
            ? data
            : p.id === "pricing"
              ? services
              : p.id === "home"
                ? (await jobList())
                    .filter((j) => j.published)
                    .map((j) => j.review)
                : null;
        state[domain + p.slug] = createHash("sha256")
          .update(JSON.stringify([p, releaseId, extra, routes(pages)]))
          .digest("hex");
      }
      const urlList = changes(last?.state || {}, state);
      if (!urlList.length) return;
      const keyLocation = domain + "/" + key + ".txt";
      const proof = await request(keyLocation, {
        redirect: "error",
        signal: AbortSignal.timeout(8000),
      });
      if (!proof.ok || (await proof.text()) !== key) return;
      const r = await request("https://api.indexnow.org/indexnow", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify({
          host: "fixtrix.net",
          key,
          keyLocation,
          urlList,
        }),
      });
      if ([200, 202].includes(r.status))
        await save("meta", {
          id: "seo-indexnow",
          state,
          at: new Date().toISOString(),
          status: r.status,
        });
    } catch {
      console.error("IndexNow unavailable. Will retry.");
    } finally {
      running = false;
    }
  }
  if (active) {
    setTimeout(notify, 120000).unref();
    setInterval(notify, 900000).unref();
  }
  async function serve(req, res, url) {
    const path = url.pathname;
    function send(type, text) {
      res.setHeader("Content-Type", type);
      res.end(text);
      return true;
    }
    const plain = (text) => send("text/plain; charset=utf-8", text);
    const redirect = (target) => {
      res.writeHead(301, { Location: target + url.search });
      res.end();
      return true;
    };
    if (req.headers.host?.toLowerCase().split(":")[0] === "www.fixtrix.net")
      return redirect(domain + path);
    if (path === "/robots.txt")
      return plain(
        "User-agent: *\nAllow: /\nSitemap: " + domain + "/sitemap.xml\n",
      );
    if (path === "/sitemap.xml")
      return send(
        "application/xml; charset=utf-8",
        `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${pages
          .filter(included)
          .map((p) => "<url><loc>" + domain + p.slug + "</loc></url>")
          .join("\n")}</urlset>`,
      );
    if (path === "/" + key + ".txt" && active) return plain(key);
    if (path === "/favicon.ico") return redirect(logo);
    if ([logo, cover].includes(path)) {
      res.setHeader("Cache-Control", "public,max-age=86400");
      return send("image/png", await brandImage(path));
    }
    const simple =
      path.replace(/\/index\.html$/, "").replace(/\/+$/, "") || "/";
    const id = aliases[simple];
    const p = pages.find(
      (x) =>
        x.slug === simple ||
        x.previous.includes(simple) ||
        x.id === id ||
        pathFor(x.id) === simple,
    );
    if (!p) return false;
    if (
      p.id === "tracking" &&
      ["booked", "paid", "checkout"].some((k) => url.searchParams.has(k))
    )
      return redirect("/customer.html");
    if (path !== p.slug) return redirect(p.slug);
    const paths = routes(pages);
    const links = {
      ...paths,
      book: paths.booking,
      track: paths.tracking,
      portal: "/customer.html",
    };
    const main = body(
      p,
      paths,
      p.id === "contact" ? await settings() : {},
      p.id === "pricing" ? await all("service") : [],
    );
    const route = { booking: "book" }[p.id] || p.id;
    const fixed =
      articles.includes(p.id) ||
      policies.includes(p.id) ||
      ["tracking", "blog", "policies", "about", "faq"].includes(p.id);
    const template = readFileSync(frontendRoot + "/index.html", "utf8");
    const html = template
      .replace(/<title>.*?<\/title>/, () => head(p, pages, env))
      .replace(
        /<a([^>]*?)href="#([\w-]+)"/g,
        (full, before, k, offset, source) =>
          offset < source.indexOf("<script>") && Object.hasOwn(links, k)
            ? `<a${before}data-route="${k}" href="${links[k]}"`
            : full,
      )
      .replace(
        '<main class="w" id="app"></main>',
        () =>
          `<main class="w" id="app">${main}</main><script id="site-data" type="application/json">${safeJSON({ links, route, fixed })}</script>`,
      );
    if (!p.index) res.setHeader("X-Robots-Tag", "noindex, follow");
    return send("text/html; charset=utf-8", html);
  }
  return { notify, serve, update, lookupImage, pages: () => pages };
}
function body(p, paths, studio, services) {
  const link = (id, label = catalog[id][0]) =>
    `<a href="${paths[id]}">${escape(label)}</a>`;
  const group = (ids) =>
    ids
      .map(
        (id) =>
          `<section class="box"><h2>${link(id)}</h2><p>${escape(catalog[id][1])}</p></section>`,
      )
      .join("");
  const article = articles.includes(p.id);
  const parts = (content[p.id] || [])
    .map(([h, t]) => `<h2>${escape(h)}</h2><p>${escape(t)}</p>`)
    .join("");
  let html = `<article class="reading"><h1>${escape(p.heading)}</h1>${parts}`;
  if (p.id === "blog") html += group(articles);
  if (p.id === "policies") html += group(policies);
  if (p.id === "contact")
    html +=
      `<p>${escape(studio.address || "Tacoma, Washington")}</p>` +
      (studio.phone
        ? `<a href="tel:${escape(studio.phone)}">${escape(studio.phone)}</a> `
        : "") +
      (studio.email
        ? `<a href="mailto:${escape(studio.email)}">${escape(studio.email)}</a>`
        : "");
  if (p.id === "pricing")
    html +=
      "<p>Starting estimates in US dollars. Approve the final quote after inspection.</p>" +
      services
        .map(
          (s) =>
            `<h2>${escape(s.title)}</h2><p>From $${escape(s.amount)}</p><p>${escape(s.description)}</p>`,
        )
        .join("");
  if (p.id === "tracking")
    html += ' <a class="btn" href="/customer.html">Open my repairs</a>';
  if (article) html += `<p>${link("blog", "All guides")}</p>`;
  if (policies.includes(p.id))
    html += `<p>${link("policies", "All policies")}</p>`;
  return (
    html +
    `<nav aria-label="Related pages">${[
      "services",
      "pricing",
      "booking",
      "contact",
    ]
      .filter((id) => id !== p.id)
      .map((id) => link(id))
      .join(" · ")}</nav></article>`
  );
}
function head(page, pages, env) {
  const canonical = page.canonical || domain + page.slug,
    image = domain + page.image;
  const title = escape(page.title),
    desc = escape(page.description),
    alt = escape(page.alt);
  const org = domain + "/#organization",
    site = domain + "/#website";
  const graph = [
    {
      "@type": "Organization",
      "@id": org,
      name: "FIXTRIX",
      url: domain + "/",
      logo: domain + logo,
    },
    {
      "@type": "WebSite",
      "@id": site,
      name: "FIXTRIX",
      url: domain + "/",
      publisher: { "@id": org },
    },
    {
      "@type": articles.includes(page.id) ? "Article" : "WebPage",
      "@id": domain + page.slug + "#page",
      name: page.title,
      headline: page.heading,
      url: domain + page.slug,
      description: page.description,
      image,
      isPartOf: { "@id": site },
      inLanguage: "en-US",
    },
  ];
  if (page.id === "services")
    for (const type of ["Phone repair", "Tablet repair", "Laptop repair"])
      graph.push({
        "@type": "Service",
        name: type,
        serviceType: type,
        provider: { "@id": org },
        url: domain + page.slug,
      });
  if (page.id !== "home") {
    const ids = [
      "home",
      ...(articles.includes(page.id)
        ? ["blog"]
        : policies.includes(page.id)
          ? ["policies"]
          : []),
      page.id,
    ];
    graph.push({
      "@type": "BreadcrumbList",
      itemListElement: ids.map((id, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: id === "home" ? "FIXTRIX" : catalog[id][0],
        item: domain + routes(pages)[id],
      })),
    });
  }
  const verification = [
    ["google-site-verification", env.GOOGLE_SITE_VERIFICATION],
    ["msvalidate.01", env.BING_SITE_VERIFICATION],
  ]
    .filter(([, v]) => v && /^[A-Za-z0-9_-]{5,200}$/.test(v))
    .map(([k, v]) => `<meta name="${k}" content="${v}">`)
    .join("");
  return `<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${canonical}">
<meta name="robots" content="${page.index ? "index,follow,max-image-preview:large" : "noindex,follow"}">
<meta property="og:type" content="${articles.includes(page.id) ? "article" : "website"}">
<meta property="og:site_name" content="FIXTRIX"><meta property="og:url" content="${canonical}">
<meta property="og:title" content="${title}"><meta property="og:description" content="${desc}">
<meta property="og:image" content="${image}"><meta property="og:image:alt" content="${alt}">
<meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${desc}"><meta name="twitter:image" content="${image}">
<meta name="twitter:image:alt" content="${alt}">${verification}
<script type="application/ld+json">${safeJSON({ "@context": "https://schema.org", "@graph": graph })}</script>`;
}
