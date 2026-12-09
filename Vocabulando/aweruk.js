/* Diccionario compartido de Aweruk. La credencial se usa solo con la API privada. */
window.AwerukStudy = (function () {
  "use strict";
  const prefix = "vocabulando:aw:";
  const url = "https://api.github.com/repos/GonzaloRosae/aweruk/contents/proyecto/compartido.json?ref=main";
  function read(key) {
    try { return localStorage.getItem(prefix + key); } catch (_) { return null; }
  }
  function write(key, value) {
    if (value === null) localStorage.removeItem(prefix + key);
    else localStorage.setItem(prefix + key, value);
  }
  function recordedLemma(entry, citation) {
    if (!citation || typeof citation.lemma !== "string") return "";
    if (entry.form) {
      if (entry.legacyRoot === entry.form && citation.root === entry.form) return citation.lemma;
    } else if (typeof citation.cell === "string" && citation.source && entry.irr?.[citation.cell] === citation.source) {
      return citation.lemma;
    }
    return "";
  }
  function cards(project) {
    const lemmas = project.studyLemmas;
    if (!lemmas || typeof lemmas !== "object" || Array.isArray(lemmas) ||
        !Array.isArray(project.lex) || !Array.isArray(project.collab?.events)) {
      throw new Error("Abre la versión actual de Aweruk y sincroniza el proyecto para preparar el repaso.");
    }
    const approved = new Map();
    for (const p of project.collab.events) {
      if (p.type === "propose" && typeof lemmas[p.id] === "string" && lemmas[p.id].trim()) {
        const form = project.collab.spellings?.[p.id]?.form ?? p.form;
        approved.set(p.entry + "\n" + norm(form), lemmas[p.id].trim());
      }
    }
    const deck = [];
    for (const e of project.lex) {
      const word = approved.get(e.id + "\n" + norm(e.form)) || recordedLemma(e, project.studyCitations?.[e.id]);
      if (!word || !e.mean?.trim()) continue;
      deck.push({ pos: e.pos, id: e.id, esWord: e.mean.trim(), deWord: word, esSent: (e.exTr || "").trim(),
        deSent: (e.ex || "").trim(), createdAt: Number(e.t) || 0 });
    }
    return deck;
  }
  function norm(s) { return String(s || "").normalize("NFC").trim().toLowerCase(); }
  function cachedDeck() {
    try { const deck = JSON.parse(read("deck")); return Array.isArray(deck) ? deck : null; }
    catch (_) { return null; }
  }
  let deck = cachedDeck(), message = "", busy = false, checked = 0;
  function status() {
    if (busy) return "Consultando el diccionario…";
    if (message) return message;
    if (!read("key")) return "Conecta el diccionario privado para cargar el vocabulario de repaso.";
    return deck ? deck.length + " palabras para repasar · última consulta " + new Date(Number(read("updated"))).toLocaleString("es") : "Pendiente de sincronizar.";
  }
  async function refresh(key, force) {
    const token = key || read("key");
    if (!token || busy || (!force && Date.now() - checked < 60000)) return;
    busy = true; checked = Date.now(); message = "";
    notify(false);
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 15000);
    let changed = false;
    try {
      if (!window.isSecureContext && location.protocol !== "file:") throw new Error("Abre Vocabulando por HTTPS para conectar la clave.");
      const res = await fetch(url, { headers: { Authorization: "Bearer " + token, Accept: "application/vnd.github.raw+json" },
        cache: "no-store", credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal: abort.signal });
      if (!res.ok) throw new Error([401,403,404].includes(res.status)
        ? "Revisa la clave y su permiso de lectura sobre el repositorio de Aweruk."
        : "GitHub no pudo entregar el diccionario (" + res.status + ").");
      const next = cards(await res.json());
      const raw = JSON.stringify(next);
      changed = raw !== JSON.stringify(deck);
      write("deck", raw);
      if (key) write("key", key);
      write("updated", String(Date.now()));
      deck = next;
    } catch (err) {
      message = (err.name === "TypeError" || err.name === "AbortError")
        ? "Sin conexión con GitHub." : err.message;
      if (deck) message += " Puedes repasar la última copia.";
    } finally {
      clearTimeout(timeout); busy = false; notify(changed);
    }
  }
  function notify(changed) {
    window.dispatchEvent(new CustomEvent("vocabulando:aw", { detail: { changed } }));
  }
  return {
    studyCards: () => (deck || []).slice(),
    refresh, status, connected: () => !!read("key"), busy: () => busy,
    profile() {
      const saved = read("profile");
      if (saved === "gonzalo" || saved === "maria") return saved;
      // Antes del selector inicial, una conexión sin elección explícita pertenecía a Gonzalo.
      return read("key") || deck ? "gonzalo" : "";
    },
    remember: p => write("profile", p),
    disconnect() { if (!busy) { write("key", null); message = ""; notify(false); } },
    apply(b) {
      if (!deck) return b;
      const paused = new Set(b.deck.filter(e => e.paused).map(e => e.id));
      b.deck = deck.map(e => paused.has(e.id) ? Object.assign({ paused: true }, e) : Object.assign({}, e));
      return b;
    }
  };
})();
