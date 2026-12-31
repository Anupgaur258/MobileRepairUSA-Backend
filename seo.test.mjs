import assert from "node:assert/strict";
import { createSEO } from "./seo.mjs";
const records = new Map(),
  posts = [];
const domain = "https://fixtrix.net";
let status = 429;
const options = {
  get: (id) => records.get(id),
  save: (_, row) => records.set(row.id, row),
  env: { PUBLIC_URL: domain },
  all: () => [],
  jobList: () => [],
  settings: () => ({}),
  check: assert.ok,
  request: async (url, options) => {
    const key = records.get("seo-config").key;
    if (url === domain + "/" + key + ".txt") return new Response(key);
    assert.equal(url, "https://api.indexnow.org/indexnow");
    const payload = JSON.parse(options.body);
    assert.equal(payload.key, key);
    posts.push(payload.urlList);
    return new Response(null, { status });
  },
};
const site = await createSEO(options);
await site.notify();
assert.equal(posts[0].length, 18);
assert.ok(!records.has("seo-indexnow"));
status = 202;
await site.notify();
await site.notify();
assert.equal(posts.length, 2);
const faq = site.pages().find((p) => p.id === "faq");
for (const slug of ["/admin", "/pricing", "//evil"])
  await assert.rejects(site.update({ ...faq, slug }));
await assert.rejects(
  site.update({ ...faq, canonical: "https://example.org/" }),
);
await site.update({ ...faq, index: false });
await site.notify();
assert.deepEqual(posts.at(-1), [domain + "/faq"]);
await site.update(faq);
await site.notify();
assert.deepEqual(posts.at(-1), [domain + "/faq"]);
await site.update({ ...faq, slug: "/questions" });
const restored = await createSEO(options);
assert.equal(restored.pages().find((p) => p.id === "faq").slug, "/questions");
await restored.notify();
assert.ok(
  posts.at(-1).includes(domain + "/faq") &&
    posts.at(-1).includes(domain + "/questions"),
);
console.log(
  "SEO validation, persistence and simulated IndexNow retry, update and removal passed",
);
