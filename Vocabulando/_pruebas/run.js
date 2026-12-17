// Pruebas automáticas de Vocabulando. Uso: node run.js [texto]   (con «texto» solo se ejecutan las pruebas cuyo nombre lo contenga)
// Abren la app en un Chromium real con mazos sintéticos en el almacenamiento temporal del navegador: no tocan tus archivos
// (el servidor propio ni siquiera sirve .json) y bloquean internet (Wikcionario, Tatoeba, fuentes).
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const G = require("./gen.js");

const ROOT = process.env.VOC_ROOT ? path.resolve(process.env.VOC_ROOT) : path.join(__dirname, ".."); // VOC_ROOT: probar otra copia de la carpeta Vocabulando
const TYPES = { ".html": "text/html; charset=utf-8", ".css": "text/css", ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".png": "image/png", ".svg": "image/svg+xml", ".ico": "image/x-icon" };
let server, PORT = 0, BASE = "", browser;

function startServer() {
  return new Promise((res) => {
    server = http.createServer((req, rs) => {
      const p = decodeURIComponent(req.url.split("?")[0].split("#")[0]);
      const f = path.normalize(path.join(ROOT, p === "/" ? "Vocabulando.html" : p));
      if (!f.startsWith(ROOT) || f.includes("_pruebas") || path.extname(f) === ".json" || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { rs.writeHead(404); rs.end("no"); return; }
      rs.writeHead(200, { "Content-Type": TYPES[path.extname(f)] || "application/octet-stream", "Cache-Control": "no-store" });
      fs.createReadStream(f).pipe(rs);
    }).listen(PORT, "127.0.0.1", () => { PORT = server.address().port; BASE = "http://127.0.0.1:" + PORT + "/"; res(); });
  });
}
function stopServer() { return new Promise((res) => { server.closeAllConnections && server.closeAllConnections(); server.close(() => res()); }); }

// ---- ayudantes que se inyectan en la página ----
// reloj simulado: la hora avanza sola desde el instante que se fije (componentes locales de la zona del navegador)
const CLOCK = (init) => {
  const R = Date; let off = 0;
  class F extends R { constructor(...a) { if (a.length === 0) super(R.now() + off); else super(...a); } static now() { return R.now() + off; } }
  window.Date = F;
  window.__at = (y, mo, d, h, mi, s) => { off = new R(y, mo - 1, d, h, mi, s || 0).getTime() - R.now(); };
  if (init) window.__at(...init);
};
// voz simulada: voices = ["de-DE", ...]; lo «pronunciado» queda en window.__spoken
const SPEECH = (voices) => {
  const spoken = []; window.__spoken = spoken;
  const list = voices.map((l) => typeof l === "string" ? { lang: l, name: "voz " + l, localService: true } : l); // texto = voz del sistema «voz xx-YY»; o un objeto {lang, name, localService}
  window.SpeechSynthesisUtterance = function (t) { this.text = t; };
  Object.defineProperty(window, "speechSynthesis", { configurable: true, value: { getVoices: () => list, speak: (u) => spoken.push({ text: u.text, lang: u.lang, voz: u.voice && u.voice.name }), cancel() { }, addEventListener() { }, removeEventListener() { } } });
};

// ---- infraestructura de pruebas ----
const T = []; let passes = 0, fails = 0, ctxs = [];
function test(name, fn) { T.push({ name, fn }); }
function ok(c, m) { if (c) { passes++; console.log("   OK    " + m); } else { fails++; console.log("   FALLA " + m); } }
function eq(a, b, m) { const same = JSON.stringify(a) === JSON.stringify(b); ok(same, m + (same ? "" : "   [obtenido " + JSON.stringify(a) + " · esperado " + JSON.stringify(b) + "]")); }
const noErrors = (p) => ok(p.errs.length === 0, "sin errores de JavaScript" + (p.errs.length ? ": " + p.errs : ""));

// o: { lang, seed: {de: bucket}, prefs: {clave: valor}, now: [a,m,d,h,mi,s], tz, speech: [voces], picker: true, noPicker: true, viewport, html, url: false }
async function open(o = {}) {
  const ctx = await browser.newContext({ timezoneId: o.tz || "Europe/Madrid", viewport: o.viewport || { width: 1100, height: 900 } });
  ctxs.push(ctx);
  await ctx.route((u) => !u.href.startsWith(BASE), (r) => r.abort());
  const page = await ctx.newPage(); page.errs = [];
  page.on("pageerror", (e) => page.errs.push(String(e)));
  if (o.now) await page.addInitScript(CLOCK, o.now);
  if (o.speech) await page.addInitScript(SPEECH, o.speech);
  if (o.picker) await page.addInitScript(() => { window.showDirectoryPicker = async () => navigator.storage.getDirectory(); });
  if (o.noPicker) await page.addInitScript(() => { try { Object.defineProperty(window, "showDirectoryPicker", { value: undefined, configurable: true }); } catch (e) { window.showDirectoryPicker = undefined; } });
  await page.addInitScript(([seed, prefs]) => {
    try {
      if (localStorage.getItem("__seeded")) return;
      localStorage.setItem("__seeded", "1");
      for (const c in seed) localStorage.setItem("vocabulando:data:" + c, JSON.stringify(seed[c]));
      for (const k in prefs) localStorage.setItem(k, prefs[k]);
    } catch (e) { }
  }, [o.seed || {}, o.prefs || {}]);
  if (o.url !== false) {
    await page.goto(BASE + (o.html || "Vocabulando.html") + "#" + (o.lang || "de"));
    await page.waitForSelector(o.lang === "aw" ? "#awPanel" : "#view");
    await page.waitForFunction(() => !document.querySelector("#view .empty") || !/Cargando/.test(document.querySelector("#view").innerText));
    // Las pruebas de edición empiezan en Crear. La aplicación abre Estudiar desde el selector.
    if (o.lang !== "aw") await page.click('.tab[data-tab="crear"]');
  }
  return page;
}
// Abrir una de las cuatro webs directamente desde el disco (file://): así aparece el desplegable de webs, que por http se oculta
// porque las rutas relativas entre carpetas no valdrían. Internet sigue bloqueado.
const REPO = path.resolve(ROOT, "..");
async function openFile(rel, o = {}) {
  const ctx = await browser.newContext({ viewport: o.viewport || { width: 1100, height: 900 } }); ctxs.push(ctx);
  await ctx.route((u) => /^https?:/.test(u.href), (r) => r.abort());
  const page = await ctx.newPage(); page.errs = []; page.on("pageerror", (e) => page.errs.push(String(e)));
  await page.goto("file://" + path.join(REPO, rel)); await page.waitForSelector(o.listo || ".appchip:visible");
  return page;
}
const at = (page, str) => { const [d, t] = str.split(" "); const [y, mo, da] = d.split("-").map(Number), [h, mi, s] = t.split(":").map(Number); return page.evaluate((a) => window.__at(...a), [y, mo, da, h, mi, s || 0]); };
const stored = async (page, code = "de") => JSON.parse(await page.evaluate((c) => localStorage.getItem("vocabulando:data:" + c), code));
const txt = async (loc) => (await loc.innerText()).replace(/\s+/g, " ").trim();
async function study(page) { await page.click('.tab[data-tab="estudiar"]'); return { card: (await page.locator("#show").count()) > 0, done: (await page.locator(".done").count()) > 0, stats: await txt(page.locator(".stats")) }; }
async function rateOnce(page, name) { await page.click("#show"); await page.click('[data-rate="' + name + '"]'); await page.waitForFunction(() => !document.querySelector("[data-rate]")); }
const newDeck = (code, n, withReview) => ({ [code]: G.deck(code, n, withReview) });

// carpeta de datos simulada con el sistema de archivos privado del navegador (OPFS)
async function connectFolder(page, files) {
  await page.evaluate(async (fs) => {
    const root = await navigator.storage.getDirectory();
    for await (const k of root.keys()) await root.removeEntry(k);
    for (const n in fs) { const h = await root.getFileHandle(n, { create: true }); const w = await h.createWritable(); await w.write(fs[n]); await w.close(); }
  }, files);
  await page.locator('[data-act="pick-folder"]:visible').first().click();
}
const folderFile = (page, name) => page.evaluate(async (n) => (await (await (await navigator.storage.getDirectory()).getFileHandle(n)).getFile()).text(), name);
const writeFolder = (page, name, text) => page.evaluate(async ([n, t]) => { const h = await (await navigator.storage.getDirectory()).getFileHandle(n); const w = await h.createWritable(); await w.write(t); await w.close(); }, [name, text]);
const countIs = (page, n) => page.waitForFunction((n) => { const e = document.querySelector(".deck-count"); return e && e.textContent === n + " palabra" + (n === 1 ? "" : "s"); }, n, { timeout: 15000 });

// =====================================================================================================================
// CREAR: lista por tramos, guardar, editar, borrar
// =====================================================================================================================
const mazo = async (p) => { await p.click('.tab[data-tab="mazo"]'); await p.waitForSelector("#deckBody"); };
test("Compatibilidad · el código no usa nada que exija un Safari posterior a 15.4", async () => {
  // Lo que Safari no entiende no «falla bien»: una expresión regular con lookbehind en un Safari anterior a 16.4 deja la página entera en blanco
  const src = fs.readFileSync(path.join(ROOT, "Vocabulando.html"), "utf8");
  const prohibido = [
    ["lookbehind en expresiones regulares (Safari 16.4)", /\(\?<[=!]/], ["toSorted / toReversed / toSpliced (Safari 16)", /\.(toSorted|toReversed|toSpliced)\(/],
    ["Object.groupBy / Map.groupBy (Safari 17.4)", /\b(Object|Map)\.groupBy\(/], ["Promise.withResolvers (Safari 17.4)", /Promise\.withResolvers/], ["Array.fromAsync (Safari 16.4)", /Array\.fromAsync/],
    ["AbortSignal.timeout (Safari 16)", /AbortSignal\.timeout/], ["@container (Safari 16)", /@container\b/], ["color-mix() (Safari 16.2)", /color-mix\(/], ["@property (Safari 16.4)", /@property\b/], ["subgrid (Safari 16)", /\bsubgrid\b/]];
  const hallados = prohibido.filter(([, re]) => re.test(src)).map(([n]) => n);
  eq(hallados, [], "ni sintaxis ni funciones posteriores a Safari 15.4");
});

test("Mazo · lista por tramos con 2000 palabras", async () => {
  const p = await open({ seed: newDeck("de", 2000, false) });
  await p.waitForSelector(".deck-list");
  eq(await p.locator("li.row").count(), 5, "Crear solo enseña las 5 últimas añadidas (no dibuja 2000 filas)");
  await mazo(p);
  eq(await p.locator("li.row").count(), 100, "Mazo dibuja 100 filas de 2000");
  ok((await p.locator("li.row").first().innerText()).includes("palabra 1999"), "la primera fila es la más reciente");
  eq(await p.locator("#deckMoreInfo").innerText(), "Se muestran 100 de 2000", "texto del pie");
  await p.fill("#deckQ", "Wort1999"); await p.waitForFunction(() => document.getElementById("deckCount").textContent === "1 de 2000 palabras");
  await p.fill("#deckQ", ""); await p.waitForFunction(() => document.getElementById("deckCount").textContent === "2000 palabras");
  await p.click("#deckMore");
  eq(await p.locator("li.row").count(), 200, "«Mostrar 100 más» → 200 filas");
  await p.evaluate(() => { document.querySelectorAll("li.row")[5].__m = 1; });
  await p.locator("li.row").first().locator("[data-frase]").click();
  eq(await p.locator(".row-frase").count(), 1, "abrir una frase");
  ok(await p.evaluate(() => document.querySelectorAll("li.row")[5].__m === 1), "las demás filas no se redibujan");
  await p.click("#deckAll");
  eq(await p.locator("li.row").count(), 2000, "«Mostrar todas» → 2000 filas");
  eq(await p.locator("#deckMoreBar").count(), 0, "desaparece el pie");
  noErrors(p);
});

test("Crear · guardar, editar y borrar", async () => {
  const p = await open({ seed: newDeck("de", 30, false) });
  await p.waitForSelector(".deck-list");
  await p.fill("#esWord", "la prueba"); await p.fill("#deWord", "die Probe");
  await p.fill("#esSent", "Es una prueba."); await p.fill("#deSent", "Das ist eine Probe.");
  await p.click("#save"); await countIs(p, 31);
  const d = await stored(p);
  eq(d.deck.length, 31, "se guarda en el almacenamiento (31)");
  eq(d.deck[30].esSent, "Es una prueba", "la frase se guarda sin el punto final");
  await p.locator("li.row").first().locator("[data-edit]").click();
  await p.fill("#esWord", "la prueba EDITADA"); await p.click("#save");
  await p.waitForFunction(() => document.body.innerText.includes("la prueba EDITADA"));
  ok(true, "editar guarda el cambio");
  await p.locator("li.row").first().locator("[data-del]").click(); await p.click("#confirmYes"); await countIs(p, 30);
  eq((await stored(p)).deck.length, 30, "borrar deja 30");
  noErrors(p);
});

test("Mazo · cambiar de idioma reinicia el tope de la lista", async () => {
  const p = await open({ seed: { ...newDeck("de", 150, false), ...newDeck("fr", 20, false) } });
  await p.waitForSelector(".deck-list");
  await mazo(p); await p.click("#deckAll"); eq(await p.locator("li.row").count(), 150, "«todas» en alemán");
  await p.evaluate(() => { location.hash = "#fr"; }); await countIs(p, 20);
  await p.evaluate(() => { location.hash = "#de"; }); await countIs(p, 150);
  await mazo(p);
  eq(await p.locator("li.row").count(), 100, "al volver, el tope es otra vez 100");
  noErrors(p);
});

// ---- Mazo: buscar, filtrar, ordenar y editar desde la lista ----
const T0 = Date.parse("2026-01-01T10:00:00Z");
const bucket = (lang, entries, review = {}) => ({ app: "vocabulando", version: 2, lang, savedAt: new Date().toISOString(), review, stats: { reviewsTotal: 0, byDay: {} }, log: [],
  deck: entries.map((e, i) => ({ id: "x" + i, createdAt: T0 + i * 60000, esSent: "", deSent: "", ...e })) });
const cnt = (p) => txt(p.locator("#deckCount"));
const waitCount = (p, t) => p.waitForFunction((t) => document.getElementById("deckCount").textContent === t, t, { timeout: 8000 });
const find = async (p, q, t) => { await p.fill("#deckQ", q); await p.waitForTimeout(260); await waitCount(p, t); };   // el buscador espera una pausa corta antes de filtrar
const des = (p) => p.locator("li.row .row-de").allInnerTexts();

test("Mazo · el buscador no distingue mayúsculas ni acentos, junta varias palabras y busca en las frases", async () => {
  const p = await open({ seed: { de: bucket("de", [
    { esWord: "el coche", deWord: "das Auto", esSent: "Mi coche es rojo", deSent: "Mein Auto ist rot" },
    { esWord: "la calle", deWord: "die Straße" },
    { esWord: "el abrigo", deWord: "der Mantel", esSent: "Hace frío, ponte el abrigo", deSent: "Es ist kalt, zieh den Mantel an" },
    { esWord: "sobre", deWord: "über" },
    { esWord: "la escuela", deWord: "die Schule", esSent: "Voy a la escuela sobre ruedas", deSent: "Ich fahre mit dem Rad zur Schule" }]) } });
  await mazo(p);
  eq(await cnt(p), "5 palabras", "sin buscar: las 5");
  await find(p, "UBER", "1 de 5 palabras"); eq(await des(p), ["über"], "«UBER» encuentra «über»");
  await find(p, "strasse", "1 de 5 palabras"); eq(await des(p), ["die Straße"], "«strasse» encuentra «Straße»");
  await find(p, "frio", "1 de 5 palabras"); eq(await des(p), ["der Mantel"], "también dentro de las frases, sin acento");
  await find(p, "auto rot", "1 de 5 palabras"); eq(await des(p), ["das Auto"], "varias palabras: salen las entradas que las llevan todas (aunque estén en sitios distintos)");
  await find(p, "schule mantel", "0 de 5 palabras"); ok(true, "si cada palabra está en una entrada distinta, no sale ninguna (hacen falta todas)");
  await find(p, "sobre", "2 de 5 palabras"); eq(await des(p), ["die Schule", "über"], "sale lo más reciente primero: «sobre» está en una palabra y en una frase");
  await p.uncheck("#qSent"); await waitCount(p, "1 de 5 palabras"); eq(await des(p), ["über"], "sin «Buscar también en las frases» solo cuentan las palabras");
  await find(p, "zzz", "0 de 5 palabras");
  ok(/Ninguna entrada coincide/.test(await txt(p.locator("#deckBody"))), "si no hay nada, lo dice");
  await p.click("#deckBody .js-freset"); await waitCount(p, "5 palabras");
  eq([await p.inputValue("#deckQ"), await p.locator("li.row").count()], ["", 5], "«Quitar filtros» vacía el buscador y vuelve a mostrar todo");
  await p.fill("#deckQ", "  über  "); await waitCount(p, "1 de 5 palabras"); ok(true, "los espacios sobrantes no molestan");
  noErrors(p);
});

test("Mazo · filtros por estado, por frase y por género", async () => {
  const d = G.deck("de", 12, true);   // 12 palabras en repaso, con frase; i = 0,1,2,9,10,11 vencen el 5 de marzo
  const extra = [{ esWord: "el coche", deWord: "Auto" }, { esWord: "la casa", deWord: "das Haus", esSent: "Mi casa", deSent: "Mein Haus" }, { esWord: "el pez", deWord: "Fisch" }];
  extra.forEach((e, i) => { d.deck.push({ id: "n" + i, createdAt: T0 + (100 + i) * 60000, esSent: "", deSent: "", ...e }); });
  d.review["n2:word"] = { ...G.card(5, 1), state: 1, due: "2026-03-20T12:00:00.000Z" };   // «Fisch»: en aprendizaje, aún no toca
  const p = await open({ now: [2026, 3, 5, 12, 0, 0], seed: { de: d } }); await mazo(p);
  eq(await cnt(p), "15 palabras", "15 entradas");
  const sel = async (id, v, t) => { await p.selectOption("#" + id, v); await waitCount(p, t); };
  await sel("fState", "new", "2 de 15 palabras"); eq(await des(p), ["das Haus", "Auto"], "Nuevas: las que aún no se han estudiado");
  await sel("fState", "learning", "1 de 15 palabras"); eq(await des(p), ["Fisch"], "En aprendizaje");
  await sel("fState", "review", "12 de 15 palabras"); ok(true, "En repaso: las 12 con intervalo de días");
  await sel("fState", "due", "6 de 15 palabras"); ok(true, "Toca repasar: las 6 que vencen ya");
  await sel("fState", "all", "15 palabras");
  await sel("fSent", "without", "2 de 15 palabras"); eq(await des(p), ["Fisch", "Auto"], "Sin frase");
  await sel("fSent", "with", "13 de 15 palabras"); ok(true, "Con frase");
  await sel("fSent", "all", "15 palabras");
  eq(await p.locator("#fGender option").allInnerTexts(), ["Todos", "masculino", "femenino", "neutro", "ambiguo", "Sin género"], "el filtro de género ofrece los del idioma");
  await sel("fGender", "m", "4 de 15 palabras"); ok(true, "masculino: los «der» (4 de las 12)");
  await sel("fGender", "none", "2 de 15 palabras"); eq(await des(p), ["Fisch", "Auto"], "Sin género: lo que no tiene artículo ni género");
  await sel("fGender", "all", "15 palabras");
  await sel("fState", "review", "12 de 15 palabras"); await sel("fSent", "with", "12 de 15 palabras"); await sel("fGender", "f", "4 de 15 palabras");
  ok(await p.locator("#fReset").isVisible(), "con filtros puestos aparece «Quitar filtros»");
  await p.click("#fReset"); await waitCount(p, "15 palabras");
  eq(await p.evaluate(() => ["fState", "fSent", "fGender"].map((i) => document.getElementById(i).value)), ["all", "all", "all"], "y los deja todos en «Todas»");
  const en = await open({ lang: "en", seed: { en: G.deck("en", 5, false) } }); await mazo(en);
  eq(await en.locator("#fGender").count(), 0, "en inglés no hay filtro de género");
  noErrors(p); noErrors(en);
});

test("Mazo · orden: recientes, antiguas, alfabético sin contar el artículo, próximo repaso y más fallos", async () => {
  const E = [{ esWord: "el barco", deWord: "das Boot" }, { esWord: "la manzana", deWord: "der Apfel" }, { esWord: "el tiempo", deWord: "die Zeit" }, { esWord: "el tren", deWord: "ein Zug" }, { esWord: "el nuevo", deWord: "Zebra" }];
  const rv = {
    "x0:word": { ...G.card(7, 3), lapses: 0 }, "x1:word": { ...G.card(3, 3), lapses: 4 }, "x2:word": { ...G.card(5, 3), lapses: 2 }, "x3:word": { ...G.card(9, 3), lapses: 1 }
  };   // x4 («Zebra») es nueva
  const p = await open({ now: [2026, 3, 1, 12, 0, 0], seed: { de: bucket("de", E, rv) } }); await mazo(p);
  const ord = async (v) => { await p.selectOption("#fSort", v); await p.waitForTimeout(80); return des(p); };
  eq(await des(p), ["Zebra", "ein Zug", "die Zeit", "der Apfel", "das Boot"], "por defecto, lo más reciente primero");
  eq(await ord("old"), ["das Boot", "der Apfel", "die Zeit", "ein Zug", "Zebra"], "más antiguas");
  eq(await ord("az"), ["der Apfel", "das Boot", "Zebra", "die Zeit", "ein Zug"], "A-Z en alemán sin contar «der/die/das/ein»");
  eq(await ord("azEs"), ["el barco", "la manzana", "el nuevo", "el tiempo", "el tren"].map((x) => ({ "el barco": "das Boot", "la manzana": "der Apfel", "el nuevo": "Zebra", "el tiempo": "die Zeit", "el tren": "ein Zug" })[x]), "A-Z en español sin contar «el/la»");
  eq(await ord("due"), ["der Apfel", "die Zeit", "das Boot", "ein Zug", "Zebra"], "próximo repaso: lo que antes vence primero y lo nuevo al final");
  eq(await ord("lapses"), ["der Apfel", "die Zeit", "ein Zug", "Zebra", "das Boot"], "más fallos primero (a igual número, lo más reciente)");
  await p.selectOption("#fSort", "az"); await find(p, "ze", "2 de 5 palabras"); eq(await des(p), ["Zebra", "die Zeit"], "el orden elegido se mantiene al buscar");
  noErrors(p);
});

test("Mazo · editar o borrar desde la lista no te saca de ella", async () => {
  const p = await open({ seed: newDeck("de", 120, false) }); await mazo(p);
  await find(p, "Wort", "120 de 120 palabras");
  await find(p, "Wort1", "31 de 120 palabras");
  await p.evaluate(() => window.scrollTo(0, 900)); await p.waitForTimeout(50);
  const row = p.locator("li.row").nth(12); await row.scrollIntoViewIfNeeded();
  const y0 = await p.evaluate(() => window.scrollY), name = await row.locator(".row-de").innerText();
  await row.locator("[data-edit]").click();
  ok(await p.locator('.tab[data-tab="crear"]').evaluate((b) => b.classList.contains("is-active")), "el lápiz lleva a Crear");
  eq(await p.inputValue("#deWord"), name, "con la entrada cargada");
  await p.fill("#deWord", "das Geändert"); await p.click("#save");
  await p.waitForFunction(() => document.querySelector('.tab[data-tab="mazo"]').classList.contains("is-active"));
  eq(await p.inputValue("#deckQ"), "Wort1", "al guardar vuelves a Mazo con la búsqueda que tenías");
  ok(Math.abs((await p.evaluate(() => window.scrollY)) - y0) < 6, "y en el mismo punto de la lista");
  ok((await des(p)).includes("das Geändert"), "con el cambio hecho");
  await p.locator("li.row").first().locator("[data-edit]").click(); await p.click("#cancelEdit");
  ok(await p.locator('.tab[data-tab="mazo"]').evaluate((b) => b.classList.contains("is-active")), "cancelar también vuelve a Mazo");
  await p.locator("li.row").first().locator("[data-del]").click(); await p.click("#confirmYes");
  await waitCount(p, "30 de 119 palabras");
  eq(await p.inputValue("#deckQ"), "Wort1", "borrar desde Mazo mantiene la búsqueda y cuenta bien");
  // el lápiz de las últimas añadidas (en Crear) sigue siendo de Crear
  await p.click('.tab[data-tab="crear"]'); await p.locator("li.row").first().locator("[data-edit]").click(); await p.click("#cancelEdit");
  ok(await p.locator('.tab[data-tab="crear"]').evaluate((b) => b.classList.contains("is-active")), "editar desde Crear no te manda a Mazo");
  noErrors(p);
});

test("Crear · bajo el formulario quedan las 5 últimas añadidas y un enlace al mazo", async () => {
  const p = await open({ seed: newDeck("de", 30, false) });
  eq(await p.locator("li.row").count(), 5, "5 filas");
  ok((await p.locator("li.row").first().innerText()).includes("palabra 29"), "la más reciente arriba");
  eq(await txt(p.locator(".deck-count")), "30 palabras", "y el total del mazo");
  await p.fill("#esWord", "la nueva"); await p.fill("#deWord", "die Neue"); await p.click("#save"); await countIs(p, 31);
  ok((await p.locator("li.row").first().innerText()).includes("die Neue"), "lo que acabas de guardar aparece arriba del todo");
  eq(await p.locator("li.row").count(), 5, "siguen siendo 5");
  await p.click("#goMazo");
  ok(await p.locator('.tab[data-tab="mazo"]').evaluate((b) => b.classList.contains("is-active")) && (await cnt(p)) === "31 palabras", "«Ver todo el mazo» abre Mazo");
  await p.evaluate(() => { location.hash = "#fr"; }); await p.waitForTimeout(100);
  await p.evaluate(() => { location.hash = "#de"; }); await p.waitForTimeout(100);
  await p.click('.tab[data-tab="mazo"]'); await p.fill("#deckQ", "Neue"); await p.waitForTimeout(260); await waitCount(p, "1 de 31 palabras");
  await p.evaluate(() => { location.hash = "#fr"; }); await p.waitForTimeout(100); await p.evaluate(() => { location.hash = "#de"; }); await p.waitForTimeout(100);
  await p.click('.tab[data-tab="mazo"]'); eq(await p.inputValue("#deckQ"), "", "al cambiar de idioma la búsqueda se vacía");
  const v = await open({ lang: "fr", seed: {} }); await v.click('.tab[data-tab="mazo"]');
  ok(/Todavía no hay palabras/.test(await txt(v.locator("#deckBody"))), "con el mazo vacío, Mazo lo explica");
  noErrors(p); noErrors(v);
});

test("Mazo · cuatro pestañas caben en el móvil y la ayuda lo explica", async () => {
  const p = await open({ viewport: { width: 390, height: 800 }, seed: newDeck("de", 40, true) }); await mazo(p);
  // Estudiar es la primera pestaña y lleva una insignia con las tarjetas por repasar (40 palabras con repaso: 80 tarjetas vencidas)
  eq(await p.evaluate(() => [...document.querySelectorAll(".tab")].map((b) => [...b.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join(""))), ["Estudiar", "Crear", "Mazo", "Actividad"], "las cuatro pestañas, en ese orden");
  eq(await p.evaluate(() => { const e = document.getElementById("tabDue"); return [e.hidden, e.textContent, e.getAttribute("aria-label")]; }), [false, "80", "80 por repasar"], "la insignia de Estudiar dice cuántas tarjetas tocan");
  eq(await p.evaluate(() => [document.documentElement.scrollWidth > innerWidth + 1, [...document.querySelectorAll(".tab")].every((b) => b.getBoundingClientRect().right <= innerWidth && b.getBoundingClientRect().left >= 0)]), [false, true], "sin desplazamiento horizontal y todas dentro de la pantalla");
  await p.click(".js-info:visible"); const h = await txt(p.locator("#infoOverlay"));
  ok(/Mazo/.test(h) && /no distingue mayúsculas ni acentos/.test(h) && /cambias de idioma sin pasar por la pantalla de inicio/.test(h), "la ayuda describe Mazo y el chip del idioma");
  noErrors(p);
});

// ---- racha general, resumen del selector, escribir la respuesta y pausar ----
const goPicker = async (p) => { await p.evaluate(() => { location.hash = ""; }); await p.waitForSelector("#pickStreak .ps-txt"); };
// El selector enseña la llama con los días de racha (#pickStreak) y el aro «Hoy» (#pickToday); el texto completo va en su aria-label
const streakTxt = (p) => p.locator("#pickStreak").getAttribute("aria-label");
const todayTxt = (p) => p.locator("#pickToday").getAttribute("aria-label");
// Desde el selector se entra siempre en Estudiar (no en Crear): con «tab» se pasa luego a esa pestaña
const enterLang = async (p, code, tab) => { await p.click('.lang-card[href="#' + code + '"]'); await p.waitForSelector("#app:not([hidden]) .tab.is-active"); if (tab) { await p.click('.tab[data-tab="' + tab + '"]'); await p.waitForSelector('.tab.is-active[data-tab="' + tab + '"]'); } };
const withDays = (code, n, days) => { const d = G.deck(code, n, false); d.stats.byDay = days; return d; };

test("Racha · cuenta los días en que llegas a la meta sumando todos los idiomas, y perdona un día suelto por semana", async () => {
  const p = await open({ now: [2026, 11, 10, 12, 0, 0], seed: {
    de: withDays("de", 3, { "2026-11-09": 6, "2026-11-08": 12, "2026-11-06": 10, "2026-11-05": 10, "2026-11-04": 3 }),
    fr: withDays("fr", 3, { "2026-11-09": 5, "2026-11-07": 4, "2026-11-04": 8 }) } });
  await goPicker(p);
  const s1 = await streakTxt(p);
  ok(/^5 días de racha/.test(s1) && /hoy 0 de 10 repasos/.test(s1), "5 días de racha (el 7 no llegó, pero se perdona) y hoy aún puede cumplirse: «" + s1 + "»");
  eq(await todayTxt(p), "Hoy: 0 de 10 repasos", "el aro de «Hoy» cuenta los repasos de hoy frente a la meta");
  eq(await p.locator("#pickStreak .ps-txt").evaluate((e) => [...e.children].map((x) => x.textContent)), ["5", "días"], "la llama enseña los días de racha");
  eq(await p.locator("#pickStreak .ps-cal-h span").evaluateAll((e) => e.map((x) => x.textContent)), ["noviembre 2026", "5 días"], "el calendario del mes cuenta los días con la meta cumplida (el 4, 5, 6, 8 y 9)");
  await enterLang(p, "de", "actividad");
  const g = await txt(p.locator(".st-grid").first());
  ok(/RACHA 5 días seguidos/i.test(g) && /MEJOR RACHA 5 días/i.test(g) && /HOY 0 \/ 10 10 para la meta/i.test(g), "Actividad lo cuenta igual: " + g);
  ok((await p.evaluate(() => { const r = document.querySelector(".goal-row").getBoundingClientRect(); return document.querySelector(".goal-row + .act-sub").getBoundingClientRect().top - r.bottom; })) >= 12, "el texto explicativo no va pegado a la meta diaria");
  await p.selectOption("#goalSel", "20");
  eq(await p.evaluate(() => localStorage.getItem("vocabulando:goal")), "20", "la meta se guarda");
  ok(/RACHA 0 días seguidos/i.test(await txt(p.locator(".st-grid").first())), "con meta 20 no llegó ningún día");
  await p.selectOption("#goalSel", "5"); ok(/RACHA 5 días/i.test(await txt(p.locator(".st-grid").first())), "con meta 5 vuelve a salir (el día 7, con 4, sigue siendo el perdonado)");
  await p.selectOption("#goalSel", "1"); ok(/RACHA 6 días seguidos/i.test(await txt(p.locator(".st-grid").first())), "con meta 1 no hace falta perdonar nada: 6 días seguidos (del 4 al 9)");
  noErrors(p);
});

test("Racha · dos días fallados en una semana la rompen, y hoy cumplido la alarga", async () => {
  const p = await open({ now: [2026, 11, 10, 12, 0, 0], seed: { de: withDays("de", 3, { "2026-11-08": 12, "2026-11-06": 10, "2026-11-05": 10, "2026-11-04": 11 }) } });
  await goPicker(p);
  ok(/^0 días de racha/.test(await streakTxt(p)), "faltan el 9 y el 7 (el 7 se perdona, el 9 no): racha 0: «" + await streakTxt(p) + "»");
  ok(await p.locator("#pickStreak.is-zero.is-idle").count() === 1, "sin racha y sin la meta de hoy, la llama va apagada");
  await enterLang(p, "de", "actividad");
  ok(/MEJOR RACHA 4 días/i.test(await txt(p.locator(".st-grid").first())), "la mejor racha (4) se ve en Actividad: «" + await txt(p.locator(".st-grid").first()) + "»");
  const q = await open({ now: [2026, 11, 10, 12, 0, 0], seed: { de: withDays("de", 3, { "2026-11-10": 10, "2026-11-09": 10, "2026-11-08": 10 }) } });
  await goPicker(q);
  ok(/^3 días de racha, hoy cumplido$/.test(await streakTxt(q)) && /meta cumplida/.test(await todayTxt(q)), "con hoy cumplido cuenta hoy y se marca como cumplido: «" + await streakTxt(q) + "» · «" + await todayTxt(q) + "»");
  ok(await q.locator("#pickToday.is-done").count() === 1 && await q.locator("#pickStreak.is-idle").count() === 0, "el aro de «Hoy» se completa y la llama se enciende");
  const r = await open({ now: [2026, 11, 11, 3, 0, 0], seed: { de: withDays("de", 3, { "2026-11-09": 10, "2026-11-10": 10 }) } });
  await goPicker(r);
  ok(/^2 días de racha, hoy cumplido$/.test(await streakTxt(r)) && /meta cumplida/.test(await todayTxt(r)), "a las 3 de la madrugada todavía es el día de estudio anterior (hasta las 4:00)");
  noErrors(p); noErrors(q); noErrors(r);
});

test("Racha · avisa al llegar a la meta del día", async () => {
  const p = await open({ prefs: { "vocabulando:goal": "2" }, seed: newDeck("de", 6, false) }); await study(p);
  await rateOnce(p, "Good"); ok(!/Meta de hoy/.test(await p.locator("#toast").innerText()), "con 1 de 2 todavía no");
  await rateOnce(p, "Good"); await p.waitForFunction(() => /Meta de hoy cumplida · 1 día de racha/.test(document.getElementById("toast").textContent));
  ok(true, "con el segundo repaso: «" + await txt(p.locator("#toast")) + "»");
  noErrors(p);
});

test("Selector · cada idioma dice cuántas tarjetas tocan (sin contar las pausadas)", async () => {
  const de = G.deck("de", 12, true); de.deck[0].paused = true;
  const p = await open({ now: [2026, 3, 5, 12, 0, 0], seed: { de, fr: G.deck("fr", 3, false) } });
  await goPicker(p);
  // Cada tarjeta reparte sus datos por filas (lc-row): una con lo que toca repasar (o «al día») y otra con el total de palabras
  const card = (c) => txt(p.locator('.lang-card[href="#' + c + '"] .lc-stats'));
  eq(await card("de"), "10 por repasar 12 palabras", "alemán: 6 palabras vencen con palabra y frase (12 tarjetas), menos las 2 de la pausada");
  eq(await card("fr"), "al día 3 palabras", "francés: nada que repasar");
  eq(await card("pl"), "0 palabras", "polaco: vacío");
  eq(await p.locator('.lang-card[href="#de"] .lc-row').evaluateAll((e) => e.map((x) => x.className)), ["lc-row is-due", "lc-row"], "alemán: la fila de lo pendiente va resaltada");
  eq(await p.locator('.lang-card[href="#fr"] .lc-row').evaluateAll((e) => e.map((x) => x.className)), ["lc-row is-ok", "lc-row"], "francés: la fila «al día» no se resalta como pendiente");
  ok(await p.locator('.lang-card[href="#pl"] .lc-row.is-zero').count() === 1 && await p.locator('.lang-card[href="#pl"] .lc-row.is-due, .lang-card[href="#pl"] .lc-row.is-ok').count() === 0, "polaco: solo la fila de palabras, atenuada");
  await enterLang(p, "de"); await goPicker(p);
  eq(await card("de"), "10 por repasar 12 palabras", "al volver desde un idioma sigue igual");
  noErrors(p);
});

const lib = (extra = {}) => bucket("de", [
  { esWord: "la manzana", deWord: "der Apfel" }, { esWord: "el gato", deWord: "die Katze (pl. Katzen) / der Kater" },
  { esWord: "la calle", deWord: "die Straße" }, { esWord: "la ciudad", deWord: "die Stadt" }, { esWord: "el niño", deWord: "das Kind", esSent: "El niño duerme", deSent: "Das Kind schläft" }], extra);
const front = (p) => txt(p.locator(".k-front"));
const typeInto = async (p, v) => { await p.fill("#typedIn", v); await p.click("#typedCheck"); await p.waitForSelector(".typed-res"); };
// Con la valoración automática (la de por defecto) la respuesta escrita se puntúa sola y «Siguiente» (que espera a que se guarde) pasa a la tarjeta que sigue
// Los ajustes de estudio (nuevas al día, meta, modos…) están en Estudiar, tras el engranaje (#studyGear): este ayudante los despliega
const ajustes = async (p) => { await p.click('.tab[data-tab="estudiar"]'); if (!(await p.locator("#studySet").count())) await p.click("#studyGear"); await p.waitForSelector("#studySet"); };
const siguiente = async (p) => { await p.click("#typedNext:not([disabled])"); await p.waitForFunction(() => !document.querySelector("#typedNext")); };

test("Crear · una traducción automática que llega cuando ya has salido del idioma no rompe nada", async () => {
  const p = await open({ seed: { de: lib() } });
  let soltar; const espera = new Promise((r) => { soltar = r; });
  await p.route(/api\.mymemory\.translated\.net/, async (r) => { await espera; r.fulfill({ contentType: "application/json", body: JSON.stringify({ matches: [{ segment: "x", translation: "Das Haus ist groß", match: 1 }] }) }); });
  await p.click('.tab[data-tab="crear"]'); await p.fill("#esSent", "La casa es grande");
  await p.click("#sentTransDe");
  await p.evaluate(() => { location.hash = ""; }); await p.waitForSelector("#pickStreak .ps-txt");
  soltar(); await p.waitForTimeout(600);
  eq(await p.locator("#pickStreak .ps-txt").count(), 1, "sigues en la pantalla de idiomas");
  noErrors(p);
});

test("Crear · el botón de ChatGPT copia el prompt con el método clásico si el portapapeles moderno lo rechaza (Safari, contextos sin permiso)", async () => {
  const p = await open({ seed: { de: lib() } });
  await p.click('.tab[data-tab="crear"]'); await p.fill("#esWord", "la casa");
  await p.evaluate(() => {
    window.__copied = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: () => Promise.reject(new DOMException("denegado", "NotAllowedError")) } });
    document.execCommand = (c) => { window.__copied.push(c); return true; };
    window.open = () => null;
  });
  await p.click("#geminiBtn"); await p.waitForTimeout(300);
  eq(await p.evaluate(() => window.__copied), ["copy"], "rechazado el portapapeles moderno, copia con el método clásico");
  ok(/Prompt copiado/.test(await txt(p.locator("#toast"))), "y lo dice");
  noErrors(p);
});

test("Escribir la respuesta · el apóstrofo tipográfico (Mac, iPad o texto pegado) vale igual que el recto, en palabras y en dictado", async () => {
  // la puntuación inteligente de macOS y de iOS cambia ' por ’ al escribir; lo guardado puede tener cualquiera de los dos
  const frDeck = () => bucket("fr", [
    { esWord: "el amigo", deWord: "l'ami", esSent: "Es mi amigo", deSent: "C'est l'ami d'Anne" },
    { esWord: "el agua", deWord: "l’eau", esSent: "Quiero agua", deSent: "Je veux de l’eau" }]);
  const curvo = (s) => s.replace(/'/g, "’"), recto = (s) => s.replace(/[’‘ʼ´`]/g, "'");
  const p = await open({ lang: "fr", prefs: { "vocabulando:type": "1" }, seed: { fr: frDeck() } }); await study(p);
  for (let k = 0; k < 2; k++) {
    const f = await front(p), esc = f === "el amigo" ? curvo("l'ami") : recto("l’eau"); // siempre el contrario de como está guardada
    await p.fill("#typedIn", esc); await p.click("#typedCheck"); await p.waitForSelector(".typed-res");
    ok(await p.locator(".typed-res.is-ok").count() === 1, f + " ← «" + esc + "»: " + await txt(p.locator(".typed-res")));
    await siguiente(p);
  }
  noErrors(p);
  const q = await open({ lang: "fr", speech: ["fr-FR"], prefs: { "vocabulando:type": "1", "vocabulando:dict": "1" }, seed: { fr: frDeck() } }); await study(q);
  await q.click('.seg-btn[data-mode="dict"]'); await q.waitForSelector("#typedIn");
  for (let k = 0; k < 2; k++) {
    const sent = (await q.evaluate(() => window.__spoken.map((x) => x.text))).pop(), cambiada = /’/.test(sent) ? recto(sent) : curvo(sent);
    ok(cambiada !== sent, "(se escribe «" + cambiada + "» y suena «" + sent + "»)");
    await q.fill("#typedIn", cambiada); await q.keyboard.press("Enter"); await q.waitForSelector(".typed-res");
    ok(await q.locator(".typed-res.is-ok").count() === 1, "dictado con el otro apóstrofo: " + await txt(q.locator(".typed-res")));
    await siguiente(q);
  }
  noErrors(q);
});

test("Escribir la respuesta · Intro con el campo vacío hace exactamente lo mismo que «No lo sé»", async () => {
  // se compara lo que queda en pantalla y guardado tras cada vía, con valoración automática (la de por defecto) y a mano, en Palabras, Hueco y Dictado
  const huella = (p) => p.evaluate(() => ({ campo: !!document.querySelector("#typedIn"), correccion: !!document.querySelector(".typed-res"), sugerida: !!document.querySelector(".r.suggested"),
    notas: document.querySelectorAll("[data-rate]").length, aviso: document.getElementById("toast").textContent.trim(), clasesDeLaTarjeta: (document.querySelector(".karte") || {}).className || "" }));
  for (const modo of ["word", "cloze", "dict"]) for (const auto of [true, false]) {
    const prefs = { "vocabulando:type": "1", "vocabulando:autoRate": auto ? "1" : "0", "vocabulando:cloze": "1", "vocabulando:dict": "1" }, visto = {};
    for (const via of ["Intro", "Intro con solo espacios", "botón «No lo sé»"]) {
      const p = await open({ speech: ["de-DE"], prefs, seed: { de: frases() } }); await study(p);
      if (modo !== "word") { await p.click('.seg-btn[data-mode="' + modo + '"]'); await p.waitForSelector("#typedIn"); }
      await p.focus("#typedIn");
      if (via === "Intro") await p.keyboard.press("Enter");
      else if (via === "Intro con solo espacios") { await p.fill("#typedIn", "   "); await p.keyboard.press("Enter"); }
      else await p.click("#typedSkip");
      await p.waitForFunction(() => !document.querySelector("#typedIn"), null, { timeout: 4000 }).catch(() => { });
      await p.waitForTimeout(500);
      visto[via] = { ...(await huella(p)), notasGuardadas: (await stored(p)).log.map((r) => r[2]) };
      noErrors(p);
    }
    const etiqueta = modo + (auto ? " con valoración automática" : " con valoración a mano");
    eq(visto["Intro"], visto["botón «No lo sé»"], etiqueta + ": Intro vacío deja lo mismo que el botón");
    eq(visto["Intro con solo espacios"], visto["botón «No lo sé»"], etiqueta + ": Intro con solo espacios, también");
    ok(!visto["Intro"].campo && /is-flipped/.test(visto["Intro"].clasesDeLaTarjeta) && !/Escribe tu respuesta/.test(visto["Intro"].aviso), etiqueta + ": la tarjeta se da la vuelta y no sale el aviso de «escribe algo»");
    eq(visto["Intro"].notasGuardadas, auto ? [1] : [], etiqueta + ": " + (auto ? "se valora sola «Otra vez»" : "no se valora nada hasta que lo hagas tú"));
  }
  // un Intro mantenido pulsado (el que acaba de pasar a la tarjeta siguiente) no la salta
  const q = await open({ prefs: { "vocabulando:type": "1", "vocabulando:autoRate": "1" }, seed: { de: lib() } }); await study(q);
  await q.keyboard.press("Enter"); await q.waitForFunction(() => !document.querySelector("#typedIn")); await q.waitForTimeout(700);
  await q.keyboard.down("Enter"); await q.waitForSelector("#typedIn"); await q.keyboard.down("Enter"); await q.keyboard.up("Enter"); await q.waitForTimeout(400);
  eq([await q.locator("#typedIn").count(), await q.locator(".typed-res").count(), (await stored(q)).log.length], [1, 0, 1], "con Intro mantenido, la tarjeta nueva sigue esperando respuesta y solo hay 1 repaso");
  noErrors(q);
});

test("Escribir la respuesta · corrige con tolerancia, se valora sola y no confunde las teclas", async () => {
  const p = await open({ prefs: { "vocabulando:type": "1" }, seed: { de: lib() } }); await study(p);
  ok(await p.locator("#typedIn").isVisible() && await p.locator("#show").count() === 0, "con el modo activado hay un campo en vez de «Mostrar respuesta»");
  ok(await p.evaluate(() => document.activeElement && document.activeElement.id === "typedIn"), "y está enfocado");
  await p.locator("#typedIn").pressSequentially("jklñ0123p"); await p.click("#typedCheck", { trial: true });
  eq([await p.locator("[data-rate], [data-rerate]").count(), await p.locator(".karte.is-flipped").count(), (await stored(p)).log.length], [0, 0, 0], "las letras J K L Ñ y los números no valoran mientras escribes");
  await p.fill("#typedIn", "");
  await p.click("#typedCheck"); ok(/Escribe tu respuesta/.test(await txt(p.locator("#toast"))), "sin escribir nada no corrige: avisa");
  // la valoración sale sola: error → Otra vez, casi (artículo, acentos) → Difícil, acierto inmediato → Fácil (los tiempos, en la prueba de más abajo)
  const cases = { "la manzana": ["Apfel", "near", "Hard", /falta el artículo/, /^Casi$/], "el gato": ["der Kater", "ok", "Easy", /✓/, /^Correcto y rápido$/], "la calle": ["die strasse", "near", "Hard", /mayúsculas y acentos/, /^Casi$/], "la ciudad": ["das Haus", "bad", "Again", /✗/, /^No coincide$/] };
  for (let k = 0; k < 4; k++) {
    const f = await front(p), c = cases[f];
    await p.fill("#typedIn", c[0]); await p.keyboard.press("Enter"); await p.waitForSelector("#typedNext:not([disabled])");
    const res = await txt(p.locator(".typed-res"));
    ok(await p.locator(".typed-res.is-" + c[1]).count() === 1 && c[3].test(res), f + " ← «" + c[0] + "»: " + res);
    eq([await p.locator(".r.is-sel").getAttribute("data-rerate"), await p.locator(".r.is-sel").count(), await p.locator(".r.is-dim").count()], [c[2], 1, 3], "se valora sola «" + c[2] + "» y las otras tres notas quedan atenuadas");
    eq(await txt(p.locator(".typed-cap")), c[4].source.replace(/[\^$]/g, ""), "y dice por qué");
    await siguiente(p);
  }
  const d = await stored(p); eq(d.log.map((r) => r[2]), [2, 4, 2, 1], "lo valorado queda guardado con esas notas (Difícil, Fácil, Difícil, Otra vez)");
  ok(await p.locator("#typedIn").count() === 1 && await p.locator("#typedIn").inputValue() === "", "la siguiente tarjeta trae el campo vacío");
  await p.fill("#typedIn", "abc"); await p.evaluate(() => window.dispatchEvent(new HashChangeEvent("hashchange")));
  eq(await p.inputValue("#typedIn"), "abc", "si la página se vuelve a dibujar mientras escribes (cambio de ventana…), lo escrito no se pierde");
  await p.click("#typedSkip"); await p.waitForSelector("#typedNext:not([disabled])");
  eq([await p.locator(".typed-res.is-bad .tr-time").innerText(), await p.locator(".typed-res .tr-fix, .typed-res .typed-diff").count(), await p.locator(".r.is-sel").getAttribute("data-rerate"), await txt(p.locator(".typed-cap"))],
    ["sin respuesta", 0, "Again", "Sin respuesta"], "«No lo sé» la muestra sin corregir y se valora «Otra vez»");
  await siguiente(p);
  await p.click('.seg-btn[data-mode="sentence"]'); ok(await p.locator("#show").count() === 1 && await p.locator("#typedIn").count() === 0, "en Frases no se escribe: sigue «Mostrar respuesta»");
  await ajustes(p); await p.click("#typeSw");
  await study(p); ok(await p.locator("#show").count() === 1, "apagado el modo, vuelve «Mostrar respuesta»");
  noErrors(p);
});

test("Escribir la respuesta · con la valoración a mano se corrige igual, se sugiere la nota y la eliges tú", async () => {
  const p = await open({ prefs: { "vocabulando:type": "1", "vocabulando:autoRate": "0" }, seed: { de: lib() } }); await study(p);
  const cases = { "la manzana": ["Apfel", "near", "Hard", /falta el artículo/, /casi/], "el gato": ["der Kater", "ok", "Easy", /✓/, /✓/], "la calle": ["die strasse", "near", "Hard", /mayúsculas y acentos/, /casi/], "la ciudad": ["das Haus", "bad", "Again", /✗/, /✗/] };
  for (let k = 0; k < 4; k++) {
    const f = await front(p), c = cases[f];
    await p.fill("#typedIn", c[0]); await p.keyboard.press("Enter"); await p.waitForSelector(".typed-res");
    const res = await txt(p.locator(".typed-res"));
    ok(await p.locator(".typed-res.is-" + c[1]).count() === 1 && c[3].test(res) && c[4].test(await txt(p.locator(".tr-mark"))), f + " ← «" + c[0] + "»: " + res);
    eq([await p.locator(".r.suggested").getAttribute("data-rate"), await p.locator("[data-rate]").count(), await p.locator("[data-rerate], #typedNext").count()], [c[2], 4, 0], "se sugiere «" + c[2] + "» y las cuatro notas están ahí para elegir");
    eq((await stored(p)).log.length, k, "no se valora nada hasta que eliges");
    await p.click(".r.suggested"); await p.waitForFunction(() => !document.querySelector("[data-rate]"));
  }
  eq((await stored(p)).log.map((r) => r[2]), [2, 4, 2, 1], "lo valorado queda guardado con las notas sugeridas (Difícil, Fácil, Difícil, Otra vez)");
  await p.click("#typedSkip");
  eq([await p.locator(".typed-res.is-bad .tr-time").innerText(), await p.locator(".typed-res .tr-fix, .typed-res .typed-diff").count(), await p.locator(".r.suggested").getAttribute("data-rate")], ["sin respuesta", 0, "Again"], "«No lo sé» la muestra sin corregir y sugiere «Otra vez»");
  await p.click('[data-rate="Hard"]'); await p.waitForFunction(() => !document.querySelector("[data-rate]"));
  eq((await stored(p)).log.map((r) => r[2]), [2, 4, 2, 1, 2], "se puede elegir otra nota distinta de la sugerida (aquí «Difícil»)");
  noErrors(p);
});

test("Escribir la respuesta · la nota sola depende del tiempo y se cambia sin salir de la tarjeta", async () => {
  // Acertando: rápido → Fácil, normal → Bien, muy lento → Difícil. Los segundos que valen son una base más un tanto por carácter (con 9 caracteres: hasta 7,9 s es rápido y hasta 21,5 s normal)
  const resp = { "la manzana": "der Apfel", "el gato": "der Kater", "la calle": "die Straße", "la ciudad": "die Stadt", "el niño": "das Kind" };
  const p = await open({ now: [2026, 3, 5, 12, 0, 0], prefs: { "vocabulando:type": "1" }, seed: { de: lib() } }); await study(p);
  const caso = async (hora, nota, porque) => {
    const f = await front(p); if (hora) await at(p, hora);
    await p.fill("#typedIn", resp[f]); await p.keyboard.press("Enter"); await p.waitForSelector("#typedNext:not([disabled])");
    eq([await p.locator(".r.is-sel").getAttribute("data-rerate"), await txt(p.locator(".typed-cap"))], [nota, porque], f + " ← «" + resp[f] + "» " + (hora ? "tras unos segundos" : "al instante"));
  };
  await caso(null, "Easy", "Correcto y rápido"); await siguiente(p);
  await caso("2026-03-05 12:00:12", "Good", "Correcto"); await siguiente(p);
  await caso("2026-03-05 12:01:00", "Hard", "Correcto, pero lento");
  eq((await stored(p)).log.map((r) => r[2]), [4, 3, 2], "queda guardado Fácil, Bien y Difícil");
  // cambiar la nota que se dio sola: con el botón de otra nota, o con las teclas J K L Ñ. Se deshace ese repaso y se guarda con la nueva (no se cuenta dos veces)
  await p.click('[data-rerate="Good"]'); await p.waitForFunction(() => document.querySelector(".typed-cap").textContent === "Valoración cambiada a mano");
  eq([await p.locator(".r.is-sel").getAttribute("data-rerate"), (await stored(p)).log.map((r) => r[2]), (await stored(p)).stats.reviewsTotal], ["Good", [4, 3, 3], 3], "con el botón «Bien»: la tarjeta sigue ahí, con la nota nueva y sin repasos de más");
  await p.keyboard.press("k"); await p.waitForFunction(() => document.querySelector(".r.is-sel").dataset.rerate === "Hard");
  eq([(await stored(p)).log.map((r) => r[2]), (await stored(p)).stats.reviewsTotal], [[4, 3, 2], 3], "con la tecla K: «Difícil»");
  await p.click('[data-rerate="Hard"]');
  eq((await stored(p)).log.map((r) => r[2]), [4, 3, 2], "pulsar la nota que ya tiene no hace nada");
  await siguiente(p);
  // el interruptor de los ajustes de Estudiar la apaga: la siguiente respuesta ya no se valora sola, solo se sugiere la nota
  await ajustes(p); eq(await p.locator("#autoRateSw").getAttribute("aria-checked"), "true", "«Valorar sola la respuesta escrita» viene encendido");
  await p.click("#autoRateSw");
  eq([await p.locator("#autoRateSw").getAttribute("aria-checked"), await p.evaluate(() => localStorage.getItem("vocabulando:autoRate"))], ["false", "0"], "al apagarlo se recuerda");
  const g = await front(p); await p.fill("#typedIn", resp[g]); await p.keyboard.press("Enter"); await p.waitForSelector(".r.suggested");
  eq([await p.locator("#typedNext").count(), await p.locator("[data-rate]").count(), (await stored(p)).log.length], [0, 4, 3], "ya no pasa sola: se ofrecen las cuatro notas y no se guarda nada hasta que eliges");
  noErrors(p);
});

test("Pausar · la entrada deja de salir al estudiar, se ve en Mazo y se reanuda desde allí", async () => {
  const p = await open({ seed: { de: lib() } }); await study(p);
  eq(await txt(p.locator(".stats")), "0 por repasar 5 nuevas hoy", "5 nuevas");
  const f0 = await front(p);
  await p.click(".k-pause");
  await p.waitForFunction(() => /pausada/.test(document.getElementById("toast").textContent)); ok(true, "avisa dónde encontrarla");
  ok((await front(p)) !== f0, "pasa a otra tarjeta");
  ok(/4 nuevas hoy/.test(await txt(p.locator(".stats"))) && /1 pausada/.test(await txt(p.locator(".stats"))), "quedan 4 y se anota «1 pausada»");
  ok((await stored(p)).deck.filter((e) => e.paused).length === 1, "se guarda en el mazo");
  await mazo(p); await p.selectOption("#fState", "paused"); await waitCount(p, "1 de 5 palabras");
  ok(await p.locator("li.row.is-paused .chip", { hasText: "pausada" }).count() === 1, "en Mazo sale marcada como pausada");
  await p.click("li.row [data-pause]"); await waitCount(p, "0 de 5 palabras");
  eq((await stored(p)).deck.filter((e) => e.paused).length, 0, "reanudarla la quita del archivo");
  await study(p); ok(/5 nuevas hoy/.test(await txt(p.locator(".stats"))) && !/pausada/.test(await txt(p.locator(".stats"))), "vuelve a la cola");
  noErrors(p);
});

test("Pausar · lo pausado no cuenta en la previsión y las entradas que fallas mucho se marcan como difíciles", async () => {
  const g = G.deck("de", 6, true);   // 6 palabras con palabra y frase en repaso
  g.review["id000001:word"] = { ...G.card(3, 8), lapses: 6, due: "2026-03-03T12:00:00.000Z" };
  g.deck[2].paused = true;
  const p = await open({ now: [2026, 3, 9, 12, 0, 0], seed: { de: g } }); await mazo(p);
  await p.selectOption("#fState", "hard"); await waitCount(p, "1 de 6 palabras");
  eq(await p.locator("li.row .chip-hard").count(), 1, "una entrada «difícil» (más de " + 4 + " fallos)");
  await p.selectOption("#fState", "due"); await waitCount(p, "5 de 6 palabras"); ok(true, "«Toca repasar» no incluye la pausada");
  await p.selectOption("#fState", "all");
  await p.click('.tab[data-tab="actividad"]');
  eq(await p.locator(".fc-n").first().innerText(), "10", "la previsión de hoy son 10 tarjetas (5 palabras × 2), sin las de la pausada");
  await study(p);
  let seen = false;
  for (let k = 0; k < 12 && !seen; k++) {
    if (await p.locator("#show").count() === 0) break;
    await p.click("#show"); if (await p.locator(".leech-note").count()) { seen = true; break; }
    await p.click('[data-rate="Good"]'); await p.waitForFunction(() => !document.querySelector("[data-rate]"));
  }
  ok(seen, "al mostrar la difícil sugiere cambiarla o pausarla");
  const id = await p.evaluate(() => document.querySelector(".leech-note [data-edit]").getAttribute("data-edit"));
  await p.click(".leech-note [data-pause]");
  ok((await stored(p)).deck.find((e) => e.id === id).paused === true, "«Pausarla» la aparta");
  noErrors(p);
});

// ---- hueco, dictado, otros idiomas y «Hoy» ----
const frases = (extra = {}) => bucket("de", [
  { esWord: "la manzana", deWord: "der Apfel", esSent: "Me como una manzana", deSent: "Ich esse einen Apfel gern" },
  { esWord: "el gato", deWord: "die Katze (pl. Katzen) / der Kater", esSent: "Los gatos duermen mucho", deSent: "Die Katzen schlafen viel" },
  { esWord: "la calle", deWord: "die Straße", esSent: "La calle es larga", deSent: "Die Straße ist lang" },
  { esWord: "la ciudad", deWord: "die Stadt" },
  { esWord: "la casa", deWord: "das Haus", esSent: "Mi casa es grande", deSent: "Das ist ein Wort" }], extra);   // la última frase no lleva la palabra: no sirve para hueco
const hint = (p) => txt(p.locator(".karte .k-trans").first());

test("Hueco · se tapa la palabra de la ficha en tu frase y se escribe con la forma que lleva", async () => {
  const p = await open({ prefs: { "vocabulando:cloze": "1" }, seed: { de: frases() } }); await study(p);
  eq(await p.locator(".seg-btn").allInnerTexts(), ["Palabras", "Frases", "Hueco"], "con el modo activado aparece la pestaña «Hueco»");
  await p.click('.seg-btn[data-mode="cloze"]');
  ok(/0 por repasar 3 nuevas hoy/.test(await txt(p.locator(".stats"))), "solo 3 frases valen (la que no lleva la palabra se descarta): " + await txt(p.locator(".stats")));
  // con la valoración automática: acierto inmediato → Fácil; casi (otra forma, acentos) → Difícil, y se dice qué debía ser
  const casos = { "Me como una manzana": ["Apfel", "ok", "Easy", "Ich esse einen", "gern", /✓/], "Los gatos duermen mucho": ["Katze", "near", "Hard", "Die", "schlafen viel", /Debería ser Katzen · ojo con la forma que pide la frase/], "La calle es larga": ["strasse", "near", "Hard", "Die", "ist lang", /Debería ser Straße · revisa mayúsculas y acentos/] };
  for (let k = 0; k < 3; k++) {
    const es = await hint(p), c = casos[es];
    const fr = await p.locator(".k-cloze").evaluate((e) => ({ t: e.innerText.replace(/\s+/g, " ").trim(), blank: !!e.querySelector(".cloze-blank") }));
    ok(fr.blank && !/Apfel|Katzen|Straße/.test(fr.t) && fr.t.startsWith(c[3]) && fr.t.endsWith(c[4]), "«" + es + "» → «" + fr.t + "» (hueco en lugar de la palabra)");
    await typeInto(p, c[0]); await p.waitForSelector("#typedNext:not([disabled])");
    ok(await p.locator(".typed-res.is-" + c[1]).count() === 1 && c[5].test(await txt(p.locator(".typed-res"))), c[0] + " → " + c[1] + ": " + await txt(p.locator(".typed-res")));
    eq(await p.locator(".r.is-sel").getAttribute("data-rerate"), c[2], "se valora sola «" + c[2] + "»");
    ok(/Katzen|Apfel|Straße/.test(await txt(p.locator(".k-back-sent"))), "al corregir se ve la frase entera");
    await siguiente(p);
  }
  const d = await stored(p); eq(Object.keys(d.review).sort(), ["x0:cloze", "x1:cloze", "x2:cloze"], "cada frase tiene su propia tarjeta de hueco");
  ok(await p.locator(".done").count() === 1, "y al terminar queda «todo al día»");
  await p.click('.seg-btn[data-mode="word"]'); ok(/5 nuevas/.test(await txt(p.locator(".stats"))), "las Palabras no se ven afectadas (5)");
  await p.click('.tab[data-tab="mazo"]'); await p.click('[data-del="x0"]'); await p.click("#confirmYes"); await waitCount(p, "4 palabras");
  ok(Object.keys((await stored(p)).review).every((k) => !k.startsWith("x0:")), "al borrar la palabra desaparece también su tarjeta de hueco");
  await ajustes(p); await p.click("#clozeSw"); await study(p);
  eq(await p.locator(".seg-btn").allInnerTexts(), ["Palabras", "Frases"], "apagado el modo, desaparece la pestaña");
  noErrors(p);
});

test("Hueco · usa el tope de frases nuevas y no sale si no hay ninguna frase válida", async () => {
  const p = await open({ prefs: { "vocabulando:cloze": "1", "vocabulando:newSents": "1" }, seed: { de: frases() } }); await study(p);
  await p.click('.seg-btn[data-mode="cloze"]');
  ok(/1 nueva hoy/.test(await txt(p.locator(".stats"))) && /2 en espera/.test(await txt(p.locator(".stats"))), "con el tope de frases en 1 ofrece 1 y deja 2 en espera: " + await txt(p.locator(".stats")));
  const q = await open({ prefs: { "vocabulando:cloze": "1" }, seed: { de: bucket("de", [{ esWord: "la casa", deWord: "das Haus", esSent: "Mi casa", deSent: "Das ist ein Wort" }]) } }); await study(q);
  await q.click('.seg-btn[data-mode="cloze"]'); ok(/Ninguna frase sirve para un hueco/.test(await txt(q.locator(".study"))), "sin frases válidas lo explica");
  noErrors(p); noErrors(q);
});

test("Dictado · suena la frase, se escribe entera y se marca palabra por palabra", async () => {
  const p = await open({ speech: ["de-DE"], prefs: { "vocabulando:dict": "1" }, seed: { de: frases() } }); await study(p);
  eq(await p.locator(".seg-btn").allInnerTexts(), ["Palabras", "Frases", "Dictado"], "con voz y el modo activado aparece «Dictado»");
  await p.click('.seg-btn[data-mode="dict"]'); await p.waitForSelector("#typedIn");
  const spoken = () => p.evaluate(() => window.__spoken.map((x) => x.text));
  const oida = async () => (await spoken()).pop();
  ok((await spoken()).length >= 1, "la frase suena sola al aparecer la tarjeta");
  const antes = (await spoken()).length; await p.click(".k-dict [data-say]"); eq((await spoken()).length, antes + 1, "«Escuchar» la repite");
  await p.click("[data-say-slow]"); eq((await spoken()).length, antes + 2, "«Más despacio» también");
  await p.keyboard.press("p"); eq((await spoken()).length, antes + 3, "y la tecla P");
  const fr = await txt(p.locator(".karte")); ok(!/Apfel|Katzen|Straße|Wort/.test(fr), "antes de corregir no se ve la frase: «" + fr + "»");
  const mut = { 0: (t) => t.replace(/[.,!?]/g, "").replace(/^./, (c) => c.toLowerCase()), 1: (t) => t.replace(/Katzen|Apfel|Straße|Wort/, (w) => w.toLowerCase()), 2: (t) => t.replace(/(lang|viel|gern|Wort)$/, "kurz"), 3: () => "una frase que no tiene nada que ver" };
  const exp = [["ok", "Easy"], ["near", "Hard"], ["near", "Hard"], ["bad", "Again"]]; // con la valoración automática: acierto inmediato → Fácil
  for (let k = 0; k < 4; k++) {
    const sent = await oida(); await p.fill("#typedIn", mut[k](sent)); await p.keyboard.press("Enter"); await p.waitForSelector("#typedNext:not([disabled])");
    ok(await p.locator(".typed-res.is-" + exp[k][0]).count() === 1, "«" + mut[k](sent) + "» → " + exp[k][0] + " (" + await txt(p.locator(".typed-res")) + ")");
    eq(await p.locator(".r.is-sel").getAttribute("data-rerate"), exp[k][1], "se valora sola «" + exp[k][1] + "»");
    if (k === 1) ok(await p.locator(".dd-acc").count() >= 1, "lo que solo falla en mayúscula o acento se subraya aparte");
    if (k === 2) ok(await p.locator(".dd-bad").count() === 1, "la palabra que falla se marca");
    await siguiente(p);
  }
  eq(Object.keys((await stored(p)).review).sort(), ["x0:dict", "x1:dict", "x2:dict", "x4:dict"], "cada frase tiene su tarjeta de dictado");
  noErrors(p);
  const q = await open({ prefs: { "vocabulando:dict": "1" }, seed: { de: frases() } }); await ajustes(q);
  eq([await q.locator("#dictSw").count(), await q.locator('.tab[data-tab="estudiar"]').count()], [0, 1], "sin voz en el navegador no se ofrece el dictado");
  await study(q); eq(await q.locator(".seg-btn").allInnerTexts(), ["Palabras", "Frases"], "ni aparece la pestaña aunque estuviera activado");
  noErrors(q);
});

const otros = () => ({
  de: frases(),
  fr: bucket("fr", [{ esWord: "la manzana", deWord: "la pomme" }, { esWord: "la calle", deWord: "la rue" }]),
  it: bucket("it", [{ esWord: "manzana", deWord: "la mela" }]),
  pt: bucket("pt", [{ esWord: "La Manzana", deWord: "a maçã" }]) });

test("En tus otros idiomas · la misma palabra en los demás idiomas, al mostrar la respuesta y en Mazo", async () => {
  const p = await open({ seed: otros() }); await study(p);
  const q = async () => (await front(p));
  for (let k = 0; k < 5 && (await q()) !== "la manzana"; k++) { await p.click("#show"); await p.click('[data-rate="Good"]'); await p.waitForFunction(() => !document.querySelector("[data-rate]")); }
  eq(await q(), "la manzana", "llega «la manzana»");
  eq(await p.locator(".k-xl").count(), 0, "antes de mostrar la respuesta no se ve (no se revela)");
  await p.click("#show");
  const xl = await txt(p.locator(".k-xl"));
  ok(/la pomme/.test(xl) && /la mela/.test(xl) && /a maçã/.test(xl) && !/Apfel/.test(xl), "salen francés, italiano y portugués (mayúsculas, artículos y orden no estorban), no el propio idioma: «" + xl + "»");
  eq(await p.locator(".k-xl .flag").count(), 3, "cada uno con su bandera");
  await mazo(p);
  const filas = await p.locator("li.row").evaluateAll((r) => r.map((x) => [x.querySelector(".row-de").innerText, !!x.querySelector("[data-xl]")]));
  eq(Object.fromEntries(filas), { "das Haus": false, "die Stadt": false, "die Straße": true, "die Katze (pl. Katzen) / der Kater": false, "der Apfel": true }, "el botón «idiomas» solo sale donde hay coincidencias");
  await p.locator("li.row", { hasText: "der Apfel" }).locator("[data-xl]").click();
  eq(await txt(p.locator(".row-xl")), "la pomme la mela a maçã", "se despliegan en la fila");
  await p.locator("li.row", { hasText: "der Apfel" }).locator("[data-xl]").click(); eq(await p.locator(".row-xl").count(), 0, "y se pliegan");
  noErrors(p);
});

test("Mazo · lo que no siempre aparece va a la izquierda de los botones fijos de cada fila", async () => {
  const p = await open({ seed: otros() }); await mazo(p);
  const orden = await p.locator("li.row").evaluateAll((rs) => rs.map((x) => [...x.querySelectorAll(".row-meta > *")].map((e) => e.dataset.xl !== undefined ? "idiomas" : e.dataset.frase !== undefined ? "frase" : e.dataset.say !== undefined ? "escuchar" : e.dataset.ipa !== undefined ? "ipa" : e.dataset.pause !== undefined ? "pausar" : e.dataset.edit !== undefined ? "editar" : e.dataset.del !== undefined ? "eliminar" : "chip")));
  const fijos = ["escuchar", "ipa", "pausar", "editar", "eliminar"];
  ok(orden.length >= 4 && orden.every((o) => JSON.stringify(o.filter((k) => fijos.includes(k))) === JSON.stringify(fijos)), "los cinco botones fijos (con IPA) van siempre en el mismo orden: " + JSON.stringify(orden[0]));
  ok(orden.every((o) => { const iFijo = o.findIndex((k) => fijos.includes(k)); return o.every((k, i) => fijos.includes(k) || i < iFijo); }), "y todo lo condicional (chips, «idiomas», «frase») queda a su izquierda, sin cambiar de sitio los fijos");
  ok(orden.some((o) => o.includes("idiomas")) && orden.some((o) => o.includes("frase")), "(la prueba ve filas con «idiomas» y con «frase»)");
  noErrors(p);
});

test("Hoy · en Actividad: qué toca en cada idioma, con enlace, y el resumen de Conjugario", async () => {
  const cj = { v: 1, d: { fr: { present: { best: 99, date: "2026-03-01" }, passe: { best: 96, date: "2026-03-01" } }, de: { praesens: { best: 97, date: "2026-03-01" } } } };
  const fl = { v: 1, d: { fr: { present: [["manger", 0, 1, "2026-03-04"], ["aller", 2, 2, "2026-03-04"]] }, de: { praesens: [["gehen", 1, 1, "2026-03-04"]] } } };
  const p = await open({ now: [2026, 3, 5, 12, 0, 0], prefs: { "conjugario:progreso": JSON.stringify(cj), "conjugario:fallos": JSON.stringify(fl) }, seed: { de: G.deck("de", 12, true), fr: G.deck("fr", 3, false) } });
  await p.click('.tab[data-tab="actividad"]');
  eq(await p.locator("#view section.panel").first().locator(".panel-title").innerText(), "Hoy", "«Hoy» es la primera sección de Actividad");
  const top = await txt(p.locator("#view section.panel").first());
  ok(/12 por repasar y 6 nuevas entre todos los idiomas/.test(top) && /racha de 0 días/.test(top), "resumen de arriba: " + top.slice(0, 150));
  eq(await p.locator(".hoy-row").evaluateAll((r) => r.map((x) => x.innerText.replace(/\s+/g, " ").trim())), ["Alemán 12 por repasar Estudiar →", "Francés 6 nuevas Estudiar →"], "alemán (lo que más toca) antes que francés; los idiomas vacíos no salen");
  const conj = await txt(p.locator(".hoy-conj"));
  ok(/★ 3 tiempos dorados \(Francés 2, Alemán 1\)/.test(conj) && /3 formas falladas por repasar/.test(conj), "Conjugario: «" + conj + "»");
  await p.click('.hoy-row[data-lang="fr"]');
  await p.waitForFunction(() => document.querySelector('.tab[data-tab="estudiar"]').classList.contains("is-active") && /Francés/.test(document.getElementById("brandSub").textContent));
  ok(true, "pulsar un idioma lo abre directamente en Estudiar");
  await p.click('.tab[data-tab="actividad"]'); await p.click('.hoy-row[data-lang="fr"]');
  ok(await p.locator('.tab[data-tab="estudiar"]').evaluate((b) => b.classList.contains("is-active")), "y el idioma abierto también lleva a Estudiar");
  const q = await open({ prefs: { "conjugario:progreso": "{roto", "conjugario:fallos": '{"v":1,"d":{"zz":{"a":[["x"]]},"fr":"no"}}' }, seed: newDeck("de", 3, false) }); await q.click('.tab[data-tab="actividad"]');
  eq(await q.locator(".hoy-conj").count(), 0, "con datos de Conjugario ilegibles o ajenos, no se inventa nada");
  noErrors(p); noErrors(q);
});

test("Guardado · formato del archivo y reversión si falla", async () => {
  const p = await open({ seed: { ...newDeck("de", 40, true), ...newDeck("fr", 5, false) } });
  await p.waitForSelector(".deck-list");
  await p.fill("#esWord", "x"); await p.fill("#deWord", "y"); await p.click("#save"); await countIs(p, 41);
  const t = await p.evaluate(() => localStorage.getItem("vocabulando:data:de"));
  ok(t.startsWith('{\n"app":"vocabulando",\n"version":2,\n"lang":"de",'), "cabecera estable");
  const d = JSON.parse(t);
  ok(t.split("\n").includes(JSON.stringify(d.deck[0]) + ","), "una palabra por línea y sin sangrado");
  ok(t.split("\n").some((l) => l.startsWith('"' + Object.keys(d.review)[0] + '":')), "una tarjeta por línea");
  const fr0 = await p.evaluate(() => localStorage.getItem("vocabulando:data:fr"));
  await p.evaluate(() => { const o = Storage.prototype.setItem; window.__o = o; Storage.prototype.setItem = function (k, v) { if (/^vocabulando:data:/.test(k)) throw new Error("cuota"); return o.call(this, k, v); }; });
  await p.fill("#esWord", "no se guarda"); await p.fill("#deWord", "wird nicht gespeichert"); await p.click("#save");
  await p.waitForFunction(() => /No se pudo guardar/.test(document.getElementById("toast").textContent));
  eq(await txt(p.locator(".deck-count")), "41 palabras", "si falla el guardado se deshace el cambio");
  await p.evaluate(() => { Storage.prototype.setItem = window.__o; });
  eq(await p.evaluate(() => localStorage.getItem("vocabulando:data:fr")), fr0, "el otro idioma no se toca");
  await p.click("#save"); await countIs(p, 42);
  ok(true, "con el almacenamiento recuperado, guardar vuelve a funcionar");
  noErrors(p);
});

// =====================================================================================================================
// CARPETA DE DATOS
// =====================================================================================================================
test("Carpeta · lee el archivo con sangría, lo reescribe en formato nuevo y detecta cambios externos", async () => {
  const orig = G.deck("de", 2000, true), indented = JSON.stringify(orig, null, 1);
  const p = await open({ picker: true });
  await connectFolder(p, { "aleman.json": indented });
  await countIs(p, 2000); ok(true, "lee el archivo antiguo (con sangría): 2000 palabras");
  await p.fill("#esWord", "el archivo"); await p.fill("#deWord", "die Datei"); await p.click("#save"); await countIs(p, 2001);
  const t1 = await folderFile(p, "aleman.json"), d1 = JSON.parse(t1);
  ok(t1.startsWith('{\n"app":"vocabulando"') && d1.deck.length === 2001, "se reescribe en formato nuevo y sigue siendo JSON válido");
  ok(t1.length < indented.length * 0.85, "pesa menos: " + (indented.length / 1e6).toFixed(2) + " MB → " + (t1.length / 1e6).toFixed(2) + " MB");
  eq(d1.deck.slice(0, 2000), orig.deck, "las 2000 palabras de antes quedan idénticas");
  eq(d1.review, orig.review, "las tarjetas quedan idénticas");
  const ext = JSON.parse(t1); ext.deck.push({ id: "externo1", esWord: "externa", deWord: "extern", esSent: "", deSent: "", createdAt: Date.now() });
  await new Promise((r) => setTimeout(r, 30)); await writeFolder(p, "aleman.json", JSON.stringify(ext, null, 1));
  await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await countIs(p, 2002);
  ok(true, "un cambio hecho a mano en el archivo se recoge (2002)");
  noErrors(p);
});

// =====================================================================================================================
// REPASOS: doble pulsación, nuevas por día, deshacer, fallo de guardado
// =====================================================================================================================
async function freshReviewDeck(n) { const g = G.deck("de", n, false); g.review = {}; g.stats = { reviewsTotal: 0, byDay: {} }; return g; }

test("Repaso · una doble pulsación no puntúa dos veces la misma tarjeta (con carpeta)", async () => {
  for (const how of ["teclado «l» «l»", "doble clic en «Bien»"]) {
    const p = await open({ picker: true });
    await connectFolder(p, { "aleman.json": JSON.stringify(await freshReviewDeck(300)) }); await countIs(p, 300);
    await p.click('.tab[data-tab="estudiar"]'); await p.click("#show");
    if (how.startsWith("teclado")) { await p.keyboard.press("l"); await p.keyboard.press("l"); } else await p.locator('[data-rate="Good"]').dblclick();
    await p.waitForTimeout(500);
    const f = JSON.parse(await folderFile(p, "aleman.json")), keys = Object.keys(f.review);
    eq([f.stats.reviewsTotal, keys.length, f.review[keys[0]].reps, f.review[keys[0]].state], [1, 1, 1, 1], how + ": 1 repaso, 1 tarjeta, 1 rep, en aprendizaje");
    noErrors(p);
  }
});

test("Repaso · los atajos del navegador (Cmd o Ctrl con 0-3, J, K, L, punto) no giran ni puntúan la tarjeta", async () => {
  // en Mac: Cmd+0 restablece el zoom, Cmd+1…3 cambian de pestaña, Cmd+L va a la barra de direcciones… y no deben tocar el repaso
  const p = await open({ seed: { de: await freshReviewDeck(10) } });
  await p.waitForSelector(".deck-list"); await p.click('.tab[data-tab="estudiar"]');
  for (const k of ["Meta+.", "Control+.", "Alt+."]) await p.keyboard.press(k);
  eq(await p.locator("#show").count(), 1, "con Cmd, Ctrl o Alt el punto no da la vuelta a la tarjeta");
  await p.click("#show"); const front = await txt(p.locator(".k-front"));
  for (const k of ["Meta+0", "Meta+1", "Meta+2", "Meta+3", "Control+0", "Control+1", "Meta+j", "Meta+k", "Meta+l", "Control+l", "Alt+j"]) await p.keyboard.press(k);
  await p.waitForTimeout(300);
  eq([await p.locator("[data-rate]").count(), await txt(p.locator(".k-front")), await p.evaluate(() => { const d = JSON.parse(localStorage.getItem("vocabulando:data:de") || "{}"); return d.stats ? d.stats.reviewsTotal : 0; })], [4, front, 0], "con la tarjeta vuelta, ninguna de esas combinaciones valora (siguen los 4 botones, la misma tarjeta y 0 repasos)");
  await p.keyboard.press("l"); await p.waitForFunction((f) => !document.querySelector(".k-front") || document.querySelector(".k-front").textContent.trim() !== f, front);
  ok(true, "y la «l» sola sí valora");
  noErrors(p);
});

test("Repaso · si no se puede guardar, la tarjeta no avanza", async () => {
  const p = await open({ seed: { de: await freshReviewDeck(10) } });
  await p.waitForSelector(".deck-list"); await p.click('.tab[data-tab="estudiar"]'); await p.click("#show");
  const front = await txt(p.locator(".k-front"));
  await p.evaluate(() => { const o = Storage.prototype.setItem; window.__o = o; Storage.prototype.setItem = function (k, v) { if (/^vocabulando:data:/.test(k)) throw new Error("cuota"); return o.call(this, k, v); }; });
  await p.click('[data-rate="Good"]');
  await p.waitForFunction(() => /No se pudo guardar el repaso/.test(document.getElementById("toast").textContent));
  eq(await txt(p.locator(".k-front")), front, "sigue la misma tarjeta");
  eq(await p.locator("[data-rate]").count(), 4, "los botones de valorar siguen ahí");
  eq((await stored(p)).stats.reviewsTotal, 0, "no se contó ningún repaso");
  await p.evaluate(() => { Storage.prototype.setItem = window.__o; });
  await p.click('[data-rate="Good"]'); await p.waitForFunction(() => !document.querySelector("[data-rate]"));
  eq((await stored(p)).stats.reviewsTotal, 1, "al reintentar se guarda");
  noErrors(p);
});

test("Nuevas · tope diario, «estudiar más» y reinicio al día siguiente", async () => {
  const p = await open({ now: [2026, 11, 3, 10, 0, 0], seed: { de: await freshReviewDeck(50) } });
  await p.waitForSelector(".deck-list");
  let s = await study(p);
  eq(s.stats, "0 por repasar 20 nuevas hoy 30 en espera", "contadores separados con el tope por defecto (20)");
  for (let i = 0; i < 20; i++) await rateOnce(p, "Good");
  s = await study(p);
  ok(s.done, "al llegar al tope sale «todo al día»");
  ok((await txt(p.locator(".done"))).includes("tope diario"), "el aviso explica el tope diario");
  eq(s.stats, "0 por repasar 0 nuevas hoy 30 en espera ↶ Deshacer", "contadores tras el tope");
  eq((await stored(p)).stats.newByDay, { "2026-11-03:word": 20 }, "se anotan las nuevas del día");
  await p.click("#moreNew");
  eq(await txt(p.locator(".stats")), "0 por repasar 10 nuevas hoy 20 en espera ↶ Deshacer", "«Estudiar 10 nuevas más» suma 10");
  eq(await p.locator("#show").count(), 1, "y vuelve a ofrecer tarjetas");
  // el repaso por adelantado no se salta el tope
  for (let i = 0; i < 10; i++) await rateOnce(p, "Good");
  await study(p); ok((await p.locator("#ahead").count()) === 1, "hay «Repasar de todos modos» (hay tarjetas ya vistas)");
  await p.click("#ahead");
  const n = parseInt((await txt(p.locator(".k-front"))).match(/\d+/)[0], 10);
  ok(n < 30, "«repasar de todos modos» ofrece una tarjeta ya vista (palabra " + n + "), no una nueva");
  // al día siguiente se renueva el tope
  await at(p, "2026-11-04 04:00:00"); s = await study(p);
  ok(/ 20 nuevas hoy /.test(" " + s.stats + " "), "a las 4:00 del día siguiente vuelven a ofrecerse 20 nuevas (" + s.stats + ")");
  noErrors(p);
});

test("Nuevas · límites separados de palabras y de frases, a la vista en Estudiar", async () => {
  const p = await open({ seed: { de: await freshReviewDeck(50) } });
  await p.waitForSelector(".deck-list");
  eq((await study(p)).stats, "0 por repasar 20 nuevas hoy 30 en espera", "palabras: por defecto 20 al día");
  eq(await p.locator("#newWords").count(), 0, "los límites están plegados tras el engranaje de ajustes");
  await ajustes(p);
  eq([await p.inputValue("#newWords"), await p.inputValue("#newSents")], ["20", "10"], "los dos selectores están en los ajustes de Estudiar (20 palabras, 10 frases)");
  await p.click('.seg-btn[data-mode="sentence"]');
  eq(await txt(p.locator(".stats")), "0 por repasar 10 nuevas hoy 40 en espera", "frases: por defecto 10 al día");
  await p.selectOption("#newSents", "5");
  eq(await txt(p.locator("#toast")), "Hasta 5 frases nuevas al día", "aviso al cambiar el de frases");
  eq(await txt(p.locator(".stats")), "0 por repasar 5 nuevas hoy 45 en espera", "el contador de frases se actualiza al momento");
  await p.click('.seg-btn[data-mode="word"]');
  eq(await txt(p.locator(".stats")), "0 por repasar 20 nuevas hoy 30 en espera", "el límite de palabras no ha cambiado");
  await p.selectOption("#newWords", "0");
  eq(await txt(p.locator("#toast")), "Sin límite de palabras nuevas", "aviso al quitar el de palabras");
  eq(await txt(p.locator(".stats")), "0 por repasar 50 nuevas", "sin límite: se ofrecen las 50 y no hay «en espera»");
  await p.reload(); await p.waitForSelector("#view"); await ajustes(p);
  eq([await p.inputValue("#newWords"), await p.inputValue("#newSents")], ["0", "5"], "los dos se recuerdan al recargar");
  await p.click('.tab[data-tab="actividad"]');
  eq(await p.locator("#newPerDay").count(), 0, "en Actividad ya no hay un selector duplicado");
  noErrors(p);
});

test("Nuevas · el tope de frases se aplica a las frases y no a las palabras", async () => {
  const p = await open({ prefs: { "vocabulando:newSents": "2" }, seed: { de: await freshReviewDeck(30) } });
  await p.waitForSelector(".deck-list"); await study(p); await p.click('.seg-btn[data-mode="sentence"]');
  await rateOnce(p, "Good"); await rateOnce(p, "Good");
  const s = await study(p);
  ok(s.done && (await txt(p.locator(".done"))).includes("Hoy ya has visto 2 frases nuevas (tope diario)"), "con 2 frases al día, al ver 2 sale «todo al día» y lo explica");
  const d = await stored(p); eq(Object.keys(d.stats.newByDay).map((k) => k.split(":")[1]), ["sentence"], "se cuentan como frases nuevas");
  await p.click('.seg-btn[data-mode="word"]');
  eq(await txt(p.locator(".stats")), "0 por repasar 20 nuevas hoy 10 en espera ↶ Deshacer", "las palabras siguen con su propio tope (20)");
  noErrors(p);
});

test("Nuevas · el ajuste único de la versión anterior se conserva en los dos límites", async () => {
  const p = await open({ prefs: { "vocabulando:newPerDay": "15" }, seed: { de: await freshReviewDeck(40) } });
  await p.waitForSelector(".deck-list"); await ajustes(p);
  eq([await p.inputValue("#newWords"), await p.inputValue("#newSents")], ["15", "15"], "palabras y frases parten de los 15 que había elegido");
  const q = await open({ prefs: { "vocabulando:newWords": "25" }, seed: { de: await freshReviewDeck(40) } });
  await q.waitForSelector(".deck-list"); await ajustes(q);
  eq(await q.inputValue("#newWords"), "25", "un valor que no está en la lista (25) también se muestra");
  noErrors(p); noErrors(q);
});

test("Nuevas · el contador de nuevas es estable (sin límite)", async () => {
  const p = await open({ prefs: { "vocabulando:newWords": "0" }, seed: { de: await freshReviewDeck(300) } });
  await p.waitForSelector(".deck-list"); const seen = new Set();
  for (let i = 0; i < 8; i++) { seen.add((await study(p)).stats); await p.click('.tab[data-tab="crear"]'); }
  eq([...seen], ["0 por repasar 300 nuevas"], "8 aperturas de «Estudiar» dan siempre el mismo contador");
  noErrors(p);
});

test("Deshacer · restaura la tarjeta, las estadísticas y el registro", async () => {
  const p = await open({ seed: { de: await freshReviewDeck(30) } });
  await p.waitForSelector(".deck-list"); await study(p);
  eq(await p.locator("#undoBtn").count(), 0, "sin repasos no hay botón «Deshacer»");
  await rateOnce(p, "Good"); const s1 = await stored(p);
  await rateOnce(p, "Hard"); await rateOnce(p, "Easy");
  eq((await stored(p)).stats.reviewsTotal, 3, "tres repasos hechos");
  const lastFront = await (async () => { await p.click("#undoBtn"); await p.waitForSelector("[data-rate]"); return txt(p.locator(".k-front")); })();
  ok((await p.locator(".k-back").count()) === 1, "deshacer muestra la tarjeta con su respuesta para volver a valorarla (" + lastFront + ")");
  eq((await stored(p)).stats.reviewsTotal, 2, "el total baja a 2");
  eq((await stored(p)).log.length, 2, "el registro quita la última fila");
  await p.keyboard.press("z"); await p.waitForSelector("[data-rate]");
  const s2 = await stored(p);
  eq([s2.review, s2.stats, s2.log], [s1.review, s1.stats, s1.log], "dos deshacer dejan los datos exactamente como tras el primer repaso");
  await p.keyboard.press("z"); await p.waitForSelector("[data-rate]");
  const s0 = await stored(p);
  eq([s0.review, s0.stats.reviewsTotal, s0.stats.byDay, s0.stats.newByDay, s0.log], [{}, 0, {}, {}, []], "tres deshacer vuelven al principio");
  await p.click('[data-rate="Good"]'); await p.waitForFunction(() => !document.querySelector("[data-rate]"));   // tras deshacer la tarjeta ya sale con la respuesta
  await p.keyboard.press("z"); await p.waitForSelector("[data-rate]");
  ok(true, "se puede volver a valorar y deshacer");
  await p.click('[data-rate="Again"]'); await p.waitForFunction(() => !document.querySelector("[data-rate]"));
  eq((await stored(p)).stats.reviewsTotal, 1, "tras deshacer se puede puntuar de nuevo");
  noErrors(p);
});

test("Deshacer · la pila es de cada idioma y se niega si la tarjeta cambió (carpeta)", async () => {
  const p = await open({ picker: true });
  await connectFolder(p, { "aleman.json": JSON.stringify(await freshReviewDeck(20)) }); await countIs(p, 20);
  await study(p); await rateOnce(p, "Good");
  eq(await p.locator("#undoBtn").count(), 1, "hay «Deshacer»");
  await p.evaluate(() => { location.hash = "#fr"; }); await p.waitForTimeout(300);
  await p.evaluate(() => { location.hash = "#de"; });
  // al cambiar de idioma se conserva la pestaña (aquí, Estudiar), que no tiene el contador de palabras: se pasa a Crear para esperar a que carguen las 20
  await p.waitForFunction(() => document.getElementById("langBtn").textContent.trim() === "DE"); await p.click('.tab[data-tab="crear"]'); await countIs(p, 20);
  await study(p); eq(await p.locator("#undoBtn").count(), 0, "al cambiar de idioma y volver, la pila está vacía");
  await rateOnce(p, "Good");
  const f = JSON.parse(await folderFile(p, "aleman.json")), key = Object.keys(f.review).pop();
  f.review[key].last_review = new Date(Date.now() + 86400000).toISOString();            // otro dispositivo repasó esa tarjeta después
  await new Promise((r) => setTimeout(r, 30)); await writeFolder(p, "aleman.json", JSON.stringify(f, null, 1));
  await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await p.waitForTimeout(400);
  await p.keyboard.press("z");
  await p.waitForFunction(() => /No se puede deshacer/.test(document.getElementById("toast").textContent));
  ok(true, "si la tarjeta cambió desde entonces, se niega: «" + await txt(p.locator("#toast")) + "»");
  eq(JSON.parse(await folderFile(p, "aleman.json")).review[key].last_review, f.review[key].last_review, "y no se toca la tarjeta");
  noErrors(p);
});

// =====================================================================================================================
// DÍA DE ESTUDIO: empieza a las 4:00
// =====================================================================================================================
for (const tz of ["Europe/Madrid", "America/Los_Angeles", "Asia/Tokyo"]) {
  test("Día de estudio · vence desde las 4:00 y FSRS cuenta días de estudio (" + tz + ")", async () => {
    const mk = (now) => open({ tz, now, seed: { de: G.deck("de", 1, false) } });
    const clean = async (p) => { await p.evaluate(() => { const d = JSON.parse(localStorage.getItem("vocabulando:data:de")); d.review = {}; localStorage.setItem("vocabulando:data:de", JSON.stringify(d)); }); await p.reload(); await p.waitForSelector("#view"); };
    const card = async (p, k) => { const d = await stored(p); return d.review[d.deck[0].id + ":" + (k || "word")]; };
    { // A) una tarjeta con plazo de días toca desde las 4:00 de su día, no a la hora exacta del repaso
      const p = await mk([2026, 11, 3, 22, 0, 0]); await p.waitForSelector(".deck-list"); await clean(p); await at(p, "2026-11-03 22:00:00");
      await study(p); await rateOnce(p, "Easy"); const c = await card(p);
      eq([c.scheduled_days, c.state], [8, 2], "A: «Fácil» a las 22:00 → repaso a 8 días");
      for (const [t, esperado] of [["2026-11-10 23:00:00", false], ["2026-11-11 03:59:59", false], ["2026-11-11 04:00:00", true], ["2026-11-11 09:00:00", true]]) {
        await at(p, t); eq((await study(p)).card, esperado, "A: " + t.slice(5, 16) + (esperado ? " toca" : " no toca"));
      }
      noErrors(p);
    }
    { // B) en aprendizaje (minutos): a la hora exacta, cruzando la medianoche sin esperar a las 4:00
      const p = await mk([2026, 11, 3, 23, 50, 0]); await p.waitForSelector(".deck-list"); await clean(p); await at(p, "2026-11-03 23:50:00");
      await study(p); await rateOnce(p, "Good"); const c = await card(p);
      eq([new Date(c.due) - new Date(c.last_review), c.state], [600000, 1], "B: «Bien» en tarjeta nueva → a los 10 min exactos");
      await at(p, "2026-11-03 23:59:00"); eq((await study(p)).card, false, "B: 23:59 aún no toca");
      await at(p, "2026-11-04 00:00:30"); eq((await study(p)).card, true, "B: 00:00:30 ya toca");
    }
    { // C) los días transcurridos que usa FSRS son días de estudio (no fechas UTC)
      const p = await mk([2026, 11, 3, 22, 0, 0]); await p.waitForSelector(".deck-list"); await clean(p); await at(p, "2026-11-03 22:00:00");
      await study(p); await rateOnce(p, "Good"); await at(p, "2026-11-03 22:10:30"); await study(p); await rateOnce(p, "Good");
      let c = await card(p); eq([c.state, c.scheduled_days], [2, 2], "C: dos «Bien» → repaso a 2 días");
      await at(p, "2026-11-06 03:30:00"); ok((await study(p)).card, "C: 06/11 03:30 (día de estudio 05/11) toca");
      await p.click("#show"); const labels = await p.locator(".rate .r em").allInnerTexts();
      await p.click('[data-rate="Good"]'); await p.waitForFunction(() => !document.querySelector("[data-rate]")); c = await card(p);
      eq(c.elapsed_days, 2, "C: días transcurridos para FSRS = 2 (del 03/11 al 05/11 de estudio)");
      eq(labels[2], c.scheduled_days + " d", "C: la etiqueta de «Bien» es el plazo programado");
      await at(p, "2026-11-06 09:00:00"); ok((await study(p)).done, "C: a las 09:00 aún no toca");
      await p.click("#ahead"); await rateOnce(p, "Good"); c = await card(p);
      eq(c.elapsed_days, 1, "C: repaso de las 03:30 y de las 09:00 del mismo día natural = 1 día de estudio");
      noErrors(p);
    }
    { // D) los contadores de «hoy» usan el mismo día
      const p = await mk([2026, 11, 3, 22, 0, 0]); await p.waitForSelector(".deck-list"); await clean(p);
      await p.evaluate(() => { const d = JSON.parse(localStorage.getItem("vocabulando:data:de")); d.deck[0].createdAt = new Date(2026, 10, 3, 22, 30).getTime(); localStorage.setItem("vocabulando:data:de", JSON.stringify(d)); });
      await p.reload(); await p.waitForSelector("#view"); await at(p, "2026-11-03 22:00:00"); await study(p); await rateOnce(p, "Good");
      const hoy = async () => { await p.click('.tab[data-tab="actividad"]'); const n = (i) => p.locator(".act-card").nth(i).locator(".act-n b").first().innerText().then(Number); return [await n(0), await n(1)]; };
      eq(await hoy(), [1, 1], "D: 03/11 22:00 → hoy: 1 añadida, 1 repasada");
      await at(p, "2026-11-04 01:00:00"); eq(await hoy(), [1, 1], "D: 04/11 01:00 (aún día de estudio 03/11)");
      await at(p, "2026-11-04 04:00:00"); eq(await hoy(), [0, 0], "D: 04/11 04:00 (día nuevo) → 0 y 0");
    }
  });
}
test("Día de estudio · cambio de hora de primavera (Madrid)", async () => {
  const p = await open({ now: [2026, 3, 25, 22, 0, 0], seed: { de: G.deck("de", 1, false) } });
  await p.waitForSelector(".deck-list");
  await p.evaluate(() => { const d = JSON.parse(localStorage.getItem("vocabulando:data:de")); d.review = {}; localStorage.setItem("vocabulando:data:de", JSON.stringify(d)); }); await p.reload(); await p.waitForSelector("#view");
  await at(p, "2026-03-25 22:00:00"); await study(p); await rateOnce(p, "Easy");
  for (const [t, esperado] of [["2026-04-02 03:59:00", false], ["2026-04-02 04:00:00", true]]) { await at(p, t); eq((await study(p)).card, esperado, t.slice(5, 16) + (esperado ? " toca" : " no toca")); }
  noErrors(p);
});

// =====================================================================================================================
// TARJETA INVERSA
// =====================================================================================================================
test("Inversa · del idioma al español, con su propio contador y sin dejar restos al borrar", async () => {
  const p = await open({ prefs: { "vocabulando:rev": "1" }, seed: { de: await freshReviewDeck(30) } });
  await p.waitForSelector(".deck-list"); await study(p);
  eq(await p.locator(".seg-btn").allInnerTexts(), ["Palabras", "Frases", "Inversa"], "aparece la pestaña «Inversa»");
  await p.click('.seg-btn[data-mode="rev"]');
  eq(await txt(p.locator(".k-front")), "der Wort0", "el anverso es la palabra del idioma");
  ok(/de\s*→\s*es/i.test(await txt(p.locator(".k-tag"))), "la etiqueta dice idioma → es (" + await txt(p.locator(".k-tag")) + ")");
  await p.click("#show"); eq(await txt(p.locator(".k-back")), "la palabra 0", "el reverso es la palabra en español");
  await p.click('[data-rate="Good"]'); await p.waitForFunction(() => !document.querySelector("[data-rate]"));
  const d = await stored(p); eq(Object.keys(d.review), ["id000000:rev"], "se guarda como tarjeta «inversa» de esa palabra");
  eq(Object.keys(d.stats.newByDay).map((k) => k.split(":")[1]), ["rev"], "el contador de nuevas es el del modo inversa");
  await p.click('.seg-btn[data-mode="word"]'); eq(await txt(p.locator(".stats")), "0 por repasar 20 nuevas hoy 10 en espera ↶ Deshacer", "el modo Palabras no se ve afectado");
  await p.click('.tab[data-tab="mazo"]'); await p.click('[data-del="id000000"]'); await p.click("#confirmYes"); await p.waitForFunction(() => document.getElementById("deckCount").textContent === "29 palabras");
  eq(Object.keys((await stored(p)).review).filter((k) => k.startsWith("id000000")), [], "al borrar la palabra desaparece también su tarjeta inversa");
  await ajustes(p); await p.click("#revSw"); await study(p);
  eq(await p.locator(".seg-btn").allInnerTexts(), ["Palabras", "Frases"], "al apagarla desaparece la pestaña");
  noErrors(p);
});

// =====================================================================================================================
// PRONUNCIACIÓN
// =====================================================================================================================
test("Pronunciación · solo voces con acento europeo: portugués de Portugal, inglés británico, francés de Francia…", async () => {
  // [idioma, voces del dispositivo, la que debe sonar (o null: sin voz europea, sin botones)]
  const casos = [
    ["pt", ["pt-BR"], null], ["pt", ["pt-BR", "pt-PT"], "voz pt-PT"], ["pt", ["pt-PT", "pt-BR"], "voz pt-PT"], ["pt", ["pt_PT"], "voz pt_PT"], ["pt", ["pt"], null],
    ["pt", ["pt-PT-x-lusitano"], "voz pt-PT-x-lusitano"], ["pt", ["pt-BR-x-paulista"], null],
    ["fr", ["fr-CA"], null], ["fr", ["fr-CA", "fr-FR"], "voz fr-FR"], ["fr", ["fr-CA", "fr-BE", "fr-FR"], "voz fr-FR"], ["fr", ["fr-CA", "fr-BE"], "voz fr-BE"], ["fr", ["fr"], "voz fr"],
    ["en", ["en-US"], null], ["en", ["en-US", "en-GB"], "voz en-GB"], ["en", ["en-AU", "en-IE"], "voz en-IE"], ["en", ["en-US", "en-AU", "en-IN"], null],
    ["de", ["de-AT"], "voz de-AT"], ["de", ["de-AT", "de-DE"], "voz de-DE"], ["it", ["it-IT"], "voz it-IT"], ["ca", ["ca-ES"], "voz ca-ES"], ["pl", ["pl-PL"], "voz pl-PL"], ["el", ["el-GR"], "voz el-GR"]];
  for (const [code, voces, quiero] of casos) {
    const p = await open({ lang: code, speech: voces, seed: { [code]: bucket(code, [{ esWord: "la casa", deWord: "x" + code }]) } }); await mazo(p);
    const on = await p.evaluate(() => document.body.classList.contains("tts-on"));
    let suena = null;
    if (on) { await p.locator("li.row .say").first().click(); const s = await p.evaluate(() => window.__spoken); suena = s.length ? s[s.length - 1].voz : null; }
    ok(on === (quiero !== null) && suena === quiero, code + " con " + JSON.stringify(voces) + ": " + (suena || (on ? "(no habló)" : "sin botones")) + (quiero ? "" : " (esperado: sin botones)"));
    noErrors(p);
  }
});

test("Pronunciación · entre dos voces europeas con el mismo acento, la instalada en el sistema (no la de red)", async () => {
  const red = { lang: "fr-FR", name: "Google français", localService: false }, sis = { lang: "fr-FR", name: "Microsoft Hortense", localService: true };
  for (const voces of [[red, sis], [sis, red]]) {
    const p = await open({ lang: "fr", speech: voces, seed: { fr: bucket("fr", [{ esWord: "la casa", deWord: "la maison" }]) } }); await mazo(p);
    await p.locator("li.row .say").first().click();
    eq((await p.evaluate(() => window.__spoken)).map((s) => s.voz), ["Microsoft Hortense"], "con la de red " + (voces[0] === red ? "primero" : "después") + " en la lista, suena la del sistema");
    noErrors(p);
  }
});

test("Pronunciación · sin voz europea se puede permitir cualquier otra; Actividad dice qué voz usa cada idioma y qué falta", async () => {
  const voces = ["fr-FR", "pt-BR", "en-US", "de-DE"];
  const p = await open({ lang: "pt", speech: voces, seed: { pt: bucket("pt", [{ esWord: "la casa", deWord: "a casa", esSent: "La casa es grande", deSent: "A casa é grande" }]) }, prefs: { "vocabulando:dict": "1" } });
  await mazo(p); eq(await p.evaluate(() => document.body.classList.contains("tts-on")), false, "con solo una voz de Brasil, el portugués no ofrece audio");
  await study(p); eq(await p.locator(".seg-btn").allInnerTexts(), ["Palabras", "Frases"], "ni el dictado, aunque esté activado");
  await ajustes(p); ok(/no hay botones de pronunciación/.test(await txt(p.locator("#studySet"))), "los ajustes de Estudiar explican por qué no hay botones");
  await p.click('.tab[data-tab="actividad"]');
  const fila = (n) => ipaTxt(p.locator(".voice-list li", { hasText: n }));
  const portugues = await fila("Portugués");
  ok(/✗/.test(portugues) && /sin voz europea/.test(portugues) && /solo hay: pt-BR/.test(portugues), "Actividad: portugués «" + portugues + "»");
  ok(/✓/.test(await fila("Francés")) && /voz fr-FR/.test(await fila("Francés")), "francés: «" + await fila("Francés") + "»");
  ok(/solo hay: en-US/.test(await fila("Inglés")), "inglés: «" + await fila("Inglés") + "»");
  ok(/sin voz europea/.test(await fila("Italiano")) && !/solo hay/.test(await fila("Italiano")), "italiano: sin ninguna voz");
  ok(/Agregar voces/.test(await txt(p.locator(".panel", { hasText: "Voces" }).first())) && /Mac: Ajustes del Sistema › Accesibilidad › Contenido leído/.test(await txt(p.locator(".panel", { hasText: "Voces" }).first())), "Actividad explica cómo instalar una voz");
  eq(await p.locator("#anyVoiceSw").getAttribute("aria-checked"), "false", "el interruptor «usar la que haya» viene apagado");
  await p.click("#anyVoiceSw");
  ok(/⚠/.test(await fila("Portugués")) && /no es europea/.test(await fila("Portugués")), "al permitirlo, el portugués usa la de Brasil y lo dice: «" + await fila("Portugués") + "»");
  eq(await p.evaluate(() => [localStorage.getItem("idiomas:anyVoice"), document.body.classList.contains("tts-on")]), ["1", true], "se guarda (con el mismo nombre que podrá leer Conjugario) y vuelven los botones");
  await mazo(p); await p.locator("li.row .say").first().click();
  eq((await p.evaluate(() => window.__spoken)).map((s) => s.voz), ["voz pt-BR"], "y suena la voz que haya");
  await p.reload(); await p.waitForSelector("#view"); await p.waitForFunction(() => document.body.classList.contains("tts-on"));
  ok(true, "tras recargar sigue permitido");
  noErrors(p);
});

test("Pronunciación · botones, atajo P, audio automático y limpieza del texto", async () => {
  const p = await open({ speech: ["de-DE", "en-US"], seed: { de: await freshReviewDeck(12) } });
  await p.waitForSelector(".deck-list");
  ok(await p.evaluate(() => document.body.classList.contains("tts-on")), "hay voz para el alemán: se muestran los botones");
  ok(await p.locator("li.row").first().locator(".say").isVisible(), "cada fila del mazo tiene su botón de escuchar");
  await p.locator("li.row").first().locator(".say").click();
  let sp = await p.evaluate(() => window.__spoken); eq([sp[0].text, sp[0].lang, sp[0].voz], ["das Wort11", "de-DE", "voz de-DE"], "pronuncia la palabra del idioma de la fila");
  await study(p);
  eq(await p.locator(".karte .say").count(), 0, "antes de mostrar la respuesta no hay audio (no revelarla)");
  await p.keyboard.press("p"); eq((await p.evaluate(() => window.__spoken)).length, 1, "y el atajo P tampoco habla antes de mostrarla");
  await p.click("#show"); ok(await p.locator(".karte .say").isVisible(), "tras mostrarla aparece el botón");
  await p.click(".karte .say"); sp = await p.evaluate(() => window.__spoken); eq(sp[1].text, "der Wort0", "pronuncia la respuesta");
  await p.keyboard.press("p"); eq((await p.evaluate(() => window.__spoken)).length, 3, "el atajo P también");
  await ajustes(p); await p.click("#autoSpeakSw");
  await study(p); await p.click("#show"); sp = await p.evaluate(() => window.__spoken);
  eq([sp.length, sp[3].text], [4, "der Wort0"], "con «Pronunciar al mostrar la respuesta» habla al mostrarla");
  // texto con alternativas y paréntesis
  await p.evaluate(() => { const d = JSON.parse(localStorage.getItem("vocabulando:data:de")); d.deck[0].deWord = "die Katze (pl. Katzen) / der Kater"; localStorage.setItem("vocabulando:data:de", JSON.stringify(d)); });
  await p.reload(); await p.waitForSelector("#view"); await mazo(p); await p.locator("li.row").last().locator(".say").click();
  eq((await p.evaluate(() => window.__spoken)).pop().text, "die Katze, der Kater", "quita los paréntesis y separa las alternativas");
  noErrors(p);
});

test("Pronunciación · sin voz para el idioma no se ofrece nada", async () => {
  const p = await open({ speech: ["de-DE"], lang: "pl", seed: { pl: G.deck("pl", 5, false) } });
  await p.waitForSelector(".deck-list");
  ok(!(await p.evaluate(() => document.body.classList.contains("tts-on"))), "no hay voz para el polaco: sin botones");
  eq(await p.locator("li.row").first().locator(".say").isVisible(), false, "las filas no muestran el botón");
  await ajustes(p); // los interruptores de audio están en los ajustes de Estudiar; las voces, en Actividad
  eq(await p.locator("#autoSpeakSw").count(), 0, "no hay interruptor de audio automático");
  ok((await txt(p.locator("#studySet"))).includes("no tiene una voz"), "se explica por qué");
  await p.click('.tab[data-tab="actividad"]');
  ok(/sin voz europea/.test(await ipaTxt(p.locator(".voice-list li", { hasText: "Polaco" }))), "y Actividad lo confirma en la lista de voces");
  noErrors(p);
});

test("Pronunciación · con la voz inversa también se oye antes de mostrar la respuesta", async () => {
  const p = await open({ speech: ["de-DE"], prefs: { "vocabulando:rev": "1" }, seed: { de: await freshReviewDeck(5) } });
  await p.waitForSelector(".deck-list"); await study(p); await p.click('.seg-btn[data-mode="rev"]');
  ok(await p.locator(".karte .say").isVisible(), "en «Inversa» el botón está desde el principio (oyes la palabra y tienes que traducirla)");
  await p.keyboard.press("p"); eq((await p.evaluate(() => window.__spoken))[0].text, "der Wort0", "y P la pronuncia");
  noErrors(p);
});

// =====================================================================================================================
// IMPORTAR
// =====================================================================================================================
async function importFile(p, name, obj) {
  await p.click('.tab[data-tab="actividad"]');
  const [ch] = await Promise.all([p.waitForEvent("filechooser"), p.click("#impBtn")]);
  await ch.setFiles({ name, mimeType: "application/json", buffer: Buffer.from(typeof obj === "string" ? obj : JSON.stringify(obj)) });
}
test("Importar JSON · fusiona: gana el repaso más reciente y se suman estadísticas y registro", async () => {
  const mkDeck = () => ["A", "B", "C"].map((x, i) => ({ id: "w" + x, esWord: "es " + x, deWord: "de " + x, esSent: "", deSent: "", createdAt: 1000 + i }));
  const local = { app: "vocabulando", version: 2, lang: "de", deck: mkDeck(), review: { "wA:word": G.card(4, 4, "2026-02-27T12:00:00.000Z"), "wB:word": G.card(4, 7, "2026-03-02T12:00:00.000Z") }, stats: { reviewsTotal: 11, byDay: { "2026-02-27": 4 } }, log: [[1772193600, "wA:word", 3, 2]] };
  const incoming = { app: "vocabulando", version: 2, lang: "de", deck: [...mkDeck(), { id: "wD", esWord: "es D", deWord: "de D", esSent: "", deSent: "", createdAt: 5000 }],
    review: { "wA:word": G.card(5, 6, "2026-03-01T12:00:00.000Z"), "wB:word": G.card(2, 2, "2026-02-20T12:00:00.000Z"), "wD:word": G.card(5, 1, "2026-03-01T13:00:00.000Z") },
    stats: { reviewsTotal: 50, byDay: { "2026-03-01": 5, "2026-02-27": 2 } }, log: [[1772193600, "wA:word", 3, 2], [1772366400, "wA:word", 3, 2]] };
  const p = await open({ seed: { de: local } }); await p.waitForSelector(".deck-list");
  await importFile(p, "copia.json", incoming); await p.waitForFunction(() => /añadida/.test(document.getElementById("toast").textContent));
  eq(await txt(p.locator("#toast")), "1 añadida · 1 repaso actualizado", "mensaje: 1 palabra nueva y 1 repaso actualizado");
  const d = await stored(p);
  eq(d.deck.map((e) => e.id), ["wA", "wB", "wC", "wD"], "la palabra nueva se añade y las que había no se duplican");
  eq([d.review["wA:word"].reps, d.review["wB:word"].reps, d.review["wD:word"].reps], [6, 7, 1], "en cada tarjeta se queda el repaso más reciente (A importada, B local) y se añade la nueva");
  eq([d.stats.reviewsTotal, d.stats.byDay], [50, { "2026-02-27": 4, "2026-03-01": 5 }], "estadísticas: el máximo de cada una");
  eq(d.log.length, 2, "el registro se une sin duplicar");
  await importFile(p, "copia.json", incoming); await p.waitForFunction(() => /No hay nada nuevo/.test(document.getElementById("toast").textContent));
  ok(true, "importar otra vez lo mismo no cambia nada: «" + await txt(p.locator("#toast")) + "»");
  noErrors(p);
});

test("Importar JSON · una palabra con otro id pero la misma pareja se considera repetida", async () => {
  const p = await open({ seed: { de: await freshReviewDeck(3) } }); await p.waitForSelector(".deck-list");
  await importFile(p, "otra.json", { app: "vocabulando", version: 2, lang: "de", deck: [{ id: "otro-id", esWord: "la palabra 0", deWord: "der Wort0", createdAt: 1 }, { id: "nuevo", esWord: "la nueva", deWord: "die Neue", createdAt: 2 }], review: {} });
  await p.waitForFunction(() => /añadida/.test(document.getElementById("toast").textContent));
  eq(await txt(p.locator("#toast")), "1 añadida · 1 ya estaba", "se añade solo la nueva");
  eq((await stored(p)).deck.length, 4, "4 palabras");
  noErrors(p);
});

test("Importar lista · texto pegado con varios separadores, cabecera, comillas y repetidas", async () => {
  const p = await open({ seed: { de: await freshReviewDeck(3) } }); await p.waitForSelector(".deck-list");
  await p.click('.tab[data-tab="actividad"]'); await p.click("#impListBtn");
  await p.fill("#listText", [
    "palabra_es;palabra_de;frase_es;frase_de;genero;genero_es",
    "el gato ; die Katze ; El gato duerme. ; Die Katze schläft.",
    '"la casa; grande" ; das Haus',
    "la puerta ; die Tür",
    "la puerta ; die Tür",
    "la palabra 0 ; der Wort0",
    "solo español ;",
    "el perro ; der Hund ; Una frase sin pareja",
  ].join("\n"));
  await p.click("#listCheck");
  eq(await txt(p.locator(".list-prev p")), "4 palabras nuevas · 2 repetidas (se omiten) · 1 línea sin las dos palabras (se omiten)", "vista previa con los recuentos");
  await p.click("#listAdd"); await p.waitForFunction(() => /palabras añadidas/.test(document.getElementById("toast").textContent));
  const d = (await stored(p)).deck.slice(3);
  eq(d.map((e) => [e.esWord, e.deWord]), [["el gato", "die Katze"], ["la casa; grande", "das Haus"], ["la puerta", "die Tür"], ["el perro", "der Hund"]], "se añaden en orden y respetando las comillas");
  eq([d[0].esSent, d[0].deSent, d[3].esSent, d[3].deSent], ["El gato duerme", "Die Katze schläft", "", ""], "la frase solo entra si traen las dos versiones (y sin el punto final)");
  ok(d.every((e, i) => i === 0 || e.createdAt > d[i - 1].createdAt) && new Set((await stored(p)).deck.map((e) => e.id)).size === 7, "orden de creación creciente e ids distintos");
  // tabulador y barra
  await p.click("#impListBtn"); await p.fill("#listText", "uno\tein\ndos\tzwei"); await p.click("#listCheck");
  ok((await txt(p.locator(".list-prev p"))).startsWith("2 palabras nuevas"), "separado por tabuladores");
  await p.fill("#listText", "tres | drei\ncuatro | vier\n"); await p.click("#listCheck");
  ok((await txt(p.locator(".list-prev p"))).startsWith("2 palabras nuevas"), "separado por barras");
  await p.fill("#listText", "el gato ; die Katze"); await p.click("#listCheck");
  ok((await txt(p.locator(".list-prev p"))).startsWith("0 palabras nuevas"), "lo ya añadido sale como repetido");
  noErrors(p);
});

test("Importar lista · desde un archivo CSV exportado por la propia app", async () => {
  const p = await open({ seed: { de: await freshReviewDeck(4) } }); await p.waitForSelector(".deck-list");
  await p.click('.tab[data-tab="actividad"]');
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#expCsv")]);
  const csv = fs.readFileSync(await dl.path(), "utf8");
  ok(csv.includes("palabra_es;palabra_de"), "el CSV exportado tiene su cabecera");
  await p.evaluate(async () => { const d = JSON.parse(localStorage.getItem("vocabulando:data:de")); d.deck = d.deck.slice(0, 1); localStorage.setItem("vocabulando:data:de", JSON.stringify(d)); });
  await p.reload(); await p.waitForSelector("#view"); await p.click('.tab[data-tab="actividad"]'); await p.click("#impListBtn");
  const [ch] = await Promise.all([p.waitForEvent("filechooser"), p.click("#listFile")]);
  await ch.setFiles({ name: "mazo.csv", mimeType: "text/csv", buffer: Buffer.from(csv) });
  await p.waitForSelector(".list-prev p");
  eq(await txt(p.locator(".list-prev p")), "3 palabras nuevas · 1 repetida (se omiten)", "reconoce la cabecera, el separador y la palabra que ya estaba");
  await p.click("#listAdd"); await p.waitForFunction(() => /añadidas/.test(document.getElementById("toast").textContent));
  eq((await stored(p)).deck.length, 4, "el mazo vuelve a tener las 4 palabras");
  noErrors(p);
});

test("Exportar JSON · lleva el registro y se puede importar en un mazo vacío", async () => {
  const p = await open({ seed: { de: await freshReviewDeck(5) } }); await p.waitForSelector(".deck-list");
  await study(p); await rateOnce(p, "Good"); await rateOnce(p, "Easy");
  await p.click('.tab[data-tab="actividad"]');
  const [dl] = await Promise.all([p.waitForEvent("download"), p.click("#expJson")]);
  const exp = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
  eq([exp.deck.length, Object.keys(exp.review).length, exp.log.length, exp.stats.reviewsTotal], [5, 2, 2, 2], "la copia incluye palabras, tarjetas, registro y estadísticas");
  const q = await open({ seed: { de: { app: "vocabulando", version: 2, lang: "de", deck: [], review: {}, stats: { reviewsTotal: 0, byDay: {} } } } });
  await importFile(q, "copia.json", exp); await q.waitForFunction(() => /añadida/.test(document.getElementById("toast").textContent));
  const d = await stored(q); eq([d.deck.length, Object.keys(d.review).length, d.log.length, d.stats.reviewsTotal], [5, 2, 2, 2], "importada en un mazo vacío queda igual");
  noErrors(p); noErrors(q);
});

// =====================================================================================================================
// DATOS Y ESTADÍSTICAS
// =====================================================================================================================
const patchLS = async (p, fn) => { await p.evaluate((src) => { const d = JSON.parse(localStorage.getItem("vocabulando:data:de")); (new Function("d", src))(d); localStorage.setItem("vocabulando:data:de", JSON.stringify(d)); }, fn); await p.reload(); await p.waitForSelector("#view"); };

test("Datos · el total de repasos nunca baja de lo que consta en las tarjetas", async () => {
  const g = G.deck("de", 3, false); g.review = { "id000000:word": G.card(3, 5), "id000001:word": G.card(3, 4), "id000002:word": G.card(3, 3) }; g.stats = { reviewsTotal: 0, byDay: {} };
  const p = await open({ seed: { de: g } }); await p.waitForSelector(".deck-list"); await p.click('.tab[data-tab="actividad"]');
  eq(await p.locator(".act-card").nth(1).locator(".act-n b").nth(1).innerText(), "12", "datos con 12 repasos en las tarjetas y total 0 muestran 12");
  noErrors(p);
});

test("Datos · el registro anota cada repaso", async () => {
  const p = await open({ seed: { de: await freshReviewDeck(5) } }); await p.waitForSelector(".deck-list");
  await study(p); await rateOnce(p, "Good"); await rateOnce(p, "Easy");
  const d = await stored(p);
  eq(d.log.map((r) => [r[1], r[2], r[3]]), [["id000000:word", 3, 0], ["id000001:word", 4, 0]], "tarjeta, nota (1-4) y estado anterior (0 = nueva)");
  ok(Math.abs(d.log[0][0] - Date.now() / 1000) < 60, "con la hora en segundos");
  noErrors(p);
});

test("Actividad · retención, último repaso y previsión de los próximos 7 días", async () => {
  const now = Date.UTC(2026, 10, 3, 9, 0, 0) / 1000, D = 86400;
  const g = G.deck("de", 5, false);
  g.review = { "id000000:word": { ...G.card(1, 4), due: "2026-11-03T08:00:00.000Z" }, "id000001:word": { ...G.card(1, 4), due: "2026-10-20T08:00:00.000Z" },
    "id000002:word": { ...G.card(1, 4), due: "2026-11-04T10:00:00.000Z" }, "id000003:word": { ...G.card(1, 4), due: "2026-11-06T10:00:00.000Z" } };
  g.stats = { reviewsTotal: 30, byDay: { "2026-11-03": 2, "2026-11-02": 1, "2026-11-01": 4, "2026-10-30": 1 } };
  g.log = [];
  for (let i = 0; i < 25; i++) g.log.push([now - (i + 1) * 3600 * 5, "id000000:word", i < 20 ? 3 : 1, 2]);        // 25 repasos maduros en 30 días: 20 bien
  for (let i = 0; i < 10; i++) g.log.push([now - (40 + i) * D, "id000000:word", 1, 2]);                              // más antiguos: no cuentan
  for (let i = 0; i < 5; i++) g.log.push([now - (i + 1) * 3600, "id000001:word", 1, 1]);                              // en aprendizaje: no cuentan
  const p = await open({ now: [2026, 11, 3, 10, 0, 0], seed: { de: g } }); await p.waitForSelector(".deck-list"); await p.click('.tab[data-tab="actividad"]');
  const grid = await txt(p.locator(".st-grid").nth(1));
  ok(/ÚLTIMO REPASO hoy/i.test(grid), "último repaso: hoy (" + grid + ")");
  ok(/RETENCIÓN 80 % de 25 repasos en 30 días/i.test(grid), "retención 80 % sobre los 25 repasos maduros de los últimos 30 días");
  eq(await p.locator(".fc-n").allInnerTexts(), ["2", "1", "0", "1", "0", "0", "0"], "previsión: 2 hoy (uno atrasado), 1 mañana y 1 dentro de 3 días");
  eq((await txt(p.locator(".fc-d").first())) + "/" + (await txt(p.locator(".fc-d").nth(1))), "hoy/mañ.", "con sus etiquetas");
  await patchLS(p, "d.stats.byDay = { '2026-11-02': 1, '2026-11-01': 1 }; d.log = d.log.slice(0, 3);"); await p.click('.tab[data-tab="actividad"]');
  const g2 = await txt(p.locator(".st-grid").nth(1));
  ok(/ÚLTIMO REPASO ayer/i.test(g2) && /RETENCIÓN — faltan repasos/i.test(g2), "si hoy aún no has repasado pero ayer sí, dice «ayer»; con pocos repasos no se inventa la retención");
  await patchLS(p, "d.stats.byDay = { '2026-10-30': 1 };"); await p.click('.tab[data-tab="actividad"]');
  ok(/ÚLTIMO REPASO hace 4 d/i.test(await txt(p.locator(".st-grid").nth(1))), "con un hueco, cuenta los días: «hace 4 d»");
  noErrors(p);
});

// =====================================================================================================================
// WEB: instalable y sin conexión · AYUDA
// =====================================================================================================================
test("Web · manifiesto, service worker y funcionamiento sin conexión", async () => {
  const p = await open({ seed: newDeck("de", 20, false) }); await p.waitForSelector(".deck-list");
  const href = await p.evaluate(() => { const l = document.querySelector('link[rel="manifest"]'); return l && l.href; });
  ok(!!href, "la página enlaza su manifiesto (servida como web)");
  const m = await p.evaluate(async (h) => (await fetch(h)).json(), href);
  eq([m.name, m.display, m.start_url], ["Vocabulando", "standalone", "./Vocabulando.html"], "manifiesto: nombre, modo app y página de inicio");
  for (const ic of m.icons) eq(await p.evaluate(async (u) => (await fetch(new URL(u, location.href))).status, ic.src), 200, "existe el icono " + ic.src);
  ok(await p.evaluate(() => navigator.serviceWorker.ready.then((r) => !!r.active)), "el service worker queda activo");
  await p.waitForTimeout(600);
  const urls = await p.evaluate(async () => { const out = []; for (const k of await caches.keys()) { const c = await caches.open(k); for (const r of await c.keys()) out.push(new URL(r.url).pathname); } return out; });
  ok(urls.some((u) => u.endsWith("/Vocabulando.html")) && !urls.some((u) => u.endsWith(".json")), "la copia guardada incluye la app y ningún archivo de datos");
  await stopServer();
  try {
    await p.reload(); await p.waitForSelector("#view");
    eq(await p.title(), "Vocabulando · Alemán", "con el servidor apagado, la app se abre desde la copia");
    await p.click('.tab[data-tab="crear"]'); await p.waitForSelector(".deck-list"); eq(await txt(p.locator(".deck-count")), "20 palabras", "y sus datos siguen ahí"); // tras recargar la app abre Estudiar, no Crear
  } finally { await startServer(); }
  noErrors(p);
});

test("Ayuda · explica las novedades y el aviso de iPad", async () => {
  const p = await open({ noPicker: true, seed: newDeck("de", 3, false) }); await p.waitForSelector(".deck-list");
  // El aviso ya no da consejos de instalación: dice qué pasa con los datos y ofrece cargar y guardar mazos a mano. El consejo de «Añadir a pantalla de inicio» vive en la ayuda
  const aviso = await txt(p.locator(".databar:visible").first());
  ok(aviso.includes("Este navegador no puede guardar en una carpeta") && aviso.includes("Aún no has guardado ninguna copia"), "sin carpeta (iPad/Safari) el aviso explica que los datos se quedan en el navegador y que aún no hay copia: «" + aviso + "»");
  eq(await p.locator(".databar:visible").first().locator("[data-act]").evaluateAll((e) => e.map((b) => b.dataset.act)), ["load-files", "save-all", "bar-off"], "y ofrece cargar mazos, guardar una copia y cerrar el aviso");
  await p.locator(".js-info:visible").first().click(); await p.waitForSelector(".info-body");
  const t = await txt(p.locator(".info-body"));
  for (const k of ["Palabras y frases nuevas por día", "Z para deshacer", "Pronunciación", "las 4:00", "Intro equivale a «No lo sé»", "En Safari (Mac, iPad) y en el móvil", "Añadir a pantalla de inicio", "Añadir al Dock", "importar listas"]) ok(t.includes(k), "la ayuda menciona «" + k + "»");
  noErrors(p);
});


// =====================================================================================================================
// CAMBIAR DE IDIOMA: desplegable sobre el propio botón
// =====================================================================================================================
test("Idioma · el botón despliega los 10 idiomas (con Aweruk) y se elige ahí mismo, sin pasar por la pantalla inicial", async () => {
  const p = await open({ lang: "pl", seed: { ...newDeck("pl", 30, false), ...newDeck("de", 12, false) } });
  await p.waitForSelector(".deck-list");
  eq(await p.locator("#langMenu").isHidden(), true, "cerrado al principio");
  await p.click("#langBtn");
  ok(await p.locator("#langMenu").isVisible() && (await p.locator("#langBtn").getAttribute("aria-expanded")) === "true", "al pulsar el botón se despliega el menú");
  eq(await p.locator(".lang-opt").count(), 10, "con los 10 idiomas");
  eq(await p.locator(".lang-opt").evaluateAll((e) => e.map((x) => x.dataset.lang)), ["fr", "it", "pt", "no", "ca", "pl", "en", "de", "aw", "el"], "en el orden del selector, con Aweruk entre el alemán y el griego");
  eq(await p.locator('.lang-opt[aria-selected="true"]').getAttribute("data-lang"), "pl", "el actual va marcado");
  ok(await p.evaluate(() => { const r = document.getElementById("langMenu").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth; }), "el menú cabe en la pantalla");
  await p.click('.lang-opt[data-lang="de"]'); await countIs(p, 12);
  ok(await p.evaluate(() => document.getElementById("picker").hidden), "se cambia directamente: la pantalla inicial no aparece");
  eq([await p.evaluate(() => location.hash), await txt(p.locator("#langBtn")), await p.locator("#langMenu").isHidden()], ["#de", "DE", true], "el idioma cambia, el botón lo muestra y el menú se cierra");
  noErrors(p);
});

test("Idioma · se cierra con Escape y al pulsar fuera, y se maneja con el teclado", async () => {
  const p = await open({ lang: "de", seed: newDeck("de", 12, false) }); await p.waitForSelector(".deck-list");
  await p.click("#langBtn"); await p.keyboard.press("Escape");
  eq(await p.locator("#langMenu").isHidden(), true, "Escape lo cierra");
  await p.click("#langBtn"); await p.mouse.click(5, 5);
  eq(await p.locator("#langMenu").isHidden(), true, "pulsar fuera lo cierra");
  await p.click("#langBtn");
  eq(await p.evaluate(() => document.activeElement.dataset.lang), "de", "al abrir, el foco está en el idioma actual");
  await p.keyboard.press("ArrowDown"); eq(await p.evaluate(() => document.activeElement.dataset.lang), "aw", "flecha abajo pasa al siguiente (Aweruk, que va entre el alemán y el griego)");
  await p.keyboard.press("ArrowDown"); eq(await p.evaluate(() => document.activeElement.dataset.lang), "el", "y otra vez, al griego");
  await p.keyboard.press("Enter"); await p.waitForFunction(() => location.hash === "#el");
  ok(true, "Intro lo elige: se abre el griego");
  await p.click(".brand-mark"); await p.waitForFunction(() => !document.getElementById("picker").hidden);
  ok(true, "la marca «Vocabulando.» sigue llevando a la pantalla inicial");
  noErrors(p);
});

// =====================================================================================================================
// =====================================================================================================================
// CAMBIO DE WEB: desplegable con el logo de cada app
// =====================================================================================================================
test("Cambio de web · desplegable con el logo de cada app, en la pantalla de idiomas y dentro de un idioma", async () => {
  const h = await open({ lang: "de", seed: newDeck("de", 5, false) });
  eq(await h.locator(".appwrap:visible").count(), 0, "por http no aparece: las rutas relativas entre carpetas no valdrían");
  const p = await openFile("Vocabulando/Vocabulando.html");
  await p.waitForSelector("#picker:not([hidden])");
  const chip = () => p.locator(".appchip:visible"), menu = () => p.locator(".appmenu:visible");
  eq([await chip().count(), await menu().count()], [1, 0], "en la pantalla de idiomas hay un botón y la lista está cerrada");
  eq(await chip().locator("svg.applogo").count(), 1, "el botón lleva el logo de esta web");
  await chip().click();
  ok(await menu().isVisible() && (await chip().getAttribute("aria-expanded")) === "true", "al pulsarlo se despliega");
  eq(await menu().locator(".appnm").allInnerTexts(), ["Vocabulando", "Conjugario", "Declinario", "Mundario"], "cuatro opciones, en este orden");
  eq(await menu().locator(".appopt > svg.applogo").count(), 4, "cada opción empieza por su logo");
  eq(await menu().evaluate((m) => new Set([...m.querySelectorAll(".appopt > svg.applogo path")].map((x) => x.getAttribute("d"))).size), 4, "y los cuatro logos son distintos");
  eq(await menu().evaluate((m) => [...m.querySelectorAll(".appopt")].map((o) => o.tagName + ":" + (o.getAttribute("aria-current") || o.getAttribute("href")))),
    ["SPAN:page", "A:../Conjugario/index.html", "A:../Declinario/index.html", "A:../Mundario/index.html"], "las otras tres son enlaces (sin idioma, porque no hay ninguno abierto); esta web va marcada y no es un enlace");
  eq(await p.evaluate(() => { const m = document.querySelector(".pick-btns .appmenu").getBoundingClientRect(); return [m.left >= 0, m.right <= innerWidth]; }), [true, true], "la lista cabe en la pantalla");
  await p.keyboard.press("Escape"); ok(await menu().count() === 0 && await p.evaluate(() => document.activeElement.classList.contains("appchip")), "Escape la cierra y devuelve el foco al botón");
  await chip().click(); await p.mouse.click(5, 5); eq(await menu().count(), 0, "pulsar fuera la cierra");
  await chip().click(); eq(await p.evaluate(() => document.activeElement.dataset.app), "conjugario", "al abrir, el foco está en la primera web distinta de esta");
  await p.keyboard.press("ArrowUp"); await p.keyboard.press("ArrowUp"); eq(await p.evaluate(() => document.activeElement.dataset.app), "mundario", "con el teclado, las flechas dan la vuelta (de la primera a la última)");
  await p.keyboard.press("Escape");
  // dentro de un idioma: otro botón (el de la cabecera) y el idioma viaja en el enlace
  await p.evaluate(() => { location.hash = "#it"; });
  await p.waitForSelector("#app:not([hidden])");
  eq([await chip().count(), await p.locator(".pick-btns .appchip").isVisible()], [1, false], "dentro de un idioma solo se ve el de la cabecera");
  await chip().click();
  eq(await menu().evaluate((m) => [...m.querySelectorAll(".appopt[href]")].map((a) => a.getAttribute("href"))), ["../Conjugario/index.html#it", "../Declinario/index.html#it", "../Mundario/index.html#it"], "los enlaces llevan el idioma abierto");
  // convive con el desplegable de idiomas
  await p.click("#langBtn");
  ok(await menu().count() === 0 && await p.locator("#langMenu").isVisible(), "abrir la lista de idiomas cierra la de webs");
  await chip().click(); ok(await p.locator("#langMenu").isHidden() && await menu().isVisible(), "y al revés");
  // el tema viaja con el enlace
  await p.keyboard.press("Escape"); await p.locator(".js-theme:visible").click();
  const th = await p.evaluate(() => document.body.classList.contains("theme-dark") ? "dark" : "light"); await p.evaluate(() => localStorage.removeItem("idiomas:theme"));
  await chip().click(); await p.evaluate(() => document.querySelector(".appmenu:not([hidden]) .appopt[href]").addEventListener("click", (e) => e.preventDefault()));
  await p.click(".appmenu:not([hidden]) .appopt[href]");
  eq(await p.evaluate(() => localStorage.getItem("idiomas:theme")), th, "al pulsar un enlace, la otra web se abre con el tema que tienes aquí (" + th + ")");
  // la ayuda lo explica solo cuando el botón existe
  await p.locator(".js-info:visible").first().click(); await p.waitForSelector(".info-body");
  ok(/Conjugario \([^)]*\), a Declinario \([^)]*\) o a Mundario \([^)]*\)/.test(await txt(p.locator("#infoOverlay"))), "la ayuda explica el botón del logo y nombra las otras tres webs");
  noErrors(p); noErrors(h);
});

test("Cambio de web · en el móvil la pantalla de idiomas y la cabecera no desbordan", async () => {
  for (const vp of [{ width: 390, height: 780 }, { width: 360, height: 700 }, { width: 320, height: 700 }]) {
    for (const hash of ["", "#el"]) {
      const p = await openFile("Vocabulando/Vocabulando.html" + hash, { viewport: vp });
      await p.waitForTimeout(250);
      await p.locator(".appchip:visible").click();
      eq(await p.evaluate(() => { const m = document.querySelector(".appmenu:not([hidden])").getBoundingClientRect(); return [m.left >= 0, m.right <= innerWidth, document.documentElement.scrollWidth <= innerWidth + 1]; }), [true, true, true],
        "a " + vp.width + " px " + (hash ? "dentro de un idioma" : "en la pantalla de idiomas") + ": la lista cabe y la página no se ensancha");
      noErrors(p);
    }
  }
});



// =====================================================================================================================
// IMPORTAR UNA ENTRADA A OTRO IDIOMA: el «+» de Mazo y de la tarjeta de Estudiar
// =====================================================================================================================
// servicios simulados: wik = { «título»: contenido de la página del Wikcionario }, mm = { «frase»: traducción }; cuenta las consultas de cada uno
async function mockNet(page, o = {}) {
  page.net = { wik: 0, mm: 0 };
  await page.route(/es\.wiktionary\.org\/w\/api\.php/, (r) => { page.net.wik++; r.fulfill({ contentType: "application/json", body: JSON.stringify({ query: { pages: Object.entries(o.wik || {}).map(([title, content]) => ({ title, revisions: [{ slots: { main: { content } } }] })) } }) }); });
  await page.route(/api\.mymemory\.translated\.net/, (r) => { page.net.mm++; const q = new URL(r.request().url()).searchParams.get("q"), tr = (o.mm || {})[q]; r.fulfill({ contentType: "application/json", body: JSON.stringify({ matches: tr ? [{ segment: q, translation: tr, match: 1 }] : [] }) }); });
}
const wikEstacion = "== {{lengua|es}} ==\n=== {{sustantivo femenino|es}} ===\n{{trad-arriba|lugar de llegada de los trenes}}\n* {{t+|fr|t1=gare}}\n* {{t+|fr|t1=station}}\n* {{t+|it|t1=stazione}}\n* {{t+|pt|t1=estação}}\n* {{t+|pt|t1=paragem}}\n{{trad-abajo}}\n";
const impSeed = () => {   // «la estación» y «la calle» son las más antiguas: en Mazo salen al final de la lista, que así se puede desplazar
  const de = [{ esWord: "la estación", deWord: "der Bahnhof", esSent: "La estación está cerca", deSent: "Der Bahnhof ist nah", esGender: "f" }, { esWord: "la calle", deWord: "die Straße" }];
  for (let i = 0; i < 30; i++) de.push({ esWord: "palabra " + i, deWord: "Wort" + i });
  return { de: bucket("de", de), fr: bucket("fr", [{ esWord: "la calle", deWord: "la rue" }]), it: bucket("it", [{ esWord: "manzana", deWord: "la mela" }]) };
};
const imp = (p, id) => p.locator('li.row[data-id="' + id + '"] [data-imp]');
const opciones = (p) => p.locator("#impMenu .imp-opt").evaluateAll((l) => l.map((b) => b.dataset.impto));

test("Importar · el «+» sale en Mazo y en Estudiar, a la izquierda de los botones fijos, y solo si queda algún idioma sin la palabra", async () => {
  const p = await open({ seed: impSeed() }); await mazo(p);
  eq(await p.locator("li.row [data-imp]").count(), await p.locator("li.row").count(), "todas las filas llevan el «+» (ninguna palabra está ya en los 8 idiomas de destino)");
  const orden = await p.locator("li.row").evaluateAll((rs) => rs.slice(0, 3).map((x) => [...x.querySelectorAll(".row-meta > *")].map((e) => e.dataset.imp !== undefined ? "importar" : e.dataset.say !== undefined ? "escuchar" : e.dataset.pause !== undefined ? "pausar" : e.dataset.edit !== undefined ? "editar" : e.dataset.del !== undefined ? "eliminar" : "otro")));
  ok(orden.every((o) => o.includes("importar") && o.indexOf("importar") < o.indexOf("escuchar") && o.indexOf("importar") < o.indexOf("pausar") && o.indexOf("pausar") < o.indexOf("editar") && o.indexOf("editar") < o.indexOf("eliminar")), "va antes de escuchar, pausar, editar y eliminar: " + JSON.stringify(orden[0]));
  eq([await p.locator('li.row [data-imp]').first().getAttribute("aria-label"), await p.locator('li.row [data-imp]').first().getAttribute("aria-haspopup")], ["Añadir a otro idioma", "menu"], "con su nombre accesible");
  // una palabra que ya está en los otros 8 idiomas no lleva «+» (Aweruk no cuenta: su mazo es de solo lectura y no recibe entradas)
  const todos = {}; for (const c of ["de", "fr", "it", "pt", "no", "ca", "pl", "en", "el"]) todos[c] = bucket(c, [{ esWord: "el libro", deWord: "x" + c }, { esWord: "la mesa", deWord: "y" + c }].slice(0, c === "el" ? 1 : 2));
  const q = await open({ seed: todos }); await mazo(q);
  eq(await q.locator("li.row").evaluateAll((rs) => rs.map((x) => [x.querySelector(".row-es").innerText, !!x.querySelector("[data-imp]")])), [["la mesa", true], ["el libro", false]], "«el libro» está en los 8 idiomas: sin «+»; «la mesa» falta en griego: con «+»");
  await study(q); const lado = await q.locator(".k-tools > *").evaluateAll((l) => l.map((e) => e.className.split(" ")[0]));
  ok(lado.includes("k-pause") && (lado.includes("k-imp") ? lado.indexOf("k-imp") < lado.indexOf("k-pause") : true), "en la tarjeta de Estudiar, el «+» (si sale) va antes de pausar: " + JSON.stringify(lado));
  const r = await open({ seed: impSeed() }); await study(r);
  const k = await r.locator(".k-tools > *").evaluateAll((l) => l.map((e) => e.className.split(" ")[0]));
  ok(k.includes("k-imp") && k.indexOf("k-imp") < k.indexOf("k-pause"), "con palabra sin repetir en los demás idiomas sale: " + JSON.stringify(k));
  noErrors(p); noErrors(q); noErrors(r);
});

test("Importar · el menú ofrece solo los idiomas donde no está, se cierra con Escape o al pulsar fuera y se maneja con el teclado", async () => {
  const p = await open({ seed: impSeed() }); await mazo(p);
  await imp(p, "x1").click();   // «la calle»: ya está en francés (y es el idioma actual: alemán)
  ok(await p.locator("#impMenu").isVisible() && (await imp(p, "x1").getAttribute("aria-expanded")) === "true", "al pulsar el «+» se despliega el menú");
  eq(await opciones(p), ["it", "pt", "no", "ca", "pl", "en", "el"], "sin alemán (el actual), ni francés (ya la tiene), ni Aweruk (mazo de solo lectura)");
  ok(/Añadir «la calle» a…/.test(await txt(p.locator(".imp-title"))) && await p.locator("#impMenu .flag").count() === 7, "titula con la palabra y cada idioma lleva su bandera");
  eq(await p.evaluate(() => document.activeElement.dataset.impto), "it", "el foco está en la primera opción");
  await p.keyboard.press("ArrowDown"); await p.keyboard.press("End"); eq(await p.evaluate(() => document.activeElement.dataset.impto), "el", "las flechas y Fin recorren la lista");
  await p.keyboard.press("Home"); eq(await p.evaluate(() => document.activeElement.dataset.impto), "it", "Inicio vuelve a la primera");
  await p.keyboard.press("Escape"); ok(await p.locator("#impMenu").count() === 0 && await p.evaluate(() => document.activeElement.hasAttribute("data-imp")), "Escape lo cierra y devuelve el foco al «+»");
  await imp(p, "x1").click(); await p.mouse.click(5, 5); eq(await p.locator("#impMenu").count(), 0, "pulsar fuera lo cierra");
  await imp(p, "x1").click(); await imp(p, "x1").click(); eq(await p.locator("#impMenu").count(), 0, "pulsar otra vez el «+» lo cierra");
  await imp(p, "x0").click(); eq((await opciones(p)).length, 8, "«la estación» no está en ningún otro idioma: salen los 8");
  await imp(p, "x1").click(); ok(await p.locator("#impMenu").count() === 1 && /la calle/.test(await txt(p.locator(".imp-title"))), "abrir el de otra fila cambia de menú (no quedan dos)");
  await p.waitForTimeout(320); await p.evaluate(() => window.scrollBy(0, 40)); await p.waitForTimeout(80); eq(await p.locator("#impMenu").count(), 0, "al desplazar la página se cierra (va fijo en la pantalla)");
  noErrors(p);
});

test("Importar · desde Mazo: Crear del otro idioma sale rellena y sin guardar, con las propuestas, y al guardar se vuelve a la misma lista", async () => {
  const p = await open({ seed: impSeed() });
  await mockNet(p, { wik: { "estación": wikEstacion }, mm: { "La estación está cerca": "A estação está perto" } });
  await mazo(p); await p.fill("#deckQ", "a"); await p.waitForTimeout(300);
  const n0 = await p.locator("li.row").count(); await p.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await imp(p, "x0").click(); await p.waitForTimeout(300); const y0 = await p.evaluate(() => Math.round(window.scrollY));
  ok(y0 > 200, "la lista se ha desplazado hasta la entrada (" + y0 + " px): así se puede comprobar que se vuelve al mismo punto");
  await p.click('#impMenu .imp-opt[data-impto="pt"]');
  await p.waitForFunction(() => location.hash === "#pt" && document.getElementById("esWord"));
  eq(await txt(p.locator(".panel-title").first()), "Importar entrada", "se abre Crear en portugués, como «Importar entrada»");
  ok(/Importando desde Alemán/.test(await txt(p.locator("#impBar"))) && /la estación/.test(await txt(p.locator("#impBar"))) && /der Bahnhof/.test(await txt(p.locator("#impBar"))), "con un aviso de dónde viene: «" + await txt(p.locator("#impBar")) + "»");
  eq([await p.inputValue("#esWord"), await p.inputValue("#esSent")], ["la estación", "La estación está cerca"], "la palabra y la frase en español, ya puestas");
  await p.waitForFunction(() => document.getElementById("deWord").value !== "", null, { timeout: 8000 });
  eq(await p.inputValue("#deWord"), "estação", "la palabra en portugués es la primera traducción del Wikcionario");
  await p.waitForFunction(() => document.getElementById("deSent").value !== "", null, { timeout: 8000 });
  eq(await p.inputValue("#deSent"), "A estação está perto", "y la frase, la traducción automática de MyMemory");
  ok(await p.locator(".sugg-chip.on").count() === 1 && await p.locator(".sugg-chip").count() === 2, "las demás traducciones siguen a mano para cambiarla (estação marcada, paragem)");
  ok(/emenin|f/i.test(await p.locator("#gtrigEs").getAttribute("title")), "el género en español viaja también: «" + await p.locator("#gtrigEs").getAttribute("title") + "»");
  eq(await stored(p, "pt"), null, "todavía no se ha guardado nada en portugués");
  ok(/Guardar y volver a Alemán/.test(await txt(p.locator("#save"))) && /Cancelar y volver a Alemán/.test(await txt(p.locator("#impCancel"))), "los botones dicen adónde se vuelve");
  await p.click(".sugg-chip:not(.on)"); eq(await p.inputValue("#deWord"), "paragem", "se puede cambiar por otra propuesta");
  await p.fill("#deWord", "a estação"); await p.click("#save");
  await p.waitForFunction(() => location.hash === "#de" && document.getElementById("deckBody"));
  const pt = (await stored(p, "pt")).deck; eq(pt.length, 1, "se guarda en portugués");
  const e = pt[0]; eq([e.esWord, e.deWord, e.esSent, e.deSent, e.esGender], ["la estación", "a estação", "La estación está cerca", "A estação está perto", "f"], "con todos sus campos (y el género en español)");
  ok(/Guardada en Portugués/.test(await txt(p.locator("#toast"))) && /de vuelta en Alemán/.test(await txt(p.locator("#toast"))), "avisa: «" + await txt(p.locator("#toast")) + "»");
  eq([await p.locator(".tab.is-active").innerText(), await p.inputValue("#deckQ"), await p.locator("li.row").count()], ["Mazo", "a", n0], "de vuelta en Mazo, con el mismo buscador y la misma lista");
  ok(Math.abs((await p.evaluate(() => Math.round(window.scrollY))) - y0) < 4, "y en el mismo punto de la página (" + y0 + " px, ahora " + (await p.evaluate(() => Math.round(window.scrollY))) + ")");
  await imp(p, "x0").click(); eq(await opciones(p), ["fr", "it", "no", "ca", "pl", "en", "el"], "y ya no ofrece portugués para esa palabra");
  noErrors(p);
});

test("Importar · cancelar vuelve sin guardar nada; si no hay conexión el formulario sale igual (con el aviso de siempre) y no se puede guardar sin la palabra", async () => {
  const p = await open({ seed: impSeed() }); await mazo(p);
  await imp(p, "x0").click(); await p.click('#impMenu .imp-opt[data-impto="pt"]');
  await p.waitForFunction(() => location.hash === "#pt" && document.getElementById("esWord"));
  eq([await p.inputValue("#esWord"), await p.inputValue("#esSent"), await p.inputValue("#deWord"), await p.inputValue("#deSent")], ["la estación", "La estación está cerca", "", ""], "sin conexión: la parte en español sí, la del idioma nuevo vacía");
  await p.waitForSelector(".sugg-err", { timeout: 15000 }); ok(/no se pudo conectar/.test(await txt(p.locator(".sugg-err"))), "y el aviso de siempre de las consultas: «" + await txt(p.locator(".sugg-err")) + "»");
  await p.click("#save"); ok(/Rellena la palabra en los dos idiomas/.test(await txt(p.locator("#toast"))) && (await p.evaluate(() => location.hash)) === "#pt", "guardar sin la palabra del idioma avisa y no vuelve");
  await p.click("#impCancel"); await p.waitForFunction(() => location.hash === "#de" && document.getElementById("deckBody"));
  eq([await p.locator(".tab.is-active").innerText(), (await stored(p, "pt")) === null || (await stored(p, "pt")).deck.length === 0], ["Mazo", true], "al cancelar se vuelve a Mazo y el portugués sigue vacío");
  ok(/Importación cancelada/.test(await txt(p.locator("#toast"))), "con su aviso");
  // salir por otro camino (cambiar de idioma) también descarta el borrador
  await imp(p, "x0").click(); await p.click('#impMenu .imp-opt[data-impto="ca"]'); await p.waitForFunction(() => location.hash === "#ca" && document.getElementById("esWord"));
  await p.evaluate(() => { location.hash = "#it"; }); await p.waitForFunction(() => location.hash === "#it" && document.getElementById("esWord"));
  eq([await p.inputValue("#esWord"), await p.locator("#impBar").count(), await txt(p.locator(".panel-title").first())], ["", 0, "Nueva entrada"], "irse a otro idioma descarta el borrador: formulario vacío y sin aviso");
  await p.evaluate(() => { location.hash = "#ca"; }); await p.waitForFunction(() => location.hash === "#ca" && document.getElementById("esWord"));
  eq([await p.inputValue("#esWord"), await p.locator("#impBar").count()], ["", 0], "y al volver al idioma de la importación abandonada, el borrador no reaparece");
  noErrors(p);
});

test("Importar · desde Estudiar se vuelve a la misma tarjeta, y con las consultas automáticas apagadas no se pide nada a internet", async () => {
  const corto = { de: bucket("de", [{ esWord: "el tren", deWord: "der Zug" }, { esWord: "la estación", deWord: "der Bahnhof", esSent: "La estación está cerca", deSent: "Der Bahnhof ist nah" }]), it: bucket("it", [{ esWord: "manzana", deWord: "la mela" }]) };
  const p = await open({ seed: corto, prefs: { "vocabulando:autoSuggest": "0" } });
  await mockNet(p, { wik: { "estación": wikEstacion }, mm: { "La estación está cerca": "La gare est proche" } });
  await study(p);
  const f = async () => (await front(p));
  for (let k = 0; k < 4 && (await f()) !== "la estación"; k++) { await p.click("#show"); await p.click('[data-rate="Good"]'); await p.waitForFunction(() => !document.querySelector("[data-rate]")); }
  eq(await f(), "la estación", "llega «la estación»");
  await p.click(".k-imp"); await p.click('#impMenu .imp-opt[data-impto="it"]');
  await p.waitForFunction(() => location.hash === "#it" && document.getElementById("esWord"));
  eq([await p.inputValue("#esWord"), await p.inputValue("#deWord"), await p.inputValue("#deSent")], ["la estación", "", ""], "con las consultas automáticas apagadas, la parte del idioma nuevo queda vacía");
  await p.waitForTimeout(400); eq([p.net.wik, p.net.mm], [0, 0], "y no se ha pedido nada al Wikcionario ni a MyMemory");
  await p.fill("#deWord", "la stazione"); await p.fill("#deSent", "La stazione è vicina"); await p.click("#save");
  await p.waitForFunction(() => location.hash === "#de" && document.querySelector(".k-front"));
  eq([await p.locator(".tab.is-active").innerText(), await f(), await p.locator("#show").count()], ["Estudiar", "la estación", 1], "de vuelta en Estudiar, con la tarjeta sin mostrar la respuesta");
  eq((await stored(p, "it")).deck.map((e) => e.deWord), ["la mela", "la stazione"], "y la entrada está guardada en italiano");
  // cancelar desde la tarjeta
  await p.click(".k-imp"); await p.click('#impMenu .imp-opt[data-impto="pt"]'); await p.waitForFunction(() => location.hash === "#pt" && document.getElementById("impCancel"));
  await p.click("#impCancel"); await p.waitForFunction(() => location.hash === "#de" && document.querySelector(".k-front"));
  eq([await f(), (await stored(p, "pt")) === null || (await stored(p, "pt")).deck.length === 0], ["la estación", true], "cancelar también devuelve a la tarjeta y no guarda nada");
  await p.click('.seg-btn[data-mode="sentence"]'); await p.waitForSelector(".k-front");
  await p.click(".k-imp"); await p.click('#impMenu .imp-opt[data-impto="pt"]'); await p.waitForFunction(() => location.hash === "#pt" && document.getElementById("impCancel"));
  await p.click("#impCancel"); await p.waitForFunction(() => location.hash === "#de" && document.querySelector(".k-front"));
  eq(await txt(p.locator(".seg-btn.is-active")), "Frases", "y se vuelve al mismo modo de estudio (Frases)");
  noErrors(p);
});



// =====================================================================================================================
// IPA: transcripción fonética de la palabra, consultada en el Wiktionary en el momento
// OJO: estas pruebas usan páginas del Wiktionary SIMULADAS, escritas a mano a partir de cómo es su marcado (los encabezados de idioma, la sección
// «Pronunciation» y los <span class="IPA"> con la etiqueta de acento). No son respuestas reales del servicio: no se pudo llegar a él al escribirlas.
// =====================================================================================================================
const wikOld = false;
const wikRoot = (...inners) => '<div class="mw-content-ltr mw-parser-output" lang="en" dir="ltr">' + inners.join("") + "</div>";
const wikInner = (lang, body, old = false) => (old ? '<h2><span class="mw-headline" id="' + lang + '">' + lang + "</span></h2>" : '<div class="mw-heading mw-heading2"><h2 id="' + lang + '">' + lang + "</h2></div>") + body;
const wikHead = (lang, body, old = false) => wikRoot(wikInner(lang, body, old));
const wikLine = (label, ...ipas) => "<li>" + (label ? '<span class="usage-label-accent"><span class="ib-brac qualifier-brac">(</span><span class="ib-content qualifier-content"><a href="/wiki/x" title="x">' + label + '</a></span><span class="ib-brac qualifier-brac">)</span></span> ' : "") +
  '<a href="/wiki/Wiktionary:International_Phonetic_Alphabet" title="Wiktionary:International Phonetic Alphabet">IPA</a><sup>(<a href="/wiki/Appendix:Pronunciation">key</a>)</sup>: ' + ipas.map((i) => '<span class="IPA nowrap">' + i + "</span>").join(", ") + "</li>";
const wikPron = (old, ...lines) => (old ? '<h3><span class="mw-headline" id="Pronunciation">Pronunciation</span></h3>' : '<div class="mw-heading mw-heading3"><h3 id="Pronunciation">Pronunciation</h3></div>') +
  "<ul>" + lines.join("") + "<li>Rhymes: <a href=\"/wiki/Rhymes:French/aʁ\"><span class=\"IPA\">-aʁ</span></a></li></ul>";
const wikEty = '<div class="mw-heading mw-heading3"><h3 id="Etymology">Etymology</h3></div><p>De <i>garer</i> <span class="IPA">/ɡa.ʁe/</span>.</p>';
// pages: { título: html | null (no existe) }; cuenta las peticiones que llegan
async function mockWik(page, pages, o = {}) {
  page.ipaReq = [];
  await page.route(/en\.wiktionary\.org\/w\/api\.php/, (r) => {
    const u = new URL(r.request().url()), title = u.searchParams.get("page");
    if (u.searchParams.get("action") !== "parse") return r.fulfill({ contentType: "application/json", body: "{}" });
    page.ipaReq.push(title);
    if (o.fail) return r.abort();
    const html = pages[title];
    r.fulfill({ contentType: "application/json", body: JSON.stringify(html == null ? { error: { code: "missingtitle", info: "The page you specified doesn't exist." } } : { parse: { title, pageid: 1, text: html } }) });
  });
}
const ipaBox = (p, id) => p.locator('li.row[data-id="' + id + '"] .ipa-box');
const ipaTxt = async (loc) => (await loc.innerText()).replace(/\s+/g, " ").trim();
const wikFr = (old) => wikRoot(wikInner("French", wikEty + wikPron(old, wikLine("France", "/ɡaʁ/"), wikLine("Quebec", "/ɡɑːʁ/", "[ɡɑ̝ːʁ]")), old), wikInner("Italian", wikPron(old, wikLine("", "/ˈɡa.re/")), old));

test("IPA · en Mazo: el botón va tras el altavoz y antes de pausar; se consulta al abrirlo (una sola vez), con acento de Francia y avisando de lo omitido", async () => {
  const p = await open({ lang: "fr", seed: { fr: bucket("fr", [{ esWord: "la estación", deWord: "la gare" }]) } });
  await mockWik(p, { gare: wikFr(false) }); await mazo(p);
  const orden = await p.locator("li.row .row-meta > *").evaluateAll((l) => l.map((e) => e.dataset.say !== undefined ? "escuchar" : e.dataset.ipa !== undefined ? "ipa" : e.dataset.pause !== undefined ? "pausar" : e.dataset.edit !== undefined ? "editar" : e.dataset.del !== undefined ? "eliminar" : "otro"));
  ok(orden.indexOf("ipa") === orden.indexOf("escuchar") + 1 && orden.indexOf("ipa") === orden.indexOf("pausar") - 1, "va justo después de escuchar y antes de pausar: " + JSON.stringify(orden));
  eq([await p.locator("[data-ipa]").getAttribute("aria-expanded"), await p.locator("[data-ipa]").innerText()], ["false", "IPA"], "cerrado al principio, con su texto «IPA»");
  eq(p.ipaReq.length, 0, "no se pide nada hasta pulsarlo");
  await p.click("[data-ipa]");
  await p.waitForSelector(".ipa-box .ipa-sym");
  const t = await ipaTxt(p.locator(".ipa-box"));
  ok(/France/.test(t) && /\/ɡaʁ\//.test(t) && !/gare/.test(t), "sale la etiqueta de Francia y su transcripción fonémica, sin repetir la palabra (que ya está en la fila): «" + t + "»");
  ok(!/ɡɑːʁ/.test(t) && /se omiten: Quebec/.test(t), "no sale la de Quebec y avisa de que se omite");
  ok(!/ˈɡa\.re/.test(t) && !/-aʁ/.test(t) && !/ɡa\.ʁe/.test(t), "ni la de otro idioma de la misma página, ni las rimas, ni lo que haya fuera de «Pronunciation»");
  eq(await p.locator(".ipa-src a").getAttribute("href"), "https://en.wiktionary.org/wiki/gare#French", "con el enlace a la entrada del Wiktionary, en la sección del idioma");
  eq([p.ipaReq, await p.locator("[data-ipa]").getAttribute("aria-expanded")], [["gare"], "true"], "una sola petición, con la palabra sin artículo");
  await p.click("[data-ipa]"); eq(await p.locator(".ipa-box").count(), 0, "al pulsar otra vez se cierra");
  await p.click("[data-ipa]"); await p.waitForSelector(".ipa-box .ipa-sym"); eq(p.ipaReq.length, 1, "y al reabrirlo no vuelve a pedir nada (se recuerda mientras la página está abierta)");
  eq(await stored(p, "fr").then((b) => Object.keys(b.deck[0]).sort()), ["createdAt", "deSent", "deWord", "esSent", "esWord", "id"], "y no se guarda nada en la entrada");
  // al cambiar de idioma se conserva la pestaña (Mazo): se espera al botón del idioma, no al formulario de Crear
  await p.evaluate(() => { location.hash = "#it"; }); await p.waitForFunction(() => document.getElementById("langBtn").textContent.trim() === "IT");
  await p.evaluate(() => { location.hash = "#fr"; }); await p.waitForFunction(() => document.getElementById("langBtn").textContent.trim() === "FR"); await mazo(p);
  eq(await p.locator(".ipa-box").count(), 0, "al cambiar de idioma y volver, lo abierto se cierra (pero lo consultado sigue recordado)");
  noErrors(p);
});

test("IPA · acento europeo en cada idioma: portugués de Portugal, inglés británico, alemán estándar; y las dos generaciones de marcado del Wiktionary", async () => {
  const pt = wikHead("Portuguese", wikPron(false, wikLine("Brazil", "/ˈka.ʁu/"), wikLine("Portugal", "/ˈka.ʁu/", "[ˈka.ʁu]")));
  const en = wikHead("English", wikPron(true, wikLine("UK", "/ˈwɔːtə/"), wikLine("US", "/ˈwɔtɚ/", "/ˈwɑtɚ/")), true);
  const de = wikHead("German", wikPron(false, wikLine("Germany", "/ˈkaːtɐ/"), wikLine("Austria", "/ˈkaːtɐ/"), wikLine("Switzerland", "/ˈkaːtər/")));
  const envuelto = '<div class="mw-content-ltr mw-parser-output"><div class="extra">' + wikHead("English", wikPron(false, wikLine("UK", "/ɡeɪt/"), wikLine("US", "/ɡeɪt/"))).replace(/^<div[^>]*>|<\/div>$/g, "") + "</div></div>";
  const orden = wikHead("Portuguese", wikPron(false, wikLine("", "/ˈka.zɐ/"), wikLine("Portugal", "/ˈkaː.zɐ/")));
  const sinMarcado = wikHead("French", wikPron(false, '<li>(Quebec) IPA: <span class="IPA">/vid/</span></li>', '<li>(Paris) IPA: <span class="IPA">/vid/</span></li>'));
  const casos = [
    ["pt", "casa", { casa: orden }, ["Portugal", "/ˈkaː.zɐ/", "/ˈka.zɐ/"], []],
    ["fr", "vide", { vide: sinMarcado }, ["Paris", "/vid/", "se omiten: Quebec"], []],
    // el inglés se muestra en SSB (el sistema de Geoff Lindsey, el de CUBE), convertido desde el RP de Wiktionary: sin etiqueta de país ni aviso de lo omitido
    ["en", "gate", { gate: envuelto }, ["SSB", "/ˈɡɛjt/", "CUBE"], []],   // con un <div> de más alrededor del contenido
    ["pt", "o carro", { carro: pt }, ["Portugal", "/ˈka.ʁu/", "[ˈka.ʁu]"], ["se omiten: Brazil"]],
    ["en", "water", { water: en }, ["SSB", "/ˈwoːtə/", "CUBE"], []],
    ["de", "der Kater", { Kater: de }, ["Germany", "/ˈkaːtɐ/"], ["se omiten: Austria, Switzerland"]]];
  for (const [code, word, pages, dentro, notas] of casos) {
    const p = await open({ lang: code, seed: { [code]: bucket(code, [{ esWord: "x", deWord: word }]) } });
    await mockWik(p, pages); await mazo(p); await p.click("[data-ipa]"); await p.waitForSelector(".ipa-box .ipa-sym");
    const t = await ipaTxt(p.locator(".ipa-box"));
    ok(dentro.every((x) => t.includes(x)) && notas.every((x) => t.includes(x)), code + " «" + word + "»: «" + t + "»");
    if (word === "casa") ok(t.indexOf("Portugal") < t.indexOf("/ˈka.zɐ/"), "el acento preferido (Portugal) sale antes que el que no lleva etiqueta");
    ok(!/ˈwɔtɚ|ˈwɑtɚ|ˈkaːtər/.test(t) && !/US \//.test(t), code + ": no sale la variante no europea ni la regional");
    noErrors(p);
  }
});

test("IPA · si el Wiktionary solo trae una variante no europea, se muestra avisando; y los casos sin transcripción dicen por qué", async () => {
  const pt = wikHead("Portuguese", wikPron(false, wikLine("Brazil", "/a.ba.kaˈʃi/"), wikLine("Brazil · Rio de Janeiro", "/a.ba.kaˈʃi/")));
  const soloEn = wikHead("English", wikPron(false, wikLine("", "/ɡɑːr/")));
  const sinIpa = wikHead("French", wikEty + "<ul><li>Audio: algo</li></ul>");
  const p = await open({ lang: "pt", seed: { pt: bucket("pt", [{ esWord: "a", deWord: "abacaxi" }, { esWord: "b", deWord: "gare" }, { esWord: "c", deWord: "nada" }]) } });
  await mockWik(p, { abacaxi: pt, gare: soloEn, nada: null }); await mazo(p);
  const fila = (w) => p.locator("li.row", { hasText: w });
  await fila("abacaxi").locator("[data-ipa]").click(); await p.waitForSelector(".ipa-sym");
  const t = await ipaTxt(fila("abacaxi").locator(".ipa-box"));
  ok(/sin acento europeo/.test(t) && /Brazil/.test(t) && /a\.ba\.kaˈʃi/.test(t), "solo Brasil: se muestra con el aviso «sin acento europeo»: «" + t + "»");
  await fila("gare").locator("[data-ipa]").click(); await p.waitForSelector("li.row >> text=no la tiene en portugués");
  ok(/Wiktionary no la tiene en portugués/.test(await ipaTxt(fila("gare").locator(".ipa-box"))), "página sin sección del idioma: lo dice");
  await fila("nada").locator("[data-ipa]").click(); await p.waitForSelector("li.row >> text=no tiene esta palabra");
  ok(/Wiktionary no tiene esta palabra/.test(await ipaTxt(fila("nada").locator(".ipa-box"))) && p.ipaReq.filter((x) => x === "nada").length >= 1, "página que no existe: lo dice (tras probar la otra grafía)");
  // una sección del idioma sin transcripción
  const q = await open({ lang: "fr", seed: { fr: bucket("fr", [{ esWord: "x", deWord: "vide" }]) } });
  await mockWik(q, { vide: sinIpa }); await mazo(q); await q.click("[data-ipa]"); await q.waitForSelector("li.row >> text=no trae su transcripción");
  ok(true, "una sección del idioma sin transcripción: «Wiktionary no trae su transcripción»");
  noErrors(p); noErrors(q);
});

test("IPA · varias formas en la palabra, y la segunda grafía (mayúscula en alemán); lo que falla se puede reintentar", async () => {
  const kat = wikHead("German", wikPron(false, wikLine("", "/ˈkat͡sə/")));
  const kater = wikHead("German", wikPron(false, wikLine("Germany", "/ˈkaːtɐ/")));
  const p = await open({ lang: "de", seed: { de: bucket("de", [{ esWord: "el gato", deWord: "die Katze (pl. Katzen) / der Kater" }, { esWord: "la casa", deWord: "das haus" }]) } });
  await mockWik(p, { Katze: kat, Kater: kater, Haus: wikHead("German", wikPron(false, wikLine("", "/haʊ̯s/"))) }); await mazo(p);
  await p.locator("li.row", { hasText: "Kater" }).locator("[data-ipa]").click(); await p.waitForSelector(".ipa-form >> nth=1");
  const t = await ipaTxt(p.locator(".ipa-box"));
  ok(/Katze/.test(t) && /ˈkat͡sə/.test(t) && /Kater/.test(t) && /ˈkaːtɐ/.test(t), "salen las dos formas, cada una con su transcripción: «" + t + "»");
  eq(await p.locator(".ipa-form").count(), 2, "en dos líneas");
  await p.locator("li.row", { hasText: "haus" }).locator("[data-ipa]").click(); await p.waitForSelector("li.row >> text=haʊ̯s");
  ok(p.ipaReq.includes("haus") && p.ipaReq.includes("Haus"), "«das haus»: prueba «haus» y, como no existe, «Haus» (en alemán los sustantivos van con mayúscula): " + JSON.stringify(p.ipaReq));
  // sin conexión: aviso y «Reintentar»
  const q = await open({ lang: "fr", seed: { fr: bucket("fr", [{ esWord: "x", deWord: "la gare" }]) } });
  await mockWik(q, { gare: wikFr(false) }, { fail: true }); await mazo(q); await q.click("[data-ipa]");
  await q.waitForSelector(".ipa-err"); ok(/No se pudo consultar: no se pudo conectar con Wiktionary/.test(await ipaTxt(q.locator(".ipa-box"))), "sin conexión: «" + await ipaTxt(q.locator(".ipa-box")) + "»");
  await q.unroute(/en\.wiktionary\.org\/w\/api\.php/); await mockWik(q, { gare: wikFr(false) });
  await q.click("[data-ipa-retry]"); await q.waitForSelector(".ipa-sym");
  ok(/\/ɡaʁ\//.test(await ipaTxt(q.locator(".ipa-box"))), "«Reintentar» vuelve a consultar y ahora sale");
  noErrors(p); noErrors(q);
});

test("IPA · en Estudiar el botón aparece cuando ya ves la palabra del idioma (tras mostrar la respuesta, o desde el principio en «Inversa»)", async () => {
  const seed = { fr: bucket("fr", [{ esWord: "la estación", deWord: "la gare" }]) };
  const p = await open({ lang: "fr", seed, prefs: { "vocabulando:rev": "1" } });
  await mockWik(p, { gare: wikFr(true) }); await study(p);
  eq(await p.locator('[data-ipa="card"]').count(), 0, "en Palabras, antes de mostrar la respuesta no se ve (revelaría la palabra)");
  await p.click("#show");
  const orden = await p.locator(".k-tools > *").evaluateAll((l) => l.map((e) => e.dataset.ipa !== undefined ? "ipa" : e.className.split(" ")[0]));
  ok(orden.includes("ipa") && orden.indexOf("ipa") < orden.indexOf("k-pause"), "con la respuesta a la vista sale, antes del botón de pausar: " + JSON.stringify(orden));
  await p.click('[data-ipa="card"]'); await p.waitForSelector(".karte .ipa-sym");
  ok(/France/.test(await ipaTxt(p.locator(".karte .ipa-box"))) && /\/ɡaʁ\//.test(await ipaTxt(p.locator(".karte .ipa-box"))), "se abre dentro de la tarjeta, con el marcado antiguo del Wiktionary también: «" + await ipaTxt(p.locator(".karte .ipa-box")) + "»");
  ok(await p.locator(".karte #show").count() === 0 && await p.locator("[data-rate]").count() === 4, "y la tarjeta sigue con sus botones de valorar");
  await p.click('.seg-btn[data-mode="rev"]'); await p.waitForSelector(".k-front");
  eq(await p.locator('[data-ipa="card"]').count(), 1, "en «Inversa» (el anverso es la palabra del idioma) sale desde el principio");
  await p.waitForSelector(".karte .ipa-sym"); eq(p.ipaReq, ["gare"], "la transcripción ya abierta para esa palabra sigue ahí al cambiar de modo, sin volver a pedirla");
  noErrors(p);
});


// =====================================================================================================================
// MODIFICAR LENGUAS (pie de la pantalla de idiomas): quitar y recuperar lenguas en toda la suite, borrar su mazo y añadir lenguas propias
// =====================================================================================================================
const LENGUAS = ["ca", "de", "el", "en", "fr", "it", "no", "pl", "pt", "aw"].sort();   // las 10 de serie (la prueba compara ordenadas)
const lenguas = (p) => p.locator("#langGrid .lang-card").evaluateAll((l) => l.map((a) => a.getAttribute("href").slice(1)).sort());
const gestion = (p) => p.locator("dialog.suite-manage"), asistente = (p) => p.locator("dialog.suite-remove");
const abrirGestion = async (p) => { await p.getByRole("button", { name: "Modificar lenguas" }).click(); await p.waitForSelector("dialog.suite-manage[open]"); };
const cerrarGestion = async (p) => { await gestion(p).locator("[data-close]").click(); await p.waitForFunction(() => !document.querySelector("dialog.suite-manage").open); };
const guardada = (p, k) => p.evaluate((k) => localStorage.getItem(k), k);
// del botón «Eliminar…» de una lengua al paso 2 del asistente (qué hacer con su mazo), con el asistente ya visible
const alPaso2 = async (p, code) => { await gestion(p).locator('[data-remove="' + code + '"]').click(); await asistente(p).locator("[data-next]").click(); };

test("Modificar lenguas · quitar una lengua la oculta en todo Vocabulando, su mazo se conserva y recuperarla lo devuelve tal cual", async () => {
  const p = await open({ now: [2026, 3, 5, 12, 0, 0], seed: { fr: G.deck("fr", 3, false), de: G.deck("de", 12, false) } });
  const destinos = async () => { await p.locator("li.row [data-imp]").first().click(); const o = await p.locator("#impMenu .imp-opt").evaluateAll((l) => l.map((x) => x.dataset.impto)); await p.keyboard.press("Escape"); return o; };
  await mazo(p);
  ok((await destinos()).includes("fr"), "antes de quitarla, el «+» de importar ofrece Francés para la palabra más reciente (que el francés no tiene)");
  await goPicker(p);
  eq(await lenguas(p), LENGUAS, "al principio salen las 10 lenguas de la suite");
  await abrirGestion(p);
  eq(await gestion(p).locator("h2").innerText(), "Modificar lenguas", "el botón del pie abre «Modificar lenguas»");
  eq([await gestion(p).locator("[data-remove]").count(), await gestion(p).locator("[data-restore]").count(), await gestion(p).locator("h3").count()], [10, 0, 0], "con las 10 lenguas y su «Eliminar…», y aún sin «Lenguas quitadas»");
  eq(await gestion(p).locator('[data-remove="fr"]').getAttribute("aria-label"), "Eliminar… Francés", "cada botón dice a qué lengua se refiere");
  // paso 1: se puede cancelar sin que cambie nada
  await gestion(p).locator('[data-remove="fr"]').click();
  eq(await asistente(p).locator("h2").innerText(), "¿Eliminar Francés de la suite?", "paso 1: pregunta por la lengua");
  ok(/no borra nada/.test(await txt(asistente(p))) && /Mundario/.test(await txt(asistente(p))), "y avisa de que este paso no borra nada y de dónde dejará de verse: «" + await txt(asistente(p).locator("p").nth(1)) + "»");
  await asistente(p).locator("[data-x]").click();
  eq([await asistente(p).evaluate((d) => d.open), await guardada(p, "idiomas:quitada:fr"), await gestion(p).locator("[data-remove]").count()], [false, null, 10], "«Cancelar» no quita nada y deja abierta la lista");
  // paso 2: el estado del mazo, y «Conservar» ya marcado
  await alPaso2(p, "fr");
  eq(await asistente(p).locator("h2").innerText(), "¿Borrar también el mazo de Francés?", "paso 2: qué hacer con el mazo");
  const guardado = await txt(asistente(p).locator(".suite-deck"));
  ok(/no tiene carpeta de datos/.test(guardado) && /Copia en este navegador: 3 entradas\./.test(guardado), "cuenta lo que hay guardado (sin carpeta, solo la copia del navegador): «" + guardado + "»");
  eq([await asistente(p).locator('input[name="suite-erase"]:checked').getAttribute("value"), await asistente(p).locator(".suite-danger").isHidden()], ["keep", true], "«Conservar el mazo» viene marcado y no se enseña el aviso de borrado");
  await asistente(p).locator("[data-back]").click();
  eq(await asistente(p).locator("h2").innerText(), "¿Eliminar Francés de la suite?", "«Atrás» vuelve al paso 1");
  await asistente(p).locator("[data-next]").click(); await asistente(p).locator("[data-next]").click();
  // paso 3: confirmar. Sin borrar el mazo no hay espera
  eq(await asistente(p).locator("h2").innerText(), "Último paso: confírmalo", "paso 3");
  ok(/Quitar Francés de toda la suite/.test(await txt(asistente(p))) && /Conservar su mazo tal como está/.test(await txt(asistente(p))), "resume lo que se va a hacer: quitarla y conservar su mazo");
  eq([await asistente(p).locator("[data-go]").innerText(), await asistente(p).locator("[data-go]").isEnabled()], ["Quitar Francés", true], "sin borrar el mazo el botón está activo desde el principio");
  await asistente(p).locator("[data-go]").click(); await p.waitForSelector("dialog.suite-remove [data-done]");
  ok(/Francés se ha quitado de la suite\. Su mazo sigue guardado: si la recuperas, vuelve tal cual\./.test(await txt(asistente(p))), "resultado: «" + await txt(asistente(p).locator("p")) + "»");
  await asistente(p).locator("[data-done]").click();
  eq([await gestion(p).locator("[data-remove]").count(), await gestion(p).locator("h3").innerText(), await gestion(p).locator('[data-restore]').getAttribute("aria-label")], [9, "Lenguas quitadas", "Recuperar Francés"], "la lista se redibuja: 9 lenguas y Francés en «Lenguas quitadas», con «Recuperar»");
  await cerrarGestion(p);
  // efectos en Vocabulando
  eq(await lenguas(p), LENGUAS.filter((c) => c !== "fr"), "la pantalla de idiomas ya no tiene Francés");
  ok(/"fr"/.test(await guardada(p, "idiomas:quitada:fr")) && (await stored(p, "fr")).deck.length === 3, "queda marcada como quitada y su mazo sigue en el navegador (3 entradas)");
  await p.evaluate(() => { location.hash = "#fr"; }); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !document.getElementById("picker").hidden && document.getElementById("app").hidden), "abrir «#fr» a mano no entra en una lengua quitada: se queda en la pantalla de idiomas");
  await p.reload(); await p.waitForSelector("#pickStreak .ps-txt");
  eq(await lenguas(p), LENGUAS.filter((c) => c !== "fr"), "y sigue quitada al recargar la página");
  await enterLang(p, "de", "mazo"); await p.click("#langBtn");
  eq(await p.locator(".lang-opt").evaluateAll((l) => l.map((x) => x.dataset.lang)), ["it", "pt", "no", "ca", "pl", "en", "de", "aw", "el"], "el desplegable de idiomas tampoco la ofrece");
  await p.keyboard.press("Escape");
  eq(await destinos(), ["it", "pt", "no", "ca", "pl", "en", "el"], "ni el «+» de importar una entrada a otro idioma (y Aweruk nunca lo ofrece)");
  // recuperarla
  await goPicker(p); await abrirGestion(p);
  await gestion(p).locator('[data-restore="fr"]').click();
  eq([await gestion(p).locator("[data-remove]").count(), await gestion(p).locator("h3").count(), await p.evaluate(() => document.activeElement.dataset.remove)], [10, 0, "fr"], "«Recuperar» la devuelve a la lista, desaparece «Lenguas quitadas» y el foco va a su «Eliminar…»");
  await cerrarGestion(p);
  eq(await lenguas(p), LENGUAS, "vuelve a la pantalla de idiomas");
  eq(await txt(p.locator('.lang-card[href="#fr"] .lc-stats')), "al día 3 palabras", "con su mazo tal cual (3 palabras)");
  eq(await guardada(p, "idiomas:quitada:fr"), null, "y ya no consta como quitada");
  await enterLang(p, "fr", "mazo"); await p.waitForSelector("li.row");
  eq(await p.locator("li.row").count(), 3, "se puede abrir y sus 3 palabras están ahí");
  noErrors(p);
});

test("Modificar lenguas · borrar el mazo exige escribir el nombre, marcar la casilla y esperar 5 s, y borra todo lo del navegador sin que nada lo reescriba", async () => {
  const fr = G.deck("fr", 3, false);
  const p = await open({ lang: "fr", prefs: { "vocabulando:dirty:fr": "1" }, seed: { fr, de: G.deck("de", 5, false) } });
  await p.clock.install();   // los 5 s de espera se avanzan a mano con p.clock.runFor, sin esperar de verdad
  await goPicker(p); await abrirGestion(p); await alPaso2(p, "fr");
  const lado = asistente(p);
  eq(await txt(lado.locator(".suite-deck")), "Vocabulando no tiene carpeta de datos en este navegador: el mazo solo se guarda aquí. Copia en este navegador: 3 entradas, con cambios que aún no están en la carpeta.", "el paso 2 avisa de que la copia del navegador tiene cambios sin guardar en la carpeta");
  await lado.getByText("Borrar el mazo para siempre").click();
  ok(await lado.locator(".suite-danger").isVisible() && /irreversible/.test(await txt(lado.locator(".suite-danger"))), "«Borrar el mazo para siempre» enseña el aviso de que es irreversible");
  const sigue = () => lado.locator("[data-next]").isEnabled();
  eq(await sigue(), false, "«Continuar» está desactivado hasta confirmar");
  await lado.locator("[data-typed]").fill("franc"); await lado.locator("[data-sure]").check();
  eq(await sigue(), false, "con la casilla marcada pero el nombre a medias, sigue desactivado");
  await lado.locator("[data-typed]").fill("  FRANCÉS ");
  eq(await sigue(), true, "con el nombre (da igual mayúsculas, acentos y espacios) y la casilla, se activa");
  await lado.locator("[data-sure]").uncheck();
  eq(await sigue(), false, "y si se desmarca la casilla, vuelve a desactivarse");
  await lado.locator("[data-sure]").check();
  // copia de seguridad: descarga lo que hay (aquí, la copia del navegador, que es la que tiene cambios)
  const [descarga] = await Promise.all([p.waitForEvent("download"), lado.locator("[data-backup]").click()]);
  ok(/^vocabulando-fr-copia-\d{4}-\d\d-\d\d\.json$/.test(descarga.suggestedFilename()), "«Descargar una copia antes de borrar» baja «" + descarga.suggestedFilename() + "»");
  eq(JSON.parse(fs.readFileSync(await descarga.path(), "utf8")).deck.length, 3, "con las 3 entradas del mazo");
  await p.waitForFunction(() => /Copia descargada/.test(document.querySelector(".suite-backup").textContent));
  // paso 3: con el mazo en juego, el botón definitivo espera 5 s
  await lado.locator("[data-next]").click();
  ok(/Borrar su mazo: la copia de este navegador \(3 entradas\), con sus repasos y estadísticas\. No se puede deshacer\./.test(await txt(lado.locator(".suite-bad"))), "el resumen dice qué se borra: «" + await txt(lado.locator(".suite-bad")) + "»");
  ok(await lado.locator("[data-go]").isDisabled() && /^Eliminar y borrar el mazo \(\d\)$/.test(await lado.locator("[data-go]").innerText()), "el botón «Eliminar y borrar el mazo» arranca desactivado con la cuenta atrás: «" + await lado.locator("[data-go]").innerText() + "»");
  await lado.locator("[data-back]").click();
  eq([await lado.locator("[data-typed]").inputValue(), await lado.locator("[data-sure]").isChecked(), await sigue()], ["  FRANCÉS ", true, true], "«Atrás» conserva lo escrito y la casilla");
  await lado.locator("[data-next]").click();
  await p.clock.runFor(4000);
  ok(await lado.locator("[data-go]").isDisabled() && /\(1\)$/.test(await lado.locator("[data-go]").innerText()), "a los 4 s sigue desactivado, con la cuenta atrás en 1");
  await p.clock.runFor(1000);
  eq([await lado.locator("[data-go]").isEnabled(), await lado.locator("[data-go]").innerText()], [true, "Eliminar y borrar el mazo"], "a los 5 s se activa");
  eq([await guardada(p, "vocabulando:data:fr") !== null, await guardada(p, "idiomas:quitada:fr")], [true, null], "hasta ese momento no se ha borrado nada");
  await lado.locator("[data-go]").click(); await p.waitForSelector("dialog.suite-remove [data-done]");
  ok(/Francés se ha quitado de la suite y su mazo se ha borrado\./.test(await txt(lado)), "resultado: «" + await txt(lado.locator("p")) + "»");
  await lado.locator("[data-done]").click(); await cerrarGestion(p);
  eq([await guardada(p, "vocabulando:data:fr"), await guardada(p, "vocabulando:dirty:fr"), /"fr"/.test(await guardada(p, "idiomas:quitada:fr"))], [null, null, true], "se borran la copia del navegador y su marca de cambios, y la lengua queda quitada");
  eq((await stored(p, "de")).deck.length, 5, "el mazo de otra lengua (alemán) no se toca");
  await p.waitForTimeout(600); await p.evaluate(() => window.dispatchEvent(new Event("focus"))); await p.waitForTimeout(300);
  eq(await guardada(p, "vocabulando:data:fr"), null, "y nada lo vuelve a escribir (aunque Francés estuviera abierta en memoria al borrarlo)");
  // al recuperarla vuelve vacía
  await abrirGestion(p); await gestion(p).locator('[data-restore="fr"]').click(); await cerrarGestion(p);
  eq(await txt(p.locator('.lang-card[href="#fr"] .lc-stats')), "0 palabras", "recuperada, Francés vuelve sin palabras");
  noErrors(p);
});

test("Modificar lenguas · con carpeta de datos: cuenta lo del archivo, no borra sin permiso y, si el archivo no se puede borrar, no se quita ni se borra nada", async () => {
  const p = await open({ picker: true, seed: { de: G.deck("de", 2, false) } });
  await p.clock.install();   // los 5 s de espera del último paso se avanzan a mano con p.clock.runFor
  await connectFolder(p, { "frances.json": JSON.stringify(G.deck("fr", 4, false)), "aleman.json": JSON.stringify(G.deck("de", 2, false)) }); await countIs(p, 2);
  const lado = asistente(p), prototipo = (metodo, cuerpo) => p.evaluate(([m, c]) => { window.__orig = window.__orig || {}; window.__orig[m] = window.__orig[m] || FileSystemDirectoryHandle.prototype[m]; FileSystemDirectoryHandle.prototype[m] = c ? new Function("return " + c)() : window.__orig[m]; }, [metodo, cuerpo]);
  // sin permiso para la carpeta: se puede quitar la lengua, pero no borrar su mazo
  await prototipo("queryPermission", "async () => 'denied'");
  await goPicker(p); await abrirGestion(p); await alPaso2(p, "fr");
  await p.waitForFunction(() => /Tu carpeta de datos/.test(document.querySelector(".suite-deck").textContent));
  ok(/Tu carpeta de datos es «de datos», pero ahora no hay permiso para mirarla\. Ábrela desde Vocabulando \(«Reconectar»\) para poder borrar el mazo\./.test(await txt(lado.locator(".suite-deck"))), "sin permiso: «" + await txt(lado.locator(".suite-deck")) + "»");
  await lado.getByText("Borrar el mazo para siempre").click();
  await lado.locator("[data-typed]").fill("Francés"); await lado.locator("[data-sure]").check();
  ok(await lado.locator(".suite-perm").isVisible() && await lado.locator("[data-next]").isDisabled(), "pide permiso («Dar permiso») y no deja continuar aunque se haya escrito el nombre y marcado la casilla");
  await lado.locator('input[value="keep"]').check({ force: true });
  eq(await lado.locator("[data-next]").isEnabled(), true, "pero conservar el mazo sí se puede (quitar la lengua no toca la carpeta)");
  await lado.locator("[data-x]").click();
  // con permiso: cuenta las entradas del archivo
  await prototipo("queryPermission", null);
  await alPaso2(p, "fr");
  await p.waitForFunction(() => /frances\.json/.test(document.querySelector(".suite-deck").textContent));
  eq(await txt(lado.locator(".suite-deck")), "En tu carpeta «de datos»: 4 entradas (frances.json).", "con permiso, el paso 2 cuenta las entradas del archivo de la carpeta");
  await lado.getByText("Borrar el mazo para siempre").click(); await lado.locator("[data-typed]").fill("francés"); await lado.locator("[data-sure]").check(); await lado.locator("[data-next]").click();
  ok(/Borrar su mazo: 4 entradas del archivo frances\.json de tu carpeta «de datos», con sus repasos y estadísticas/.test(await txt(lado.locator(".suite-bad"))), "el resumen nombra el archivo: «" + await txt(lado.locator(".suite-bad")) + "»");
  // el archivo no se puede borrar: se avisa y no se toca nada
  await prototipo("removeEntry", "async () => { throw new DOMException('no', 'NoModificationAllowedError'); }");
  await p.clock.runFor(5000);
  await lado.locator("[data-go]").click(); await p.waitForSelector("dialog.suite-remove [data-done]");
  eq(await lado.locator("h2").innerText(), "No se ha podido eliminar", "si el archivo no se puede borrar, lo dice");
  eq(await txt(lado.locator("[role=alert]")), "No se pudo borrar frances.json de tu carpeta «de datos», así que no se ha quitado ni borrado nada.", "y explica que no se ha tocado nada");
  await lado.locator("[data-done]").click();
  eq([await gestion(p).locator("[data-remove]").count(), await guardada(p, "idiomas:quitada:fr"), JSON.parse(await folderFile(p, "frances.json")).deck.length], [10, null, 4], "Francés sigue en la suite y su archivo, con las 4 entradas");
  await cerrarGestion(p);
  // ahora sí: borra primero el archivo de la carpeta
  await prototipo("removeEntry", null);
  await abrirGestion(p); await alPaso2(p, "fr");
  await p.waitForFunction(() => /frances\.json/.test(document.querySelector(".suite-deck").textContent));
  await lado.getByText("Borrar el mazo para siempre").click(); await lado.locator("[data-typed]").fill("francés"); await lado.locator("[data-sure]").check(); await lado.locator("[data-next]").click();
  await p.clock.runFor(5000);
  await lado.locator("[data-go]").click(); await p.waitForSelector("dialog.suite-remove [data-done]");
  ok(/su mazo se ha borrado/.test(await txt(lado)), "con la carpeta accesible lo borra: «" + await txt(lado.locator("p")) + "»");
  await lado.locator("[data-done]").click(); await cerrarGestion(p);
  eq(await p.evaluate(async () => { const r = await navigator.storage.getDirectory(), n = []; for await (const k of r.keys()) n.push(k); return n.sort(); }), ["aleman.json"], "el archivo frances.json desaparece de la carpeta y el de otra lengua se queda");
  eq(await guardada(p, "idiomas:quitada:fr") !== null, true, "y la lengua queda quitada");
  noErrors(p);
});

test("Modificar lenguas · añadir una lengua propia: valida el código y los nombres, se ve en todo Vocabulando y al quitarla se borran también sus fichas", async () => {
  const p = await open({ seed: { fr: G.deck("fr", 2, false) } });
  await p.clock.install();   // los 5 s de espera del último paso se avanzan a mano con p.clock.runFor
  await goPicker(p); await abrirGestion(p);
  const alta = p.locator('dialog[aria-labelledby="suite-heading"]'), error = alta.locator("[role=alert]");
  const rellenar = async (es, nat, codigo) => { await alta.locator('[name="spanish"]').fill(es); await alta.locator('[name="native"]').fill(nat); await alta.locator('[name="code"]').fill(codigo); await alta.locator('[type="submit"]').click(); };
  // el envío es asíncrono (espera la imagen y el cerrojo de navigator.locks): se lee el aviso cuando ya tiene texto
  const rechazo = async (es, nat, codigo) => { await rellenar(es, nat, codigo); await p.waitForFunction(() => document.querySelector('dialog[aria-labelledby="suite-heading"] [role=alert]').textContent !== ""); return txt(error); };
  await gestion(p).locator("[data-add]").click();
  eq(await alta.locator("h2").innerText(), "Añadir lengua", "«+ Añadir lengua» abre el formulario");
  await alta.locator('[name="code"]').fill("nl");
  eq(await txt(alta.locator(".suite-preview")), "Bandera automática", "con un código válido, avisa de que la bandera se genera sola");
  eq(await rechazo("Francés", "Français", "fr"), "Ese código ya pertenece a una lengua de la suite.", "un código de una lengua de serie se rechaza");
  eq(await rechazo("Inventada", "Inventada", "zz"), "Introduce un código de idioma ISO 639-1 válido.", "un código que no es ISO 639-1 se rechaza");
  eq(await rechazo("<b>Neerlandés</b>", "Nederlands", "nl"), "Introduce ambos nombres sin etiquetas HTML.", "los nombres con etiquetas HTML se rechazan");
  eq([await guardada(p, "idiomas:lengua:nl"), await guardada(p, "idiomas:lengua:zz")], [null, null], "y nada de eso se guarda");
  await rellenar("Neerlandés", "Nederlands", "NL");
  await p.waitForFunction(() => !document.querySelector('dialog[aria-labelledby="suite-heading"]').open);
  eq(JSON.parse(await guardada(p, "idiomas:lengua:nl")).name, "Neerlandés", "con datos válidos se guarda (el código en minúsculas aunque se escriba «NL»)");
  eq([await gestion(p).locator("[data-remove]").count(), await p.evaluate(() => document.activeElement.hasAttribute("data-add"))], [11, true], "aparece en la lista de «Modificar lenguas» y el foco vuelve a «+ Añadir lengua»");
  await gestion(p).locator("[data-add]").click();
  eq(await rechazo("Neerlandés", "Nederlands", "nl"), "Ya existe una lengua con ese código.", "no se puede añadir dos veces");
  await alta.locator("button", { hasText: "Cancelar" }).click(); await cerrarGestion(p);
  // se ve en Vocabulando como una lengua más
  eq(await lenguas(p), [...LENGUAS, "nl"].sort(), "la pantalla de idiomas la muestra");
  eq([await txt(p.locator('.lang-card[href="#nl"] .lc-name')), await txt(p.locator('.lang-card[href="#nl"] .lc-native')), await txt(p.locator('.lang-card[href="#nl"] .lc-stats')), await p.locator('.lang-card[href="#nl"] .lc-flag svg').count()], ["Neerlandés", "Nederlands", "0 palabras", 1], "con su nombre, su nombre propio, sus palabras y una bandera generada");
  await enterLang(p, "nl", "crear");
  eq(await txt(p.locator("#langBtn")), "NL", "se abre como cualquier idioma");
  await p.fill("#esWord", "la casa"); await p.fill("#deWord", "het huis"); await p.click("#save");
  await p.waitForFunction(() => document.querySelector(".deck-count") && document.querySelector(".deck-count").textContent === "1 palabra");
  eq((await stored(p, "nl")).deck.map((e) => [e.esWord, e.deWord]), [["la casa", "het huis"]], "y se pueden guardar palabras en ella");
  await p.click("#langBtn");
  eq(await p.locator(".lang-opt").count(), 11, "el desplegable de idiomas la incluye");
  await p.keyboard.press("Escape");
  // fichas de las otras salas
  await p.evaluate(() => { localStorage.setItem("idiomas:fichas:Conjugario:nl", JSON.stringify([{ a: 1 }, { a: 2 }])); localStorage.setItem("idiomas:fichas:Mundario:nl", JSON.stringify([{ a: 3 }])); });
  await goPicker(p); await abrirGestion(p); await alPaso2(p, "nl");
  await p.waitForFunction(() => /Fichas propias/.test(document.querySelector(".suite-deck").textContent));
  eq(await txt(asistente(p).locator(".suite-deck")), "Vocabulando no tiene carpeta de datos en este navegador: el mazo solo se guarda aquí. Copia en este navegador: 1 entrada, con cambios que aún no están en la carpeta. Fichas propias en Conjugario, Mundario: 3.", "el paso 2 cuenta también las fichas propias de las otras salas");
  await asistente(p).getByText("Borrar el mazo para siempre").click();
  eq(await txt(asistente(p).locator(".suite-choice")), "Qué hacer con sus entradas Conservar el mazo Las entradas, sus repasos y estadísticas se quedan guardados. Si recuperas la lengua, vuelven tal cual. Borrar el mazo para siempre Se borran sus entradas con sus repasos y estadísticas, y tus fichas de esta lengua en Conjugario, Declinario y Mundario.", "y la opción de borrar avisa de que también se borran sus fichas de Conjugario, Declinario y Mundario");
  await asistente(p).locator("[data-typed]").fill("neerlandes"); await asistente(p).locator("[data-sure]").check(); await asistente(p).locator("[data-next]").click();
  ok(/la copia de este navegador \(1 entrada\), 3 fichas de Conjugario, Mundario/.test(await txt(asistente(p).locator(".suite-bad"))), "el resumen: «" + await txt(asistente(p).locator(".suite-bad")) + "»");
  await p.clock.runFor(5000); await asistente(p).locator("[data-go]").click(); await p.waitForSelector("dialog.suite-remove [data-done]");
  await asistente(p).locator("[data-done]").click();
  eq(await p.evaluate(() => ["vocabulando:data:nl", "idiomas:fichas:Conjugario:nl", "idiomas:fichas:Mundario:nl"].map((k) => localStorage.getItem(k))), [null, null, null], "se borran el mazo y las fichas de esa lengua");
  eq([JSON.parse(await guardada(p, "idiomas:quitada:nl")).code, JSON.parse(await guardada(p, "idiomas:lengua:nl")).name], ["nl", "Neerlandés"], "queda marcada como quitada y su definición se conserva, por si se recupera");
  eq([await gestion(p).locator("[data-remove]").count(), await gestion(p).locator("[data-restore]").getAttribute("aria-label")], [10, "Recuperar Neerlandés"], "y sale en «Lenguas quitadas»");
  // una lengua quitada no se puede volver a crear: hay que recuperarla
  await gestion(p).locator("[data-add]").click();
  eq(await rechazo("Neerlandés", "Nederlands", "nl"), "Esa lengua está quitada de la suite: recupérala en «Lenguas quitadas», dentro de «Modificar lenguas».", "añadirla otra vez remite a «Lenguas quitadas»");
  await alta.locator("button", { hasText: "Cancelar" }).click(); await cerrarGestion(p);
  eq(await lenguas(p), LENGUAS, "y quitada no sale en la pantalla de idiomas");
  noErrors(p);
});

test("Modificar lenguas · Aweruk se quita de la suite sin tocar su repaso privado y no ofrece borrar nada", async () => {
  const p = await open({ seed: { fr: G.deck("fr", 2, false) }, prefs: { "vocabulando:aw:perfil": "guardado" } });
  await goPicker(p); await abrirGestion(p); await gestion(p).locator('[data-remove="aw"]').click();
  eq(await txt(asistente(p).locator("h2")), "¿Eliminar Aweruk de la suite?", "Aweruk se quita como cualquier lengua");
  await asistente(p).locator("[data-next]").click();
  eq(await txt(asistente(p).locator("h2")), "¿Borrar también el mazo de Aweruk?", "el paso 2 es el del mazo");
  eq([await asistente(p).locator('input[name="suite-erase"]').count(), await asistente(p).locator("[data-typed]").count(), await asistente(p).locator("[data-sure]").count()], [0, 0, 0], "sin opción de borrar: ni radios, ni nombre que escribir, ni casilla");
  ok((await txt(asistente(p))).includes("El repaso de Aweruk se sincroniza con tu diccionario privado, así que desde aquí no se borra nada: solo se quita la lengua de la suite."), "y explica por qué: el repaso se sincroniza con su diccionario privado");
  await asistente(p).locator("[data-next]").click();   // no hay que escribir ni marcar nada
  eq([await asistente(p).locator(".suite-sum li").count(), await asistente(p).locator(".suite-bad").count(), await txt(asistente(p).locator("[data-go]"))], [1, 0, "Quitar Aweruk"], "el paso 3 solo resume quitarla, sin borrar y sin espera");
  eq(await asistente(p).locator("[data-go]").isDisabled(), false, "y se puede confirmar enseguida");
  await asistente(p).locator("[data-go]").click(); await p.waitForSelector("dialog.suite-remove [data-done]");
  eq(await txt(asistente(p).locator("p")), "Aweruk se ha quitado de la suite.", "el resultado no habla de mazos");
  await asistente(p).locator("[data-done]").click();
  eq([await lenguas(p), await guardada(p, "vocabulando:aw:perfil")], [LENGUAS.filter((c) => c !== "aw"), "guardado"], "sale de la pantalla de idiomas y lo suyo guardado en el navegador no se toca");
  await cerrarGestion(p);
  await p.evaluate(() => { location.hash = "#aw"; }); await p.waitForTimeout(300);
  ok(await p.evaluate(() => !document.getElementById("picker").hidden && document.getElementById("app").hidden), "abrir «#aw» a mano no entra en Aweruk: se queda en la pantalla de idiomas");
  await abrirGestion(p);
  await gestion(p).locator("[data-restore]").click();
  eq([(await lenguas(p)).includes("aw"), await p.evaluate(() => localStorage.getItem("idiomas:quitada:aw"))], [true, null], "y se recupera desde «Lenguas quitadas»");
  noErrors(p);
});

test("Modificar lenguas · quitar o recuperar en otra pestaña se nota al instante en las demás, y la lengua abierta vuelve a la pantalla de idiomas", async () => {
  const a = await open({ lang: "fr", seed: { fr: G.deck("fr", 3, false) } });
  await a.waitForSelector("#langBtn");
  const b = await a.context().newPage(); b.errs = []; b.on("pageerror", (e) => b.errs.push(String(e)));
  await b.goto(BASE + "Vocabulando.html"); await b.waitForSelector("#pickStreak .ps-txt");
  eq([await a.evaluate(() => location.hash), (await lenguas(b)).includes("fr")], ["#fr", true], "una pestaña tiene Francés abierto y la otra está en la pantalla de idiomas");
  await abrirGestion(b); await alPaso2(b, "fr"); await asistente(b).locator("[data-next]").click(); await asistente(b).locator("[data-go]").click();
  await b.waitForSelector("dialog.suite-remove [data-done]");
  await a.waitForFunction(() => location.hash === "");
  await a.waitForSelector("#pickStreak .ps-txt");
  eq([await a.evaluate(() => location.hash), await lenguas(a)], ["", LENGUAS.filter((c) => c !== "fr")], "la pestaña que tenía Francés abierto vuelve a la pantalla de idiomas, ya sin Francés");
  ok(await guardada(a, "vocabulando:data:fr") !== null, "y el mazo conservado sigue en el navegador");
  await asistente(b).locator("[data-done]").click(); await gestion(b).locator("[data-restore]").click();
  await a.waitForFunction(() => document.querySelector('#langGrid .lang-card[href="#fr"]'));
  eq(await lenguas(a), LENGUAS, "al recuperarla en la otra pestaña, vuelve a aparecer aquí sin recargar");
  noErrors(a); noErrors(b);
});

test("Modificar lenguas · las tarjetas se reparten en filas equilibradas, también al quitar una lengua", async () => {
  const p = await open({ seed: { fr: G.deck("fr", 2, false) } });
  await goPicker(p);
  // calculado a mano con la regla «los sobrantes se reparten por parejas equidistantes, desde el centro»:
  // 10 en 3 filas = 3+3+3 y 1 sobrante, que va a la fila central; 11 en 3 = 3+3+3 y 2 sobrantes, uno a cada extremo;
  // 10 con 3 por fila = 4 filas de 2 y 2 sobrantes, a las dos filas centrales; 5 con 2 por fila = 3 filas de 1 y 2 sobrantes, a los extremos
  eq(await p.evaluate(() => [[10, 4], [9, 4], [11, 4], [10, 3], [5, 2], [1, 4], [0, 4]].map(([n, c]) => SuiteLanguages.rowSizes(n, c))), [[3, 4, 3], [3, 3, 3], [4, 3, 4], [2, 3, 3, 2], [2, 1, 2], [1], []], "rowSizes reparte los sobrantes por parejas desde el centro");
  const filas = () => p.evaluate(() => { const g = document.getElementById("langGrid"), t = new Map(); Array.from(g.children).forEach((c) => { const y = Math.round(c.getBoundingClientRect().top); t.set(y, (t.get(y) || 0) + 1); }); return Array.from(t.keys()).sort((x, y) => x - y).map((y) => t.get(y)); });
  eq(await filas(), [3, 4, 3], "con las 10 lenguas, la pantalla las muestra en filas de 3, 4 y 3");
  await abrirGestion(p); await alPaso2(p, "fr"); await asistente(p).locator("[data-next]").click(); await asistente(p).locator("[data-go]").click();
  await p.waitForSelector("dialog.suite-remove [data-done]"); await asistente(p).locator("[data-done]").click(); await cerrarGestion(p);
  eq(await filas(), [3, 3, 3], "al quitar una, las 9 que quedan se reparten en 3 filas de 3");
  noErrors(p);
});

// =====================================================================================================================
// PORTADA (index.html de la raíz): sin selector de lengua; la lengua se elige dentro de cada web, y «Ver lenguas» va abajo del todo
// =====================================================================================================================
const portada = (o = {}) => openFile("index.html", { listo: ".app", ...o });
const verLenguas = async (p) => { await p.getByRole("button", { name: "Ver lenguas" }).click(); await p.waitForSelector("dialog.suite-manage[open]"); };

test("Portada · no pide lengua: las cuatro webs se abren sin idioma y «Ver lenguas» está abajo del todo", async () => {
  const p = await portada();
  eq(await p.locator(".app").evaluateAll((l) => l.map((a) => a.getAttribute("href"))), ["Vocabulando/Vocabulando.html", "Conjugario/index.html", "Declinario/index.html", "Mundario/index.html"], "las cuatro webs son enlaces directos, sin #idioma");
  eq(await p.locator("#chips, .lchip, .pick, .hint").count(), 0, "ya no hay selector de lengua ni aviso sobre él");
  ok(!/Abrir en|Cualquiera|Modificar lenguas/.test(await txt(p.locator("body"))), "ni «Abrir en», ni «Cualquiera», ni «Modificar lenguas» en el texto de la portada");
  eq(await p.getByRole("button", { name: "Ver lenguas" }).count(), 1, "hay un único botón «Ver lenguas»");
  const pos = await p.evaluate(() => {
    const b = document.querySelector(".suite-add").getBoundingClientRect(), cards = Array.from(document.querySelectorAll(".app")).map((a) => a.getBoundingClientRect().bottom), f = document.querySelector("footer").getBoundingClientRect();
    return { debajoDeTodas: b.top > Math.max(...cards), debajoDelPie: b.top >= f.bottom, centrado: Math.abs((b.left + b.right) / 2 - innerWidth / 2) < 2 };
  });
  eq(pos, { debajoDeTodas: true, debajoDelPie: true, centrado: true }, "el botón queda centrado, debajo de las cuatro aplicaciones y del pie, o sea, abajo del todo");
  // entrar en una web: no llega ninguna lengua elegida y es ella la que la pregunta
  await p.locator('.app[href^="Conjugario"]').click();
  await p.waitForSelector("#choices .choice");
  eq([p.url().endsWith("Conjugario/index.html"), await p.locator("#choices .choice").count()], [true, 10], "Conjugario se abre sin lengua (sin «#») y enseña las 10 para elegir ahí");
  noErrors(p);
});

test("Portada · «Ver lenguas» lista todas y permite quitar, recuperar y añadir, y las otras webs lo notan", async () => {
  const p = await portada();
  await verLenguas(p);
  eq(await gestion(p).locator("h2").innerText(), "Lenguas", "el botón abre la lista, titulada «Lenguas»");
  eq([await gestion(p).locator("[data-remove]").count(), await gestion(p).locator("[data-restore]").count(), await gestion(p).locator("[data-add]").count()], [10, 0, 1], "salen las 10 lenguas con «Eliminar…» y hay «+ Añadir lengua»");
  eq(await gestion(p).locator(".suite-list li .suite-fl svg, .suite-list li .suite-fl img").count(), 10, "cada una con su bandera");
  // quitar Francés: el asistente de tres pasos de siempre (aquí, sin borrar su mazo)
  await alPaso2(p, "fr"); await asistente(p).locator("[data-next]").click(); await asistente(p).locator("[data-go]").click();
  await p.waitForSelector("dialog.suite-remove [data-done]"); await asistente(p).locator("[data-done]").click();
  eq([await gestion(p).locator("[data-remove]").count(), await gestion(p).locator("h3").innerText(), await gestion(p).locator("[data-restore]").getAttribute("aria-label")], [9, "Lenguas quitadas", "Recuperar Francés"], "quitada: quedan 9 y aparece en «Lenguas quitadas» con «Recuperar»");
  await cerrarGestion(p);
  // y en otra web de la suite ya no se ofrece
  await p.locator('.app[href^="Declinario"]').click(); await p.waitForSelector("#choices .choice");
  eq(await p.locator("#choices .choice").count(), 9, "Declinario ofrece ya solo 9 lenguas");
  await p.goBack(); await p.waitForSelector(".app");
  await verLenguas(p);
  eq([await gestion(p).locator("[data-remove]").count(), await gestion(p).locator("[data-restore]").count()], [9, 1], "al volver a la portada la lista sigue con 9 y la quitada");
  await gestion(p).locator('[data-restore="fr"]').click();
  eq([await gestion(p).locator("[data-remove]").count(), await gestion(p).locator("h3").count()], [10, 0], "«Recuperar» la devuelve a las 10");
  // añadir una lengua propia
  await gestion(p).locator("[data-add]").click();
  const alta = p.locator('dialog[aria-labelledby="suite-heading"]');
  await alta.locator('[name="spanish"]').fill("Neerlandés"); await alta.locator('[name="native"]').fill("Nederlands"); await alta.locator('[name="code"]').fill("nl");
  await alta.locator('[type="submit"]').click();
  await p.waitForFunction(() => !document.querySelector('dialog[aria-labelledby="suite-heading"]').open);
  eq([await gestion(p).locator("[data-remove]").count(), await gestion(p).locator('[data-remove="nl"]').getAttribute("aria-label")], [11, "Eliminar… Neerlandés"], "añadida: 11 lenguas, con Neerlandés");
  await cerrarGestion(p);
  await p.locator('.app[href^="Mundario"]').click(); await p.waitForSelector("#choices .choice");
  eq(await p.locator("#choices .choice").count(), 11, "y Mundario ya la ofrece (11 lenguas)");
  noErrors(p);
});

test("Portada · en un móvil de 360 px el botón se ve entero y la página no se desborda, también en modo oscuro", async () => {
  const p = await portada({ viewport: { width: 360, height: 740 } });
  await p.click("#themeBtn");
  eq(await p.evaluate(() => document.documentElement.getAttribute("data-theme")), "dark", "el botón de tema pasa a oscuro");
  const caja = await p.getByRole("button", { name: "Ver lenguas" }).boundingBox();
  ok(caja.x >= 0 && caja.x + caja.width <= 360, "«Ver lenguas» cabe en el ancho de la pantalla");
  eq(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, "sin desbordamiento horizontal");
  await verLenguas(p);
  const d = await gestion(p).boundingBox();
  ok(d.x >= 0 && d.x + d.width <= 360, "y la lista de lenguas también cabe");
  noErrors(p);
});

test("Aweruk · aprobaciones, correcciones y perfiles sin conexión", async () => {
  const p = await open({ lang: "aw" });
  const project = {
    lex: [{id:"w1", form:"root", mean:"ejemplo", ex:"test sentence", exTr:"frase de prueba"},
      {id:"w2", form:"pending", mean:"pendiente"}],
    collab: {events:[{type:"propose", id:"p", entry:"w1", form:"root"},
      {type:"propose", id:"x", entry:"w2", form:"pending"}]},
    studyLemmas: {p:"lemma"}
  };
  let offline = false;
  const privateCalls = [];
  p.on("request", req => { if (/wiktionary|tatoeba|mymemory/i.test(req.url())) privateCalls.push(req.url()); });
  async function connectDevice(page, profile) {
    await page.route("https://api.github.com/**", r => offline ? r.abort() : r.fulfill({json:project}));
    eq(await page.locator("#awProfile").inputValue(), "", "un navegador nuevo pide elegir perfil");
    await page.selectOption("#awProfile", profile);
    await page.fill("#awToken", "test-key"); await page.click("#awConnect button");
    await page.waitForSelector("#awRefresh");
    ok(await page.locator("#awProfile").isHidden(), "el selector queda en la configuración");
  }
  await connectDevice(p, "gonzalo");
  await p.waitForSelector("#show"); await mazo(p);
  eq(await p.locator("li.row").count(), 1, "solo entra la raíz aprobada");
  eq(await txt(p.locator(".row-de")), "lemma", "se estudia el lema del diccionario");
  eq(await p.locator("[data-ipa], [data-edit], [data-del], [data-imp]").count(), 0, "mazo de solo lectura sin servicios externos");
  await study(p); await p.click('[data-mode="sentence"]'); await p.waitForSelector("#show");
  await p.click('[data-mode="rev"]'); await rateOnce(p, "Good");
  const before = await stored(p, "aw-gonzalo");
  eq(before.stats.reviewsTotal, 1, "Gonzalo tiene un repaso");
  const other = await open({lang:"aw"});
  await connectDevice(other, "maria");
  await study(other); await rateOnce(other,"Good");
  await other.reload(); await other.waitForSelector("#awRefresh");
  await other.click('.tab[data-tab="actividad"]');
  ok(await other.getByRole("heading", {name:"Progreso de María"}).isVisible(), "el dispositivo recuerda a María");
  const maria = await stored(other,"aw-maria");
  eq(Object.keys(maria.review), ["w1:word"], "la tarjeta inversa de Gonzalo no pasa a María");
  eq(await stored(other, "aw-gonzalo"), null, "el dispositivo de María solo guarda sus propios repasos");
  noErrors(other);
  project.studyLemmas.p = "corrected";
  await p.click("#awRefresh"); await mazo(p); await p.waitForFunction(() => document.querySelector(".row-de")?.textContent === "corrected");
  eq((await stored(p,"aw-gonzalo")).review,before.review,"la corrección conserva el historial FSRS");
  offline = true;
  await p.reload(); await p.waitForFunction(() => document.getElementById("awStatus").textContent.includes("última copia"));
  await mazo(p); eq(await txt(p.locator(".row-de")), "corrected", "la última versión se puede repasar sin red");
  offline = false;
  project.lex.push(
    {id:"v1", form:"base", legacyRoot:"base", mean:"saltar"},
    {id:"pron", form:"", irr:{singular:"test"}, mean:"yo"},
    {id:"stale", form:"otra", legacyRoot:"antes", mean:"cambiada"},
    {id:"empty", form:"", irr:{}, mean:"sin forma"}
  );
  project.studyCitations = {
    v1:{root:"base", lemma:"basefin"},
    pron:{cell:"singular", source:"test", lemma:"test"},
    stale:{root:"antes", lemma:"antesfin"},
    empty:{cell:"singular", source:"borrada", lemma:"borrada"}
  };
  await p.click("#awRefresh");
  await p.waitForFunction(() => document.querySelectorAll("li.row").length === 3);
  const updated = await stored(p, "aw-gonzalo");
  eq(updated.deck.map(e => e.deWord).sort(), ["basefin","corrected","test"], "se añaden el lema verbal histórico y el irregular vigente");
  eq(updated.review, before.review, "actualizar el mazo antiguo conserva sus repasos");
  eq(privateCalls, [], "ninguna consulta a servicios de vocabulario");
  noErrors(p);
});

(async () => {
  const filter = process.argv[2];
  await startServer(); browser = await chromium.launch(); const t0 = Date.now();
  for (const t of T) {
    if (filter && !t.name.toLowerCase().includes(filter.toLowerCase())) continue;
    console.log("\n" + t.name);
    try { await t.fn(); } catch (e) { fails++; console.log("   FALLA la prueba se interrumpió: " + (e && e.message ? e.message.split("\n")[0] : e)); }
    for (const c of ctxs) await c.close().catch(() => { }); ctxs = [];
  }
  await browser.close(); await stopServer();
  console.log("\n" + (fails ? fails + " FALLOS · " : "TODO OK · ") + passes + " comprobaciones correctas · " + Math.round((Date.now() - t0) / 1000) + " s");
  process.exit(fails ? 1 : 0);
})();
