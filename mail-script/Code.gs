// ritual syntax helper. lives at script.google.com
// tithe: invoices, work calendar, enquiries (tech + art), monzo payments, overdue email. grimoire: recipe pages. rite: reminders + morning email
// change TOKEN to something long and random, then paste the same thing into the app settings
const TOKEN = 'CHANGE-ME-to-something-long-and-random';

const TZ = 'Europe/London';

// run this once from the editor so google asks for permissions. also sets up the morning email
function authorise() {
  GmailApp.getAliases();
  UrlFetchApp.fetch('https://www.google.com', { muteHttpExceptions: true });
  CalendarApp.getDefaultCalendar();
  Maps.newDirectionFinder();
  syncFolder();
  morningTrigger(7);
  overdueTrigger();
}

function doPost(e) {
  try {
    const d = JSON.parse(e.postData.contents);
    if (d.token !== TOKEN) return out({ ok: false, error: 'Wrong token' });
    if (d.ping) return out({ ok: true });
    if (d.fetchRecipe) return out(recipePage(d.fetchRecipe));
    if (d.rite) return out(riteSave(d.rite));
    if (d.riteEvents) return out({ ok: true, events: riteEvents(d.riteEvents) });
    if (d.scanEnquiries) return out({ ok: true, mails: scanEnquiries(d.scanEnquiries) });
    if (d.replyEnquiry) return out(replyEnquiry(d.replyEnquiry));
    if (d.sendPlain) return out(sendPlain(d.sendPlain));
    if (d.distance) return out(distance(d.distance));
    if (d.scanRemit) return out({ ok: true, mails: scanRemit(d.scanRemit) });
    if (d.titheOverdue) { PropertiesService.getScriptProperties().setProperty('titheOverdue', JSON.stringify(d.titheOverdue).slice(0, 8500)); return out({ ok: true }); }
    if (d.monzoSetup) return out(monzoSetup(d.monzoSetup));
    if (d.monzoAccounts) return out(monzoAccounts());
    if (d.monzoUse) { PropertiesService.getScriptProperties().setProperty('mzAccount', d.monzoUse); return out({ ok: true }); }
    if (d.monzoPayments) return out(monzoPayments(d.monzoPayments));
    if (d.titheSync) return out(titheSync(d.titheSync));
    if (d.rcptPut) return out(rcptPut(d.rcptPut));
    if (d.rcptGet) return out(rcptGet(d.rcptGet));
    if (d.titheJobs) return out({ ok: true, synced: workCalendar(d.titheJobs.cal, d.titheJobs.items || []) });
    if (!d.to || !d.pdf) return out({ ok: false, error: 'Missing email or PDF' });

    const pdf = Utilities.newBlob(Utilities.base64Decode(d.pdf), 'application/pdf', d.filename || 'invoice.pdf');
    const opts = { attachments: [pdf], name: d.fromName || '' };
    if (d.replyTo) opts.replyTo = d.replyTo;
    if (d.cc) opts.cc = d.cc;
    if (d.bcc) opts.bcc = d.bcc;
    const warn = useFrom(opts, d.from);

    GmailApp.sendEmail(d.to, d.subject || 'Invoice', d.body || '', opts);
    return out({ ok: true, warn: warn });
  } catch (err) {
    return out({ ok: false, error: String(err) });
  }
}

// pull the recipe json-ld out of a page, plus plain text as a fallback
function recipePage(url) {
  if (!/^https?:\/\//.test(url)) return { ok: false, error: 'Bad link' };
  const res = UrlFetchApp.fetch(url, {
    muteHttpExceptions: true, followRedirects: true,
    headers: { 'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36' }
  });
  if (res.getResponseCode() >= 400) return { ok: false, error: 'That site said ' + res.getResponseCode() };
  const html = res.getContentText();
  const ld = [];
  const re = /<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) ld.push(m[1]);
  const t = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const img = html.match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)/i);
  let text = '';
  if (!ld.length) {
    text = html.replace(/<(script|style|nav|header|footer|noscript)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<(br|\/p|\/li|\/h\d|\/div)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').slice(0, 30000);
  }
  return { ok: true, ld: ld, title: t ? t[1].trim() : '', image: img ? img[1] : '', text: text };
}

// ---- rite ----
function riteSave(r) {
  const p = PropertiesService.getScriptProperties();
  const old = JSON.parse(p.getProperty('rite') || '{}');
  const data = { email: r.email || Session.getEffectiveUser().getEmail(), hour: +r.hour || 7, tasks: (r.tasks || []).slice(0, 80) };
  p.setProperty('rite', JSON.stringify(data));
  if (old.hour !== data.hour) morningTrigger(data.hour);
  const synced = r.calendar ? riteCalendar(data.tasks) : riteCalendar([]);
  return { ok: true, synced: synced, events: riteEvents(14) };
}

// timed tasks -> events in a "Rite" calendar with a popup on the dot
function riteCalendar(tasks) {
  const p = PropertiesService.getScriptProperties();
  const map = JSON.parse(p.getProperty('riteEvents') || '{}');
  const timed = tasks.filter(function (t) { return t.d && t.tm; });
  if (!timed.length && !Object.keys(map).length) return 0;
  const cal = CalendarApp.getCalendarsByName('Rite')[0] || CalendarApp.createCalendar('Rite', { color: CalendarApp.Color.RED, timeZone: TZ });
  const keep = {};
  timed.forEach(function (t) {
    const sig = t.d + ' ' + t.tm + ' ' + t.t;
    const old = map[t.id];
    if (old && old.s === sig) { keep[t.id] = old; return; }
    if (old) killEvent(cal, old.e);
    const start = Utilities.parseDate(t.d + ' ' + t.tm, TZ, 'yyyy-MM-dd HH:mm');
    if (start.getTime() < Date.now() - 3600000) return; // already gone
    const ev = cal.createEvent(t.t, start, new Date(start.getTime() + 15 * 60000));
    ev.removeAllReminders();
    ev.addPopupReminder(0);
    keep[t.id] = { e: ev.getId(), s: sig };
  });
  Object.keys(map).forEach(function (id) { if (!keep[id]) killEvent(cal, map[id].e); });
  p.setProperty('riteEvents', JSON.stringify(keep));
  return Object.keys(keep).length;
}

// your other calendars, so rite can show them. skips its own + hidden ones
function riteEvents(days) {
  days = Math.min(+days || 14, 60);
  const start = new Date(Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd'T'00:00:00"));
  const end = new Date(start.getTime() + days * 86400000);
  const f = function (d) { return Utilities.formatDate(d, TZ, "yyyy-MM-dd'T'HH:mm"); };
  const out = [];
  CalendarApp.getAllCalendars().forEach(function (cal) {
    if (cal.getName() === 'Rite' || cal.isHidden() || !cal.isSelected()) return;
    cal.getEvents(start, end).forEach(function (ev) {
      out.push({ id: ev.getId() + '|' + ev.getStartTime().getTime(), t: ev.getTitle() || '(No title)', cal: cal.getName(), col: cal.getColor(),
        all: ev.isAllDayEvent(), s: f(ev.getStartTime()), e: f(ev.getEndTime()), loc: (ev.getLocation() || '').slice(0, 80) });
    });
  });
  return out.sort(function (a, b) { return a.s.localeCompare(b.s); }).slice(0, 250);
}

// tithe work diary -> its own calendar. items are either all day (sd/ed, ed exclusive) or timed (s/e)
function workCalendar(name, items) {
  name = String(name || 'Work').slice(0, 60);
  const p = PropertiesService.getScriptProperties();
  const map = JSON.parse(p.getProperty('workEvents') || '{}');
  if (!items.length && !Object.keys(map).length) return 0;
  const cal = CalendarApp.getCalendarsByName(name)[0] || CalendarApp.createCalendar(name, { color: CalendarApp.Color.RED, timeZone: TZ });
  const keep = {};
  const day = function (s) { return Utilities.parseDate(s, TZ, 'yyyy-MM-dd'); };
  const at = function (s) { return Utilities.parseDate(s, TZ, "yyyy-MM-dd'T'HH:mm"); };
  items.forEach(function (it) {
    const sig = JSON.stringify([name, it.t, it.sd, it.ed, it.s, it.e, it.loc, it.desc]);
    const old = map[it.id];
    if (old && old.s === sig) { keep[it.id] = old; return; }
    if (old) killEvent(old.c ? (CalendarApp.getCalendarById(old.c) || cal) : cal, old.e);
    const opts = { location: it.loc || '', description: it.desc || '' };
    const ev = it.all ? cal.createAllDayEvent(it.t, day(it.sd), day(it.ed), opts) : cal.createEvent(it.t, at(it.s), at(it.e), opts);
    ev.removeAllReminders();
    if (!it.all) ev.addPopupReminder(60);
    keep[it.id] = { e: ev.getId(), s: sig, c: cal.getId() };
  });
  Object.keys(map).forEach(function (id) {
    if (!keep[id]) killEvent(map[id].c ? (CalendarApp.getCalendarById(map[id].c) || cal) : cal, map[id].e);
  });
  p.setProperty('workEvents', JSON.stringify(keep));
  return Object.keys(keep).length;
}

// recent inbox mail that smells like a job enquiry. tithe does the date picking
// arg = days, or { days, art: [addresses] }. mail to an art address always counts
function scanEnquiries(arg) {
  const days = Math.min(+(arg && arg.days || arg) || 21, 60);
  const art = ((arg && arg.art) || []).map(function (a) { return gkey(a); }).filter(String);
  const q = 'newer_than:' + days + 'd -in:sent -in:chats -in:spam -category:promotions -category:social -category:forums';
  const mine = myAddrs();
  const hint = /\b(availab\w*|are you free|you free|free on|book(ing|ed)?|gig|job|crew|call time|show|event|install|load.?in|get.?in|load.?out|de.?rig|rig|day rate|rate|shift|tech|operator|op\b|freelance|cover|work(ing)? (on|for)|commission\w*|artwork|piece|mural|projection|visuals?|exhibit\w*|print|licen[cs]e|budget|brief|collab\w*)/i;
  const out = [];
  GmailApp.search(q, 0, 60).forEach(function (th) {
    const all = th.getMessages();
    const msgs = all.filter(function (m) { return mine.indexOf(gkey(m.getFrom())) < 0; });
    if (!msgs.length) return;
    const m = msgs[msgs.length - 1];
    const body = clip(m.getPlainBody(), 3000);
    const subj = th.getFirstMessageSubject() || '';
    const to = all.map(function (x) { return x.getTo() + ',' + x.getCc(); }).join(',');
    const toArt = art.length && to.split(/[,;]/).some(function (a) { return art.indexOf(gkey(a)) >= 0; });
    if (!toArt && !hint.test(subj + '\n' + body)) return;
    // skip shops, receipts and newsletters
    if (/no-?reply|notifications?@|mailer|newsletter/i.test(m.getFrom()) || /unsubscribe/i.test(m.getPlainBody())) return;
    // their side of the thread, for the brief
    const hist = msgs.slice(-6).map(function (x) {
      return { mid: x.getId(), from: x.getFrom(), date: Utilities.formatDate(x.getDate(), TZ, 'yyyy-MM-dd'), body: clip(x.getPlainBody(), 1500) };
    });
    out.push({ id: th.getId(), mid: m.getId(), subj: subj, from: m.getFrom(), to: to.slice(0, 500), art: !!toArt, date: Utilities.formatDate(m.getDate(), TZ, 'yyyy-MM-dd'), body: body, msgs: hist });
  });
  return out;
}

// drop quoted replies
function clip(b, n) { return String(b || '').replace(/\r/g, '').split(/\n(?:On .{5,120}wrote:|-{3,}\s*Original Message|From: .+\nSent: )/)[0].slice(0, n); }
// gmail ignores dots and +tags, so compare like that
function gkey(a) {
  const m = String(a || '').toLowerCase().match(/[^\s<>"',;]+@[^\s<>"',;]+/);
  if (!m) return '';
  const parts = m[0].split('@');
  let u = parts[0].split('+')[0];
  if (/^(gmail|googlemail)\.com$/.test(parts[1])) u = u.replace(/\./g, '');
  return u + '@' + parts[1].replace('googlemail.com', 'gmail.com');
}
// me + any send-as addresses, so my own replies don't count as theirs
function myAddrs() { return [Session.getEffectiveUser().getEmail()].concat(GmailApp.getAliases()).map(gkey); }
// send as another address if it's set up under Send mail as
function useFrom(opts, from) {
  if (!from) return '';
  const ok = GmailApp.getAliases().some(function (a) { return gkey(a) === gkey(from); });
  if (ok) { opts.from = from; return ''; }
  return 'Sent from your work address. Add ' + from + ' under Gmail Settings > Accounts > Send mail as to send from it.';
}

// reply in the same thread, to whoever last wrote (not me)
function replyEnquiry(r) {
  const th = GmailApp.getThreadById(r.id);
  if (!th) return { ok: false, error: 'Email thread not found' };
  const mine = myAddrs();
  const msgs = th.getMessages().filter(function (m) { return mine.indexOf(gkey(m.getFrom())) < 0; });
  const m = msgs.length ? msgs[msgs.length - 1] : th.getMessages()[th.getMessageCount() - 1];
  const opts = {};
  if (r.fromName) opts.name = r.fromName;
  const warn = useFrom(opts, r.from);
  if (r.pdf) opts.attachments = [Utilities.newBlob(Utilities.base64Decode(r.pdf), 'application/pdf', r.filename || 'quote.pdf')];
  m.reply(String(r.body || '').slice(0, 5000), opts);
  return { ok: true, warn: warn };
}

// plain email, optional pdf. used for chasers
function sendPlain(r) {
  if (!r.to) return { ok: false, error: 'No email address' };
  const opts = { name: r.fromName || '' };
  if (r.cc) opts.cc = r.cc;
  if (r.replyTo) opts.replyTo = r.replyTo;
  const warn = useFrom(opts, r.from);
  if (r.pdf) opts.attachments = [Utilities.newBlob(Utilities.base64Decode(r.pdf), 'application/pdf', r.filename || 'invoice.pdf')];
  GmailApp.sendEmail(r.to, r.subject || '', String(r.body || ''), opts);
  return { ok: true, warn: warn };
}

// driving miles one way, via google maps
function distance(r) {
  const d = Maps.newDirectionFinder().setOrigin(r.from).setDestination(r.to).setMode(Maps.DirectionFinder.Mode.DRIVING).getDirections();
  if (!d.routes || !d.routes.length) return { ok: false, error: 'Couldn\'t find a route there' };
  const leg = d.routes[0].legs[0];
  return { ok: true, miles: Math.round(leg.distance.value / 1609.34 * 10) / 10, to: leg.end_address };
}

// remittance / payment-sent emails, tithe matches invoice numbers
function scanRemit(days) {
  days = Math.min(+days || 30, 60);
  const q = 'newer_than:' + days + 'd -in:sent -in:spam (remittance OR "payment advice" OR "has been paid" OR "payment has been" OR "payment sent" OR "paid today" OR "we have paid" OR "transfer" OR "BACS")';
  const out = [];
  GmailApp.search(q, 0, 40).forEach(function (th) {
    const m = th.getMessages()[th.getMessageCount() - 1];
    out.push({ id: th.getId(), mid: m.getId(), subj: th.getFirstMessageSubject() || '', from: m.getFrom(), date: Utilities.formatDate(m.getDate(), TZ, 'yyyy-MM-dd'), body: m.getPlainBody().slice(0, 2000) });
  });
  return out;
}

// ---- overdue email, 9am daily ----
function overdueTrigger() {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'overdueDaily') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('overdueDaily').timeBased().atHour(9).everyDays(1).inTimezone(TZ).create();
}

function overdueDaily() {
  const raw = PropertiesService.getScriptProperties().getProperty('titheOverdue');
  if (!raw) return;
  const d = JSON.parse(raw);
  if (!d.on || !d.email) return;
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const late = (d.list || []).filter(function (i) { return i.due < today; });
  if (!late.length) return;
  const days = function (due) { return Math.round((new Date(today) - new Date(due)) / 86400000); };
  const gbp = function (n) { return '£' + Number(n).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  const total = late.reduce(function (a, i) { return a + (+i.amt || 0); }, 0);
  const body = late.sort(function (a, b) { return a.due.localeCompare(b.due); }).map(function (i) {
    return i.n + '  ' + i.c + '  ' + gbp(i.amt) + '  (' + days(i.due) + ' day' + (days(i.due) === 1 ? '' : 's') + ' overdue)';
  }).join('\n') + '\n\nTotal overdue: ' + gbp(total) + '\n\nChase them from Tithe: https://ritualsyntax.github.io/tithe/';
  GmailApp.sendEmail(d.email, late.length + ' payment' + (late.length === 1 ? '' : 's') + ' overdue · ' + gbp(total), body, { name: 'Tithe' });
}

// ---- monzo ----
const MONZO = 'https://api.monzo.com';
function mzProps() { return PropertiesService.getScriptProperties(); }

function monzoSetup(m) {
  const p = mzProps();
  if (m.clientId) p.setProperty('mzId', m.clientId.trim());
  if (m.clientSecret) p.setProperty('mzSecret', m.clientSecret.trim());
  if (m.redirect) p.setProperty('mzRedirect', m.redirect.trim());
  if (!p.getProperty('mzId') || !p.getProperty('mzSecret')) return { ok: false, error: 'Missing Monzo client ID or secret' };
  const state = Utilities.getUuid();
  p.setProperty('mzState', state);
  return { ok: true, url: 'https://auth.monzo.com/?client_id=' + encodeURIComponent(p.getProperty('mzId')) +
    '&redirect_uri=' + encodeURIComponent(p.getProperty('mzRedirect')) + '&response_type=code&state=' + state };
}

// monzo's magic link lands here
function monzoCallback(e) {
  const p = mzProps();
  if (!e.parameter.state || e.parameter.state !== p.getProperty('mzState')) return page('That link has expired', 'Start again from Tithe → Settings → Connect Monzo.');
  const r = UrlFetchApp.fetch(MONZO + '/oauth2/token', { method: 'post', muteHttpExceptions: true, payload: {
    grant_type: 'authorization_code', client_id: p.getProperty('mzId'), client_secret: p.getProperty('mzSecret'),
    redirect_uri: p.getProperty('mzRedirect'), code: e.parameter.code } });
  const j = JSON.parse(r.getContentText() || '{}');
  if (!j.access_token) return page('Monzo said no', String(j.message || r.getContentText()));
  mzSave(j);
  p.setProperty('mzConnected', String(Date.now()));
  return page('Connected to Monzo', 'Now open the Monzo app and approve access when it asks. Then go back to Tithe and pick your business account in Settings.');
}

function mzSave(j) {
  const p = mzProps();
  p.setProperty('mzAccess', j.access_token);
  if (j.refresh_token) p.setProperty('mzRefresh', j.refresh_token);
  p.setProperty('mzExp', String(Date.now() + ((+j.expires_in || 21600) - 120) * 1000));
}

function mzToken() {
  const p = mzProps();
  if (+p.getProperty('mzExp') > Date.now()) return p.getProperty('mzAccess');
  if (!p.getProperty('mzRefresh')) throw new Error('Monzo isn\'t connected. Connect it in Tithe settings.');
  const r = UrlFetchApp.fetch(MONZO + '/oauth2/token', { method: 'post', muteHttpExceptions: true, payload: {
    grant_type: 'refresh_token', client_id: p.getProperty('mzId'), client_secret: p.getProperty('mzSecret'), refresh_token: p.getProperty('mzRefresh') } });
  const j = JSON.parse(r.getContentText() || '{}');
  if (!j.access_token) throw new Error('Monzo connection has expired. Reconnect it in Tithe settings.');
  mzSave(j);
  return j.access_token;
}

function mzGet(path) {
  const r = UrlFetchApp.fetch(MONZO + path, { headers: { Authorization: 'Bearer ' + mzToken() }, muteHttpExceptions: true });
  const code = r.getResponseCode(), j = JSON.parse(r.getContentText() || '{}');
  if (code === 403) throw new Error('Monzo needs approving in the Monzo app (or the 90 days are up). Reconnect from Tithe settings.');
  if (code >= 400) throw new Error(j.message || ('Monzo error ' + code));
  return j;
}

function monzoAccounts() {
  try {
    const j = mzGet('/accounts');
    return { ok: true, picked: mzProps().getProperty('mzAccount') || '', accounts: (j.accounts || []).filter(function (a) { return !a.closed; }).map(function (a) {
      return { id: a.id, type: a.type, desc: a.description || '', name: (a.owners && a.owners[0] && a.owners[0].preferred_name) || '' };
    }) };
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
}

// money coming in to the picked account
function monzoPayments(days) {
  const p = mzProps(), acc = p.getProperty('mzAccount');
  if (!acc) return { ok: false, error: 'Pick your Monzo account in Tithe settings first' };
  try {
    const since = new Date(Date.now() - Math.min(+days || 45, 85) * 86400000).toISOString();
    const j = mzGet('/transactions?account_id=' + encodeURIComponent(acc) + '&since=' + encodeURIComponent(since) + '&limit=100');
    return { ok: true, connectedAt: +p.getProperty('mzConnected') || 0, payments: (j.transactions || []).filter(function (t) { return t.amount > 0 && !t.decline_reason; }).map(function (t) {
      return { id: t.id, amt: t.amount / 100, at: String(t.created).slice(0, 10), name: (t.counterparty && t.counterparty.name) || '', ref: [t.description, t.notes].filter(Boolean).join(' ') };
    }) };
  } catch (err) { return { ok: false, error: String(err.message || err) }; }
}

function page(title, msg) {
  return HtmlService.createHtmlOutput('<meta name="viewport" content="width=device-width,initial-scale=1"><body style="background:#000;color:#f2f2f2;font:16px Georgia,serif;padding:30px">' +
    '<h2 style="color:#ff1a1a">' + title + '</h2><p>' + msg + '</p></body>').setTitle(title);
}

function killEvent(cal, id) {
  try { const ev = cal.getEventById(id); if (ev) ev.deleteEvent(); } catch (e) { }
}

function morningTrigger(hour) {
  ScriptApp.getProjectTriggers().forEach(function (t) { if (t.getHandlerFunction() === 'riteMorning') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('riteMorning').timeBased().atHour(hour).everyDays(1).inTimezone(TZ).create();
}

// runs every morning, emails today's list
function riteMorning() {
  const raw = PropertiesService.getScriptProperties().getProperty('rite');
  if (!raw) return;
  const d = JSON.parse(raw);
  const today = Utilities.formatDate(new Date(), TZ, 'yyyy-MM-dd');
  const tod = d.tasks.filter(function (t) { return t.d === today; }).sort(function (a, b) { return (a.tm || '99').localeCompare(b.tm || '99'); });
  const over = d.tasks.filter(function (t) { return t.d && t.d < today; });
  if (!tod.length && !over.length) return;
  const line = function (t) { return '  ' + (t.tm ? t.tm + '  ' : '') + t.t; };
  let body = '';
  if (tod.length) body += 'TODAY\n' + tod.map(line).join('\n') + '\n\n';
  if (over.length) body += 'OVERDUE\n' + over.map(line).join('\n') + '\n\n';
  body += 'https://ritualsyntax.github.io/rite/';
  const subj = tod.length + ' thing' + (tod.length === 1 ? '' : 's') + ' today' + (over.length ? ', ' + over.length + ' overdue' : '');
  GmailApp.sendEmail(d.email, subj, body, { name: 'Rite' });
}

function doGet(e) {
  if (e && e.parameter && e.parameter.code) return monzoCallback(e);
  return out({ ok: true, note: 'helper is up' });
}

function out(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}


// ---------- tithe sync: one json in drive, merged here so two devices can't stomp each other ----------
const SYNC_COLLS = ['clients', 'invoices', 'expenses', 'jobs'];

function syncFolder() {
  const pr = PropertiesService.getScriptProperties();
  const id = pr.getProperty('syncFolder');
  if (id) { try { const f = DriveApp.getFolderById(id); if (!f.isTrashed()) return f; } catch (e) {} }
  const f = DriveApp.createFolder('Tithe sync');
  pr.setProperty('syncFolder', f.getId());
  return f;
}
function syncSub(name) {
  const p = syncFolder(), it = p.getFoldersByName(name);
  return it.hasNext() ? it.next() : p.createFolder(name);
}
function syncFile() {
  const it = syncFolder().getFilesByName('tithe-data.json');
  return it.hasNext() ? it.next() : syncFolder().createFile('tithe-data.json', '{}', 'application/json');
}

function titheSync(mine) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try {
    const f = syncFile();
    let srv = {};
    try { srv = JSON.parse(f.getBlob().getDataAsString() || '{}'); } catch (e) {}
    const m = mergeSync(srv, mine || {});
    f.setContent(JSON.stringify(m));
    const rc = [], it = syncSub('receipts').getFiles();
    while (it.hasNext()) rc.push(it.next().getName());
    return { ok: true, data: m, receipts: rc };
  } finally { lock.releaseLock(); }
}

// newest _t wins per record, deletes win if newer than the record
function mergeSync(a, b) {
  const out = { v: 1, at: Date.now(), del: {}, settings: {}, setTs: {} };
  [a.del || {}, b.del || {}].forEach(function (d) { Object.keys(d).forEach(function (k) { out.del[k] = Math.max(out.del[k] || 0, d[k] || 0); }); });
  // forget deletes older than a year
  const old = Date.now() - 365 * 864e5;
  Object.keys(out.del).forEach(function (k) { if (out.del[k] < old) delete out.del[k]; });
  SYNC_COLLS.forEach(function (c) {
    const by = {};
    (a[c] || []).concat(b[c] || []).forEach(function (r) {
      if (!r || !r.id) return;
      const o = by[r.id];
      if (!o || (r._t || 0) >= (o._t || 0)) by[r.id] = r;
    });
    out[c] = Object.keys(by).map(function (k) { return by[k]; }).filter(function (r) { return !(out.del[r.id] && out.del[r.id] >= (r._t || 0)); });
  });
  // settings per key
  const sa = a.settings || {}, sb = b.settings || {}, ta = a.setTs || {}, tb = b.setTs || {};
  Object.keys(sa).concat(Object.keys(sb)).forEach(function (k) {
    const useB = !(k in sa) || ((k in sb) && (tb[k] || 0) > (ta[k] || 0));
    out.settings[k] = useB ? sb[k] : sa[k];
    out.setTs[k] = Math.max(ta[k] || 0, tb[k] || 0);
  });
  out.seen = Object.assign({}, a.seen || {}, b.seen || {});
  out.paySeen = Object.assign({}, a.paySeen || {}, b.paySeen || {});
  return out;
}

function rcptPut(r) {
  const fo = syncSub('receipts'), it = fo.getFilesByName(r.id);
  while (it.hasNext()) it.next().setTrashed(true);
  fo.createFile(Utilities.newBlob(Utilities.base64Decode(r.data), r.type || 'image/jpeg', r.id));
  return { ok: true };
}
function rcptGet(id) {
  const it = syncSub('receipts').getFilesByName(id);
  if (!it.hasNext()) return { ok: false, error: 'No receipt' };
  const b = it.next().getBlob();
  return { ok: true, type: b.getContentType(), data: Utilities.base64Encode(b.getBytes()) };
}
