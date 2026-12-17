// Gera data/recipes.json a partir de data/source/receitas.md + tools/curation.tsv
// Uso: node tools/build-data.mjs [--table]
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { parseFile, buildRecipe, fmtMinutes, CUISINE, PROTEIN, COURSE } from '../assets/js/parser.js';

const root = new URL('..', import.meta.url);
const md = readFileSync(new URL('data/source/receitas.md', root), 'utf8');
const cur = {};
for (const line of readFileSync(new URL('tools/curation.tsv', root), 'utf8').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue;
  const [key, c, p, k, a, w] = line.split('\t');
  cur[key] = {
    cuisine: CUISINE[c], protein: p === '-' ? null : PROTEIN[p], course: COURSE[k],
    active: a ? +a : null, wait: w ? +w : 0,
  };
  if (!cur[key].cuisine || !cur[key].course || (p !== '-' && !cur[key].protein)) throw new Error(`curadoria inválida: ${line}`);
}

const creditsUrl = new URL('images/credits.json', root);
const credits = existsSync(creditsUrl) ? JSON.parse(readFileSync(creditsUrl, 'utf8')) : {};
const photoFor = (id) => {
  for (const dir of ['stock', 'covers']) {
    const rel = `images/${dir}/${id}.jpg`;
    if (existsSync(new URL(rel, root))) return { photo: rel, ...(credits[id] ? { photoCredit: credits[id] } : {}), photoSource: dir === 'covers' ? 'reel' : 'stock' };
  }
  return {};
};
const blocks = parseFile(md);
const recipes = blocks.map((b, i) => {
  const key = `L${b.lote}-${b.num}`;
  if (!cur[key]) throw new Error(`sem curadoria: ${key}`);
  const r = buildRecipe(b, { order: i + 1, ...cur[key] });
  return { ...r, ...photoFor(r.id) };
});
const ids = new Set();
for (const r of recipes) { if (ids.has(r.id)) r.id += `-${r.lote}-${r.num}`; ids.add(r.id); }

writeFileSync(new URL('data/recipes.json', root), JSON.stringify({ generated: new Date().toISOString().slice(0, 10), count: recipes.length, recipes }));
console.error(`ok: ${recipes.length} receitas`);
if (process.argv.includes('--table')) {
  for (const r of recipes) console.log([`L${r.lote}-${r.num}`, r.title.slice(0, 40).padEnd(40), fmtMinutes(r.active).padEnd(6), fmtMinutes(r.wait).padEnd(6), r.priceMin ?? '-', r.priceMax ?? '-', r.perServing ? 'pp' : '', 'D' + (r.difficulty ?? '-'), 'C' + (r.completeness ?? '-'), 'S' + (r.servings ?? '-'), r.equipment.join(','), '|', r.difficultyText.slice(0, 30), '|', r.completenessText.replace(/\*\*/g, '').slice(0, 45)].join(' '));
}
