/* Fichas propias para lenguas que aún no tienen un temario incorporado. */
function openPersonalLesson(room, language, panel) {
  const key = 'idiomas:fichas:' + room + ':' + language.code;
  const prompts = {Conjugario:'Verbo, tiempo y persona', Declinario:'Palabra y forma que quieres practicar', Mundario:'Pregunta o expresión en español'};
  function read() {
    const saved = JSON.parse(localStorage.getItem(key) || '[]');
    return saved.filter(row => Array.isArray(row) && row.length === 2 && row.every(x => typeof x === 'string'));
  }
  function node(tag,text) {
    const el = document.createElement(tag); el.textContent = text; return el;
  }
  function button(text,action) {
    const b=node('button',text); b.type='button'; b.className='btn small'; b.onclick=action; return b;
  }
  function field(form,title) {
    const label=node('label',title), input=document.createElement('input');
    input.maxLength=500; input.required=true; label.append(input); form.append(label); return input;
  }
  function practice(rows,index) {
    const [prompt,answer]=rows[index];
    const form=document.createElement('form'), input=field(form,prompt);
    const submit=node('button','Comprobar'), feedback=node('p','');
    submit.className='btn small'; feedback.setAttribute('role','status');
    form.append(submit);
    form.onsubmit=e=>{
      e.preventDefault();
      const norm=s=>s.trim().normalize('NFC').toLowerCase();
      feedback.textContent=norm(input.value)===norm(answer)?'Correcto.':'Respuesta: '+answer;
    };
    panel.replaceChildren(node('h2',language.name),form,feedback,button('Siguiente',()=>practice(rows,(index+1)%rows.length)),button('Mis fichas',render));
    input.focus();
  }
  function render() {
    panel.hidden=false;
    panel.replaceChildren(node('h2',language.name));
    let rows;
    try { rows=read(); } catch (_) { panel.append(node('p','No se pueden leer las fichas guardadas en este navegador.')); return; }
    if (rows.length) {
      panel.append(button('Practicar ('+rows.length+')',()=>practice(rows,0)));
      const list=node('dl','');
      rows.forEach(([q,a])=>list.append(node('dt',q),node('dd',a)));
      panel.append(list);
    }
    const form=document.createElement('form');
    form.append(node('h3','Añadir ficha'));
    const prompt=field(form,prompts[room]), answer=field(form,'Respuesta en '+language.name);
    const save=node('button','Guardar ficha'); save.className='btn small'; form.append(save); panel.append(form);
    form.onsubmit=e=>{
      e.preventDefault();
      if (!prompt.value.trim() || !answer.value.trim()) return;
      try {
        const latest=read(); latest.push([prompt.value.trim(),answer.value.trim()]);
        localStorage.setItem(key,JSON.stringify(latest)); render();
      } catch (_) { save.textContent='No se pudo guardar. Reintentar'; }
    };
  }
  render();
}
