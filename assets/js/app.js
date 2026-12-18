import { store } from './store.js';
import { poster } from './art.js';
import { icon } from './icons.js';
import { esc, inline, block, withTimers, stepsList } from './md.js';
import {
  search, parseQuery, suggestScore, context, SORTS, GROUPS, groupItems, similar, pantryMatch, ingredientVocabulary,
  avgPrice, lastCooked, daysSince,
} from './smart.js';
import {
  CUISINE, PROTEIN, COURSE, fmtMinutes, DIFF_LABEL, COMPLETE_LABEL, parseSingle, ingredientList, norm, slugify,
} from './parser.js';

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const view = () => $('#view');

// ================================================================ estado de UI
const LS_UI = 'instafood:ui';
const defaultUI = () => ({ q: '', sort: 'sugestao', group: 'course', layout: 'grid', f: {} });
let ui = { ...defaultUI(), ...safeJSON(localStorage.getItem(LS_UI)) };
function saveUI() { localStorage.setItem(LS_UI, JSON.stringify(ui)); }
function safeJSON(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }

const posterCache = new Map();
const pic = (r) => {
  const src = store.photoOf(r);
  return art(r) + (src ? `<img src="${esc(src)}" alt="" loading="lazy" decoding="async" onerror="this.remove()">` : '');
};
const groupIcon = (name) => poster({ id: 'g:' + name, course: ui.group === 'course' ? name : 'Prato principal', cuisine: ui.group === 'cuisine' ? name : '', protein: ui.group === 'protein' ? name : null }, { label: false });
const art = (r) => {
  const k = `${r.id}|${r.course}|${r.cuisine}|${r.protein}`;
  if (!posterCache.has(k)) posterCache.set(k, poster(r));
  return posterCache.get(k);
};

// ================================================================ helpers de formato
const money = (n) => `R$ ${Math.round(n)}`;
const priceStr = (r) => (r.priceMin == null ? '' : r.priceMin === r.priceMax ? money(r.priceMin) : `${money(r.priceMin)}–${Math.round(r.priceMax)}`);
const diffShort = (d) => (d == null ? '' : d <= 1 ? 'fácil' : d <= 1.5 ? 'fácil+' : d <= 2 ? 'média' : d <= 2.5 ? 'média+' : 'difícil');
function metaBits(r) {
  if (r.isRanking) return ['ranking'];
  const bits = [];
  if (r.active != null) bits.push(`<b>${fmtMinutes(r.active)}</b>${r.wait >= 60 ? ` + ${fmtMinutes(r.wait)}` : ''}`);
  if (r.priceMin != null) bits.push(priceStr(r));
  if (r.difficulty != null) bits.push(diffShort(r.difficulty));
  return bits;
}
const fmtDate = (iso) => new Date(iso + 'T12:00').toLocaleDateString('pt-BR', { day: 'numeric', month: 'short' });
const plural = (n, s, p) => `${n} ${n === 1 ? s : p}`;

function cardHTML(r, { why = '', i = 0, small = false } = {}) {
  const m = r.mark || {};
  const badges = [m.fav && icon('heart', 'fill'), m.queue && icon('bookmark', 'fill'), m.cooked?.length && icon('check')].filter(Boolean);
  return `<article class="card" style="animation-delay:${Math.min(i, 16) * 22}ms">
    <a href="#/r/${encodeURIComponent(r.id)}" aria-label="${esc(r.title)}">
      <div class="poster">${pic(r)}</div>
      <h3>${esc(r.title)}</h3>
    </a>
    ${badges.length ? `<div class="badges">${badges.map((b) => `<span class="badge">${b}</span>`).join('')}</div>` : ''}
    ${r.url ? `<a class="reel" href="${esc(r.url)}" target="_blank" rel="noopener" title="Abrir no Instagram">${icon('external')}</a>` : ''}
    ${small ? '' : `<div class="meta">${metaBits(r).join('<span class="faint">·</span>')}</div>`}
    ${why ? `<div class="why">${esc(why)}</div>` : ''}
  </article>`;
}
function rowHTML(r, extra = '') {
  return `<a class="row" href="#/r/${encodeURIComponent(r.id)}">
    <div class="poster">${pic(r)}</div>
    <div><h3>${esc(r.title)}</h3><div class="meta">${[r.cuisine, ...metaBits(r).map((b) => b.replace(/<\/?b>/g, ''))].join(' · ')}</div>${extra}</div>
    ${r.url ? `<span class="icon-btn" data-open="${esc(r.url)}" title="Abrir reel">${icon('external', 's')}</span>` : '<span></span>'}
  </a>`;
}

// ================================================================ toast / sheet
let toastT;
function toast(msg) {
  $('.toast')?.remove();
  const el = document.createElement('div');
  el.className = 'toast'; el.textContent = msg;
  document.body.append(el);
  clearTimeout(toastT); toastT = setTimeout(() => el.remove(), 2600);
}
function openSheet(html, onMount) {
  closeSheet();
  const bg = document.createElement('div'); bg.className = 'sheet-bg';
  const sh = document.createElement('div'); sh.className = 'sheet'; sh.innerHTML = html;
  bg.onclick = closeSheet;
  document.body.append(bg, sh);
  document.body.style.overflow = 'hidden';
  onMount?.(sh);
  return sh;
}
function closeSheet() { $$('.sheet, .sheet-bg').forEach((e) => e.remove()); document.body.style.overflow = ''; }

// ================================================================ timers
const timers = [];
let audioCtx;
function beep() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    [0, 0.35, 0.7].forEach((t) => {
      const o = audioCtx.createOscillator(); const g = audioCtx.createGain();
      o.frequency.value = 660; o.type = 'sine'; o.connect(g); g.connect(audioCtx.destination);
      g.gain.setValueAtTime(0.0001, audioCtx.currentTime + t);
      g.gain.exponentialRampToValueAtTime(0.25, audioCtx.currentTime + t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + t + 0.3);
      o.start(audioCtx.currentTime + t); o.stop(audioCtx.currentTime + t + 0.32);
    });
  } catch {}
}
function startTimer(sec, label) {
  audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission();
  timers.push({ id: Math.random().toString(36).slice(2), label, end: Date.now() + sec * 1000, dur: sec, done: false });
  renderTimers();
  toast(`Timer de ${fmtSec(sec)} iniciado`);
}
const fmtSec = (s) => { s = Math.max(0, Math.round(s)); const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const ss = s % 60; return h ? `${h}:${String(m).padStart(2, '0')}:${String(ss).padStart(2, '0')}` : `${m}:${String(ss).padStart(2, '0')}`; };
function renderTimers() {
  const box = $('#timers');
  box.innerHTML = timers.map((t) => {
    const left = (t.end - Date.now()) / 1000;
    return `<div class="timer ${t.done ? 'done' : ''}" data-tid="${t.id}"><div><div>${t.done ? 'Pronto!' : fmtSec(left)}</div><small>${esc(t.label)}</small></div>
      ${t.done ? '' : `<button class="icon-btn" data-tadd="${t.id}" title="+1 min">${icon('plus', 's')}</button>`}
      <button class="icon-btn" data-tdel="${t.id}" title="Encerrar">${icon('x', 's')}</button></div>`;
  }).join('');
}
setInterval(() => {
  if (!timers.length) return;
  for (const t of timers) {
    if (!t.done && Date.now() >= t.end) {
      t.done = true; beep(); navigator.vibrate?.([300, 120, 300, 120, 300]);
      if ('Notification' in window && Notification.permission === 'granted' && document.hidden) new Notification('Timer pronto', { body: t.label, icon: 'icons/icon-192.png' });
    }
  }
  renderTimers();
}, 1000);

// ================================================================ shell
function shell() {
  document.body.insertAdjacentHTML('afterbegin', `
  <div id="app">
    <header class="topbar">
      <a class="brand" href="#/"><span class="brand-mark"></span>InstaFood</a>
      <span class="spacer"></span>
      <a class="sync" id="sync" href="#/ajustes" title="Sincronização"><i></i><span></span></a>
      <a class="icon-btn" href="#/nova" title="Adicionar receita">${icon('plus')}</a>
    </header>
    <main id="view"></main>
  </div>
  <nav class="tabs">
    <a href="#/" data-tab="explorar">${icon('grid')}<span>Receitas</span></a>
    <a href="#/decidir" data-tab="decidir">${icon('sparkle')}<span>Decidir</span></a>
    <a href="#/geladeira" data-tab="geladeira">${icon('fridge')}<span>Geladeira</span></a>
    <a href="#/diario" data-tab="diario">${icon('book')}<span>Diário</span></a>
  </nav>
  <div id="timers" class="timers"></div>`);
}
function renderSync() {
  const el = $('#sync');
  const map = { ok: 'salvo online', pending: 'salvando…', syncing: 'sincronizando…', error: 'erro ao salvar', local: 'só neste aparelho', idle: '' };
  el.dataset.s = store.status === 'syncing' ? 'pending' : store.status;
  el.querySelector('span').textContent = map[store.status] || '';
  el.title = store.statusMsg || 'Sincronização';
}

// ================================================================ router
let current = '';
function route() {
  const h = location.hash.replace(/^#\/?/, '');
  const [name, ...rest] = h.split('/');
  const arg = decodeURIComponent(rest.join('/'));
  const tab = { '': 'explorar', r: 'explorar', decidir: 'decidir', geladeira: 'geladeira', diario: 'diario' }[name] || '';
  $$('.tabs a').forEach((a) => a.classList.toggle('on', a.dataset.tab === tab));
  closeSheet();
  view().onclick = null;
  const prev = current; current = name;
  const fn = { '': explore, r: detail, decidir: decide, geladeira: pantry, diario: journal, nova: editor, editar: editor, ajustes: settings }[name] || explore;
  fn(arg);
  if (!(name === '' && prev === 'r')) window.scrollTo(0, 0);
  else requestAnimationFrame(() => window.scrollTo(0, +sessionStorage.getItem('instafood:scroll') || 0));
}

// ================================================================ EXPLORAR
const FILTER_DEFS = [
  ['course', 'Tipo', () => Object.values(COURSE)],
  ['cuisine', 'Culinária', () => Object.values(CUISINE).filter((c) => store.all().some((r) => r.cuisine === c))],
  ['protein', 'Proteína', () => Object.values(PROTEIN)],
  ['equipment', 'Equipamento', () => ['Air fryer', 'Forno', 'Panela de pressão', 'Micro-ondas', 'Fritura', 'Vapor', 'Liquidificador / processador']],
  ['status', 'Meu status', () => ['Favoritas', 'Quero fazer', 'Já fiz', 'Nunca fiz']],
];
function applyFilters(list, f = ui.f) {
  return list.filter((r) => {
    if (!f.rankings && r.isRanking && !(f.course || []).includes(COURSE.RK)) return false;
    if (f.course?.length && !f.course.includes(r.course)) return false;
    if (f.cuisine?.length && !f.cuisine.includes(r.cuisine)) return false;
    if (f.protein?.length && !f.protein.includes(r.protein)) return false;
    if (f.equipment?.length && !f.equipment.some((e) => r.equipment?.includes(e))) return false;
    if (f.status?.length) {
      const m = r.mark || {};
      const ok = f.status.some((s) => (s === 'Favoritas' && m.fav) || (s === 'Quero fazer' && m.queue) || (s === 'Já fiz' && m.cooked?.length) || (s === 'Nunca fiz' && !m.cooked?.length));
      if (!ok) return false;
    }
    if (f.maxActive && (r.active == null || r.active > f.maxActive)) return false;
    if (f.maxPrice && (r.priceMin == null || avgPrice(r) > f.maxPrice)) return false;
    if (f.maxDiff && (r.difficulty == null || r.difficulty > f.maxDiff)) return false;
    if (f.noWait && r.wait >= 60) return false;
    if (f.complete && (r.completeness ?? 0) < 2) return false;
    return true;
  });
}
function activeFilterChips() {
  const f = ui.f; const chips = [];
  for (const [k] of FILTER_DEFS) for (const v of f[k] || []) chips.push([k, v, v]);
  if (f.maxActive) chips.push(['maxActive', null, `até ${fmtMinutes(f.maxActive)} ativos`]);
  if (f.maxPrice) chips.push(['maxPrice', null, `até ${money(f.maxPrice)}`]);
  if (f.maxDiff) chips.push(['maxDiff', null, `até ${DIFF_LABEL(f.maxDiff).toLowerCase()}`]);
  if (f.noWait) chips.push(['noWait', null, 'sem espera longa']);
  if (f.complete) chips.push(['complete', null, 'receita completa']);
  if (f.rankings) chips.push(['rankings', null, 'com rankings']);
  return chips;
}
function greeting() {
  const c = context();
  const days = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  const msg = {
    manhã: 'Bom dia. Café da manhã ou já planejando o almoço?',
    almoço: 'Hora do almoço — algo que fique pronto logo?',
    tarde: c.weekend ? 'Tarde livre: dá pra encarar um projeto.' : 'Já pensando no jantar?',
    noite: c.weekend ? 'Noite de fim de semana. Sem pressa.' : 'Jantar de dia de semana: rápido e bom.',
  }[c.part];
  return { line: `${days[c.dow]} · ${c.part}`, msg };
}

function explore() {
  const all = store.all();
  const g = greeting();
  view().innerHTML = `
    <section class="hero">
      <div class="eyebrow">${esc(g.line)} · ${all.filter((r) => !r.isRanking).length} receitas</div>
      <h1 class="h-xl" style="margin-top:8px">O que vamos cozinhar?</h1>
      <p>${esc(g.msg)}</p>
      <div class="search">${icon('search')}
        <input id="q" type="search" autocomplete="off" placeholder="Busque: frango rápido, sem forno, japonês barato…" value="${esc(ui.q)}">
        <button class="icon-btn clear ${ui.q ? '' : 'hidden'}" data-act="clear-q" title="Limpar">${icon('x', 's')}</button>
      </div>
      <div class="interp" id="interp"></div>
    </section>
    <div id="now"></div>
    <div class="toolbar">
      <label class="select"><span class="lbl">Ordem</span><select id="sort">${Object.entries(SORTS).map(([k, v]) => `<option value="${k}" ${ui.sort === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <label class="select"><span class="lbl">Agrupar</span><select id="group">${Object.entries(GROUPS).map(([k, v]) => `<option value="${k}" ${ui.group === k ? 'selected' : ''}>${v.label}</option>`).join('')}</select></label>
      <button class="chip" data-act="filters">${icon('sliders', 's')} Filtros</button>
      <span class="spacer"></span>
      <span class="count" id="count"></span>
      <button class="icon-btn hidden" id="foldall" data-act="fold-all" title="Fechar todas as categorias">${icon('up')}</button>
      <button class="icon-btn" data-act="layout" title="Alternar grade/lista">${icon(ui.layout === 'grid' ? 'list' : 'grid')}</button>
    </div>
    <div class="chips" id="fchips"></div>
    <div id="results"></div>`;
  const q = $('#q');
  let deb;
  q.addEventListener('input', () => { clearTimeout(deb); deb = setTimeout(() => { ui.q = q.value; saveUI(); renderResults(); $('.search .clear').classList.toggle('hidden', !q.value); }, 120); });
  $('#sort').onchange = (e) => { ui.sort = e.target.value; saveUI(); renderResults(); };
  $('#group').onchange = (e) => { ui.group = e.target.value; saveUI(); renderResults(); };
  renderResults();
}

function renderResults() {
  if (current !== '') return;
  const all = store.all();
  const ctx = context();
  const { items, filters, terms } = search(all, ui.q);
  let list = applyFilters(items.map((x) => { x.r._s = x.s; return x.r; }));
  for (const r of list) { const s = suggestScore(r, ctx); r._sug = s.score; r._why = s.why; }
  const sort = SORTS[ui.sort] || SORTS.sugestao;
  if (ui.q && terms.length && ui.sort === 'sugestao') list.sort((a, b) => b._s - a._s || b._sug - a._sug);
  else { list.sort(sort.fn); if (sort.reverse) list.reverse(); }
  if (ui.sort === 'esquecidas') list = list.filter((r) => !r.mark?.cooked?.length);

  // interpretação da busca
  $('#interp').innerHTML = filters.length ? `<span class="faint">Entendi:</span> ${filters.map((f) => `<span class="chip tag soft">${esc(f.label)}</span>`).join('')}${terms.length ? `<span class="faint">+ “${esc(terms.join(' '))}”</span>` : ''}` : '';
  // chips de filtro ativos
  const chips = activeFilterChips();
  $('#fchips').innerHTML = chips.map(([k, v, label]) => `<button class="chip tag on" data-unf="${k}" data-v="${esc(v ?? '')}">${esc(label)} <span class="x">×</span></button>`).join('') + (chips.length > 1 ? '<button class="chip tag" data-act="clear-f">limpar</button>' : '');
  $('#count').textContent = plural(list.length, 'receita', 'receitas');

  // "Pra agora"
  const showNow = !ui.q && !chips.length;
  $('#now').innerHTML = showNow ? nowStrip(all, ctx) : '';

  const groups = groupItems(list, ui.group);
  if (!list.length) {
    $('#results').innerHTML = `<div class="empty">${icon('bowl')}<p>Nada por aqui com esses critérios.</p><button class="btn small" data-act="clear-all">Limpar busca e filtros</button></div>`;
    return;
  }
  let i = 0;
  $('#results').innerHTML = groups.map((g) => `
    <section class="group${g.name && isFolded(g.name) ? ' folded' : ''}">
      ${g.name ? `<div class="group-h fold" data-grp="${esc(g.name)}" role="button" tabindex="0" aria-expanded="${!isFolded(g.name)}"><span class="g-ico">${groupIcon(g.name)}</span><h2>${esc(g.name)}</h2><span class="n">${g.items.length}</span><span class="chev">${icon('down', 's')}</span></div>` : ''}
      ${ui.layout === 'grid'
        ? `<div class="grid">${g.items.map((r) => cardHTML(r, { i: i++ })).join('')}</div>`
        : `<div class="list">${g.items.map((r) => rowHTML(r)).join('')}</div>`}
    </section>`).join('');
  syncFoldAll();
}

// ---- categorias recolhíveis (estado por tipo de agrupamento)
function foldedList() { ui.folded ||= {}; return (ui.folded[ui.group] ||= []); }
function isFolded(name) { return (ui.folded?.[ui.group] || []).includes(name); }
function toggleFold(h) {
  const name = h.dataset.grp, list = foldedList(), i = list.indexOf(name);
  if (i >= 0) list.splice(i, 1); else list.push(name);
  saveUI();
  const sec = h.closest('.group'), folded = i < 0;
  sec.classList.toggle('folded', folded);
  h.setAttribute('aria-expanded', String(!folded));
  // se o cabeçalho estava "grudado" no topo, traz a seção de volta pra vista
  if (folded && sec.getBoundingClientRect().top < 0) sec.scrollIntoView({ block: 'start' });
  syncFoldAll();
}
function syncFoldAll() {
  const b = $('#foldall'); if (!b) return;
  const hs = [...document.querySelectorAll('#results .group-h.fold')];
  b.classList.toggle('hidden', hs.length < 2);
  const allFolded = hs.length && hs.every((h) => h.closest('.group').classList.contains('folded'));
  b.dataset.state = allFolded ? 'open' : 'close';
  b.title = allFolded ? 'Abrir todas as categorias' : 'Fechar todas as categorias';
  b.innerHTML = icon(allFolded ? 'down' : 'up');
}
function foldAll() {
  const hs = [...document.querySelectorAll('#results .group-h.fold')];
  const close = $('#foldall').dataset.state === 'close';
  ui.folded ||= {};
  ui.folded[ui.group] = close ? hs.map((h) => h.dataset.grp) : [];
  saveUI();
  hs.forEach((h) => { h.closest('.group').classList.toggle('folded', close); h.setAttribute('aria-expanded', String(!close)); });
  syncFoldAll();
}

function nowStrip(all, ctx) {
  const picks = all.filter((r) => !r.isRanking && (r.mark?.queue || !['Molhos & bases', 'Técnicas', 'Acompanhamentos & saladas'].includes(r.course))).map((r) => ({ r, ...suggestScore(r, ctx, 'now') })).sort((a, b) => b.score - a.score).slice(0, 6);
  return `<section class="group" style="margin-top:8px">
    <div class="group-h"><h2>Para agora</h2><span class="n">pelo dia, horário e seu histórico</span></div>
    <div class="chips scroll" style="gap:14px;align-items:flex-start">${picks.map(({ r, why }, i) => `<div style="width:150px;flex:none">${cardHTML(r, { why: why[0] || '', i })}</div>`).join('')}</div>
  </section>`;
}

function openFilters() {
  const f = ui.f;
  const sec = ([k, label, opts]) => `<h3>${label}</h3><div class="chips">${opts().map((o) => `<button class="chip ${(f[k] || []).includes(o) ? 'on' : ''}" data-fk="${k}" data-fv="${esc(o)}">${esc(o)}</button>`).join('')}</div>`;
  openSheet(`
    ${FILTER_DEFS.map(sec).join('')}
    <h3>Tempo ativo máximo</h3>
    <div class="range"><input type="range" id="fa" min="10" max="190" step="5" value="${f.maxActive || 190}"><output id="fao"></output></div>
    <h3>Custo médio máximo</h3>
    <div class="range"><input type="range" id="fp" min="20" max="310" step="10" value="${f.maxPrice || 310}"><output id="fpo"></output></div>
    <h3>Dificuldade máxima</h3>
    <div class="range"><input type="range" id="fd" min="1" max="3" step=".5" value="${f.maxDiff || 3}"><output id="fdo"></output></div>
    <h3>Outros</h3>
    <div class="chips">
      <button class="chip ${f.noWait ? 'on' : ''}" data-fb="noWait">Sem espera longa</button>
      <button class="chip ${f.complete ? 'on' : ''}" data-fb="complete">Receita completa no reel</button>
      <button class="chip ${f.rankings ? 'on' : ''}" data-fb="rankings">Mostrar rankings</button>
    </div>
    <div class="foot"><button class="btn ghost" data-act="clear-f">Limpar</button><button class="btn primary" data-act="close-sheet">Ver <span id="fcount"></span></button></div>`, (sh) => {
    const upd = () => {
      const a = +$('#fa', sh).value; const p = +$('#fp', sh).value; const d = +$('#fd', sh).value;
      ui.f.maxActive = a >= 190 ? 0 : a; ui.f.maxPrice = p >= 310 ? 0 : p; ui.f.maxDiff = d >= 3 ? 0 : d;
      $('#fao', sh).textContent = a >= 190 ? 'qualquer' : fmtMinutes(a);
      $('#fpo', sh).textContent = p >= 310 ? 'qualquer' : money(p);
      $('#fdo', sh).textContent = d >= 3 ? 'qualquer' : DIFF_LABEL(d);
      saveUI(); renderResults();
      $('#fcount', sh).textContent = $('#count').textContent;
    };
    sh.addEventListener('input', upd);
    sh.addEventListener('click', (e) => {
      const c = e.target.closest('[data-fk]');
      if (c) { const k = c.dataset.fk; const v = c.dataset.fv; const arr = ui.f[k] || []; ui.f[k] = arr.includes(v) ? arr.filter((x) => x !== v) : [...arr, v]; c.classList.toggle('on'); upd(); }
      const b = e.target.closest('[data-fb]');
      if (b) { ui.f[b.dataset.fb] = !ui.f[b.dataset.fb]; b.classList.toggle('on'); upd(); }
    });
    upd();
  });
}

// ================================================================ DETALHE
const checks = {}; // ingredientes marcados por receita (sessão)
function detail(id) {
  const r = store.get(id);
  if (!r) { view().innerHTML = `<div class="empty">${icon('bowl')}<p>Receita não encontrada.</p><a class="btn small" href="#/">Voltar</a></div>`; return; }
  const m = r.mark || {};
  const pantryList = store.pref('pantry', []);
  const pTerms = pantryList.map((p) => norm(p));
  const steps = stepsList(r.stepsMd);
  const sims = similar(r, store.all(), 6);
  const dots = (v, n = 3) => Array.from({ length: n }, (_, i) => `<i class="${v >= i + 1 ? 'on' : v > i ? 'half' : ''}"></i>`).join('');
  const ck = (checks[r.id] = checks[r.id] || new Set());
  let ingIdx = 0;
  const ingHTML = (r.ingredientsMd || '').split('\n').map((line) => {
    const g = line.match(/^\s*\*\*(.+?)\*\*:?\s*$/);
    if (g) return `<li class="grp">${esc(g[1].replace(/:$/, ''))}</li>`;
    const it = line.match(/^\s*[-*]\s+(.+)$/);
    if (!it) return line.trim() ? `<li class="grp" style="text-transform:none;letter-spacing:0;color:var(--ink-3)">${inline(line.trim())}</li>` : '';
    const k = ingIdx++;
    const have = pTerms.some((p) => p && norm(it[1]).includes(p));
    return `<li data-ing="${k}" class="${ck.has(k) ? 'done' : ''} ${have ? 'have' : ''}"><span class="box"></span><span class="txt">${inline(it[1])}</span></li>`;
  }).join('');

  const facts = [
    ['Ativo', r.active != null ? fmtMinutes(r.active) : '—', r.timeText],
    ['Espera', r.wait ? fmtMinutes(r.wait) : 'nenhuma', r.timeText],
    ['Custo', priceStr(r) || '—', r.priceText],
    ['Dificuldade', r.difficulty != null ? `<span class="dots">${dots(r.difficulty)}</span>` : '—', r.difficultyText],
    ['Rende', r.servings ? `${r.servings} porç.` : '—', r.yieldText],
    ['Ficha', r.completeness != null ? `<span class="dots">${dots(r.completeness)}</span>` : '—', r.completenessText],
  ];

  view().innerHTML = `<article class="detail">
    <button class="icon-btn back" data-act="back" title="Voltar">${icon('back')}</button>
    <div class="d-hero">
      <div class="poster">${pic(r)}</div>
      <div>
        <div class="eyebrow">${esc([r.cuisine, r.course, r.protein].filter(Boolean).join(' · '))}</div>
        <h1 class="d-title">${esc(r.title)}</h1>
        <div class="d-by">
          ${r.handle ? `<a href="https://www.instagram.com/${esc(r.handle.slice(1))}/" target="_blank" rel="noopener">${esc(r.handle)}${r.authorName ? ` <span class="faint">${esc(r.authorName)}</span>` : ''}</a>` : ''}
          ${r.url ? `<a class="link" href="${esc(r.url)}" target="_blank" rel="noopener">ver reel ↗</a>` : ''}
        </div>
        ${r.style ? `<div class="d-style">${esc(r.style)}</div>` : ''}
        ${photoNote(r)}
      </div>
    </div>
    <div class="facts">${facts.map(([k, v, tip], i) => `<div class="fact" ${tip ? `data-tip="${i}"` : ''}><small>${k}</small><span>${v}</span></div>`).join('')}</div>
    <div id="tip"></div>
    <div class="actions">
      <button class="icon-btn ${m.fav ? 'on' : ''}" data-act="fav" title="Favorita">${icon('heart', m.fav ? 'fill' : '')}</button>
      <button class="icon-btn ${m.queue ? 'on' : ''}" data-act="queue" title="Quero fazer">${icon('bookmark', m.queue ? 'fill' : '')}</button>
      <button class="icon-btn" data-act="cooked" title="Fiz hoje">${icon('check')}</button>
      <button class="icon-btn" data-act="cart" title="Lista de compras">${icon('cart')}</button>
      <button class="icon-btn" data-act="share" title="Compartilhar">${icon('share')}</button>
      <label class="icon-btn" title="Trocar foto">${icon('camera')}<input type="file" accept="image/*" id="photoin" hidden></label>
      <a class="icon-btn" href="#/editar/${encodeURIComponent(r.id)}" title="Editar">${icon('edit')}</a>
      <span class="sep"></span>
      ${steps.length ? `<button class="btn small primary" data-act="cook">${icon('pot', 's')} Cozinhar</button>` : ''}
    </div>
    ${m.cooked?.length ? `<div class="act-label" style="margin-top:8px">Feita ${plural(m.cooked.length, 'vez', 'vezes')} · última em ${fmtDate(lastCooked(r))}</div>` : ''}

    ${ingHTML ? `<section class="section"><h2>Ingredientes <button class="h-act" data-act="uncheck">${ck.size ? 'desmarcar' : ''}</button></h2><ul class="ing">${ingHTML}</ul>
      ${pantryList.length ? '<p class="faint" style="font-size:13px;margin-top:10px">Círculo tracejado = está na sua geladeira.</p>' : ''}</section>` : ''}
    ${steps.length ? `<section class="section"><h2>Preparo</h2><ol class="steps">${steps.map((s) => s.grp ? `<li class="grp">${esc(s.grp)}</li>` : `<li class="${s.plain ? 'plain' : ''}">${withTimers(inline(s.text))}</li>`).join('')}</ol></section>` : ''}
    ${r.notesMd ? `<section class="section"><h2>Observações</h2><details class="more"><summary>Notas da ficha, divergências e conferência visual</summary><div class="prose">${block(r.notesMd)}</div></details>
      <details class="more"><summary>Ficha técnica completa</summary><dl class="kv prose" style="margin-top:12px">
        ${[['Tempo', r.timeText], ['Rendimento', r.yieldText], ['Dificuldade', r.difficultyText], ['Preço', r.priceText], ['Completude', r.completenessText], ['Tópicos', (r.topics || []).join(', ')], ['Origem', r.lote ? `Lote ${r.lote}, nº ${r.num}` : 'Adicionada por você']].filter(([, v]) => v).map(([k, v]) => `<dt>${k}</dt><dd>${inline(v)}</dd>`).join('')}
      </dl></details></section>` : ''}

    <section class="section"><h2>Minhas anotações</h2>
      <div style="display:flex;align-items:center;gap:12px;margin-bottom:10px"><span class="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-rate="${n}" class="${(m.rating || 0) >= n ? 'on' : ''}" title="${n}">${icon('star', (m.rating || 0) >= n ? 'fill' : '')}</button>`).join('')}</span><span class="faint" style="font-size:13px">${m.rating ? '' : 'sua nota'}</span></div>
      <textarea class="note" id="note" rows="3" placeholder="Ajustes que você fez, o que mudaria da próxima vez…">${esc(m.note || '')}</textarea>
      ${m.cooked?.length ? `<div class="history">${m.cooked.slice().reverse().map((d) => `<span class="chip tag soft">${fmtDate(d)} <button class="x" data-uncook="${d}" title="Remover">×</button></span>`).join('')}</div>` : ''}
    </section>

    ${sims.length ? `<section class="section"><h2>Parecidas</h2><div class="similar">${sims.map((s, i) => cardHTML(s, { i, small: true })).join('')}</div></section>` : ''}
  </article>`;

  // eventos locais
  $('.facts').addEventListener('click', (e) => {
    const f = e.target.closest('[data-tip]'); if (!f) return;
    const [, , tip] = facts[+f.dataset.tip];
    const box = $('#tip');
    box.innerHTML = box.dataset.i === f.dataset.tip ? '' : `<div class="tip-out">${inline(tip)}</div>`;
    box.dataset.i = box.innerHTML ? f.dataset.tip : '';
  });
  $('.ing')?.addEventListener('click', (e) => {
    const li = e.target.closest('[data-ing]'); if (!li) return;
    const k = +li.dataset.ing; ck.has(k) ? ck.delete(k) : ck.add(k); li.classList.toggle('done');
    $('[data-act="uncheck"]').textContent = ck.size ? 'desmarcar' : '';
  });
  $('#photoin').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    toast('Enviando foto…');
    try {
      const res = await store.uploadPhoto(r.id, await resizeImage(f));
      toast(res === 'online' ? 'Foto salva online (aparece nos outros aparelhos em ~1 min)' : 'Foto salva neste aparelho');
    } catch (err) { toast('Não consegui enviar: ' + err.message); }
  };
  const note = $('#note'); let nt;
  note.addEventListener('input', () => { clearTimeout(nt); nt = setTimeout(() => store.setMark(r.id, { note: note.value }), 700); });
  view().onclick = (e) => {
    const t = e.target.closest('[data-act],[data-rate],[data-uncook],[data-timer]'); if (!t) return;
    if (t.dataset.timer) { startTimer(+t.dataset.timer, r.title); return; }
    if (t.dataset.rate) { const n = +t.dataset.rate; store.setMark(r.id, { rating: m.rating === n ? 0 : n }); return; }
    if (t.dataset.uncook) { store.uncook(r.id, t.dataset.uncook); return; }
    const a = t.dataset.act;
    if (a === 'fav') { store.toggle(r.id, 'fav'); toast(store.mark(r.id).fav ? 'Nas favoritas' : 'Removida das favoritas'); }
    if (a === 'queue') { store.toggle(r.id, 'queue'); toast(store.mark(r.id).queue ? 'Na fila de “quero fazer”' : 'Saiu da fila'); }
    if (a === 'cooked') cookedSheet(r);
    if (a === 'cart') shoppingSheet(r, ck);
    if (a === 'share') shareRecipe(r);
    if (a === 'cook') cookMode(r, steps);
    if (a === 'photo-reset') { store.resetPhoto(r.id); toast('Voltou para a foto original'); }
    if (a === 'uncheck') { ck.clear(); $$('.ing li.done').forEach((li) => li.classList.remove('done')); t.textContent = ''; }
    if (a === 'back') history.length > 1 ? history.back() : (location.hash = '#/');
  };
}

function photoNote(r) {
  const own = store.localPhotos[r.id] || store.mark(r.id).photo;
  if (own) return `<div class="photo-note">sua foto · <button class="link" data-act="photo-reset">usar a original</button></div>`;
  if (r.photoSource === 'stock') {
    const c = r.photoCredit || {};
    return `<div class="photo-note">foto ilustrativa${c.author ? ` · ${esc(c.author)}` : ''}${c.license ? ` · ${esc(c.license)}` : ''}${c.url ? ` · <a class="link" href="${esc(c.url)}" target="_blank" rel="noopener">Wikimedia</a>` : ''}</div>`;
  }
  if (!r.photo) return '<div class="photo-note">sem foto — toque na câmera para adicionar</div>';
  return '';
}
function resizeImage(file, max = 1000) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL('image/jpeg', 0.82)); URL.revokeObjectURL(img.src);
    };
    img.onerror = () => reject(new Error('imagem inválida'));
    img.src = URL.createObjectURL(file);
  });
}

function cookedSheet(r) {
  const today = new Date().toISOString().slice(0, 10);
  openSheet(`<h3>Fiz essa receita</h3>
    <div class="field"><span>Quando?</span><input type="date" id="cd" value="${today}" max="${today}"></div>
    <div class="field"><span>Que nota você dá?</span><div class="stars" id="cr">${[1, 2, 3, 4, 5].map((n) => `<button data-n="${n}" class="${(r.mark?.rating || 0) >= n ? 'on' : ''}">${icon('star', (r.mark?.rating || 0) >= n ? 'fill' : '')}</button>`).join('')}</div></div>
    <div class="foot"><button class="btn ghost" data-act="close-sheet">Cancelar</button><button class="btn primary" id="csave">Registrar</button></div>`, (sh) => {
    let rating = r.mark?.rating || 0;
    $('#cr', sh).onclick = (e) => { const b = e.target.closest('[data-n]'); if (!b) return; rating = +b.dataset.n; $$('#cr button', sh).forEach((x, i) => { x.classList.toggle('on', i < rating); x.innerHTML = icon('star', i < rating ? 'fill' : ''); }); };
    $('#csave', sh).onclick = () => { store.cooked(r.id, $('#cd', sh).value || today); if (rating) store.setMark(r.id, { rating }); closeSheet(); toast('Registrado no diário'); };
  });
}

function shoppingSheet(r, ck) {
  const pTerms = store.pref('pantry', []).map(norm);
  const items = (r.ingredients || []).filter((it, i) => !ck.has(i) && !pTerms.some((p) => p && norm(it.text).includes(p)));
  const text = `${r.title}\n\n${items.map((i) => `• ${i.name || i.text}`).join('\n')}`;
  openSheet(`<h3>Lista de compras</h3>
    <p class="muted" style="font-size:14px;margin:0 0 12px">${items.length} itens — tirei o que já está marcado ou na geladeira.</p>
    <div class="code" id="shop">${esc(text)}</div>
    <div class="foot"><button class="btn ghost" data-act="close-sheet">Fechar</button><button class="btn primary" id="scopy">${icon('copy', 's')} Copiar</button></div>`, (sh) => {
    $('#scopy', sh).onclick = async () => {
      if (navigator.share && matchMedia('(hover: none)').matches) { try { await navigator.share({ title: 'Lista de compras', text }); return; } catch {} }
      await navigator.clipboard.writeText(text); toast('Lista copiada');
    };
  });
}

async function shareRecipe(r) {
  const text = `${r.title}${r.handle ? ` — ${r.handle}` : ''}`;
  const url = r.url || location.href;
  if (navigator.share) { try { await navigator.share({ title: r.title, text, url }); return; } catch { return; } }
  await navigator.clipboard.writeText(`${text}\n${url}`); toast('Link copiado');
}

// ---------------------------------------------------------------- modo cozinha
async function cookMode(r, steps) {
  const real = steps.filter((s) => !s.grp);
  let i = 0; let lock = null; let showIng = false;
  try { lock = await navigator.wakeLock?.request('screen'); } catch {}
  const el = document.createElement('div'); el.className = 'cook';
  document.body.append(el); document.body.style.overflow = 'hidden';
  const groupOf = (idx) => { let g = ''; let n = -1; for (const s of steps) { if (s.grp) g = s.grp; else if (++n === idx) return g; } return g; };
  const draw = () => {
    el.innerHTML = `<div class="cook-top"><button class="icon-btn" data-c="close" title="Sair">${icon('x')}</button><div class="t">${esc(r.title)}</div>
        <button class="chip tag ${showIng ? 'on' : ''}" data-c="ing">${icon('ingredients', 's')} ingredientes</button></div>
      <div class="cook-prog"><i style="width:${((i + 1) / real.length) * 100}%"></i></div>
      <div class="cook-body">${showIng
        ? `<div class="cook-ing"><ul class="ing">${(r.ingredients || []).map((it) => `<li><span class="box"></span><span>${inline(it.text)}</span></li>`).join('')}</ul></div>`
        : `<div class="cook-n">${groupOf(i) ? esc(groupOf(i)) + ' · ' : ''}Passo ${i + 1} de ${real.length}</div><div class="cook-step">${withTimers(inline(real[i].text))}</div>`}</div>
      <div class="cook-nav"><button class="btn" data-c="prev" ${i === 0 ? 'disabled' : ''}>${icon('back', 's')} Anterior</button>
        ${i < real.length - 1 ? `<button class="btn primary" data-c="next">Próximo ${icon('next', 's')}</button>` : `<button class="btn accent" data-c="done">${icon('check', 's')} Terminei</button>`}</div>`;
  };
  const close = () => { el.remove(); document.body.style.overflow = ''; lock?.release?.(); document.removeEventListener('keydown', key); };
  const key = (e) => { if (e.key === 'ArrowRight' && i < real.length - 1) { i++; draw(); } if (e.key === 'ArrowLeft' && i > 0) { i--; draw(); } if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  el.onclick = (e) => {
    const t = e.target.closest('[data-c],[data-timer]'); if (!t) return;
    if (t.dataset.timer) { startTimer(+t.dataset.timer, `${r.title} · passo ${i + 1}`); return; }
    const c = t.dataset.c;
    if (c === 'close') close();
    if (c === 'next') { i++; showIng = false; draw(); }
    if (c === 'prev') { i--; showIng = false; draw(); }
    if (c === 'ing') { showIng = !showIng; draw(); }
    if (c === 'done') { close(); cookedSheet(r); }
  };
  let sx = 0;
  el.addEventListener('touchstart', (e) => { sx = e.touches[0].clientX; }, { passive: true });
  el.addEventListener('touchend', (e) => { const dx = e.changedTouches[0].clientX - sx; if (Math.abs(dx) > 70 && !showIng) { if (dx < 0 && i < real.length - 1) i++; else if (dx > 0 && i > 0) i--; draw(); } });
  draw();
}

// ================================================================ DECIDIR
const dec = { mode: 'perguntas', time: 'any', want: 'any', effort: 'any', budget: 'any', salt: 0, duel: null };
const WANTS = [
  ['any', 'Tanto faz'], ['Carne bovina', 'Carne'], ['Frango', 'Frango'], ['Porco', 'Porco'], ['Peixe & frutos do mar', 'Peixe/mar'],
  ['Vegetariano', 'Sem carne'], ['Ovos', 'Ovos'], ['massa', 'Massa'], ['sopa', 'Sopa/ramen'], ['arroz', 'Arroz/bowl'], ['lanche', 'Lanche'], ['doce', 'Doce'],
  ['asia', 'Algo asiático'], ['br', 'Brasileiro'], ['it', 'Italiano'],
];
function decideFilter(r) {
  if (r.isRanking || r.course === 'Técnicas' || r.course === 'Molhos & bases') return false;
  const t = dec.time;
  if (t === '20' && !(r.active != null && r.active <= 20 && r.wait < 30)) return false;
  if (t === '40' && !(r.active != null && r.active <= 40 && r.wait < 60)) return false;
  if (t === '90' && !(r.active != null && r.active <= 90 && r.wait < 120)) return false;
  if (t === 'proj' && !((r.minutes || 0) >= 120)) return false;
  const w = dec.want;
  const map = { massa: 'Massas & noodles', sopa: 'Sopas & ramen', arroz: 'Arroz & bowls', lanche: 'Lanches & sanduíches', doce: 'Doces & sobremesas' };
  if (w === 'asia' && !['Japonesa', 'Chinesa', 'Coreana', 'Tailandesa', 'Indiana', 'Asiática (fusão)'].includes(r.cuisine)) return false;
  if (w === 'br' && r.cuisine !== 'Brasileira') return false;
  if (w === 'it' && r.cuisine !== 'Italiana') return false;
  if (map[w] && r.course !== map[w]) return false;
  if (PROTEIN_LABELS.includes(w) && r.protein !== w) return false;
  if (w === 'any' && r.course === 'Doces & sobremesas' && context().part !== 'tarde') return false;
  if (dec.effort === 'easy' && !(r.difficulty != null && r.difficulty <= 1.5)) return false;
  if (dec.effort === 'hard' && !((r.difficulty || 0) >= 2)) return false;
  if (dec.budget === 'low' && !(avgPrice(r) != null && avgPrice(r) <= 60)) return false;
  if (dec.budget === 'mid' && !(avgPrice(r) != null && avgPrice(r) <= 120)) return false;
  return true;
}
const PROTEIN_LABELS = Object.values(PROTEIN);
function candidates(salt) {
  const ctx = context();
  return store.all().filter(decideFilter).map((r) => ({ r, ...suggestScore(r, ctx, 'd' + salt) })).sort((a, b) => b.score - a.score);
}

function decide() {
  const q = (key, label, opts) => `<div class="q"><span class="eyebrow">${label}</span><div class="chips">${opts.map(([v, l]) => `<button class="chip ${dec[key] === v ? 'on' : ''}" data-q="${key}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div></div>`;
  view().innerHTML = `
    <section class="hero"><div class="eyebrow">Escolher pra mim</div><h1 class="h-xl" style="margin-top:8px">Sem saber o que fazer?</h1>
      <p>Responda rapidinho, ou deixe a sorte decidir.</p></section>
    <div class="modes">
      <button class="mode ${dec.mode === 'perguntas' ? 'on' : ''}" data-mode="perguntas">${icon('sparkle')}<b>Sugestões</b><small>3 opções com o porquê</small></button>
      <button class="mode ${dec.mode === 'duelo' ? 'on' : ''}" data-mode="duelo">${icon('versus')}<b>Duelo</b><small>8 receitas, uma de cada vez</small></button>
      <button class="mode ${dec.mode === 'roleta' ? 'on' : ''}" data-mode="roleta">${icon('wheel')}<b>Roleta</b><small>deixa o acaso escolher</small></button>
    </div>
    ${q('time', 'Quanto tempo você tem?', [['any', 'Tanto faz'], ['20', 'Uns 20 min'], ['40', 'Até 40 min'], ['90', 'Até 1h30'], ['proj', 'A tarde toda']])}
    ${q('want', 'Vontade de…', WANTS)}
    ${q('effort', 'Disposição', [['any', 'Normal'], ['easy', 'Preguiça'], ['hard', 'Quero um desafio']])}
    ${q('budget', 'Orçamento', [['any', 'Tanto faz'], ['low', 'Econômico'], ['mid', 'Até ~R$ 120']])}
    <div id="dout" style="margin-top:30px"></div>`;
  view().onclick = (e) => {
    const qb = e.target.closest('[data-q]');
    if (qb) { dec[qb.dataset.q] = qb.dataset.v; dec.salt = 0; dec.duel = null; $$(`[data-q="${qb.dataset.q}"]`).forEach((b) => b.classList.toggle('on', b === qb)); drawDecide(); return; }
    const mb = e.target.closest('[data-mode]');
    if (mb) { dec.mode = mb.dataset.mode; dec.duel = null; $$('[data-mode]').forEach((b) => b.classList.toggle('on', b === mb)); drawDecide(); return; }
    const a = e.target.closest('[data-d]'); if (!a) return;
    const d = a.dataset.d;
    if (d === 'more') { dec.salt++; drawDecide(); }
    if (d === 'pick') { duelPick(+a.dataset.i); }
    if (d === 'restart') { dec.duel = null; dec.salt++; drawDecide(); }
    if (d === 'spin') spin();
  };
  drawDecide();
}
function drawDecide() {
  const out = $('#dout'); if (!out) return;
  const cands = candidates(dec.mode === 'perguntas' ? 0 : dec.salt);
  if (!cands.length) { out.innerHTML = `<div class="empty" style="padding:30px 0">Nenhuma receita com essa combinação. Afrouxe algum critério.</div>`; return; }
  if (dec.mode === 'perguntas') {
    const pool = cands.slice(0, 18);
    const pages = Math.max(1, Math.ceil(pool.length / 3));
    const page = dec.salt % pages;
    const picks = pool.slice(page * 3, page * 3 + 3);
    out.innerHTML = `<div class="group-h"><h2>Que tal…</h2><span class="n">${plural(cands.length, 'receita combina', 'receitas combinam')}</span></div>
      <div class="picks">${picks.map(({ r, why }, i) => cardHTML(r, { why: reasons(r, why), i })).join('')}</div>
      <div style="margin-top:18px"><button class="btn small" data-d="more">${icon('shuffle', 's')} Outras opções</button></div>`;
  }
  if (dec.mode === 'duelo') {
    if (!dec.duel) {
      const pool = cands.slice(0, 16).sort(() => Math.random() - 0.5).slice(0, 8).map((x) => x.r);
      dec.duel = { round: pool, next: [], i: 0, total: pool.length - 1, done: 0 };
    }
    const D = dec.duel;
    if (D.round.length === 1 && !D.next.length) {
      const w = D.round[0];
      out.innerHTML = `<div class="group-h"><h2>A vencedora</h2></div><div class="picks" style="max-width:260px">${cardHTML(w, { why: reasons(w, []) })}</div>
        <div style="margin-top:18px;display:flex;gap:10px"><a class="btn primary" href="#/r/${encodeURIComponent(w.id)}">Bora fazer</a><button class="btn" data-d="restart">Outro duelo</button></div>`;
      return;
    }
    if (D.i >= D.round.length - 1) { if (D.i === D.round.length - 1) D.next.push(D.round[D.i]); D.round = D.next; D.next = []; D.i = 0; return drawDecide(); }
    const a = D.round[D.i]; const b = D.round[D.i + 1];
    out.innerHTML = `<div class="group-h"><h2>Qual você prefere?</h2><span class="n">${D.done + 1} de ${D.total}</span></div>
      <div class="duel"><div data-d="pick" data-i="0">${cardHTML(a, { why: reasons(a, []) }).replace(/href="#\/r\/[^"]+"/, '')}</div><span class="vs">VS</span><div data-d="pick" data-i="1">${cardHTML(b, { why: reasons(b, []) }).replace(/href="#\/r\/[^"]+"/, '')}</div></div>
      <div class="bracket">${Array.from({ length: D.total }, (_, k) => `<i class="${k < D.done ? 'on' : ''}"></i>`).join('')}</div>`;
  }
  if (dec.mode === 'roleta') {
    out.innerHTML = `<div class="wheel"><div class="spin-title" id="spint">${plural(Math.min(cands.length, 24), 'receita na roleta', 'receitas na roleta')}</div>
      <div id="spinres"></div><button class="btn primary" data-d="spin" id="spinb">${icon('wheel', 's')} Girar</button></div>`;
  }
}
function duelPick(k) {
  const D = dec.duel; const a = D.round[D.i]; const b = D.round[D.i + 1];
  D.next.push(k === 0 ? a : b); D.i += 2; D.done++;
  if (D.i === D.round.length - 1) { D.next.push(D.round[D.i]); D.i++; }
  if (D.i >= D.round.length) { D.round = D.next; D.next = []; D.i = 0; }
  drawDecide();
}
function spin() {
  const pool = candidates(Math.floor(Math.random() * 1e6)).slice(0, 24).map((x) => x.r);
  const titleEl = $('#spint'); const res = $('#spinres'); const btn = $('#spinb');
  btn.disabled = true; res.innerHTML = '';
  const winner = pool[Math.floor(Math.random() * pool.length)];
  let n = 0; const steps = 22;
  const tick = () => {
    const r = n >= steps ? winner : pool[Math.floor(Math.random() * pool.length)];
    titleEl.textContent = r.title;
    if (n++ < steps) setTimeout(tick, 40 + n * n * 0.9);
    else { res.innerHTML = `<div style="max-width:220px;margin:0 auto 18px">${cardHTML(winner, { why: reasons(winner, []) })}</div>`; btn.disabled = false; btn.innerHTML = `${icon('wheel', 's')} Girar de novo`; navigator.vibrate?.(30); }
  };
  tick();
}
function reasons(r, why) {
  const bits = [...why];
  if (r.active != null && r.active <= 30 && !bits.length) bits.push(`${fmtMinutes(r.active)} de mão na massa`);
  if ((r.completeness || 0) >= 2.5 && bits.length < 2) bits.push('ficha completa');
  if (r.wait >= 240) bits.push('comece com antecedência');
  return bits.slice(0, 2).join(' · ');
}

// ================================================================ GELADEIRA
let vocabCache = null;
function pantry() {
  const list = store.pref('pantry', []);
  vocabCache = vocabCache || ingredientVocabulary(store.all());
  const quick = vocabCache.filter((v) => !list.some((p) => norm(p) === v)).slice(0, 28);
  view().innerHTML = `
    <section class="hero"><div class="eyebrow">O que tem em casa</div><h1 class="h-xl" style="margin-top:8px">Cozinhar com o que tem</h1>
      <p>Diga o que está na geladeira e na despensa. Sal, água, óleo e açúcar já contam como “tem”.</p></section>
    <form class="pantry-in" id="pform"><input id="pin" list="vocab" placeholder="ex.: frango, shoyu, arroz…" autocomplete="off"><button class="btn primary">Adicionar</button></form>
    <datalist id="vocab">${vocabCache.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>
    <div class="chips" style="margin-top:14px">${list.map((p) => `<button class="chip on" data-prm="${esc(p)}">${esc(p)} <span class="x">×</span></button>`).join('')}${list.length ? '<button class="chip tag" data-act="pclear">limpar tudo</button>' : ''}</div>
    <div class="q"><span class="eyebrow">Toque para adicionar</span><div class="chips">${quick.map((v) => `<button class="chip tag" data-padd="${esc(v)}">+ ${esc(v)}</button>`).join('')}</div></div>
    <div id="pres" style="margin-top:26px"></div>`;
  const add = (v) => { v = v.trim().toLowerCase(); if (!v) return; const cur = store.pref('pantry', []); if (!cur.includes(v)) store.setPref('pantry', [...cur, ...v.split(/\s*,\s*/).filter(Boolean)]); };
  $('#pform').onsubmit = (e) => { e.preventDefault(); add($('#pin').value); $('#pin').value = ''; };
  view().onclick = (e) => {
    const a = e.target.closest('[data-padd]'); if (a) return add(a.dataset.padd);
    const rm = e.target.closest('[data-prm]'); if (rm) return store.setPref('pantry', store.pref('pantry', []).filter((p) => p !== rm.dataset.prm));
    if (e.target.closest('[data-act="pclear"]')) store.setPref('pantry', []);
  };
  const res = pantryMatch(store.all(), list).slice(0, 40);
  $('#pres').innerHTML = !list.length ? '' : !res.length ? '<div class="empty">Nenhuma receita usa esses ingredientes.</div>' : `
    <div class="group-h"><h2>Dá pra fazer</h2><span class="n">ordenado pelo quanto você já tem</span></div>
    ${res.map(({ r, have, need, pct }) => `<a class="match" href="#/r/${encodeURIComponent(r.id)}"><div class="poster">${pic(r)}</div><div>
      <h3>${esc(r.title)}</h3><div class="bar"><i style="width:${Math.round(pct * 100)}%"></i></div>
      <div class="miss">${Math.round(pct * 100)}% · tem ${have.length}${need.length ? ` · falta: <b>${need.slice(0, 5).map((n) => esc(n.name || n.text)).join(', ')}</b>${need.length > 5 ? ` +${need.length - 5}` : ''}` : ' · tem tudo!'}</div></div></a>`).join('')}`;
  setTimeout(() => $('#pin')?.focus({ preventScroll: true }), 50);
}

// ================================================================ DIÁRIO
function journal() {
  const all = store.all();
  const cooked = all.filter((r) => r.mark?.cooked?.length);
  const events = cooked.flatMap((r) => r.mark.cooked.map((d) => ({ d, r }))).sort((a, b) => b.d.localeCompare(a.d));
  const queue = all.filter((r) => r.mark?.queue);
  const favs = all.filter((r) => r.mark?.fav);
  const byCuisine = {}; for (const e of events) byCuisine[e.r.cuisine] = (byCuisine[e.r.cuisine] || 0) + 1;
  const topC = Object.entries(byCuisine).sort((a, b) => b[1] - a[1])[0];
  const month = new Date().toISOString().slice(0, 7);
  const forgotten = all.filter((r) => !r.isRanking && !r.mark?.cooked?.length && r.order && r.order > all.length * 0.6 && (r.completeness || 0) >= 2).slice(-8).reverse();
  view().innerHTML = `
    <section class="hero"><div class="eyebrow">Seu caderno</div><h1 class="h-xl" style="margin-top:8px">Diário</h1></section>
    <div class="stats">
      <div class="stat"><b>${events.length}</b><small>vezes cozinhando</small></div>
      <div class="stat"><b>${cooked.length}</b><small>receitas diferentes</small></div>
      <div class="stat"><b>${events.filter((e) => e.d.startsWith(month)).length}</b><small>neste mês</small></div>
      <div class="stat"><b>${Math.round((cooked.length / Math.max(1, all.filter((r) => !r.isRanking).length)) * 100)}%</b><small>do acervo testado</small></div>
      ${topC ? `<div class="stat"><b style="font-size:20px;padding:6px 0 4px">${esc(topC[0])}</b><small>culinária mais feita</small></div>` : ''}
    </div>
    <section class="section"><h2>Quero fazer · ${queue.length}</h2>${queue.length ? `<div class="grid">${queue.map((r, i) => cardHTML(r, { i })).join('')}</div>` : '<p class="muted">Use o marcador ' + icon('bookmark', 's').replace('class="ico s"', 'class="ico s" style="display:inline;vertical-align:-3px"') + ' numa receita para montar sua fila.</p>'}</section>
    <section class="section"><h2>Histórico</h2>${events.length ? `<ul class="timeline">${events.slice(0, 60).map(({ d, r }) => `<li><time>${fmtDate(d)}</time><a href="#/r/${encodeURIComponent(r.id)}">${esc(r.title)}</a><span class="faint">${r.mark.rating ? '★'.repeat(r.mark.rating) : ''}</span></li>`).join('')}</ul>` : '<p class="muted">Quando fizer uma receita, toque em ✓ para registrar aqui.</p>'}</section>
    <section class="section"><h2>Favoritas · ${favs.length}</h2>${favs.length ? `<div class="grid">${favs.map((r, i) => cardHTML(r, { i })).join('')}</div>` : '<p class="muted">Nenhuma favorita ainda.</p>'}</section>
    ${forgotten.length ? `<section class="section"><h2>Salvas há tempo, nunca feitas</h2><div class="grid">${forgotten.map((r, i) => cardHTML(r, { i })).join('')}</div></section>` : ''}
    <section class="section"><h2>Mais</h2><div class="chips"><a class="chip" href="#/nova">${icon('plus', 's')} Adicionar receita</a><a class="chip" href="#/ajustes">${icon('gear', 's')} Sincronização e backup</a></div></section>`;
}

// ================================================================ EDITOR
const AI_PROMPT = `Transcreva esta receita do Instagram para o formato abaixo, em português. Não invente quantidades, tempos ou temperaturas: quando não aparecerem, escreva "não informado".

## Título da receita

- **Autor/Autora:** @perfil (Nome)
- **Reel:** https://www.instagram.com/reel/...
- **Estilo:** uma frase sobre o estilo do prato
- **Tópicos:** palavra, palavra, palavra
- **Tempo de preparo:** ... (inclua uma estimativa total em minutos)
- **Rendimento:** ...
- **Dificuldade:** fácil | fácil a média | média | média a alta | alta
- **Preço estimado dos ingredientes:** R$ X a R$ Y
- **Completeness da receita no reel:** completa | quase completa | parcial | incompleta — e por quê

### Ingredientes
- item com quantidade

### Modo de preparo
1. passo

### Observações
- dicas, divergências`;

function editor(id) {
  const r = id ? store.get(id) : null;
  if (id && !r) { location.hash = '#/'; return; }
  const v = r || { title: '', url: '', author: '', style: '', topics: [], ingredientsMd: '', stepsMd: '', notesMd: '' };
  const opt = (obj, sel, none) => `${none ? `<option value="">${none}</option>` : ''}${Object.values(obj).map((o) => `<option ${o === sel ? 'selected' : ''}>${esc(o)}</option>`).join('')}`;
  view().innerHTML = `<div class="form">
    <button class="icon-btn back" data-act="back" title="Voltar" style="margin-left:-10px">${icon('back')}</button>
    <div class="eyebrow">${r ? 'Editar receita' : 'Nova receita'}</div>
    <h1 class="h-xl" style="margin:8px 0 6px">${r ? esc(r.title) : 'Adicionar receita'}</h1>
    ${r ? '' : `<div class="paste">
      <p><b>Atalho:</b> cole uma ficha no mesmo formato do arquivo original e eu preencho tudo. Não tem a ficha? <button class="link" data-act="prompt">copie este prompt</button> e cole numa IA junto com a legenda/transcrição do reel.</p>
      <textarea id="pastebox" rows="4" placeholder="## Nome da receita&#10;- **Autor/Autora:** @…&#10;- **Reel:** https://…"></textarea>
      <div style="margin-top:10px"><button class="btn small" data-act="parse">Preencher a partir da ficha</button></div></div>`}
    <form id="ef">
      <label class="field"><span>Título</span><input name="title" required value="${esc(v.title)}"></label>
      <div class="cols">
        <label class="field"><span>Link do reel</span><input name="url" type="url" inputmode="url" placeholder="https://www.instagram.com/reel/…" value="${esc(v.url)}"></label>
        <label class="field"><span>Autor</span><input name="author" placeholder="@perfil (Nome)" value="${esc(v.author)}"></label>
      </div>
      <label class="field"><span>Estilo</span><input name="style" value="${esc(v.style)}"></label>
      <label class="field"><span>Tópicos</span><input name="topics" placeholder="separe por vírgulas" value="${esc((v.topics || []).join(', '))}"></label>
      <div class="cols c3">
        <label class="field"><span>Tipo</span><select name="course">${opt(COURSE, v.course, 'Detectar automaticamente')}</select></label>
        <label class="field"><span>Culinária</span><select name="cuisine">${opt(CUISINE, v.cuisine, 'Detectar automaticamente')}</select></label>
        <label class="field"><span>Proteína</span><select name="protein">${opt(PROTEIN, v.protein, r ? 'Nenhuma' : 'Detectar automaticamente')}</select></label>
      </div>
      <div class="cols c3">
        <label class="field"><span>Tempo ativo (min)</span><input name="active" type="number" min="0" inputmode="numeric" value="${v.active ?? ''}"></label>
        <label class="field"><span>Espera (min)</span><input name="wait" type="number" min="0" inputmode="numeric" value="${v.wait || ''}"><small>geladeira, fermentação, marinada</small></label>
        <label class="field"><span>Dificuldade</span><select name="difficulty">${['', 1, 1.5, 2, 2.5, 3].map((d) => `<option value="${d}" ${(v.difficulty ?? '') === d ? 'selected' : ''}>${d === '' ? '—' : DIFF_LABEL(d)}</option>`).join('')}</select></label>
      </div>
      <div class="cols c3">
        <label class="field"><span>Custo mín. (R$)</span><input name="pmin" type="number" min="0" inputmode="numeric" value="${v.priceMin ?? ''}"></label>
        <label class="field"><span>Custo máx. (R$)</span><input name="pmax" type="number" min="0" inputmode="numeric" value="${v.priceMax ?? ''}"></label>
        <label class="field"><span>Ficha no reel</span><select name="completeness">${['', 3, 2, 1, 0].map((d) => `<option value="${d}" ${(v.completeness ?? '') === d ? 'selected' : ''}>${d === '' ? '—' : COMPLETE_LABEL(d)}</option>`).join('')}</select></label>
      </div>
      <label class="field"><span>Rendimento</span><input name="yieldText" value="${esc(v.yieldText || '')}"></label>
      <label class="field"><span>Ingredientes</span><textarea name="ingredientsMd" rows="8" placeholder="- 500 g de frango&#10;- 2 colheres de shoyu&#10;&#10;**Molho**&#10;- …">${esc(v.ingredientsMd)}</textarea><small>Um por linha começando com “- ”. Linhas em **negrito** viram subtítulos.</small></label>
      <label class="field"><span>Modo de preparo</span><textarea name="stepsMd" rows="8" placeholder="1. Tempere o frango…&#10;2. …">${esc(v.stepsMd)}</textarea><small>Durações como “8 minutos” viram timers tocáveis.</small></label>
      <label class="field"><span>Observações</span><textarea name="notesMd" rows="4">${esc(v.notesMd)}</textarea></label>
      <div class="foot" style="display:flex;gap:10px;margin-top:24px;align-items:center">
        ${r ? `<button type="button" class="btn ghost" data-act="del" style="color:var(--terra)">${icon('trash', 's')} ${r.userAdded ? 'Excluir' : 'Ocultar'}</button>` : ''}
        <span style="flex:1"></span>
        <button type="button" class="btn ghost" data-act="back">Cancelar</button>
        <button class="btn primary">${r ? 'Salvar' : 'Adicionar'}</button>
      </div>
    </form></div>`;
  const form = $('#ef');
  let parsed = null;
  view().onclick = async (e) => {
    const t = e.target.closest('[data-act]'); if (!t) return;
    const a = t.dataset.act;
    if (a === 'back') { e.preventDefault(); history.length > 1 ? history.back() : (location.hash = '#/'); }
    if (a === 'prompt') { e.preventDefault(); await navigator.clipboard.writeText(AI_PROMPT); toast('Prompt copiado'); }
    if (a === 'parse') {
      const txt = $('#pastebox').value.trim(); if (!txt) return;
      parsed = parseSingle(txt);
      const set = (n, val) => { if (val != null && val !== '') form.elements[n].value = val; };
      set('title', parsed.title); set('url', parsed.url); set('author', parsed.author); set('style', parsed.style);
      set('topics', parsed.topics.join(', ')); set('ingredientsMd', parsed.ingredientsMd); set('stepsMd', parsed.stepsMd); set('notesMd', parsed.notesMd); set('yieldText', parsed.yieldText);
      const tmp = (await import('./parser.js')).buildRecipe(parsed, { id: 'tmp' });
      set('active', tmp.active); set('pmin', tmp.priceMin); set('pmax', tmp.priceMax);
      if (tmp.difficulty != null) form.elements.difficulty.value = String(tmp.difficulty);
      if (tmp.completeness != null) form.elements.completeness.value = String(tmp.completeness);
      form.elements.course.value = tmp.course; form.elements.cuisine.value = tmp.cuisine; form.elements.protein.value = tmp.protein || '';
      toast(parsed.title ? 'Ficha lida — confira os campos' : 'Não reconheci o formato');
    }
    if (a === 'del') {
      if (!confirm(r.userAdded ? 'Excluir esta receita?' : 'Ocultar esta receita do acervo? (dá para desfazer importando um backup)')) return;
      store.deleteRecipe(r.id); toast(r.userAdded ? 'Receita excluída' : 'Receita ocultada'); location.hash = '#/';
    }
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(form));
    const num = (x) => (x === '' || x == null ? null : +x);
    const pmin = num(fd.pmin); const pmax = num(fd.pmax) ?? pmin;
    const diff = num(fd.difficulty); const comp = num(fd.completeness);
    const author = fd.author.trim();
    const base = r ? { ...r } : {};
    const data = {
      ...base,
      ...(parsed && !r ? { timeText: parsed.timeText, difficultyText: parsed.difficultyText, priceText: parsed.priceText, completenessText: parsed.completenessText } : {}),
      id: r?.id || ((fd.url.match(/\/(?:reel|p|tv)\/([\w-]+)/) || [])[1]) || `${slugify(fd.title)}-${Date.now().toString(36)}`,
      title: fd.title.trim(), url: fd.url.trim(), author, handle: (author.match(/@[\w.]+/) || [''])[0], authorName: (author.match(/\(([^)]+)\)/) || ['', ''])[1],
      style: fd.style.trim(), topics: fd.topics.split(',').map((x) => x.trim()).filter(Boolean),
      course: fd.course || undefined, cuisine: fd.cuisine || undefined, protein: fd.protein || (r ? null : undefined),
      active: num(fd.active), wait: num(fd.wait) || 0,
      yieldText: fd.yieldText, ingredientsMd: fd.ingredientsMd, stepsMd: fd.stepsMd, notesMd: fd.notesMd,
      ingredients: ingredientList(fd.ingredientsMd),
    };
    if (pmin != null) data.priceText = (r && r.priceMin === pmin && r.priceMax === pmax && r.priceText) || `R$ ${pmin} a R$ ${pmax}`;
    if (diff != null && (!r || r.difficulty !== diff)) data.difficultyText = DIFF_LABEL(diff).toLowerCase();
    if (comp != null && (!r || r.completeness !== comp)) data.completenessText = COMPLETE_LABEL(comp).toLowerCase();
    if (!data.timeText || (r && (r.active !== data.active || r.wait !== data.wait))) {
      if (data.active != null) data.timeText = `${fmtMinutes(data.active)} de trabalho${data.wait ? ` + ${fmtMinutes(data.wait)} de espera` : ''}`;
    }
    for (const k of ['course', 'cuisine', 'protein']) if (data[k] === undefined) delete data[k];
    delete data.mark; delete data._s; delete data._sug; delete data._why;
    const saved = store.saveRecipe(data);
    toast(r ? 'Receita atualizada' : 'Receita adicionada');
    location.hash = `#/r/${encodeURIComponent(saved.id)}`;
  };
}

// ================================================================ AJUSTES
let installEvt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });
function settings() {
  const c = store.cfg;
  const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  view().innerHTML = `<div class="form">
    <div class="eyebrow">Ajustes</div><h1 class="h-xl" style="margin:8px 0 6px">Sincronização</h1>
    <p class="muted">Suas marcações (favoritas, fila, notas, histórico, geladeira) e as receitas que você adicionar ficam salvas no arquivo <code>data/user.json</code> do repositório <b>${esc(c.owner)}/${esc(c.repo)}</b> — assim aparecem em qualquer aparelho. Para gravar, o app precisa de um token do GitHub com acesso só a esse repositório.</p>
    <p style="margin-top:14px"><span class="sync" data-s="${store.status === 'syncing' ? 'pending' : store.status}"><i></i> <span>${esc({ ok: 'Sincronizado', pending: 'Alterações pendentes', syncing: 'Sincronizando…', error: 'Erro: ' + store.statusMsg, local: 'Sem token: salvando só neste aparelho', idle: '' }[store.status])}</span></span></p>
    <details class="more" ${c.token ? '' : 'open'}><summary>Como criar o token (2 minutos)</summary>
      <ol class="steps-guide" style="margin-top:14px">
        <li>Abra <a class="link" href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">github.com/settings/personal-access-tokens/new</a> (token <i>fine-grained</i>).</li>
        <li>Dê um nome (ex.: “InstaFood app”) e escolha uma validade longa.</li>
        <li>Em <b>Repository access</b>, marque <b>Only select repositories</b> e escolha <b>${esc(c.repo)}</b>.</li>
        <li>Em <b>Permissions → Repository permissions → Contents</b>, escolha <b>Read and write</b>.</li>
        <li>Gere, copie e cole abaixo. Ele fica salvo só neste aparelho; repita em cada aparelho que quiser usar para editar.</li>
      </ol></details>
    <form id="sf">
      <label class="field"><span>Token do GitHub</span><input name="token" type="password" autocomplete="off" placeholder="github_pat_…" value="${esc(c.token)}"></label>
      <details class="more"><summary>Repositório</summary>
        <div class="cols c3"><label class="field"><span>Dono</span><input name="owner" value="${esc(c.owner)}"></label><label class="field"><span>Repositório</span><input name="repo" value="${esc(c.repo)}"></label><label class="field"><span>Branch</span><input name="branch" value="${esc(c.branch)}"></label></div>
      </details>
      <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap"><button class="btn primary">Salvar e sincronizar</button>${c.token ? '<button type="button" class="btn ghost" data-act="forget">Remover token deste aparelho</button>' : ''}</div>
    </form>

    <h1 class="h-l" style="margin-top:44px">Backup</h1>
    <p class="muted">Exporte ou importe seus dados (marcações e receitas adicionadas) como JSON.</p>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn small" data-act="export">Exportar</button><label class="btn small">Importar<input type="file" accept="application/json" id="imp" hidden></label></div>

    <h1 class="h-l" style="margin-top:44px">Instalar como app</h1>
    ${standalone ? '<p class="muted">Você já está usando como app. 🍜</p>' : `
      <p class="muted"><b>iPhone/iPad (Safari):</b> toque em Compartilhar → <i>Adicionar à Tela de Início</i>.<br><b>Android/Chrome:</b> menu ⋮ → <i>Instalar app</i>.</p>
      ${installEvt ? '<button class="btn small primary" data-act="install">Instalar agora</button>' : ''}`}
    <p class="faint" style="margin-top:40px;font-size:13px">${store.base.length} receitas do arquivo original · ${Object.keys(store.user.recipes).length} adicionadas/editadas por você.</p>
  </div>`;
  $('#sf').onsubmit = async (e) => {
    e.preventDefault();
    const fd = Object.fromEntries(new FormData(e.target));
    store.saveCfg({ token: fd.token.trim(), owner: fd.owner.trim(), repo: fd.repo.trim(), branch: fd.branch.trim() || 'main' });
    if (!store.cfg.token) { store.setStatus('local'); toast('Salvando só neste aparelho'); return settings(); }
    try { await store.testToken(); store.sha = null; await store.pull(); toast(store.status === 'ok' ? 'Conectado e sincronizado' : 'Erro: ' + store.statusMsg); } catch (err) { toast(err.message); store.setStatus('error', err.message); }
    settings();
  };
  view().onclick = async (e) => {
    const t = e.target.closest('[data-act]'); if (!t) return;
    const a = t.dataset.act;
    if (a === 'forget') { store.saveCfg({ token: '' }); store.setStatus('local'); settings(); }
    if (a === 'export') {
      const blob = new Blob([store.exportJSON()], { type: 'application/json' });
      const link = document.createElement('a'); link.href = URL.createObjectURL(blob); link.download = `instafood-backup-${new Date().toISOString().slice(0, 10)}.json`; link.click();
    }
    if (a === 'install' && installEvt) { installEvt.prompt(); installEvt = null; }
  };
  $('#imp').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { store.importJSON(await f.text()); toast('Backup importado'); } catch { toast('Arquivo inválido'); }
  };
}

// ================================================================ eventos globais
document.addEventListener('click', (e) => {
  const t = e.target;
  const open = t.closest('[data-open]');
  if (open) { e.preventDefault(); e.stopPropagation(); window.open(open.dataset.open, '_blank', 'noopener'); return; }
  const tdel = t.closest('[data-tdel]'); if (tdel) { const i = timers.findIndex((x) => x.id === tdel.dataset.tdel); if (i >= 0) timers.splice(i, 1); renderTimers(); return; }
  const tadd = t.closest('[data-tadd]'); if (tadd) { const tm = timers.find((x) => x.id === tadd.dataset.tadd); if (tm) tm.end += 60000; renderTimers(); return; }
  const unf = t.closest('[data-unf]');
  if (unf) { const k = unf.dataset.unf; const v = unf.dataset.v; if (Array.isArray(ui.f[k])) ui.f[k] = ui.f[k].filter((x) => x !== v); else ui.f[k] = 0; saveUI(); renderResults(); return; }
  const grp = t.closest('#results .group-h.fold');
  if (grp) { toggleFold(grp); return; }
  const a = t.closest('[data-act]')?.dataset.act;
  if (!a) {
    const card = t.closest('#results a[href^="#/r/"], #now a[href^="#/r/"]');
    if (card) sessionStorage.setItem('instafood:scroll', String(window.scrollY));
    return;
  }
  if (a === 'filters') openFilters();
  if (a === 'close-sheet') closeSheet();
  if (a === 'clear-f') { ui.f = {}; saveUI(); closeSheet(); renderResults(); }
  if (a === 'clear-q') { ui.q = ''; saveUI(); explore(); $('#q').focus(); }
  if (a === 'clear-all') { ui.q = ''; ui.f = {}; saveUI(); explore(); }
  if (a === 'fold-all') foldAll();
  if (a === 'layout') { ui.layout = ui.layout === 'grid' ? 'list' : 'grid'; saveUI(); explore(); }
});
document.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('#results .group-h.fold')) { e.preventDefault(); toggleFold(e.target); return; }
  if (e.key === '/' && !/input|textarea|select/i.test(document.activeElement.tagName)) {
    e.preventDefault(); if (current !== '') location.hash = '#/'; setTimeout(() => $('#q')?.focus(), 30);
  }
  if (e.key === 'Escape') { if ($('.sheet')) closeSheet(); else if (current === 'r') history.back(); }
});

// ================================================================ boot
let rerenderT;
store.on((kind) => {
  renderSync();
  if (kind === 'status') return;
  vocabCache = null;
  clearTimeout(rerenderT);
  rerenderT = setTimeout(() => {
    const active = document.activeElement;
    if (active && /textarea|input/i.test(active.tagName) && current !== '' && current !== 'geladeira') return; // não atrapalhar quem está digitando
    if (current === '') renderResults();
    else if (current === 'r') { const y = window.scrollY; route(); window.scrollTo(0, y); }
    else if (['diario', 'geladeira', 'decidir'].includes(current)) { const y = window.scrollY; route(); window.scrollTo(0, y); }
  }, 60);
});

shell();
window.addEventListener('hashchange', route);
store.init().then(() => { renderSync(); route(); });
renderSync();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js');
