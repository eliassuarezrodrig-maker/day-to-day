import assert from "node:assert/strict";
import { test } from "node:test";
import { parseFeed, buildNews, cleanText } from "../scripts/fetch-news.mjs";

const rss = (items) => `<?xml version="1.0"?><rss xmlns:media="http://search.yahoo.com/mrss/" version="2.0"><channel><title>X</title>${items}</channel></rss>`;
const now = new Date();
const ago = (h) => new Date(now - h * 3600e3).toUTCString();

test("RSS al estilo BBC con media:thumbnail y CDATA", () => {
  const xml = rss(`<item><title><![CDATA[Bank of England holds rates]]></title><description><![CDATA[Rates stay at 4%.]]></description><link>https://www.bbc.co.uk/news/a1?at_medium=RSS</link><guid>https://www.bbc.co.uk/news/a1</guid><pubDate>${ago(1)}</pubDate><media:thumbnail width="240" height="135" url="https://ichef.bbci.co.uk/small.jpg"/></item>`);
  const [n] = parseFeed(xml, "BBC News");
  assert.equal(n.title, "Bank of England holds rates");
  assert.equal(n.summary, "Rates stay at 4%.");
  assert.equal(n.image, "https://ichef.bbci.co.uk/small.jpg");
  assert.equal(n.source, "BBC News");
});

test("RSS al estilo Guardian: HTML en la descripción y varias media:content", () => {
  const xml = rss(`<item><title>Arsenal &amp; Chelsea draw</title><description>&lt;p&gt;A tense &amp;#8216;derby&amp;#8217;&lt;/p&gt;</description><link>https://www.theguardian.com/football/x</link><pubDate>${ago(2)}</pubDate><media:content width="140" url="https://i.guim.co.uk/140.jpg"/><media:content width="460" url="https://i.guim.co.uk/460.jpg"/></item>`);
  const [n] = parseFeed(xml, "The Guardian");
  assert.equal(n.title, "Arsenal & Chelsea draw");
  assert.equal(n.summary, "A tense ‘derby’");
  assert.equal(n.image, "https://i.guim.co.uk/460.jpg");
});

test("Atom", () => {
  const xml = `<feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Markets rally</title><link rel="alternate" href="https://ft.com/c/1"/><updated>${now.toISOString()}</updated><summary>Stocks up</summary></entry></feed>`;
  const [n] = parseFeed(xml, "FT");
  assert.equal(n.link, "https://ft.com/c/1");
  assert.equal(n.summary, "Stocks up");
});

test("buildNews: ordena, quita duplicados y antiguas, y sobrevive a feeds caídos", async () => {
  const feeds = {
    "https://a/rss": rss(`<item><title>Old</title><link>https://n/old</link><pubDate>${ago(100)}</pubDate></item><item><title>Newer</title><link>https://n/2</link><pubDate>${ago(1)}</pubDate></item>`),
    "https://b/rss": rss(`<item><title>Newest</title><link>https://n/3</link><pubDate>${ago(0.5)}</pubDate></item><item><title>Dup</title><link>https://n/2?x=1</link><pubDate>${ago(1)}</pubDate></item>`),
  };
  globalThis.fetch = async (url) => feeds[url] ? new Response(feeds[url]) : new Response("no", { status: 503 });
  const out = await buildNews({ categories: [{ id: "c", name: "C", feeds: [
    { source: "A", url: "https://a/rss" }, { source: "B", url: "https://b/rss" }, { source: "Down", url: "https://down/rss" }] }] }, now);
  assert.deepEqual(out.categories[0].items.map((n) => n.title), ["Newest", "Newer"]);
  assert.equal(out.report.filter((r) => !r.ok).length, 1);
});

test("cleanText", () => assert.equal(cleanText("<b>Hi</b>&nbsp;&#8212; there"), "Hi — there"));

test("Importancia: la historia que cuentan varios periódicos va primero en Principal", async () => {
  const feeds = {
    "https://bbc/rss": rss(`<item><title>Minor local story about parking</title><link>https://bbc/1</link><pubDate>${ago(0.2)}</pubDate></item><item><title>Chancellor unveils budget tax rises</title><link>https://bbc/2</link><pubDate>${ago(1)}</pubDate></item>`),
    "https://gdn/rss": rss(`<item><title>Budget: chancellor unveils tax rises for workers</title><link>https://gdn/1</link><pubDate>${ago(1)}</pubDate></item>`),
    "https://sky/rss": rss(`<item><title>Tax rises in chancellor's budget explained</title><link>https://sky/1</link><pubDate>${ago(2)}</pubDate></item>`),
  };
  globalThis.fetch = async (url) => new Response(feeds[url]);
  const out = await buildNews({ categories: [
    { id: "top", name: "Portada", feeds: [{ source: "BBC", url: "https://bbc/rss" }] },
    { id: "economy", name: "Eco", feeds: [{ source: "Guardian", url: "https://gdn/rss" }, { source: "Sky", url: "https://sky/rss" }] },
  ] }, now);
  assert.match(out.principal[0].title, /budget/i);
  assert.equal(out.principal[0].coverage, 3);
  // las otras dos versiones de la misma historia no se repiten en Principal
  assert.equal(out.principal.filter((n) => /tax rises/i.test(n.title)).length, 1);
});

test("Las miniaturas de la BBC se piden a 480px", async () => {
  globalThis.fetch = async () => new Response(rss(`<item><title>T</title><link>https://b/1</link><media:thumbnail width="240" url="https://ichef.bbci.co.uk/ace/standard/240/cpsprodpb/abc.jpg"/></item>`));
  const out = await buildNews({ categories: [{ id: "c", name: "C", feeds: [{ source: "BBC", url: "x" }] }] }, now);
  assert.equal(out.categories[0].items[0].image, "https://ichef.bbci.co.uk/ace/standard/480/cpsprodpb/abc.jpg");
});
