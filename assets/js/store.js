// Dados: receitas base (data/recipes.json) + dados do usuário (data/user.json),
// sincronizados com o repositório do GitHub via API de conteúdo.

import { buildRecipe } from './parser.js';

const LS_USER = 'instafood:user';
const LS_CFG = 'instafood:sync';
const LS_BASE = 'instafood:base';
const USER_PATH = 'data/user.json';

const emptyUser = () => ({ v: 1, recipes: {}, deleted: {}, marks: {}, prefs: {} });
const now = () => Date.now();

function detectRepo() {
  const { hostname, pathname } = location;
  if (hostname.endsWith('.github.io')) {
    const owner = hostname.split('.')[0];
    const seg = pathname.split('/').filter(Boolean)[0];
    return { owner, repo: seg || `${owner}.github.io` };
  }
  return { owner: 'pebot09', repo: 'InstaFood' };
}

const listeners = new Set();
export const store = {
  base: [],
  user: emptyUser(),
  cfg: { ...detectRepo(), branch: 'main', token: '' },
  status: 'idle', // idle | pending | syncing | ok | error | local
  statusMsg: '',
  sha: null,
  _timer: null,
  _all: null,

  on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
  emit(kind) { this._all = null; listeners.forEach((fn) => fn(kind)); },

  async init() {
    try { this.cfg = { ...this.cfg, ...JSON.parse(localStorage.getItem(LS_CFG) || '{}') }; } catch {}
    try { this.user = { ...emptyUser(), ...JSON.parse(localStorage.getItem(LS_USER) || '{}') }; } catch {}
    try { const b = JSON.parse(localStorage.getItem(LS_BASE) || 'null'); if (b) this.base = b.recipes; } catch {}
    const basePromise = fetch('data/recipes.json', { cache: 'no-cache' }).then((r) => r.json()).then((j) => {
      this.base = j.recipes;
      try { localStorage.setItem(LS_BASE, JSON.stringify(j)); } catch {}
    }).catch(() => {});
    if (!this.base.length) await basePromise; else basePromise.then(() => this.emit('base'));
    this.status = this.cfg.token ? 'syncing' : 'local';
    this.pull().then(() => this.emit('sync'));
  },

  // ---------------------------------------------------------- receitas
  all() {
    if (this._all) return this._all;
    const map = new Map(this.base.map((r) => [r.id, r]));
    for (const [id, r] of Object.entries(this.user.recipes)) map.set(id, { ...r, userAdded: !map.has(id) || r.userAdded });
    for (const id of Object.keys(this.user.deleted)) if ((this.user.deleted[id] || 0) > (this.user.recipes[id]?.updatedAt || 0)) map.delete(id);
    this._all = [...map.values()].map((r) => ({ ...r, ...(this.user.marks[r.id] ? { mark: this.user.marks[r.id] } : { mark: null }) }));
    this._all.sort((a, b) => (a.order ?? -a.createdAt ?? 0) - (b.order ?? -b.createdAt ?? 0));
    return this._all;
  },
  get(id) { return this.all().find((r) => r.id === id); },

  saveRecipe(data) {
    const prev = this.get(data.id);
    const r = buildRecipe({ ...data }, { id: data.id, order: prev?.order ?? null, createdAt: prev?.createdAt ?? data.createdAt ?? now() });
    r.updatedAt = now();
    if (!prev || prev.userAdded) r.userAdded = true;
    delete r.mark;
    this.user.recipes[r.id] = r;
    this.persist();
    return r;
  },
  deleteRecipe(id) {
    this.user.deleted[id] = now();
    delete this.user.recipes[id];
    this.persist();
  },

  // ---------------------------------------------------------- marcas
  mark(id) { return this.user.marks[id] || {}; },
  setMark(id, patch) {
    const m = { ...(this.user.marks[id] || {}), ...patch, updatedAt: now() };
    this.user.marks[id] = m;
    this.persist();
    return m;
  },
  toggle(id, key) { return this.setMark(id, { [key]: !this.mark(id)[key] }); },
  cooked(id, date = new Date().toISOString().slice(0, 10)) {
    const m = this.mark(id);
    const list = [...new Set([...(m.cooked || []), date])].sort();
    return this.setMark(id, { cooked: list, queue: false });
  },
  uncook(id, date) { const m = this.mark(id); return this.setMark(id, { cooked: (m.cooked || []).filter((d) => d !== date) }); },

  pref(key, def) { return this.user.prefs?.[key]?.value ?? def; },
  setPref(key, value) { this.user.prefs[key] = { value, updatedAt: now() }; this.persist(); },

  // ---------------------------------------------------------- persistência
  persist() {
    try { localStorage.setItem(LS_USER, JSON.stringify(this.user)); } catch {}
    this.emit('data');
    if (this.cfg.token) {
      this.setStatus('pending');
      clearTimeout(this._timer);
      this._timer = setTimeout(() => this.push(), 1800);
    }
  },
  setStatus(s, msg = '') { this.status = s; this.statusMsg = msg; listeners.forEach((fn) => fn('status')); },
  saveCfg(cfg) {
    this.cfg = { ...this.cfg, ...cfg };
    localStorage.setItem(LS_CFG, JSON.stringify(this.cfg));
  },

  api(path, opts = {}) {
    const { owner, repo, token } = this.cfg;
    return fetch(`https://api.github.com/repos/${owner}/${repo}/${path}`, {
      ...opts,
      cache: 'no-store',
      headers: { Accept: 'application/vnd.github+json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(opts.headers || {}) },
    });
  },

  async fetchRemote() {
    const { branch } = this.cfg;
    if (this.cfg.token) {
      const res = await this.api(`contents/${USER_PATH}?ref=${encodeURIComponent(branch)}`);
      if (res.status === 404) return { data: emptyUser(), sha: null };
      if (!res.ok) throw new Error(res.status === 401 ? 'token inválido ou expirado' : `GitHub respondeu ${res.status}`);
      const j = await res.json();
      return { data: JSON.parse(b64decode(j.content)), sha: j.sha };
    }
    const res = await fetch(`${USER_PATH}?t=${now()}`, { cache: 'no-store' });
    if (!res.ok) return null;
    return { data: await res.json(), sha: null };
  },

  async pull() {
    try {
      const remote = await this.fetchRemote();
      if (!remote) { this.setStatus('local'); return; }
      this.sha = remote.sha;
      const merged = merge(this.user, remote.data);
      const changed = JSON.stringify(merged) !== JSON.stringify(this.user);
      this.user = merged;
      localStorage.setItem(LS_USER, JSON.stringify(this.user));
      if (this.cfg.token) {
        if (JSON.stringify(merged) !== JSON.stringify({ ...emptyUser(), ...remote.data })) await this.push();
        else this.setStatus('ok');
      } else this.setStatus('local');
      if (changed) this.emit('data');
    } catch (e) {
      this.setStatus(navigator.onLine ? 'error' : 'pending', String(e.message || e));
    }
  },

  async push(retry = 2) {
    if (!this.cfg.token) return;
    clearTimeout(this._timer);
    this.setStatus('syncing');
    try {
      if (this.sha === null) {
        const remote = await this.fetchRemote();
        this.sha = remote.sha;
        this.user = merge(this.user, remote.data);
      }
      const body = {
        message: `Atualiza dados do app (${new Date().toISOString().slice(0, 16).replace('T', ' ')})`,
        content: b64encode(JSON.stringify(this.user, null, 1)),
        branch: this.cfg.branch,
        ...(this.sha ? { sha: this.sha } : {}),
      };
      const res = await this.api(`contents/${USER_PATH}`, { method: 'PUT', body: JSON.stringify(body) });
      if (res.status === 409 || res.status === 422) {
        if (retry > 0) {
          const remote = await this.fetchRemote();
          this.sha = remote.sha;
          this.user = merge(this.user, remote.data);
          return this.push(retry - 1);
        }
      }
      if (!res.ok) throw new Error(res.status === 401 ? 'token inválido ou expirado' : res.status === 403 || res.status === 404 ? 'token sem permissão de escrita neste repositório' : `GitHub respondeu ${res.status}`);
      const j = await res.json();
      this.sha = j.content.sha;
      localStorage.setItem(LS_USER, JSON.stringify(this.user));
      this.setStatus('ok');
    } catch (e) {
      this.setStatus(navigator.onLine ? 'error' : 'pending', String(e.message || e));
    }
  },

  async testToken() {
    const res = await this.api('');
    if (!res.ok) throw new Error(res.status === 401 ? 'Token inválido.' : res.status === 404 ? 'Repositório não encontrado com esse token.' : `Erro ${res.status}`);
    const j = await res.json();
    if (j.permissions && !j.permissions.push) throw new Error('O token não tem permissão de escrita (Contents: Read and write).');
    return j;
  },

  // ---------------------------------------------------------- fotos
  localPhotos: (() => { try { return JSON.parse(localStorage.getItem('instafood:photos') || '{}'); } catch { return {}; } })(),
  photoOf(r) {
    if (this.localPhotos[r.id]) return this.localPhotos[r.id];
    const m = this.user.marks[r.id];
    if (m?.photo) return m.photo;
    return r.photo || null;
  },
  async uploadPhoto(id, dataUrl) {
    this.localPhotos[id] = dataUrl;
    try { localStorage.setItem('instafood:photos', JSON.stringify(this.localPhotos)); } catch {}
    this.emit('data');
    if (!this.cfg.token) return 'local';
    const path = `images/user/${id}-${Date.now().toString(36)}.jpg`;
    const res = await this.api(`contents/${path}`, { method: 'PUT', body: JSON.stringify({ message: `Foto da receita ${id}`, content: dataUrl.split(',')[1], branch: this.cfg.branch }) });
    if (!res.ok) throw new Error(`GitHub respondeu ${res.status}`);
    this.setMark(id, { photo: path });
    return 'online';
  },
  resetPhoto(id) {
    delete this.localPhotos[id];
    try { localStorage.setItem('instafood:photos', JSON.stringify(this.localPhotos)); } catch {}
    this.setMark(id, { photo: null });
  },

  exportJSON() { return JSON.stringify(this.user, null, 2); },
  importJSON(text) { this.user = merge(this.user, JSON.parse(text)); this.persist(); },
};

// ---------------------------------------------------------------- merge
function mergeMap(a = {}, b = {}, field = 'updatedAt', combine) {
  const out = { ...a };
  for (const [k, v] of Object.entries(b)) {
    const av = out[k];
    if (!av) { out[k] = v; continue; }
    const ta = typeof av === 'number' ? av : av[field] || 0;
    const tb = typeof v === 'number' ? v : v[field] || 0;
    out[k] = combine ? combine(av, v, tb > ta) : (tb > ta ? v : av);
  }
  return out;
}
export function merge(a, b) {
  a = { ...emptyUser(), ...a }; b = { ...emptyUser(), ...(b || {}) };
  return {
    v: 1,
    recipes: mergeMap(a.recipes, b.recipes),
    deleted: mergeMap(a.deleted, b.deleted, null, (x, y) => Math.max(x, y)),
    marks: mergeMap(a.marks, b.marks),
    prefs: mergeMap(a.prefs, b.prefs),
  };
}

function b64encode(str) {
  const bytes = new TextEncoder().encode(str);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
function b64decode(b64) {
  const bin = atob(b64.replace(/\s/g, ''));
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  return new TextDecoder().decode(bytes);
}
