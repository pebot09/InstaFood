// Parser e derivação de dados das fichas de receita.
// Usado no navegador (importar fichas coladas) e no Node (tools/build-data.mjs).

const FIELD_MAP = {
  'autor': 'author', 'autora': 'author', 'autor/autora': 'author',
  'reel': 'url', 'link': 'url', 'post': 'url',
  'estilo': 'style',
  'tópicos': 'topicsRaw', 'topicos': 'topicsRaw',
  'tempo de preparo': 'timeText', 'tempo': 'timeText',
  'rendimento': 'yieldText',
  'dificuldade': 'difficultyText',
  'preço estimado dos ingredientes': 'priceText', 'preço': 'priceText', 'custo': 'priceText',
  'completeness da receita no reel': 'completenessText', 'completude': 'completenessText',
};

export const norm = (s) => (s || '')
  .toString()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase();

export const slugify = (s) => norm(s).replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);

const stripMd = (s) => (s || '').replace(/\*\*/g, '').replace(/(^|\s)_(\S[^_]*\S)_(?=\s|$)/g, '$1$2').trim();

/** Divide um texto em blocos de receita: cada um começa por "## N. Título" ou "## Título". */
export function parseFile(md) {
  const lines = md.replace(/\r/g, '').split('\n');
  const out = [];
  let lote = 0;
  let cur = null;
  const flush = () => { if (cur) { out.push(finishBlock(cur)); cur = null; } };
  for (const line of lines) {
    const loteM = line.match(/^# =+ LOTE (\d+)/i);
    if (loteM) { flush(); lote = +loteM[1]; continue; }
    const recM = line.match(/^## (\d+)\.\s+(.+)$/);
    if (recM) { flush(); cur = { lote, num: +recM[1], title: recM[2].trim(), lines: [] }; continue; }
    if (/^#{1,2} /.test(line)) { flush(); continue; }
    if (cur) cur.lines.push(line);
  }
  flush();
  return out;
}

/** Interpreta uma única ficha colada (com ou sem "## N." no título). */
export function parseSingle(md) {
  const text = md.replace(/\r/g, '').trim();
  const lines = text.split('\n');
  let title = '';
  let i = 0;
  while (i < lines.length && !lines[i].trim()) i++;
  const h = lines[i] && lines[i].match(/^#{1,3}\s*(?:\d+\.\s*)?(.+)$/);
  if (h) { title = h[1].trim(); i++; }
  const block = finishBlock({ lote: 0, num: 0, title, lines: lines.slice(i) });
  if (!block.title) {
    const firstIng = block.ingredients[0];
    block.title = firstIng ? 'Receita sem título' : '';
  }
  return block;
}

function finishBlock({ lote, num, title, lines }) {
  const r = {
    lote, num, title: stripMd(title),
    author: '', url: '', style: '', topics: [],
    timeText: '', yieldText: '', difficultyText: '', priceText: '', completenessText: '',
    ingredientsMd: '', stepsMd: '', notesMd: '', extraMeta: [],
  };
  let section = 'meta';
  const buckets = { ingredients: [], steps: [], notes: [], meta: [] };
  for (const raw of lines) {
    const line = raw.replace(/\s+$/, '');
    if (/^---+\s*$/.test(line)) continue;
    const sub = line.match(/^###\s+(.+)$/);
    if (sub) {
      const t = norm(sub[1]);
      if (t.startsWith('ingred')) section = 'ingredients';
      else if (t.startsWith('modo') || t.startsWith('preparo') || t.startsWith('passo')) section = 'steps';
      else if (t.startsWith('observ') || t.startsWith('nota') || t.startsWith('dica')) section = 'notes';
      else { section = 'notes'; buckets.notes.push(`**${sub[1].trim()}**`); }
      continue;
    }
    if (section === 'meta') {
      const m = line.match(/^\s*[-*]\s+\*\*([^*]+?):\*\*\s*(.*)$/) || line.match(/^\s*[-*]?\s*([A-Za-zÀ-ú/ ]{3,40}):\s+(.+)$/);
      if (m) {
        const key = FIELD_MAP[m[1].trim().toLowerCase()];
        if (key) {
          if (key === 'topicsRaw') r.topics = stripMd(m[2]).split(/[,;]/).map((t) => t.trim().replace(/\.$/, '')).filter(Boolean);
          else r[key] = m[2].trim();
          continue;
        }
        r.extraMeta.push(line.trim());
        continue;
      }
      if (line.trim()) r.extraMeta.push(line.trim());
      continue;
    }
    buckets[section].push(line);
  }
  r.ingredientsMd = buckets.ingredients.join('\n').trim();
  r.stepsMd = buckets.steps.join('\n').trim();
  r.notesMd = [...r.extraMeta.filter((l) => !/^\s*$/.test(l)), buckets.notes.join('\n').trim()].filter(Boolean).join('\n').trim();
  delete r.extraMeta;
  r.url = (r.url.match(/https?:\/\/\S+/) || [''])[0].replace(/[)>.,]+$/, '');
  const am = r.author.match(/@[\w.]+/);
  r.handle = am ? am[0] : '';
  r.authorName = (r.author.match(/\(([^)]+)\)/) || ['', ''])[1].split(/[;|]/)[0].trim();
  r.ingredients = ingredientList(r.ingredientsMd);
  return r;
}

/** Lista simples de ingredientes (linhas de item) com nome curto. */
export function ingredientList(md) {
  const out = [];
  let group = '';
  for (const line of (md || '').split('\n')) {
    const g = line.match(/^\s*\*\*(.+?)\*\*:?\s*$/);
    if (g) { group = g[1].replace(/:$/, ''); continue; }
    const it = line.match(/^\s*[-*]\s+(.+)$/);
    if (it) out.push({ text: it[1].trim(), name: shortName(it[1]), group });
  }
  return out;
}

const UNITS = '(?:kg|g|gr|gramas?|ml|l|litros?|x[ií]c(?:aras?)?\\.?|colher(?:es)?(?: de (?:sopa|ch[aá]|sobremesa|caf[eé]))?|c\\.?\\s?(?:s|ch|sopa|chá)\\.?|cs|cc|col\\.?|dentes?|pitadas?|fios?|ramos?|folhas?|latas?|caixas?|pacotes?|unidades?|un\\.?|fatias?|peda[cç]os?|punhados?|ma[cç]os?|copos?|tbsp|tsp|cups?|oz|lb|xic\\.?|potes?|gotas?|talos?|rodelas?|cubos?|doses?|sach[eê]s?|envelopes?|bulbos?|cabe[cç]as?|filetes?)';

export function shortName(text) {
  let s = stripMd(text)
    .replace(/\(.*?\)/g, '')
    .split(/[—–;:]|,\s|\s-\s/)[0]
    .trim();
  s = s.replace(new RegExp(`^(?:cerca de |aprox\\.?\\s*|\\+\\s*)?(?:[\\d.,/½¼¾⅓⅔]+\\s*(?:a|-|–)?\\s*)*(?:${UNITS}\\b\\.?\\s*)?(?:de |do |da |dos |das )?`, 'i'), '');
  s = s.replace(/^(?:um|uma|meia|meio|dois|duas|tr[eê]s|quatro|cinco)\s+(?:${UNITS}\s+)?(?:de\s+)?/i, '');
  s = s.replace(/\s+(?:a gosto|opcional|bem picad[oa]s?|picad[oa]s?|ralad[oa]s?|fatiad[oa]s?|em cubos)$/i, '');
  s = s.trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// ---------------------------------------------------------------- derivação

const H = 60;
function durationTokens(text) {
  const t = norm(stripMd(text)).replace(/(\d),(\d)/g, '$1.$2');
  const toks = [];
  const re = /(\d+(?:\.\d+)?)\s*(?:(h|horas?|hs)(?![a-z])\s*(\d{1,2})?\s*(?:min(?:utos)?)?|(min|minutos?)\b|(dias?)\b|(semanas?)\b|(segundos?|seg)\b)|\b(uma noite|overnight|meia hora|uma hora|um dia|meia noite)\b/g;
  let m;
  while ((m = re.exec(t))) {
    let v;
    if (m[8]) v = { 'uma noite': 8 * H, overnight: 8 * H, 'meia hora': 30, 'uma hora': 60, 'um dia': 24 * H, 'meia noite': 4 * H }[m[8]];
    else if (m[2]) v = +m[1] * H + (m[3] ? +m[3] : 0);
    else if (m[4]) v = +m[1];
    else if (m[5]) v = +m[1] * 24 * H;
    else if (m[6]) v = +m[1] * 7 * 24 * H;
    else if (m[7]) v = +m[1] / 60;
    toks.push({ v, start: m.index, end: m.index + m[0].length });
  }
  // números sem unidade seguidos de "a N unidade": "10 a 20 minutos"
  const bare = /(\d+(?:\.\d+)?)\s*(?:a|-|–|ou)\s*(?=\d+(?:\.\d+)?\s*(h|horas?|min|minutos?|dias?)\b)/g;
  while ((m = bare.exec(t))) {
    const mult = /^h/.test(m[2]) ? H : /^d/.test(m[2]) ? 24 * H : 1;
    if (!toks.some((k) => k.start <= m.index && k.end > m.index)) toks.push({ v: +m[1] * mult, start: m.index, end: m.index + m[1].length });
  }
  toks.sort((a, b) => a.start - b.start);
  // juntar intervalos "X a Y"
  const merged = [];
  for (const k of toks) {
    const prev = merged[merged.length - 1];
    if (prev && /^\s*(a|-|–|ate|ou)\s*$/.test(t.slice(prev.end, k.start)) && k.v >= prev.lo) { prev.hi = k.v; prev.end = k.end; continue; }
    merged.push({ lo: k.v, hi: k.v, start: k.start, end: k.end });
  }
  return { t, toks: merged };
}

const mid = (k) => (k.lo + k.hi) / 2;

export function parseMinutes(text) {
  if (!text) return null;
  const { t, toks } = durationTokens(text);
  if (!toks.length) return null;
  const est = t.search(/estimativa|somam|soma cerca|do inicio ao fim|chamada e/);
  if (est >= 0) {
    const after = toks.find((k) => k.start > est);
    if (after) return Math.round(mid(after));
  }
  const tot = t.search(/no total|ao todo|total de|total:/);
  if (tot >= 0) {
    const before = [...toks].reverse().find((k) => k.end <= tot && tot - k.end <= 14);
    if (before) return Math.round(mid(before));
    const after = toks.find((k) => k.start > tot && k.start - tot < 30);
    if (after) return Math.round(mid(after));
  }
  if (t.includes('+')) {
    const parts = t.split('+');
    let pos = 0; let sum = 0; let n = 0;
    for (const p of parts) {
      const k = toks.find((x) => x.start >= pos && x.start < pos + p.length);
      if (k) { sum += mid(k); n++; }
      pos += p.length + 1;
    }
    if (n > 1) return Math.round(sum);
  }
  return Math.round(mid(toks[0]));
}

export function parsePrice(text) {
  const t = stripMd(text || '');
  const m = t.match(/R\$\s*([\d.]+(?:,\d+)?)\s*(?:a|–|-|até)\s*(?:R\$\s*)?([\d.]+(?:,\d+)?)/i);
  const num = (s) => +s.replace(/\./g, '').replace(',', '.');
  if (m) return { min: num(m[1]), max: num(m[2]), perServing: /por por[cç][aã]o|por unidade|por pote/i.test(t.slice(0, m.index + m[0].length + 20)) };
  const one = t.match(/R\$\s*([\d.]+(?:,\d+)?)/);
  if (one) return { min: num(one[1]), max: num(one[1]), perServing: false };
  return null;
}

export function parseDifficulty(text) {
  const t = norm(stripMd(text));
  if (!t || /^nao (se )?aplica/.test(t)) return null;
  const head = t.split(/[,(—–;.]/)[0];
  if (/muito facil/.test(head)) return 1;
  if (/facil a media|facil-media|facil para media|facil ou media/.test(head)) return 1.5;
  if (/media a alta|media-alta|media para alta/.test(head)) return 2.5;
  if (/alta|dificil|avancad/.test(head)) return 3;
  if (/media|moderad|intermediar/.test(head)) return 2;
  if (/facil|simples|baixa/.test(head)) return 1;
  return null;
}

export function parseCompleteness(text) {
  const t = norm(stripMd(text));
  if (!t) return null;
  const head = t.slice(0, 90);
  if (/nao se aplica|ranking|nao e receita/.test(head)) return null;
  if (/incomplet/.test(head)) return 0;
  if (/parcial/.test(head)) return 1;
  if (/quase complet|praticamente complet|completa com lacuna|completa, com|quase fechad/.test(head)) return /praticamente/.test(head) ? 2.5 : 2;
  if (/complet/.test(head)) return 3;
  return 1;
}

export function parseServings(text) {
  const t = norm(stripMd(text));
  const m = t.match(/(\d+)\s*(?:a|-|–)\s*(\d+)\s*(?:porc|pesso|unid|onigiri|pao|paes|bolinh|fatia|pedac|burg|sandu|espetinh|cookies?|biscoit)/) || t.match(/(\d+)\s*(porc|pesso)/);
  if (!m) return null;
  return m[2] && /^\d+$/.test(m[2]) ? Math.round((+m[1] + +m[2]) / 2) : +m[1];
}

// Taxonomia --------------------------------------------------------------

export const CUISINE = {
  JP: 'Japonesa', CN: 'Chinesa', KR: 'Coreana', TH: 'Tailandesa', IN: 'Indiana', AS: 'Asiática (fusão)',
  IT: 'Italiana', FR: 'Francesa', ES: 'Espanhola', BR: 'Brasileira', US: 'Americana', UK: 'Britânica',
  ME: 'Oriente Médio', TR: 'Turca', MX: 'Mexicana', LT: 'Latina', NG: 'Nigeriana', DK: 'Dinamarquesa', INT: 'Internacional',
};
export const PROTEIN = { B: 'Carne bovina', P: 'Porco', F: 'Frango', M: 'Peixe & frutos do mar', O: 'Ovos', V: 'Vegetariano' };
export const COURSE = {
  PP: 'Prato principal', MA: 'Massas & noodles', SO: 'Sopas & ramen', AR: 'Arroz & bowls', LA: 'Lanches & sanduíches',
  PE: 'Petiscos & entradas', AC: 'Acompanhamentos & saladas', MO: 'Molhos & bases', DO: 'Doces & sobremesas',
  PA: 'Pães & padaria', CM: 'Café da manhã', BE: 'Bebidas', TE: 'Técnicas', RK: 'Rankings',
};

// Heurísticas para receitas novas (sem curadoria) -----------------------

const CUISINE_RE = [
  ['JP', /japon|onigiri|sushi|teriyaki|kewpie|misso|\bmiso\b|ramen|lamen|udon|katsu|karaage|tamago|furikake|dashi|yakisoba|gyudon|okonomi|tempura|matcha|niguiri|uramaki/],
  ['KR', /corean|kimchi|gochu|bibimbap|tteok|bulgogi|korea|jjigae|gimbap|kimbap|mayak/],
  ['CN', /chines|xiaolongbao|baozi|dim sum|sichuan|szechuan|mapo|cantones|char siu|dan dan|wonton|xangai/],
  ['TH', /tailand|\bthai\b|pad thai|tom yum|curry verde|curry vermelho/],
  ['IN', /indian|masala|\bdal\b|tadka|paneer|naan|biryani|tikka/],
  ['IT', /italian|carbonara|risot|ossobuco|lasanh|pesto|nhoque|gnocchi|tiramis|focaccia|pizza|cacio|bolonhes|parmegian|amatrician|guanciale|ragu|burrata/],
  ['FR', /frances|beurre|bearnaise|croissant|brulee|ratatouille|bourguignon|gratin|confit|souffl|crepe|dijon|bistr|aligot/],
  ['MX', /mexic|taco|birria|quesadilla|guacamole|tortilla de milho|chipotle|enchilada|burrito/],
  ['ME', /libanes|arab|tahine|hummus|homus|shawarma|zaatar|falafel|labneh|kafta|arayes|levant|oriente medio/],
  ['BR', /brasil|feij|farofa|pao de queijo|moqueca|coxinha|brigadeiro|goiabad|mineir|baian|churrasc|cuscuz|tapioca|pastel|escondidinho|rabada|fraldinha|picanha/],
  ['US', /american|\beua\b|burger|hamburguer|smash|bbq|barbecue|ranch|mac and cheese|cookie|brownie|pancake|cajun|buffalo|cheesecake/],
  ['AS', /asiatic|oriental|shoyu|wok|noodles?/],
];
const PROTEIN_RE = [
  ['M', /peixe|salmao|atum|sardinha|camarao|lula|polvo|bacalhau|tilapia|frutos do mar|caranguejo|siri|marisco|anchova/],
  ['F', /frango|galinha|chicken|sobrecoxa|asinha/],
  ['P', /porco|suin|bacon|linguica|guanciale|pancetta|costelinha|lombo|pernil|presunto|chashu|tonkatsu/],
  ['B', /carne bovina|\bboi\b|bife|fraldinha|picanha|acem|patinho|cupim|ossobuco|carne moida|hamburguer|steak|mignon|contrafile|musculo|rabada|costela/],
  ['O', /\bovos?\b|omelete|gema|tamago/],
  ['V', /vegetarian|vegan|tofu|grao-de-bico|lentilha|berinjela|cogumelo|legumes/],
];
const COURSE_RE = [
  ['DO', /sobremesa|\bdoce\b|bolo|sorvete|chocolate|cookie|pudim|brigadeiro|mousse|gelatina|brownie|cheesecake|tiramis|caramelo|torta doce|biscoito/],
  ['BE', /bebida|drink|coquetel|cafe gelado|suco|limonada|latte/],
  ['CM', /cafe da manha|aveia|overnight|panqueca|iogurte|granola|omelete/],
  ['MO', /molho|maionese|caldo|tempero|conserva|pasta de|chutney|pesto|vinagrete|picles|condimento|chili crisp|chilli crisp/],
  ['SO', /sopa|ramen|lamen|caldo de|pho|ensopado/],
  ['MA', /macarrao|massa|espaguete|spaghetti|noodle|lasanha|rigatoni|linguine|penne|udon|yakisoba/],
  ['AR', /arroz|risoto|bowl|donburi|poke/],
  ['LA', /sanduiche|hamburguer|burger|wrap|taco|lanche|tostex|misto/],
  ['PE', /petisco|aperitivo|entrada|snack|dumpling|gyoza|bolinho|chips|onigiri|sushi/],
  ['PA', /\bpao\b|paes|focaccia|brioche|ciabatta|levain/],
  ['AC', /acompanhamento|pure|salada|farofa|guarnicao/],
];
const firstHit = (table, text) => (table.find(([, re]) => re.test(text)) || [])[0];

const EQUIP = [
  ['Air fryer', /air ?fryer|airfryer/],
  ['Panela de pressão', /panela de pressao|na pressao|\bpressao\b/],
  ['Forno', /\bforno\b|assad[oa]s? no forno|\bassar\b|gratin|broiler/],
  ['Micro-ondas', /micro-?ondas/],
  ['Fritura', /fritura por imersao|oleo quente|fritar em oleo|imersao em oleo|deep fr|frite em oleo/],
  ['Liquidificador / processador', /liquidificador|processador|mixer/],
  ['Vapor', /\bvapor\b|vaporizador|cesta de bambu/],
];

export function derive(r) {
  const label = norm([r.title, r.style, (r.topics || []).join(' ')].join(' | '));
  const all = norm([label, r.ingredientsMd, r.stepsMd].join(' '));
  const price = parsePrice(r.priceText);
  const isRanking = r.course === COURSE.RK || /ranking/.test(norm(r.title));
  const parsedMin = parseMinutes(r.timeText);
  const active = r.active ?? parsedMin;
  const wait = r.wait ?? (/geladeira|freezer|noite|fermenta|descans|marin|congel|overnight/.test(norm(r.timeText)) && parsedMin > 120 ? parsedMin - 30 : 0);
  const course = r.course || COURSE[firstHit(COURSE_RE, norm(r.title)) || firstHit(COURSE_RE, label) || 'PP'];
  const sweetish = [COURSE.DO, COURSE.BE, COURSE.RK].includes(course);
  return {
    active: active ?? null,
    wait: wait || 0,
    minutes: active == null ? null : active + (wait || 0),
    priceMin: price ? price.min : null,
    priceMax: price ? price.max : null,
    perServing: price ? price.perServing : false,
    difficulty: parseDifficulty(r.difficultyText),
    completeness: isRanking ? null : parseCompleteness(r.completenessText),
    servings: parseServings(r.yieldText),
    cuisine: r.cuisine || CUISINE[firstHit(CUISINE_RE, label) || firstHit(CUISINE_RE, all) || 'INT'],
    protein: r.protein !== undefined ? r.protein : (sweetish ? null : PROTEIN[firstHit(PROTEIN_RE, norm(r.title)) || firstHit(PROTEIN_RE, label)] || null),
    course,
    equipment: EQUIP.filter(([, re]) => re.test(all)).map(([k]) => k),
    isRanking,
  };
}

/** Bucket legível de tempo. */
export function timeBucket(min) {
  if (min == null) return 'Sem tempo informado';
  if (min <= 20) return 'Até 20 min';
  if (min <= 40) return '20 a 40 min';
  if (min <= 75) return '40 min a 1h15';
  if (min <= 150) return '1h15 a 2h30';
  return 'Projeto (mais de 2h30)';
}
export function priceBucket(r) {
  if (r.priceMax == null) return 'Sem estimativa';
  const m = (r.priceMin + r.priceMax) / 2;
  if (m <= 40) return 'Até R$ 40';
  if (m <= 80) return 'R$ 40 a 80';
  if (m <= 140) return 'R$ 80 a 140';
  return 'Acima de R$ 140';
}
export const DIFF_LABEL = (d) => d == null ? 'Sem dificuldade' : d <= 1 ? 'Fácil' : d <= 1.5 ? 'Fácil a média' : d <= 2 ? 'Média' : d <= 2.5 ? 'Média a alta' : 'Alta';
export const COMPLETE_LABEL = (c) => c == null ? 'Não se aplica' : c >= 3 ? 'Completa' : c >= 2 ? 'Quase completa' : c >= 1 ? 'Parcial' : 'Incompleta no reel';

export function fmtMinutes(min) {
  if (min == null) return '';
  if (min < 60) return `${Math.round(min)} min`;
  if (min >= 24 * 60) { const d = Math.round(min / 1440); return `${d} dia${d > 1 ? 's' : ''}`; }
  const r5 = Math.round(min / 5) * 5; const h = Math.floor(r5 / 60); const m = r5 % 60;
  return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`;
}

/** Monta o objeto final da receita. */
export function buildRecipe(block, extra = {}) {
  const id = extra.id || (block.url && (block.url.match(/\/(?:reel|p|tv)\/([\w-]+)/) || [])[1]) || `${slugify(block.title)}-${Date.now().toString(36)}`;
  const r = { id, ...block, ...extra };
  return { ...r, ...derive(r) };
}
