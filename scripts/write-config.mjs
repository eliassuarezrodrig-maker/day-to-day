// Se ejecuta en Netlify al publicar. Netlify sabe de qué repositorio viene la web
// (variable REPOSITORY_URL), así que apuntamos la web a la rama "data" de ese repositorio.
import { writeFile } from "node:fs/promises";

const repoUrl = process.env.REPOSITORY_URL || "";
const m = repoUrl.match(/github\.com[/:]([^/]+)\/([^/.]+)/);
if (!m) {
  console.log("REPOSITORY_URL no disponible; se deja config.js como está.");
  process.exit(0);
}
const dataUrl = `https://raw.githubusercontent.com/${m[1]}/${m[2]}/data/news.json`;
await writeFile(new URL("../public/config.js", import.meta.url), `window.NEWS_CONFIG = ${JSON.stringify({ dataUrl, fallbackUrl: "data/news.json", refreshMinutes: 5 }, null, 2)};\n`);
console.log("Noticias desde", dataUrl);
