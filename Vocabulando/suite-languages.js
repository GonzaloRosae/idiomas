/* Registro local común a las cuatro salas y la portada. Una clave por idioma.
   Lenguas propias: idiomas:lengua:<código>. Lenguas quitadas de la suite (de serie o propias): idiomas:quitada:<código>.
   Quitar una lengua solo la oculta y se recupera desde «Modificar lenguas»; borrar su mazo es otra decisión, aparte y sin vuelta atrás. */
window.SuiteLanguages = (() => {
  'use strict';
  const prefix = 'idiomas:lengua:';
  const hiddenPrefix = 'idiomas:quitada:';
  // Lenguas de serie: nombre, nombre propio y archivo de su mazo en Vocabulando (el mismo que LANGS en Vocabulando.html).
  const BUILT_IN = {
    fr:['Francés','Français','frances'], it:['Italiano','Italiano','italiano'], pt:['Portugués','Português','portugues'],
    no:['Noruego','Norsk bokmål','noruego'], ca:['Catalán','Català','catalan'], pl:['Polaco','Polski','polaco'],
    en:['Inglés','English','ingles'], de:['Alemán','Deutsch','aleman'], aw:['Aweruk','Aweruk',''], el:['Griego','Ελληνικά','griego']
  };
  const builtIn = new Set(Object.keys(BUILT_IN));
  const iso = new Set(('aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu').split(' '));
  const languages = new Map(); // lenguas propias que se ven en la suite
  const stored = new Map();    // todas las propias, también las quitadas
  const hidden = new Set();    // códigos quitados de la suite
  let signature = '';
  function lsGet(key) { try { return localStorage.getItem(key); } catch (_) { return null; } }
  function validName(value) {
    return typeof value === 'string' && value.trim().length > 0 && value.length <= 64 && !/[<>\x00-\x1f]/.test(value);
  }
  function refresh() {
    const own = new Map(), off = new Set();
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key) continue;
        if (key.startsWith(hiddenPrefix)) {
          const code = key.slice(hiddenPrefix.length);
          if (builtIn.has(code) || iso.has(code)) off.add(code);
          continue;
        }
        if (!key.startsWith(prefix)) continue;
        const code = key.slice(prefix.length);
        if (builtIn.has(code) || !iso.has(code)) continue;
        let l;
        try { l = JSON.parse(localStorage.getItem(key)); } catch (_) { continue; }
        if (!l || l.code !== code || !validName(l.name) || !validName(l.native)) continue;
        if (l.image && !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(l.image)) continue;
        own.set(code, l);
      }
    } catch (_) { /* La selección incorporada funciona sin almacenamiento. */ }
    const sig = Array.from(own.values()).map(l => [l.code, l.created, l.name, l.native, (l.image || '').length].join('|')).sort().join(';') +
      '#' + Array.from(off).sort().join(',');
    if (sig === signature) return;
    signature = sig;
    stored.clear(); languages.clear(); hidden.clear();
    off.forEach(c => hidden.add(c));
    own.forEach((l, c) => { stored.set(c, l); if (!off.has(c)) languages.set(c, l); });
    window.dispatchEvent(new Event('suite-languages'));
  }
  refresh();
  window.addEventListener('storage', refresh);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  function all() {
    return Array.from(languages.values()).sort((a,b) => a.created - b.created || a.code.localeCompare(b.code));
  }
  // ¿Se ve esta lengua en la suite? (de serie y no quitada, o propia y no quitada)
  function shown(code) { return builtIn.has(code) ? !hidden.has(code) : languages.has(code); }
  // Las lenguas que se ven, en el orden de la sala: primero las de serie de `list`, luego las propias.
  function order(list) { return list.filter(shown).concat(all().map(l => l.code)); }
  // Nombre y nombre propio de cualquier lengua, se vea o esté quitada.
  function info(code) {
    if (BUILT_IN[code]) return {code, name:BUILT_IN[code][0], native:BUILT_IN[code][1]};
    const l = stored.get(code);
    return l ? {code, name:l.name, native:l.native} : null;
  }
  function flag(l, css = 'flag') {
    const start = '<svg class="' + css + '" viewBox="0 0 30 20" aria-hidden="true">';
    if (l.image) return start + '<image width="30" height="20" preserveAspectRatio="xMidYMid slice" href="' + l.image + '"/></svg>';
    const designs = {ro:['#002b7f','#fcd116','#ce1126'], ga:['#169b62','#fff','#ff883e'], nl:['#ae1c28','#fff','#21468b'], ru:['#fff','#0039a6','#d52b1e'], hu:['#ce2939','#fff','#477050'], et:['#4891d9','#151515','#fff']};
    if (l.code === 'ja') return start + '<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="6" fill="#bc002d"/></svg>';
    if (designs[l.code]) {
      const vertical = ['ro','ga'].includes(l.code);
      return start + designs[l.code].map((c,i) => '<rect fill="' + c + '" x="' + (vertical ? 10*i : 0) + '" y="' + (vertical ? 0 : 20*i/3) + '" width="' + (vertical ? 10 : 30) + '" height="' + (vertical ? 20 : 6.7) + '"/>').join('') + '</svg>';
    }
    const hue = ((l.code.charCodeAt(0)*26+l.code.charCodeAt(1))*137)%360;
    return start + '<rect width="30" height="20" fill="hsl('+hue+',48%,34%)"/><path d="M0 16L24 0h6v4L6 20H0z" fill="hsl('+((hue+45)%360)+',70%,67%)"/><circle cx="8" cy="6" r="3" fill="white"/></svg>';
  }
  // Reparte los sobrantes por parejas equidistantes, desde el centro.
  function rowSizes(n, cap) {
    if (!n) return [];
    const rows = Math.max(1, Math.floor(Math.sqrt(n)), Math.ceil(n / cap));
    const sizes = Array(rows).fill(Math.floor(n / rows));
    let extra = n % rows;
    const mid = Math.floor(rows / 2);
    if (extra % 2) { sizes[mid]++; extra--; }
    for (let left = mid - 1, right = rows % 2 ? mid + 1 : mid; extra > 0; left--, right++) {
      if (sizes[right] > Math.floor(n / rows)) right++;
      sizes[left]++; sizes[right]++; extra -= 2;
    }
    return sizes;
  }
  const cardSequence = new WeakMap();
  function layout(grid) {
    const width = grid.clientWidth;
    if (!width || !grid.children.length) return;
    const cap = Math.max(1, Math.floor((width + 12) / (window.innerWidth <= 640 ? 250 : 170)));
    const sizes = rowSizes(grid.children.length, cap);
    grid.style.setProperty('--suite-column-gap', getComputedStyle(grid).columnGap);
    const cards = Array.from(grid.children);
    cards.forEach((card, i) => { if (!cardSequence.has(card)) cardSequence.set(card, i); });
    const original = cards.slice().sort((a,b) => cardSequence.get(a) - cardSequence.get(b));
    const base = Math.floor(cards.length / sizes.length);
    let surplus = base * sizes.length;
    const ordered = [];
    sizes.forEach((size,row) => {
      const line = original.slice(row*base,(row+1)*base);
      if (size > base) line.push(original[surplus++]);
      for (const card of line) {
        card.style.setProperty('--suite-row-size', size);
        ordered.push(card);
      }
    });
    if (ordered.some((card,i) => card !== cards[i])) grid.replaceChildren(...ordered);
  }
  function observe(grid) {
    grid.classList.add('suite-rows');
    new ResizeObserver(() => layout(grid)).observe(grid);
    new MutationObserver(() => layout(grid)).observe(grid,{childList:true});
    layout(grid);
  }
  async function thumbnail(file) {
    if (!file) return '';
    if (!['image/png','image/jpeg','image/webp'].includes(file.type)) throw Error('Elige una imagen PNG, JPG o WebP.');
    let img, url;
    try {
      if (typeof createImageBitmap === 'function') img = await createImageBitmap(file);
      else {
        url = URL.createObjectURL(file);
        img = new Image(); img.src = url; await img.decode();
      }
      const canvas = document.createElement('canvas'); canvas.width=150; canvas.height=100;
      const scale = Math.max(150/img.width,100/img.height);
      canvas.getContext('2d').drawImage(img,(150-img.width*scale)/2,(100-img.height*scale)/2,img.width*scale,img.height*scale);
      return canvas.toDataURL('image/png');
    } finally { if (url) URL.revokeObjectURL(url); if (img && img.close) img.close(); }
  }

  // ---- el mazo de cada lengua ----
  // Lo guarda Vocabulando: una copia en este navegador (vocabulando:data:<código>) y, si eligió carpeta, un archivo por lengua en ella
  // (el asa de la carpeta está en IndexedDB «vocabulando», clave «dir»). Las lenguas propias tienen además fichas en las otras tres salas.
  const ROOMS = ['Conjugario','Declinario','Mundario'];
  function deckFile(code) { return (BUILT_IN[code] ? BUILT_IN[code][2] : 'idioma-' + code) + '.json'; }
  function fichasKey(room, code) { return 'idiomas:fichas:' + room + ':' + code; }
  function countRows(text) { // entradas de un mazo o filas de una lista de fichas; null si no hay nada legible
    try { const d = JSON.parse(text); return Array.isArray(d) ? d.length : d && Array.isArray(d.deck) ? d.deck.length : null; }
    catch (_) { return null; }
  }
  function folderHandle() {
    return new Promise(res => {
      if (!window.indexedDB || !window.showDirectoryPicker) return res(null);
      let r;
      try { r = indexedDB.open('vocabulando', 1); } catch (_) { return res(null); }
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onerror = () => res(null);
      r.onsuccess = () => {
        const db = r.result;
        try {
          const q = db.transaction('kv').objectStore('kv').get('dir');
          q.onsuccess = () => { res(q.result || null); db.close(); };
          q.onerror = () => { res(null); db.close(); };
        } catch (_) { res(null); db.close(); }
      };
    });
  }
  async function folderAccess(dir, ask) {
    const o = {mode:'readwrite'};
    try {
      let p = await dir.queryPermission(o);
      if (p === 'prompt' && ask) p = await dir.requestPermission(o);
      return p;
    } catch (_) { return 'denied'; }
  }
  // Qué hay guardado de una lengua. ask: pedir permiso para la carpeta (solo justo después de un clic).
  async function inspect(code, ask) {
    const r = {code, file:deckFile(code), folder:'', access:'none', dir:null, fileText:'', fileEntries:null, fileMissing:false, fileError:false,
      cacheEntries:countRows(lsGet('vocabulando:data:' + code)), dirty:lsGet('vocabulando:dirty:' + code) === '1', fichas:0, fichasRooms:[]};
    if (!builtIn.has(code)) ROOMS.forEach(room => { const n = countRows(lsGet(fichasKey(room, code))); if (n) { r.fichas += n; r.fichasRooms.push(room); } });
    const dir = await folderHandle();
    if (dir) {
      r.dir = dir; r.folder = dir.name || 'de datos'; // la presencia la marca r.dir, no el nombre
      r.access = await folderAccess(dir, ask);
      if (r.access === 'granted') {
        try {
          r.fileText = await (await (await dir.getFileHandle(r.file)).getFile()).text();
          r.fileEntries = r.fileText.trim() ? countRows(r.fileText) : 0;
          if (r.fileEntries === null) r.fileError = true;
        } catch (e) {
          if (e && e.name === 'NotFoundError') { r.fileMissing = true; r.fileEntries = 0; } else r.fileError = true;
        }
      }
    }
    return r;
  }
  function download(name, text) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], {type:'application/json'}));
    a.download = name; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }
  // Descarga lo que haya de la lengua (el mazo se puede volver a cargar en Vocabulando con «Cargar mazos»). Devuelve cuántos archivos.
  async function backup(code) {
    const r = await inspect(code, true), stamp = new Date().toISOString().slice(0,10);
    const cache = lsGet('vocabulando:data:' + code);
    const deck = r.dirty && cache ? cache : (r.fileText.trim() ? r.fileText : cache); // la copia del navegador manda si tiene cambios sin guardar
    let n = 0;
    if (deck) { download('vocabulando-' + code + '-copia-' + stamp + '.json', deck); n++; }
    if (r.fichas) {
      const o = {};
      ROOMS.forEach(room => { const t = lsGet(fichasKey(room, code)); if (t) { try { o[room] = JSON.parse(t); } catch (_) { o[room] = t; } } });
      download('fichas-' + code + '-copia-' + stamp + '.json', JSON.stringify(o, null, 1)); n++;
    }
    return n;
  }
  // Borra el mazo para siempre: primero el archivo de la carpeta (lo que más puede fallar) y solo si sale bien, lo del navegador.
  async function eraseDeck(code) {
    const r = await inspect(code, true);
    if (r.dir && r.access !== 'granted') throw Error('No hay permiso para escribir en tu carpeta «' + r.folder + '», así que no se ha quitado ni borrado nada. Abre Vocabulando, pulsa «Reconectar» y vuelve a intentarlo.');
    if (r.dir && !r.fileMissing) {
      try { await r.dir.removeEntry(r.file); }
      catch (e) { if (!e || e.name !== 'NotFoundError') throw Error('No se pudo borrar ' + r.file + ' de tu carpeta «' + r.folder + '», así que no se ha quitado ni borrado nada.'); }
    }
    localStorage.removeItem('vocabulando:data:' + code);
    localStorage.removeItem('vocabulando:dirty:' + code);
    ROOMS.forEach(room => localStorage.removeItem(fichasKey(room, code)));
  }

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]); }
  function fold(s) { return String(s || '').trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' '); }
  function plural(n, one, many) { return n + ' ' + (n === 1 ? one : many); }

  // opts.flag(código) → HTML de la bandera de una lengua de serie, tal como la pinta cada sala.
  // opts.label → texto del botón que abre la lista (por defecto «Modificar lenguas»); opts.title → título de esa lista (el mismo por defecto).
  function mount(anchor, grid, opts = {}) {
    if (grid) observe(grid);
    const flagOf = code => {
      const l = stored.get(code);
      if (l) return flag(l);
      return (opts.flag && opts.flag(code)) || '<span class="suite-code">' + esc(code.toUpperCase()) + '</span>';
    };
    const manageBtn = document.createElement('button');
    manageBtn.type='button'; manageBtn.className='suite-add'; manageBtn.textContent=opts.label || 'Modificar lenguas';
    anchor.after(manageBtn);

    // ---- añadir una lengua propia ----
    const dialog = document.createElement('dialog');
    dialog.className='suite-dialog'; dialog.setAttribute('aria-labelledby','suite-heading');
    dialog.innerHTML = '<form><h2 id="suite-heading">Añadir lengua</h2><label>Nombre en español<input name="spanish" maxlength="64" required></label><label>Nombre en la propia lengua<input name="native" maxlength="64" required></label><label>Código ISO de dos letras<input name="code" maxlength="2" pattern="[A-Za-z]{2}" placeholder="ro" required></label><label>Bandera opcional<input name="image" type="file" accept="image/png,image/jpeg,image/webp"></label><div class="suite-preview">La bandera se genera automáticamente.</div><p role="alert"></p><footer><button type="button">Cancelar</button><button type="submit">Añadir a la suite</button></footer></form>';
    document.body.append(dialog);
    const form=dialog.querySelector('form'), fields=form.elements, preview=form.querySelector('.suite-preview'), error=form.querySelector('[role=alert]');
    let imagePromise=Promise.resolve('');
    const code = () => fields.code.value.trim().toLowerCase();
    async function showPreview() {
      const pending=imagePromise;
      try {
        const image=await pending;
        if (pending!==imagePromise) return;
        preview.textContent = image ? 'Bandera seleccionada' : 'Bandera automática';
        if (image || /^[a-z]{2}$/.test(code())) preview.insertAdjacentHTML('afterbegin',flag({code:code(),image}));
      } catch (_) { if(pending===imagePromise) preview.textContent='No se pudo leer la imagen.'; }
    }
    fields.code.oninput=showPreview;
    fields.image.onchange=() => { imagePromise=thumbnail(fields.image.files[0]); showPreview(); };
    function openAdd() { form.reset(); imagePromise=Promise.resolve(''); error.textContent=''; showPreview(); dialog.showModal(); fields.spanish.focus(); }
    function afterAdd() { const b = manage.open && manage.querySelector('[data-add]'); (b || manageBtn).focus(); }
    form.querySelector('button').onclick=() => { dialog.close(); afterAdd(); };
    const quitada = 'Esa lengua está quitada de la suite: recupérala en «Lenguas quitadas», dentro de «Modificar lenguas».';
    form.onsubmit=async e => {
      e.preventDefault();
      const submit=form.querySelector('[type=submit]'); submit.disabled=true;
      try {
        refresh();
        const l={code:code(),name:fields.spanish.value.trim(),native:fields.native.value.trim(),image:await imagePromise,created:Date.now()};
        if (!validName(l.name)||!validName(l.native)) throw Error('Introduce ambos nombres sin etiquetas HTML.');
        if (builtIn.has(l.code)) throw Error(hidden.has(l.code) ? quitada : 'Ese código ya pertenece a una lengua de la suite.');
        if (!iso.has(l.code)) throw Error('Introduce un código de idioma ISO 639-1 válido.');
        function save() {
          if (localStorage.getItem(prefix+l.code)) throw Error(hidden.has(l.code) ? quitada : 'Ya existe una lengua con ese código.');
          localStorage.setItem(prefix+l.code,JSON.stringify(l));
        }
        if (navigator.locks) await navigator.locks.request(prefix+l.code,save); else save();
        refresh(); dialog.close(); afterAdd();
      } catch (err) { error.textContent=err.name==='QuotaExceededError' ? 'El navegador no tiene espacio para guardar la lengua.' : err.message; }
      finally { submit.disabled=false; }
    };

    // ---- «Modificar lenguas»: las que se ven (con «Eliminar…») y las quitadas (con «Recuperar») ----
    const manage = document.createElement('dialog');
    manage.className='suite-dialog suite-manage'; manage.setAttribute('aria-labelledby','suite-manage-heading');
    document.body.append(manage);
    function row(code, action, label) {
      const i = info(code);
      return '<li><span class="suite-fl">' + flagOf(code) + '</span><span class="suite-nm"><b>' + esc(i.name) + '</b><small>' + esc(i.native) + '</small></span>' +
        '<button type="button" data-' + action + '="' + code + '" aria-label="' + esc(label + ' ' + i.name) + '">' + label + '</button></li>';
    }
    function renderManage() {
      const visible = order(Object.keys(BUILT_IN));
      const off = Object.keys(BUILT_IN).concat(Array.from(stored.keys())).filter(c => hidden.has(c) && info(c));
      manage.innerHTML = '<h2 id="suite-manage-heading">' + esc(opts.title || 'Modificar lenguas') + '</h2>' +
        '<p class="suite-sub">Los cambios valen para toda la suite (Vocabulando, Conjugario, Declinario, Mundario y la portada) en este navegador.</p>' +
        (visible.length ? '<ul class="suite-list">' + visible.map(c => row(c, 'remove', 'Eliminar…')).join('') + '</ul>' : '<p>No queda ninguna lengua en la suite.</p>') +
        '<button type="button" class="suite-more" data-add>+ Añadir lengua</button>' +
        (off.length ? '<h3>Lenguas quitadas</h3><p class="suite-sub">No se ven en la suite. Si no borraste su mazo, al recuperarlas vuelve tal cual.</p>' +
          '<ul class="suite-list">' + off.map(c => row(c, 'restore', 'Recuperar')).join('') + '</ul>' : '') +
        '<footer><button type="button" data-close>Cerrar</button></footer>';
    }
    manage.addEventListener('click', e => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.hasAttribute('data-close')) manage.close();
      else if (b.hasAttribute('data-add')) openAdd();
      else if (b.dataset.remove) startRemoval(b.dataset.remove);
      else if (b.dataset.restore) {
        const c = b.dataset.restore;
        try { localStorage.removeItem(hiddenPrefix + c); } catch (_) { /* sin almacenamiento no había nada quitado */ }
        refresh(); renderManage();
        const again = manage.querySelector('[data-remove="' + c + '"]');
        (again || manage.querySelector('[data-close]')).focus();
      }
    });
    manageBtn.onclick = () => { refresh(); renderManage(); manage.showModal(); };
    window.addEventListener('suite-languages', () => { if (manage.open && !wiz.open) renderManage(); });

    // ---- eliminar una lengua: tres pasos (quitarla · qué hacer con su mazo · confirmación) y el resultado ----
    const wiz = document.createElement('dialog');
    wiz.className='suite-dialog suite-remove'; wiz.setAttribute('aria-labelledby','suite-remove-heading');
    document.body.append(wiz);
    let job = null, timer = 0;
    function startRemoval(c) {
      const i = info(c);
      if (!i) return;
      job = {code:c, i, step:1, erase:false, typed:'', sure:false, deck:null, busy:false, report:null};
      if (c !== 'aw') inspect(c, false).then(r => { if (job && job.code === c) { job.deck = r; fillDeck(); updateStep2(); } });
      draw(); wiz.showModal();
      wiz.querySelector('[data-x]').focus();
    }
    function deckLines(d) {
      if (!d) return ['Mirando qué hay guardado de esta lengua…'];
      const out = [];
      if (d.folder) {
        if (d.access !== 'granted') out.push('Tu carpeta de datos es «' + d.folder + '», pero ahora no hay permiso para mirarla' + (d.access === 'prompt' ? ': se pedirá si eliges borrar el mazo.' : '. Ábrela desde Vocabulando («Reconectar») para poder borrar el mazo.'));
        else if (d.fileError) out.push('En tu carpeta «' + d.folder + '» está ' + d.file + ', pero no se ha podido leer.');
        else if (d.fileMissing) out.push('En tu carpeta «' + d.folder + '» no hay archivo ' + d.file + '.');
        else out.push('En tu carpeta «' + d.folder + '»: ' + plural(d.fileEntries, 'entrada', 'entradas') + ' (' + d.file + ').');
      } else out.push('Vocabulando no tiene carpeta de datos en este navegador: el mazo solo se guarda aquí.');
      if (d.cacheEntries !== null) out.push('Copia en este navegador: ' + plural(d.cacheEntries, 'entrada', 'entradas') + (d.dirty ? ', con cambios que aún no están en la carpeta.' : '.'));
      if (d.fichas) out.push('Fichas propias en ' + d.fichasRooms.join(', ') + ': ' + d.fichas + '.');
      if (!d.fichas && !d.fileEntries && !d.cacheEntries && !d.fileError && !(d.folder && d.access !== 'granted')) out.push('No hay entradas guardadas de esta lengua.');
      return out;
    }
    function deckSummary(d) {
      const parts = [];
      if (d && d.folder && !d.fileMissing) parts.push((d.fileError || d.fileEntries === null ? 'el archivo ' : plural(d.fileEntries, 'entrada', 'entradas') + ' del archivo ') + d.file + ' de tu carpeta «' + d.folder + '»');
      if (d && d.cacheEntries !== null) parts.push('la copia de este navegador (' + plural(d.cacheEntries, 'entrada', 'entradas') + ')');
      if (d && d.fichas) parts.push(plural(d.fichas, 'ficha', 'fichas') + ' de ' + d.fichasRooms.join(', '));
      return parts.length ? parts.join(', ') + ', con sus repasos y estadísticas' : 'no hay entradas guardadas, pero se limpiará cualquier resto';
    }
    const needsAccess = () => !!(job.deck && job.deck.folder && job.deck.access !== 'granted');
    function step2Ready() {
      if (!job.erase || job.code === 'aw') return true;
      return !!job.deck && !needsAccess() && fold(job.typed) === fold(job.i.name) && job.sure;
    }
    function fillDeck() {
      const box = wiz.querySelector('.suite-deck');
      if (box && job) box.innerHTML = deckLines(job.deck).map(t => '<p>' + esc(t) + '</p>').join('');
    }
    function updateStep2() {
      if (!job || job.step !== 2) return;
      const danger = wiz.querySelector('.suite-danger'), perm = wiz.querySelector('.suite-perm'), next = wiz.querySelector('[data-next]');
      if (danger) danger.hidden = !job.erase;
      if (perm) perm.hidden = !(job.erase && needsAccess());
      if (next) next.disabled = !step2Ready();
    }
    async function askAccess() {
      const c = job.code, r = await inspect(c, true); // viene de un clic: el navegador puede preguntar
      if (job && job.code === c) { job.deck = r; fillDeck(); updateStep2(); }
    }
    function draw() {
      clearInterval(timer);
      const c = job.code, name = esc(job.i.name), cancel = '<button type="button" data-x>Cancelar</button>';
      const erase = job.erase && c !== 'aw';
      let h;
      if (job.step === 1) {
        h = '<h2 id="suite-remove-heading">¿Eliminar ' + name + ' de la suite?</h2>' +
          '<p class="suite-who"><span class="suite-fl">' + flagOf(c) + '</span><span><b>' + name + '</b><small>' + esc(job.i.native) + '</small></span></p>' +
          '<p>Dejará de aparecer en Vocabulando, Conjugario, Declinario, Mundario y la portada de este navegador.</p>' +
          '<p>Este paso, por sí solo, no borra nada: podrás recuperarla desde «Modificar lenguas». En el siguiente decides qué hacer con su mazo.</p>' +
          '<footer>' + cancel + '<button type="button" data-next>Continuar</button></footer>';
      } else if (job.step === 2) {
        h = '<h2 id="suite-remove-heading">¿Borrar también el mazo de ' + name + '?</h2>' +
          (c === 'aw' ? '<p>El repaso de Aweruk se sincroniza con tu diccionario privado, así que desde aquí no se borra nada: solo se quita la lengua de la suite.</p>' :
          '<div class="suite-deck" aria-live="polite"></div>' +
          '<fieldset class="suite-choice"><legend>Qué hacer con sus entradas</legend>' +
          '<label><input type="radio" name="suite-erase" value="keep"' + (job.erase ? '' : ' checked') + '><span><b>Conservar el mazo</b><small>Las entradas, sus repasos y estadísticas se quedan guardados. Si recuperas la lengua, vuelven tal cual.</small></span></label>' +
          '<label><input type="radio" name="suite-erase" value="erase"' + (job.erase ? ' checked' : '') + '><span><b>Borrar el mazo para siempre</b><small>Se borran sus entradas con sus repasos y estadísticas' + (builtIn.has(c) ? '' : ', y tus fichas de esta lengua en Conjugario, Declinario y Mundario') + '.</small></span></label></fieldset>' +
          '<div class="suite-danger" hidden>' +
          '<p><strong>Esta decisión es irreversible.</strong> No hay papelera ni forma de deshacerla: la suite no guarda ninguna otra copia.</p>' +
          '<p class="suite-perm" hidden>Para borrar el mazo hace falta permiso para escribir en tu carpeta de datos. <button type="button" data-perm>Dar permiso</button></p>' +
          '<p><button type="button" data-backup>Descargar una copia antes de borrar</button></p><p class="suite-backup" role="status"></p>' +
          '<label>Para confirmar, escribe el nombre de la lengua: <b>' + esc(job.i.name.toLowerCase()) + '</b><input data-typed autocomplete="off" spellcheck="false"></label>' +
          '<label class="suite-check"><input type="checkbox" data-sure><span>Entiendo que el mazo de ' + name + ' se borrará para siempre y que no se podrá recuperar.</span></label></div>') +
          '<footer><button type="button" data-back>Atrás</button>' + cancel + '<button type="button" data-next>Continuar</button></footer>';
      } else if (job.step === 3) {
        h = '<h2 id="suite-remove-heading">Último paso: confírmalo</h2><p>Vas a hacer esto:</p><ul class="suite-sum">' +
          '<li>Quitar <b>' + name + '</b> de toda la suite. <small>Se puede deshacer desde «Modificar lenguas».</small></li>' +
          (erase ? '<li class="suite-bad">Borrar su mazo: ' + esc(deckSummary(job.deck)) + '. <strong>No se puede deshacer.</strong></li>' : c === 'aw' ? '' : '<li>Conservar su mazo tal como está.</li>') +
          '</ul><p role="alert"></p><footer><button type="button" data-back>Atrás</button>' + cancel +
          '<button type="button" data-go' + (erase ? ' class="suite-danger-btn"' : '') + '>' + (erase ? 'Eliminar y borrar el mazo' : 'Quitar ' + name) + '</button></footer>';
      } else {
        const r = job.report;
        h = r.ok
          ? '<h2 id="suite-remove-heading">Hecho</h2><p>' + name + ' se ha quitado de la suite' + (r.erased ? ' y su mazo se ha borrado.' : c === 'aw' ? '.' : '. Su mazo sigue guardado: si la recuperas, vuelve tal cual.') + '</p>'
          : '<h2 id="suite-remove-heading">No se ha podido eliminar</h2><p role="alert">' + esc(r.msg) + '</p>';
        h += '<footer><button type="button" data-done>Cerrar</button></footer>';
      }
      wiz.innerHTML = h;
      if (job.step === 2 && c !== 'aw') {
        fillDeck();
        wiz.querySelector('[data-typed]').value = job.typed;
        wiz.querySelector('[data-sure]').checked = job.sure;
        updateStep2();
      }
      if (job.step === 3 && erase) { // el botón definitivo se activa a los 5 segundos
        const go = wiz.querySelector('[data-go]'), label = go.textContent;
        let s = 5;
        go.disabled = true; go.textContent = label + ' (' + s + ')';
        timer = setInterval(() => {
          if (--s > 0) { go.textContent = label + ' (' + s + ')'; return; }
          clearInterval(timer); go.disabled = false; go.textContent = label;
        }, 1000);
      }
      (wiz.querySelector('[data-done]') || wiz.querySelector('[data-x]')).focus();
    }
    async function execute() {
      const c = job.code, erase = job.erase && c !== 'aw', alert = wiz.querySelector('[role=alert]');
      job.busy = true;
      wiz.querySelectorAll('button').forEach(b => { b.disabled = true; });
      alert.textContent = erase ? 'Borrando el mazo…' : 'Quitando la lengua…';
      let erased = false;
      try {
        if (erase) { await eraseDeck(c); erased = true; }
        localStorage.setItem(hiddenPrefix + c, JSON.stringify({code:c, at:Date.now()}));
        job.report = {ok:true, erased};
      } catch (err) {
        const msg = err && err.name === 'QuotaExceededError' ? 'El navegador no tiene espacio para guardar el cambio.' : (err && err.message) || 'Error desconocido.';
        job.report = {ok:false, msg: msg + (erased ? ' El mazo sí se ha borrado, pero la lengua sigue en la suite.' : '')};
      }
      job.busy = false; job.step = 4;
      refresh(); draw();
    }
    wiz.addEventListener('click', async e => {
      const b = e.target.closest('button');
      if (!b || !job || b.disabled) return;
      if (b.hasAttribute('data-x') || b.hasAttribute('data-done')) { wiz.close(); wizClosed(); }
      else if (b.hasAttribute('data-back')) { job.step--; draw(); }
      else if (b.hasAttribute('data-next')) { if (job.step === 2 && !step2Ready()) return; job.step++; draw(); }
      else if (b.hasAttribute('data-perm')) askAccess();
      else if (b.hasAttribute('data-go')) execute();
      else if (b.hasAttribute('data-backup')) {
        const out = wiz.querySelector('.suite-backup');
        b.disabled = true; out.textContent = 'Preparando la copia…';
        try {
          const n = await backup(job.code);
          out.textContent = n ? (n === 1 ? 'Copia descargada.' : 'Copias descargadas.') + ' Comprueba que está en tu carpeta de descargas antes de seguir.' : 'No hay nada guardado que copiar.';
        } catch (_) { out.textContent = 'No se pudo preparar la copia.'; }
        b.disabled = false;
      }
    });
    wiz.addEventListener('change', e => {
      if (!job) return;
      const t = e.target;
      if (t.name === 'suite-erase') {
        job.erase = t.value === 'erase';
        if (!job.erase) { job.typed = ''; job.sure = false; wiz.querySelector('[data-typed]').value = ''; wiz.querySelector('[data-sure]').checked = false; }
        updateStep2();
        if (job.erase && job.deck && job.deck.access === 'prompt') askAccess(); // el clic en la opción permite pedir permiso a la carpeta
      } else if (t.matches('[data-sure]')) { job.sure = t.checked; updateStep2(); }
    });
    wiz.addEventListener('input', e => { if (job && e.target.matches('[data-typed]')) { job.typed = e.target.value; updateStep2(); } });
    wiz.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('[data-typed]')) e.preventDefault(); });
    wiz.addEventListener('cancel', e => { if (job && job.busy) e.preventDefault(); });
    // al cerrar el asistente, la lista se redibuja enseguida (el evento «close» llega con retraso: solo cubre la tecla Esc)
    function wizClosed() {
      clearInterval(timer); job = null;
      if (manage.open) { renderManage(); manage.querySelector('[data-close]').focus(); }
    }
    wiz.addEventListener('close', () => { if (job) wizClosed(); });
  }
  return {all, get:code=>languages.get(code), shown, order, flag, mount, rowSizes};
})();
