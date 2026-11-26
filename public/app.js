(() => {
  "use strict";
  const cfg = window.NEWS_CONFIG || {};
  const $ = (s) => document.querySelector(s);
  const SAVED_KEY = "aldia-en-saved";
  const LOCAL = /^(localhost|127\.|0\.0\.0\.0)/.test(location.hostname) || location.protocol === "file:";

  let data = null;
  let view = "principal";
  let topic = null;
  let source = null;
  let query = "";

  // ---------- Guardados (solo en este navegador) ----------
  const loadSaved = () => { try { return JSON.parse(localStorage.getItem(SAVED_KEY)) || []; } catch { return []; } };
  let saved = loadSaved();
  const persist = () => { try { localStorage.setItem(SAVED_KEY, JSON.stringify(saved)); } catch {} };
  const isSaved = (link) => saved.some((n) => n.link === link);
  function toggleSave(item) {
    saved = isSaved(item.link) ? saved.filter((n) => n.link !== item.link) : [{ ...item, savedAt: new Date().toISOString() }, ...saved];
    persist();
    updateSavedCount();
  }
  const updateSavedCount = () => { $("#savedCount").textContent = saved.length ? saved.length : ""; };

  // ---------- Utilidades ----------
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const rtf = new Intl.RelativeTimeFormat("es", { numeric: "auto" });
  function ago(iso) {
    if (!iso) return "";
    const min = Math.round((Date.now() - new Date(iso)) / 60000);
    if (min < 1) return "ahora";
    if (min < 60) return rtf.format(-min, "minute");
    const h = Math.round(min / 60);
    if (h < 24) return rtf.format(-h, "hour");
    return rtf.format(-Math.round(h / 24), "day");
  }
  const domain = (url) => { try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return ""; } };

  // Fotos: en Netlify pasan por su CDN de imágenes, que las reduce al tamaño justo y las sirve en WebP/AVIF.
  const img = (url, w) => LOCAL ? url : `/.netlify/images?url=${encodeURIComponent(url)}&w=${w}&q=75`;
  function picture(item, w, eager) {
    if (!item.image) return "";
    const src = img(item.image, w);
    const srcset = LOCAL ? "" : ` srcset="${esc(img(item.image, w))} 1x, ${esc(img(item.image, w * 2))} 2x"`;
    return `<img src="${esc(src)}"${srcset} data-orig="${esc(item.image)}" alt="" width="${w}" height="${Math.round(w * 9 / 16)}"
      ${eager ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async">`;
  }

  const catName = (id) => data?.categories.find((c) => c.id === id)?.name || "";

  function card(item, kind, i) {
    const s = isSaved(item.link);
    const cov = item.coverage > 1 ? `<span class="cov" title="Periódicos que cuentan esta historia">${item.coverage} periódicos</span>` : "";
    const tag = view !== "temas" && item.category ? `<span class="cat">${esc(catName(item.category))}</span>` : "";
    return `
      <article class="card ${kind}" data-i="${i}">
        ${kind !== "row" ? picture(item, kind === "lead" ? 960 : 480, kind === "lead") : ""}
        <div class="body">
          <div class="meta"><span class="src">${esc(item.source)}</span><span>${esc(ago(item.date))}</span>${tag}${cov}</div>
          <h2><a href="${esc(item.link)}" target="_blank" rel="noopener">${esc(item.title)}</a></h2>
          ${item.summary ? `<p class="sum">${esc(item.summary)}</p>` : ""}
          <div class="actions">
            <a class="read" href="${esc(item.link)}" target="_blank" rel="noopener">Leer en ${esc(domain(item.link))} <span aria-hidden="true">↗</span></a>
            <button class="save" type="button" aria-pressed="${s}" aria-label="${s ? "Quitar de guardados" : "Guardar"}">
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3h12v18l-6-4-6 4z"/></svg>${s ? "Guardada" : "Guardar"}
            </button>
          </div>
        </div>
        ${kind === "row" ? picture(item, 240, false) : ""}
      </article>`;
  }

  // ---------- Pintar ----------
  let current = [];
  function itemsForView() {
    if (view === "guardados") return saved;
    if (view === "temas") return data.categories.find((c) => c.id === topic)?.items || [];
    return data.principal || [];
  }

  function render() {
    document.querySelectorAll(".tab").forEach((t) => t.setAttribute("aria-current", t.dataset.view === view ? "page" : "false"));
    const topics = $("#topics");
    topics.hidden = view !== "temas";
    if (view === "temas" && data) {
      topics.innerHTML = data.categories.map((c) =>
        `<button class="topic" type="button" data-topic="${c.id}" aria-pressed="${c.id === topic}">${esc(c.name)}</button>`).join("");
    }
    if (!data && view !== "guardados") return;

    let items = itemsForView();
    const sources = [...new Set(items.map((n) => n.source))].sort();
    if (source && !sources.includes(source)) source = null;
    $("#sources").innerHTML = sources.length > 1
      ? [`<button class="chip" type="button" data-source="" aria-pressed="${!source}">Todos</button>`,
         ...sources.map((s) => `<button class="chip" type="button" data-source="${esc(s)}" aria-pressed="${s === source}">${esc(s)}</button>`)].join("")
      : "";

    if (source) items = items.filter((n) => n.source === source);
    if (query) {
      const q = query.toLowerCase();
      items = items.filter((n) => (n.title + " " + n.summary).toLowerCase().includes(q));
    }
    current = items;

    const empty = $("#empty");
    if (!items.length) {
      $("#feed").innerHTML = "";
      empty.hidden = false;
      empty.textContent = view === "guardados" && !saved.length
        ? "Aún no has guardado ninguna noticia. Pulsa «Guardar» en cualquier noticia para tenerla aquí."
        : "No hay noticias que coincidan.";
      return;
    }
    empty.hidden = true;

    if (view === "guardados") {
      $("#feed").innerHTML = `<div class="list">${items.map((n, i) => card(n, "row", i)).join("")}</div>`;
    } else {
      // La más importante arriba, luego cuatro destacadas y el resto en lista, por orden de importancia.
      $("#feed").innerHTML =
        card(items[0], "lead", 0) +
        `<div class="grid">${items.slice(1, 5).map((n, i) => card(n, "tile", i + 1)).join("")}</div>` +
        `<div class="list">${items.slice(5).map((n, i) => card(n, "row", i + 5)).join("")}</div>`;
    }
  }

  // Si una foto no carga a través del CDN, probamos la original; si tampoco, la quitamos.
  document.addEventListener("error", (e) => {
    const el = e.target;
    if (el.tagName !== "IMG") return;
    if (el.dataset.orig && el.src !== el.dataset.orig) { el.removeAttribute("srcset"); el.src = el.dataset.orig; }
    else el.remove();
  }, true);

  // ---------- Eventos ----------
  $("#feed").addEventListener("click", (e) => {
    const btn = e.target.closest(".save");
    if (!btn) return;
    const item = current[+btn.closest(".card").dataset.i];
    toggleSave(item);
    if (view === "guardados") return render();
    const s = isSaved(item.link);
    btn.setAttribute("aria-pressed", s);
    btn.setAttribute("aria-label", s ? "Quitar de guardados" : "Guardar");
    btn.lastChild.textContent = s ? "Guardada" : "Guardar";
  });
  $("#topics").addEventListener("click", (e) => {
    const b = e.target.closest(".topic");
    if (b) location.hash = `temas/${b.dataset.topic}`;
  });
  $("#sources").addEventListener("click", (e) => {
    const b = e.target.closest(".chip");
    if (!b) return;
    source = b.dataset.source || null;
    render();
  });
  $("#q").addEventListener("input", (e) => { query = e.target.value.trim(); render(); });

  function route() {
    const [v, t] = location.hash.replace(/^#/, "").split("/");
    view = ["principal", "temas", "guardados"].includes(v) ? v : "principal";
    if (view === "temas") topic = t || topic || data?.categories[0]?.id || null;
    source = null;
    render();
    window.scrollTo({ top: 0 });
  }
  window.addEventListener("hashchange", route);

  // ---------- Datos ----------
  async function getJson(url) {
    const res = await fetch(url + (url.includes("?") ? "&" : "?") + "t=" + Math.floor(Date.now() / 60000), { cache: "no-store" });
    if (!res.ok) throw new Error(res.status);
    return res.json();
  }
  async function load() {
    let fresh = null;
    for (const url of [cfg.dataUrl, cfg.fallbackUrl].filter((u) => u && !u.includes("USUARIO/"))) {
      try { fresh = await getJson(url); break; } catch {}
    }
    if (!fresh) {
      if (!data) $("#updated").textContent = "No se han podido cargar las noticias. Reintentando…";
      return;
    }
    if (data && fresh.updatedAt === data.updatedAt) return showUpdated();
    data = fresh;
    if (view === "temas" && !topic) topic = data.categories[0]?.id;
    showUpdated();
    render();
  }
  function showUpdated() {
    const d = new Date(data.updatedAt);
    $("#updated").innerHTML = `Actualizado <b>${esc(ago(data.updatedAt))}</b> · ${d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}`;
  }

  updateSavedCount();
  route();
  load();
  setInterval(load, (cfg.refreshMinutes || 5) * 60000);
  setInterval(() => data && showUpdated(), 60000);
})();
