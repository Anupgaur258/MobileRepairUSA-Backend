import multer from "multer";
import sharp from "sharp";
import { randomUUID } from "node:crypto";
import { mkdirSync, lstatSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";

const max = 5 * 1024 * 1024;
const formats = new Map([["image/png", "png"], ["image/jpeg", "jpeg"], ["image/webp", "webp"]]);
const parse = multer({
  storage: multer.memoryStorage(),
  limits: { files: 1, fields: 1, parts: 3, fieldSize: 16384, fileSize: max, fieldNameSize: 32 },
  fileFilter: (_, file, done) => done(null, formats.has(file.mimetype)),
}).single("file");

export function mediaStore(root, check) {
  for (const folder of ["", "repairs", "inspection", "profiles", "general"]) {
    const dir = resolve(root, folder);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    if (!lstatSync(dir).isDirectory()) throw Error("Unsafe upload directory");
  }
  let busy = 0;
  async function receive(req, res) {
    check(busy < 2, "Please retry the upload shortly");
    busy++;
    try {
      check(Number(req.headers["content-length"]) <= max + 32768);
      await new Promise((ok, fail) => parse(req, res, err => err ? fail(err) : ok()));
      const data = JSON.parse(req.body.payload);
      check(["service", "item", "report", "seo"].includes(data.action) && !data.delete && req.file);
      const img = sharp(req.file.buffer, { limitInputPixels: 16000000, failOn: "warning" });
      const meta = await img.metadata();
      check(meta.format === formats.get(req.file.mimetype) && (meta.pages || 1) === 1);
      const image = await img.rotate().resize(1600, 1600, { fit: "inside", withoutEnlargement: true })
        .webp({ quality: 82 }).toBuffer();
      check(image.length <= max);
      return { data, image };
    } catch {
      check(false, "Choose a valid JPG, PNG or WebP under 5 MB and 16 megapixels.");
    } finally {
      busy--;
    }
  }
  async function store(folder, id, image) {
    check(/^[a-z0-9-]+$/i.test(id));
    const name = randomUUID() + ".webp";
    await writeFile(resolve(root, folder, name), image, { flag: "wx", mode: 0o600 });
    return "/media/" + folder + "/" + id + "/" + name;
  }
  async function serve(path, user, get, ownsRepair, res) {
    const match = /^\/media\/(general|repairs|inspection)\/([a-zA-Z0-9-]+)\/([a-f0-9-]{36}\.webp)$/.exec(path);
    const row = match && await get(match[2]);
    // Only a current service image is public. All other files require a matching record and access.
    if (!row || !(match[1] === "inspection"
      ? row.photo === path && user && ownsRepair(user, row)
      : row.image === path && (match[1] === "general" || user?.staff))) {
      res.writeHead(404).end();
      return;
    }
    const file = await readFile(resolve(root, match[1], match[3]));
    res.setHeader("Content-Type", "image/webp");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    res.end(file);
  }
  return { receive, store, serve };
}
