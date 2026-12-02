/* Las tres salas usan únicamente entradas aprobadas del diccionario privado. */
window.AwerukLesson = (() => {
  const dictionary = window.AwerukStudy;
  let room = '', rows = [], index = 0;
  const panel = () => document.getElementById('awStudy');
  function node(tag, value) {
    const element = document.createElement(tag);
    element.textContent = value;
    return element;
  }
  function pairs() {
    const cards = dictionary.studyCards();
    if (room === 'Conjugario') {
      return cards.filter(c => c.pos === 'v' && /yth$/i.test(c.deWord))
        .map(c => [c.esWord + ' · infinitivo de ' + c.deWord, c.deWord.slice(0, -2)]);
    }
    if (room === 'Declinario') {
      return cards.filter(c => ['pron', 'det'].includes(c.pos))
        .map(c => [c.esWord, c.deWord]);
    }
    return cards.filter(c => c.esSent && c.deSent).map(c => [c.esSent, c.deSent]);
  }
  function button(label, action) {
    const b = node('button', label);
    b.className = 'btn small';
    b.type = 'button';
    b.onclick = action;
    return b;
  }
  function practice() {
    const box = panel();
    box.replaceChildren(node('h2', 'Práctica de Aweruk'));
    const [prompt, answer] = rows[index];
    const form = document.createElement('form');
    const label = node('label', prompt);
    const input = document.createElement('input');
    label.htmlFor = input.id = 'awAnswer';
    input.autocomplete = 'off';
    const check = node('button', 'Comprobar');
    check.className = 'btn small';
    const feedback = node('p', '');
    feedback.setAttribute('role', 'status');
    form.append(label, node('p', ''), input, check);
    form.onsubmit = event => {
      event.preventDefault();
      const norm = s => s.trim().normalize('NFC').toLowerCase();
      feedback.textContent = norm(input.value) === norm(answer) ? 'Correcto.' : 'Respuesta: ' + answer;
    };
    box.append(form, feedback, button('Siguiente', () => { index = (index + 1) % rows.length; practice(); }), button('Volver a la ficha', render));
    input.focus();
  }
  function render() {
    if (!room) return;
    const title = {Conjugario:'Del presente al infinitivo', Declinario:'Pronombres y determinantes', Mundario:'Frases de uso'}[room];
    rows = pairs();
    const box = panel();
    box.replaceChildren(node('h2', title));
    if (rows.length) {
      if (room === 'Conjugario') box.append(node('p', 'En estos verbos, el presente termina en -yth y el infinitivo en -y.'));
      box.append(button('Practicar', () => { index = 0; practice(); }));
      const list = document.createElement('dl');
      rows.forEach(([prompt, answer]) => list.append(node('dt', prompt), node('dd', answer)));
      box.append(list);
    } else {
      box.append(node('p', dictionary.connected() ? 'La copia disponible aún no contiene fichas de este tema.' : 'Conecta el diccionario privado para cargar las fichas de esta sala.'));
    }
    box.append(node('p', dictionary.status()));
    if (dictionary.busy()) return;
    if (dictionary.connected()) {
      box.append(button('Actualizar diccionario', () => dictionary.refresh(null, true)));
    } else {
      const form = document.createElement('form');
      const key = document.createElement('input');
      key.type = 'password';
      key.required = true;
      key.autocomplete = 'off';
      key.setAttribute('aria-label', 'Clave de lectura del diccionario de Aweruk');
      const submit = node('button', 'Conectar diccionario');
      submit.className = 'btn small';
      form.append(key, submit);
      form.onsubmit = e => { e.preventDefault(); dictionary.refresh(key.value.trim(), true); };
      box.append(form);
    }
  }
  window.addEventListener('vocabulando:aw', render);
  return {
    open(name) { room = name; panel().hidden = false; render(); dictionary.refresh(); },
    close() { room = ''; rows = []; panel().hidden = true; panel().replaceChildren(); document.body.classList.remove('aw-study'); }
  };
})();
