'use strict';
// tithe - invoices, expenses, tax estimate. everything lives in indexeddb on the phone

// rates - england/wales/ni, 2026/27. check these every april
const R = {
  pa: 12570, taperFrom: 100000, basicBand: 37700, addFrom: 125140,
  basic: 0.20, higher: 0.40, add: 0.45,
  c4Lo: 12570, c4Hi: 50270, c4Main: 0.06, c4Top: 0.02,
  tradingAllowance: 1000,
  mile1: 0.45, mile2: 0.25, mileCap: 10000,
  vatThreshold: 90000
};

// sa = the box it lands in on the self assessment form
const CATS = [
  { id: 'travel', name: 'Travel & accommodation', sa: 'Car, van and travel expenses' },
  { id: 'mileage', name: 'Mileage', sa: 'Car, van and travel expenses' },
  { id: 'equipment', name: 'Equipment & tools', sa: 'Other allowable business expenses' },
  { id: 'stock', name: 'Materials & consumables', sa: 'Cost of goods bought for resale or goods used' },
  { id: 'office', name: 'Phone, internet & software', sa: 'Phone, fax, stationery and other office costs' },
  { id: 'stationery', name: 'Stationery & postage', sa: 'Phone, fax, stationery and other office costs' },
  { id: 'advertising', name: 'Advertising & website', sa: 'Advertising and business entertainment costs' },
  { id: 'bank', name: 'Bank & card fees', sa: 'Bank, credit card and other financial charges' },
  { id: 'accountancy', name: 'Accountancy & legal', sa: 'Accountancy, legal and other professional fees' },
  { id: 'insurance', name: 'Insurance', sa: 'Other allowable business expenses' },
  { id: 'training', name: 'Training & courses', sa: 'Other allowable business expenses' },
  { id: 'clothing', name: 'Workwear & PPE', sa: 'Other allowable business expenses' },
  { id: 'home', name: 'Working from home', sa: 'Rent, rates, power and insurance costs' },
  { id: 'subcon', name: 'Subcontractors', sa: 'Wages, salaries and other staff costs' },
  { id: 'other', name: 'Other', sa: 'Other allowable business expenses' }
];
const cat = id => CATS.find(c => c.id === id) || CATS[CATS.length - 1];

const JSPDF_URL = 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js';
const TESS_URL = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';

const DEFAULTS = {
  name: '', business: '', address: '', email: '', phone: '',
  bankName: '', accName: '', sortCode: '', accNo: '',
  prefix: 'INV-', nextNum: 1, terms: 30, footer: 'Thank you for your business.',
  otherIncome: 0, basis: 'cash',
  vatReg: false, vatRate: 20, vatNo: '',
  scriptUrl: '', scriptToken: '', bccSelf: true,
  workCal: true, workCalName: 'Work', dayRate: '', scanMail: true, sync: false,
  dayHours: 10, otMode: 'x1.5', otRate: '', halfRate: '', homeAddr: '', pencilDays: 5,
  overdueEmail: true, lateFee: true, quotePrefix: 'Q-', nextQuote: 1, quoteValid: 14,
  chaseBody: "Hi {client},\n\nJust a friendly reminder that invoice {number} for {total} was due on {due} and is now {days} days overdue. I've attached it again for convenience.\n\nCould you let me know when it'll be paid?\n\nThanks,\n{name}",
  pencilBody: "Hi {name},\n\nJust checking in on {date}. Is that still going ahead? Happy to keep it pencilled, just let me know either way.\n\nThanks,\n{me}",
  quoteBody: "Hi {name},\n\nThanks for getting in touch. I've attached a quote for the work {date}. Let me know if you'd like to go ahead and I'll pencil it in.\n\nThanks,\n{me}",
  replyYes: "Hi {name},\n\nYes, I'm free {date}. Pencil me in and send over the details when you have them.\n\nThanks,\n{me}",
  replyNo: "Hi {name},\n\nThanks for thinking of me. Unfortunately I'm already booked {date}, but please keep me in mind for the next one.\n\nThanks,\n{me}",
  artEmail: '', artBrand: 'Ritual Syntax', artTagline: 'Generative · Digital · Abstract art', artWebsite: 'ritualsyntax.github.io',
  artSign: 'Ritual Syntax', artDeposit: 50, artFooter: 'Thank you for the commission.',
  artLicence: 'Non-exclusive use for {use}. Copyright stays with {brand}. Any other use needs a new licence.',
  artReplyYes: "Hi {name},\n\nThanks for getting in touch, I'd love to work on this. I'll put a price together and send it over shortly.\n\nThanks,\n{me}",
  artReplyNo: "Hi {name},\n\nThanks for thinking of me. Unfortunately I can't take this one on right now, but please keep me in mind in future.\n\nThanks,\n{me}",
  artQuoteBody: "Hi {name},\n\nThanks for the details. I've attached a quote for the commission. It's a {deposit}% deposit to start and the rest on delivery. Let me know if you'd like to go ahead.\n\nThanks,\n{me}",
  subject: 'Invoice {number} from {business}',
  body: 'Hi {client},\n\nPlease find attached invoice {number} for {total}, due by {due}.\n\nThanks,\n{name}'
};

const S = { settings: { ...DEFAULTS }, del: {}, clients: [], invoices: [], expenses: [], jobs: [], enq: { at: 0, list: [], seen: {} }, pay: { at: 0, list: [], remit: [], seen: {} } };

// ---------- helpers ----------
const $ = (s, el = document) => el.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const r2 = n => Math.round((+n || 0) * 100) / 100;
const sum = a => a.reduce((x, y) => x + (+y || 0), 0);
const GBP = new Intl.NumberFormat('en-GB', { style: 'currency', currency: 'GBP' });
const money = n => GBP.format(+n || 0);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => iso(new Date());
const addDays = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return iso(d); };
const fmtDate = s => s ? new Date(s + 'T12:00').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const taxYearOf = s => { const [y, m, d] = s.split('-').map(Number); return (m < 4 || (m === 4 && d < 6)) ? y - 1 : y; };
const tyRange = y => [`${y}-04-06`, `${y + 1}-04-05`];
const tyLabel = y => `${y}/${String(y + 1).slice(2)}`;
const clientById = id => S.clients.find(c => c.id === id);
const emailOk = s => /^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(s.trim());

// art vs tech. anything without a kind is tech
const isArt = x => !!x && x.kind === 'art';
const kindTag = x => isArt(x) ? '<span class="tag art">Art</span>' : '<span class="tag tech">Tech</span>';
// gmail ignores dots and +tags
function gkey(a) {
  const m = String(a || '').toLowerCase().match(/[^\s<>"',;]+@[^\s<>"',;]+/);
  if (!m) return '';
  let [u, d] = m[0].split('@');
  u = u.split('+')[0];
  if (/^(gmail|googlemail)\.com$/.test(d)) { u = u.replace(/\./g, ''); d = 'gmail.com'; }
  return u + '@' + d;
}
const artAddrs = () => String(S.settings.artEmail || '').split(/[\s,;]+/).map(gkey).filter(Boolean);
const artOn = () => !!artAddrs().length || S.jobs.some(isArt) || S.invoices.some(isArt);
// who it goes out as
function sender(x) {
  const st = S.settings;
  if (isArt(x) && st.artEmail) { const a = st.artEmail.split(/[\s,;]+/)[0]; return { from: a, fromName: st.artBrand || st.business || st.name, replyTo: a }; }
  return { from: '', fromName: st.business || st.name, replyTo: st.email || '' };
}
const signOff = x => isArt(x) ? (S.settings.artSign || S.settings.artBrand || '') : (S.settings.name || S.settings.business || '').split(' ')[0] || '';
let kindF = 'all';
const kindOk = x => kindF === 'all' || (kindF === 'art') === isArt(x);
const kindChips = () => artOn() ? `<div class="chips" style="margin-top:8px">${[['all', 'All'], ['tech', 'Technical'], ['art', 'Art']].map(([k, l]) =>
  `<button class="chip ${kindF === k ? 'on' : ''}" data-act="kindF" data-f="${k}">${l}</button>`).join('')}</div>` : '';

function loadScript(src) {
  loadScript.p = loadScript.p || {};
  return loadScript.p[src] = loadScript.p[src] || new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res;
    s.onerror = () => { delete loadScript.p[src]; rej(new Error('Could not load ' + src.split('/').pop())); };
    document.head.appendChild(s);
  });
}

// script sent it but not from the art address
const warnLater = r => { if (r && r.warn) setTimeout(() => toast(r.warn, 8000), 2600); };
function toast(msg, ms = 2400) {
  const t = $('#toast');
  t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('on'), ms);
}

function busy(btn, label) {
  if (!btn) return;
  if (label) { btn.dataset.was = btn.textContent; btn.textContent = label; btn.disabled = true; }
  else { btn.textContent = btn.dataset.was || btn.textContent; btn.disabled = false; }
}

function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

// 9x9 pixel icons
const PX = {
  home: ['....#....', '...#.#...', '..#...#..', '.#.....#.', '#########', '.#.....#.', '.#.###.#.', '.#.#.#.#.', '.###.###.'],
  invoices: ['.######..', '.#....##.', '.#.....#.', '.#.###.#.', '.#.....#.', '.#.###.#.', '.#.....#.', '.#.##..#.', '.#######.'],
  clients: ['...###...', '..#...#..', '..#...#..', '...###...', '.........', '..#####..', '.#.....#.', '#.......#', '#########'],
  expenses: ['.#######.', '.#.....#.', '.#.##..#.', '.#.....#.', '.#.###.#.', '.#.....#.', '.#..##.#.', '.#.#.#.#.', '.##.#.##.'],
  work: ['.#.....#.', '#########', '#.......#', '#.#.#.#.#', '#.......#', '#.#.###.#', '#...###.#', '#.......#', '#########'],
  tax: ['..#####..', '.#.....#.', '#...##..#', '#..#....#', '#.####..#', '#..#....#', '#.#####.#', '.#.....#.', '..#####..'],
  gear: ['...#.#...', '.#.###.#.', '..#####..', '.###.###.', '..##.##..', '.###.###.', '..#####..', '.#.###.#.', '...#.#...']
};
const pix = n => `<svg class="px" viewBox="0 0 9 9" shape-rendering="crispEdges">${PX[n].map((row, y) =>
  [...row].map((c, x) => c === '#' ? `<rect x="${x}" y="${y}" width="1" height="1" fill="currentColor"/>` : '').join('')).join('')}</svg>`;

// ---------- db ----------
const db = {
  open() {
    return this.p = this.p || new Promise((res, rej) => {
      const r = indexedDB.open('tithe', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('kv'); r.result.createObjectStore('receipts'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
  },
  async req(store, mode, fn) {
    const d = await this.open();
    return new Promise((res, rej) => {
      const t = d.transaction(store, mode), q = fn(t.objectStore(store));
      t.oncomplete = () => res(q && q.result);
      t.onerror = () => rej(t.error);
    });
  },
  get: (s, k) => db.req(s, 'readonly', o => o.get(k)),
  put: (s, k, v) => db.req(s, 'readwrite', o => o.put(v, k)),
  del: (s, k) => db.req(s, 'readwrite', o => o.delete(k)),
  keys: s => db.req(s, 'readonly', o => o.getAllKeys()),
  clear: s => db.req(s, 'readwrite', o => o.clear())
};
const put = k => db.put('kv', k, S[k]).catch(e => toast('Save failed: ' + e.message, 5000));
const save = k => { if (SYNCED.includes(k) || k === 'settings') stamp(k); syncSoon(); return put(k); };

// ---------- sync between devices (script + drive) ----------
// every record gets _t when it changes, deletes go in S.del, settings get a time per key
const SYNCED = ['clients', 'invoices', 'expenses', 'jobs'];
const sigs = {};
let syncGen = 0;
const sig = r => { const { _t, ...x } = r; return JSON.stringify(x); };
function snapSigs(k) {
  if (k === 'settings') { const m = {}; for (const [key, v] of Object.entries(S.settings)) if (key !== '_ts') m[key] = JSON.stringify(v); sigs.settings = m; return; }
  sigs[k] = Object.fromEntries(S[k].map(r => [r.id, sig(r)]));
}
function stamp(k) {
  const now = Date.now(), prev = sigs[k] || {};
  let hit = false;
  if (k === 'settings') {
    const ts = S.settings._ts = S.settings._ts || {};
    for (const [key, v] of Object.entries(S.settings)) if (key !== '_ts' && key !== 'lastSync' && prev[key] !== JSON.stringify(v)) { ts[key] = now; hit = true; }
  } else {
    const seen = new Set();
    S[k].forEach(r => { seen.add(r.id); if (prev[r.id] !== sig(r)) { r._t = now; hit = true; } });
    for (const id of Object.keys(prev)) if (!seen.has(id)) { S.del[id] = now; hit = true; }
    if (hit) put('del');
  }
  snapSigs(k);
  if (hit) syncGen++;
}
const syncOn = () => S.settings.sync && S.settings.scriptUrl && S.settings.scriptToken;
function syncSoon() { if (!syncOn()) return; clearTimeout(syncSoon.t); syncSoon.t = setTimeout(syncNow, 4000); }
let syncing = false, syncAgain = false;
async function syncNow(loud) {
  if (!syncOn()) { if (loud) toast('Turn on sync and set up the Google script first'); return; }
  if (!navigator.onLine) { if (loud) toast("You're offline. It'll sync when you're back."); return; }
  if (syncing) { syncAgain = true; return; }
  syncing = true; clearTimeout(syncSoon.t);
  const gen = syncGen, { _ts, ...settings } = S.settings;
  // first sync on this device: its settings lose to what's already synced, bar the script ones
  const setTs = S.settings.lastSync ? _ts || {} : Object.fromEntries(['scriptUrl', 'scriptToken', 'sync'].map(k => [k, (_ts || {})[k] || Date.now()]));
  const mine = { del: S.del, settings, setTs, seen: S.enq.seen, paySeen: S.pay.seen };
  SYNCED.forEach(k => mine[k] = S[k]);
  try {
    const j = await callScript(S.settings.scriptUrl, { token: S.settings.scriptToken, titheSync: mine });
    if (!j.ok) throw new Error(j.error || 'Script said no');
    // changed something while that was in flight, go again rather than overwrite it
    if (syncGen !== gen) syncAgain = true;
    else { await applySync(j.data); syncReceipts(j.receipts || []); }
    S.settings.lastSync = Date.now(); put('settings'); snapSigs('settings');
    if (loud) toast('Synced');
  } catch (e) {
    if (loud) toast(/titheSync|Unknown/i.test(e.message) ? 'Your Google script needs the latest update for sync' : 'Sync failed. ' + e.message, 7000);
  } finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; setTimeout(syncNow, 500); }
  }
}
async function applySync(m) {
  if (!m) return;
  const before = JSON.stringify(SYNCED.map(k => S[k])) + JSON.stringify(S.settings);
  SYNCED.forEach(k => { S[k] = m[k] || []; put(k); snapSigs(k); });
  const keep = { scriptUrl: S.settings.scriptUrl, scriptToken: S.settings.scriptToken, lastSync: S.settings.lastSync };
  S.settings = { ...DEFAULTS, ...(m.settings || {}), ...keep, _ts: m.setTs || {} };
  put('settings'); snapSigs('settings');
  S.del = m.del || {}; put('del');
  S.enq.seen = { ...(m.seen || {}), ...S.enq.seen }; put('enq');
  S.pay.seen = { ...(m.paySeen || {}), ...S.pay.seen }; put('pay');
  const changed = before !== JSON.stringify(SYNCED.map(k => S[k])) + JSON.stringify(S.settings);
  if (changed && $('#sheet').hidden) render();
}
// receipt photos go up/down one at a time
async function syncReceipts(remote) {
  const have = new Set(remote), local = new Set(await db.keys('receipts'));
  for (const e of S.expenses.filter(x => x.hasReceipt)) {
    try {
      if (local.has(e.id) && !have.has(e.id)) {
        const b = await db.get('receipts', e.id);
        await callScript(S.settings.scriptUrl, { token: S.settings.scriptToken, rcptPut: { id: e.id, type: b.type, data: (await blobToData(b)).split(',').pop() } });
      } else if (!local.has(e.id) && have.has(e.id)) {
        const r = await callScript(S.settings.scriptUrl, { token: S.settings.scriptToken, rcptGet: e.id });
        if (r.ok) await db.put('receipts', e.id, await (await fetch(`data:${r.type};base64,${r.data}`)).blob());
      }
    } catch (err) { break; }
  }
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - (S.settings.lastSync || 0) > 20000) syncNow(); });
addEventListener('online', () => syncNow());
setInterval(() => { if (!document.hidden) syncNow(); }, 180000);

async function load() {
  for (const k of ['clients', 'invoices', 'expenses', 'jobs']) S[k] = (await db.get('kv', k)) || [];
  S.settings = { ...DEFAULTS, ...((await db.get('kv', 'settings')) || {}) };
  S.enq = { at: 0, list: [], seen: {}, ...((await db.get('kv', 'enq')) || {}) };
  S.pay = { at: 0, list: [], remit: [], seen: {}, ...((await db.get('kv', 'pay')) || {}) };
  S.del = (await db.get('kv', 'del')) || {};
  SYNCED.forEach(snapSigs); snapSigs('settings');
  // older jobs had no created time, start their pencil clock now
  let fix = false;
  S.jobs.forEach(j => { if (!j.created) { j.created = Date.now(); fix = true; } });
  if (fix) save('jobs');
}

// ---------- maths ----------
function totals(inv) {
  const sub = r2(sum(inv.items.map(l => (+l.qty || 0) * (+l.rate || 0))));
  const vat = inv.vatRate ? r2(sub * inv.vatRate / 100) : 0;
  return { sub, vat, total: r2(sub + vat) };
}
const statusOf = inv => inv.status === 'sent' && inv.due < today() ? 'overdue' : inv.status;
const tag = s => `<span class="tag ${s}">${s}</span>`;

function incomeTax(total) {
  if (total <= 0) return 0;
  let pa = R.pa;
  if (total > R.taperFrom) pa = Math.max(0, pa - (total - R.taperFrom) / 2);
  const taxable = Math.max(0, total - pa);
  const b = Math.min(taxable, R.basicBand);
  const h = Math.min(Math.max(taxable - R.basicBand, 0), R.addFrom - R.basicBand);
  const a = Math.max(taxable - R.addFrom, 0);
  return b * R.basic + h * R.higher + a * R.add;
}
const class4 = p => Math.max(0, Math.min(p, R.c4Hi) - R.c4Lo) * R.c4Main + Math.max(0, p - R.c4Hi) * R.c4Top;
const mileageAmt = miles => Math.min(miles, R.mileCap) * R.mile1 + Math.max(miles - R.mileCap, 0) * R.mile2;
// vat registered = claim net, otherwise the whole thing
const expNet = e => S.settings.vatReg ? r2((+e.amount || 0) - (+e.vat || 0)) : r2(+e.amount || 0);

function yearData(y) {
  const st = S.settings, [from, to] = tyRange(y);
  const inR = d => d && d >= from && d <= to;
  const incInv = S.invoices.filter(i => st.basis === 'accruals'
    ? i.status !== 'draft' && inR(i.date)
    : i.status === 'paid' && inR(i.paidAt));
  const income = r2(sum(incInv.map(i => totals(i).sub)));
  const incArt = r2(sum(incInv.filter(isArt).map(i => totals(i).sub)));
  const outVat = r2(sum(incInv.map(i => totals(i).vat)));

  const exps = S.expenses.filter(e => inR(e.date));
  const miles = sum(exps.filter(e => e.cat === 'mileage').map(e => e.miles));
  const mileage = r2(mileageAmt(miles));
  const byCat = {};
  exps.filter(e => e.cat !== 'mileage').forEach(e => { byCat[e.cat] = r2((byCat[e.cat] || 0) + expNet(e)); });
  const inVat = st.vatReg ? r2(sum(exps.map(e => e.vat))) : 0;
  const expTotal = r2(sum(Object.values(byCat)) + mileage);

  // trading allowance if it beats real expenses
  const useTA = income > 0 && expTotal < R.tradingAllowance;
  const deduction = useTA ? Math.min(R.tradingAllowance, income) : expTotal;
  const profit = r2(Math.max(0, income - deduction));
  const other = +st.otherIncome || 0;
  const it = r2(incomeTax(other + profit) - incomeTax(other));
  const c4 = r2(class4(profit));
  const taxTotal = r2(it + c4);
  return { y, incInv, income, incArt, outVat, exps, miles, mileage, byCat, inVat, expTotal, useTA, deduction, profit, other, it, c4, taxTotal };
}

function yearsWithData() {
  const ys = new Set([taxYearOf(today())]);
  S.invoices.forEach(i => { ys.add(taxYearOf(i.date)); if (i.paidAt) ys.add(taxYearOf(i.paidAt)); });
  S.expenses.forEach(e => ys.add(taxYearOf(e.date)));
  return [...ys].sort((a, b) => b - a);
}
const yearSelect = () => `<select data-change="year">${yearsWithData().map(y =>
  `<option value="${y}" ${y === viewYear ? 'selected' : ''}>Tax year ${tyLabel(y)}</option>`).join('')}</select>`;

// ---------- views ----------
let tab = 'home', invFilter = 'all', viewYear = taxYearOf(today()), calMonth = today().slice(0, 7), selDay = today();
const TABS = [['home', 'Home'], ['work', 'Work'], ['invoices', 'Invoices'], ['clients', 'Clients'], ['expenses', 'Expenses'], ['tax', 'Tax']];

function render() {
  const nWork = S.settings.scanMail ? possibleWork().length + followUps().length : 0;
  $('#tabs').innerHTML = TABS.map(([k, l]) =>
    `<button data-act="tab" data-tab="${k}" class="${tab === k ? 'on' : ''}">${pix(k)}${l}${k === 'work' && nWork ? `<span class="badge">${nWork}</span>` : ''}</button>`).join('');
  $('#app').dataset.tab = tab;
  $('#app').innerHTML = VIEWS[tab]();
}

const stat = (label, v, cls = '') => `<div class="stat"><div class="mono muted">${label}</div><div class="v ${cls}">${v}</div></div>`;

function invRow(i) {
  const c = clientById(i.clientId);
  return `<div class="item" data-act="openInv" data-id="${i.id}">
    <div><b>${esc(i.number)}</b> <span class="muted">${esc(c ? c.name : 'No client')}</span>${artOn() ? ' ' + kindTag(i) : ''}
      <div class="mono muted">${fmtDate(i.date)} · due ${fmtDate(i.due)}${i.depositFor ? ' · deposit' : ''}</div></div>
    <div class="right"><div class="amt">${money(totals(i).total)}</div>${tag(statusOf(i))}</div>
  </div>`;
}

function expRow(e) {
  const amt = e.cat === 'mileage' ? money((+e.miles || 0) * R.mile1) : money(e.amount);
  return `<div class="item" data-act="openExp" data-id="${e.id}">
    <div><b>${esc(e.supplier || cat(e.cat).name)}</b>
      <div class="mono muted">${fmtDate(e.date)} · ${esc(cat(e.cat).name)}${e.cat === 'mileage' ? ` · ${e.miles} mi` : ''}${e.hasReceipt ? ' · rcpt' : ''}</div></div>
    <div class="right amt">${amt}</div>
  </div>`;
}

function moneyInCard() {
  const pm = paymentMatches();
  if (!pm.length) return '';
  return `<div class="card warn"><h3>Money in</h3>${pm.map(x => `<div class="item" style="cursor:default"><div style="min-width:0">
      <b>${x.amt != null ? money(x.amt) + ' from ' : ''}${esc(x.from)}</b> <span class="muted">${fmtDate(x.at)}</span>
      <div class="small">Looks like <b>${esc(x.inv.number)}</b> (${esc((clientById(x.inv.clientId) || {}).name || '')}, ${money(totals(x.inv).total)}). ${esc(x.why.charAt(0).toUpperCase() + x.why.slice(1))} · ${x.src}</div>
      <div class="row" style="margin-top:8px"><button class="btn solid sm" data-act="payYes" data-id="${esc(x.id)}" data-inv="${x.inv.id}" data-at="${x.at}">Mark paid</button>
        <button class="btn ghost sm" data-act="payNo" data-id="${esc(x.id)}">Not this</button></div></div></div>`).join('')}</div>`;
}

const VIEWS = {
  home() {
    syncOverdue();
    const st = S.settings, t = yearData(taxYearOf(today()));
    const owed = S.invoices.filter(i => i.status === 'sent');
    const overdue = owed.filter(i => i.due < today());
    const pct = t.income ? Math.round(t.taxTotal / t.income * 100) : 0;
    const recent = [...S.invoices].sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number)).slice(0, 5);
    return `
      ${!st.name && !st.business ? `<div class="card warn"><p>Set up your details first. They go on every invoice.</p>
        <button class="btn solid" data-act="settings">Set up</button></div>` : ''}
      <div class="quick">
        <button class="btn solid" data-act="newInv">New invoice</button>
        <button class="btn" data-act="scanExp">Scan receipt</button>
        <button class="btn" data-act="newExp">Add expense</button>
      </div>
      <div class="card"><h3>Tax year ${tyLabel(t.y)}</h3>
        <div class="stats">
          ${stat('Income', money(t.income))}${stat(t.useTA ? 'Allowance' : 'Expenses', money(t.deduction))}
          ${stat('Profit', money(t.profit))}${stat('Tax + NI', money(t.taxTotal), 'red')}
        </div>
        ${t.income ? `<p class="small muted" style="margin-top:10px">Set aside about <b class="red">${pct}%</b> of each payment for the taxman.</p>` : ''}
      </div>
      ${(() => { const nx = sortJobs(S.jobs.filter(j => jobOpen(j) && jobEnd(j) >= today()))[0];
        return nx ? `<div class="card"><h3>Next job</h3>${jobRow(nx)}</div>` : ''; })()}
      ${moneyInCard()}
      ${S.pay.err && S.settings.monzoOn ? `<div class="card warn"><p class="small">Monzo: ${esc(S.pay.err)}</p><button class="btn ghost sm" data-act="settings" style="margin-top:8px">Settings</button></div>`
        : S.pay.connectedAt && Date.now() - S.pay.connectedAt > 80 * 864e5 ? `<div class="card warn"><p class="small">Monzo needs re-approving by ${fmtDate(iso(new Date(S.pay.connectedAt + 90 * 864e5)))}. Settings → Monzo → Connect.</p></div>` : ''}
      <div class="card"><h3>Owed to you</h3>
        <div class="stats">${stat('Outstanding', money(sum(owed.map(i => totals(i).total))))}
          ${stat('Overdue', `${overdue.length} · ${money(sum(overdue.map(i => totals(i).total)))}`, overdue.length ? 'red' : '')}</div>
        ${overdue.sort((a, b) => a.due.localeCompare(b.due)).map(i => `<div class="item" style="cursor:default"><div><b>${esc(i.number)}</b> <span class="muted">${esc((clientById(i.clientId) || {}).name || '')}</span>
          <div class="mono red">${daysLate(i)} days late${(i.chased || []).length ? ` · chased ${fmtDate(i.chased[i.chased.length - 1])}` : ''}</div></div>
          <div class="right"><div class="amt">${money(totals(i).total)}</div><button class="btn ghost sm" data-act="chase" data-id="${i.id}" style="margin-top:4px">Chase</button></div></div>`).join('')}
      </div>
      ${earningsCard()}
      <div class="card"><h3>Recent invoices</h3>
        ${recent.length ? recent.map(invRow).join('') : '<div class="empty">Nothing yet. It is waiting.</div>'}
      </div>`;
  },

  work() {
    const td = today(), [y, m] = calMonth.split('-').map(Number);
    const first = `${calMonth}-01`, daysIn = new Date(y, m, 0).getDate();
    const lead = (new Date(first + 'T12:00').getDay() + 6) % 7; // monday first
    const live = S.jobs.filter(j => j.status !== 'cancelled');
    const onDay = d => live.filter(j => j.start <= d && jobEnd(j) >= d);
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<span></span>');
    for (let n = 1; n <= daysIn; n++) {
      const d = `${calMonth}-${pad(n)}`, js = onDay(d);
      const cls = [d === td ? 'td' : '', d === selDay ? 'sel' : '', js.length ? (js.some(j => j.status !== 'pencil') ? 'job' : 'pen') : '', js.length && js.every(isArt) ? 'art' : ''].join(' ');
      cells.push(`<button class="cd ${cls}" data-act="pickDay" data-d="${d}">${n}</button>`);
    }
    const monthName = new Date(first + 'T12:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
    const monthJobs = live.filter(j => j.start <= `${calMonth}-31` && jobEnd(j) >= first);
    const workDays = new Set(); monthJobs.forEach(j => jobDays(j).forEach(d => { if (d.startsWith(calMonth)) workDays.add(d); }));
    const dayJobs = sortJobs(onDay(selDay));
    const ready = readyToInvoice().filter(kindOk);
    const upcoming = sortJobs(live.filter(j => jobOpen(j) && jobEnd(j) >= td && kindOk(j))).slice(0, 6);
    const pw = S.settings.scanMail ? possibleWork().filter(kindOk) : [], fu = S.settings.scanMail ? followUps().filter(f => kindOk(f.j)) : [], stale = stalePencils().filter(kindOk), miles = mileageDue();
    const deps = depositsDue().filter(kindOk), news = S.jobs.filter(j => j.briefNew && j.status !== 'cancelled' && kindOk(j));
    return `
      ${kindChips()}
      ${news.length ? `<div class="card warn"><h3>New info on your jobs</h3>${news.map(j => `<div class="item" data-act="openJob" data-id="${j.id}"><div style="min-width:0">
          <b>${esc(jobClient(j).name || 'Job')}</b> <span class="muted">${esc(j.title || '')}</span>
          <div class="small" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(((j.brief || [])[j.brief.length - 1] || {}).text || '').slice(0, 140)}</div></div>
          <div class="right"><span class="tag sent">Brief</span></div></div>`).join('')}</div>` : ''}
      ${deps.length ? `<div class="card warn"><h3>Deposits to send</h3>${deps.map(j => `<div class="item" data-act="depInv" data-id="${j.id}"><div><b>${esc(jobClient(j).name || 'Job')}</b> <span class="muted">${esc(j.title || '')}</span>
          <div class="mono muted">${depPct(j)}% of ${money(jobBase(j))}</div></div>
          <div class="right"><div class="amt">${money(depAmount(j))}</div><span class="tag sent">Invoice</span></div></div>`).join('')}</div>` : ''}
      ${stale.length ? `<div class="card warn"><h3>Pencils to chase</h3>${stale.map(j => `<div class="item" style="cursor:default"><div style="min-width:0">
          <b>${esc(jobClient(j).name || 'Job')}</b> <span class="muted">${jobRange(j)}</span>
          <div class="small">Pencilled ${Math.round((Date.now() - (j.pencilAt || j.created)) / 864e5)} days ago and not confirmed yet.</div>
          <div class="row" style="margin-top:8px"><button class="btn solid sm" data-act="pencilChase" data-id="${j.id}">Check in</button>
            <button class="btn ghost sm" data-act="openJob" data-id="${j.id}">Open</button>
            <button class="btn ghost sm" data-act="pencilLater" data-id="${j.id}">Not yet</button></div></div></div>`).join('')}</div>` : ''}
      ${fu.length ? `<div class="card warn"><h3>Updates on your pencils</h3>${fu.map(f => `<div class="item" style="cursor:default"><div style="min-width:0">
          <b>${esc((clientById(f.j.clientId) || {}).name || 'Job')}</b> <span class="muted">${jobRange(f.j)}</span>
          <div class="small" style="margin-top:2px">${f.type === 'confirm' ? 'Their latest email sounds like it\'s <b class="ok">confirmed</b>.' : 'Their latest email sounds like it\'s <b class="red">cancelled</b>.'}</div>
          <div class="row" style="margin-top:8px">${f.type === 'confirm' ? `<button class="btn solid sm" data-act="fuApply" data-id="${esc(f.e.id)}" data-t="confirmed">Mark confirmed</button>` : `<button class="btn solid sm" data-act="fuApply" data-id="${esc(f.e.id)}" data-t="cancelled">Mark cancelled</button>`}
            <button class="btn ghost sm" data-act="enqMail" data-id="${esc(f.e.id)}">Email</button>
            <button class="btn ghost sm" data-act="fuSkip" data-id="${esc(f.e.id)}">Not yet</button></div>
        </div></div>`).join('')}</div>` : ''}
      ${pw.length ? `<div class="card warn"><div class="row spread"><h3 style="margin:0">Possible work</h3><span class="mono muted">From your email</span></div>
        ${pw.map(p => { const cl = p.start ? clashes(p.start, p.end || p.start) : [], art = isArt(p); return `<div class="item" style="cursor:default"><div style="min-width:0;flex:1">
          <b>${esc(p.who)}</b>${artOn() ? ' ' + kindTag(p) : ''} <span class="muted">${p.start ? (art ? 'by ' : '') + enqDateText(p).replace(/^on /, '') : 'No date yet'}${p.call && !art ? ' · ' + p.call + (p.finish ? '–' + p.finish : '') : ''}</span>
          <div class="mono muted" style="text-transform:none;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(p.title || '(no subject)')}</div>
          ${p.venue || p.rate || p.otRate ? `<div class="mono muted" style="text-transform:none">${[p.venue, p.rate ? '£' + p.rate + ({ hour: '/hr', fixed: ' job', half: '/half day' }[p.rateType] || '/day') : '', p.dayHours ? p.dayHours + 'h day' : '', p.otRate ? 'OT £' + p.otRate + '/hr' : '', p.perDiem ? 'PD £' + p.perDiem : ''].filter(Boolean).map(esc).join(' · ')}</div>` : ''}
          ${cl.length && !art ? `<div class="small red" style="margin-top:2px">Clashes with ${esc(clashText(cl))}</div>` : ''}
          ${briefHtml(p.brief, p.facts, false)}
          <div class="row" style="margin-top:8px">
            <button class="btn solid sm" data-act="enqYes" data-id="${esc(p.id)}">${art ? 'Interested' : "I'm free"}</button>
            <button class="btn ghost sm" data-act="enqNo" data-id="${esc(p.id)}">${art ? 'Turn down' : "Can't do it"}</button>
            <button class="btn ghost sm" data-act="enqQuote" data-id="${esc(p.id)}">Quote</button>
            <button class="btn ghost sm" data-act="enqMail" data-id="${esc(p.id)}">Email</button>
            <button class="btn ghost sm" data-act="enqIgnore" data-id="${esc(p.id)}">Ignore</button></div>
        </div></div>`; }).join('')}</div>` : ''}
      <div class="card cal">
        <div class="row spread"><button class="btn ghost sm" data-act="calMove" data-d="-1">‹</button>
          <b>${monthName}</b><button class="btn ghost sm" data-act="calMove" data-d="1">›</button></div>
        <div class="cgrid">${['M', 'T', 'W', 'T', 'F', 'S', 'S'].map(d => `<span class="mono muted">${d}</span>`).join('')}${cells.join('')}</div>
        <p class="small muted" style="margin-top:8px">${S.settings.scanMail && S.settings.scriptUrl ? `<a href="#" data-act="checkMail" class="red">Check email</a> · ` : ''}${workDays.size} day${workDays.size === 1 ? '' : 's'} booked · ${money(sum(monthJobs.map(jobAmount)))} this month${calMonth !== td.slice(0, 7) ? ` · <a href="#" data-act="calToday" class="red">Back to today</a>` : ''}</p>
      </div>
      <div class="card"><div class="row spread"><h3 style="margin:0">${fmtDate(selDay)}</h3>
        <button class="btn solid sm" data-act="newJob" data-d="${selDay}">+ Add job</button></div>
        <div style="margin-top:6px">${dayJobs.length ? dayJobs.map(jobRow).join('') : '<div class="empty">Free.</div>'}</div></div>
      ${miles.length ? `<div class="card"><h3>Mileage to claim</h3>${miles.map(j => `<div class="item" data-act="mileOpen" data-id="${j.id}"><div><b>${esc(jobClient(j).name || 'Job')}</b> <span class="muted">${jobRange(j)}</span>
          <div class="mono muted" style="text-transform:none">${esc(j.venue)}</div></div><div class="right"><span class="tag sent">Claim</span></div></div>`).join('')}</div>` : ''}
      ${ready.length ? `<div class="card warn"><h3>Ready to invoice</h3>${ready.map(r => `
        <div class="item" data-act="${clientById(r.clientId) ? 'jobsToInv' : 'openJob'}" data-c="${r.clientId}" data-k="${r.kind}" data-id="${r.jobs[0].id}"><div><b>${esc(r.name)}</b>${artOn() ? ' ' + kindTag(r) : ''}
          <div class="mono muted">${r.jobs.length} job${r.jobs.length === 1 ? '' : 's'} done, not invoiced</div></div>
          <div class="right"><div class="amt">${money(r.amt)}</div><span class="tag sent">Invoice</span></div></div>`).join('')}</div>` : ''}
      <div class="card"><h3>Coming up</h3>${upcoming.length ? upcoming.map(jobRow).join('') : '<div class="empty">Nothing booked. Tap a day to add a job.</div>'}</div>`;
  },

  invoices() {
    const f = invFilter;
    const list = S.invoices.filter(i => (f === 'all' || statusOf(i) === f) && kindOk(i))
      .sort((a, b) => b.date.localeCompare(a.date) || b.number.localeCompare(a.number));
    return `
      <div class="row spread" style="margin-top:8px">
        <div class="chips">${['all', 'draft', 'sent', 'overdue', 'paid'].map(k =>
          `<button class="chip ${f === k ? 'on' : ''}" data-act="invFilter" data-f="${k}">${k}</button>`).join('')}</div>
      </div>
      ${kindChips()}
      <button class="btn solid wide" data-act="newInv" style="margin-top:10px">New invoice</button>
      ${moneyInCard()}
      <div class="card">${list.length ? list.map(invRow).join('') : '<div class="empty">No invoices here.</div>'}</div>`;
  },

  clients() {
    const list = [...S.clients].sort((a, b) => a.name.localeCompare(b.name));
    return `
      <button class="btn solid wide" data-act="newClient" style="margin-top:8px">Add client</button>
      <div class="card">${list.length ? list.map(c => {
        const inv = S.invoices.filter(i => i.clientId === c.id && i.status !== 'draft');
        const owed = sum(inv.filter(i => i.status === 'sent').map(i => totals(i).total));
        return `<div class="item" data-act="openClient" data-id="${c.id}">
          <div><b>${esc(c.name)}</b>${artOn() ? ' ' + kindTag(c) : ''}<div class="mono muted" style="text-transform:none">${esc(c.email || 'No invoice email')}</div>
            ${(c.people || []).length || c.domains ? `<div class="mono muted" style="text-transform:none">${[(c.people || []).length ? c.people.length + ' ' + (c.people.length === 1 ? 'person' : 'people') : '', c.domains].filter(Boolean).map(esc).join(' · ')}</div>` : ''}</div>
          <div class="right"><div class="amt">${money(sum(inv.map(i => totals(i).total)))}</div>
            <div class="mono ${owed ? 'red' : 'muted'}">${owed ? money(owed) + ' owed' : inv.length + ' inv'}</div></div>
        </div>`;
      }).join('') : '<div class="empty">No clients yet.</div>'}</div>`;
  },

  expenses() {
    const t = yearData(viewYear);
    const list = [...t.exps].sort((a, b) => b.date.localeCompare(a.date));
    const months = {};
    list.forEach(e => { const k = e.date.slice(0, 7); (months[k] = months[k] || []).push(e); });
    return `
      <div style="margin-top:8px">${yearSelect()}</div>
      <div class="quick" style="grid-template-columns:1fr 1fr">
        <button class="btn solid" data-act="scanExp">Scan receipt</button>
        <button class="btn" data-act="newExp">Add manually</button>
      </div>
      <div class="card"><div class="stats">${stat('Expenses', money(t.expTotal))}${stat('Entries', list.length)}</div>
        ${t.miles ? `<p class="small muted" style="margin-top:8px">Includes ${t.miles} miles at ${money(t.mileage)}.</p>` : ''}</div>
      ${Object.keys(months).length ? Object.entries(months).map(([m, es]) => `
        <div class="card"><h3>${new Date(m + '-01T12:00').toLocaleDateString('en-GB', { month: 'long', year: 'numeric' })}</h3>
          ${es.map(expRow).join('')}</div>`).join('') : '<div class="card"><div class="empty">No expenses this tax year.</div></div>'}`;
  },

  tax() {
    const st = S.settings, t = yearData(viewYear);
    const owedOut = S.invoices.filter(i => i.status === 'sent');
    const pct = t.income ? Math.round(t.taxTotal / t.income * 100) : 0;
    const due = `31 Jan ${t.y + 2}`;
    // rolling 12 months for the vat threshold
    const yearAgo = addDays(today(), -365);
    const rolling = sum(S.invoices.filter(i => i.status !== 'draft' && i.date > yearAgo).map(i => totals(i).sub));
    const cats = Object.entries(t.byCat).sort((a, b) => b[1] - a[1]);
    return `
      <div style="margin-top:8px">${yearSelect()}</div>
      <div class="card"><h3>Estimate · ${tyLabel(t.y)}</h3>
        <table class="tbl">
          <tr><td>Income <span class="muted small">(${t.incInv.length} invoice${t.incInv.length === 1 ? '' : 's'}, ${st.basis === 'cash' ? 'by date paid' : 'by invoice date'})</span></td><td>${money(t.income)}</td></tr>
          ${t.incArt ? `<tr class="sub"><td>Technical work</td><td>${money(t.income - t.incArt)}</td></tr><tr class="sub"><td>Art</td><td>${money(t.incArt)}</td></tr>` : ''}
          ${cats.map(([k, v]) => `<tr class="sub"><td>${esc(cat(k).name)}</td><td>${money(v)}</td></tr>`).join('')}
          ${t.miles ? `<tr class="sub"><td>Mileage (${t.miles} mi)</td><td>${money(t.mileage)}</td></tr>` : ''}
          <tr><td>Expenses</td><td>−${money(t.expTotal)}</td></tr>
          ${t.useTA ? `<tr class="sub"><td>Trading allowance used instead (beats your expenses)</td><td>−${money(t.deduction)}</td></tr>` : ''}
          <tr><td><b>Taxable profit</b></td><td><b>${money(t.profit)}</b></td></tr>
          ${t.other ? `<tr class="sub"><td>Other income (uses your allowance first)</td><td>${money(t.other)}</td></tr>` : ''}
          <tr><td>Income tax on profit</td><td>${money(t.it)}</td></tr>
          <tr><td>Class 4 National Insurance</td><td>${money(t.c4)}</td></tr>
          <tr class="total"><td>To pay by ${due}</td><td>${money(t.taxTotal)}</td></tr>
        </table>
        ${t.income ? `<p class="small muted" style="margin-top:10px">That is <b class="red">${pct}%</b> of your income. Put that much aside from each payment.</p>` : ''}
      </div>
      ${t.taxTotal > 1000 ? `<div class="card warn"><h3>Payments on account</h3>
        <p class="small">Your bill is over £1,000, so HMRC will also want an advance on next year: half of this year's bill on ${due} and half on 31 Jul ${t.y + 2}.
        In your first year that makes the January bill roughly <b>${money(t.taxTotal * 1.5)}</b>.</p></div>` : ''}
      ${st.vatReg ? `<div class="card"><h3>VAT</h3><table class="tbl">
          <tr><td>VAT charged on invoices</td><td>${money(t.outVat)}</td></tr>
          <tr><td>VAT paid on expenses</td><td>−${money(t.inVat)}</td></tr>
          <tr class="total"><td>Owed to HMRC</td><td>${money(t.outVat - t.inVat)}</td></tr></table></div>`
        : rolling > R.vatThreshold * 0.8 ? `<div class="card warn"><h3>VAT threshold</h3>
          <p class="small">You've invoiced ${money(rolling)} in the last 12 months. You must register for VAT if this goes over ${money(R.vatThreshold)}.</p></div>` : ''}
      ${st.basis === 'cash' && owedOut.length ? `<p class="small muted" style="margin:0 2px">${owedOut.length} unpaid invoice${owedOut.length === 1 ? '' : 's'} (${money(sum(owedOut.map(i => totals(i).sub)))}) not counted until paid.</p>` : ''}
      <div class="actions"><button class="btn" data-act="exportCsv">Export ${tyLabel(t.y)} as CSV</button></div>
      <p class="small muted foot">Rough estimate on 2026/27 rates for England, Wales and NI. Scotland is different.
        Doesn't cover student loans, pensions or other income types. Check with HMRC or an accountant before you file.</p>`;
  }
};

// ---------- sheets ----------
let sheetBack = null;
function openSheet(html, mount, back = null) {
  const el = $('#sheet');
  el.innerHTML = `<div class="sheet-bg" data-act="closeSheet"></div><div class="sheet-inner">${html}</div>`;
  el.hidden = false; document.body.classList.add('locked');
  sheetBack = back;
  if (mount) mount(el);
}
function closeSheet(done) {
  const cb = sheetBack; sheetBack = null;
  $('#sheet').hidden = true; $('#sheet').innerHTML = '';
  document.body.classList.remove('locked');
  if (!done && cb) cb();
}
const head = (title, extra = '') => `<div class="sheet-head"><h2>${title}</h2>${extra}<button class="x" data-act="closeSheet">✕</button></div>`;

function ask(msg, yes = 'Yes', no = 'Cancel') {
  return new Promise(res => {
    const el = $('#dialog');
    el.innerHTML = `<div class="dlg"><p>${esc(msg)}</p><div class="row">
      <button class="btn ghost" id="dNo">${esc(no)}</button><button class="btn solid" id="dYes">${esc(yes)}</button></div></div>`;
    el.hidden = false;
    $('#dNo').onclick = () => { el.hidden = true; res(false); };
    $('#dYes').onclick = () => { el.hidden = true; res(true); };
  });
}

// ---------- invoices ----------
let cur = null;

function nextNumber() {
  const st = S.settings;
  let n = +st.nextNum || 1, num;
  do { num = st.prefix + String(n++).padStart(4, '0'); } while (S.invoices.some(i => i.number === num));
  return num;
}

function blankInvoice(clientId) {
  const st = S.settings, d = today();
  return {
    id: uid(), number: nextNumber(), clientId: clientId || '',
    date: d, due: addDays(d, +st.terms || 30),
    items: [{ desc: '', qty: 1, rate: '' }], notes: '',
    status: 'draft', vatRate: st.vatReg ? +st.vatRate || 0 : 0,
    kind: isArt(clientById(clientId)) ? 'art' : 'tech'
  };
}

function invoiceSheet(arg) {
  if (arg && typeof arg === 'object') cur = arg;
  else if (arg) cur = structuredClone(S.invoices.find(i => i.id === arg));
  else cur = blankInvoice(S.clients.length === 1 ? S.clients[0].id : '');
  const isNew = !S.invoices.some(i => i.id === cur.id);
  const opts = [...S.clients].sort((a, b) => a.name.localeCompare(b.name)).map(c =>
    `<option value="${c.id}" ${c.id === cur.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  openSheet(`
    ${head(isNew ? 'New invoice' : esc(cur.number), isNew ? '' : tag(statusOf(cur)))}
    <label>Client<select id="fClient">${cur.clientId ? '' : '<option value="">Pick a client</option>'}${opts}<option value="__new">+ New client</option></select></label>
    ${artOn() || isArt(cur) ? `<label>Type<select id="fKind"><option value="tech">Technical</option><option value="art" ${isArt(cur) ? 'selected' : ''}>Art (${esc(S.settings.artBrand || 'art')} look, sent from your art address)</option></select></label>` : ''}
    <label>Invoice number<input id="fNum" value="${esc(cur.number)}"></label>
    <div class="grid2">
      <label>Date<input id="fDate" type="date" value="${cur.date}"></label>
      <label>Due<input id="fDue" type="date" value="${cur.due}"></label>
    </div>
    <div class="mono muted lbl">Line items · qty × rate</div>
    <div id="lines"></div>
    <button class="btn ghost sm" data-act="addLine">+ Add line</button>
    <label>Notes on invoice<textarea id="fNotes" rows="2" placeholder="Optional. e.g. PO number, event name">${esc(cur.notes)}</textarea></label>
    <label id="fLicW" ${isArt(cur) ? '' : 'hidden'}>Licence<textarea id="fLic" rows="3" placeholder="How they can use the work">${esc(cur.licence || '')}</textarea></label>
    ${cur.depositFor ? `<p class="hint">Deposit for ${esc((S.jobs.find(j => j.id === cur.depositFor) || {}).title || 'a job')}. Comes off the final invoice automatically.</p>` : ''}
    ${cur.status === 'paid' ? `<label>Paid on<input id="fPaid" type="date" value="${cur.paidAt || today()}"></label>` : ''}
    <div id="tots" class="tots"></div>
    <div class="actions">
      <button class="btn ghost" data-act="saveInv">Save</button>
      <button class="btn ghost" data-act="pdfInv">PDF</button>
      <button class="btn solid" data-act="sendInv">${cur.status === 'draft' ? 'Complete & send' : 'Resend'}</button>
    </div>
    ${isNew ? '' : `<div class="actions">
      ${cur.status === 'paid' ? '<button class="btn ghost sm" data-act="unpaidInv">Mark unpaid</button>' : '<button class="btn ghost ok sm" data-act="paidInv">Mark paid</button>'}
      ${cur.status === 'draft' ? '<button class="btn ghost sm" data-act="markSent">Mark sent</button>' : ''}
      ${statusOf(cur) === 'overdue' ? '<button class="btn ghost sm" data-act="chase" data-id="' + cur.id + '">Chase</button>' : ''}
      <button class="btn ghost sm" data-act="dupInv">Duplicate</button>
      <button class="btn ghost danger sm" data-act="delInv">Delete</button>
    </div>`}
  `, () => {
    drawLines();
    $('#fClient').onchange = e => {
      if (e.target.value !== '__new') return;
      readInv();
      clientSheet(null, c => { cur.clientId = c.id; invoiceSheet(cur); });
    };
    $('#fDate').onchange = e => { if (e.target.value) $('#fDue').value = addDays(e.target.value, +S.settings.terms || 30); };
    if ($('#fKind')) $('#fKind').onchange = e => { $('#fLicW').hidden = e.target.value !== 'art'; };
    $('#lines').oninput = e => {
      const i = e.target.dataset.i, f = e.target.dataset.f;
      if (f) { cur.items[i][f] = e.target.value; updTotals(); }
    };
  });
}

function drawLines() {
  $('#lines').innerHTML = cur.items.map((l, i) => `
    <div class="line">
      <input data-i="${i}" data-f="desc" placeholder="Description" value="${esc(l.desc)}">
      <div class="line-nums">
        <input data-i="${i}" data-f="qty" type="number" inputmode="decimal" step="any" value="${esc(l.qty)}" aria-label="Quantity">
        <span class="muted">×</span>
        <input data-i="${i}" data-f="rate" type="number" inputmode="decimal" step="any" placeholder="£ rate" value="${esc(l.rate)}" aria-label="Rate">
        <span class="amt" id="amt${i}"></span>
        <button class="x sm" data-act="rmLine" data-i="${i}" aria-label="Remove line">✕</button>
      </div>
    </div>`).join('');
  updTotals();
}

function updTotals() {
  cur.items.forEach((l, i) => { const a = $('#amt' + i); if (a) a.textContent = money((+l.qty || 0) * (+l.rate || 0)); });
  const t = totals(cur);
  $('#tots').innerHTML = (t.vat ? `<div><span>Subtotal</span><span>${money(t.sub)}</span></div>
    <div><span>VAT ${cur.vatRate}%</span><span>${money(t.vat)}</span></div>` : '') +
    `<div class="grand"><span>Total</span><span>${money(t.total)}</span></div>`;
}

function readInv() {
  const v = $('#fClient').value;
  if (v !== '__new') cur.clientId = v;
  cur.number = $('#fNum').value.trim();
  cur.date = $('#fDate').value || today();
  cur.due = $('#fDue').value || cur.date;
  cur.notes = $('#fNotes').value.trim();
  if ($('#fKind')) cur.kind = $('#fKind').value;
  cur.licence = $('#fLic').value.trim();
  if ($('#fPaid')) cur.paidAt = $('#fPaid').value || today();
}

function checkInv() {
  readInv();
  cur.items = cur.items.filter(l => String(l.desc).trim() || +l.rate);
  if (!cur.items.length) cur.items.push({ desc: '', qty: 1, rate: '' });
  if (!cur.clientId || !clientById(cur.clientId)) { toast('Pick a client'); return false; }
  if (!cur.number) { toast('Needs an invoice number'); return false; }
  if (S.invoices.some(i => i.number === cur.number && i.id !== cur.id)) { toast(cur.number + ' is already used'); return false; }
  if (!cur.items.some(l => String(l.desc).trim()) || totals(cur).total <= 0) { drawLines(); toast('Add at least one line with an amount'); return false; }
  return true;
}

function storeInv() {
  const i = S.invoices.findIndex(x => x.id === cur.id);
  cur.items = cur.items.map(l => ({ desc: String(l.desc).trim(), qty: +l.qty || 0, rate: +l.rate || 0 }));
  if (cur._jobs) {
    S.jobs.forEach(j => { if (cur._jobs.includes(j.id)) { j.invoiceId = cur.id; j.status = 'done'; } });
    delete cur._jobs; save('jobs');
  }
  if (i < 0) {
    S.invoices.push(structuredClone(cur));
    // bump the counter past whatever number got used
    const m = cur.number.match(/(\d+)\s*$/);
    if (m) { S.settings.nextNum = Math.max(+S.settings.nextNum || 1, +m[1] + 1); save('settings'); }
  } else S.invoices[i] = structuredClone(cur);
  save('invoices');
}

function fill(tpl, inv) {
  const st = S.settings, c = clientById(inv.clientId) || {};
  const map = {
    number: inv.number, client: c.contact || c.name || '', total: money(totals(inv).total),
    due: fmtDate(inv.due), date: fmtDate(inv.date),
    business: isArt(inv) ? st.artBrand || st.business || st.name : st.business || st.name,
    name: isArt(inv) ? signOff(inv) : st.name || st.business
  };
  return String(tpl || '').replace(/\{(\w+)\}/g, (m, k) => k in map ? map[k] : m);
}

async function buildPdf(inv) {
  return isArt(inv) ? buildArtPdf(inv) : buildPlainPdf(inv);
}

async function buildPlainPdf(inv) {
  await loadScript(JSPDF_URL);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const st = S.settings, c = clientById(inv.clientId) || {}, t = totals(inv);
  const L = 18, RR = 192, W = RR - L;
  const red = [196, 0, 0], ink = [22, 22, 22], grey = [115, 115, 115];
  let y = 22;
  const newPageIf = h => { if (y + h > 272) { doc.addPage(); y = 22; } };

  doc.setFillColor(...red); doc.rect(0, 0, 210, 3.5, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(19); doc.setTextColor(...ink);
  doc.text(st.business || st.name || 'Invoice', L, y);
  doc.setFontSize(22); doc.setTextColor(...red);
  const isQ = inv.quote || inv.kind === 'quote';
  doc.text(isQ ? 'QUOTE' : 'INVOICE', RR, y, { align: 'right' });
  y += 9;

  // from (left) + meta (right)
  doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
  const from = [st.business && st.name ? st.name : '', ...String(st.address || '').split('\n'), st.email, st.phone].map(s => (s || '').trim()).filter(Boolean);
  doc.setTextColor(...grey);
  from.forEach((l, i) => doc.text(l, L, y + i * 4.6));
  [[isQ ? 'Quote no.' : 'Invoice no.', inv.number], ['Date', fmtDate(inv.date)], [isQ ? 'Valid until' : 'Due', fmtDate(inv.due)]].forEach(([k, v], i) => {
    doc.setTextColor(...grey); doc.text(k, RR - 52, y + i * 5.2);
    doc.setTextColor(...ink); doc.text(v, RR, y + i * 5.2, { align: 'right' });
  });
  y += Math.max(from.length * 4.6, 16) + 8;

  // bill to
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...red);
  doc.text('BILL TO', L, y); y += 5;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...ink);
  const to = [c.name, c.contact && c.contact !== c.name ? 'FAO ' + c.contact : '', ...String(c.address || '').split('\n'), c.email]
    .map(s => (s || '').trim()).filter(Boolean);
  to.forEach((l, i) => doc.text(l, L, y + i * 4.8));
  y += to.length * 4.8 + 9;

  // table
  const cQty = 136, cRate = 162;
  doc.setFillColor(244, 244, 244); doc.rect(L, y - 5.2, W, 8, 'F');
  doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...grey);
  doc.text('DESCRIPTION', L + 2, y); doc.text('QTY', cQty, y, { align: 'right' });
  doc.text('RATE', cRate, y, { align: 'right' }); doc.text('AMOUNT', RR - 2, y, { align: 'right' });
  y += 8;
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
  for (const l of inv.items) {
    const lines = doc.splitTextToSize(l.desc || '', cQty - L - 18);
    const h = lines.length * 4.8;
    newPageIf(h + 4);
    doc.setTextColor(...ink);
    doc.text(lines, L + 2, y);
    doc.text(String(+l.qty % 1 ? (+l.qty).toFixed(2) : +l.qty), cQty, y, { align: 'right' });
    doc.text(money(l.rate), cRate, y, { align: 'right' });
    doc.text(money((+l.qty || 0) * (+l.rate || 0)), RR - 2, y, { align: 'right' });
    y += h + 1.5;
    doc.setDrawColor(228); doc.line(L, y, RR, y);
    y += 5;
  }

  // totals
  y += 2; newPageIf(30);
  const totRow = (k, v, big) => {
    doc.setFont('helvetica', big ? 'bold' : 'normal'); doc.setFontSize(big ? 12 : 10);
    doc.setTextColor(...(big ? ink : grey)); doc.text(k, RR - 62, y);
    doc.setTextColor(...(big ? red : ink)); doc.text(v, RR - 2, y, { align: 'right' });
    y += big ? 8 : 5.5;
  };
  if (t.vat) { totRow('Subtotal', money(t.sub)); totRow(`VAT ${inv.vatRate}%`, money(t.vat)); }
  doc.setDrawColor(...red); doc.setLineWidth(.5); doc.line(RR - 62, y - 3.5, RR, y - 3.5); doc.setLineWidth(.2);
  y += 2;
  totRow(isQ ? 'Total' : 'Total due', money(t.total), true);
  y += 6;

  // payment details
  const pay = isQ ? [] : [['Bank', st.bankName], ['Account name', st.accName], ['Sort code', st.sortCode], ['Account no.', st.accNo]].filter(r => r[1]);
  if (pay.length) {
    newPageIf(pay.length * 5 + 14);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(8); doc.setTextColor(...red);
    doc.text('PAYMENT DETAILS', L, y); y += 5.5;
    doc.setFont('helvetica', 'normal'); doc.setFontSize(10);
    [...pay, ['Reference', inv.number]].forEach(([k, v]) => {
      doc.setTextColor(...grey); doc.text(k, L, y);
      doc.setTextColor(...ink); doc.text(String(v), L + 32, y); y += 5;
    });
    doc.setTextColor(...grey); doc.setFontSize(9);
    doc.text(`Payment due by ${fmtDate(inv.due)}.`, L, y + 1); y += 9;
  }

  const notes = [inv.notes, isQ ? `This quote is valid until ${fmtDate(inv.due)}. Final invoice reflects actual hours worked.` : st.footer].filter(Boolean).join('\n\n');
  if (notes) {
    const nl = doc.splitTextToSize(notes, W);
    newPageIf(nl.length * 4.5);
    doc.setFontSize(9.5); doc.setTextColor(...grey); doc.text(nl, L, y);
  }

  // footer on every page
  const pages = doc.getNumberOfPages();
  for (let p = 1; p <= pages; p++) {
    doc.setPage(p); doc.setFontSize(8); doc.setTextColor(...grey);
    const f = [st.business || st.name, st.vatReg && st.vatNo ? 'VAT reg. ' + st.vatNo : '', pages > 1 ? `Page ${p} of ${pages}` : ''].filter(Boolean).join('  ·  ');
    doc.text(f, 105, 289, { align: 'center' });
  }
  return doc;
}

// pdf fonts: spectral + plex mono, fetched once and kept as base64
const PDF_FONTS = [['spectral.ttf', 'Spectral', 'normal'], ['spectral-600.ttf', 'Spectral', 'bold'], ['plexmono.ttf', 'Plex', 'normal'], ['plexmono-600.ttf', 'Plex', 'bold']];
let pdfFontData = null;
async function pdfFonts() {
  if (pdfFontData) return pdfFontData;
  try {
    pdfFontData = await Promise.all(PDF_FONTS.map(async ([f]) => {
      const buf = new Uint8Array(await (await fetch('fonts/' + f)).arrayBuffer());
      let bin = ''; for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
      return btoa(bin);
    }));
  } catch (e) { pdfFontData = false; }
  return pdfFontData;
}

// little sigil, drawn with lines. size = width in mm
function pdfSigil(doc, x, y, size, col) {
  const k = size / 32, P = (a, b) => [x + a * k, y + b * k];
  doc.setDrawColor(...col); doc.setFillColor(...col); doc.setLineWidth(Math.max(.25, 1.3 * k));
  doc.circle(...P(16, 16), 13 * k, 'S');
  doc.triangle(...P(5.5, 10), ...P(26.5, 10), ...P(16, 28), 'S');
  doc.line(...P(16, 2), ...P(16, 30));
  doc.circle(...P(16, 16), 1.7 * k, 'F');
}

// art invoices: sigil header, spectral + plex mono
async function buildArtPdf(inv) {
  await loadScript(JSPDF_URL);
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const fonts = await pdfFonts();
  if (fonts) PDF_FONTS.forEach(([f, fam, sty], i) => { doc.addFileToVFS(f, fonts[i]); doc.addFont(f, fam, sty); });
  const SERIF = fonts ? 'Spectral' : 'times', MONO = fonts ? 'Plex' : 'courier';
  const st = S.settings, c = clientById(inv.clientId) || {}, t = totals(inv), isQ = inv.quote || inv.kind === 'quote';
  const L = 17, RR = 193, W = RR - L;
  const red = [196, 0, 0], ink = [20, 20, 20], grey = [120, 120, 120], light = [170, 170, 170], rule = [228, 228, 228];
  const mono = (size, col = grey, bold) => { doc.setFont(MONO, bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...col); };
  const serif = (size, col = ink, bold) => { doc.setFont(SERIF, bold ? 'bold' : 'normal'); doc.setFontSize(size); doc.setTextColor(...col); };
  // small spaced-out caps label
  const label = (txt, x, y, col = red, align = 'left') => { mono(6.5, col); doc.setCharSpace(.55); doc.text(txt.toUpperCase(), x, y, { align }); doc.setCharSpace(0); };
  let y;
  const bottomAt = 252;
  const newPage = () => { doc.addPage(); y = 22; };

  // header
  const name = st.artBrand || st.business || st.name || 'Invoice';
  pdfSigil(doc, L, 13, 15, red);
  serif(25, ink, true); doc.text(name, L + 19.5, 22.5);
  if (st.artTagline) { mono(6.8, light); doc.setCharSpace(.6); doc.text(st.artTagline.toUpperCase(), L + 20, 28.2); doc.setCharSpace(0); }
  serif(30, red); doc.text(isQ ? 'Quote' : 'Invoice', RR, 23.5, { align: 'right' });
  mono(8.5, grey); doc.text(inv.number, RR, 30, { align: 'right' });
  doc.setDrawColor(...red); doc.setLineWidth(.3); doc.line(L, 38, RR, 38);

  // from / bill to / dates
  y = 46;
  const col2 = L + 51;
  label('From', L, y); label('Bill to', col2, y); label(isQ ? 'Valid' : 'Dates', RR, y, red, 'right');
  const from = [st.name, ...String(st.address || '').split('\n')].map(x => x.trim()).filter(Boolean);
  const fromSoft = [(st.artEmail || st.email || '').split(/[\s,;]+/)[0]].filter(Boolean);
  const to = [c.name, c.contact && c.contact !== c.name ? 'FAO ' + c.contact : '', ...String(c.address || '').split('\n')].map(x => (x || '').trim()).filter(Boolean);
  const lh = 4.7;
  let yy = y + 5.5;
  serif(10, ink); from.forEach(l => { doc.text(l, L, yy); yy += lh; });
  serif(10, grey); fromSoft.forEach(l => { doc.text(l, L, yy); yy += lh; });
  const hFrom = yy;
  yy = y + 5.5; serif(10, ink);
  to.forEach(l => { doc.text(doc.splitTextToSize(l, 52)[0], col2, yy); yy += lh; });
  if (c.email) { serif(10, grey); doc.text(c.email, col2, yy); yy += lh; }
  const hTo = yy;
  yy = y + 5.5;
  serif(10, ink); doc.text(`Issued ${fmtDate(inv.date)}`, RR, yy, { align: 'right' }); yy += lh;
  const dueTxt = fmtDate(inv.due), pre = isQ ? 'Until ' : 'Due ';
  serif(10, ink, true); doc.text(dueTxt, RR, yy, { align: 'right' });
  const dw = doc.getTextWidth(dueTxt); serif(10, ink); doc.text(pre, RR - dw, yy, { align: 'right' }); yy += lh;
  if (st.vatReg && st.vatNo) { serif(10, grey); doc.text('VAT ' + st.vatNo, RR, yy, { align: 'right' }); yy += lh; }
  y = Math.max(hFrom, hTo, yy) + 9;

  // line items
  const cQty = 133, cRate = 162;
  const thead = () => {
    mono(6.5, light); doc.setCharSpace(.55);
    doc.text('DESCRIPTION', L, y); doc.text('QTY', cQty, y, { align: 'right' }); doc.text('RATE', cRate, y, { align: 'right' }); doc.text('AMOUNT', RR, y, { align: 'right' });
    doc.setCharSpace(0);
    y += 3; doc.setDrawColor(...ink); doc.setLineWidth(.3); doc.line(L, y, RR, y); y += 6.5;
  };
  thead();
  inv.items.forEach((l, i) => {
    // "LED tech, First Direct Arena, 11–12 Dec 2026" -> main line + smaller detail line
    const d = String(l.desc || ''), k = d.indexOf(', ');
    const main = k > 0 ? d.slice(0, k) : d, sub = k > 0 ? d.slice(k + 2) : '';
    serif(10.5, ink); const ml = doc.splitTextToSize(main, cQty - L - 14);
    serif(8.5, grey); const sl = sub ? doc.splitTextToSize(sub, cQty - L - 14) : [];
    const h = ml.length * 4.8 + sl.length * 4;
    if (y + h > bottomAt - 20) { newPage(); thead(); }
    serif(10.5, ink); doc.text(ml, L, y);
    doc.text(String(+l.qty % 1 ? (+l.qty).toFixed(2) : +l.qty), cQty, y, { align: 'right' });
    doc.text(money(l.rate), cRate, y, { align: 'right' });
    doc.text(money((+l.qty || 0) * (+l.rate || 0)), RR, y, { align: 'right' });
    if (sl.length) { serif(8.5, grey); doc.text(sl, L, y + ml.length * 4.8 - .6); }
    y += h + 3.2;
    const last = i === inv.items.length - 1;
    doc.setDrawColor(...(last ? ink : rule)); doc.setLineWidth(last ? .3 : .2); doc.line(L, y - 2.2, RR, y - 2.2);
    y += 4.5;
  });

  // totals
  if (y > bottomAt - 22) newPage();
  y += 2;
  if (t.vat) {
    mono(8.5, grey); doc.text('Subtotal', cRate - 18, y, { align: 'right' }); serif(10.5, ink); doc.text(money(t.sub), RR, y, { align: 'right' }); y += 5.5;
    mono(8.5, grey); doc.text(`VAT ${inv.vatRate}%`, cRate - 18, y, { align: 'right' }); serif(10.5, ink); doc.text(money(t.vat), RR, y, { align: 'right' }); y += 8;
  }
  serif(26, ink); doc.text(money(t.total), RR, y + 3, { align: 'right' });
  const tw = doc.getTextWidth(money(t.total));
  label(isQ ? 'Total' : 'Total due', RR - tw - 12, y + 1.5, red, 'right');
  y += 14;

  // notes under the total
  if (inv.notes) {
    serif(9.5, grey); const nl = doc.splitTextToSize(inv.notes, W * .62);
    if (y + nl.length * 4.4 > bottomAt - 4) newPage();
    label('Notes', L, y); doc.setFont(SERIF, 'normal'); doc.setFontSize(9.5); doc.setTextColor(...grey);
    doc.text(nl, L, y + 5); y += 5 + nl.length * 4.4 + 4;
  }
  if (inv.licence) {
    serif(9.5, grey); const ll = doc.splitTextToSize(inv.licence, W * .62);
    if (y + ll.length * 4.4 > bottomAt - 4) newPage();
    label('Licence', L, y); serif(9.5, grey);
    doc.text(ll, L, y + 5); y += 5 + ll.length * 4.4 + 4;
  }

  // bottom block: how to pay (or quote terms)
  if (y > bottomAt - 4) newPage();
  const by = Math.max(y, bottomAt);
  if (!isQ) {
    const bankLine = [st.bankName, st.accName].filter(Boolean).join(' · ');
    const accLine = [st.sortCode, st.accNo].filter(Boolean).join(' · ');
    if (bankLine || accLine) {
      label('Pay by bank transfer', L, by);
      mono(9, ink); let ly = by + 5.5;
      if (bankLine) { doc.text(bankLine, L, ly); ly += 4.8; }
      if (accLine) { doc.text(accLine, L, ly); ly += 4.8; }
      mono(9, ink); doc.text('Reference ', L, ly); const rw = doc.getTextWidth('Reference ');
      mono(9, ink, true); doc.text(inv.number, L + rw, ly);
    }
  } else {
    label('Terms', L, by);
    serif(9.5, grey); doc.text(doc.splitTextToSize(`Valid until ${fmtDate(inv.due)}.${inv.terms ? ' ' + inv.terms : ''}`, W * .55), L, by + 5.5);
  }
  if (st.artFooter && !isQ) { serif(10, grey); doc.text(st.artFooter, RR, by + 15, { align: 'right' }); }

  // foot of every page
  const pages = doc.getNumberOfPages();
  for (let pg = 1; pg <= pages; pg++) {
    doc.setPage(pg);
    const foot = [st.artWebsite ? st.artWebsite.replace(/^https?:\/\//, '').replace(/\/$/, '') : (name), pages > 1 ? `${pg} / ${pages}` : ''].filter(Boolean).join('   ·   ');
    mono(6.5, [190, 190, 190]); doc.setCharSpace(.7); doc.text(foot.toUpperCase(), 105, 287, { align: 'center' }); doc.setCharSpace(0);
  }
  return doc;
}

async function deliver(inv, c) {
  const st = S.settings, doc = await buildPdf(inv), fname = `${inv.number}.pdf`;
  const subject = fill(st.subject, inv), body = fill(st.body, inv);
  if (st.scriptUrl) {
    // text/plain body on purpose, keeps it a simple request so no cors preflight
    const res = await fetch(st.scriptUrl, {
      method: 'POST',
      body: JSON.stringify({
        token: st.scriptToken, to: c.email, cc: c.cc || '', bcc: st.bccSelf && st.email ? st.email : '',
        subject, body, ...sender(inv),
        filename: fname, pdf: doc.output('datauristring').split(',').pop()
      })
    });
    const j = await res.json().catch(() => ({ ok: false, error: 'Odd reply from the mail script. Check the URL.' }));
    if (!j.ok) throw new Error(j.error || 'Mail script refused');
    if (j.warn) setTimeout(() => toast(j.warn, 8000), 2600);
    return 'email';
  }
  // no script: share sheet, email copied so it can be pasted
  const file = new File([doc.output('blob')], fname, { type: 'application/pdf' });
  try { await navigator.clipboard.writeText(c.email); } catch (e) { /* meh */ }
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title: subject, text: body });
    return 'share';
  }
  doc.save(fname);
  location.href = `mailto:${c.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body + '\n\n(PDF attached)')}`;
  return 'mailto';
}

// ---------- work / jobs ----------
const JOB_STATUS = [['pencil', 'Pencilled'], ['confirmed', 'Confirmed'], ['done', 'Done'], ['cancelled', 'Cancelled']];
const jobEnd = j => j.end && j.end >= j.start ? j.end : j.start;
function jobDays(j) { const out = []; for (let d = j.start; d <= jobEnd(j) && out.length < 366; d = addDays(d, 1)) out.push(d); return out; }
function jobHours(j) {
  if (j.allDay || !j.call || !j.finish) return 0;
  const [a, b] = [j.call, j.finish].map(t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; });
  return ((b - a + 1440) % 1440 || 1440) / 60;
}
const jobClient = j => clientById(j.clientId) || {};
// hours a day covers before overtime. half day = half of it
function dayLen(j) { const v = +j.dayHours || +jobClient(j).dayHours || +S.settings.dayHours || 10; return j.rateType === 'half' ? v / 2 : v; }
function otRateOf(j) {
  if (+j.otRate) return +j.otRate;
  if (+jobClient(j).otRate) return +jobClient(j).otRate;
  const st = S.settings;
  if (st.otMode === 'fixed') return +st.otRate || 0;
  if (st.otMode === 'none') return 0;
  return r2((+j.rate || 0) / dayLen(j) * ({ x1: 1, 'x1.5': 1.5, x2: 2 }[st.otMode] || 1.5));
}
// overtime hours per day
const jobOT = j => (j.rateType === 'day' || j.rateType === 'half') && !j.allDay && otRateOf(j) ? Math.max(0, r2(jobHours(j) - dayLen(j))) : 0;
const jobExtras = j => r2((+j.perDiem || 0) * jobDays(j).length + (+j.travel || 0) + (+j.parking || 0) + (+j.hotel || 0) + (+j.other || 0));
function jobBase(j) {
  const r = +j.rate || 0, n = jobDays(j).length;
  if (j.rateType === 'hour') return r2(r * jobHours(j) * n);
  if (j.rateType === 'fixed') return r2(r);
  return r2(r * n);
}
const jobOTPay = j => r2(jobOT(j) * jobDays(j).length * otRateOf(j));
const jobAmount = j => r2(jobBase(j) + jobOTPay(j) + jobExtras(j));
// done = marked done, or confirmed and already finished
const jobDone = j => j.status === 'done' || (j.status === 'confirmed' && jobEnd(j) < today());
// still to do: not cancelled, not marked done, not invoiced
const jobOpen = j => j.status !== 'cancelled' && j.status !== 'done' && !j.invoiceId;
const sortJobs = a => a.sort((x, y) => x.start.localeCompare(y.start) || (x.call || '').localeCompare(y.call || ''));
// 1–2 Dec 2026 / 30 Nov – 2 Dec 2026
function jobRange(j) {
  const a = j.start, b = jobEnd(j);
  if (a === b) return fmtDate(a);
  const [da, ma, ya] = fmtDate(a).split(' '), [db_, mb, yb] = fmtDate(b).split(' ');
  if (ya === yb && ma === mb) return `${da}–${db_} ${mb} ${yb}`;
  if (ya === yb) return `${da} ${ma} – ${db_} ${mb} ${yb}`;
  return `${fmtDate(a)} – ${fmtDate(b)}`;
}
function jobWhen(j) {
  return jobRange(j) + (j.allDay ? '' : ` · ${j.call || '?'}–${j.finish || '?'}`);
}
function jobRow(j) {
  const c = clientById(j.clientId), st = j.invoiceId ? 'invoiced' : jobDone(j) && j.status !== 'done' ? 'done' : j.status;
  return `<div class="item" data-act="openJob" data-id="${j.id}">
    <div><b>${esc(c ? c.name : 'No client')}</b>${j.title ? ` <span class="muted">${esc(j.title)}</span>` : ''}${artOn() ? ' ' + kindTag(j) : ''}${j.briefNew ? ' <span class="tag sent">New info</span>' : ''}
      <div class="mono muted">${isArt(j) ? 'Due ' + fmtDate(jobEnd(j)) : jobWhen(j)}${j.venue ? ' · ' + esc(j.venue) : ''}</div></div>
    <div class="right"><div class="amt">${+j.rate ? money(jobAmount(j)) : ''}</div><span class="tag ${{ pencil: 'draft', confirmed: 'sent', done: 'paid', invoiced: 'paid', cancelled: 'overdue' }[st]}">${st === 'pencil' ? 'pencil' : st}</span></div>
  </div>`;
}
function readyToInvoice() {
  const by = {};
  S.jobs.filter(j => jobDone(j) && !j.invoiceId && +j.rate).forEach(j => { const k = j.clientId + '|' + (isArt(j) ? 'art' : 'tech'); (by[k] = by[k] || []).push(j); });
  return Object.entries(by).map(([k, jobs]) => { const [cid, kind] = k.split('|');
    return { clientId: cid, kind, name: (clientById(cid) || {}).name || 'No client', jobs: sortJobs(jobs), amt: r2(sum(jobs.map(jobAmount)) - sum(jobs.map(j => sum(depInvs(j).map(i => totals(i).sub))))) }; });
}

// ---------- deposits (art) ----------
const depPct = j => j.deposit === '' || j.deposit == null ? +S.settings.artDeposit || 0 : +j.deposit || 0;
const depAmount = j => r2(jobBase(j) * depPct(j) / 100);
const depInvs = j => S.invoices.filter(i => i.depositFor === j.id);
// confirmed art jobs with a fee and no deposit invoice yet
const depositsDue = () => S.jobs.filter(j => isArt(j) && j.status === 'confirmed' && !j.invoiceId && +j.rate && depPct(j) > 0 && !depInvs(j).length && !j.noDeposit && !jobDone(j));
function depositInvoice(j) {
  const inv = blankInvoice(j.clientId);
  inv.kind = 'art'; inv.depositFor = j.id;
  inv.items = [{ desc: `Deposit (${depPct(j)}%), commission: ${j.title || 'artwork'}`, qty: 1, rate: depAmount(j) }];
  inv.notes = `Balance of ${money(jobBase(j) - depAmount(j))} due on delivery.`;
  return inv;
}

let cj = null;
function jobSheet(arg, date) {
  const last = S.jobs.length ? S.jobs[S.jobs.length - 1] : null;
  cj = arg && typeof arg === 'object' ? arg : arg ? { ...S.jobs.find(j => j.id === arg) } : {
    id: uid(), clientId: last ? last.clientId : (S.clients.length === 1 ? S.clients[0].id : ''), title: '', venue: '',
    start: date || today(), end: date || today(), allDay: false, call: '08:00', finish: '18:00',
    rate: S.settings.dayRate || '', rateType: 'day', status: 'confirmed', notes: ''
  };
  if (!arg) { const c = clientById(cj.clientId); if (c && +c.dayRate) cj.rate = c.dayRate; if (isArt(c)) Object.assign(cj, { kind: 'art', rateType: 'fixed', allDay: true, rate: '' }); }
  const isNew = !S.jobs.some(j => j.id === cj.id);
  // seen it now
  if (cj.briefNew) { cj.briefNew = false; const sj = S.jobs.find(j => j.id === cj.id); if (sj) { sj.briefNew = false; save('jobs'); } }
  const deps = depInvs(cj), art = isArt(cj);
  const opts = [...S.clients].sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${c.id}" ${c.id === cj.clientId ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  const inv = cj.invoiceId && S.invoices.find(i => i.id === cj.invoiceId);
  openSheet(`
    ${head(isNew ? 'New job' : 'Job')}
    <label>Who for<select id="jClient">${cj.clientId ? '' : '<option value="">Pick a client</option>'}${opts}<option value="__new">+ New client</option></select></label>
    ${artOn() || art ? `<label>Type<select id="jKind"><option value="tech">Technical</option><option value="art" ${art ? 'selected' : ''}>Art commission</option></select></label>` : ''}
    <label>What<input id="jTitle" value="${esc(cj.title)}" placeholder="e.g. LED tech, video op, show call"></label>
    <label>Where<input id="jVenue" value="${esc(cj.venue)}" placeholder="Venue or address"></label>
    <div class="grid2">
      <label>From<input id="jStart" type="date" value="${cj.start}"></label>
      <label>To<input id="jEnd" type="date" value="${jobEnd(cj)}"></label>
    </div>
    <label class="check"><input type="checkbox" id="jAll" ${cj.allDay ? 'checked' : ''}>All day (no set times)</label>
    <div class="grid2" id="jTimes" ${cj.allDay ? 'hidden' : ''}>
      <label>Call time<input id="jCall" type="time" value="${cj.call || ''}"></label>
      <label>Finish<input id="jFinish" type="time" value="${cj.finish || ''}"></label>
    </div>
    <div class="grid2">
      <label><span id="jRateL">${art ? 'Fee' : 'Rate'}</span> £<input id="jRate" type="number" inputmode="decimal" step="any" value="${esc(cj.rate)}"></label>
      <label>Per<select id="jType">${[['day', 'Day'], ['half', 'Half day'], ['hour', 'Hour'], ['fixed', 'Whole job']].map(([k, l]) => `<option value="${k}" ${cj.rateType === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    </div>
    <p class="hint" id="jSum"></p>
    <div id="jArt" ${art ? '' : 'hidden'}>
      <div class="grid2">
        <label>Deposit %<input id="jDep" type="number" inputmode="decimal" step="any" value="${esc(cj.deposit ?? '')}" placeholder="${esc(S.settings.artDeposit || 0)}"></label>
        <label>&nbsp;<span class="hint" id="jDepH" style="display:block;margin-top:10px"></span></label>
      </div>
      <label>Licence<textarea id="jLic" rows="3" placeholder="How they can use the work">${esc(cj.licence || '')}</textarea></label>
      ${deps.length ? `<p class="hint">Deposit: ${deps.map(i => `<a href="#" data-act="openInv" data-id="${i.id}" class="red">${esc(i.number)}</a> ${money(totals(i).sub)} (${statusOf(i)})`).join(', ')}. Comes off the final invoice.</p>`
        : !isNew && +cj.rate && depPct(cj) ? `<div class="actions"><button class="btn ghost sm" data-act="depInv" data-id="${cj.id}">Deposit invoice</button></div>` : ''}
    </div>
    <details class="more" id="jOtW" ${art ? 'hidden' : ''} ${+cj.dayHours || +cj.otRate ? 'open' : ''}><summary>Overtime</summary>
      <div class="grid2">
        <label>Hours in a day<input id="jDayH" type="number" inputmode="decimal" step="any" value="${esc(cj.dayHours || '')}"></label>
        <label>Overtime £/hr<input id="jOt" type="number" inputmode="decimal" step="any" value="${esc(cj.otRate || '')}"></label>
      </div>
      <p class="hint" id="jOtHint"></p>
    </details>
    <details class="more" ${jobExtras(cj) ? 'open' : ''}><summary>Extras</summary>
      <div class="grid2">
        <label>Per diem £/day<input id="jPd" type="number" inputmode="decimal" step="any" value="${esc(cj.perDiem || '')}"></label>
        <label>Travel £<input id="jTravel" type="number" inputmode="decimal" step="any" value="${esc(cj.travel || '')}"></label>
        <label>Parking £<input id="jParking" type="number" inputmode="decimal" step="any" value="${esc(cj.parking || '')}"></label>
        <label>Hotel £<input id="jHotel" type="number" inputmode="decimal" step="any" value="${esc(cj.hotel || '')}"></label>
        <label>Other £<input id="jOther" type="number" inputmode="decimal" step="any" value="${esc(cj.other || '')}"></label>
        <label>What's other<input id="jOtherD" value="${esc(cj.otherDesc || '')}" placeholder="e.g. Kit hire"></label>
      </div>
      <p class="hint">Added to the invoice as their own lines.</p>
    </details>
    <details class="more" id="jDayW" ${art ? 'hidden' : ''} ${cj.contact || cj.phone || cj.parkInfo || cj.kit || cj.running ? 'open' : ''}><summary>On the day</summary>
      <div class="grid2">
        <label>Contact<input id="jContact" value="${esc(cj.contact || '')}" placeholder="Name"></label>
        <label>Their phone<input id="jPhone" type="tel" value="${esc(cj.phone || '')}"></label>
      </div>
      <label>Parking / access<input id="jPark" value="${esc(cj.parkInfo || '')}" placeholder="e.g. Stage door, loading bay B"></label>
      <label>Kit to bring<textarea id="jKit" rows="2">${esc(cj.kit || '')}</textarea></label>
      <label>Running order / crew<textarea id="jRun" rows="3">${esc(cj.running || '')}</textarea></label>
      ${cj.phone ? `<p><a class="red" href="tel:${esc(cj.phone.replace(/\s/g, ''))}">Call ${esc(cj.contact || cj.phone)}</a></p>` : ''}
      <p class="hint">Goes in the calendar event too.</p>
    </details>
    <label>Status<select id="jStatus">${JOB_STATUS.map(([k, l]) => `<option value="${k}" ${cj.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
    ${briefHtml(cj.brief, cj.facts, true)}
    <label>Notes<textarea id="jNotes" rows="2" placeholder="Contact on the day, parking, kit, PO number">${esc(cj.notes)}</textarea></label>
    <p class="small red" id="jClash"></p>
    ${inv ? `<p class="hint">On invoice <a href="#" data-act="openInv" data-id="${inv.id}" class="red">${esc(inv.number)}</a>.</p>` : ''}
    <div class="actions">
      <button class="btn solid" data-act="saveJob">Save</button>
      ${cj.thread ? `<button class="btn ghost" data-act="enqMail" data-id="${esc(cj.thread)}">Email</button>` : ''}
      ${isNew ? '' : '<button class="btn ghost" data-act="dupJob">Copy to another day</button><button class="btn ghost danger" data-act="delJob">Delete</button>'}
    </div>
  `, () => {
    const upd = () => {
      readJob();
      const n = jobDays(cj).length, h = jobHours(cj), ot = jobOT(cj), ex = jobExtras(cj);
      const parts = [+cj.rate ? money(jobBase(cj)) : '', ot ? `${r2(ot * n)}h OT ${money(jobOTPay(cj))}` : '', ex ? `extras ${money(ex)}` : ''].filter(Boolean);
      $('#jSum').textContent = isArt(cj) && cj.rateType === 'fixed' ? (+cj.rate ? `Commission fee ${money(jobAmount(cj))}` : '') : `${n} day${n === 1 ? '' : 's'}${h ? `, ${r2(h)}h a day` : ''}${parts.length ? ' · ' + parts.join(' + ') + (parts.length > 1 ? ` = ${money(jobAmount(cj))}` : '') : ''}`;
      const dl = dayLen({ ...cj, dayHours: 0 }), auto = otRateOf({ ...cj, otRate: 0 });
      $('#jDayH').placeholder = String(+jobClient(cj).dayHours || +S.settings.dayHours || 10);
      $('#jOt').placeholder = auto ? String(auto) : 'none';
      $('#jOtHint').textContent = cj.rateType === 'hour' || cj.rateType === 'fixed' ? 'Overtime only applies to day and half-day rates.'
        : `Blank = your usual: ${dl}h ${cj.rateType === 'half' ? 'half ' : ''}day, then ${auto ? money(auto) + '/hr' : 'no overtime'}.`;
      const cl = cj.status === 'cancelled' ? [] : clashes(cj.start, jobEnd(cj), cj.id);
      $('#jClash').textContent = cl.length && !isArt(cj) ? 'Clashes with ' + clashText(cl) : '';
      $('#jDepH').textContent = isArt(cj) && +cj.rate && depPct(cj) ? `${money(depAmount(cj))} up front` : '';
    };
    if ($('#jKind')) $('#jKind').onchange = () => {
      const a = $('#jKind').value === 'art';
      $('#jArt').hidden = !a; $('#jOtW').hidden = a; $('#jDayW').hidden = a; $('#jRateL').textContent = a ? 'Fee' : 'Rate';
      if (a) { $('#jType').value = 'fixed'; $('#jAll').checked = true; $('#jTimes').hidden = true; }
      upd();
    };
    $('#jDep').oninput = upd;
    $('#jAll').onchange = () => { $('#jTimes').hidden = $('#jAll').checked; upd(); };
    $('#jStart').onchange = () => { if ($('#jEnd').value < $('#jStart').value) $('#jEnd').value = $('#jStart').value; upd(); };
    ['jEnd', 'jCall', 'jFinish', 'jRate', 'jType', 'jDayH', 'jOt', 'jPd', 'jTravel', 'jParking', 'jHotel', 'jOther'].forEach(id => $('#' + id).oninput = upd);
    $('#jType').onchange = upd;
    $('#jClient').onchange = e => {
      const c = clientById(e.target.value);
      if (c && isNew && +c.dayRate && (!+$('#jRate').value || +$('#jRate').value === +S.settings.dayRate)) { $('#jRate').value = c.dayRate; upd(); }
      if (e.target.value === '__new') { readJob(); clientSheet(null, c => { cj.clientId = c.id; jobSheet(cj); }, () => jobSheet(cj)); } };
    upd();
  });
}
function readJob() {
  const v = $('#jClient').value;
  if (v !== '__new') cj.clientId = v;
  Object.assign(cj, {
    title: $('#jTitle').value.trim(), venue: $('#jVenue').value.trim(),
    start: $('#jStart').value || today(), end: $('#jEnd').value || $('#jStart').value || today(),
    allDay: $('#jAll').checked, call: $('#jCall').value, finish: $('#jFinish').value,
    rate: $('#jRate').value, rateType: $('#jType').value, status: $('#jStatus').value, notes: $('#jNotes').value.trim(),
    dayHours: $('#jDayH').value, otRate: $('#jOt').value,
    perDiem: $('#jPd').value, travel: $('#jTravel').value, parking: $('#jParking').value, hotel: $('#jHotel').value, other: $('#jOther').value, otherDesc: $('#jOtherD').value.trim(),
    contact: $('#jContact').value.trim(), phone: $('#jPhone').value.trim(), parkInfo: $('#jPark').value.trim(), kit: $('#jKit').value.trim(), running: $('#jRun').value.trim(),
    kind: $('#jKind') ? $('#jKind').value : cj.kind || 'tech', deposit: $('#jDep').value, licence: $('#jLic').value.trim()
  });
  if (cj.end < cj.start) cj.end = cj.start;
}

// invoice / quote lines for one job
function jobLines(j) {
    const days = jobDays(j).length, what = [j.title || 'Work', j.venue].filter(Boolean).join(', ');
    const when = jobRange(j), out = [];
    if (isArt(j) && j.rateType === 'fixed') out.push({ desc: `Commission: ${j.title || 'artwork'}, ${[j.venue, 'delivered ' + fmtDate(jobEnd(j))].filter(Boolean).join(', ')}`, qty: 1, rate: +j.rate });
    else if (j.rateType === 'hour') out.push({ desc: `${what}, ${when}`, qty: r2(jobHours(j) * days), rate: +j.rate });
    else if (j.rateType === 'fixed') out.push({ desc: `${what}, ${when}`, qty: 1, rate: +j.rate });
    else out.push({ desc: `${what}${j.rateType === 'half' ? ' (half day)' : ''}, ${when}`, qty: days, rate: +j.rate });
    const ot = jobOT(j);
    if (ot) out.push({ desc: `Overtime, ${when} (${r2(ot)}h a day over ${dayLen(j)}h)`, qty: r2(ot * days), rate: otRateOf(j) });
    if (+j.perDiem) out.push({ desc: `Per diem, ${when}`, qty: days, rate: +j.perDiem });
    if (+j.travel) out.push({ desc: `Travel, ${when}`, qty: 1, rate: +j.travel });
    if (+j.parking) out.push({ desc: `Parking, ${when}`, qty: 1, rate: +j.parking });
    if (+j.hotel) out.push({ desc: `Accommodation, ${when}`, qty: 1, rate: +j.hotel });
    if (+j.other) out.push({ desc: `${j.otherDesc || 'Other costs'}, ${when}`, qty: 1, rate: +j.other });
    return out;
  }

async function invoiceFromJobs(clientId, kind) {
  const jobs = readyToInvoice().find(r => r.clientId === clientId && (!kind || r.kind === kind));
  if (!jobs) return;
  const inv = blankInvoice(clientId);
  inv.kind = jobs.kind;
  inv.items = jobs.jobs.flatMap(jobLines);
  inv._jobs = jobs.jobs.map(j => j.id);
  if (jobs.kind === 'art') {
    inv.licence = jobs.jobs.map(j => j.licence).filter(Boolean).join('\n');
    for (const j of jobs.jobs) {
      // hand-made deposit invoice? offer to link it
      if (!depInvs(j).length) {
        const guess = S.invoices.find(i => i.clientId === j.clientId && !i.depositFor && i.status !== 'draft' && !S.jobs.some(x => x.invoiceId === i.id)
          && /deposit/i.test(i.notes + ' ' + i.items.map(l => l.desc).join(' ')));
        if (guess && await ask(`${guess.number} (${money(totals(guess).sub)}) for ${jobClient(j).name} mentions a deposit. Take it off this invoice?`, 'Take it off')) { guess.depositFor = j.id; save('invoices'); }
      }
      for (const d of depInvs(j)) {
        if (d.status !== 'paid' && !await ask(`Deposit ${d.number} (${money(totals(d).sub)}) isn't marked paid yet. Take it off anyway?`, 'Take it off')) continue;
        inv.items.push({ desc: `Less deposit paid, ${d.number}`, qty: 1, rate: -totals(d).sub });
      }
    }
  }
  invoiceSheet(inv);
}

// push work to google calendar through the helper script
let jobSyncT = null;
function queueJobSync() { clearTimeout(jobSyncT); jobSyncT = setTimeout(() => syncJobs(false), 2000); }
async function syncJobs(loud) {
  const st = S.settings;
  if (!st.scriptUrl) { if (loud) toast('Set up the Google script first (Settings)'); return; }
  const lo = addDays(today(), -60), hi = addDays(today(), 400), items = [];
  S.jobs.filter(j => st.workCal && j.status !== 'cancelled' && jobEnd(j) >= lo && j.start <= hi).forEach(j => {
    const c = clientById(j.clientId);
    const title = `${j.status === 'pencil' ? '(Pencil) ' : ''}${isArt(j) ? 'Art: ' : ''}${c ? c.name : 'Work'}${j.title ? ' – ' + j.title : ''}`;
    const desc = [j.title, +j.rate ? `${money(+j.rate)} per ${{ fixed: 'job', half: 'half day' }[j.rateType] || j.rateType}` : '',
      j.contact || j.phone ? `Contact: ${[j.contact, j.phone].filter(Boolean).join(' ')}` : '', j.parkInfo ? 'Parking: ' + j.parkInfo : '',
      j.kit ? 'Kit: ' + j.kit : '', j.running ? 'Running order:\n' + j.running : '', (j.facts || []).join('\n'), j.notes].filter(Boolean).join('\n');
    if (j.allDay || !j.call) items.push({ id: j.id, t: title, sd: j.start, ed: addDays(jobEnd(j), 1), all: true, loc: j.venue, desc });
    else jobDays(j).forEach(d => {
      const ed = j.finish && j.finish <= j.call ? addDays(d, 1) : d;
      items.push({ id: j.id + '_' + d, t: title, s: `${d}T${j.call}`, e: `${ed}T${j.finish || j.call}`, loc: j.venue, desc });
    });
  });
  try {
    const j = await callScript(st.scriptUrl, { token: st.scriptToken, titheJobs: { cal: st.workCalName || 'Work', items: items.slice(0, 300) } });
    if (!j.ok) throw new Error(j.error || 'Script said no');
    if (loud) toast(`Calendar synced · ${j.synced} event${j.synced === 1 ? '' : 's'}`);
  } catch (e) {
    toast(/Missing email|pdf/i.test(e.message) ? 'Your Google script needs the work calendar update (see README)' : 'Calendar sync failed. ' + e.message, 7000);
  }
}

// talk to the google script. html back = it wants authorising or isn't deployed right
async function callScript(url, body) {
  const res = await fetch(url, { method: 'POST', body: JSON.stringify(body) });
  const txt = await res.text();
  if (/^\s*</.test(txt)) {
    if (/authoriz|authoris|permission|sign in|accounts\.google/i.test(txt)) throw new Error('The Google script needs permission. Open it, run authorise and Allow, then Deploy → Manage deployments → New version.');
    throw new Error('The Google script sent back an error page. Check the URL, and that it\'s deployed with access set to Anyone.');
  }
  try { return JSON.parse(txt); } catch (e) { throw new Error('Odd reply from the Google script.'); }
}

// ---------- possible work from email ----------
const MONTHS3 = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAYS3 = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const GENERIC = /^(gmail|googlemail|hotmail|outlook|live|yahoo|icloud|me|aol|btinternet|sky|virginmedia|protonmail|proton)\./i;
const MON_RE = '(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*';

function hm(h, m, ap) {
  h = +h; m = +(m || 0);
  if (ap) { ap = ap.toLowerCase(); if (ap === 'pm' && h < 12) h += 12; if (ap === 'am' && h === 12) h = 0; }
  return h < 24 && m < 60 ? `${pad(h)}:${pad(m)}` : '';
}

// newsletters, receipts, deliveries etc
const NOT_WORK = { from: /no-?reply|do-?not-?reply|notifications?@|mailer|newsletter|marketing|amazon|paypal|ebay|deliveroo|ubereats|royalmail|dpd|evri|hermes|parcelforce/i,
  subj: /\b(order|shipped|dispatched|delivery|delivered|receipt|payment|statement|password|verify|verification|newsletter|sale|discount|subscription|renewal)\b/i };
const quoteless = b => String(b || '').split(/\n(?:On .{5,120}wrote:|-{3,}\s*Original Message|From: .+\nSent: )/)[0];

// ---- date finder for enquiries ----
// returns {start, end, days} for the job the email is about, or null
const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, couple: 2 };
function findDates(txt, base) {
  const yr = +base.slice(0, 4);
  const monI = w => MONTHS3.indexOf(String(w).slice(0, 3).toLowerCase());
  const dayI = w => DAYS3.indexOf(String(w).slice(0, 3).toLowerCase());
  const valid = (y, mi, d) => mi >= 0 && mi < 12 && d >= 1 && d <= new Date(y, mi + 1, 0).getDate();
  // no year given -> this year, or next if it's already been
  const mk = (d, mi, y) => {
    d = +d;
    if (y) { y = +y < 100 ? 2000 + +y : +y; return valid(y, mi, d) ? `${y}-${pad(mi + 1)}-${pad(d)}` : null; }
    let c = valid(yr, mi, d) ? `${yr}-${pad(mi + 1)}-${pad(d)}` : null;
    if (c && c < addDays(base, -7)) c = valid(yr + 1, mi, d) ? `${yr + 1}-${pad(mi + 1)}-${pad(d)}` : null;
    return c;
  };
  const wdNext = (want, from, incl) => { let d = incl ? from : addDays(from, 1); for (let i = 0; i < 7; i++) { if (new Date(d + 'T12:00').getDay() === want) return d; d = addDays(d, 1); } return d; };
  // "friday 12th" with no month: the next 12th that falls on a friday (or just the next 12th)
  const domNext = (n, want) => {
    let d = base;
    for (let i = 0; i < 400; i++) { if (+d.slice(8) === +n && (want < 0 || new Date(d + 'T12:00').getDay() === want)) return d; d = addDays(d, 1); }
    return want >= 0 ? domNext(n, -1) : null;
  };

  const spans = [], used = [];
  const free = (i, j) => !used.some(([a, b]) => i < b && j > a);
  const take = (src, flags, fn) => {
    const re = new RegExp(src, flags || 'gi'); let m;
    while ((m = re.exec(txt))) {
      if (!m[0]) { re.lastIndex++; continue; }
      const i = m.index, j = i + m[0].length;
      if (!free(i, j)) continue;
      const r = fn(m);
      if (r && r.s) { r.i = i; r.j = j; if (!r.e || r.e < r.s) r.e = r.s; spans.push(r); used.push([i, j]); }
    }
  };
  const ORD = '(?:st|nd|rd|th)?';
  const SEP = '\\s*(?:-|–|—|to|until|till|thru|through)\\s*';
  const LSEP = '\\s*(?:,|&|and|\\+|\\/)\\s*';
  const WDN = '(?:mon|tues?|wed(?:nes)?|thu(?:rs?)?|fri|sat(?:ur)?|sun)(?:day)?\\.?';
  const WD = `(?:${WDN}\\s+)?(?:the\\s+)?`;
  const MON = MON_RE;
  const YR = '(?:,?\\s+(\\d{4}))?';
  const listOf = (nums, mi, y) => { const ds = nums.map(n => mk(n, mi, y)).filter(Boolean).sort(); return ds.length ? { s: ds[0], e: ds[ds.length - 1], list: ds } : null; };

  // 30th dec - 2nd jan
  take(`\\b${WD}(\\d{1,2})${ORD}\\s+(?:of\\s+)?${MON}${SEP}${WD}(\\d{1,2})${ORD}\\s+(?:of\\s+)?${MON}${YR}`, 'gi', m => {
    const s = mk(m[1], monI(m[2]), m[5]); let e = mk(m[3], monI(m[4]), m[5]);
    if (s && e && e < s) e = mk(m[3], monI(m[4]), +s.slice(0, 4) + 1);
    return { s, e };
  });
  // december 30 - january 2
  take(`\\b${MON}\\s+(\\d{1,2})${ORD}${SEP}${MON}\\s+(\\d{1,2})${ORD}${YR}`, 'gi', m => {
    const s = mk(m[2], monI(m[1]), m[5]); let e = mk(m[4], monI(m[3]), m[5]);
    if (s && e && e < s) e = mk(m[4], monI(m[3]), +s.slice(0, 4) + 1);
    return { s, e };
  });
  // 12th-14th december
  take(`\\b${WD}(\\d{1,2})${ORD}${SEP}${WD}(\\d{1,2})${ORD}\\s+(?:of\\s+)?${MON}${YR}`, 'gi', m => ({ s: mk(m[1], monI(m[3]), m[4]), e: mk(m[2], monI(m[3]), m[4]) }));
  // 12th, 13th and 14th december
  take(`\\b${WD}(\\d{1,2})${ORD}((?:${LSEP}${WD}\\d{1,2}${ORD})+)\\s+(?:of\\s+)?${MON}${YR}`, 'gi', m => listOf([m[1], ...m[2].match(/\d{1,2}(?!\d)/g)], monI(m[3]), m[4]));
  // december 12-14
  take(`\\b${MON}\\s+(\\d{1,2})${ORD}${SEP}(\\d{1,2})${ORD}\\b${YR}`, 'gi', m => ({ s: mk(m[2], monI(m[1]), m[4]), e: mk(m[3], monI(m[1]), m[4]) }));
  // december 12, 13 and 14
  take(`\\b${MON}\\s+(\\d{1,2})${ORD}((?:${LSEP}\\d{1,2}${ORD}(?![\\d:.]))+)${YR}`, 'gi', m => listOf([m[2], ...m[3].match(/\d{1,2}(?!\d)/g)], monI(m[1]), m[4]));
  // 12/12 - 14/12
  take('\\b(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?' + SEP + '(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?\\b', 'gi', m => {
    const s = mk(m[1], +m[2] - 1, m[3]); let e = mk(m[4], +m[5] - 1, m[6] || m[3]);
    if (s && e && e < s) e = mk(m[4], +m[5] - 1, +s.slice(0, 4) + 1);
    return { s, e };
  });
  // 12-14/12
  take('\\b(\\d{1,2})' + SEP + '(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?\\b', 'gi', m => ({ s: mk(m[1], +m[3] - 1, m[4]), e: mk(m[2], +m[3] - 1, m[4]) }));
  // single dates
  take(`\\b${WD}(\\d{1,2})${ORD}\\s+(?:of\\s+)?${MON}${YR}`, 'gi', m => ({ s: mk(m[1], monI(m[2]), m[3]) }));
  take(`\\b${MON}\\s+(\\d{1,2})${ORD}(?![\\d:.])\\b${YR}`, 'gi', m => ({ s: mk(m[2], monI(m[1]), m[3]) }));
  take('\\b(\\d{1,2})\\/(\\d{1,2})(?:\\/(\\d{2,4}))?\\b', 'g', m => +m[2] <= 12 ? { s: mk(m[1], +m[2] - 1, m[3]) } : null);
  // fri 12th - sun 14th (no month)
  take(`\\b(${WDN})\\s+(?:the\\s+)?(\\d{1,2})${ORD}${SEP}(${WDN})\\s+(?:the\\s+)?(\\d{1,2})${ORD}\\b(?!\\s*(?:[:.]\\d|am|pm))`, 'gi', m => {
    const s = domNext(m[2], dayI(m[1])); if (!s) return null;
    let e = s; for (let k = 0; k < 14; k++) { e = addDays(s, k); if (+e.slice(8) === +m[4]) break; }
    return { s, e };
  });
  // friday 12th, saturday 13th
  take(`\\b(${WDN})\\s+(?:the\\s+)?(\\d{1,2})(st|nd|rd|th)?\\b(?!\\s*(?:[:.]\\d|am|pm|\\/|%|£))`, 'gi', m => ({ s: domNext(m[2], dayI(m[1])) }));
  // on the 12th
  take('\\b(?:on|from|for|starting|start|do|doing|cover|covering|free|available|about|around|until|till|by|over|booked|book|need you|work|working)\\s+(?:on\\s+)?the\\s+(\\d{1,2})(?:st|nd|rd|th)\\b(?!\\s+floor)', 'gi', m => ({ s: domNext(m[1], -1) }));
  // this/next weekend
  take('\\b(this|next|the|over the)\\s+weekend\\b', 'gi', m => {
    let s = wdNext(6, base, true);
    if (/next/i.test(m[1]) && (new Date(s + 'T12:00') - new Date(base + 'T12:00')) / 864e5 < 5) s = addDays(s, 7);
    return { s, e: addDays(s, 1) };
  });
  // friday to sunday / fri-sun / friday and saturday
  take(`\\b(?:(this|next|on|from)\\s+)?(${WDN})\\s*(?:-|–|to|until|till|through|and|&|\\+)\\s*(${WDN})\\b`, 'gi', m => {
    let s = wdNext(dayI(m[2]), base, false);
    if (/next/i.test(m[1] || '') && (new Date(s + 'T12:00') - new Date(base + 'T12:00')) / 864e5 < 3) s = addDays(s, 7);
    return { s, e: wdNext(dayI(m[3]), s, true) };
  });
  // this friday / next tuesday / on monday
  take(`\\b(this|next|on|from|for)\\s+(${WDN})(?!\\s+(?:the\\s+)?\\d)`, 'gi', m => {
    let s = wdNext(dayI(m[2]), base, false);
    if (/next/i.test(m[1]) && (new Date(s + 'T12:00') - new Date(base + 'T12:00')) / 864e5 < 3) s = addDays(s, 7);
    return { s };
  });
  take('\\b(tomorrow)\\b', 'gi', () => ({ s: addDays(base, 1) }));

  const lo = today(), hi = addDays(today(), 400);
  const ok = spans.filter(x => x.s >= lo && x.s <= hi).sort((a, b) => a.i - b.i);
  if (!ok.length) return null;
  // the job = earliest date mentioned
  const firstSpan = ok.reduce((a, b) => b.s < a.s ? b : a);
  let start = firstSpan.s, end = firstSpan.e, list = firstSpan.list || null;

  // separate mentions close by ("get in fri 12th, show sat 13th, out sun 14th") join up
  if (!list && end === start) {
    const near = ok.filter(x => x !== firstSpan && x.s > start && x.s <= addDays(start, 7) && Math.abs(x.i - firstSpan.i) < 160);
    if (near.length) {
      const all = [start, ...near.map(x => x.s), ...near.map(x => x.e)].sort();
      end = all[all.length - 1];
      list = [...new Set([start, ...near.flatMap(x => x.list || [x.s])])].sort();
    }
  }

  // "3 days", "a two-day install", "for a couple of days"
  if (end === start) {
    const dm = /\b(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|couple)(?:\s+of)?[\s-]*days?\b/i.exec(txt);
    if (dm) { const n = +dm[1] || NUMW[dm[1].toLowerCase()]; if (n >= 2 && n <= 30) end = addDays(start, n - 1); }
  }
  // only keep the day list if it has gaps
  let gaps = null;
  if (list && list.length > 1) { const span = Math.round((new Date(end + 'T12:00') - new Date(start + 'T12:00')) / 864e5) + 1; if (span > list.length) gaps = list; }
  return { start, end, days: gaps };
}

function parseEnquiry(e) {
  const arts = artAddrs();
  const kind = e.art || (arts.length && String(e.to || '').split(/[,;]/).some(a => arts.includes(gkey(a)))) ? 'art' : 'tech';
  // art: read the whole chain, newest first, so budgets/deadlines from earlier emails count
  e = { ...e, body: kind === 'art' && e.msgs && e.msgs.length ? [...e.msgs].reverse().map(m => quoteless(m.body)).join('\n') : quoteless(e.body) };
  const txt = (e.subj + '\n' + e.body).replace(/\s+/g, ' ');
  const base = e.date || today();
  const fd = findDates(txt, base);
  const first = fd ? { s: fd.start } : null;
  const end = fd ? fd.end : null;
  let m;

  // times
  let call = '', finish = '';
  const notDate = '(?!\\s*(?:st|nd|rd|th)\\b|\\s*[-–/]\\s*\\d|\\s+(?:of\\s+)?' + MON_RE + ')';
  if ((m = new RegExp('\\bcall(?:\\s*time)?\\s*(?:is|at|of|will be|:)?\\s*(\\d{1,2})(?:[:.](\\d{2}))?\\s*(am|pm)?' + notDate, 'i').exec(txt))) call = hm(m[1], m[2], m[3]);
  if (!call && (m = /\b(?:start(?:ing)?|from|get.?in|load.?in|arrive|on site)\s*(?:is|at|of|:)?\s*(\d{1,2})(?:[:.](\d{2})\s*(am|pm)?|\s*(am|pm))\b/i.exec(txt))) call = hm(m[1], m[2], m[3] || m[4]);
  if (!call && (m = /\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(txt))) call = hm(m[1], m[2], m[3]);
  if (!call && (m = /\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/.exec(txt))) call = hm(m[1], m[2]);
  if ((m = /\b(?:until|till|finish(?:ing|es)?|wrap(?:ping)?|done by|to|-|–)\s*(?:at\s+|around\s+|about\s+|approx\.?\s+|by\s+)?(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)\b/i.exec(txt))) finish = hm(m[1], m[2], m[3]);
  else if ((m = /\b(?:until|till|finish(?:ing|es)?|wrap(?:ping)?)\s*(?:at\s+|around\s+|about\s+)?([01]?\d|2[0-3])[:.]([0-5]\d)\b/i.exec(txt))) finish = hm(m[1], m[2]);
  if (finish === call) finish = '';

  // money: the main rate, plus overtime / per diem if they mention them
  let rate = '', rateType = 'day', otRate = '', perDiem = '', dayHours = '', otMode = '';
  const moneyRe = /£\s?(\d{1,4}(?:,\d{3})?(?:\.\d{1,2})?)/g;
  let mm;
  while ((mm = moneyRe.exec(txt))) {
    const amt = mm[1].replace(/,/g, '');
    const before = txt.slice(Math.max(0, mm.index - 40), mm.index).toLowerCase();
    const after = txt.slice(mm.index + mm[0].length, mm.index + mm[0].length + 40).toLowerCase();
    if (/(per\s*diem|\bp\.?d\.?\b|subsistence|food allowance|buyout)[^£.]*$/.test(before) || /^\s*(?:a\s+day\s+)?(?:per\s*diem|p\.?d\.?\b|subsistence)/.test(after)) { if (!perDiem) perDiem = amt; continue; }
    if (/(over\s*time|\bo\/?t\b)[^£.]*$/.test(before) || /^\s*(?:\+\s*vat\s*)?(?:(?:per|an?|p\/?|\/)\s*(?:hour|hr|h)\b\s*)?(?:for\s+)?(?:over\s*time|o\/?t)\b/.test(after)) { if (!otRate) otRate = amt; continue; }
    if (rate) continue;
    rate = amt;
    const hourly = /^\s*(?:\+\s*vat\s*)?(?:(?:per|an?|p\/?|\/)\s*(?:hour|hr|h)\b|ph\b|p\/h\b|phr\b|hourly\b)/.test(after) || /hourly\s*(?:rate)?\s*(?:of|is|:|=)?\s*$/.test(before) || /(?:per|an?)\s+hour\s*(?:rate)?\s*(?:of|is|:)?\s*$/.test(before);
    const half = /half[\s-]?day[^£.]*$/.test(before) || /^\s*(?:\+\s*vat\s*)?(?:per|a|for\s+(?:a|the))?\s*half[\s-]?day/.test(after);
    const fixed = /^\s*(?:\+\s*vat\s*)?(?:for\s+(?:the\s+)?|per\s+|a\s+)?(?:job|show|gig|event|whole|total|flat|fee|all in)\b/.test(after) || /(flat|fee|total|budget|all in)\s*(?:rate|fee)?\s*(?:of|is|:)?\s*$/.test(before);
    rateType = hourly ? 'hour' : half ? 'half' : fixed ? 'fixed' : 'day';
  }
  if (/time and a half/i.test(txt)) otMode = 'x1.5'; else if (/double time/i.test(txt)) otMode = 'x2'; else if (/straight time/i.test(txt)) otMode = 'x1';
  if ((m = /\b(?:o\/?t|over\s*time)\s*(?:kicks in\s*|starts\s*|applies\s*)?(?:after|over|beyond|past)\s*(\d{1,2})\s*(?:hrs?|hours?|h)\b/i.exec(txt)) ||
      (m = /\b(\d{1,2})\s*-?\s*(?:hrs?|hours?|h)\s*(?:\+\s*\d+\s*(?:mins?)?\s*)?(?:day|days|shift|shifts)\b/i.exec(txt)) ||
      (m = /\bday\s*(?:is|of|=)\s*(\d{1,2})\s*(?:hrs?|hours?)\b/i.exec(txt))) { const h = +m[1]; if (h >= 4 && h <= 16) dayHours = String(h); }
  // put the "time and a half" into an actual £/hr
  if (!otRate && otMode && rate && (rateType === 'day' || rateType === 'half')) {
    const dl = (+dayHours || +S.settings.dayHours || 10) / (rateType === 'half' ? 2 : 1);
    otRate = String(r2(+rate / dl * { x1: 1, 'x1.5': 1.5, x2: 2 }[otMode]));
  }

  // venue
  let venue = '';
  if ((m = /\b(?:at|@|venue:?)\s+((?:the\s+)?[A-Z][\w&'’.-]*(?:\s+[A-Z][\w&'’.-]*){0,4}\s+(?:Arena|Theatre|Theater|Hall|Centre|Center|Stadium|Park|Club|Academy|Studios?|Hotel|Festival|Showground|Dome|Forum|Warehouse|Cathedral|Church|Museum|Gallery|Barracks|Ballroom|Racecourse|Pavilion))\b/.exec(e.subj + ' ' + e.body))) venue = m[1].trim();

  // who
  const fm = /^\s*"?([^"<]*?)"?\s*<([^>]+)>/.exec(e.from) || [null, '', e.from.trim()];
  const email = (fm[2] || '').toLowerCase(), dom = email.split('@')[1] || '';
  const client = clientForEmail(email);
  const guess = client ? client.name : (!dom || GENERIC.test(dom) ? fm[1] || email : dom.split('.')[0].replace(/[-_]/g, ' ').replace(/\b\w/g, x => x.toUpperCase()));

  let title = e.subj.replace(/^\s*((re|fw|fwd)\s*:\s*)+/i, '').trim();
  if (kind === 'art') title = title.replace(/^\s*(new\s+)?commission(ing)?(\s+(enquiry|inquiry|request|query))?\s*[:\-–—]?\s*/i, '').replace(/^\w/, c => c.toUpperCase()) || title;
  // commissions are a fee for the whole thing unless they say hourly
  if (kind === 'art' && rate && rateType !== 'hour') rateType = 'fixed';
  const brief = briefLog(e.msgs && e.msgs.length ? e.msgs : [{ mid: e.mid, from: e.from, date: e.date, body: e.body }]);
  return { kind, brief, facts: briefFacts(brief, kind), otRate, perDiem, dayHours, days: fd ? fd.days : null, mid: e.mid, id: e.id, title, subj: e.subj, from: fm[1] || email, email, clientId: client ? client.id : '', who: guess, start: first ? first.s : null, end, call, finish, rate, rateType, venue, mailDate: e.date };
}

function possibleWork() {
  return (S.enq.list || []).filter(e => !S.enq.seen[e.id] && !NOT_WORK.from.test(e.from) && !NOT_WORK.subj.test(e.subj) && !/unsubscribe/i.test(e.body)).map(parseEnquiry)
    .filter(p => (p.start || isArt(p)) && !S.jobs.some(j => j.thread === p.id || (p.start && j.clientId && j.clientId === p.clientId && j.start === p.start)))
    .sort((a, b) => (a.start || '9999').localeCompare(b.start || '9999'));
}

// ---------- the brief: their side of the email chain, tidied ----------
function cleanMsg(b) {
  let t = quoteless(String(b || '').replace(/\r/g, ''));
  t = t.split(/\n--\s*\n|\nSent from my |\nGet Outlook for /)[0];
  t = t.replace(/^\s*(hi|hey|hello|hiya|dear|morning|good (morning|afternoon|evening))\b[^\n]{0,40}\n/i, '');
  // cut the sign off and everything under it
  t = t.replace(/\n\s*(thanks|thank you|many thanks|thanks again|cheers|best( wishes)?|kind regards|warm regards|regards|all the best|speak soon|thx|ta|x+)[\s,.!]*(\n[\s\S]*)?$/i, '');
  return t.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim().slice(0, 1200);
}
function briefLog(msgs) {
  return (msgs || []).map(m => ({ mid: m.mid, date: m.date, from: String(m.from || '').replace(/<.*>/, '').replace(/"/g, '').trim() || m.from, text: cleanMsg(m.body) })).filter(m => m.text);
}
const FORMATS = ['projection mapping', 'projection', 'mural', 'print', 'prints', 'poster', 'album cover', 'album art', 'cover art', 'artwork', 'visuals', 'live visuals', 'loop', 'loops', 'video', 'installation', 'exhibition', 'nft', 'canvas', 'animation', 'logo', 'led wall', 'led screen', 'stage design', 'merch'];
const USES = ['social media', 'instagram', 'tiktok', 'youtube', 'website', 'commercial', 'advertising', 'exclusive', 'non-exclusive', 'merch', 'print run', 'streaming', 'broadcast', 'personal use'];
// key bits pulled out of the chain, newest wins
function briefFacts(log, kind) {
  const txt = (log || []).map(l => l.text).join('\n'), low = txt.toLowerCase(), out = [];
  let m;
  const money_ = [...txt.matchAll(/(budget|fee|pay(?:ing)?|rate|offer(?:ing)?|around|up to)?[^£\n]{0,20}£\s?(\d{1,3}(?:,\d{3})*(?:\.\d{2})?k?)/gi)];
  if (kind === 'art' && money_.length) { const x = money_[money_.length - 1]; out.push(`${/budget/i.test(x[0]) ? 'Budget' : 'Money'}: £${x[2]}`); }
  if ((m = /\b(?:deadline|needed by|need(?:s|ed)? (?:it|them|this)? ?by|due(?: by)?|ready by|delivered by|before)\s+(?:the\s+)?([^\n.,;]{3,30})/i.exec(txt))) out.push('Deadline: ' + m[1].trim());
  if ((m = /\b(\d+(?:\.\d+)?\s?(?:x|×|by)\s?\d+(?:\.\d+)?\s?(?:mm|cm|m|px|in|inches|ft|metres|meters)?)\b/i.exec(txt)) || (m = /\b(A[0-6])\b/.exec(txt)) || (m = /\b(4k|1080p|hd|8k)\b/i.exec(txt))) out.push('Size: ' + m[1]);
  const fm = FORMATS.filter(f => new RegExp('\\b' + f + '\\b').test(low));
  if (fm.length) out.push('Format: ' + [...new Set(fm)].slice(0, 4).join(', '));
  const us = USES.filter(u => new RegExp('\\b' + u + '\\b').test(low));
  if (us.length) out.push('Use: ' + us.slice(0, 4).join(', '));
  if (kind !== 'art' && (m = /\b(\d{1,2})\s*(?:crew|techs?|people)\b/i.exec(txt))) out.push('Crew: ' + m[1]);
  return out;
}
function briefHtml(log, facts, open) {
  if (!(log || []).length && !(facts || []).length) return '';
  return `<details class="more brief" ${open ? 'open' : ''}><summary>Brief${log && log.length > 1 ? ` · ${log.length} emails` : ''}</summary>
    ${(facts || []).length ? `<div class="mono muted" style="text-transform:none;margin:4px 0 8px">${facts.map(esc).join(' · ')}</div>` : ''}
    ${(log || []).map(l => `<div class="bmsg"><div class="mono muted">${fmtDate(l.date)} · ${esc(String(l.from).split(/\s+/)[0])}</div><div class="small">${esc(l.text).replace(/\n/g, '<br>')}</div></div>`).join('')}
  </details>`;
}
// new emails on a job's thread go onto its brief
function updateBriefs() {
  let n = 0;
  S.jobs.forEach(j => {
    if (!j.thread) return;
    const e = (S.enq.list || []).find(x => x.id === j.thread);
    if (!e || !e.msgs) return;
    j.brief = j.brief || [];
    const fresh = briefLog(e.msgs).filter(m => !j.brief.some(b => b.mid === m.mid));
    if (!fresh.length) return;
    j.brief.push(...fresh); j.brief = j.brief.slice(-20);
    j.facts = briefFacts(j.brief, j.kind);
    if (j.status !== 'cancelled') { j.briefNew = true; n++; }
  });
  if (n) { save('jobs'); queueJobSync(); }
  return n;
}

// other jobs on the same days
function clashes(start, end, notId) {
  return S.jobs.filter(j => j.id !== notId && j.status !== 'cancelled' && j.start <= end && jobEnd(j) >= start);
}
const clashText = cs => cs.map(j => (clientById(j.clientId) || {}).name || 'another job').join(', ');

// later emails on a thread we already made a job from
const CONFIRM_RE = /\b(confirm(ed|ing)?|you'?re booked|booked (you )?in|locked in|go ahead|all set|see you (on|then|there)|you'?re in|you are in|good to go|that'?s great,? thanks)\b/i;
const NOT_CONFIRM_RE = /\b(not (yet )?confirmed|unconfirmed|tbc|to be confirmed|still waiting|once confirmed|can you confirm|please confirm)\b/i;
const CANCEL_RE = /\b(cancel(l)?ed|cancel(l)?ing|no longer (need|required|going ahead)|won'?t (need|be needing)|not needed|fallen through|postponed|called off|stand you down)\b/i;
function followUps() {
  const out = [];
  (S.enq.list || []).forEach(e => {
    const sn = S.enq.seen[e.id];
    if (!sn || typeof sn !== 'object' || sn.st !== 'added' || !e.mid || sn.mid === e.mid) return;
    const j = S.jobs.find(x => x.id === sn.job);
    if (!j || j.status === 'cancelled' || jobEnd(j) < today()) return;
    const body = quoteless(e.body);
    if (CANCEL_RE.test(body)) out.push({ type: 'cancel', e, j });
    else if (j.status === 'pencil' && CONFIRM_RE.test(body) && !NOT_CONFIRM_RE.test(body)) out.push({ type: 'confirm', e, j });
  });
  return out;
}

function enqDateText(p) {
  const a = fmtDate(p.start).replace(/ \d{4}$/, ''), b = p.end && p.end !== p.start ? fmtDate(p.end).replace(/ \d{4}$/, '') : '';
  return b ? `${a.split(' ')[1] === b.split(' ')[1] ? a.split(' ')[0] : a}–${b}` : 'on ' + a;
}
function fillReply(tpl, p) {
  const first = (p.from || '').trim().split(/\s+/)[0] || 'there';
  return String(tpl || '').replace(/\{name\}/g, /@/.test(first) ? 'there' : first).replace(/\{date\}/g, p.start ? enqDateText(p) : '')
    .replace(/\{deposit\}/g, S.settings.artDeposit || 0).replace(/\{me\}/g, signOff(p));
}
// find or make the company for an enquiry, and remember the person
function ensureClient(p) {
  let c = clientById(p.clientId) || clientForEmail(p.email);
  if (!c) {
    const dom = cleanDom(p.email);
    c = { id: uid(), name: p.who, contact: isArt(p) && p.from && !/@/.test(p.from) ? p.from : '', email: p.email, cc: '', address: '', notes: 'Added from an email enquiry. Check the invoice email.', people: [], kind: p.kind || 'tech',
      domains: dom && !GENERIC.test(dom) ? dom : '' };
    S.clients.push(c);
  }
  addPerson(c, p.from && !/@/.test(p.from) ? p.from : '', p.email);
  save('clients');
  return c.id;
}
function jobFromEnquiry(p) {
  const cid = ensureClient(p);
  const notes = [`From email: "${p.subj}" (${p.from || p.email}, ${fmtDate(p.mailDate)})`,
    p.days ? 'Days mentioned: ' + p.days.map(d => fmtDate(d).replace(/ \d{4}$/, '')).join(', ') : ''].filter(Boolean).join('\n');
  const art = isArt(p), use = (p.facts || []).find(f => /^Use: /.test(f));
  const common = { id: uid(), kind: art ? 'art' : 'tech', clientId: cid, title: p.title.slice(0, 60), venue: art ? '' : p.venue, status: 'pencil',
    notes, thread: p.id, mid: p.mid, bookerName: p.from && !/@/.test(p.from) ? p.from : '', bookerEmail: p.email,
    brief: p.brief || [], facts: p.facts || [] };
  if (art) {
    const d = p.end || p.start || addDays(today(), 28);
    jobSheet({ ...common, start: d, end: d, allDay: true, call: '', finish: '', rate: p.rate || '', rateType: p.rate ? p.rateType : 'fixed', deposit: '',
      licence: String(S.settings.artLicence || '').replace(/\{use\}/g, use ? use.slice(5) : 'the agreed purpose').replace(/\{brand\}/g, S.settings.artBrand || 'the artist') });
    return;
  }
  jobSheet({ ...common, start: p.start, end: p.end || p.start,
    allDay: !p.call, call: p.call || '08:00', finish: p.finish || (p.call ? '' : '18:00'),
    rate: p.rate || (clientById(cid) || {}).dayRate || S.settings.dayRate || '', rateType: p.rate ? p.rateType : 'day',
    otRate: p.otRate || '', perDiem: p.perDiem || '', dayHours: p.dayHours || '' });
}
function openThread(id) {
  const em = (S.settings.email || '').trim();
  window.open(`https://mail.google.com/mail/${em ? '?authuser=' + encodeURIComponent(em) : 'u/0/'}#all/${encodeURIComponent(id)}`, '_blank');
}

// reply sheet: edit, send, then (for yes) open the job
function replySheet(p, yes) {
  openSheet(`
    ${head(isArt(p) ? (yes ? 'Reply: interested' : 'Reply: turn down') : yes ? "Reply: I'm free" : "Reply: can't do it")}
    <p class="hint">Goes back to ${esc(p.from || p.email)} in the same email thread, from your ${isArt(p) && S.settings.artEmail ? 'art address' : 'work Gmail'}.</p>
    <label>Message<textarea id="rBody" rows="9">${esc(fillReply(isArt(p) ? (yes ? S.settings.artReplyYes : S.settings.artReplyNo) : yes ? S.settings.replyYes : S.settings.replyNo, p))}</textarea></label>
    <div class="actions">
      <button class="btn solid" data-act="replySend" data-id="${esc(p.id)}" data-yes="${yes ? 1 : ''}">${yes ? 'Send & pencil it in' : 'Send'}</button>
      ${yes ? `<button class="btn ghost" data-act="enqAdd" data-id="${esc(p.id)}">Just pencil it in</button>` : ''}
    </div>`);
}

async function checkMail(loud) {
  const st = S.settings;
  if (!st.scanMail || !st.scriptUrl) { if (loud) toast('Set up the Google script first (Settings)'); return; }
  try {
    const j = await callScript(st.scriptUrl, { token: st.scriptToken, scanEnquiries: { days: 21, art: artAddrs() } });
    if (!j.ok || !j.mails) throw new Error(j.error || 'needs update');
    S.enq.list = j.mails; S.enq.at = Date.now();
    callScript(st.scriptUrl, { token: st.scriptToken, scanRemit: 30 }).then(r => { if (r.ok && r.mails) { S.pay.remit = r.mails; save('pay'); if ($('#sheet').hidden) render(); } }).catch(() => {});
    // forget dismissals for threads that have dropped out of the window
    const ids = new Set(j.mails.map(m => m.id));
    Object.keys(S.enq.seen).forEach(k => { if (!ids.has(k)) delete S.enq.seen[k]; });
    save('enq');
    const nb = updateBriefs();
    if ($('#sheet').hidden) render();
    if (loud) {
      const n = possibleWork().length, u = followUps().length;
      const bits = [n ? `${n} possible job${n === 1 ? '' : 's'}` : '', u ? `${u} update${u === 1 ? '' : 's'} on your pencils` : '', nb ? `new info on ${nb} job${nb === 1 ? '' : 's'}` : ''].filter(Boolean);
      toast(bits.length ? bits.join(' and ') : 'Nothing new in your inbox');
    }
  } catch (e) {
    if (loud) toast(/Missing email|pdf|needs update/i.test(e.message) ? 'Your Google script needs the latest update (see README)' : e.message, 7000);
  }
}

// ---------- chasing (all approve first) ----------
const daysLate = inv => Math.max(0, Math.round((new Date(today() + 'T12:00') - new Date(inv.due + 'T12:00')) / 864e5));
const lateFeeFor = t => t < 1000 ? 40 : t < 10000 ? 70 : 100;
function chaseSheet(id) {
  const inv = S.invoices.find(i => i.id === id); if (!inv) return;
  const c = clientById(inv.clientId) || {}, st = S.settings, t = totals(inv).total, fee = lateFeeFor(t);
  const body = String(st.chaseBody || '').replace(/\{(\w+)\}/g, (m, k) => ({ client: c.contact || c.name || 'there', number: inv.number, total: money(t), due: fmtDate(inv.due), days: daysLate(inv), name: isArt(inv) ? signOff(inv) : st.name || st.business }[k] ?? m));
  openSheet(`
    ${head('Chase ' + esc(inv.number))}
    <p class="hint">To ${esc(c.email || 'no invoice email set')}${c.cc ? ' · CC ' + esc(c.cc) : ''}. ${daysLate(inv)} days overdue${(inv.chased || []).length ? `, last chased ${fmtDate(inv.chased[inv.chased.length - 1])}` : ''}.</p>
    <label>Subject<input id="chSubj" value="${esc(`Reminder: invoice ${inv.number} is overdue`)}"></label>
    <label>Message<textarea id="chBody" rows="9">${esc(body)}</textarea></label>
    ${st.lateFee ? `<label class="check"><input type="checkbox" id="chFee">Mention late payment compensation (${money(fee)})</label>
      <p class="hint">Under the Late Payment of Commercial Debts (Interest) Act 1998 you can claim a fixed ${money(fee)} on a debt this size, plus interest. Only for business clients.</p>` : ''}
    <label class="check"><input type="checkbox" id="chPdf" checked>Attach the invoice again</label>
    <div class="actions"><button class="btn solid" data-act="chaseSend" data-id="${inv.id}">Send reminder</button></div>`, null, () => invoiceSheet(inv.id));
}

function stalePencils() {
  const cut = Date.now() - (+S.settings.pencilDays || 5) * 864e5;
  return S.jobs.filter(j => j.status === 'pencil' && j.start >= today() && (j.pencilAt || j.created || Date.now()) < cut && (j.nudgedAt || 0) < cut);
}
function pencilSheet(id) {
  const j = S.jobs.find(x => x.id === id); if (!j) return;
  const c = jobClient(j), to = j.bookerEmail || c.email || '';
  const first = (j.bookerName || c.contact || '').split(' ')[0] || 'there';
  const body = String(S.settings.pencilBody || '').replace(/\{name\}/g, first).replace(/\{date\}/g, jobRange(j).replace(/ \d{4}$/, ''))
    .replace(/\{me\}/g, signOff(j));
  openSheet(`
    ${head('Check in on this pencil')}
    <p><b>${esc(c.name || 'Job')}</b> <span class="muted">${jobWhen(j)}</span></p>
    <p class="hint">${j.thread ? 'Replies in the original email thread' : 'Emails ' + esc(to || 'nobody yet, add an email to the client')}.</p>
    ${j.thread ? '' : `<label>Subject<input id="pnSubj" value="${esc(`Checking in: ${j.title || 'work'} ${jobRange(j)}`)}"></label>`}
    <label>Message<textarea id="pnBody" rows="8">${esc(body)}</textarea></label>
    <div class="actions"><button class="btn solid" data-act="pencilSend" data-id="${j.id}">Send</button></div>`);
}

// ---------- quotes from enquiries ----------
let qd = null;
function quoteSheet(p) {
  const c = clientById(p.clientId) || clientForEmail(p.email) || {};
  const art = isArt(p), d = p.end || p.start || addDays(today(), 28);
  qd = { p, j: { kind: art ? 'art' : 'tech', clientId: c.id || '', title: p.title, venue: art ? '' : p.venue, start: art ? d : p.start, end: art ? d : p.end || p.start, allDay: art || !p.call, call: p.call || '', finish: p.finish || '',
    rate: p.rate || (art ? '' : c.dayRate || S.settings.dayRate || ''), rateType: p.rate ? p.rateType : art ? 'fixed' : 'day', otRate: p.otRate || '', perDiem: p.perDiem || '', dayHours: p.dayHours || '' } };
  openSheet(`
    ${head('Quote')}
    <p><b>${esc(p.who)}</b> <span class="muted">${p.start ? enqDateText(p).replace(/^on /, '') : ''}${p.call && !art ? ' · ' + p.call + (p.finish ? '–' + p.finish : '') : ''}</span></p>
    <div class="grid2">
      <label>${art ? 'Fee' : 'Rate'} £<input id="qRate" type="number" inputmode="decimal" step="any" value="${esc(qd.j.rate)}"></label>
      <label>Per<select id="qType">${[['day', 'Day'], ['half', 'Half day'], ['hour', 'Hour'], ['fixed', 'Whole job']].map(([k, l]) => `<option value="${k}" ${qd.j.rateType === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label>
      <label>Per diem £/day<input id="qPd" type="number" inputmode="decimal" step="any" value="${esc(qd.j.perDiem)}"></label>
      <label>Travel £<input id="qTravel" type="number" inputmode="decimal" step="any" value=""></label>
    </div>
    <div class="tots" id="qTots"></div>
    <label>Notes on the quote<textarea id="qNotes" rows="2"></textarea></label>
    ${art ? `<label>Licence<textarea id="qLic" rows="3">${esc(String(S.settings.artLicence || '').replace(/\{use\}/g, ((p.facts || []).find(f => /^Use: /.test(f)) || 'Use: the agreed purpose').slice(5)).replace(/\{brand\}/g, S.settings.artBrand || 'the artist'))}</textarea></label>` : ''}
    <label>Email<textarea id="qBody" rows="7">${esc(fillReply(art ? S.settings.artQuoteBody : S.settings.quoteBody, p))}</textarea></label>
    <div class="actions"><button class="btn solid" data-act="quoteSend">Send quote & pencil it in</button><button class="btn ghost" data-act="quotePdf">Preview PDF</button></div>`, () => {
    const upd = () => {
      Object.assign(qd.j, { rate: $('#qRate').value, rateType: $('#qType').value, perDiem: $('#qPd').value, travel: $('#qTravel').value });
      const ls = jobLines(qd.j);
      $('#qTots').innerHTML = ls.map(l => `<div><span class="small">${esc(l.desc.split(',')[0])}${l.qty !== 1 ? ' × ' + l.qty : ''}</span><span>${money(l.qty * l.rate)}</span></div>`).join('') +
        `<div class="grand"><span>Total</span><span>${money(sum(ls.map(l => l.qty * l.rate)))}</span></div>`;
    };
    ['qRate', 'qType', 'qPd', 'qTravel'].forEach(id => $('#' + id).oninput = upd); $('#qType').onchange = upd; upd();
  });
}
function quoteDoc() {
  const st = S.settings, j = qd.j, dl = dayLen(j), ot = otRateOf(j);
  const art = isArt(j), pct = +st.artDeposit || 0;
  const terms = art ? '' : (j.rateType === 'day' || j.rateType === 'half') && ot ? `Day rate covers ${dl} hours. Overtime after that is ${money(ot)} per hour.` : '';
  const total = sum(jobLines(j).map(l => l.qty * l.rate));
  return { id: uid(), kind: art ? 'art' : 'tech', quote: true, licence: art && $('#qLic') ? $('#qLic').value.trim() : '',
    terms: art ? (pct ? `${pct}% deposit (${money(total * pct / 100)}) to start, the rest on delivery.` : 'Payment on delivery.') : 'Final invoice reflects actual hours worked.', number: (st.quotePrefix || 'Q-') + String(+st.nextQuote || 1).padStart(4, '0'), clientId: j.clientId,
    date: today(), due: addDays(today(), +st.quoteValid || 14), items: jobLines(j), notes: [terms, $('#qNotes').value.trim()].filter(Boolean).join('\n'),
    vatRate: st.vatReg ? +st.vatRate || 0 : 0 };
}

// ---------- mileage from jobs ----------
const mileageDue = () => S.jobs.filter(j => j.status !== 'cancelled' && jobDone(j) && j.venue && !j.mileDone && jobEnd(j) >= addDays(today(), -90));
let mj = null;
async function mileSheet(id) {
  mj = S.jobs.find(j => j.id === id); if (!mj) return;
  const home = (S.settings.homeAddr || S.settings.address || '').replace(/\n/g, ', ').trim();
  const trips = +mj.hotel ? 1 : jobDays(mj).length;
  openSheet(`
    ${head('Mileage')}
    <p><b>${esc(jobClient(mj).name || 'Job')}</b> <span class="muted">${jobRange(mj)} · ${esc(mj.venue)}</span></p>
    <div class="grid2">
      <label>Miles each way<input id="mMiles" type="number" inputmode="decimal" step="any" placeholder="Working it out…"></label>
      <label>Round trips<input id="mTrips" type="number" inputmode="numeric" value="${trips}"></label>
    </div>
    <p class="hint" id="mHint">${home ? 'From ' + esc(home) : 'Add your home address in Settings to work this out.'}</p>
    <div class="tots" id="mTot"></div>
    <div class="actions"><button class="btn solid" data-act="mileAdd">Add as expense</button><button class="btn ghost" data-act="mileSkip">Didn't drive</button></div>`, () => {
    const upd = () => {
      const mi = r2((+$('#mMiles').value || 0) * 2 * (+$('#mTrips').value || 0));
      $('#mTot').innerHTML = `<div class="grand"><span>${mi} miles</span><span>${money(mi * R.mile1)}</span></div>`;
    };
    $('#mMiles').oninput = upd; $('#mTrips').oninput = upd; upd();
  });
  if (!home || !S.settings.scriptUrl) return;
  try {
    const j = await callScript(S.settings.scriptUrl, { token: S.settings.scriptToken, distance: { from: home, to: mj.venue } });
    if (!$('#mMiles')) return;
    if (!j.ok) throw new Error(j.error || 'no route');
    $('#mMiles').value = j.miles; $('#mHint').textContent = `From ${home} to ${j.to}, by road.`;
    $('#mMiles').dispatchEvent(new Event('input'));
  } catch (e) { if ($('#mHint')) $('#mHint').textContent = /Missing email|pdf/i.test(e.message) ? 'Your Google script needs the latest update to work out distances. Type the miles in.' : "Couldn't work it out (" + e.message + '). Type the miles in.'; }
}

// ---------- overdue list for the daily email ----------
let odKey = '', odT = null;
function syncOverdue() {
  clearTimeout(odT);
  odT = setTimeout(() => {
    const st = S.settings; if (!st.scriptUrl) return;
    const list = S.invoices.filter(i => i.status === 'sent').map(i => ({ n: i.number, c: (clientById(i.clientId) || {}).name || '', amt: totals(i).total, due: i.due }));
    const key = JSON.stringify([st.overdueEmail, st.email, list]);
    if (key === odKey) return;
    odKey = key;
    callScript(st.scriptUrl, { token: st.scriptToken, titheOverdue: { on: !!st.overdueEmail, email: st.email, list } }).catch(() => { odKey = ''; });
  }, 1500);
}

// ---------- payments: monzo + remittance emails ----------
const normRef = x => String(x || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
function paymentMatches() {
  const sent = S.invoices.filter(i => i.status === 'sent');
  if (!sent.length) return [];
  const out = [], used = new Set();
  const sameAmt = amt => sent.filter(i => Math.abs(totals(i).total - amt) < 0.01);
  (S.pay.list || []).forEach(t => {
    if (S.pay.seen[t.id]) return;
    const ref = normRef(t.ref + ' ' + t.name), nm = normRef(t.name);
    let best = null, why = '';
    for (const i of sent) {
      if (used.has(i.id)) continue;
      const num = normRef(i.number), amtOk = Math.abs(totals(i).total - t.amt) < 0.01;
      const c = clientById(i.clientId) || {};
      const word = (c.name || '').split(/\s+/).map(normRef).find(w => w.length >= 4);
      const nameOk = !!word && nm.includes(word);
      if (num.length >= 3 && ref.includes(num)) { best = i; why = amtOk ? 'amount and reference match' : `reference says ${i.number}`; break; }
      if (amtOk && nameOk) { best = i; why = 'amount and name match'; }
      else if (amtOk && !best && sameAmt(t.amt).length === 1) { best = i; why = 'same amount'; }
    }
    if (best) { used.add(best.id); out.push({ id: t.id, at: t.at, amt: t.amt, from: t.name || 'Someone', inv: best, why, src: 'Monzo' }); }
  });
  (S.pay.remit || []).forEach(r => {
    if (S.pay.seen[r.id]) return;
    const txt = normRef(r.subj + ' ' + r.body);
    const inv = sent.find(i => !used.has(i.id) && normRef(i.number).length >= 4 && txt.includes(normRef(i.number)));
    if (inv) { used.add(inv.id); out.push({ id: r.id, at: r.date, amt: null, from: String(r.from).replace(/<.*>/, '').replace(/"/g, '').trim(), inv, why: `their email mentions ${inv.number}`, src: 'email' }); }
  });
  return out;
}
async function checkPay(loud) {
  const st = S.settings;
  if (!st.monzoOn || !st.scriptUrl) { if (loud) toast('Connect Monzo in Settings first'); return; }
  try {
    const j = await callScript(st.scriptUrl, { token: st.scriptToken, monzoPayments: 45 });
    if (!j.ok) throw new Error(j.error || 'Monzo check failed');
    S.pay.list = j.payments || []; S.pay.at = Date.now(); S.pay.err = ''; if (j.connectedAt) S.pay.connectedAt = j.connectedAt;
    save('pay'); if ($('#sheet').hidden) render();
    if (loud) { const n = paymentMatches().length; toast(n ? `${n} payment${n === 1 ? '' : 's'} to check` : 'No new payments matching your invoices'); }
  } catch (e) {
    S.pay.err = e.message; save('pay'); if ($('#sheet').hidden) render();
    if (loud) toast(/Missing email|pdf/i.test(e.message) ? 'Your Google script needs the latest update for Monzo' : e.message, 7000);
  }
}

// ---------- earnings ----------
function earningsCard() {
  const td = today(), months = [];
  for (let i = 11; i >= 0; i--) { const d = new Date(td.slice(0, 7) + '-15T12:00'); d.setMonth(d.getMonth() - i); months.push(iso(d).slice(0, 7)); }
  const paid = S.invoices.filter(i => i.status === 'paid' && i.paidAt);
  const by = months.map(m => sum(paid.filter(i => i.paidAt.startsWith(m)).map(i => totals(i).sub)));
  const byArt = months.map(m => sum(paid.filter(i => isArt(i) && i.paidAt.startsWith(m)).map(i => totals(i).sub)));
  const max = Math.max(...by, 1), artAll = sum(byArt);
  const ty = yearData(taxYearOf(td)), perC = {};
  ty.incInv.forEach(i => { perC[i.clientId] = (perC[i.clientId] || 0) + totals(i).sub; });
  const top = Object.entries(perC).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const live = S.jobs.filter(j => j.status !== 'cancelled' && !j.invoiceId && jobEnd(j) >= td);
  const conf = live.filter(j => j.status === 'confirmed' && j.start <= addDays(td, 90)), pen = live.filter(j => j.status === 'pencil');
  if (!paid.length && !live.length) return '';
  return `<div class="card"><h3>Earnings</h3>
    <div class="bars">${by.map((v, i) => `<div class="bar" title="${money(v)}${byArt[i] ? ` (art ${money(byArt[i])})` : ''}">${byArt[i] ? `<i class="art" style="height:${Math.round(byArt[i] / max * 100)}%"></i>` : ''}<i style="height:${Math.round((v - byArt[i]) / max * 100)}%"></i><span>${new Date(months[i] + '-15T12:00').toLocaleDateString('en-GB', { month: 'narrow' })}</span></div>`).join('')}</div>
    <p class="small muted" style="margin-top:6px">Paid in the last 12 months: <b>${money(sum(by))}</b>${artAll ? ` · <span class="red">■</span> Technical ${money(sum(by) - artAll)} · <span class="artc">■</span> Art ${money(artAll)}` : ''}</p>
    ${ty.incArt ? `<p class="small muted">This tax year: Technical ${money(ty.income - ty.incArt)} · Art ${money(ty.incArt)}</p>` : ''}
    <div class="stats" style="margin-top:10px">${stat('Booked, next 90 days', money(sum(conf.map(jobAmount))))}${stat('Pencilled', money(sum(pen.map(jobAmount))))}</div>
    ${top.length ? `<div class="sec" style="margin-top:14px">Top clients ${tyLabel(ty.y)}</div>${top.map(([cid, v]) => `<div class="row spread small" style="padding:4px 0"><span>${esc((clientById(cid) || {}).name || 'Unknown')}</span><span class="amt">${money(v)}</span></div>`).join('')}` : ''}
  </div>`;
}

// ---------- companies: domains + people ----------
const cleanDom = d => String(d || '').toLowerCase().replace(/^.*@/, '').replace(/^www\./, '').trim();
function domainsOf(c) {
  const ds = [...String(c.domains || '').split(/[\s,;]+/), (c.email || '').split('@')[1], ...(c.people || []).map(p => (p.email || '').split('@')[1])];
  return [...new Set(ds.map(cleanDom).filter(d => d && d.includes('.') && !GENERIC.test(d)))];
}
// who is this email from? person first, then any of the company's domains (subdomains count)
function clientForEmail(email) {
  email = String(email || '').toLowerCase().trim();
  if (!email) return null;
  const dom = cleanDom(email);
  return S.clients.find(c => (c.people || []).some(p => (p.email || '').toLowerCase() === email) || (c.email || '').toLowerCase() === email || (c.cc || '').toLowerCase().split(/[\s,;]+/).includes(email))
    || (dom && !GENERIC.test(dom) ? S.clients.find(c => domainsOf(c).some(d => dom === d || dom.endsWith('.' + d))) : null) || null;
}
function addPerson(c, name, email) {
  email = String(email || '').toLowerCase().trim();
  if (!email) return;
  c.people = c.people || [];
  if (!c.people.some(p => p.email.toLowerCase() === email)) c.people.push({ name: name || '', email });
  const dom = cleanDom(email);
  if (dom && !GENERIC.test(dom) && !domainsOf({ domains: c.domains }).includes(dom) && !(c.email || '').toLowerCase().endsWith('@' + dom)) c.domains = [c.domains, dom].filter(Boolean).join(', ');
}
function mergeClients(fromId, intoId) {
  const a = clientById(fromId), b = clientById(intoId);
  if (!a || !b || a === b) return;
  S.jobs.forEach(j => { if (j.clientId === fromId) j.clientId = intoId; });
  S.invoices.forEach(i => { if (i.clientId === fromId) i.clientId = intoId; });
  b.domains = [...new Set([...domainsOf({ domains: b.domains }), ...domainsOf(a)])].join(', ');
  (a.people || []).forEach(p => addPerson(b, p.name, p.email));
  if (a.email && a.email !== b.email) addPerson(b, a.contact || '', a.email);
  ['address', 'dayRate', 'dayHours', 'otRate'].forEach(k => { if (!b[k] && a[k]) b[k] = a[k]; });
  S.clients = S.clients.filter(c => c.id !== fromId);
  save('clients'); save('jobs'); save('invoices'); queueJobSync();
}

// ---------- clients ----------
let cc = null, ccAfter = null;
function clientSheet(id, after, back) {
  cc = id ? { ...clientById(id) } : { id: uid(), name: '', contact: '', email: '', cc: '', address: '', notes: '' };
  ccAfter = after || null;
  const used = S.invoices.filter(i => i.clientId === cc.id);
  openSheet(`
    ${head(id ? esc(cc.name) : 'New client')}
    <label>Company / name<input id="cName" value="${esc(cc.name)}" autocomplete="organization"></label>
    ${artOn() || isArt(cc) ? `<label>Usually<select id="cKind"><option value="tech">Technical work</option><option value="art" ${isArt(cc) ? 'selected' : ''}>Art commissions</option></select></label>` : ''}
    <label>Invoice email (accounts)<input id="cEmail" type="email" inputmode="email" value="${esc(cc.email)}" placeholder="accounts@company.co.uk"></label>
    <p class="hint">Invoices and payment reminders only go here.</p>
    <label>Accounts contact name<input id="cContact" value="${esc(cc.contact)}" placeholder="Used in the invoice email greeting"></label>
    <label>CC on invoices<input id="cCc" value="${esc(cc.cc)}" placeholder="Optional. Comma separated"></label>
    <label>Email domains<input id="cDoms" value="${esc(cc.domains || '')}" placeholder="e.g. company.co.uk, parentcompany.com"></label>
    <p class="hint">Anyone emailing from these counts as this client. Subdomains count too.</p>
    <div class="sec">People</div>
    <div id="cPeople"></div>
    <div class="grid2"><input id="cPName" placeholder="Name"><input id="cPEmail" type="email" inputmode="email" placeholder="Email"></div>
    <div class="actions" style="margin-top:6px"><button class="btn ghost sm" data-act="addPerson">+ Add person</button></div>
    <p class="hint">People who book you. Added automatically when you take a job from their email. Replies about jobs go to them, not accounts.</p>
    <label>Address<textarea id="cAddr" rows="3">${esc(cc.address)}</textarea></label>
    <div class="grid3" style="grid-template-columns:1fr 1fr 1fr">
      <label>Day rate £<input id="cRate" type="number" inputmode="decimal" step="any" value="${esc(cc.dayRate || '')}" placeholder="${esc(S.settings.dayRate || '')}"></label>
      <label>Day hours<input id="cDayH" type="number" inputmode="decimal" step="any" value="${esc(cc.dayHours || '')}" placeholder="${esc(S.settings.dayHours || 10)}"></label>
      <label>OT £/hr<input id="cOt" type="number" inputmode="decimal" step="any" value="${esc(cc.otRate || '')}" placeholder="auto"></label>
    </div>
    <p class="hint">Blank = your usual rates from Settings.</p>
    <label>Notes<textarea id="cNotes" rows="2" placeholder="Private. PO rules, who to invoice, etc">${esc(cc.notes)}</textarea></label>
    <div class="actions">
      <button class="btn solid" data-act="saveClient">Save</button>
      ${id ? '<button class="btn ghost" data-act="invForClient">New invoice</button>' : ''}
      ${id ? '<button class="btn ghost danger" data-act="delClient">Delete</button>' : ''}
    </div>
    ${id && S.clients.length > 1 ? `<div class="sec">Merge</div><p class="hint">Same company under another name? Move it into this one: its jobs, invoices, people and domains come across.</p>
      <div class="row"><select id="cMerge" style="flex:1;margin:0"><option value="">Pick a client…</option>${S.clients.filter(c => c.id !== cc.id).sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
      <button class="btn ghost sm" data-act="mergeClient">Merge in</button></div>` : ''}
    ${used.length ? `<div class="sec">Invoices</div>${[...used].sort((a, b) => b.date.localeCompare(a.date)).map(invRow).join('')}` : ''}
  `, () => drawPeople(), back || (after ? () => invoiceSheet(cur) : null));
}
function drawPeople() {
  const el = $('#cPeople'); if (!el) return;
  el.innerHTML = (cc.people || []).length ? cc.people.map((p, i) => `<div class="item" style="cursor:default;padding:8px 0"><div><b>${esc(p.name || p.email)}</b>
    <div class="mono muted" style="text-transform:none">${esc(p.email)}</div></div><button class="x sm" data-act="rmPerson" data-i="${i}" aria-label="Remove">✕</button></div>`).join('')
    : '<div class="empty">Nobody yet.</div>';
}

// ---------- expenses ----------
let ce = null, ceBlob = null, ceTouched = new Set();

function expenseSheet(id, blob) {
  ce = id ? { ...S.expenses.find(e => e.id === id) }
    : { id: uid(), date: today(), supplier: '', cat: 'other', amount: '', vat: '', miles: '', notes: '', hasReceipt: false };
  ceBlob = blob || null; ceTouched = new Set();
  const isNew = !S.expenses.some(e => e.id === ce.id);
  openSheet(`
    ${head(isNew ? 'New expense' : 'Expense')}
    <div class="rcpt" id="rcpt"></div>
    <div id="ocr" class="mono muted"></div>
    <label>Category<select id="eCat">${CATS.map(c => `<option value="${c.id}" ${c.id === ce.cat ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>
    <div class="grid2">
      <label>Date<input id="eDate" type="date" value="${ce.date}"></label>
      <label id="eSupL">Supplier<input id="eSup" value="${esc(ce.supplier)}"></label>
    </div>
    <div id="eMoney"></div>
    <label>Notes<textarea id="eNotes" rows="2" placeholder="What it was for">${esc(ce.notes)}</textarea></label>
    <div class="actions">
      <button class="btn solid" data-act="saveExp">Save</button>
      ${isNew ? '' : '<button class="btn ghost danger" data-act="delExp">Delete</button>'}
    </div>
  `, async el => {
    drawMoney();
    el.addEventListener('input', e => { if (e.target.id) ceTouched.add(e.target.id); });
    $('#eCat').onchange = () => { ceTouched.add('eCat'); readExp(); drawMoney(); };
    if (ceBlob) { showThumb(ceBlob); runOcr(ceBlob); }
    else if (ce.hasReceipt) { const b = await db.get('receipts', ce.id); b ? showThumb(b) : showThumb(null); }
    else showThumb(null);
  });
}

function drawMoney() {
  const m = ce.cat === 'mileage';
  $('#eSupL').firstChild.textContent = m ? 'Journey' : 'Supplier';
  $('#eSup').placeholder = m ? 'Castleford → Leeds and back' : '';
  $('#eMoney').innerHTML = m
    ? `<label>Miles<input id="eMiles" type="number" inputmode="decimal" step="any" value="${esc(ce.miles)}"></label>
       <p class="hint">Claimed at 45p a mile, 25p after 10,000 in a tax year. If you claim mileage you can't also claim fuel or car costs.</p>`
    : `<div class="grid2">
        <label>Total paid<input id="eAmt" type="number" inputmode="decimal" step="any" placeholder="£" value="${esc(ce.amount)}"></label>
        ${S.settings.vatReg ? `<label>VAT included<input id="eVat" type="number" inputmode="decimal" step="any" placeholder="£" value="${esc(ce.vat)}"></label>` : '<div></div>'}
      </div>`;
}

function readExp() {
  ce.cat = $('#eCat').value;
  ce.date = $('#eDate').value || today();
  ce.supplier = $('#eSup').value.trim();
  ce.notes = $('#eNotes').value.trim();
  if ($('#eMiles')) ce.miles = $('#eMiles').value;
  if ($('#eAmt')) ce.amount = $('#eAmt').value;
  if ($('#eVat')) ce.vat = $('#eVat').value;
}

function showThumb(blob) {
  const el = $('#rcpt'); if (!el) return;
  el.innerHTML = blob
    ? `<img src="${URL.createObjectURL(blob)}" data-act="viewReceipt" alt="Receipt">
       <div class="row"><button class="btn ghost sm" data-act="addPhoto">Replace</button>
       <button class="btn ghost sm" data-act="rereadReceipt">Read again</button>
       <button class="btn ghost danger sm" data-act="rmPhoto">Remove</button></div>`
    : `<button class="btn ghost rcpt-add" data-act="addPhoto">+ Receipt photo</button>`;
  el._blob = blob;
}

function pickReceipt(inSheet) {
  const inp = $('#receiptPick');
  inp.value = '';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    let b;
    try { b = await shrink(f); } catch (e) { b = f; }
    if (inSheet && $('#rcpt')) { ceBlob = b; ce._rm = false; showThumb(b); runOcr(b); }
    else expenseSheet(null, b);
  };
  inp.click();
}

// resize so receipts don't eat the phone
async function shrink(file) {
  const img = await createImageBitmap(file);
  const s = Math.min(1, 1600 / Math.max(img.width, img.height));
  const cv = document.createElement('canvas');
  cv.width = Math.round(img.width * s); cv.height = Math.round(img.height * s);
  cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
  return new Promise(res => cv.toBlob(res, 'image/jpeg', 0.8));
}

async function runOcr(blob) {
  const out = () => $('#ocr');
  if (!out()) return;
  out().textContent = 'Loading reader…';
  try {
    await loadScript(TESS_URL);
    const { data } = await Tesseract.recognize(blob, 'eng', {
      logger: m => { if (m.status === 'recognizing text' && out()) out().textContent = `Reading receipt… ${Math.round(m.progress * 100)}%`; }
    });
    if (!out()) return; // sheet got closed
    const p = parseReceipt(data.text || '');
    const set = (id, v) => { const el = $('#' + id); if (el && v != null && v !== '' && !ceTouched.has(id)) el.value = v; };
    if (p.cat && !ceTouched.has('eCat') && ce.cat === 'other') { $('#eCat').value = p.cat; readExp(); drawMoney(); }
    set('eSup', p.supplier); set('eDate', p.date);
    set('eAmt', p.total != null ? p.total.toFixed(2) : null);
    set('eVat', p.vat != null ? p.vat.toFixed(2) : null);
    out().textContent = p.total != null ? 'Filled in from the receipt. Check it.' : "Couldn't find a total. Fill it in yourself.";
  } catch (e) {
    if (out()) out().textContent = 'Reader failed (offline?). Fill it in yourself.';
  }
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
function parseReceipt(text) {
  const lines = text.split('\n').map(s => s.trim()).filter(Boolean);
  const amtsIn = l => [...l.replace(/(\d)\s*[,.]\s*(\d{2})\b/g, '$1.$2').matchAll(/(?:£\s?)?(\d{1,5}\.\d{2})\b/g)].map(m => parseFloat(m[1]));
  let total = null, vat = null;

  // prefer lines that say total, ignore subtotal/vat lines
  for (const l of lines) {
    if (/total|amount due|balance due|to pay|amount paid/i.test(l) && !/sub\s*-?\s*total|vat|tax|saving|discount/i.test(l)) {
      const a = amtsIn(l);
      if (a.length) { const v = a[a.length - 1]; if (total === null || v > total) total = v; }
    }
  }
  if (total === null) { const all = lines.flatMap(amtsIn); if (all.length) total = Math.max(...all); }

  for (const l of lines) {
    if (/\bvat\b|\btax\b/i.test(l) && !/reg|no\.|number|#/i.test(l)) {
      const a = amtsIn(l).filter(v => total === null || v < total);
      if (a.length) { vat = a[a.length - 1]; break; }
    }
  }

  let date = null;
  for (const l of lines) {
    let m = l.match(/\b(\d{1,2})[\/.\-](\d{1,2})[\/.\-](\d{2,4})\b/);
    if (m) {
      let [, d, mo, y] = m.map(Number); if (y < 100) y += 2000;
      if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && y > 2000) { date = `${y}-${pad(mo)}-${pad(d)}`; break; }
    }
    m = l.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s*(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?,?\s*(\d{2,4})\b/i);
    if (m) {
      let y = +m[3]; if (y < 100) y += 2000;
      date = `${y}-${pad(MONTHS.indexOf(m[2].toLowerCase()) + 1)}-${pad(+m[1])}`; break;
    }
  }
  if (date && date > today()) date = null;

  const supplier = (lines.find(l => /[a-z]{3,}/i.test(l) && !/receipt|invoice|tel|phone|www|http|vat|welcome|@/i.test(l)) || '')
    .replace(/[^\w&'’ .\-]/g, '').trim().slice(0, 40) || null;

  const t = text.toLowerCase();
  const guess = [
    ['travel', /trainline|lner|northern|rail|uber|taxi|premier inn|travelodge|hotel|parking|ncp|shell|esso|\bbp\b|texaco|fuel|unleaded|diesel|national express|airbnb/],
    ['equipment', /screwfix|toolstation|thomann|cpc|farnell|gear4music|andertons|maplin|richer sounds|b&q|wickes/],
    ['stock', /gaffer|tape|batteries|cable ties|lamp|fuse/],
    ['office', /\bee\b|\bo2\b|vodafone|three\.co|virgin media|bt\.com|adobe|apple\.com|google|microsoft|dropbox|github/],
    ['stationery', /royal mail|post office|ryman|staples|whsmith|wh smith/],
    ['clothing', /hi-?vis|safety boots|workwear|arco|dickies/]
  ].find(([, re]) => re.test(t));

  return { total, vat, date, supplier, cat: guess ? guess[0] : null };
}

// ---------- settings ----------
const SET_FIELDS = [
  ['#Your details'],
  ['name', 'Your name'], ['business', 'Trading name', 'text', 'Optional. Shown at the top of invoices'],
  ['address', 'Address', 'textarea'], ['email', 'Email', 'email'], ['phone', 'Phone', 'tel'],
  ['#Bank details', 'Printed on invoices so clients can pay you.'],
  ['bankName', 'Bank'], ['accName', 'Account name'], ['sortCode', 'Sort code'], ['accNo', 'Account number'],
  ['#Invoices'],
  ['prefix', 'Number prefix'], ['nextNum', 'Next number', 'number'], ['terms', 'Payment terms (days)', 'number'],
  ['footer', 'Footer note', 'textarea'],
  ['#Tax'],
  ['otherIncome', 'Other taxable income this tax year', 'number', 'PAYE salary etc. It uses up your tax-free allowance first, so the estimate is right.'],
  ['basis', 'Count income', 'select', [['cash', 'When paid (cash basis, the default)'], ['accruals', 'When invoiced (traditional)']]],
  ['vatReg', 'VAT registered', 'check'], ['vatRate', 'VAT rate %', 'number'], ['vatNo', 'VAT number'],
  ['#Work calendar', 'Jobs from the Work tab go into a Google Calendar of their own. Uses the same Google script as email.'],
  ['workCal', 'Put my work in Google Calendar', 'check'], ['workCalName', 'Calendar name'],
  ['dayRate', 'Usual day rate £', 'number', 'Filled in for you on new jobs. Clients can have their own.'],
  ['dayHours', 'Hours in a standard day', 'number', 'Anything past this on a day rate counts as overtime.'],
  ['otMode', 'Overtime', 'select', [['x1.5', 'Time and a half'], ['x1', 'Straight time'], ['x2', 'Double time'], ['fixed', 'A set £ per hour'], ['none', 'No overtime']]],
  ['otRate', 'Overtime £/hr (if set rate)', 'number'],
  ['homeAddr', 'Home address for mileage', 'text', 'Where you drive from. Blank = your address above.'],
  ['scanMail', 'Look for possible work in my email', 'check'],
  ['#Chasing', 'Nothing is ever sent without you pressing Send.'],
  ['overdueEmail', 'Email me a daily list of overdue payments (9am)', 'check', 'Goes to your email above.'],
  ['lateFee', 'Offer the late payment fee line when chasing', 'check'],
  ['chaseBody', 'Payment reminder', 'textarea', '{client} {number} {total} {due} {days} {name}'],
  ['pencilDays', 'Suggest chasing a pencil after (days)', 'number'],
  ['pencilBody', 'Pencil check-in', 'textarea', '{name} {date} {me}'],
  ['#Quotes'],
  ['quotePrefix', 'Quote number prefix'], ['nextQuote', 'Next quote number', 'number'], ['quoteValid', 'Quotes valid for (days)', 'number'],
  ['quoteBody', 'Quote email', 'textarea', '{name} {date} {me}'],
  ['#Replies to enquiries'],
  ['replyYes', '"I\'m free" reply', 'textarea'], ['replyNo', '"Can\'t do it" reply', 'textarea', '{name} = their first name, {date} = the dates, {me} = your first name.'],
  ['#Art (Ritual Syntax)', 'Mail sent to your art address gets labelled Art. Art invoices use the sigil design and go out from the art address (add it under Send mail as in your work Gmail).'],
  ['artEmail', 'Art email address', 'email', 'The art Gmail that forwards to your work account.'],
  ['artBrand', 'Art trading name'], ['artTagline', 'Tagline on art invoices'], ['artWebsite', 'Website on art invoices'],
  ['artSign', 'Sign art emails as', 'text', 'Used for {me} and {name} in art emails.'],
  ['artDeposit', 'Deposit % on commissions', 'number', '0 = no deposit.'],
  ['artLicence', 'Default licence', 'textarea', '{use} = how they said they\'ll use it, {brand} = your art name.'],
  ['artFooter', 'Art invoice footer'],
  ['artReplyYes', '"Interested" reply', 'textarea'], ['artReplyNo', '"Turn down" reply', 'textarea'],
  ['artQuoteBody', 'Art quote email', 'textarea', '{name} {me} {deposit}'],
  ['#Email sending', 'Paste your Google mail script URL and token (see README). Leave blank to use the share sheet instead. Templates can use {number} {client} {total} {due} {date} {name} {business}.'],
  ['scriptUrl', 'Mail script URL', 'url'], ['scriptToken', 'Mail script token'],
  ['sync', 'Sync between my devices', 'check', 'Keeps a copy in a "Tithe sync" folder in the Google Drive your script runs in. Turn it on with the same script URL and token on each device.'], ['bccSelf', 'BCC me a copy', 'check'],
  ['subject', 'Subject'], ['body', 'Message', 'textarea']
];

function settingsSheet() {
  const st = S.settings;
  const f = ([k, label, type = 'text', extra]) => {
    if (k[0] === '#') return `<div class="sec">${k.slice(1)}</div>${label ? `<p class="hint">${esc(label)}</p>` : ''}`;
    const v = st[k];
    if (type === 'check') return `<label class="check"><input type="checkbox" id="s_${k}" ${v ? 'checked' : ''}>${label}</label>`;
    if (type === 'textarea') return `<label>${label}<textarea id="s_${k}" rows="${/^(body|reply|chase|pencil|quote|artReply|artQuote)/.test(k) ? 6 : 3}">${esc(v)}</textarea></label>${extra ? `<p class="hint">${esc(extra)}</p>` : ''}`;
    if (type === 'select') return `<label>${label}<select id="s_${k}">${extra.map(([o, t]) => `<option value="${o}" ${v === o ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
    return `<label>${label}<input id="s_${k}" type="${type}" ${type === 'number' ? 'inputmode="decimal" step="any"' : ''} value="${esc(v)}"></label>${extra ? `<p class="hint">${esc(extra)}</p>` : ''}`;
  };
  openSheet(`
    ${head('Settings')}
    ${SET_FIELDS.map(f).join('')}
    <div class="actions"><button class="btn ghost" data-act="testMail">Test mail script</button><button class="btn ghost" data-act="syncWork">Sync work calendar now</button><button class="btn ghost" data-act="syncData">Sync devices now</button></div>
    ${S.settings.sync && S.settings.lastSync ? `<p class="hint">Devices last synced ${new Date(S.settings.lastSync).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</p>` : ''}
    <div class="actions"><button class="btn solid" data-act="saveSettings">Save settings</button></div>
    <div class="sec">Monzo</div>
    <p class="hint">Lets Tithe see money coming into your Monzo account and match it to invoices. Read only, it can't move money. Setup steps are in the README.</p>
    <p class="hint">Redirect URL to give Monzo: <b style="word-break:break-all">${esc(st.scriptUrl || 'set up the Google script first')}</b></p>
    <label>Monzo client ID<input id="mzId" value="${esc(st.monzoId || '')}" placeholder="oauth2client_…"></label>
    <label>Monzo client secret<input id="mzSecret" placeholder="${st.monzoId ? 'Already saved in your Google script' : 'mnzconf…'}"></label>
    <div class="actions"><button class="btn ghost" data-act="mzConnect">1. Connect</button><button class="btn ghost" data-act="mzAccounts">2. Pick account</button><button class="btn ghost" data-act="mzCheck">Check payments</button></div>
    <div id="mzList"></div>
    <p class="hint">${st.monzoOn ? `Using ${esc(st.monzoAcc || 'your account')}. ${S.pay.connectedAt ? `Re-approve by ${fmtDate(iso(new Date(S.pay.connectedAt + 90 * 864e5)))}.` : ''}` : 'Not connected.'}</p>
    <div class="sec">Backup</div>
    <p class="hint">Everything lives on this phone only. Export a backup now and then and keep it somewhere safe.</p>
    <div class="actions">
      <button class="btn ghost" data-act="exportBackup">Export backup</button>
      <button class="btn ghost" data-act="importBackup">Restore backup</button>
    </div>
  `);
}

function readSettings() {
  const st = { ...S.settings };
  SET_FIELDS.forEach(([k, , type]) => {
    if (k[0] === '#') return;
    const el = $('#s_' + k); if (!el) return;
    st[k] = type === 'check' ? el.checked : type === 'number' ? (+el.value || 0) : el.value.trim();
  });
  return st;
}

// ---------- backup / export ----------
const blobToData = b => new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(b); });

async function exportBackup() {
  const receipts = {};
  for (const k of await db.keys('receipts')) { const b = await db.get('receipts', k); if (b) receipts[k] = await blobToData(b); }
  const data = { app: 'tithe', v: 1, at: new Date().toISOString(), settings: S.settings, clients: S.clients, invoices: S.invoices, expenses: S.expenses, jobs: S.jobs, enq: { seen: S.enq.seen }, pay: { seen: S.pay.seen }, receipts };
  download(new Blob([JSON.stringify(data)], { type: 'application/json' }), `tithe-backup-${today()}.json`);
}

function importBackup() {
  const inp = $('#backupPick');
  inp.value = '';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    let d;
    try { d = JSON.parse(await f.text()); } catch (e) { toast('That file isn\'t a backup'); return; }
    if (d.app !== 'tithe') { toast('That file isn\'t a Tithe backup'); return; }
    if (!await ask(`Restore the backup from ${fmtDate((d.at || '').slice(0, 10))}?\nThis replaces everything on this phone.`, 'Restore')) return;
    S.settings = { ...DEFAULTS, ...d.settings }; S.clients = d.clients || []; S.invoices = d.invoices || []; S.expenses = d.expenses || []; S.jobs = d.jobs || []; S.enq = { at: 0, list: [], seen: {}, ...(d.enq || {}) }; S.pay = { at: 0, list: [], remit: [], seen: {}, ...(d.pay || {}) };
    await Promise.all(['settings', 'clients', 'invoices', 'expenses', 'jobs', 'enq', 'pay'].map(save));
    await db.clear('receipts');
    for (const [k, url] of Object.entries(d.receipts || {})) await db.put('receipts', k, await (await fetch(url)).blob());
    closeSheet(true); render(); toast('Restored');
  };
  inp.click();
}

function exportCsv() {
  const t = yearData(viewYear), cash = S.settings.basis === 'cash';
  const rows = [['Type', 'Date', 'Ref', 'Client / supplier', 'Category', 'Self Assessment box', 'Net', 'VAT', 'Gross', 'Notes']];
  // income category says tech or art so it can be split later
  t.incInv.forEach(i => {
    const x = totals(i), c = clientById(i.clientId);
    rows.push(['Income', cash ? i.paidAt : i.date, i.number, c ? c.name : '', isArt(i) ? 'Sales: art' : 'Sales: technical', 'Turnover', x.sub, x.vat, x.total, i.notes]);
  });
  t.exps.forEach(e => {
    const m = e.cat === 'mileage';
    const gross = m ? r2((+e.miles || 0) * R.mile1) : +e.amount || 0;
    const vat = m || !S.settings.vatReg ? 0 : +e.vat || 0;
    rows.push(['Expense', e.date, '', e.supplier, cat(e.cat).name, cat(e.cat).sa, r2(gross - vat), vat, gross, m ? `${e.miles} miles. ${e.notes || ''}` : e.notes]);
  });
  const csv = rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  download(new Blob(['﻿' + csv], { type: 'text/csv' }), `tithe-${tyLabel(t.y).replace('/', '-')}.csv`);
}

// ---------- actions ----------
const ACTS = {
  tab: d => { tab = d.tab; render(); scrollTo(0, 0); if (tab === 'work' && Date.now() - (S.enq.at || 0) > 15 * 60e3) checkMail(false); },
  settings: () => settingsSheet(),
  closeSheet: () => closeSheet(),
  closeViewer: () => { $('#viewer').hidden = true; $('#viewer').innerHTML = ''; },

  newInv: () => invoiceSheet(),
  openInv: d => invoiceSheet(d.id),
  invFilter: d => { invFilter = d.f; render(); },
  addLine: () => { cur.items.push({ desc: '', qty: 1, rate: '' }); drawLines(); $(`#lines [data-i="${cur.items.length - 1}"][data-f="desc"]`).focus(); },
  rmLine: d => { cur.items.splice(+d.i, 1); if (!cur.items.length) cur.items.push({ desc: '', qty: 1, rate: '' }); drawLines(); },
  saveInv: () => { if (!checkInv()) return; storeInv(); closeSheet(true); render(); toast('Saved'); },
  pdfInv: async (d, btn) => {
    if (!checkInv()) return;
    storeInv(); busy(btn, '…');
    try { (await buildPdf(cur)).save(`${cur.number}.pdf`); } catch (e) { toast(e.message, 5000); }
    busy(btn);
  },
  sendInv: async (d, btn) => {
    if (!checkInv()) return;
    const c = clientById(cur.clientId);
    if (!c.email) { toast('Add an email address to ' + c.name + ' first'); return; }
    const st = S.settings;
    if (!st.name && !st.business) { toast('Fill in your details in settings first'); return; }
    const msg = st.scriptUrl
      ? `Send ${cur.number} (${money(totals(cur).total)}) to ${c.email}${c.cc ? '\nCC ' + c.cc : ''}?`
      : `No mail script set up, so this opens your share sheet with the PDF.\n${c.email} gets copied so you can paste it in.`;
    if (!await ask(msg, st.scriptUrl ? 'Send' : 'Open')) return;
    storeInv(); busy(btn, 'Sending…');
    try {
      const via = await deliver(cur, c);
      if (cur.status === 'draft') cur.status = 'sent';
      cur.sentAt = today(); storeInv();
      closeSheet(true); render();
      toast(via === 'email' ? `Sent to ${c.email}` : 'Marked as sent');
    } catch (e) {
      busy(btn);
      if (e.name !== 'AbortError') toast('Not sent: ' + e.message, 6000);
    }
  },
  markSent: () => { if (!checkInv()) return; cur.status = 'sent'; cur.sentAt = today(); storeInv(); closeSheet(true); render(); toast('Marked sent'); },
  paidInv: () => { if (!checkInv()) return; cur.status = 'paid'; cur.paidAt = today(); storeInv(); closeSheet(true); render(); toast('Paid. Nice.'); },
  unpaidInv: () => { readInv(); cur.status = 'sent'; delete cur.paidAt; storeInv(); invoiceSheet(cur.id); render(); },
  dupInv: () => {
    readInv();
    const c = structuredClone(cur), d = today();
    Object.assign(c, { id: uid(), number: nextNumber(), date: d, due: addDays(d, +S.settings.terms || 30), status: 'draft', vatRate: S.settings.vatReg ? +S.settings.vatRate || 0 : 0 });
    delete c.paidAt; delete c.sentAt;
    invoiceSheet(c);
  },
  delInv: async () => {
    if (!await ask(`Delete ${cur.number}? Can't undo.`, 'Delete')) return;
    S.invoices = S.invoices.filter(i => i.id !== cur.id); save('invoices');
    // jobs on it: bin them too or put them back to invoice again
    const js = S.jobs.filter(j => j.invoiceId === cur.id);
    if (js.length && await ask(`${js.length} job${js.length === 1 ? ' was' : 's were'} on this invoice. Delete ${js.length === 1 ? 'it' : 'them'} too, or keep ${js.length === 1 ? 'it' : 'them'} to invoice again?`, 'Delete too', 'Keep')) {
      S.jobs = S.jobs.filter(j => j.invoiceId !== cur.id); queueJobSync();
    } else js.forEach(j => delete j.invoiceId);
    save('jobs');
    closeSheet(true); render();
  },

  newClient: () => clientSheet(),
  openClient: d => clientSheet(d.id),
  invForClient: () => invoiceSheet(blankInvoice(cc.id)),
  addPerson: () => {
    const n = $('#cPName').value.trim(), e = $('#cPEmail').value.trim();
    if (!emailOk(e)) { toast('That email looks wrong'); return; }
    addPerson(cc, n, e); $('#cPName').value = ''; $('#cPEmail').value = '';
    $('#cDoms').value = cc.domains || ''; drawPeople();
  },
  rmPerson: d => { cc.people.splice(+d.i, 1); drawPeople(); },
  mergeClient: async () => {
    const from = clientById($('#cMerge').value); if (!from) { toast('Pick one to merge in'); return; }
    if (!await ask(`Merge ${from.name} into ${cc.name}?\nIts jobs, invoices, people and domains move across and ${from.name} is removed.`, 'Merge')) return;
    // keep anything typed in this sheet first
    ACTS.saveClient(true);
    mergeClients(from.id, cc.id);
    clientSheet(cc.id); render(); toast('Merged');
  },
  pickDay: d => { selDay = d.d; render(); },
  calMove: d => { const [y, m] = calMonth.split('-').map(Number), dt = new Date(y, m - 1 + +d.d, 1); calMonth = `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}`; selDay = calMonth === today().slice(0, 7) ? today() : `${calMonth}-01`; render(); },
  calToday: (d, el, e) => { e.preventDefault(); calMonth = today().slice(0, 7); selDay = today(); render(); },
  newJob: d => jobSheet(null, d.d),
  openJob: d => jobSheet(d.id),
  saveJob: () => {
    readJob();
    if (!cj.clientId || !clientById(cj.clientId)) { toast('Who is it for?'); return; }
    if (!cj.allDay && (!cj.call || !cj.finish)) { toast('Add call and finish times, or tick All day'); return; }
    if (!cj.created) cj.created = Date.now();
    if (cj.status === 'pencil' && !cj.pencilAt) cj.pencilAt = Date.now();
    const i = S.jobs.findIndex(j => j.id === cj.id);
    i < 0 ? S.jobs.push({ ...cj }) : (S.jobs[i] = { ...cj });
    if (cj.thread && (!S.enq.seen[cj.thread] || typeof S.enq.seen[cj.thread] !== 'object')) { S.enq.seen[cj.thread] = { st: 'added', job: cj.id, mid: cj.mid || '' }; save('enq'); }
    save('jobs'); queueJobSync();
    selDay = cj.start; calMonth = cj.start.slice(0, 7);
    closeSheet(true); tab = tab === 'home' ? 'home' : 'work'; render(); toast('Saved');
  },
  dupJob: () => { readJob(); const n = { ...cj, id: uid(), status: cj.status === 'done' ? 'confirmed' : cj.status }; delete n.invoiceId; n.start = n.end = addDays(jobEnd(cj), 1); jobSheet(n); toast('Pick the new date'); },
  delJob: async () => {
    if (!await ask('Delete this job? It comes off your calendar too.', 'Delete')) return;
    S.jobs = S.jobs.filter(j => j.id !== cj.id); save('jobs'); queueJobSync(); closeSheet(true); render();
  },
  jobsToInv: d => invoiceFromJobs(d.c, d.k),
  kindF: d => { kindF = d.f; render(); },
  depInv: d => { const j = S.jobs.find(x => x.id === d.id); if (j) invoiceSheet(depositInvoice(j)); },
  checkMail: (d, el, e) => { if (e) e.preventDefault(); toast('Checking your inbox…'); checkMail(true); },
  enqIgnore: d => { S.enq.seen[d.id] = 'ignored'; save('enq'); render(); },
  enqMail: d => openThread(d.id),
  enqAdd: d => {
    const p = possibleWork().find(x => x.id === d.id); if (!p) return;
    jobFromEnquiry(p);
    toast('Check the details, then Save');
  },
  enqQuote: d => { const p = possibleWork().find(x => x.id === d.id); if (p) quoteSheet(p); },
  quotePdf: async () => { const q = quoteDoc(); if (!q.clientId) { q.clientId = ensureClient(qd.p); qd.j.clientId = q.clientId; } (await buildPdf(q)).save(q.number + '.pdf'); },
  quoteSend: async (d, btn) => {
    const p = qd.p;
    qd.j.clientId = qd.j.clientId || ensureClient(p);
    const q = quoteDoc(), body = $('#qBody').value.trim();
    if (!q.items.length || !(+qd.j.rate)) { toast('Put a rate in first'); return; }
    busy(btn, 'Sending…');
    try {
      const doc = await buildPdf(q);
      const j = await callScript(S.settings.scriptUrl, { token: S.settings.scriptToken, replyEnquiry: { id: p.id, body, ...sender(p), pdf: doc.output('datauristring').split(',').pop(), filename: q.number + '.pdf' } });
      if (!j.ok) throw new Error(j.error || 'Script said no');
      warnLater(j);
    } catch (e) { busy(btn); toast(/Missing email|pdf/i.test(e.message) ? 'Your Google script needs the latest update to send quotes' : 'Not sent. ' + e.message, 7000); return; }
    S.settings.nextQuote = (+S.settings.nextQuote || 1) + 1; save('settings');
    jobFromEnquiry({ ...p, clientId: qd.j.clientId, rate: qd.j.rate, rateType: qd.j.rateType, perDiem: qd.j.perDiem });
    if (q.licence) { cj.licence = q.licence; $('#jLic').value = q.licence; }
    if (+qd.j.travel) { cj.travel = qd.j.travel; }
    cj.notes = [cj.notes, `Quoted ${q.number}: ${money(sum(q.items.map(l => l.qty * l.rate)))}`].filter(Boolean).join('\n');
    $('#jNotes').value = cj.notes;
    toast('Quote sent. Check the job, then Save');
  },
  chase: d => chaseSheet(d.id),
  chaseSend: async (d, btn) => {
    const inv = S.invoices.find(i => i.id === d.id), c = clientById(inv.clientId) || {}, st = S.settings;
    if (!c.email) { toast('Add an invoice email to ' + (c.name || 'the client') + ' first'); return; }
    let body = $('#chBody').value.trim();
    if ($('#chFee') && $('#chFee').checked) {
      const fee = `Please note that under the Late Payment of Commercial Debts (Interest) Act 1998, I'm entitled to claim ${money(lateFeeFor(totals(inv).total))} fixed compensation and statutory interest on this overdue amount.`;
      const k = body.lastIndexOf('\n\nThanks');
      body = k > 0 ? body.slice(0, k) + '\n\n' + fee + body.slice(k) : body + '\n\n' + fee;
    }
    busy(btn, 'Sending…');
    try {
      const pdf = $('#chPdf').checked ? (await buildPdf(inv)).output('datauristring').split(',').pop() : '';
      const j = await callScript(st.scriptUrl, { token: st.scriptToken, sendPlain: { to: c.email, cc: c.cc || '', subject: $('#chSubj').value, body, ...sender(inv), pdf, filename: inv.number + '.pdf' } });
      if (!j.ok) throw new Error(j.error || 'Script said no');
      warnLater(j);
    } catch (e) { busy(btn); toast(/Missing email|pdf/i.test(e.message) ? 'Your Google script needs the latest update to send reminders' : 'Not sent. ' + e.message, 7000); return; }
    inv.chased = [...(inv.chased || []), today()]; save('invoices');
    closeSheet(true); render(); toast('Reminder sent to ' + c.email);
  },
  pencilChase: d => pencilSheet(d.id),
  pencilLater: d => { const j = S.jobs.find(x => x.id === d.id); if (j) { j.nudgedAt = Date.now(); save('jobs'); render(); } },
  pencilSend: async (d, btn) => {
    const j = S.jobs.find(x => x.id === d.id), c = jobClient(j), st = S.settings, body = $('#pnBody').value.trim();
    busy(btn, 'Sending…');
    try {
      const r = j.thread ? await callScript(st.scriptUrl, { token: st.scriptToken, replyEnquiry: { id: j.thread, body, ...sender(j) } })
        : await callScript(st.scriptUrl, { token: st.scriptToken, sendPlain: { to: j.bookerEmail || c.email, subject: $('#pnSubj').value, body, ...sender(j) } });
      if (!r.ok) throw new Error(r.error || 'Script said no');
      warnLater(r);
    } catch (e) { busy(btn); toast(/Missing email|pdf/i.test(e.message) ? 'Your Google script needs the latest update' : 'Not sent. ' + e.message, 7000); return; }
    j.nudgedAt = Date.now(); save('jobs'); closeSheet(true); render(); toast('Sent');
  },
  mileOpen: d => mileSheet(d.id),
  mileSkip: () => { mj.mileDone = 'skip'; save('jobs'); closeSheet(true); render(); },
  mileAdd: () => {
    const each = +$('#mMiles').value, trips = +$('#mTrips').value;
    if (!(each > 0) || !(trips > 0)) { toast('How far, and how many trips?'); return; }
    const total = r2(each * 2 * trips);
    const e = { id: uid(), date: mj.start, supplier: `${mj.venue} (${trips} round trip${trips === 1 ? '' : 's'})`, cat: 'mileage', miles: total, amount: r2(total * R.mile1), vat: '',
      notes: `${jobClient(mj).name || 'Job'}, ${jobRange(mj)}`, hasReceipt: false };
    S.expenses.push(e); save('expenses');
    mj.mileDone = e.id; save('jobs');
    closeSheet(true); render(); toast(`${total} miles added to expenses`);
  },
  payYes: d => {
    const inv = S.invoices.find(i => i.id === d.inv); if (!inv) return;
    inv.status = 'paid'; inv.paidAt = d.at || today(); S.pay.seen[d.id] = 'paid';
    save('invoices'); save('pay'); render(); toast(`${inv.number} marked paid`);
  },
  payNo: d => { S.pay.seen[d.id] = 'no'; save('pay'); render(); },
  mzConnect: async () => {
    const st = readSettings(); S.settings = { ...st, monzoId: $('#mzId').value.trim() }; save('settings');
    if (!st.scriptUrl) { toast('Set up the Google script first'); return; }
    const id = $('#mzId').value.trim(), secret = $('#mzSecret').value.trim();
    if (!id) { toast('Paste your Monzo client ID'); return; }
    try {
      const j = await callScript(st.scriptUrl, { token: st.scriptToken, monzoSetup: { clientId: id, clientSecret: secret, redirect: st.scriptUrl } });
      if (!j.ok) throw new Error(j.error || 'Script said no');
      $('#mzSecret').value = '';
      window.open(j.url, '_blank');
      toast('Log in to Monzo, tap the link they email you, then approve in the Monzo app', 8000);
    } catch (e) { toast(/Missing email|pdf/i.test(e.message) ? 'Your Google script needs the latest update for Monzo' : e.message, 7000); }
  },
  mzAccounts: async () => {
    const st = S.settings;
    try {
      const j = await callScript(st.scriptUrl, { token: st.scriptToken, monzoAccounts: 1 });
      if (!j.ok) throw new Error(j.error || 'Script said no');
      const lab = t => ({ uk_business: 'Business', uk_retail: 'Personal', uk_retail_joint: 'Joint' }[t] || t);
      $('#mzList').innerHTML = j.accounts.length ? j.accounts.map(a => `<div class="item" style="cursor:default"><div><b>${lab(a.type)}</b> <span class="muted">${esc(a.desc || a.name || a.id)}</span></div>
        <button class="btn ${a.id === j.picked ? 'solid' : 'ghost'} sm" data-act="mzUse" data-id="${esc(a.id)}" data-l="${esc(lab(a.type) + ' account')}">${a.id === j.picked ? 'Using' : 'Use this'}</button></div>`).join('')
        : '<div class="empty">No accounts found.</div>';
    } catch (e) { toast(e.message, 7000); }
  },
  mzUse: async d => {
    const st = S.settings;
    try {
      const j = await callScript(st.scriptUrl, { token: st.scriptToken, monzoUse: d.id });
      if (!j.ok) throw new Error(j.error || 'Script said no');
      Object.assign(S.settings, { monzoOn: true, monzoAcc: d.l }); save('settings');
      toast('Using your ' + d.l); ACTS.mzAccounts(); checkPay(false);
    } catch (e) { toast(e.message, 7000); }
  },
  mzCheck: () => { toast('Checking Monzo…'); checkPay(true); },
  enqYes: d => { const p = possibleWork().find(x => x.id === d.id); if (p) replySheet(p, true); },
  enqNo: d => { const p = possibleWork().find(x => x.id === d.id); if (p) replySheet(p, false); },
  replySend: async (d, btn) => {
    const p = possibleWork().find(x => x.id === d.id); if (!p) return;
    const body = $('#rBody').value.trim(); if (!body) { toast('Write something first'); return; }
    busy(btn, 'Sending…');
    try {
      const j = await callScript(S.settings.scriptUrl, { token: S.settings.scriptToken, replyEnquiry: { id: p.id, body, ...sender(p) } });
      if (!j.ok) throw new Error(j.error || 'Script said no');
      warnLater(j);
    } catch (e) {
      busy(btn);
      toast(/Missing email|pdf/i.test(e.message) ? 'Your Google script needs the latest update to send replies' : 'Not sent. ' + e.message, 7000);
      return;
    }
    if (d.yes) { jobFromEnquiry(p); toast('Replied. Check the job, then Save'); }
    else { S.enq.seen[p.id] = 'ignored'; save('enq'); closeSheet(true); render(); toast('Replied'); }
  },
  fuApply: d => {
    const sn = S.enq.seen[d.id], e = (S.enq.list || []).find(x => x.id === d.id), j = sn && S.jobs.find(x => x.id === sn.job);
    if (!j) return;
    j.status = d.t; sn.mid = e ? e.mid : sn.mid;
    save('jobs'); save('enq'); queueJobSync(); render();
    toast(d.t === 'confirmed' ? 'Confirmed' : 'Cancelled, and taken off your calendar');
  },
  fuSkip: d => { const sn = S.enq.seen[d.id], e = (S.enq.list || []).find(x => x.id === d.id); if (sn && e) { sn.mid = e.mid; save('enq'); render(); } },
  syncWork: () => { S.settings = readSettings(); save('settings'); syncJobs(true); },
  saveClient: keepOpen => {
    cc.name = $('#cName').value.trim(); cc.contact = $('#cContact').value.trim();
    if ($('#cKind')) cc.kind = $('#cKind').value;
    cc.email = $('#cEmail').value.trim(); cc.cc = $('#cCc').value.trim();
    cc.address = $('#cAddr').value.trim(); cc.notes = $('#cNotes').value.trim();
    cc.dayRate = $('#cRate').value; cc.dayHours = $('#cDayH').value; cc.otRate = $('#cOt').value;
    cc.domains = domainsOf({ domains: $('#cDoms').value }).join(', ');
    if (!cc.name) { toast('Needs a name'); return; }
    if (cc.email && !emailOk(cc.email)) { toast('That email looks wrong'); return; }
    if (cc.cc && !cc.cc.split(',').every(emailOk)) { toast('A CC address looks wrong'); return; }
    const i = S.clients.findIndex(c => c.id === cc.id);
    i < 0 ? S.clients.push(cc) : (S.clients[i] = cc);
    save('clients');
    if (keepOpen === true) return true;
    const after = ccAfter; ccAfter = null;
    closeSheet(true); render(); toast('Saved');
    if (after) after(cc);
  },
  delClient: async () => {
    if (S.invoices.some(i => i.clientId === cc.id)) { toast('Has invoices. Delete those first.'); return; }
    if (!await ask(`Delete ${cc.name}?`, 'Delete')) return;
    S.clients = S.clients.filter(c => c.id !== cc.id); save('clients');
    const js = S.jobs.filter(j => j.clientId === cc.id);
    if (js.length && await ask(`Delete their ${js.length} job${js.length === 1 ? '' : 's'} too?`, 'Delete too', 'Keep')) { S.jobs = S.jobs.filter(j => j.clientId !== cc.id); save('jobs'); queueJobSync(); }
    closeSheet(true); render();
  },

  newExp: () => expenseSheet(),
  scanExp: () => pickReceipt(false),
  openExp: d => expenseSheet(d.id),
  addPhoto: () => pickReceipt(true),
  rereadReceipt: () => { ceTouched = new Set(); const b = $('#rcpt')._blob; if (b) runOcr(b); },
  rmPhoto: () => { ceBlob = null; ce._rm = true; showThumb(null); $('#ocr').textContent = ''; },
  viewReceipt: () => {
    const b = $('#rcpt')._blob; if (!b) return;
    const v = $('#viewer'); v.innerHTML = `<img src="${URL.createObjectURL(b)}" alt="Receipt">`; v.hidden = false;
  },
  saveExp: async () => {
    readExp();
    if (ce.cat === 'mileage') { if (!(+ce.miles > 0)) { toast('How many miles?'); return; } ce.amount = r2(+ce.miles * R.mile1); ce.vat = ''; }
    else if (!(+ce.amount > 0)) { toast('How much was it?'); return; }
    if (+ce.vat > +ce.amount) { toast("VAT can't be more than the total"); return; }
    if (ceBlob) { await db.put('receipts', ce.id, ceBlob); ce.hasReceipt = true; }
    else if (ce._rm) { await db.del('receipts', ce.id); ce.hasReceipt = false; }
    delete ce._rm;
    const i = S.expenses.findIndex(e => e.id === ce.id);
    i < 0 ? S.expenses.push(ce) : (S.expenses[i] = ce);
    save('expenses');
    viewYear = taxYearOf(ce.date);
    closeSheet(true); render(); toast('Saved');
  },
  delExp: async () => {
    if (!await ask('Delete this expense?', 'Delete')) return;
    S.expenses = S.expenses.filter(e => e.id !== ce.id); save('expenses'); db.del('receipts', ce.id);
    closeSheet(true); render();
  },

  saveSettings: () => {
    const st = readSettings();
    if (st.email && !emailOk(st.email)) { toast('Your email looks wrong'); return; }
    if (st.artEmail && !st.artEmail.split(/[\s,;]+/).filter(Boolean).every(emailOk)) { toast('Your art email looks wrong'); return; }
    if (st.scriptUrl && !/^https:\/\/script\.google\.com\//.test(st.scriptUrl)) { toast('Mail script URL should start https://script.google.com/'); return; }
    const wasOn = S.settings.sync;
    S.settings = st; save('settings'); closeSheet(true); render(); toast('Saved');
    if (st.sync && !wasOn) setTimeout(() => syncNow(true), 600);
  },
  testMail: async (d, btn) => {
    const st = readSettings();
    if (!st.scriptUrl) { toast('Paste the script URL first'); return; }
    busy(btn, 'Testing…');
    try {
      const j = await callScript(st.scriptUrl, { token: st.scriptToken, ping: true });
      // it works, so keep what's typed in
      if (j.ok) { S.settings = st; save('settings'); }
      toast(j.ok ? 'Mail script is alive · settings saved' : 'Script says: ' + j.error, 4000);
    } catch (e) { toast(/permission|error page/.test(e.message) ? e.message : 'Could not reach it. Check the URL and that it is deployed for Anyone.', 7000); }
    busy(btn);
  },
  syncData: async (d, btn) => {
    const st = readSettings();
    if (!st.sync) { toast('Tick "Sync between my devices" and Save first'); return; }
    busy(btn, 'Syncing…'); await syncNow(true); busy(btn);
  },
  exportBackup: () => exportBackup(),
  importBackup: () => importBackup(),
  exportCsv: () => exportCsv()
};

const CHG = { year: v => { viewYear = +v; render(); } };

document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (t && ACTS[t.dataset.act]) ACTS[t.dataset.act](t.dataset, t, e);
});
document.addEventListener('change', e => {
  const t = e.target.closest('[data-change]');
  if (t && CHG[t.dataset.change]) CHG[t.dataset.change](t.value, t);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#sheet').hidden) closeSheet(); });

// ---------- boot ----------
(async () => {
  $('#gearBtn').innerHTML = pix('gear');
  try { await load(); } catch (e) { toast('Storage broke: ' + e.message, 8000); }
  render();
  const mailDue = () => S.settings.scanMail && S.settings.scriptUrl && Date.now() - (S.enq.at || 0) > 30 * 60e3;
  if (mailDue()) setTimeout(() => checkMail(false), 1200);
  const payDue = () => S.settings.monzoOn && S.settings.scriptUrl && Date.now() - (S.pay.at || 0) > 30 * 60e3;
  if (payDue()) setTimeout(() => checkPay(false), 2000);
  if (syncOn()) setTimeout(() => syncNow(), 700);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && payDue()) checkPay(false); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && mailDue()) checkMail(false); });
  // ask chrome not to bin our data when space is low
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then(r => r.update()).catch(() => {});
  // warm up the pdf lib so the share sheet doesn't time out later
  setTimeout(() => loadScript(JSPDF_URL).catch(() => {}), 1500);
})();
