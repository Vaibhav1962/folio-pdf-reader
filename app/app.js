{
const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const body = document.body, stage = $('#stage'), home = $('#home');
const P = window.pdfjsLib, V = window.pdfjsViewer;

/* ---------- storage: IndexedDB with an in-memory fallback ---------- */
const mem = {files: new Map(), meta: new Map(), annots: new Map()};
let dbp = null;
function openDB() {
  if (dbp) return dbp;
  dbp = new Promise(res => {
    try {
      const r = indexedDB.open('folio-reader', 1);
      r.onupgradeneeded = () => { for (const s of ['files', 'meta', 'annots']) r.result.createObjectStore(s); };
      r.onsuccess = () => res(r.result);
      r.onerror = r.onblocked = () => res(null);
    } catch (e) { res(null); }
  });
  return dbp;
}
const rq = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
async function store(name, mode) { const d = await openDB(); return d ? d.transaction(name, mode).objectStore(name) : null; }
const DB = {
  async get(n, k) { try { const s = await store(n, 'readonly'); return s ? await rq(s.get(k)) : mem[n].get(k); } catch (e) { return undefined; } },
  async put(n, k, v) { const s = await store(n, 'readwrite'); return s ? rq(s.put(v, k)) : mem[n].set(k, v); },
  async del(n, k) { try { const s = await store(n, 'readwrite'); return s ? await rq(s.delete(k)) : mem[n].delete(k); } catch (e) {} },
  async keys(n) { try { const s = await store(n, 'readonly'); return s ? await rq(s.getAllKeys()) : [...mem[n].keys()]; } catch (e) { return []; } },
  async all(n) {
    try {
      const s = await store(n, 'readonly');
      if (!s) return [...mem[n].entries()];
      const [k, v] = await Promise.all([rq(s.getAllKeys()), rq(s.getAll())]);
      return k.map((x, i) => [x, v[i]]);
    } catch (e) { return []; }
  }
};

/* ---------- preferences ---------- */
const prefs = {theme: null, side: false, panel: 'thumbs', pen: 'yellow', penOn: false, nobar: false, session: [], active: null};
let prefsTimer = 0;
function savePrefs() { clearTimeout(prefsTimer); prefsTimer = setTimeout(() => DB.put('meta', '__prefs', {...prefs}).catch(() => {}), 300); }
function sysTheme() {
  const a = document.documentElement.dataset.theme;
  if (a === 'dark' || a === 'light') return a;
  return matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
function setUI(theme) { document.documentElement.dataset.ui = (theme === 'light' || theme === 'sepia') ? 'light' : 'dark'; }

/* ---------- small helpers ---------- */
let toastTimer = 0;
function toast(msg, ms = 3200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}
const uid = () => Math.random().toString(36).slice(2, 10);
function place(el, x, y) {
  el.hidden = false;
  const w = el.offsetWidth, h = el.offsetHeight;
  el.style.left = Math.max(8, Math.min(x, innerWidth - w - 8)) + 'px';
  el.style.top = Math.max(8, Math.min(y, innerHeight - h - 8)) + 'px';
}
function fmtMin(m) {
  if (m < 1) return 'under a minute';
  if (m < 60) return Math.round(m) + ' min';
  const h = Math.floor(m / 60), r = Math.round(m % 60);
  return h + ' h' + (r ? ' ' + r + ' min' : '');
}
function fmtSize(b) { return b > 1048576 ? (b / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB'; }
const COLORS = ['yellow', 'green', 'blue', 'pink'];
const THEMES = [['light', 'Light'], ['dark', 'Dark'], ['sepia', 'Sepia'], ['night', 'Night (inverted pages)']];
const LAYOUTS = [['scroll', 'Continuous scroll', '#i-scroll'], ['single', 'Single page', '#i-single'], ['spread', 'Two-page spread', '#i-spread']];

/* ---------- tabs ---------- */
const tabs = [];
let cur = null, seq = 0;

if (P) P.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

function askPassword(name, wrong) {
  return new Promise(res => {
    const m = $('#pwd'), f = $('#pwdform'), i = $('#pwdin');
    $('#pwdmsg').textContent = wrong ? 'That password did not work. Try again.' : `Type the password for ${name} to open it.`;
    i.value = ''; m.hidden = false; i.focus();
    const done = v => { m.hidden = true; f.onsubmit = null; $('#pwdcancel').onclick = null; res(v); };
    f.onsubmit = e => { e.preventDefault(); done(i.value); };
    $('#pwdcancel').onclick = () => done(null);
  });
}

async function openBlob(blob, name, opts = {}) {
  if (!P || !V) { toast('The PDF engine did not load. Check your connection and reload.'); return null; }
  let data;
  try { data = new Uint8Array(await blob.arrayBuffer()); } catch (e) { toast(`Couldn't read ${name}.`); return null; }
  const head = new TextDecoder('latin1').decode(data.subarray(0, 1024));
  if (!head.includes('%PDF')) { toast(`${name} isn't a PDF.`); return null; }
  const task = P.getDocument({data, isEvalSupported: false});
  task.onPassword = (cb, reason) => {
    askPassword(name, reason === P.PasswordResponses.INCORRECT_PASSWORD).then(pw => pw == null ? task.destroy() : cb(pw));
  };
  let pdf;
  try { pdf = await task.promise; } catch (e) {
    if (e && e.name !== 'PasswordException' && !/destroyed|Worker was/.test(e.message || '')) toast(`Couldn't open ${name}: ${e.message || e}`);
    return null;
  }
  const key = String(pdf.fingerprints?.[0] || name + blob.size);
  const dup = tabs.find(t => t.key === key);
  if (dup) { pdf.destroy(); if (opts.activate !== false) activate(dup); return dup; }
  const meta = (await DB.get('meta', key)) || {};
  Object.assign(meta, {name, size: blob.size, pages: pdf.numPages, opened: Date.now()});
  const t = makeTab(pdf, key, meta, opts);
  t.annots = (await DB.get('annots', key)) || [];
  if (t === cur) syncNotes();
  saveMeta(t, true);
  storeFile(key, blob, t);
  return t;
}

async function storeFile(key, blob, t) {
  try {
    await DB.put('files', key, blob);
  } catch (e) {
    toast('Not enough browser storage to keep this PDF in Recent. It still opens now.');
  }
  // keep the 20 most recent files and 80 reading positions
  const metas = (await DB.all('meta')).filter(([k]) => !String(k).startsWith('__')).sort((a, b) => (b[1].opened || 0) - (a[1].opened || 0));
  metas.forEach(([k], i) => {
    if (i >= 20 && !tabs.some(x => x.key === k)) DB.del('files', k);
    if (i >= 80) DB.del('meta', k);
  });
  if (!t.meta.thumb) {
    try {
      const page = await t.pdf.getPage(1);
      const vp0 = page.getViewport({scale: 1});
      const vp = page.getViewport({scale: 300 / vp0.width});
      const c = document.createElement('canvas'); c.width = vp.width | 0; c.height = vp.height | 0;
      const ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
      await page.render({canvasContext: ctx, viewport: vp}).promise;
      t.meta.thumb = c.toDataURL('image/jpeg', 0.72);
      saveMeta(t, true);
    } catch (e) {}
  }
}

function defScale(layout) { return layout === 'scroll' ? 'auto' : 'page-fit'; }

function makeTab(pdf, key, meta, opts) {
  const vc = document.createElement('div'); vc.className = 'vc'; vc.tabIndex = -1;
  const vw = document.createElement('div'); vw.className = 'pdfViewer'; vc.append(vw);
  stage.insertBefore(vc, $('#findbar'));
  const bus = new V.EventBus();
  const link = new V.PDFLinkService({eventBus: bus, externalLinkTarget: V.LinkTarget.BLANK});
  const find = new V.PDFFindController({eventBus: bus, linkService: link});
  const viewer = new V.PDFViewer({container: vc, viewer: vw, eventBus: bus, linkService: link, findController: find, textLayerMode: 1});
  link.setViewer(viewer);
  const t = {
    id: ++seq, key, meta, name: meta.name, pdf, vc, bus, link, find, viewer, pages: pdf.numPages,
    page: Math.min(meta.page || 1, pdf.numPages),
    st: {theme: meta.theme || prefs.theme || sysTheme(), layout: meta.layout || 'scroll', cover: !!meta.cover, scale: meta.scale || null},
    annots: [], pace: {at: Date.now(), s: []}, ready: false, pres: null
  };
  vc.dataset.theme = t.st.theme;
  bus.on('pagesinit', () => {
    applyLayout(t);
    viewer.currentScaleValue = String(t.st.scale || defScale(t.st.layout));
    if (t.page > 1) viewer.currentPageNumber = t.page;
    t.ready = true;
    if (t === cur) syncUI();
  });
  bus.on('pagechanging', e => onPage(t, e.pageNumber));
  bus.on('scalechanging', e => {
    if (t.pres) return;
    t.st.scale = e.presetValue || e.scale;
    if (t === cur) syncZoom();
    saveMeta(t);
  });
  bus.on('pagerendered', e => drawHL(t, e.pageNumber));
  bus.on('textlayerrendered', e => drawHL(t, e.pageNumber));
  bus.on('updatefindmatchescount', e => { if (t === cur) findCount(e.matchesCount); });
  bus.on('updatefindcontrolstate', e => { if (t === cur) findCount(e.matchesCount, e.state); });
  viewer.setDocument(pdf);
  link.setDocument(pdf, null);

  const el = document.createElement('div');
  el.className = 'tab'; el.setAttribute('role', 'tab'); el.tabIndex = 0;
  el.innerHTML = '<span class="nm"></span><button class="x" aria-label="Close tab"><svg><use href="#i-x"/></svg></button><span class="bar"><i></i></span>';
  el.querySelector('.nm').textContent = t.name;
  el.title = t.name;
  el.addEventListener('click', e => { if (e.target.closest('.x')) closeTab(t); else activate(t); });
  el.addEventListener('auxclick', e => { if (e.button === 1) { e.preventDefault(); closeTab(t); } });
  el.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); activate(t); } });
  t.el = el;
  $('#tabs').append(el);
  tabs.push(t);
  if (opts.activate !== false) activate(t); else vc.hidden = true;
  tabProgress(t);
  return t;
}

function activate(t) {
  hidePops();
  cur = t || null;
  for (const x of tabs) { x.vc.hidden = x !== cur; x.el.classList.toggle('on', x === cur); x.el.setAttribute('aria-selected', x === cur); }
  home.hidden = !!cur;
  body.classList.toggle('notab', !cur);
  document.title = cur ? `${cur.name} - Folio` : 'Folio PDF reader';
  if (cur) {
    setUI(cur.st.theme);
    cur.el.scrollIntoView({block: 'nearest', inline: 'nearest'});
    const t0 = cur;
    requestAnimationFrame(() => { if (cur !== t0) return; refit(t0); t0.vc.focus({preventScroll: true}); });
    cur.pace.at = Date.now();
    if (!$('#findbar').hidden && $('#findin').value) runFind('');
  } else {
    setUI(prefs.theme || sysTheme());
    $('#findbar').hidden = true;
    renderHome();
  }
  syncUI();
  renderSide();
  saveSession();
}

function closeTab(t) {
  const i = tabs.indexOf(t);
  if (i < 0) return;
  saveMeta(t, true);
  tabs.splice(i, 1);
  t.el.remove(); t.vc.remove();
  try { t.viewer.setDocument(null); t.link.setDocument(null); } catch (e) {}
  t.thumbIO?.disconnect();
  t.pdf.destroy();
  t.closed = true;
  if (cur === t) activate(tabs[i] || tabs[i - 1] || null); else saveSession();
}

function cycleTab(d) {
  if (!tabs.length) return;
  const i = cur ? tabs.indexOf(cur) : -1;
  activate(tabs[(i + d + tabs.length) % tabs.length]);
}

function saveSession() {
  prefs.session = tabs.map(t => t.key);
  prefs.active = cur ? cur.key : null;
  savePrefs();
}

const metaTimers = new Map();
function saveMeta(t, now) {
  clearTimeout(metaTimers.get(t.id));
  const go = () => {
    Object.assign(t.meta, {page: t.page, layout: t.st.layout, theme: t.st.theme, cover: t.st.cover, scale: t.st.scale, pages: t.pages});
    DB.put('meta', t.key, {...t.meta}).catch(() => {});
  };
  if (now) go(); else metaTimers.set(t.id, setTimeout(go, 500));
}

/* ---------- layout, zoom, theme ---------- */
function applyLayout(t) {
  const L = t.st.layout, v = t.viewer;
  v.scrollMode = L === 'scroll' ? V.ScrollMode.VERTICAL : V.ScrollMode.PAGE;
  v.spreadMode = L === 'spread' ? (t.st.cover ? V.SpreadMode.EVEN : V.SpreadMode.ODD) : V.SpreadMode.NONE;
  t.vc.dataset.layout = L;
}
function setLayout(L) {
  const t = cur; if (!t || !t.ready) return;
  const page = t.page;
  const wasPreset = typeof t.st.scale !== 'number';
  t.st.layout = L;
  applyLayout(t);
  if (wasPreset) t.viewer.currentScaleValue = defScale(L);
  t.viewer.currentPageNumber = page;
  saveMeta(t); syncUI();
}
function setCover(on) { if (!cur) return; cur.st.cover = on; applyLayout(cur); saveMeta(cur); }
function setTheme(th) {
  if (!cur) return;
  cur.st.theme = th; cur.vc.dataset.theme = th;
  prefs.theme = th; savePrefs();
  setUI(th); saveMeta(cur); syncUI();
}
function cycle(list, val) { const i = list.findIndex(x => x[0] === val); return list[(i + 1) % list.length][0]; }

function refit(t) {
  if (!t || !t.ready || t.vc.hidden) return;
  const s = t.pres ? 'page-fit' : t.st.scale;
  if (typeof s === 'string' && isNaN(+s)) t.viewer.currentScaleValue = s;
  t.viewer.update();
}
let rfRaf = 0;
new ResizeObserver(() => { cancelAnimationFrame(rfRaf); rfRaf = requestAnimationFrame(() => refit(cur)); }).observe(stage);

function zoom(dir, factor) {
  const v = cur?.viewer; if (!v || !cur.ready) return;
  if (dir > 0) v.increaseScale(factor ? {scaleFactor: factor} : undefined);
  else v.decreaseScale(factor ? {scaleFactor: factor} : undefined);
}
function setScale(val) { if (cur?.ready) cur.viewer.currentScaleValue = String(val); }

function goPage(n) {
  if (!cur?.ready) return;
  cur.viewer.currentPageNumber = Math.max(1, Math.min(cur.pages, n | 0));
}
function nextPage() { cur?.ready && cur.viewer.nextPage(); }
function prevPage() { cur?.ready && cur.viewer.previousPage(); }

/* ---------- page tracking, progress, pace ---------- */
function onPage(t, n) {
  const now = Date.now(), dt = now - t.pace.at;
  if (n !== t.page) {
    const step = Math.abs(n - t.page);
    if (dt > 4000 && dt < 600000 && step <= 2) { t.pace.s.push(dt / step); if (t.pace.s.length > 25) t.pace.s.shift(); }
    t.pace.at = now;
  }
  t.page = n;
  tabProgress(t);
  saveMeta(t);
  if (t === cur) { syncPage(); markThumb(); pokeStatus(); }
}
function tabProgress(t) { t.el.querySelector('.bar i').style.width = (t.page / t.pages * 100) + '%'; }
function statusText(t) {
  const left = t.pages - t.page;
  const pct = Math.round(t.page / t.pages * 100);
  let s = `Page ${t.page} of ${t.pages} · ${pct}%`;
  if (left > 0) {
    s += ` · ${left} ${left === 1 ? 'page' : 'pages'} left`;
    if (t.pace.s.length >= 3) {
      const a = [...t.pace.s].sort((x, y) => x - y), med = a[a.length >> 1];
      s += `, about ${fmtMin(med * left / 60000)}`;
    }
  } else s += ' · last page';
  return s;
}
let statusTimer = 0;
function pokeStatus() {
  const st = $('#status');
  if (!cur) { st.textContent = ''; return; }
  st.textContent = statusText(cur);
  st.style.opacity = '';
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => { st.style.opacity = '0'; }, 2600);
}

/* ---------- toolbar sync ---------- */
const needTab = ['#b-prev', '#b-next', '#pagein', '#b-zout', '#b-zin', '#zoomsel', '#b-layout', '#b-theme', '#b-pen', '#b-find', '#b-present'];
function syncUI() {
  for (const s of needTab) $(s).disabled = !cur;
  syncPage(); syncZoom();
  const t = cur;
  $('#b-layout use').setAttribute('href', LAYOUTS.find(l => l[0] === (t?.st.layout || 'scroll'))[2]);
  $('#b-theme use').setAttribute('href', t && (t.st.theme === 'dark' || t.st.theme === 'night') ? '#i-moon' : '#i-sun');
  $('#b-pen').classList.toggle('on', prefs.penOn);
  $('#penchip').style.background = `var(--${prefs.pen[0]})`;
  $('#b-side').classList.toggle('on', prefs.side);
  $('#b-bars').classList.toggle('on', prefs.nobar);
  $('#b-bars').title = prefs.nobar ? 'Show top bars (B)' : 'Hide top bars (B)';
  syncNotes();
  pokeStatus();
}
function syncPage() {
  const t = cur;
  if (document.activeElement !== $('#pagein')) $('#pagein').value = t ? t.page : '';
  $('#pagetot').textContent = '/ ' + (t ? t.pages : 0);
  $('#b-prev').disabled = !t || t.page <= 1;
  $('#b-next').disabled = !t || t.page >= t.pages;
  $('#progress i').style.width = t ? (t.page / t.pages * 100) + '%' : '0';
}
function syncZoom() {
  const sel = $('#zoomsel'), cus = $('#zoomcustom');
  if (!cur?.ready) { cus.hidden = true; sel.value = 'auto'; return; }
  const s = cur.st.scale;
  if (typeof s === 'string' && isNaN(+s)) { sel.value = s; cus.hidden = true; return; }
  const n = +cur.viewer.currentScale;
  const opt = [...sel.options].find(o => !o.hidden && +o.value === n);
  if (opt) { sel.value = opt.value; cus.hidden = true; }
  else { cus.hidden = false; cus.textContent = Math.round(n * 100) + '%'; sel.value = 'custom'; }
}

/* ---------- menus ---------- */
let menuBtn = null;
function hideMenu() { $('#menu').hidden = true; if (menuBtn) menuBtn.setAttribute('aria-expanded', 'false'); menuBtn = null; }
function hidePops() { hideMenu(); $('#selbar').hidden = true; closeAnn(); }
function showMenu(btn, items) {
  if (menuBtn === btn) { hideMenu(); return; }
  hideMenu();
  const m = $('#menu'); m.replaceChildren();
  for (const it of items) {
    if (it.sep) { m.append(document.createElement('hr')); continue; }
    if (it.head) { const d = document.createElement('div'); d.className = 'mh'; d.textContent = it.head; m.append(d); continue; }
    if (it.node) { m.append(it.node); continue; }
    const b = document.createElement('button');
    b.className = 'mi' + (it.on ? ' on' : ''); b.setAttribute('role', 'menuitem');
    if (it.icon) b.insertAdjacentHTML('beforeend', `<svg><use href="${it.icon}"/></svg>`);
    if (it.sw) { const s = document.createElement('i'); s.className = 'tsw'; s.style.background = it.sw; b.append(s); }
    b.append(document.createTextNode(it.label));
    if (it.kbd) { const k = document.createElement('kbd'); k.textContent = it.kbd; b.append(k); }
    b.onclick = () => { hideMenu(); it.act(); };
    m.append(b);
  }
  menuBtn = btn; btn.setAttribute('aria-expanded', 'true');
  const r = btn.getBoundingClientRect();
  m.hidden = false;
  place(m, r.right - m.offsetWidth > 8 && r.left + m.offsetWidth > innerWidth ? r.right - m.offsetWidth : r.left, r.bottom + 6);
  m.querySelector('button')?.focus({preventScroll: true});
}
const THEME_SW = {light: '#ffffff', dark: '#2a2b31', sepia: '#e9dcc0', night: '#000000'};
function layoutMenu() {
  showMenu($('#b-layout'), [
    ...LAYOUTS.map(([k, l, ic]) => ({label: l, icon: ic, on: cur?.st.layout === k, act: () => setLayout(k)})),
    {sep: 1},
    {label: cur?.st.cover ? 'Cover page on its own: on' : 'Cover page on its own: off', act: () => setCover(!cur.st.cover)}
  ]);
}
function themeMenu() {
  showMenu($('#b-theme'), THEMES.map(([k, l]) => ({label: l, sw: THEME_SW[k], on: cur?.st.theme === k, act: () => setTheme(k)})));
}
function penMenu() {
  const row = document.createElement('div'); row.className = 'swr';
  for (const c of COLORS) {
    const b = document.createElement('button'); b.className = 'sw' + (prefs.pen === c ? ' on' : ''); b.dataset.c = c;
    b.setAttribute('aria-label', c + ' highlighter');
    b.onclick = () => { prefs.pen = c; prefs.penOn = true; savePrefs(); hideMenu(); syncUI(); toast('Highlighter on. Select text to highlight it.'); };
    row.append(b);
  }
  showMenu($('#b-pen'), [
    {label: prefs.penOn ? 'Turn highlighter off' : 'Turn highlighter on', kbd: 'H', act: togglePen},
    {head: 'Colour'}, {node: row},
    {sep: 1},
    {label: 'Highlight the selected text', act: () => addHighlight(prefs.pen)}
  ]);
}
let install = null;
function moreMenu() {
  const items = [
    {label: 'Open PDF', icon: '#i-open', kbd: 'O', act: pick},
    {label: 'Start page and recent files', icon: '#i-scroll', act: () => activate(null)},
    {sep: 1},
    {label: prefs.side ? 'Hide side panel' : 'Show side panel', icon: '#i-side', kbd: 'S', act: toggleSide},
    {label: prefs.nobar ? 'Show top bars' : 'Hide top bars', icon: '#i-hidebar', kbd: 'B', act: toggleBars},
    {label: 'Copy all notes', icon: '#i-copy', act: copyNotes},
    {sep: 1},
    {label: 'Keyboard shortcuts', icon: '#i-key', kbd: '?', act: showHelp}
  ];
  if (install && !$('#b-install').hidden) items.push({label: $('#b-install span').textContent, icon: '#i-install', act: () => $('#b-install').click()});
  if (cur) items.splice(2, 0, {label: 'Close this tab', icon: '#i-x', act: () => closeTab(cur)});
  showMenu($('#b-more'), items);
}

/* ---------- side panel ---------- */
function toggleSide() { prefs.side = !prefs.side; savePrefs(); body.classList.toggle('side', prefs.side); syncUI(); renderSide(); }
function setPanel(p) { prefs.panel = p; savePrefs(); renderSide(); }
function renderSide() {
  body.classList.toggle('side', prefs.side);
  if (!prefs.side) return;
  for (const b of $$('.seg button')) b.classList.toggle('on', b.dataset.panel === prefs.panel);
  for (const p of ['thumbs', 'outline', 'notes']) $('#p-' + p).hidden = p !== prefs.panel;
  const box = $('#p-' + prefs.panel);
  if (!cur) { box.innerHTML = '<div class="empty">Open a PDF to see its pages, outline and notes here.</div>'; return; }
  if (prefs.panel === 'thumbs') mountThumbs(cur);
  else if (prefs.panel === 'outline') mountOutline(cur);
  else renderNotes(cur);
}

/* thumbnails, rendered lazily as they scroll into view */
const thumbQ = []; let thumbBusy = false;
async function pumpThumbs() {
  if (thumbBusy) return; thumbBusy = true;
  while (thumbQ.length) {
    const [t, p, box] = thumbQ.shift();
    if (t.closed || box.dataset.done) continue;
    box.dataset.done = '1';
    try {
      const page = await t.pdf.getPage(p);
      const vp0 = page.getViewport({scale: 1});
      const vp = page.getViewport({scale: 264 / vp0.width});
      const c = document.createElement('canvas'); c.width = vp.width | 0; c.height = vp.height | 0;
      await page.render({canvasContext: c.getContext('2d'), viewport: vp}).promise;
      box.style.aspectRatio = `${c.width} / ${c.height}`;
      box.replaceChildren(c);
    } catch (e) { delete box.dataset.done; }
  }
  thumbBusy = false;
}
async function mountThumbs(t) {
  const host = $('#p-thumbs');
  if (!t.thumbEl) {
    const g = document.createElement('div'); g.className = 'thumbs';
    t.thumbEl = g;
    let ratio = '3 / 4';
    try { const v = (await t.pdf.getPage(1)).getViewport({scale: 1}); ratio = `${v.width} / ${v.height}`; } catch (e) {}
    const parts = [];
    for (let i = 1; i <= t.pages; i++) parts.push(`<button class="th" data-p="${i}" aria-label="Page ${i}"><div class="pv" style="aspect-ratio:${ratio}"></div><span>${i}</span></button>`);
    g.innerHTML = parts.join('');
    g.addEventListener('click', e => { const b = e.target.closest('.th'); if (b) goPage(+b.dataset.p); });
    t.thumbIO = new IntersectionObserver(es => {
      for (const e of es) if (e.isIntersecting) { const b = e.target; thumbQ.unshift([t, +b.parentNode.dataset.p, b]); t.thumbIO.unobserve(b); }
      pumpThumbs();
    }, {root: host, rootMargin: '400px 0px'});
    for (const pv of g.querySelectorAll('.pv')) t.thumbIO.observe(pv);
  }
  if (cur !== t || prefs.panel !== 'thumbs') return;
  if (host.firstChild !== t.thumbEl) host.replaceChildren(t.thumbEl);
  markThumb(true);
}
function markThumb(jump) {
  const t = cur; if (!t?.thumbEl) return;
  t.thumbEl.querySelector('.th.on')?.classList.remove('on');
  const b = t.thumbEl.children[t.page - 1];
  if (!b) return;
  b.classList.add('on');
  if (prefs.side && prefs.panel === 'thumbs') b.scrollIntoView({block: jump ? 'center' : 'nearest'});
}

/* outline */
async function mountOutline(t) {
  const host = $('#p-outline');
  if (!t.outlineEl) {
    const wrap = document.createElement('div');
    t.outlineEl = wrap;
    let ol = null;
    try { ol = await t.pdf.getOutline(); } catch (e) {}
    if (!ol || !ol.length) wrap.innerHTML = '<div class="empty">This PDF has no outline. Use Pages to move around.</div>';
    else wrap.append(buildOutline(t, ol, 0));
  }
  if (cur === t && prefs.panel === 'outline') host.replaceChildren(t.outlineEl);
}
function buildOutline(t, items, depth) {
  const ul = document.createElement('ul'); ul.className = 'ol';
  for (const it of items) {
    const li = document.createElement('li');
    const row = document.createElement('div');
    if (it.items?.length) {
      const tg = document.createElement('button'); tg.className = 'tg'; tg.setAttribute('aria-label', 'Show or hide sections');
      tg.innerHTML = '<svg><use href="#i-down"/></svg>';
      tg.onclick = () => li.classList.toggle('shut');
      row.append(tg);
      if (depth >= 1) li.classList.add('shut');
    } else { const sp = document.createElement('span'); sp.className = 'sp'; row.append(sp); }
    let a;
    if (it.dest) { a = document.createElement('button'); a.onclick = () => t.link.goToDestination(it.dest); }
    else if (it.url && /^https?:/i.test(it.url)) { a = document.createElement('a'); a.href = it.url; a.target = '_blank'; a.rel = 'noopener'; }
    else { a = document.createElement('span'); }
    a.className = 'it'; a.textContent = it.title || 'Untitled';
    if (it.bold) a.style.fontWeight = '600';
    if (it.italic) a.style.fontStyle = 'italic';
    row.append(a); li.append(row);
    if (it.items?.length) li.append(buildOutline(t, it.items, depth + 1));
    ul.append(li);
  }
  return ul;
}

/* ---------- highlights and notes ---------- */
const annTimers = new Map();
function saveAnnots(t) {
  clearTimeout(annTimers.get(t.id));
  annTimers.set(t.id, setTimeout(() => DB.put('annots', t.key, t.annots.map(a => ({...a}))).catch(() => toast('Could not save highlights in this browser.')), 300));
}
function drawHL(t, p) {
  const pv = t.viewer.getPageView(p - 1);
  if (!pv?.div) return;
  let L = pv.div.querySelector(':scope > .hl-layer');
  if (!L) { L = document.createElement('div'); L.className = 'hl-layer'; }
  const cw = pv.div.querySelector(':scope > .canvasWrapper');
  if (cw) { if (cw.nextSibling !== L) cw.after(L); } else if (!L.parentNode) pv.div.append(L);
  const parts = [];
  for (const a of t.annots) for (const r of a.r) if (r[0] === p) {
    parts.push(`<div class="hl ${a.c}${a.n ? ' note' : ''}" data-id="${a.id}" style="left:${r[1] * 100}%;top:${r[2] * 100}%;width:${r[3] * 100}%;height:${r[4] * 100}%"></div>`);
  }
  L.innerHTML = parts.join('');
}
function redrawPages(t, pages) { for (const p of new Set(pages)) drawHL(t, p); }
function pagesOf(a) { return a.r.map(r => r[0]); }

function selectionInCur() {
  const sel = getSelection();
  if (!cur || !sel || sel.isCollapsed || !sel.rangeCount) return null;
  const n = sel.anchorNode, el = n && (n.nodeType === 1 ? n : n.parentElement);
  if (!el || !cur.vc.contains(el) || !el.closest('.textLayer')) return null;
  return sel;
}
function addHighlight(color, withNote) {
  const sel = selectionInCur();
  if (!sel) { toast('Select some text in the PDF first.'); return null; }
  const range = sel.getRangeAt(0);
  const text = sel.toString().replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const prs = [...cur.vc.querySelectorAll('.page')].map(el => [+el.dataset.pageNumber, el.getBoundingClientRect()]);
  const raw = [];
  for (const r of range.getClientRects()) {
    if (r.width < 1 || r.height < 1) continue;
    const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    const hit = prs.find(([, b]) => cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom);
    if (!hit) continue;
    const [p, b] = hit, h = r.height / b.height;
    if (h > 0.12 || r.width / b.width > 0.98) continue;
    raw.push([p, (r.left - b.left) / b.width, (r.top - b.top) / b.height, r.width / b.width, h]);
  }
  if (!raw.length) return null;
  raw.sort((a, b) => a[0] - b[0] || a[2] - b[2] || a[1] - b[1]);
  const out = [];
  for (const r of raw) {
    const l = out[out.length - 1];
    if (l && l[0] === r[0] && Math.abs((l[2] + l[4] / 2) - (r[2] + r[4] / 2)) < Math.max(l[4], r[4]) * 0.5 && r[1] <= l[1] + l[3] + 0.012) {
      const x1 = Math.min(l[1], r[1]), y1 = Math.min(l[2], r[2]);
      const x2 = Math.max(l[1] + l[3], r[1] + r[3]), y2 = Math.max(l[2] + l[4], r[2] + r[4]);
      l[1] = x1; l[2] = y1; l[3] = x2 - x1; l[4] = y2 - y1;
    } else out.push([...r]);
  }
  const rnd = v => Math.round(v * 10000) / 10000;
  const a = {id: uid(), c: color, t: text.slice(0, 2000), n: '', r: out.map(r => [r[0], rnd(r[1]), rnd(r[2]), rnd(r[3]), rnd(r[4])]), at: Date.now()};
  const last = range.getBoundingClientRect();
  cur.annots.push(a);
  sel.removeAllRanges();
  $('#selbar').hidden = true;
  redrawPages(cur, pagesOf(a));
  saveAnnots(cur); syncNotes();
  if (prefs.side && prefs.panel === 'notes') renderNotes(cur);
  if (withNote) openAnn(a, last.left, last.bottom + 8);
  return a;
}
function delAnn(t, a) {
  t.annots = t.annots.filter(x => x !== a);
  redrawPages(t, pagesOf(a)); saveAnnots(t); syncNotes();
  if (prefs.side && prefs.panel === 'notes') renderNotes(t);
}
let annOpen = null;
function openAnn(a, x, y) {
  annOpen = a;
  const pop = $('#annpop');
  for (const s of pop.querySelectorAll('.sw')) s.classList.toggle('on', s.dataset.c === a.c);
  $('#a-note').value = a.n || '';
  place(pop, x - 20, y);
  $('#a-note').focus();
}
function closeAnn() { $('#annpop').hidden = true; annOpen = null; }
$('#annpop').addEventListener('click', e => {
  const s = e.target.closest('.sw');
  if (s && annOpen) { annOpen.c = s.dataset.c; for (const x of $('#annpop').querySelectorAll('.sw')) x.classList.toggle('on', x === s); redrawPages(cur, pagesOf(annOpen)); saveAnnots(cur); if (prefs.panel === 'notes') renderNotes(cur); }
});
$('#a-note').addEventListener('input', e => {
  if (!annOpen || !cur) return;
  annOpen.n = e.target.value; saveAnnots(cur); redrawPages(cur, pagesOf(annOpen));
});
$('#a-del').onclick = () => { if (annOpen && cur) { const a = annOpen; closeAnn(); delAnn(cur, a); toast('Highlight deleted.'); } };
$('#a-done').onclick = () => { closeAnn(); if (prefs.side && prefs.panel === 'notes') renderNotes(cur); };

function syncNotes() { const n = cur ? cur.annots.length : 0; $('#notecount').textContent = n ? n : ''; }
function sortedAnns(t) { return [...t.annots].sort((a, b) => a.r[0][0] - b.r[0][0] || a.r[0][2] - b.r[0][2]); }
function renderNotes(t) {
  if (cur !== t || prefs.panel !== 'notes') return;
  const host = $('#p-notes');
  if (!t.annots.length) {
    host.innerHTML = '<div class="empty">No highlights yet. Select text and pick a colour, or turn on the highlighter with <kbd>H</kbd>.</div>';
    return;
  }
  const top = document.createElement('div'); top.className = 'ntop';
  const cp = document.createElement('button'); cp.className = 'pill ghost'; cp.innerHTML = '<svg><use href="#i-copy"/></svg>Copy all';
  cp.onclick = copyNotes; top.append(cp);
  const list = document.createElement('div'); list.className = 'nl';
  for (const a of sortedAnns(t)) {
    const d = document.createElement('div'); d.className = 'nt';
    d.innerHTML = `<div class="h"><i style="background:var(--${a.c[0]})"></i><span></span><button class="ib sm del" aria-label="Delete highlight"><svg><use href="#i-trash"/></svg></button></div><q></q><textarea rows="2" placeholder="Add a note"></textarea>`;
    d.querySelector('.h span').textContent = 'Page ' + a.r[0][0];
    d.querySelector('q').textContent = a.t;
    const ta = d.querySelector('textarea'); ta.value = a.n || '';
    ta.oninput = () => { a.n = ta.value; saveAnnots(t); redrawPages(t, pagesOf(a)); };
    d.querySelector('q').onclick = () => goAnn(t, a);
    d.querySelector('.del').onclick = () => delAnn(t, a);
    list.append(d);
  }
  host.replaceChildren(top, list);
}
function goAnn(t, a) {
  const [p, , y] = a.r[0];
  t.viewer.currentPageNumber = p;
  requestAnimationFrame(() => {
    const pv = t.viewer.getPageView(p - 1);
    if (t.st.layout === 'scroll' && pv?.div) t.vc.scrollTop = pv.div.offsetTop + y * pv.div.clientHeight - t.vc.clientHeight * 0.3;
    setTimeout(() => { for (const el of t.vc.querySelectorAll(`.hl[data-id="${a.id}"]`)) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); } }, 250);
  });
}
function copyNotes() {
  if (!cur) { toast('Open a PDF first.'); return; }
  if (!cur.annots.length) { toast('This PDF has no highlights yet.'); return; }
  const lines = [`# ${cur.name}`, ''];
  for (const a of sortedAnns(cur)) {
    lines.push(`- Page ${a.r[0][0]}: "${a.t}"`);
    if (a.n) lines.push(`  Note: ${a.n.replace(/\n/g, '\n  ')}`);
  }
  navigator.clipboard?.writeText(lines.join('\n')).then(() => toast('Notes copied.'), () => toast('Copying was blocked here. Select the notes in the side panel instead.'));
}
function togglePen() { prefs.penOn = !prefs.penOn; savePrefs(); syncUI(); toast(prefs.penOn ? 'Highlighter on. Select text to highlight it.' : 'Highlighter off.'); }

/* selection toolbar */
function onSelectEnd() {
  setTimeout(() => {
    const sel = selectionInCur();
    if (!sel || body.classList.contains('pres')) { $('#selbar').hidden = true; return; }
    if (prefs.penOn) { addHighlight(prefs.pen); return; }
    const rs = sel.getRangeAt(0).getClientRects();
    const r = rs[rs.length - 1] || sel.getRangeAt(0).getBoundingClientRect();
    const bar = $('#selbar'); bar.hidden = false;
    place(bar, r.right - bar.offsetWidth / 2, r.bottom + 10);
  }, 0);
}
$('#selbar').addEventListener('mousedown', e => e.preventDefault());
$('#selbar').addEventListener('click', e => {
  const s = e.target.closest('.sw');
  if (s) { prefs.pen = s.dataset.c; savePrefs(); syncUI(); addHighlight(s.dataset.c); }
});
$('#s-note').onclick = () => addHighlight(prefs.pen, true);
$('#s-copy').onclick = () => {
  const sel = selectionInCur(); if (!sel) return;
  const txt = sel.toString();
  navigator.clipboard?.writeText(txt).then(() => toast('Copied.'), () => { try { document.execCommand('copy'); toast('Copied.'); } catch (e) {} });
  $('#selbar').hidden = true;
};
stage.addEventListener('mouseup', onSelectEnd);
document.addEventListener('keyup', e => { if (e.shiftKey && /Arrow|Home|End/.test(e.key)) onSelectEnd(); });

/* click on a highlight opens its note */
stage.addEventListener('click', e => {
  if (!cur || body.classList.contains('pres')) return;
  const sel = getSelection();
  if (sel && !sel.isCollapsed) return;
  if (e.target.closest('a, .annotationLayer section, #findbar, #status')) return;
  const pg = e.target.closest('.page'); if (!pg) return;
  const b = pg.getBoundingClientRect(), p = +pg.dataset.pageNumber;
  const fx = (e.clientX - b.left) / b.width, fy = (e.clientY - b.top) / b.height;
  for (let i = cur.annots.length - 1; i >= 0; i--) {
    const a = cur.annots[i];
    if (a.r.some(r => r[0] === p && fx >= r[1] - 0.003 && fx <= r[1] + r[3] + 0.003 && fy >= r[2] - 0.003 && fy <= r[2] + r[4] + 0.003)) { openAnn(a, e.clientX, e.clientY + 14); return; }
  }
});

/* ---------- search ---------- */
let findTimer = 0;
function openFind() {
  if (!cur) return;
  const fb = $('#findbar'); fb.hidden = false;
  const sel = selectionInCur(); const i = $('#findin');
  if (sel) { i.value = sel.toString().trim().slice(0, 200); runFind(''); }
  i.focus(); i.select();
}
function runFind(type, prev) {
  const q = $('#findin').value;
  if (!cur) return;
  if (!q) { cur.bus.dispatch('findbarclose', {source: null}); $('#findcount').textContent = ''; return; }
  cur.bus.dispatch('find', {source: null, type, query: q, caseSensitive: $('#findcase').checked, entireWord: false, highlightAll: true, findPrevious: !!prev, matchDiacritics: false});
}
function closeFind() {
  $('#findbar').hidden = true;
  for (const t of tabs) t.bus.dispatch('findbarclose', {source: null});
  $('#findcount').textContent = '';
  cur?.vc.focus({preventScroll: true});
}
function findCount(mc, state) {
  const el = $('#findcount');
  if (!$('#findin').value) { el.textContent = ''; return; }
  if (state === 1) { el.textContent = 'No matches'; return; }
  if (mc && mc.total) el.textContent = `${mc.current || 0} of ${mc.total}${mc.total >= 1000 ? '+' : ''}`;
  else if (state === 3) el.textContent = 'Searching';
}
$('#findin').addEventListener('input', () => { clearTimeout(findTimer); findTimer = setTimeout(() => runFind(''), 180); });
$('#findin').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); runFind('again', e.shiftKey); }
  else if (e.key === 'Escape') { e.preventDefault(); closeFind(); }
});
$('#findcase').onchange = () => runFind('casesensitivitychange');
$('#b-fnext').onclick = () => runFind('again', false);
$('#b-fprev').onclick = () => runFind('again', true);
$('#b-fclose').onclick = closeFind;

/* ---------- focus mode, hidden bars, full screen ---------- */
let idleTimer = 0, fsMine = false;
function canFS() { return !!document.documentElement.requestFullscreen; }
function goFS() {
  if (document.fullscreenElement || !canFS()) return;
  document.documentElement.requestFullscreen().then(() => { fsMine = true; }, () => {});
}
function leaveFS() { if (document.fullscreenElement && fsMine) document.exitFullscreen().catch(() => {}); }
function toggleFocus() { body.classList.contains('focus') ? exitFocus() : enterFocus(); }
function enterFocus() {
  body.classList.add('focus');
  $('#b-focus use').setAttribute('href', '#i-unfull');
  goFS(); bump();
  toast('Focus mode. Move the mouse to see the controls, press F or Esc to leave.', 2600);
}
function exitFocus() {
  body.classList.remove('focus', 'idle');
  $('#b-focus use').setAttribute('href', '#i-full');
  if (!body.classList.contains('pres')) leaveFS();
}
function busyChrome() {
  return !$('#menu').hidden || !$('#annpop').hidden || $('#top').matches(':hover') || $('#side').matches(':hover') ||
    (document.activeElement && document.activeElement.closest?.('#top, #findbar, #side'));
}
function bump() {
  body.classList.remove('idle');
  clearTimeout(idleTimer);
  if (body.classList.contains('focus')) idleTimer = setTimeout(function hide() {
    if (busyChrome()) { idleTimer = setTimeout(hide, 900); return; }
    body.classList.add('idle');
  }, 1800);
}
function toggleBars() {
  prefs.nobar = !prefs.nobar; savePrefs();
  body.classList.toggle('nobar', prefs.nobar);
  body.classList.remove('peek');
  syncUI();
  if (prefs.nobar) toast('Top bars hidden. Point at the top edge or press B to bring them back.', 3400);
}
let peekTimer = 0;
$('#edge').addEventListener('mouseenter', () => { clearTimeout(peekTimer); body.classList.add('peek'); });
$('#top').addEventListener('mouseenter', () => clearTimeout(peekTimer));
$('#top').addEventListener('mouseleave', () => {
  clearTimeout(peekTimer);
  peekTimer = setTimeout(function again() {
    if (!body.classList.contains('peek')) return;
    const inside = $('#top').matches(':hover') || !$('#menu').hidden || document.activeElement?.closest?.('#top');
    if (inside) { peekTimer = setTimeout(again, 700); return; }
    body.classList.remove('peek');
  }, 600);
});
document.addEventListener('fullscreenchange', () => {
  if (document.fullscreenElement) return;
  fsMine = false;
  if (body.classList.contains('pres')) exitPres();
  if (body.classList.contains('focus')) exitFocus();
});

/* ---------- presentation mode ---------- */
let laserTimer = 0, flipAt = 0;
function enterPres() {
  const t = cur; if (!t?.ready) return;
  hidePops(); if (!$('#findbar').hidden) closeFind();
  t.pres = {layout: t.st.layout, cover: t.st.cover};
  t.st.layout = 'single'; applyLayout(t);
  body.classList.add('pres');
  goFS();
  t.viewer.currentScaleValue = 'page-fit';
  t.viewer.currentPageNumber = t.page;
  setTimeout(() => refit(t), 250);
  toast('Presentation mode. Click or → for next, right-click or ← for previous, Esc to leave.', 3000);
}
function exitPres() {
  const t = cur;
  body.classList.remove('pres');
  $('#laser').classList.remove('show');
  if (t?.pres) {
    t.st.layout = t.pres.layout; t.st.cover = t.pres.cover; t.pres = null;
    applyLayout(t);
    t.viewer.currentScaleValue = String(t.st.scale || defScale(t.st.layout));
    t.viewer.currentPageNumber = t.page;
  } else for (const x of tabs) if (x.pres) { x.st.layout = x.pres.layout; x.pres = null; applyLayout(x); }
  if (!body.classList.contains('focus')) leaveFS();
  syncUI();
}
stage.addEventListener('pointerdown', e => {
  if (!body.classList.contains('pres') || e.button !== 0) return;
  e.preventDefault(); nextPage();
});
stage.addEventListener('contextmenu', e => { if (body.classList.contains('pres')) { e.preventDefault(); prevPage(); } });
document.addEventListener('mousemove', e => {
  bump();
  if (body.classList.contains('pres')) {
    const l = $('#laser'); l.style.transform = `translate(${e.clientX}px, ${e.clientY}px)`; l.classList.add('show');
    clearTimeout(laserTimer); laserTimer = setTimeout(() => l.classList.remove('show'), 2500);
  } else if (cur && !body.classList.contains('focus') && e.target.closest?.('#stage')) {
    const st = $('#status'); if (st.style.opacity === '0') pokeStatus();
  }
}, {passive: true});

/* wheel: Ctrl+wheel zooms; in page layouts and presentations, wheeling past the edge turns the page */
let wheelZoomAt = 0;
stage.addEventListener('wheel', e => {
  if (!cur?.ready) return;
  if (e.ctrlKey || e.metaKey) {
    e.preventDefault();
    const now = Date.now(); if (now - wheelZoomAt < 40) return; wheelZoomAt = now;
    zoom(e.deltaY < 0 ? 1 : -1, e.deltaY < 0 ? 1.1 : 0.9);
    return;
  }
  const pres = body.classList.contains('pres');
  if (cur.st.layout === 'scroll' && !pres) return;
  const vc = cur.vc, now = Date.now();
  if (now - flipAt < 450 || Math.abs(e.deltaY) < 4) return;
  const atBottom = vc.scrollTop + vc.clientHeight >= vc.scrollHeight - 2, atTop = vc.scrollTop <= 1;
  if (e.deltaY > 0 && (atBottom || pres)) { flipAt = now; if (cur.viewer.nextPage()) requestAnimationFrame(() => { vc.scrollTop = 0; }); }
  else if (e.deltaY < 0 && (atTop || pres)) { flipAt = now; if (cur.viewer.previousPage() && !pres) requestAnimationFrame(() => { vc.scrollTop = vc.scrollHeight; }); }
}, {passive: false});

/* ---------- keyboard ---------- */
const KEYS = [
  ['Moving around'],
  ['Next or previous page', '→', '←'],
  ['Scroll down or up', '↓', '↑'],
  ['Next or previous screen', 'Space', 'Page Down'],
  ['First or last page', 'Home', 'End'],
  ['Go to a page', 'G'],
  ['Views'],
  ['Focus mode, full screen', 'F'],
  ['Hide or show the top bars', 'B'],
  ['Presentation mode', 'P'],
  ['Side panel', 'S'],
  ['Change layout', 'L'],
  ['Change reading theme', 'T'],
  ['Zoom in or out', '+', '−'],
  ['Fit width or fit page', '0', '9'],
  ['Zoom with the mouse', 'Ctrl', 'wheel'],
  ['Tabs and files'],
  ['Open PDF', 'O'],
  ['Next or previous tab', ']', '['],
  ['Next tab (in the app)', 'Ctrl', 'Tab'],
  ['Close tab (in the app)', 'Ctrl', 'W'],
  ['Jump to tab 1 to 9', 'Alt', '1–9'],
  ['Search and notes'],
  ['Search', 'Ctrl', 'F'],
  ['Next or previous match', 'Enter', 'Shift+Enter'],
  ['Highlight selected text', 'H'],
  ['Highlight with a note', 'N'],
  ['Close menus, leave modes', 'Esc'],
  ['These shortcuts', '?']
];
function showHelp() {
  $('#keys').innerHTML = KEYS.map(k => k.length === 1 ? `<div class="kh">${k[0]}</div>` : `<div><span>${k[0]}</span><span>${k.slice(1).map(x => `<kbd>${x}</kbd>`).join('')}</span></div>`).join('');
  $('#help').hidden = false;
  $('#help [data-close]').focus();
}
$('#help').addEventListener('click', e => { if (e.target === $('#help') || e.target.closest('[data-close]')) $('#help').hidden = true; });

document.addEventListener('keydown', e => {
  const k = e.key, mod = e.ctrlKey || e.metaKey;
  const typing = e.target.closest?.('input, textarea, select, [contenteditable]');
  if (k === 'Escape') {
    if (!$('#help').hidden) { $('#help').hidden = true; return; }
    if (!$('#pwd').hidden) return;
    if (!$('#menu').hidden || !$('#selbar').hidden || !$('#annpop').hidden) { hidePops(); return; }
    if (!$('#findbar').hidden) { closeFind(); return; }
    if (body.classList.contains('pres')) { exitPres(); return; }
    if (body.classList.contains('focus')) { exitFocus(); return; }
    if (body.classList.contains('peek')) { body.classList.remove('peek'); return; }
    return;
  }
  if (mod && k.toLowerCase() === 'f') { e.preventDefault(); openFind(); return; }
  if (window.folioDesktop && mod && k.toLowerCase() === 'w') { e.preventDefault(); if (cur) closeTab(cur); return; }
  if (window.folioDesktop && k === 'F11') { e.preventDefault(); toggleFocus(); return; }
  if (e.ctrlKey && k === 'Tab') { e.preventDefault(); cycleTab(e.shiftKey ? -1 : 1); return; }
  if (mod && k.toLowerCase() === 'o') { e.preventDefault(); pick(); return; }
  if (mod && (k === '=' || k === '+')) { e.preventDefault(); zoom(1); return; }
  if (mod && k === '-') { e.preventDefault(); zoom(-1); return; }
  if (e.altKey && /^[1-9]$/.test(k)) { const t = tabs[+k - 1]; if (t) { e.preventDefault(); activate(t); } return; }
  if (typing || mod || e.altKey) return;
  if ((k === ' ' || k === 'Enter') && e.target.closest?.('button, a, [role=tab]')) return;
  if (!$('#help').hidden || !$('#pwd').hidden) return;
  const scroll = cur && cur.st.layout === 'scroll' && !body.classList.contains('pres');
  const vc = cur?.vc;
  const fits = vc && vc.scrollHeight <= vc.clientHeight + 2;
  let done = true;
  switch (k) {
    case 'ArrowRight': nextPage(); break;
    case 'ArrowLeft': prevPage(); break;
    case 'ArrowDown': if (!vc) break; if (scroll || !fits) vc.scrollBy({top: 70}); else nextPage(); break;
    case 'ArrowUp': if (!vc) break; if (scroll || !fits) vc.scrollBy({top: -70}); else prevPage(); break;
    case 'PageDown': case ' ':
      if (!vc) break;
      if (e.shiftKey && k === ' ') { scroll ? vc.scrollBy({top: -vc.clientHeight * 0.9}) : prevPage(); break; }
      if (scroll) vc.scrollBy({top: vc.clientHeight * 0.9}); else nextPage(); break;
    case 'PageUp': if (!vc) break; if (scroll) vc.scrollBy({top: -vc.clientHeight * 0.9}); else prevPage(); break;
    case 'Home': goPage(1); break;
    case 'End': if (cur) goPage(cur.pages); break;
    case 'f': case 'F': toggleFocus(); break;
    case 'b': case 'B': toggleBars(); break;
    case 'p': case 'P': body.classList.contains('pres') ? exitPres() : enterPres(); break;
    case 's': case 'S': toggleSide(); break;
    case 'l': case 'L': if (cur) setLayout(cycle(LAYOUTS, cur.st.layout)); break;
    case 't': case 'T': if (cur) { setTheme(cycle(THEMES, cur.st.theme)); toast('Theme: ' + THEMES.find(x => x[0] === cur.st.theme)[1], 1400); } break;
    case 'h': case 'H': if (selectionInCur()) addHighlight(prefs.pen); else togglePen(); break;
    case 'n': case 'N': if (selectionInCur()) addHighlight(prefs.pen, true); else done = false; break;
    case 'o': case 'O': pick(); break;
    case 'g': case 'G': if (cur) { if (body.classList.contains('nobar')) body.classList.add('peek'); $('#pagein').focus(); $('#pagein').select(); } break;
    case '/': openFind(); break;
    case '+': case '=': zoom(1); break;
    case '-': case '_': zoom(-1); break;
    case '0': setScale('page-width'); break;
    case '9': setScale('page-fit'); break;
    case ']': cycleTab(1); break;
    case '[': cycleTab(-1); break;
    case '?': showHelp(); break;
    default: done = false;
  }
  if (done) e.preventDefault();
});

/* ---------- toolbar wiring ---------- */
$('#b-side').onclick = toggleSide;
$('#b-new').onclick = pick;
$('#b-open').onclick = pick;
$('#b-help').onclick = showHelp;
$('#b-prev').onclick = prevPage;
$('#b-next').onclick = nextPage;
$('#b-zin').onclick = () => zoom(1);
$('#b-zout').onclick = () => zoom(-1);
$('#zoomsel').onchange = e => { if (e.target.value !== 'custom') setScale(e.target.value); };
$('#b-layout').onclick = layoutMenu;
$('#b-theme').onclick = themeMenu;
$('#b-pen').onclick = penMenu;
$('#b-find').onclick = () => $('#findbar').hidden ? openFind() : closeFind();
$('#b-present').onclick = enterPres;
$('#b-focus').onclick = toggleFocus;
$('#b-bars').onclick = toggleBars;
$('#b-more').onclick = moreMenu;
for (const b of $$('.seg button')) b.onclick = () => setPanel(b.dataset.panel);
$('#pagein').addEventListener('keydown', e => {
  if (e.key === 'Enter') { e.preventDefault(); goPage(parseInt(e.target.value, 10) || 1); e.target.blur(); cur?.vc.focus({preventScroll: true}); }
});
$('#pagein').addEventListener('blur', syncPage);
document.addEventListener('pointerdown', e => {
  if (!$('#menu').hidden && !e.target.closest('#menu') && !e.target.closest('[aria-expanded=true]')) hideMenu();
  if (!$('#annpop').hidden && !e.target.closest('#annpop') && !e.target.closest('.page')) closeAnn();
  if (!$('#selbar').hidden && !e.target.closest('#selbar')) setTimeout(() => { if (!selectionInCur()) $('#selbar').hidden = true; }, 0);
}, true);

/* ---------- opening files ---------- */
function pick() { $('#file').value = ''; $('#file').click(); }
async function openFiles(list) {
  const files = [...list];
  const pdfs = files.filter(f => /pdf$/i.test(f.type) || /\.pdf$/i.test(f.name));
  if (files.length && !pdfs.length) { toast('Only PDF files can be opened here.'); return; }
  for (const f of pdfs) await openBlob(f, f.name);
}
$('#file').onchange = e => openFiles(e.target.files);
let dragDepth = 0;
const hasFiles = e => [...(e.dataTransfer?.types || [])].includes('Files');
addEventListener('dragenter', e => { if (!hasFiles(e)) return; e.preventDefault(); dragDepth++; $('#dropov').hidden = false; });
addEventListener('dragover', e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
addEventListener('dragleave', e => { if (!hasFiles(e)) return; if (--dragDepth <= 0) { dragDepth = 0; $('#dropov').hidden = true; } });
addEventListener('drop', e => {
  if (!hasFiles(e)) return;
  e.preventDefault(); dragDepth = 0; $('#dropov').hidden = true;
  openFiles(e.dataTransfer.files);
});

/* ---------- start page with recent files ---------- */
async function renderHome() {
  const metas = (await DB.all('meta')).filter(([k]) => !String(k).startsWith('__')).sort((a, b) => (b[1].opened || 0) - (a[1].opened || 0)).slice(0, 24);
  const have = new Set(await DB.keys('files'));
  const wrap = $('#recentwrap'), box = $('#recent');
  wrap.hidden = !metas.length;
  box.replaceChildren();
  for (const [k, m] of metas) {
    const c = document.createElement('div'); c.className = 'rc' + (have.has(k) ? '' : ' gone');
    c.innerHTML = '<button class="open"><div class="cv"></div></button><div class="nm"></div><div class="mt"></div><div class="pb"><i></i></div><button class="rm" aria-label="Remove from recent"><svg><use href="#i-x"/></svg></button>';
    const cv = c.querySelector('.cv');
    if (m.thumb && /^data:image\/jpeg;base64,/.test(m.thumb)) { const img = new Image(); img.src = m.thumb; img.alt = ''; cv.append(img); } else cv.textContent = 'PDF';
    c.querySelector('.nm').textContent = m.name || 'Untitled'; c.title = m.name || '';
    const pct = m.pages ? Math.round((m.page || 1) / m.pages * 100) : 0;
    c.querySelector('.mt').textContent = have.has(k) ? `Page ${m.page || 1} of ${m.pages || '?'} · ${m.size ? fmtSize(m.size) : ''}` : 'Not stored here. Open the file again to continue.';
    c.querySelector('.pb i').style.width = pct + '%';
    c.querySelector('.open').onclick = async () => {
      const blob = await DB.get('files', k);
      if (blob) openBlob(blob, m.name || 'document.pdf'); else pick();
    };
    c.querySelector('.rm').onclick = async () => { await DB.del('files', k); await DB.del('meta', k); renderHome(); };
    box.append(c);
  }
}
$('#b-clear').onclick = async () => {
  for (const k of await DB.keys('meta')) if (!String(k).startsWith('__') && !tabs.some(t => t.key === k)) { await DB.del('meta', k); await DB.del('files', k); }
  renderHome(); toast('Recent list cleared.');
};

/* ---------- install as a Windows or Mac app ---------- */
function drawIcon() {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const x = c.getContext('2d');
  const rr = (X, Y, W, H, R) => { x.beginPath(); x.moveTo(X + R, Y); x.arcTo(X + W, Y, X + W, Y + H, R); x.arcTo(X + W, Y + H, X, Y + H, R); x.arcTo(X, Y + H, X, Y, R); x.arcTo(X, Y, X + W, Y, R); x.closePath(); };
  x.fillStyle = '#ff5b35'; rr(8, 8, 240, 240, 52); x.fill();
  x.fillStyle = 'rgba(0,0,0,.18)'; rr(70, 50, 126, 166, 12); x.fill();
  x.fillStyle = '#ffffff'; rr(62, 40, 126, 166, 12); x.fill();
  x.fillStyle = '#ffd84d'; rr(80, 76, 72, 18, 4); x.fill();
  x.strokeStyle = '#c9c3cf'; x.lineWidth = 9; x.lineCap = 'round';
  for (const [y, w] of [[85, 88], [114, 74], [140, 88], [166, 56]]) { x.beginPath(); x.moveTo(84, y); x.lineTo(84 + w, y); x.stroke(); }
  return c.toDataURL('image/png');
}
(async () => {
  try {
    if (!window.claude?.use) return;
    const d = await window.claude.use('desktop');
    if (!d) return;
    if (d.app?.dock) { d.app.dock.setIcon(drawIcon()).catch(() => {}); return; }
    install = d.install;
    const b = $('#b-install');
    const show = s => {
      if (s === 'available') { b.hidden = false; b.querySelector('span').textContent = 'Install app'; }
      else if (s === 'installed' && install.open) { b.hidden = false; b.querySelector('span').textContent = 'Open app'; }
      else b.hidden = true;
    };
    show(await install.state());
    b.onclick = async () => {
      const open = b.querySelector('span').textContent === 'Open app';
      const r = await (open ? install.open() : install.request()).catch(() => 'failed');
      if (r === 'installed') show('installed');
      else if (r === 'failed') toast('Installing did not work here. Use Install as app in the Claude desktop app.');
    };
  } catch (e) {}
})();

/* ---------- start ---------- */
(async () => {
  const saved = await DB.get('meta', '__prefs');
  if (saved) Object.assign(prefs, saved);
  if (!COLORS.includes(prefs.pen)) prefs.pen = 'yellow';
  body.classList.toggle('side', prefs.side);
  body.classList.toggle('nobar', prefs.nobar);
  setUI(prefs.theme || sysTheme());
  activate(null);
  if (!P || !V) { toast('The PDF engine did not load. Check your connection and reload.', 8000); return; }
  const keys = [...(prefs.session || [])], want = prefs.active;
  for (const k of keys) {
    const blob = await DB.get('files', k); const m = await DB.get('meta', k);
    if (blob && m) await openBlob(blob, m.name || 'document.pdf', {activate: true});
  }
  const t = tabs.find(x => x.key === want);
  if (t) activate(t);
  const dk = window.folioDesktop;
  if (dk) {
    dk.onOpen(async f => {
      try {
        const r = await fetch(f.url);
        if (!r.ok) throw new Error(r.status);
        openBlob(await r.blob(), f.name);
      } catch (e) { toast(`Couldn't read ${f.name}.`); }
    });
    dk.onError(m => toast(m));
    dk.ready();
  }
})();
}
