/* Registro local común a las cuatro salas y la portada. Una clave por idioma. */
window.SuiteLanguages = (() => {
  'use strict';
  const prefix = 'idiomas:lengua:';
  const builtIn = new Set('fr it pt no ca pl en de aw el'.split(' '));
  const iso = new Set(('aa ab ae af ak am an ar as av ay az ba be bg bh bi bm bn bo br bs ca ce ch co cr cs cu cv cy da de dv dz ee el en eo es et eu fa ff fi fj fo fr fy ga gd gl gn gu gv ha he hi ho hr ht hu hy hz ia id ie ig ii ik io is it iu ja jv ka kg ki kj kk kl km kn ko kr ks ku kv kw ky la lb lg li ln lo lt lu lv mg mh mi mk ml mn mr ms mt my na nb nd ne ng nl nn no nr nv ny oc oj om or os pa pi pl ps pt qu rm rn ro ru rw sa sc sd se sg si sk sl sm sn so sq sr ss st su sv sw ta te tg th ti tk tl tn to tr ts tt tw ty ug uk ur uz ve vi vo wa wo xh yi yo za zh zu').split(' '));
  const languages = new Map();
  function validName(value) {
    return typeof value === 'string' && value.trim().length > 0 && value.length <= 64 && !/[<>\x00-\x1f]/.test(value);
  }
  function refresh() {
    let changed = false;
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (!key || !key.startsWith(prefix)) continue;
        const code = key.slice(prefix.length);
        if (languages.has(code) || builtIn.has(code) || !iso.has(code)) continue;
        let l;
        try { l = JSON.parse(localStorage.getItem(key)); } catch (_) { continue; }
        if (!l || l.code !== code || !validName(l.name) || !validName(l.native)) continue;
        if (l.image && !/^data:image\/png;base64,[A-Za-z0-9+/=]+$/.test(l.image)) continue;
        languages.set(code, l);
        changed = true;
      }
    } catch (_) { /* La selección incorporada funciona sin almacenamiento. */ }
    if (changed) window.dispatchEvent(new Event('suite-languages'));
  }
  refresh();
  window.addEventListener('storage', refresh);
  window.addEventListener('pageshow', refresh);
  window.addEventListener('focus', refresh);
  function all() {
    return Array.from(languages.values()).sort((a,b) => a.created - b.created || a.code.localeCompare(b.code));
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
  function mount(anchor, grid) {
    if (grid) observe(grid);
    const add = document.createElement('button');
    add.type='button'; add.className='suite-add'; add.textContent='+ Añadir lengua';
    anchor.after(add);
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
    add.onclick=() => { form.reset(); imagePromise=Promise.resolve(''); error.textContent=''; showPreview(); dialog.showModal(); fields.spanish.focus(); };
    form.querySelector('button').onclick=() => dialog.close();
    form.onsubmit=async e => {
      e.preventDefault();
      const submit=form.querySelector('[type=submit]'); submit.disabled=true;
      try {
        const l={code:code(),name:fields.spanish.value.trim(),native:fields.native.value.trim(),image:await imagePromise,created:Date.now()};
        if (!validName(l.name)||!validName(l.native)) throw Error('Introduce ambos nombres sin etiquetas HTML.');
        if (builtIn.has(l.code)) throw Error('Ese código ya pertenece a una lengua de la suite.');
        if (!iso.has(l.code)) throw Error('Introduce un código de idioma ISO 639-1 válido.');
        function save() {
          if (localStorage.getItem(prefix+l.code)) throw Error('Ya existe una lengua con ese código.');
          localStorage.setItem(prefix+l.code,JSON.stringify(l));
        }
        if (navigator.locks) await navigator.locks.request(prefix+l.code,save); else save();
        refresh(); dialog.close(); add.focus();
      } catch (err) { error.textContent=err.name==='QuotaExceededError' ? 'El navegador no tiene espacio para guardar la lengua.' : err.message; }
      finally { submit.disabled=false; }
    };
  }
  return {all, get:code=>languages.get(code), flag, mount, rowSizes};
})();
