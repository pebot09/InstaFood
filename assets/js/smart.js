// Busca inteligente, ordenação, agrupamento, sugestões e semelhança.
import { norm, timeBucket, priceBucket, DIFF_LABEL, COMPLETE_LABEL, fmtMinutes } from './parser.js';

const avgPrice = (r) => (r.priceMax == null ? null : (r.priceMin + r.priceMax) / 2);
const lastCooked = (r) => (r.mark?.cooked?.length ? r.mark.cooked[r.mark.cooked.length - 1] : null);
const daysSince = (iso) => (iso ? Math.floor((Date.now() - new Date(iso + 'T12:00').getTime()) / 864e5) : Infinity);

// ------------------------------------------------------------ índice de busca
const haystackCache = new WeakMap();
export function haystack(r) {
  let h = haystackCache.get(r);
  if (!h) {
    h = {
      title: norm(r.title),
      tags: norm([r.topics?.join(' '), r.cuisine, r.course, r.protein, r.style, r.handle, r.authorName, r.equipment?.join(' ')].join(' ')),
      ing: norm((r.ingredients || []).map((i) => i.text).join(' ')),
      all: '',
    };
    h.all = [h.title, h.tags, h.ing, norm(r.mark?.note || '')].join(' ');
    haystackCache.set(r, h);
  }
  return h;
}

// Palavras que viram filtros na busca. Cada uma: [regex sobre a consulta normalizada, rótulo, predicado]
const INTENTS = [
  [/\b(rapid[oa]s?|rapidinh[oa]|ligeir[oa]|pressa|quick)\b/, 'até 30 min', (r) => r.active != null && r.active <= 30 && r.wait < 60],
  [/\bate (\d+) ?(min|minutos)\b|\b(\d+) ?min(utos)?\b/, null, null], // tratado à parte
  [/\b(sem espera|hoje|agora)\b/, 'sem espera longa', (r) => r.wait < 60],
  [/\b(projeto|fim de semana|fds|demorad[oa]|elaborad[oa])\b/, 'projeto', (r) => (r.minutes || 0) >= 120 || (r.difficulty || 0) >= 2.5],
  [/\b(barat[oa]s?|economic[oa]s?|em conta)\b/, 'barata', (r) => avgPrice(r) != null && avgPrice(r) <= 60],
  [/\b(car[oa]s?|especial|chique|impressionar)\b/, 'especial', (r) => avgPrice(r) != null && avgPrice(r) >= 120],
  [/\b(facil|faceis|simples|preguica|preguicoso)\b/, 'fácil', (r) => r.difficulty != null && r.difficulty <= 1.5],
  [/\b(dificil|desafio|avancad[oa])\b/, 'desafio', (r) => (r.difficulty || 0) >= 2.5],
  [/\b(complet[oa]s?|com quantidades)\b/, 'receita completa', (r) => (r.completeness || 0) >= 2],
  [/\b(vegetarian[oa]s?|veg|vegan[oa]s?|sem carne)\b/, 'vegetariana', (r) => r.protein === 'Vegetariano' || (r.protein == null && !/carne|frango|porco|peixe|bacon|atum|camarao|salame|anchova/.test(haystack(r).ing))],
  [/\bsem forno\b/, 'sem forno', (r) => !r.equipment?.includes('Forno')],
  [/\b(air ?fryer|airfryer)\b/, 'air fryer', (r) => r.equipment?.includes('Air fryer')],
  [/\b(pressao|panela de pressao)\b/, 'panela de pressão', (r) => r.equipment?.includes('Panela de pressão')],
  [/\bmicro-?ondas\b/, 'micro-ondas', (r) => r.equipment?.includes('Micro-ondas')],
  [/\b(favorit[oa]s?|♥)\b/, 'favoritas', (r) => r.mark?.fav],
  [/\b(nunca fiz|nova?s?|inedit[oa]s?)\b/, 'nunca feitas', (r) => !r.mark?.cooked?.length],
  [/\b(ja fiz|feitas?)\b/, 'já feitas', (r) => r.mark?.cooked?.length],
  [/\b(fila|quero fazer)\b/, 'na fila', (r) => r.mark?.queue],
  [/\b(doce|doces|sobremesas?)\b/, 'doces', (r) => r.course === 'Doces & sobremesas'],
  [/\b(sopas?|caldos?|ramen|lamen)\b/, 'sopas & ramen', (r) => r.course === 'Sopas & ramen' || /ramen|lamen|sopa/.test(haystack(r).title)],
  [/\b(massas?|macarrao|noodles?|pasta)\b/, 'massas', (r) => r.course === 'Massas & noodles' || /macarrao|noodle|spaghetti|massa/.test(haystack(r).title)],
  [/\b(lanches?|sanduiches?|sanduba)\b/, 'lanches', (r) => r.course === 'Lanches & sanduíches'],
  [/\b(molhos?)\b/, 'molhos', (r) => r.course === 'Molhos & bases' || /molho|maionese/.test(haystack(r).title)],
  [/\b(cafe da manha|manha)\b/, 'café da manhã', (r) => r.course === 'Café da manhã'],
  [/\b(jantar a dois|romantic[oa]|date)\b/, 'jantar a dois', (r) => /romantic|a dois|jantar a dois/.test(haystack(r).tags)],
  [/\b(natal|natalin[oa])\b/, 'Natal', (r) => /natal/.test(haystack(r).tags + ' ' + haystack(r).title)],
  [/\b(frio|inverno|conforto|aconchego)\b/, 'comida de conforto', (r) => /conforto|inverno|frio|sopa|ensopad|braseado|ramen/.test(haystack(r).tags)],
  [/\b(calor|verao|leve|fresc[oa])\b/, 'leve e fresca', (r) => /salada|leve|baixa caloria|sorvete|gelad|cru|fresc/.test(haystack(r).tags + ' ' + haystack(r).title)],
  [/\b(proteic[oa]|fit|dieta|proteina)\b/, 'proteica/fit', (r) => /proteic|proteina|fit|dieta|baixa caloria|macros/.test(haystack(r).tags)],
];
const STOP = new Set(['de', 'da', 'do', 'das', 'dos', 'com', 'e', 'a', 'o', 'as', 'os', 'para', 'pra', 'um', 'uma', 'no', 'na', 'em', 'que', 'algo', 'receita', 'receitas', 'quero', 'comida', 'prato']);

const CUISINE_WORDS = {
  japones: 'Japonesa', japonesa: 'Japonesa', japao: 'Japonesa', chines: 'Chinesa', chinesa: 'Chinesa', coreano: 'Coreana', coreana: 'Coreana',
  tailandes: 'Tailandesa', tailandesa: 'Tailandesa', thai: 'Tailandesa', indiano: 'Indiana', indiana: 'Indiana', asiatico: null, asiatica: null,
  italiano: 'Italiana', italiana: 'Italiana', frances: 'Francesa', francesa: 'Francesa', brasileiro: 'Brasileira', brasileira: 'Brasileira',
  americano: 'Americana', americana: 'Americana', mexicano: 'Mexicana', mexicana: 'Mexicana', arabe: 'Oriente Médio', libanes: 'Oriente Médio',
  espanhol: 'Espanhola', espanhola: 'Espanhola', britanico: 'Britânica', ingles: 'Britânica', turco: 'Turca', turca: 'Turca',
};
const ASIAN = ['Japonesa', 'Chinesa', 'Coreana', 'Tailandesa', 'Indiana', 'Asiática (fusão)'];

export function parseQuery(q) {
  let s = ` ${norm(q)} `;
  const filters = [];
  const timeM = s.match(/\b(?:ate|em|<)\s*(\d+)\s*(min|minutos|h|hora|horas)\b/) || s.match(/\b(\d+)\s*(min|minutos)\b/);
  if (timeM) {
    const lim = +timeM[1] * (/^h/.test(timeM[2]) ? 60 : 1);
    filters.push({ label: `até ${fmtMinutes(lim)}`, fn: (r) => r.active != null && r.active <= lim });
    s = s.replace(timeM[0], ' ');
  }
  const priceM = s.match(/\b(?:ate|<)?\s*r\$\s*(\d+)\b/);
  if (priceM) {
    const lim = +priceM[1];
    filters.push({ label: `até R$ ${lim}`, fn: (r) => r.priceMin != null && r.priceMin <= lim });
    s = s.replace(priceM[0], ' ');
  }
  for (const [re, label, fn] of INTENTS) {
    if (!label) continue;
    const m = s.match(re);
    if (m) { filters.push({ label, fn }); s = s.replace(m[0], ' '); }
  }
  for (const w of s.split(/\s+/)) {
    if (w in CUISINE_WORDS) {
      const c = CUISINE_WORDS[w];
      filters.push(c ? { label: c.toLowerCase(), fn: (r) => r.cuisine === c } : { label: 'asiática', fn: (r) => ASIAN.includes(r.cuisine) });
      s = s.replace(new RegExp(`\\b${w}\\b`), ' ');
    }
  }
  const terms = s.split(/\s+/).filter((w) => w.length > 1 && !STOP.has(w));
  return { filters, terms };
}

/** Pontua uma receita para os termos de texto (0 = não bate). */
function textScore(r, terms) {
  if (!terms.length) return 1;
  const h = haystack(r);
  let score = 0;
  for (const t of terms) {
    const stem = t.length > 4 ? t.replace(/(oes|aes|s)$/, '') : t;
    let hit = 0;
    if (h.title.includes(stem)) hit = 5;
    else if (h.tags.includes(stem)) hit = 3;
    else if (h.ing.includes(stem)) hit = 2;
    else if (h.all.includes(stem)) hit = 1;
    if (!hit) return 0;
    score += hit;
  }
  return score;
}

export function search(recipes, q) {
  const { filters, terms } = parseQuery(q || '');
  const res = [];
  for (const r of recipes) {
    if (!filters.every((f) => f.fn(r))) continue;
    const s = textScore(r, terms);
    if (s > 0) res.push({ r, s });
  }
  return { items: res, filters, terms };
}

// ------------------------------------------------------------ sugestão contextual
function dayRand(id, salt = '') {
  const key = new Date().toISOString().slice(0, 10) + salt + id;
  let h = 0; for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) | 0;
  return ((h >>> 0) % 1000) / 1000;
}

export function context(date = new Date()) {
  const dow = date.getDay();
  const h = date.getHours();
  const m = date.getMonth();
  const weekend = dow === 0 || dow === 6 || (dow === 5 && h >= 18);
  const part = h < 11 ? 'manhã' : h < 15 ? 'almoço' : h < 18 ? 'tarde' : 'noite';
  const season = [11, 0, 1].includes(m) ? 'verão' : [2, 3, 4].includes(m) ? 'outono' : [5, 6, 7].includes(m) ? 'inverno' : 'primavera';
  const xmas = m === 11 && date.getDate() <= 26;
  return { weekend, part, season, xmas, dow, h };
}

/** Pontuação "pra hoje", com motivos legíveis. */
export function suggestScore(r, ctx = context(), salt = '') {
  if (r.isRanking) return { score: -99, why: [] };
  let s = 0; const why = [];
  const m = r.mark || {};
  if (m.queue) { s += 3; why.push('está na sua fila'); }
  if (m.fav) { s += 1.2; why.push('favorita'); }
  if (m.rating >= 4) { s += 0.8; }
  const last = daysSince(lastCooked(r));
  if (last < 10) { s -= 4; } else if (last < 30) s -= 1.5;
  else if (last !== Infinity && last > 60 && m.rating >= 4) { s += 1.5; why.push(`fez há ${Math.round(last / 30)} meses e gostou`); }
  if (!m.cooked?.length) s += 0.4;
  s += (r.completeness ?? 1) * 0.35;
  if (r.course === 'Técnicas' || r.course === 'Molhos & bases') s -= 1;

  const act = r.active ?? 45;
  if (!ctx.weekend && (ctx.part === 'noite' || ctx.part === 'almoço')) {
    if (act <= 40 && r.wait < 60) { s += 2; why.push('cabe num dia de semana'); } else if (act > 80 || r.wait >= 120) s -= 2.5;
  }
  if (ctx.weekend && (act >= 90 || (r.difficulty || 0) >= 2.5)) { s += 1.6; why.push('bom projeto de fim de semana'); }
  if (ctx.part === 'manhã' && r.course === 'Café da manhã') { s += 2.5; why.push('é de manhã'); }
  if (ctx.part === 'manhã' && ['Prato principal', 'Sopas & ramen'].includes(r.course)) s -= 1;
  if (ctx.part === 'tarde' && ['Doces & sobremesas', 'Lanches & sanduíches', 'Pães & padaria'].includes(r.course)) { s += 1; why.push('cai bem à tarde'); }
  const h = haystack(r);
  if (ctx.xmas && /natal|festiv/.test(h.tags + h.title)) { s += 2.2; why.push('clima de Natal'); }
  if (ctx.season === 'inverno' && (/sopa|ramen|conforto|ensopad|braseado/.test(h.tags + h.title))) { s += 1.2; why.push('pede comida quentinha'); }
  if (ctx.season === 'verão' && (/salada|sorvete|gelad|leve|cru|fresc|tartare/.test(h.tags + h.title))) { s += 1.2; why.push('combina com calor'); }
  s += dayRand(r.id, salt) * 2.2;
  return { score: s, why };
}

// ------------------------------------------------------------ ordenação / agrupamento
export const SORTS = {
  sugestao: { label: 'Pra hoje', fn: (a, b) => b._sug - a._sug },
  recentes: { label: 'Salvas recentemente', fn: (a, b) => 0 },
  antigas: { label: 'Salvas há mais tempo', fn: (a, b) => 0, reverse: true },
  tempo: { label: 'Tempo ativo', fn: (a, b) => nz(a.active) - nz(b.active) || a.wait - b.wait },
  total: { label: 'Tempo total', fn: (a, b) => nz(a.minutes) - nz(b.minutes) },
  custo: { label: 'Custo', fn: (a, b) => nz(avgPrice(a)) - nz(avgPrice(b)) },
  dificuldade: { label: 'Dificuldade', fn: (a, b) => nz(a.difficulty) - nz(b.difficulty) || nz(a.active) - nz(b.active) },
  completude: { label: 'Mais completas', fn: (a, b) => (b.completeness ?? -1) - (a.completeness ?? -1) },
  nota: { label: 'Minha nota', fn: (a, b) => (b.mark?.rating || 0) - (a.mark?.rating || 0) || (b.mark?.cooked?.length || 0) - (a.mark?.cooked?.length || 0) },
  esquecidas: { label: 'Esquecidas', fn: (a, b) => (b.order ?? 0) - (a.order ?? 0) },
  az: { label: 'A–Z', fn: (a, b) => a.title.localeCompare(b.title, 'pt') },
};
const nz = (v) => (v == null ? 1e9 : v);

export const GROUPS = {
  none: { label: 'Sem agrupar' },
  course: { label: 'Tipo de prato', key: (r) => r.course },
  cuisine: { label: 'Culinária', key: (r) => r.cuisine },
  protein: { label: 'Proteína', key: (r) => r.protein || 'Sem proteína principal' },
  time: { label: 'Tempo ativo', key: (r) => timeBucket(r.active), order: ['Até 20 min', '20 a 40 min', '40 min a 1h15', '1h15 a 2h30', 'Projeto (mais de 2h30)', 'Sem tempo informado'] },
  wait: { label: 'Planejamento', key: (r) => (r.wait >= 480 ? 'Começar na véspera' : r.wait >= 120 ? 'Começar algumas horas antes' : r.wait > 0 ? 'Pequena espera' : 'Do começo ao prato'), order: ['Do começo ao prato', 'Pequena espera', 'Começar algumas horas antes', 'Começar na véspera'] },
  price: { label: 'Custo', key: priceBucket, order: ['Até R$ 40', 'R$ 40 a 80', 'R$ 80 a 140', 'Acima de R$ 140', 'Sem estimativa'] },
  difficulty: { label: 'Dificuldade', key: (r) => DIFF_LABEL(r.difficulty), order: ['Fácil', 'Fácil a média', 'Média', 'Média a alta', 'Alta', 'Sem dificuldade'] },
  completeness: { label: 'Completude no reel', key: (r) => COMPLETE_LABEL(r.completeness), order: ['Completa', 'Quase completa', 'Parcial', 'Incompleta no reel', 'Não se aplica'] },
  equipment: { label: 'Equipamento', multi: (r) => (r.equipment?.length ? r.equipment : ['Só fogão']) },
  author: { label: 'Autor', key: (r) => r.handle || 'Sem autor', minSize: 2, rest: 'Outros autores' },
  status: { label: 'Meu status', key: (r) => (r.mark?.queue ? 'Quero fazer' : r.mark?.cooked?.length ? 'Já fiz' : r.mark?.fav ? 'Favoritas' : 'Ainda não fiz'), order: ['Quero fazer', 'Favoritas', 'Já fiz', 'Ainda não fiz'] },
  lote: { label: 'Lote do arquivo', key: (r) => (r.lote ? `Lote ${r.lote}` : 'Adicionadas por você'), order: ['Adicionadas por você', ...Array.from({ length: 20 }, (_, i) => `Lote ${i + 1}`)] },
};

export function groupItems(items, gk) {
  const g = GROUPS[gk];
  if (!g || gk === 'none') return [{ name: null, items }];
  const map = new Map();
  for (const r of items) {
    const keys = g.multi ? g.multi(r) : [g.key(r)];
    for (const k of keys) { if (!map.has(k)) map.set(k, []); map.get(k).push(r); }
  }
  let groups = [...map.entries()].map(([name, list]) => ({ name, items: list }));
  if (g.minSize) {
    const small = groups.filter((x) => x.items.length < g.minSize);
    groups = groups.filter((x) => x.items.length >= g.minSize);
    if (small.length) groups.push({ name: g.rest, items: small.flatMap((x) => x.items), last: true });
  }
  if (g.order) groups.sort((a, b) => idx(g.order, a.name) - idx(g.order, b.name));
  else groups.sort((a, b) => (a.last ? 1 : 0) - (b.last ? 1 : 0) || b.items.length - a.items.length || a.name.localeCompare(b.name, 'pt'));
  return groups;
}
const idx = (arr, v) => { const i = arr.indexOf(v); return i < 0 ? 999 : i; };

// ------------------------------------------------------------ semelhança
const tokenCache = new WeakMap();
const ING_STOP = new Set(['sal', 'agua', 'oleo', 'azeite', 'pimenta', 'acucar', 'pimenta-do-reino', 'quantidade', 'informada', 'nao', 'gosto', 'para', 'com', 'de', 'do', 'da', 'ou', 'e']);
function tokens(r) {
  let t = tokenCache.get(r);
  if (!t) {
    t = new Set();
    for (const top of r.topics || []) t.add('t:' + norm(top));
    for (const i of r.ingredients || []) {
      const w = norm(i.name).split(/\s+/).filter((x) => x.length > 3 && !ING_STOP.has(x)).slice(0, 2).join(' ');
      if (w) t.add('i:' + w);
    }
    for (const w of norm(r.title).split(/\W+/)) if (w.length > 4) t.add('w:' + w);
    t.add('c:' + r.cuisine); t.add('k:' + r.course); if (r.protein) t.add('p:' + r.protein);
    tokenCache.set(r, t);
  }
  return t;
}
export function similar(r, all, n = 6) {
  const a = tokens(r);
  return all.filter((x) => x.id !== r.id && !x.isRanking).map((x) => {
    const b = tokens(x);
    let inter = 0; for (const k of a) if (b.has(k)) inter += k.startsWith('w:') ? 2 : k.startsWith('t:') ? 1.5 : 1;
    return { x, s: inter / Math.sqrt(a.size * b.size + 1) };
  }).sort((p, q) => q.s - p.s).slice(0, n).filter((p) => p.s > 0.12).map((p) => ({ ...p.x, _sim: p.s }));
}

// ------------------------------------------------------------ geladeira
export const STAPLES = ['sal', 'agua', 'oleo', 'azeite', 'pimenta-do-reino', 'pimenta do reino', 'acucar', 'gelo', 'oleo para fritar', 'oleo vegetal', 'agua fervente', 'agua gelada', 'sal e pimenta'];
const isStaple = (txt) => {
  const t = norm(txt).replace(/[^a-z\s-]/g, ' ').trim();
  return STAPLES.some((s) => t === s || t.startsWith(s + ' ') && t.length < s.length + 22) || /^(sal|agua|oleo|azeite|acucar)\b/.test(t) && t.length < 40;
};

export function pantryMatch(recipes, pantry) {
  const terms = pantry.map((p) => norm(p).trim()).filter(Boolean).map((p) => (p.length > 4 ? p.replace(/(oes|aes|s)$/, '') : p));
  if (!terms.length) return [];
  return recipes.filter((r) => !r.isRanking && r.ingredients?.length).map((r) => {
    const need = []; const have = [];
    for (const i of r.ingredients) {
      const t = norm(i.text);
      if (isStaple(i.name || i.text)) continue;
      if (terms.some((p) => t.includes(p))) have.push(i); else need.push(i);
    }
    const total = need.length + have.length || 1;
    return { r, have, need, pct: have.length / total, score: (have.length + 0.5) / (total + 2) };
  }).filter((m) => m.have.length).sort((a, b) => b.score - a.score || a.need.length - b.need.length);
}

export function ingredientVocabulary(recipes) {
  const freq = new Map();
  for (const r of recipes) for (const i of r.ingredients || []) {
    const n = norm(i.name).replace(/[^a-z\s-]/g, ' ').trim().split(/\s+/).slice(0, 3).join(' ');
    if (n.length < 3 || n.length > 26 || isStaple(n) || /quantidade|informad|^ou |^e /.test(n)) continue;
    freq.set(n, (freq.get(n) || 0) + 1);
  }
  return [...freq.entries()].filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 400).map(([k]) => k);
}

export { avgPrice, lastCooked, daysSince };
