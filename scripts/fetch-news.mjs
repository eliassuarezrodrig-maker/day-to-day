// Lee los feeds RSS de sources.json y genera un único news.json para la web.
// Uso: node scripts/fetch-news.mjs [ruta_salida]
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { XMLParser } from "fast-xml-parser";

const MAX_PER_CATEGORY = 60;     // noticias que se guardan por categoría
const MAX_AGE_HOURS = 72;        // se descartan noticias de más de 3 días
const TIMEOUT_MS = 15000;
const USER_AGENT = "Mozilla/5.0 (compatible; EnglishNewsReader/1.0; personal use)";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@",
  textNodeName: "#text",
  cdataPropName: false,
  processEntities: true,
  htmlEntities: true,
});

const asArray = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
const text = (v) => {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number") return String(v);
  if (Array.isArray(v)) return text(v[0]);
  return text(v["#text"] ?? "");
};

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
export function cleanText(html) {
  return text(html)
    .replace(/<[^>]*>/g, " ")
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => {
      if (e[0] === "#") {
        const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

function pickImage(item) {
  const candidates = [
    ...asArray(item["media:thumbnail"]),
    ...asArray(item["media:content"]),
    ...asArray(item["media:group"]).flatMap((g) => asArray(g?.["media:content"])),
    ...asArray(item.enclosure).filter((e) => !e?.["@type"] || String(e["@type"]).startsWith("image")),
  ];
  // Preferimos la imagen más ancha disponible
  let best = null;
  for (const c of candidates) {
    const url = c?.["@url"];
    if (!url) continue;
    const width = Number(c["@width"]) || 0;
    if (!best || width > best.width) best = { url, width };
  }
  return best?.url || null;
}

function pickLink(item) {
  const links = asArray(item.link);
  for (const l of links) {
    if (typeof l === "string") return l.trim();
    if (l?.["@href"] && (!l["@rel"] || l["@rel"] === "alternate")) return l["@href"];
  }
  const guid = text(item.guid);
  return guid.startsWith("http") ? guid : "";
}

export function parseFeed(xml, source) {
  const doc = parser.parse(xml);
  const items = doc?.rss?.channel?.item ?? doc?.["rdf:RDF"]?.item ?? doc?.feed?.entry ?? [];
  return asArray(items)
    .map((item) => {
      const dateRaw = text(item.pubDate || item["dc:date"] || item.published || item.updated);
      const date = dateRaw ? new Date(dateRaw) : null;
      return {
        title: cleanText(item.title),
        link: pickLink(item),
        summary: cleanText(item.description || item.summary || item.content).slice(0, 400),
        image: pickImage(item),
        date: date && !isNaN(date) ? date.toISOString() : null,
        source,
      };
    })
    .filter((n) => n.title && n.link);
}

async function fetchFeed(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml, text/xml, */*" },
      redirect: "follow",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

const normaliseLink = (link) => link.replace(/[?#].*$/, "").replace(/\/$/, "");

// ---------- Importancia ----------
// Una noticia es más importante cuanto (1) más arriba la pone el periódico en su feed,
// (2) más periódicos distintos la cuentan a la vez, (3) más reciente es y
// (4) si sale en la portada de un periódico.
const STOP = new Set(("about after again against amid among another before being between could first from have here "
  + "into just last more most over says said should since some than that their them then there these they this "
  + "those three through under until were what when where which while will with would year years your live latest "
  + "news watch video week today what's how why who new").split(" "));

export const keywords = (title) =>
  new Set(title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9\s]/g, " ").split(/\s+/)
    .filter((w) => w.length >= 4 && !STOP.has(w)));

function similar(a, b) {
  let shared = 0;
  for (const w of a) if (b.has(w)) shared++;
  if (shared < 2) return false;
  return shared / Math.min(a.size, b.size) >= 0.4;
}

export function scoreItems(items, now) {
  const kws = items.map((n) => keywords(n.title));
  for (let i = 0; i < items.length; i++) {
    const sources = new Set([items[i].source]);
    for (let j = 0; j < items.length; j++) {
      if (i !== j && items[j].source !== items[i].source && similar(kws[i], kws[j])) sources.add(items[j].source);
    }
    const n = items[i];
    const position = 1 - n.pos / Math.max(n.of, 1);                       // 0..1
    const ageH = n.date ? Math.max(0, (now - new Date(n.date)) / 3600e3) : 24;
    const recency = Math.exp(-ageH / 12);                                    // 0..1
    n.coverage = sources.size;
    n.score = +(3 * position + 2.5 * (sources.size - 1) + 2 * recency + (n.front ? 1.5 : 0)).toFixed(3);
  }
  return items;
}

const byScore = (a, b) => b.score - a.score || (b.date || "").localeCompare(a.date || "");

function dedupe(items) {
  const seen = new Set();
  return items.filter((n) => {
    const key = normaliseLink(n.link);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// Imágenes más nítidas: la BBC sirve miniaturas de 240px, pedimos 480px.
const upgradeImage = (url) => url && url.replace(/(ichef\.bbci\.co\.uk\/[^?]*?\/)(\d{2,3})(\/)/, (m, a, w, b) => `${a}${Math.max(+w, 480)}${b}`);

export async function buildNews(config, now = new Date()) {
  const cutoff = now.getTime() - MAX_AGE_HOURS * 3600 * 1000;
  const report = [];

  const raw = await Promise.all(
    config.categories.map(async (cat) => {
      const results = await Promise.all(
        cat.feeds.map(async (feed) => {
          try {
            const items = parseFeed(await fetchFeed(feed.url), feed.source);
            report.push({ category: cat.id, url: feed.url, ok: true, items: items.length });
            return items.map((n, i) => ({ ...n, image: upgradeImage(n.image), pos: i, of: items.length, front: cat.id === "top" }));
          } catch (err) {
            report.push({ category: cat.id, url: feed.url, ok: false, error: String(err.message || err) });
            return [];
          }
        })
      );
      return { cat, items: dedupe(results.flat().filter((n) => !n.date || new Date(n.date).getTime() >= cutoff)) };
    })
  );

  // La cobertura se mide sobre todas las noticias a la vez (una historia puede salir en varias secciones).
  const all = raw.flatMap((r) => r.items);
  scoreItems(all, now);
  const best = new Map();                                       // mejor puntuación de cada enlace
  for (const n of all) {
    const k = normaliseLink(n.link);
    if (!best.has(k) || best.get(k).score < n.score) best.set(k, n);
  }

  const clean = ({ pos, of, front, ...n }) => n;
  const categories = raw.map(({ cat, items }) => ({
    id: cat.id,
    name: cat.name,
    items: items.sort(byScore).slice(0, MAX_PER_CATEGORY).map((n) => ({ ...clean(n), category: cat.id })),
  }));

  // Principal: lo más importante de todas las secciones, sin repetir la misma historia.
  const catOf = new Map();
  for (const c of categories) for (const n of c.items) if (!catOf.has(normaliseLink(n.link))) catOf.set(normaliseLink(n.link), c.id);
  const picked = [];
  const pickedKw = [];
  for (const n of [...best.values()].sort(byScore)) {
    const kw = keywords(n.title);
    if (pickedKw.some((k) => similar(k, kw))) continue;        // misma historia contada por otro periódico
    picked.push({ ...clean(n), category: catOf.get(normaliseLink(n.link)) || null });
    pickedKw.push(kw);
    if (picked.length >= 40) break;
  }

  return { updatedAt: now.toISOString(), principal: picked, categories, report };
}

async function main() {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const out = process.argv[2] || `${root}public/data/news.json`;
  const config = JSON.parse(await readFile(`${root}sources.json`, "utf8"));
  const news = await buildNews(config);

  const ok = news.report.filter((r) => r.ok).length;
  const total = news.categories.reduce((s, c) => s + c.items.length, 0);
  console.log(`Feeds correctos: ${ok}/${news.report.length} · Noticias: ${total}`);
  for (const r of news.report.filter((r) => !r.ok)) console.warn(`  ✗ ${r.url} → ${r.error}`);

  if (ok === 0) {
    console.error("Ningún feed respondió; no se sobrescribe news.json.");
    process.exit(1);
  }
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, JSON.stringify(news));
  console.log(`Guardado en ${out}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
