// Pôsteres generativos no estilo Japandi — determinísticos por receita.

const PAL = {
  paper: ['#f6efe6', '#f3e9dc', '#efe4d6', '#f5ede4', '#ece3d3', '#e9e4d8'],
  ink: '#2e3a4d',
  warm: ['#b5683f', '#c98a5e', '#d1a052', '#a9714f', '#c47b58', '#9c5532'],
  cool: ['#8e9b85', '#6f7d68', '#a3ae98', '#7f8f8a', '#5d6a56'],
  soft: ['#ecd2c3', '#e6d8c5', '#d9c4ad', '#e7cdb6', '#dcc9b4', '#cfd5c4'],
  wood: ['#a67c5b', '#8a6446', '#b89474'],
};

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function rng(seed) {
  let a = seed;
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const pickFrom = (r, arr) => arr[Math.floor(r() * arr.length)];
const f = (n) => Math.round(n * 10) / 10;

const MOTIF_BY_COURSE = {
  'Massas & noodles': 'noodles', 'Sopas & ramen': 'noodles', 'Arroz & bowls': 'bowl',
  'Doces & sobremesas': 'pebbles', 'Café da manhã': 'sun', 'Bebidas': 'cup',
  'Molhos & bases': 'jar', 'Pães & padaria': 'arch', 'Lanches & sanduíches': 'arch',
  'Petiscos & entradas': 'pebbles', 'Acompanhamentos & saladas': 'leaf', 'Técnicas': 'rings',
  'Rankings': 'grid', 'Prato principal': 'plate',
};

const LABEL = {
  'Japonesa': 'JAPÃO', 'Chinesa': 'CHINA', 'Coreana': 'CORÉIA', 'Tailandesa': 'TAILÂNDIA', 'Indiana': 'ÍNDIA',
  'Asiática (fusão)': 'ÁSIA', 'Italiana': 'ITÁLIA', 'Francesa': 'FRANÇA', 'Espanhola': 'ESPANHA', 'Brasileira': 'BRASIL',
  'Americana': 'EUA', 'Britânica': 'REINO UNIDO', 'Oriente Médio': 'LEVANTE', 'Turca': 'TURQUIA', 'Mexicana': 'MÉXICO',
  'Latina': 'AMÉRICAS', 'Nigeriana': 'NIGÉRIA', 'Dinamarquesa': 'DINAMARCA', 'Internacional': 'MUNDO',
};

export function poster(recipe, { label = true } = {}) {
  const r = rng(hash(recipe.id || recipe.title || 'x'));
  const bg = pickFrom(r, PAL.paper);
  const warm = pickFrom(r, PAL.warm);
  const cool = pickFrom(r, PAL.cool);
  const soft = pickFrom(r, PAL.soft);
  const soft2 = pickFrom(r, PAL.soft.filter((c) => c !== soft));
  const wood = pickFrom(r, PAL.wood);
  const motif = MOTIF_BY_COURSE[recipe.course] || 'plate';
  const flip = r() > 0.5;
  let s = '';

  // sol / lua de fundo
  const sunX = flip ? 26 + r() * 10 : 64 + r() * 10;
  const sunY = 22 + r() * 12;
  const sunR = 11 + r() * 7;

  switch (motif) {
    case 'noodles': {
      s += `<circle cx="${f(sunX)}" cy="${f(sunY)}" r="${f(sunR)}" fill="${soft}"/>`;
      const n = 5 + Math.floor(r() * 4);
      const cx = 50 + (r() - 0.5) * 8;
      for (let i = 0; i < n; i++) {
        const x = cx - n * 1.6 + i * 3.2;
        const amp = 1 + r() * 1.6;
        let d = `M${f(x)} ${8 + r() * 10}`;
        for (let y = 18; y <= 82; y += 8) d += ` Q${f(x + (y % 16 ? amp : -amp))} ${y - 4} ${f(x)} ${y}`;
        s += `<path d="${d}" stroke="${wood}" stroke-width=".9" fill="none" opacity=".75"/>`;
      }
      s += `<line x1="${flip ? 30 : 70}" y1="38" x2="${flip ? 58 : 42}" y2="78" stroke="${PAL.ink}" stroke-width="1.6" stroke-linecap="round"/>`;
      s += `<line x1="${flip ? 35 : 75}" y1="36" x2="${flip ? 61 : 46}" y2="77" stroke="${PAL.ink}" stroke-width="1.6" stroke-linecap="round"/>`;
      s += `<path d="M18 80 H82 A32 26 0 0 1 18 80 Z" fill="${PAL.ink}"/>`;
      s += `<rect x="15" y="78" width="70" height="4" rx="2" fill="${warm}"/>`;
      s += `<circle cx="${f(36 + r() * 8)}" cy="76" r="5.5" fill="#f7f0e4"/><circle cx="${f(36 + r() * 8)}" cy="76" r="2.6" fill="${PAL.paper[0] === bg ? '#e0a64a' : '#e3a94e'}"/>`;
      s += `<path d="M${f(54 + r() * 6)} 79 q5 -8 11 -2" stroke="${cool}" stroke-width="3" fill="none" stroke-linecap="round"/>`;
      s += `<rect x="24" y="106" width="52" height="3" rx="1.5" fill="${soft2}"/>`;
      break;
    }
    case 'bowl': {
      s += `<circle cx="${f(sunX)}" cy="${f(sunY)}" r="${f(sunR)}" fill="${soft}"/>`;
      s += `<ellipse cx="50" cy="66" rx="30" ry="9" fill="#f7f0e4"/>`;
      for (let i = 0; i < 26; i++) s += `<ellipse cx="${f(25 + r() * 50)}" cy="${f(60 + r() * 9)}" rx="1.6" ry=".9" fill="#efe6d6" stroke="#d8ccb9" stroke-width=".25"/>`;
      s += `<path d="M${f(40 + r() * 6)} 63 q6 -9 14 -3 q-4 6 -14 3z" fill="${warm}"/>`;
      s += `<circle cx="${f(62 + r() * 4)}" cy="62" r="3.4" fill="${cool}"/>`;
      s += `<path d="M20 68 H80 A30 26 0 0 1 20 68 Z" fill="${pickFrom(r, [PAL.ink, warm, cool])}"/>`;
      s += `<path d="M30 88 h40" stroke="${soft2}" stroke-width="5" stroke-linecap="round"/>`;
      s += `<line x1="${flip ? 18 : 82}" y1="44" x2="${flip ? 46 : 54}" y2="62" stroke="${wood}" stroke-width="1.4" stroke-linecap="round"/>`;
      break;
    }
    case 'pebbles': {
      s += `<circle cx="${f(sunX)}" cy="${f(sunY + 4)}" r="${f(sunR + 3)}" fill="${soft}"/>`;
      const cols = [warm, wood, cool, PAL.warm[2]];
      let y = 98; let w = 30 + r() * 8;
      for (let i = 0; i < 3; i++) {
        const h = 9 + r() * 5;
        const x = 50 + (r() - 0.5) * 6;
        s += `<ellipse cx="${f(x)}" cy="${f(y - h / 2)}" rx="${f(w / 2)}" ry="${f(h / 2)}" fill="${cols[(i + Math.floor(r() * 4)) % 4]}"/>`;
        y -= h - 0.8; w *= 0.72 + r() * 0.1;
      }
      s += `<path d="M${flip ? 72 : 14} 108 q8 -10 16 0" fill="${soft2}"/>`;
      break;
    }
    case 'sun': {
      s += `<rect x="0" y="72" width="100" height="53" fill="${soft}"/>`;
      s += `<circle cx="50" cy="66" r="${f(18 + r() * 6)}" fill="${warm}"/>`;
      s += `<rect x="0" y="72" width="100" height="53" fill="${soft}" opacity=".96"/>`;
      for (let i = 0; i < 3; i++) s += `<path d="M${18 + i * 6} ${84 + i * 8} h${64 - i * 12}" stroke="${wood}" stroke-width=".8" opacity=".55"/>`;
      s += `<circle cx="${flip ? 78 : 22}" cy="28" r="4" fill="${cool}"/>`;
      break;
    }
    case 'cup': {
      s += `<circle cx="${f(sunX)}" cy="${f(sunY)}" r="${f(sunR)}" fill="${soft}"/>`;
      s += `<path d="M30 58 h36 v20 a18 18 0 0 1 -36 0 z" fill="${pickFrom(r, [PAL.ink, warm, cool])}"/>`;
      s += `<path d="M66 64 a7 7 0 0 1 0 14" stroke="${wood}" stroke-width="2.2" fill="none"/>`;
      s += `<ellipse cx="48" cy="58" rx="18" ry="2.6" fill="${wood}"/>`;
      for (let i = 0; i < 3; i++) s += `<path d="M${40 + i * 8} 50 q-3 -6 0 -11 q3 -5 0 -10" stroke="${wood}" stroke-width=".9" fill="none" opacity=".6"/>`;
      s += `<rect x="20" y="98" width="60" height="4" rx="2" fill="${soft2}"/>`;
      break;
    }
    case 'jar': {
      s += `<path d="M${flip ? 100 : 0} 0 h${flip ? -48 : 48} a48 48 0 0 1 ${flip ? -0 : 0} 0" fill="none"/>`;
      for (let i = 0; i < 5; i++) s += `<path d="M${flip ? 100 : 0} ${f(10 + i * 7)} a${f(26 + i * 7)} ${f(26 + i * 7)} 0 0 ${flip ? 0 : 1} ${f((flip ? -1 : 1) * (26 + i * 7))} ${f(26 + i * 7)}" stroke="${warm}" stroke-width="1.4" fill="none" opacity="${f(1 - i * 0.14)}"/>`;
      s += `<rect x="32" y="52" width="36" height="46" rx="9" fill="${soft}"/>`;
      s += `<rect x="32" y="66" width="36" height="32" rx="9" fill="${pickFrom(r, [warm, cool, PAL.warm[2]])}"/>`;
      s += `<rect x="35" y="46" width="30" height="8" rx="3" fill="${wood}"/>`;
      s += `<rect x="40" y="74" width="20" height="10" rx="2" fill="#f7f0e4" opacity=".85"/>`;
      break;
    }
    case 'arch': {
      const ax = 26 + r() * 6;
      s += `<path d="M${f(ax)} 100 V48 a${f(50 - ax)} ${f(50 - ax)} 0 0 1 ${f((50 - ax) * 2)} 0 V100 Z" fill="${soft}"/>`;
      for (let i = 0; i < 7; i++) s += `<line x1="${f(ax + 6 + i * ((100 - 2 * ax - 12) / 6))}" y1="40" x2="${f(ax + 6 + i * ((100 - 2 * ax - 12) / 6))}" y2="100" stroke="${wood}" stroke-width=".6" opacity=".35"/>`;
      s += `<ellipse cx="50" cy="86" rx="${f(18 + r() * 4)}" ry="${f(8 + r() * 3)}" fill="${warm}"/>`;
      s += `<rect x="${f(36 + r() * 4)}" y="80" width="24" height="4" rx="2" fill="${PAL.paper[0]}" opacity=".8"/>`;
      s += `<path d="M${flip ? 80 : 20} 62 q${flip ? 10 : -10} 10 0 22 q${flip ? -10 : 10} -10 0 -22z" fill="${cool}"/>`;
      s += `<rect x="18" y="100" width="64" height="3" rx="1.5" fill="${wood}"/>`;
      break;
    }
    case 'leaf': {
      s += `<circle cx="${f(sunX)}" cy="${f(sunY)}" r="${f(sunR)}" fill="${soft}"/>`;
      s += `<path d="M50 104 C50 80 52 60 ${flip ? 62 : 38} 36" stroke="${PAL.cool[4]}" stroke-width="1.2" fill="none"/>`;
      for (let i = 0; i < 5; i++) {
        const y = 92 - i * 12; const side = i % 2 ? 1 : -1; const len = 14 - i * 1.5;
        s += `<path d="M50 ${y} q${side * len / 2} ${-len / 1.6} ${side * len} ${-len / 3} q${-side * len / 2} ${len / 3} ${-side * len} ${len / 3}z" fill="${i % 2 ? cool : PAL.cool[0]}"/>`;
      }
      s += `<path d="M22 104 h56" stroke="${wood}" stroke-width="2" stroke-linecap="round"/>`;
      break;
    }
    case 'rings': {
      const cx = flip ? 30 : 70;
      for (let i = 6; i >= 1; i--) s += `<circle cx="${cx}" cy="40" r="${i * 5}" fill="none" stroke="${warm}" stroke-width="1.3" opacity="${f(0.35 + i * 0.1)}"/>`;
      s += `<path d="M14 96 q18 -22 36 0 q18 22 36 0" stroke="${cool}" stroke-width="1.6" fill="none"/>`;
      s += `<rect x="${flip ? 56 : 18}" y="62" width="26" height="22" rx="11" fill="${soft}"/>`;
      break;
    }
    case 'grid': {
      for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) s += `<circle cx="${20 + j * 20}" cy="${24 + i * 17}" r="${f(3 + r() * 4)}" fill="${(i + j) % 3 ? soft : warm}"/>`;
      break;
    }
    default: { // plate
      s += `<circle cx="${f(sunX)}" cy="${f(sunY)}" r="${f(sunR)}" fill="${soft}"/>`;
      s += `<path d="M${flip ? 66 : 8} 30 q${flip ? 24 : 2} 4 ${flip ? 26 : 26} 26" fill="none"/>`;
      s += `<ellipse cx="50" cy="78" rx="36" ry="17" fill="#f7f0e4" stroke="${soft2}" stroke-width="1"/>`;
      s += `<ellipse cx="50" cy="77" rx="26" ry="11" fill="none" stroke="${soft2}" stroke-width=".6"/>`;
      const kind = recipe.protein;
      const main = kind === 'Peixe & frutos do mar' ? PAL.warm[1] : kind === 'Frango' ? PAL.warm[2] : kind === 'Vegetariano' ? cool : warm;
      s += `<path d="M${f(34 + r() * 4)} 76 q14 -12 30 -2 q-6 9 -30 2z" fill="${main}"/>`;
      s += `<circle cx="${f(60 + r() * 4)}" cy="${f(80 + r() * 2)}" r="3" fill="${cool}"/><circle cx="${f(40 + r() * 4)}" cy="82" r="2" fill="${PAL.ink}"/>`;
      s += `<line x1="${flip ? 10 : 90}" y1="60" x2="${flip ? 14 : 86}" y2="100" stroke="${wood}" stroke-width="1.4" stroke-linecap="round"/>`;
      s += `<path d="M${flip ? 70 : 12} 22 q10 -14 22 0" fill="${soft2}"/>`;
    }
  }

  const lab = label ? (LABEL[recipe.cuisine] || '') : '';
  const text = lab ? `<text x="${flip ? 92 : 8}" y="${flip ? 8 : 8}" transform="rotate(90 ${flip ? 92 : 8} 8)" font-family="Jost, sans-serif" font-size="3.6" letter-spacing="1.4" fill="${PAL.ink}" opacity=".55">${lab}</text>` : '';
  return `<svg viewBox="0 0 100 125" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><rect width="100" height="125" fill="${bg}"/>${s}${text}</svg>`;
}
