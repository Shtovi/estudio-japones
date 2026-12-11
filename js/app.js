const $ = (s) => document.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ALL_BLOCKS = ['1-8', '9-17', '18-25'];
const LABELS = { '1-8': 'Lecciones 1–8', '9-17': 'Lecciones 9–17', '18-25': 'Lecciones 18–25', kanjis: 'Kanjis' };
const MODS = { kanjis: 'Kanjis', gramatica: 'Gramática', lecturas: 'Lecturas' };
const slug = (t) => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const badge = (t, kind) => `<span class="badge ${kind}-${slug(t)}">${esc(t)}</span>`;
const blockBadge = (b) => (LABELS[b] && ALL_BLOCKS.includes(b) ? `<span class="badge blk-${b}">${LABELS[b]}</span>` : '');
const STATUS = ['pendiente', 'repasar', 'aprendido'];
const STATUS_LABEL = { pendiente: 'Pendiente', repasar: 'Repasar', aprendido: 'Aprendido' };

const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* sin almacenamiento */ } },
};

const state = {
  view: 'kanjis', block: 'all', selfTest: false, onlyReview: false, furigana: store.get('jp-furigana', true), fr: { cat: 'all', q: '' },
  progress: store.get('jp-progress', {}), revealed: new Set(), data: {}, items: [],
  exam: { phase: 'setup', n: 10, mods: Object.keys(MODS), blocks: null, questions: [], answers: [] },
};

const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const withShuffled = (q) => {
  const o = shuffle(q.options.map((t, i) => ({ t, c: i === q.answer })));
  return { ...q, options: o.map((x) => x.t), answer: o.findIndex((x) => x.c) };
};
const inBlock = (it) => state.block === 'all' || it.block === state.block;
const furi = (t) => esc(t).replace(/\{([^|}]+)\|([^}]+)\}/g, '<ruby>$1<rt>$2</rt></ruby>');
const plain = (t) => t.replace(/\{([^|}]+)\|[^}]+\}/g, '$1');
const readingOf = (t) => t.replace(/\{[^|}]+\|([^}]+)\}/g, '$1');
const norm = (t) => String(t).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const toHira = (t) => t.replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60));
const kanaOf = (k) => {
  const kun = k.kun.split(',')[0].replace(/\(.*?\)/g, '').trim();
  return kun && kun !== '—' ? kun : toHira(k.on.split(',')[0].trim());
};

/* ---------- Opción múltiple reutilizable ---------- */
function mc(item, { tag = '', instant = true } = {}) {
  const idx = state.items.push(item) - 1;
  return `<section class="mc" data-i="${idx}">
    ${tag ? `<div class="tags">${tag}</div>` : ''}
    <p class="q">${furi(item.q)}</p>
    <div class="options">${item.options.map((o, i) => `<button class="opt" data-o="${i}"><span>${furi(o)}</span></button>`).join('')}</div>
    <p class="explain" hidden></p></section>`;
}
function answerInstant(box, oi) {
  const item = state.items[box.dataset.i];
  box.querySelectorAll('.opt').forEach((b, i) => {
    b.disabled = true;
    if (i === item.answer) b.classList.add('ok');
    else if (i === oi) b.classList.add('bad');
  });
  const ex = box.querySelector('.explain');
  ex.hidden = false;
  ex.innerHTML = (oi === item.answer ? '✓ Correcto. ' : '✗ Incorrecto. ') + furi(item.explain);
}

/* ---------- Vistas ---------- */
const hasVal = (t) => Boolean(t && t.trim() && t.trim() !== '—');
const speakOn = (t) => t.replace(/\s*,\s*/g, '、');
const speakKun = (t) => t.replace(/[()（）]/g, '').replace(/\s*,\s*/g, '、');
const audioBtn = (text, label) => `<button class="audio-btn" type="button" data-say="${esc(text)}" aria-label="Escuchar ${esc(label)}" title="Escuchar" ${canSpeak() ? '' : 'disabled'}>🔊</button>`;
function kanjiCard(k) {
  const s = state.progress[k.k] || 'pendiente';
  const hide = state.selfTest && !state.revealed.has(k.k);
  return `<article class="card ${hide ? 'concealed' : ''}" data-k="${esc(k.k)}">
    <div class="kanji">${esc(k.k)}</div>
    <div class="meaning"><span class="secret">${esc(k.meaning)}</span></div>
    <p><b>On:</b> <span class="secret">${esc(k.on)}</span>${hasVal(k.on) ? audioBtn(speakOn(k.on), `lectura on de ${k.k}`) : ''}</p>
    <p><b>Kun:</b> <span class="secret">${esc(k.kun)}</span>${hasVal(k.kun) ? audioBtn(speakKun(k.kun), `lectura kun de ${k.k}`) : ''}</p>
    <p><b>Trazos:</b> ${k.strokes}</p>
    <ul class="examples">${k.examples.map((e) => `<li>${esc(e.w)} <span class="secret">${esc(e.r)} · ${esc(e.t)}</span>${audioBtn(e.r, e.w)}</li>`).join('')}</ul>
    <button class="status-btn" data-s="${s}" aria-label="Cambiar estado de ${esc(k.k)}">${STATUS_LABEL[s]}</button>
  </article>`;
}
function progressSummary() {
  const ks = state.data.kanjis, total = ks.length;
  const c = { aprendido: 0, repasar: 0, pendiente: 0 };
  ks.forEach((k) => { const st = state.progress[k.k]; c[st in c ? st : 'pendiente']++; });
  const pct = (n) => (total ? (n / total) * 100 : 0).toFixed(1);
  return `<div class="progress" role="status" aria-live="polite">
    <div class="progress-pills">
      <span class="badge st-aprendido">Aprendidos: ${c.aprendido} / ${total}</span>
      <span class="badge st-repasar">Por repasar: ${c.repasar}</span>
      <span class="badge st-pendiente">Pendientes: ${c.pendiente}</span>
    </div>
    <div class="progress-bar" aria-hidden="true">
      <span class="seg-ok" style="width:${pct(c.aprendido)}%"></span><span class="seg-review" style="width:${pct(c.repasar)}%"></span>
    </div></div>`;
}
function viewKanjis() {
  const list = state.data.kanjis.filter((k) => !state.onlyReview || state.progress[k.k] === 'repasar');
  return `<h2>Kanjis (1–50)</h2>
    ${progressSummary()}
    <div class="toolbar">
      <label><input type="checkbox" id="selfTest" ${state.selfTest ? 'checked' : ''}> Modo Autoevaluación</label>
      <label><input type="checkbox" id="onlyReview" ${state.onlyReview ? 'checked' : ''}> Solo para repasar</label>
    </div>
    ${list.length ? `<div class="grid">${list.map(kanjiCard).join('')}</div>` : '<p class="empty">No hay kanjis marcados para repasar.</p>'}`;
}
function viewGramatica() {
  const list = state.data.gramatica.filter(inBlock);
  return `<h2>Gramática</h2>` + (list.length
    ? list.map((g) => mc(g, { tag: badge(g.type, 'cat') + blockBadge(g.block) })).join('')
    : '<p class="empty">No hay ejercicios en este bloque.</p>');
}
function viewLecturas() {
  const list = state.data.lecturas.filter(inBlock);
  return `<h2>Lecturas</h2>
    <div class="toolbar"><label><input type="checkbox" id="furi" ${state.furigana ? 'checked' : ''}> Mostrar furigana</label></div>
    <div id="readings" class="${state.furigana ? '' : 'no-furi'}">` + (list.length
    ? list.map((l) => `<article class="reading"><div class="tags">${blockBadge(l.block)}</div><h3>${furi(l.title)}</h3>
        <p class="text" lang="ja">${furi(l.text)}</p>${l.questions.map((q) => mc(q)).join('')}</article>`).join('')
    : '<p class="empty">No hay lecturas en este bloque.</p>') + '</div>';
}

/* ---------- Frases útiles ---------- */
const FRASE_CATS = ['Saludos y cortesía', 'Salón de clases', 'Vida cotidiana', 'Tiendas y comida'];
const CAT_CLASS = { 'Saludos y cortesía': 'cat-particulas', 'Salón de clases': 'cat-conjugaciones', 'Vida cotidiana': 'cat-vocabulario', 'Tiendas y comida': 'cat-estructura' };
const canSpeak = () => typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
function speak(text) {
  if (!canSpeak()) return;
  const synth = window.speechSynthesis;
  synth.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.lang = 'ja-JP'; u.rate = 0.9;
  const v = synth.getVoices().find((x) => /^ja/i.test(String(x.lang).replace('_', '-')));
  if (v) u.voice = v;
  synth.speak(u);
}
function filteredFrases() {
  const q = norm(state.fr.q.trim());
  return state.data.frases.filter((f) => (state.fr.cat === 'all' || f.category === state.fr.cat)
    && (!q || norm([f.es, f.romaji, plain(f.jp), readingOf(f.jp)].join(' ')).includes(q)));
}
function fraseCard(f) {
  return `<article class="phrase">
    <div class="phrase-head"><span class="badge ${CAT_CLASS[f.category] || ''}">${esc(f.category)}</span>
      <button class="say-btn" data-id="${esc(f.id)}" ${canSpeak() ? '' : 'disabled title="Tu navegador no admite voz"'}>🔊 Escuchar</button></div>
    <p class="phrase-jp" lang="ja">${furi(f.jp)}</p>
    <p class="phrase-romaji">${esc(f.romaji)}</p>
    <p class="phrase-es">${esc(f.es)}</p>
    <p class="phrase-note">${furi(f.note)}</p></article>`;
}
const frasesListHTML = () => { const l = filteredFrases(); return l.length ? l.map(fraseCard).join('') : '<p class="empty">No se encontraron frases.</p>'; };
const frasesCount = () => `${filteredFrases().length} frases`;
function viewFrases() {
  const chips = [['all', 'Todas'], ...FRASE_CATS.map((c) => [c, c])]
    .map(([v, l]) => `<button class="chip ${state.fr.cat === v ? 'active' : ''}" data-cat="${esc(v)}">${esc(l)}</button>`).join('');
  return `<h2>Frases útiles</h2>
    <div class="chips" role="group" aria-label="Categorías">${chips}</div>
    <div class="toolbar"><input type="search" id="frasesSearch" class="search" placeholder="Buscar en español o japonés…" value="${esc(state.fr.q)}" aria-label="Buscar frases">
      <label><input type="checkbox" id="furi" ${state.furigana ? 'checked' : ''}> Mostrar furigana</label>
      <span id="frasesCount">${frasesCount()}</span></div>
    <div id="frases" class="${state.furigana ? '' : 'no-furi'}"><div class="phrases" id="frasesList">${frasesListHTML()}</div></div>`;
}

/* ---------- Simulacro ---------- */
function buildPool(mods, blocks) {
  const pool = [];
  const { kanjis, gramatica, lecturas } = state.data;
  if (mods.includes('kanjis')) {
    kanjis.forEach((k) => {
      const others = shuffle(kanjis.filter((x) => x !== k).map((x) => x.meaning)).slice(0, 3);
      if (others.length < 2) return;
      const rb = `{${k.k}|${kanaOf(k)}}`;
      pool.push(withShuffled({ q: `¿Qué significa ${rb}?`, options: [k.meaning, ...others], answer: 0,
        explain: `${rb}: on ${k.on} / kun ${k.kun}.`, module: 'kanjis', block: 'kanjis' }));
    });
  }
  if (mods.includes('gramatica')) gramatica.filter((g) => blocks.includes(g.block)).forEach((g) => pool.push({ ...withShuffled(g), module: 'gramatica' }));
  if (mods.includes('lecturas')) lecturas.filter((l) => blocks.includes(l.block)).forEach((l) =>
    l.questions.forEach((q) => pool.push({ ...withShuffled(q), q: `«${l.text}» — ${q.q}`, module: 'lecturas', block: l.block })));
  return shuffle(pool);
}
const examBlocks = () => state.exam.blocks || (state.block === 'all' ? ALL_BLOCKS : [state.block]);

function viewExamen() {
  const e = state.exam;
  if (e.phase === 'setup') {
    const blocks = examBlocks();
    return `<h2>Simulacro de Examen</h2>
      <fieldset><legend>Preguntas</legend><div class="opts">${[10, 20, 30].map((n) =>
        `<label><input type="radio" name="n" value="${n}" ${e.n === n ? 'checked' : ''}> ${n}</label>`).join('')}</div></fieldset>
      <fieldset><legend>Módulos</legend><div class="opts">${Object.entries(MODS).map(([k, v]) =>
        `<label><input type="checkbox" name="mod" value="${k}" ${e.mods.includes(k) ? 'checked' : ''}> ${v}</label>`).join('')}</div></fieldset>
      <fieldset><legend>Bloques de lecciones</legend><div class="opts">${ALL_BLOCKS.map((b) =>
        `<label><input type="checkbox" name="blk" value="${b}" ${blocks.includes(b) ? 'checked' : ''}> ${LABELS[b]}</label>`).join('')}</div></fieldset>
      <p class="empty" id="examMsg" hidden></p>
      <button class="btn" id="startExam">Comenzar</button>`;
  }
  if (e.phase === 'quiz') {
    return `<h2>Simulacro · ${e.questions.length} preguntas</h2>` + e.questions.map((q, qi) =>
      `<section class="mc" data-qi="${qi}"><div class="tags">${badge(MODS[q.module], 'mod')}${q.type ? badge(q.type, 'cat') : ''}${blockBadge(q.block)}</div><p class="q">${qi + 1}. ${furi(q.q)}</p>
       <div class="options">${q.options.map((o, oi) => `<button class="opt ${e.answers[qi] === oi ? 'sel' : ''}" data-pick="${oi}"><span>${furi(o)}</span></button>`).join('')}</div></section>`).join('')
      + `<button class="btn" id="finishExam">Finalizar</button>`;
  }
  const qs = e.questions, ok = qs.filter((q, i) => e.answers[i] === q.answer).length;
  const by = {};
  qs.forEach((q, i) => { by[q.module] ??= { c: 0, t: 0 }; by[q.module].t++; if (e.answers[i] === q.answer) by[q.module].c++; });
  const wrong = qs.map((q, i) => ({ q, i })).filter(({ q, i }) => e.answers[i] !== q.answer);
  return `<h2>Resultados</h2>
    <div class="score">${ok} / ${qs.length} <small>(${Math.round((ok / qs.length) * 100)}%)</small></div>
    <ul class="breakdown">${Object.entries(by).map(([m, v]) => `<li>${MODS[m]}: ${v.c} de ${v.t} aciertos</li>`).join('')}</ul>
    <h3>${wrong.length ? 'Respuestas incorrectas' : '¡Sin errores!'}</h3>
    ${wrong.map(({ q, i }) => `<section class="mc"><p class="q">${furi(q.q)}</p>
      <div class="options"><div class="opt bad"><span>Tu respuesta: ${e.answers[i] === undefined ? 'sin responder' : furi(q.options[e.answers[i]])}</span></div>
      <div class="opt ok"><span>Correcta: ${furi(q.options[q.answer])}</span></div></div><p class="explain">${furi(q.explain)}</p></section>`).join('')}
    <button class="btn" id="restartExam">Nuevo simulacro</button>`;
}

const views = { kanjis: viewKanjis, gramatica: viewGramatica, lecturas: viewLecturas, examen: viewExamen, frases: viewFrases };

function render() {
  state.items = [];
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.view === state.view));
  $('#view').innerHTML = views[state.view]();
}

/* ---------- Eventos ---------- */
$('#nav').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-view]');
  if (b) { state.view = b.dataset.view; render(); }
});
$('#blockFilter').addEventListener('change', (e) => {
  state.block = e.target.value;
  state.exam.blocks = null;
  if (state.exam.phase === 'setup') render(); else if (state.view !== 'examen') render();
});

const main = $('#view');
main.addEventListener('click', (e) => {
  const t = e.target;
  const audio = t.closest('.audio-btn');
  if (audio) { e.stopPropagation(); speak(audio.dataset.say); return; }
  const chip = t.closest('.chip');
  if (chip) { state.fr.cat = chip.dataset.cat; return render(); }
  const say = t.closest('.say-btn');
  if (say) { const f = state.data.frases.find((x) => x.id === say.dataset.id); if (f) speak(readingOf(f.jp)); return; }
  const st = t.closest('.status-btn');
  if (st) {
    const k = st.closest('.card').dataset.k;
    state.progress[k] = STATUS[(STATUS.indexOf(state.progress[k] || 'pendiente') + 1) % 3];
    store.set('jp-progress', state.progress);
    return render();
  }
  const card = t.closest('.card.concealed');
  if (card) { state.revealed.add(card.dataset.k); return render(); }

  const opt = t.closest('.opt[data-o]');
  if (opt) return answerInstant(opt.closest('.mc'), Number(opt.dataset.o));

  const pick = t.closest('[data-pick]');
  if (pick) {
    const box = pick.closest('.mc');
    state.exam.answers[box.dataset.qi] = Number(pick.dataset.pick);
    box.querySelectorAll('.opt').forEach((b) => b.classList.toggle('sel', b === pick));
    return;
  }
  if (t.id === 'startExam') {
    const val = (n) => [...main.querySelectorAll(`input[name="${n}"]:checked`)].map((i) => i.value);
    const mods = val('mod'), blocks = val('blk'), n = Number(val('n')[0]);
    Object.assign(state.exam, { n, mods, blocks });
    const pool = buildPool(mods, blocks).slice(0, n);
    if (!pool.length) { const m = $('#examMsg'); m.hidden = false; m.textContent = 'No hay preguntas con esa selección. Cambia los módulos o bloques.'; return; }
    Object.assign(state.exam, { questions: pool, answers: [], phase: 'quiz' });
    return render();
  }
  if (t.id === 'finishExam') { state.exam.phase = 'results'; return render(); }
  if (t.id === 'restartExam') { state.exam.phase = 'setup'; return render(); }
});
main.addEventListener('change', (e) => {
  const { id, checked } = e.target;
  if (id === 'selfTest') { state.selfTest = checked; state.revealed.clear(); render(); }
  else if (id === 'onlyReview') { state.onlyReview = checked; render(); }
  else if (id === 'furi') { state.furigana = checked; store.set('jp-furigana', checked); $('#readings, #frases')?.classList.toggle('no-furi', !checked); }
});

main.addEventListener('input', (e) => {
  if (e.target.id !== 'frasesSearch') return;
  state.fr.q = e.target.value;
  $('#frasesList').innerHTML = frasesListHTML();
  $('#frasesCount').textContent = frasesCount();
});

// Tema: oscuro suave (por defecto) / claro, guardado en localStorage ('theme')
const themeBtn = $('#themeToggle');
let theme = 'dark';
try { theme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark'; } catch { /* sin almacenamiento */ }
const applyTheme = () => {
  const light = theme === 'light';
  if (light) document.documentElement.setAttribute('data-theme', 'light');
  else document.documentElement.removeAttribute('data-theme');
  themeBtn.textContent = light ? '🌙 Oscuro' : '☀️ Claro';
  themeBtn.setAttribute('aria-pressed', String(light));
};
themeBtn.addEventListener('click', () => {
  theme = theme === 'light' ? 'dark' : 'light';
  try { localStorage.setItem('theme', theme); } catch { /* sin almacenamiento */ }
  applyTheme();
});
applyTheme();

// Sincroniza el contador si el progreso cambia en otra pestaña
window.addEventListener('storage', (e) => {
  if (e.key !== 'jp-progress') return;
  state.progress = store.get('jp-progress', {});
  if (state.view === 'kanjis' && state.data.kanjis) render();
});

/* ---------- Carga de datos ---------- */
async function init() {
  try {
    const names = ['kanjis', 'gramatica', 'lecturas', 'frases'];
    const res = await Promise.all(names.map((n) => fetch(`data/${n}.json`).then((r) => { if (!r.ok) throw new Error(n); return r.json(); })));
    names.forEach((n, i) => { state.data[n] = res[i]; });
    state.data.gramatica = state.data.gramatica.map(withShuffled);
    state.data.lecturas.forEach((l) => { l.questions = l.questions.map(withShuffled); });
    render();
  } catch (err) {
    main.innerHTML = `<p class="empty">No se pudieron cargar los datos (${esc(err.message)}). Abre la app con un servidor local, por ejemplo <code>python3 -m http.server</code>.</p>`;
  }
}
init();