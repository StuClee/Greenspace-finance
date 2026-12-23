/* Greenspace Finance: UI */
(function () {
  'use strict';
  const C = window.GSCore;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n, dp = 2) => (n < 0 ? '-' : '') + '$' + Math.abs(n || 0).toLocaleString('en-NZ', { minimumFractionDigits: dp, maximumFractionDigits: dp });
  const money0 = n => money(n, 0);
  const hrs = n => (Math.round((n || 0) * 100) / 100).toLocaleString('en-NZ', { maximumFractionDigits: 2 });
  const todayISO = () => { const d = new Date(); return `${d.getFullYear()}-${C.pad(d.getMonth() + 1)}-${C.pad(d.getDate())}`; };
  const CAT_COLORS = { Consulting: 'var(--accent)', Landscaping: 'var(--soil)', Admin: 'var(--muted)', Travel: 'var(--warn)' };
  const clone = o => JSON.parse(JSON.stringify(o));
  // Key-order independent JSON, so the same entry always compares equal
  const stable = v => Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : v && typeof v === 'object' ? '{' + Object.keys(v).sort().filter(k => v[k] !== undefined).map(k => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}' : JSON.stringify(v ?? null);
  // Three-way merge of one day's timesheet entries, matched by id. Entries changed in this tab win;
  // entries changed, added or deleted in another tab or device are kept.
  function mergeDay(base, mine, theirs) {
    const by = l => new Map((l || []).map(e => [e.id, e]));
    const B = by(base), M = by(mine), T = by(theirs), out = [];
    for (const id of new Set([...M.keys(), ...T.keys()])) {
      const b = B.get(id), m = M.get(id), t = T.get(id);
      const mChanged = !b || !m || stable(m) !== stable(b), tChanged = !b || !t || stable(t) !== stable(b);
      if (m && t) out.push(mChanged ? m : t);
      else if (m) { if (!b || mChanged) out.push(m); }      // deleted elsewhere: drop unless edited here
      else if (t) { if (!b || tChanged) out.push(t); }      // deleted here: drop unless edited elsewhere
    }
    return out.sort((a, b) => (a.time || '').localeCompare(b.time || ''));
  }

  // Three-way merge of settings: base = copy last loaded/saved, mine = this tab, theirs = what the site now holds.
  // Changes from both sides are kept; where both changed the same value, this tab wins.
  // Projects are matched by client|project so a project added in one place is never dropped by another.
  function merge3(base, mine, theirs) {
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    if (same(mine, base)) return theirs;
    if (same(theirs, base) || same(mine, theirs)) return mine;
    const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
    if (isObj(mine) && isObj(theirs)) {
      const b = isObj(base) ? base : {}, out = {};
      for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
        const v = merge3(b[k], mine[k], theirs[k]);
        if (v !== undefined) out[k] = v;
      }
      return out;
    }
    if (Array.isArray(mine) && Array.isArray(theirs)) {
      const b = Array.isArray(base) ? base : [];
      const prim = a => a.every(v => v === null || typeof v !== 'object');
      if (prim(mine) && prim(theirs) && prim(b)) {
        const added = mine.filter(v => !b.includes(v)), removed = b.filter(v => !mine.includes(v));
        return [...theirs.filter(v => !removed.includes(v)), ...added.filter(v => !theirs.includes(v))];
      }
      const keyOf = v => v && typeof v === 'object' && 'client' in v && 'project' in v && !('item' in v) ? v.client + '|' + v.project : null;
      if ([...mine, ...theirs].length && [...mine, ...theirs, ...b].every(v => keyOf(v))) {
        const map = a => new Map(a.map(v => [keyOf(v), v]));
        const bm = map(b), mm = map(mine), tm = map(theirs), out = [];
        for (const k of new Set([...tm.keys(), ...mm.keys()])) {
          const v = merge3(bm.get(k), mm.get(k), tm.get(k));
          if (v !== undefined) out.push(v);
        }
        return out;
      }
    }
    return mine;
  }

  // ---------- browser storage (only used when the server database is not reachable) ----------
  const store = {
    get(k, fb) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fb; } catch { return fb; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch { } }
  };

  // ---------- database ----------
  // Server mode: Netlify function /api/db (Netlify Blobs). Local mode: this browser only (preview / offline).
  const onSite = /netlify\.app$/.test(location.hostname);
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const db = {
    mode: 'server',
    base: null, // savedAt of the settings this tab last loaded or saved; the server refuses saves from an older copy
    async getJSON(url) {
      const r = await fetch(url, { headers: { accept: 'application/json' }, cache: 'no-store' });
      if (!r.ok) throw new Error('db ' + r.status);
      if (!(r.headers.get('content-type') || '').includes('json')) throw new Error('not json');
      return r.json();
    },
    async load() {
      // On the live site, try a few times before falling back, so a brief network blip
      // does not silently switch the app to "this browser only" (changes would not reach the site).
      const tries = onSite ? 3 : 1;
      for (let i = 0; i < tries; i++) {
        try {
          const j = await this.getJSON('/api/db');
          this.mode = 'server'; this.base = (j.config && j.config.savedAt) || null;
          return j;
        } catch { if (i < tries - 1) await sleep(1000 * (i + 1)); }
      }
      {
        this.mode = 'local';
        if (onSite) setTimeout(() => toast('Could not reach the app database. Changes will NOT be saved to the site until you reload the page.', 10000), 500);
        const l = store.get('gs.db', null);
        return { entries: (l && l.entries) || [], config: (l && l.config) || null, empty: !l };
      }
    },
    async send(url, method, body) {
      const r = await fetch(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Save failed (' + r.status + ')');
      return j;
    },
    saveLocal() { store.set('gs.db', { entries: state.data.rows, config: state.config }); },
    async saveDay(date, entries) {
      if (this.mode === 'local') return this.saveLocal();
      let merged = false;
      for (let attempt = 0; attempt < 4; attempt++) {
        const base = state.dayBase[date] || [];
        const r = await fetch('/api/db?day=' + date, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ entries, base }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok) {
          state.dayBase[date] = clone(entries);
          if (merged) { toast('Kept changes made to ' + C.fmtDateNZ(date) + ' in another tab or device'); if (!state.editing) route(); }
          return j;
        }
        if (r.status !== 409 || !j.entries) throw new Error(j.error || 'Save failed (' + r.status + ')');
        // This day was changed in another tab or on another device since this tab loaded it: keep both, then save again.
        entries = mergeDay(base, entries, j.entries);
        state.dayBase[date] = clone(j.entries);
        state.data.rows = state.data.rows.filter(r => r.date !== date).concat(clone(entries)).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
        merged = true;
      }
      throw new Error('this day keeps changing in another tab, reload the page');
    },
    async saveConfig(config) {
      if (this.mode === 'local') return this.saveLocal();
      for (let attempt = 0; attempt < 4; attempt++) {
        const sent = clone(config);
        const r = await fetch('/api/db?config=1', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ config: sent, base: this.base }) });
        const j = await r.json().catch(() => ({}));
        if (r.ok) { this.base = j.savedAt || this.base; state.baseConfig = sent; return j; }
        if (r.status !== 409 || !j.config) throw new Error(j.error || 'Save failed (' + r.status + ')');
        // Another tab or device saved since this tab loaded: keep both sets of changes, then save again.
        const theirs = normaliseConfig(j.config);
        const merged = merge3(state.baseConfig || theirs, clone(state.config), theirs);
        this.base = j.config.savedAt || null; state.baseConfig = clone(theirs);
        applyConfig(merged); config = state.config;
        if (['setup', 'dashboard'].includes(state.view)) route();
      }
      throw new Error('settings keep changing in another tab, reload the page');
    },
    async importAll(entries, config, from) {
      if (this.mode === 'local') { state.data.rows = entries; return this.saveLocal(); }
      const j = await this.send('/api/db?import=1', 'POST', { entries, config, from });
      this.base = undefined; // next settings save follows the import, so skip the stale check once
      return j;
    }
  };

  function defaultConfig() {
    const d = clone(window.GS_DEFAULT_CONFIG);
    const st = defaultSettings(); st.tiers = { A: 0.2, B: 0.15, C: 0.1, D: 0.05 };
    return { projects: d.projects, targets: d.targets, mileageRate: d.mileageRate, landMileageRate: d.landMileageRate ?? 0.5, materials: [], settings: st };
  }
  function defaultSettings() {
    const d = clone(window.GS_BILLING_DEFAULTS);
    d.invoiced = []; d.fromDate = '2026-09-01';
    return d;
  }
  // Fill any missing pieces of a saved config from the defaults
  function normaliseConfig(c) {
    const d = defaultConfig();
    if (!c) return d;
    const s = Object.assign(defaultSettings(), c.settings || {});
    const defP = clone(window.GS_BILLING_DEFAULTS.projects), savedP = (c.settings && c.settings.projects) || {};
    s.projects = {};
    for (const k of new Set([...Object.keys(defP), ...Object.keys(savedP)])) s.projects[k] = Object.assign({}, defP[k] || {}, savedP[k] || {});
    /* billingRev 1: QLDC Wanaka PO 71111 */ if ((+s.billingRev || 0) < 1) { const q = s.projects['QLDC|Sports']; if (q && !q.reference) q.reference = 'PO 71111'; s.billingRev = 1; } s.contacts = Object.assign(clone(window.GS_BILLING_DEFAULTS.contacts), (c.settings && c.settings.contacts) || {});
    s.invoiced = (c.settings && c.settings.invoiced) || [];
    s.tiers = Object.assign({ A: 0.2, B: 0.15, C: 0.1, D: 0.05 }, (c.settings && c.settings.tiers) || {});
    const projects = c.projects && c.projects.length ? c.projects : d.projects;
    /* billingRev 2: P Delmont invoiced by site (Dec 2026) - one landscaping project per address, reference = the address */
    if ((+s.billingRev || 0) < 2) {
      const pd = s.projects['P Delmont|*'] || {};
      for (const site of ['54 Kitchener Rd', '2A Holiday Rd', '4 Cecil Rd', 'Flat 38 Kitchener Rd']) {
        if (!projects.some(p => p.client === 'P Delmont' && p.project === site)) projects.push({ client: 'P Delmont', project: site, rate: 100 });
        if (!s.projects['P Delmont|' + site]) s.projects['P Delmont|' + site] = { contact: pd.contact || 'Peter Delmont', reference: site, header: '', due: pd.due || '3', schedule: 'land' };
      }
      s.billingRev = 2;
    }
    return { projects, targets: c.targets || d.targets, mileageRate: c.mileageRate || d.mileageRate, landMileageRate: c.landMileageRate ?? d.landMileageRate, materials: c.materials || [], otherItems: c.otherItems || [], archivedMaterials: c.archivedMaterials || [], settings: s };
  }

  const state = {
    config: null, settings: null, data: null, view: 'dashboard', dayBase: {},
    tsDate: null, tsMonth: null, dashMonth: null, editing: null,
    inv: null, xero: { checked: false, available: false, connected: false }, charts: {}, pcharts: {}, saving: 0,
    perf: { mode: 'months', cache: {}, data: null, loading: false, error: null, allLines: false, payroll: { cache: {}, loading: false, error: null } },
    tax: { data: null, key: null, loading: false, error: null }
  };

  function applyConfig(cfg) {
    state.config = normaliseConfig(cfg);
    state.settings = state.config.settings;
    if (state.data) { state.data.targets = effectiveTargets(); state.data.projects = state.config.projects; state.data.mileageRate = state.config.mileageRate; }
  }
  // Landscaping mileage is charged at its own rate (Setup), except on work already invoiced
  function isLandRow(r) { return !!r.kms && (r.project === 'Landscaping' || billingFor(r.client, r.project).schedule === 'land'); }
  function landKm(r) {
    const rate = +state.config.landMileageRate;
    if (!isLandRow(r) || !(rate >= 0) || r.kmRate === rate) return r;
    const mk = C.monthKey(r.date);
    if ((state.settings.invoiced || []).some(i => i.month === mk && i.client === r.client && (!i.projects || !i.projects.length || i.projects.includes(r.project)))) return r;
    r.kmRate = rate; r.kmAmt = C.round2(r.kms * rate);
    return r;
  }
  // Landscaping projects other than "Landscaping" (e.g. one per site) count as Landscaping on the dashboard
  function landCategory(r) { if (r.client && r.category !== 'Landscaping' && r.project !== 'Landscaping' && billingFor(r.client, r.project).schedule === 'land') r.category = 'Landscaping'; return r; }
  function setRows(rows) {
    rows.forEach(r => landKm(landCategory(r)));
    state.dayBase = {};
    for (const r of rows) (state.dayBase[r.date] = state.dayBase[r.date] || []).push(clone(r));
    state.data = { rows: rows.slice().sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time)), targets: effectiveTargets(), projects: state.config.projects, mileageRate: state.config.mileageRate, fromDate: state.settings.fromDate };
  }

  // ---------- save status ----------
  let cfgTimer;
  function saveSettings() { clearTimeout(cfgTimer); cfgTimer = setTimeout(() => track(db.saveConfig(state.config)), 400); }
  async function track(p) {
    state.saving++; updateChip();
    try { await p; state.lastSaved = new Date(); state.saveError = null; }
    catch (e) { state.saveError = e.message; toast('Not saved: ' + e.message, 6000); }
    finally { state.saving--; updateChip(); }
  }
  function updateChip() {
    const chip = $('#dataChip');
    if (state.saveError) { chip.textContent = 'Not saved, check connection'; chip.className = 'chip bad'; return; }
    if (state.saving) { chip.textContent = 'Saving ...'; chip.className = 'chip'; return; }
    if (db.mode === 'local') {
      if (onSite) { chip.textContent = 'Not connected: reload to save'; chip.className = 'chip bad'; chip.title = 'The app database could not be reached when this page loaded. Changes made now stay in this browser only. Reload the page.'; return; }
      chip.textContent = 'Saved in this browser only'; chip.className = 'chip warn'; chip.title = 'The app database is available once deployed to Netlify'; return;
    }
    chip.textContent = state.lastSaved ? 'All changes saved' : 'Saved on your Netlify site';
    chip.className = 'chip ok'; chip.title = '';
  }

  // ---------- toast ----------
  let toastTimer;
  function toast(msg, ms = 2800) {
    const t = $('#toast'); t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, ms);
  }

  // ---------- one-off workbook import ----------
  async function importWorkbook(file, from) {
    if (!file) return;
    if (!window.XLSX) { toast('The spreadsheet reader did not load. Check your connection and reload.'); return; }
    toast('Reading ' + file.name + ' ...', 10000);
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheets = {};
      for (const n of wb.SheetNames) sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null });
      if (!sheets.Timesheet) throw new Error('This workbook has no Timesheet tab.');
      from = from || state.settings.fromDate || '2026-09-01';
      const parsed = C.parseWorkbook(sheets, { fromDate: from });
      const entries = C.rowsToEntries(parsed.rows);
      // rates, mileage and targets from the workbook, keeping anything added in the app
      const cfg = clone(state.config);
      for (const p of parsed.projects) {
        const rate = p.rateNew || p.rateOld || 0;
        const ex = cfg.projects.find(x => x.client === p.client && x.project === p.project);
        if (ex) ex.rate = rate; else cfg.projects.push({ client: p.client, project: p.project, rate });
      }
      if (parsed.mileageRate) cfg.mileageRate = parsed.mileageRate;
      for (const [mk, t] of Object.entries(parsed.targets)) if (t.target) cfg.targets[mk] = { target: t.target, targetDays: t.targetDays || t.netDays || 21 };
      cfg.materials = (cfg.materials || []).filter(m => m.source !== 'workbook').concat(C.parseMaterials(sheets));
      cfg.settings.fromDate = from;
      cfg.settings.importedAt = new Date().toISOString(); cfg.settings.importedFile = file.name;
      toast('Saving ' + entries.length + ' entries ...', 10000);
      await db.importAll(entries, cfg, from);
      applyConfig(cfg);
      if (db.mode === 'local') db.saveLocal();
      // reload what the server now holds (keeps any entries before `from`)
      const fresh = db.mode === 'server' ? await db.load() : { entries };
      setRows(fresh.entries || entries);
      state.firstRun = false; state.inv = null; state.tsDate = null; state.dashMonth = null; pickDates();
      toast(`Imported ${entries.length} entries from ${file.name}. Everything now lives in the app.`, 5000);
      go('dashboard');
    } catch (e) { console.error(e); toast('Could not import the workbook: ' + e.message, 7000); }
  }

  function pickDates() {
    const rows = state.data.rows; const t = todayISO();
    const last = rows.length ? rows[rows.length - 1].date : t;
    state.tsDate = state.tsDate || t;
    state.dashMonth = state.dashMonth || C.monthKey(t);
  }

  // drag & drop a workbook anywhere on the Setup page or the welcome screen
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault();
    const f = e.dataTransfer?.files?.[0];
    if (!f) return;
    if (state.view === 'setup' || state.firstRun) importWorkbook(f, $('#impFrom')?.value);
    else toast('To import a workbook, go to Setup.');
  });
  $('#fileInput').addEventListener('change', e => { importWorkbook(e.target.files[0], $('#impFrom')?.value); e.target.value = ''; });

  // ---------- routing ----------
  const VIEWS = ['dashboard', 'performance', 'tax', 'timesheet', 'invoicing', 'landscaping', 'setup'];
  function route() {
    let h = (location.hash || '').replace('#', '');
    if (h === 'materials') h = 'landscaping';
    state.view = VIEWS.includes(h) ? h : 'dashboard';
    document.body.dataset.view = state.view;
    $$('.tabs a').forEach(a => a.setAttribute('aria-current', a.dataset.view === state.view ? 'page' : 'false'));
    $$('.view').forEach(v => { v.hidden = true; });
    if (!state.data) { $('#view-loading').hidden = false; return; }
    if (state.firstRun && state.view !== 'setup') { renderWelcome($('#view-empty')); $('#view-empty').hidden = false; return; }
    const el = $('#view-' + state.view); el.hidden = false;
    ({ dashboard: renderDashboard, performance: renderPerformance, tax: renderTax, timesheet: renderTimesheet, invoicing: renderInvoicing, landscaping: renderMaterials, setup: renderSetup })[state.view](el);
  }
  window.addEventListener('hashchange', route);
  const go = v => { if (location.hash === '#' + v) route(); else location.hash = v; };

  function renderWelcome(el) {
    el.innerHTML = `
      <div class="dropzone">
        <h1>Welcome to Greenspace Finance</h1>
        <p>Your timesheet, rates, targets and billing details are kept in this app from now on. Bring your existing history across once from the workbook, or start with an empty timesheet.</p>
        <div class="add-lines" style="justify-content:center">
          <label class="field"><span>Bring entries across from</span><input type="date" id="impFrom" value="${esc(state.settings.fromDate || '2026-09-01')}"></label>
        </div>
        <div class="add-lines" style="justify-content:center">
          <label class="btn" for="fileInput">Import 2026 Financials workbook (one time)</label>
          <button class="btn btn-quiet" id="startEmpty">Start with an empty timesheet</button>
        </div>
        <p class="note">Only the Timesheet, Config and Working Days tabs are read. You can drop the workbook onto this page too.</p>
      </div>`;
    $('#startEmpty').onclick = async () => {
      state.firstRun = false;
      await track(db.saveConfig(state.config));
      go('timesheet');
    };
  }

  // ---------- helpers ----------
  const cssVar = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  function billingFor(client, project) {
    const p = state.settings.projects;
    return p[client + '|' + project] || p[client + '|*'] || { contact: client, reference: '', header: '', due: '20th', missing: true };
  }
  const isBillable = client => client && !state.settings.nonBillable.includes(client);
  // Monthly target days: Working days (weekdays) less Stats, Sick and Annual Leave = Net working days
  function targetParts(mk) {
    const t = state.config.targets[mk] || {};
    const wd = C.weekdaysIn(mk);
    const has = 'stats' in t || 'sick' in t || 'leave' in t;
    const hols = C.holidaysIn(mk);
    const stats = has ? (+t.stats || 0) : hols.length;
    // months set up from the workbook before these columns existed: any further gap was leave
    const leave = has ? (+t.leave || 0) : (mk <= '2026-12' && t.targetDays ? Math.max(0, wd - stats - t.targetDays) : 0);
    const sick = +t.sick || 0;
    return { target: +t.target || 0, wd, stats, sick, leave, hols, net: Math.max(0, wd - stats - sick - leave) };
  }
  // Targets as used by the Dashboard and Timesheet: targetDays = net working days
  function effectiveTargets() {
    const out = {};
    for (const mk of Object.keys(state.config.targets || {})) {
      const x = targetParts(mk), plan = state.config.targets[mk].plan;
      out[mk] = { target: x.target, targetDays: plan ? planTotal(plan) : x.net, plan: plan || null };
    }
    return out;
  }
  // rounded so split days (eg 0.1 + 0.2) do not leave a long decimal tail
  const planTotal = plan => Math.round(Object.values(plan || {}).reduce((a, b) => a + (+b || 0), 0) * 100) / 100;
  const dayTargetFor = d => C.dayTarget(state.data.targets[C.monthKey(d)], d);
  function monthTargetPerDay(mk) {
    const t = state.data.targets[mk];
    return t && t.target ? t.target / (t.targetDays || 21) : 0;
  }
  function allMonths() {
    const ms = new Set(C.monthsInData(state.data)); ms.add(C.monthKey(todayISO()));
    return [...ms].sort();
  }

  // ======================================================================
  // DASHBOARD
  // ======================================================================
  function renderDashboard(el) {
    const d = state.data;
    const months = allMonths();
    const t = todayISO();
    if (!months.includes(state.dashMonth)) state.dashMonth = months[months.length - 1];
    const mk = state.dashMonth;
    const s = C.monthStats(d, mk, t);
    const isCurrent = mk === C.monthKey(t);
    const pct = s.target ? s.revenue / s.target : 0;
    const pctTD = s.target ? s.targetToDate / s.target : 0;
    const variance = s.revenue - (isCurrent ? s.targetToDate : s.target);
    // run rate: revenue per elapsed weekday x weekdays in month
    const elapsed = s.daily.filter(x => !x.future && C.weekday(x.date) % 6 !== 0).length;
    const weekdays = s.daily.filter(x => C.weekday(x.date) % 6 !== 0).length;
    const projected = isCurrent && elapsed ? s.revenue / elapsed * weekdays : s.revenue;
    // since start of data
    const allRev = d.rows.filter(r => r.client).reduce((a, r) => a + r.amount, 0);
    const allHrs = d.rows.filter(r => r.client).reduce((a, r) => a + r.hours, 0);
    const allTarget = months.filter(m => m <= C.monthKey(t)).reduce((a, m) => a + (d.targets[m]?.target || 0), 0);
    const billableHrs = s.projects.filter(p => isBillable(p.client)).reduce((a, p) => a + p.hours, 0);

    const mi = months.indexOf(mk);
    el.innerHTML = `
      <div class="view-head">
        <div><div class="label">Dashboard</div><h1>${C.monthLabel(mk)}</h1></div>
        <div class="controls">
          <button class="btn btn-quiet btn-small" id="dPrev" ${mi <= 0 ? 'disabled' : ''} aria-label="Previous month">&larr;</button>
          <select id="dMonth" aria-label="Month">${months.map(m => `<option value="${m}" ${m === mk ? 'selected' : ''}>${C.monthLabel(m)}</option>`).join('')}</select>
          <button class="btn btn-quiet btn-small" id="dNext" ${mi >= months.length - 1 ? 'disabled' : ''} aria-label="Next month">&rarr;</button>
        </div>
      </div>

      <div class="kpis">
        <div class="kpi lead">
          <span class="label">Revenue this month</span>
          <span class="value">${money0(s.revenue)}</span>
          <span class="sub">${s.target ? `${Math.round(pct * 100)}% of ${money0(s.target)} target` : 'No target set in Working Days'}</span>
          <div class="meter" title="Bar: revenue. Marker: where the target should be today"><i style="width:${Math.min(100, pct * 100)}%"></i>${isCurrent ? `<b style="left:${Math.min(100, pctTD * 100)}%"></b>` : ''}</div>
        </div>
        <div class="kpi">
          <span class="label">${isCurrent ? 'Against target to date' : 'Against target'}</span>
          <span class="value" style="color:${variance >= 0 ? 'var(--good)' : 'var(--bad)'}">${variance >= 0 ? '+' : ''}${money0(variance)}</span>
          <span class="sub">${isCurrent ? `Target to today ${money0(s.targetToDate)}` : `Month target ${money0(s.target)}`}</span>
        </div>
        <div class="kpi">
          <span class="label">Hours worked</span>
          <span class="value">${hrs(s.hours)}</span>
          <span class="sub">${s.daysWorked} days worked of ${hrs(s.targetDays)} target · ${hrs(billableHrs)} billable</span>
        </div>
        <div class="kpi">
          <span class="label">${isCurrent ? 'Projected month end' : 'Mileage recovered'}</span>
          <span class="value">${isCurrent ? money0(projected) : money0(s.mileage)}</span>
          <span class="sub">${isCurrent ? `At the current daily rate · mileage ${money0(s.mileage)}` : `${s.kms.toLocaleString()} km`}</span>
        </div>
        <div class="kpi">
          <span class="label">Since ${C.fmtDateLong(d.fromDate).slice(4)}</span>
          <span class="value">${money0(allRev)}</span>
          <span class="sub">${hrs(allHrs)} hours · target ${money0(allTarget)}</span>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><h2>Cumulative revenue</h2>
            <div class="legend"><span><i style="background:var(--accent)"></i>Actual</span><span><i style="background:var(--soil)"></i>Target</span></div></div>
          <div class="chart-box"><canvas id="cCum" aria-label="Cumulative revenue against target"></canvas></div>
        </div>
        <div class="panel">
          <div class="panel-head"><h2>Revenue by month</h2>
            <div class="legend"><span><i style="background:var(--accent)"></i>Timesheet $</span><span><i style="background:var(--soil)"></i>Target</span></div></div>
          <div class="chart-box"><canvas id="cMonths" aria-label="Revenue by month against target"></canvas></div>
        </div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><h2>By client and project</h2><span class="note">${C.monthLabel(mk)}</span></div>
          <div class="table-wrap"><table>
            <thead><tr><th>Client</th><th>Project</th><th class="num">Hours</th><th class="num">Rate</th><th class="num">Amount</th><th>Share</th></tr></thead>
            <tbody>${s.projects.map(p => `<tr>
              <td>${esc(p.client)}</td><td>${esc(p.project)}</td><td class="num">${hrs(p.hours)}</td><td class="num">${p.rate ? '$' + p.rate : '-'}</td>
              <td class="num">${money(p.amount)}</td>
              <td><div class="bar-cell"><span class="bar" style="flex:none;width:${s.revenue ? Math.max(2, Math.round(p.amount / s.revenue * 100)) : 0}px"></span><span class="muted num">${s.revenue ? Math.round(p.amount / s.revenue * 100) : 0}%</span></div></td>
            </tr>`).join('') || '<tr><td colspan="6" class="muted">No time recorded this month.</td></tr>'}</tbody>
            <tfoot><tr><td colspan="2">Total</td><td class="num">${hrs(s.hours)}</td><td></td><td class="num">${money(s.revenue)}</td><td></td></tr></tfoot>
          </table></div>
          <div class="panel-head" style="margin-top:18px"><h3>By category</h3></div>
          <div class="table-wrap"><table>
            <tbody>${['Consulting', 'Landscaping', 'Admin', 'Travel'].filter(c => s.categories[c] || s.categoryHours[c]).map(c => `<tr>
              <td><span class="cat-dot" style="background:${CAT_COLORS[c]}"></span>${c}</td><td class="num">${hrs(s.categoryHours[c])} h</td><td class="num">${money(s.categories[c] || 0)}</td></tr>`).join('')}</tbody>
          </table></div>
        </div>
        <div class="panel" id="notInvPanel">${notInvoicedHTML(C.monthKey(t))}</div>
      </div>`;

    $('#dMonth').onchange = e => { state.dashMonth = e.target.value; renderDashboard(el); };
    $('#dPrev').onclick = () => { state.dashMonth = months[mi - 1]; renderDashboard(el); };
    $('#dNext').onclick = () => { state.dashMonth = months[mi + 1]; renderDashboard(el); };
    $$('[data-prep]', el).forEach(b => b.onclick = () => {
      const [client, projectsJSON, mkk] = JSON.parse(b.dataset.prep);
      startInvoice(client, projectsJSON, C.monthStart(mkk), C.monthEnd(mkk));
      go('invoicing');
    });
    $$('[data-mkinv]', el).forEach(b => b.onclick = () => {
      const r = JSON.parse(b.dataset.mkinv);
      state.settings.invoiced.push({ ...r, number: '', total: null, at: new Date().toISOString(), manual: true });
      saveSettings(); renderDashboard(el); toast('Marked as invoiced');
    });
    // Xero check for the not-invoiced list
    loadNiXero(() => { if (state.view === 'dashboard') renderDashboard(el); });
    $('#niMatched')?.addEventListener('toggle', e => { state.niShowMatched = e.target.open; });
    $$('[data-unmatch]', el).forEach(b => b.onclick = () => {
      const [key, num] = JSON.parse(b.dataset.unmatch);
      state.settings.xeroUnmatch = Object.assign({}, state.settings.xeroUnmatch, { [key]: num });
      saveSettings(); renderDashboard(el); toast(`Back on the list: not on ${num}`);
    });
    $$('[data-rematch]', el).forEach(a => a.onclick = ev => {
      ev.preventDefault();
      const u = Object.assign({}, state.settings.xeroUnmatch); delete u[a.dataset.rematch];
      state.settings.xeroUnmatch = u; saveSettings(); renderDashboard(el);
    });
    // manual items on the not-invoiced list
    $('#niAddBtn')?.addEventListener('click', () => { state.niAdd = !state.niAdd; renderDashboard(el); if (state.niAdd) $('#niContact')?.focus(); });
    $('#niCancel')?.addEventListener('click', () => { state.niAdd = false; renderDashboard(el); });
    $('#niForm')?.addEventListener('submit', e => {
      e.preventDefault();
      const contact = $('#niContact').value.trim(), month = $('#niMonth').value, description = $('#niDesc').value.trim();
      const hours = parseFloat($('#niHours').value) || 0, amount = parseFloat($('#niAmt').value);
      if (!contact || !month || !description) { toast('Enter who to bill, the month and a description.'); return; }
      if (!isFinite(amount)) { toast('Enter the amount excluding GST.'); return; }
      state.settings.pendingItems = state.settings.pendingItems || [];
      state.settings.pendingItems.push({ id: C.uid(), contact, month, description, hours, amount: C.round2(amount), at: new Date().toISOString() });
      state.niAdd = false; saveSettings(); renderDashboard(el); toast('Item added');
    });
    $$('[data-pidone]', el).forEach(b => b.onclick = () => {
      const it = (state.settings.pendingItems || []).find(x => x.id === b.dataset.pidone); if (!it) return;
      it.done = new Date().toISOString(); saveSettings(); renderDashboard(el); toast('Marked as invoiced');
    });
    $$('[data-pidel]', el).forEach(b => b.onclick = () => {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirm'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.innerHTML = '&times;'; } }, 4000); return; }
      state.settings.pendingItems = (state.settings.pendingItems || []).filter(x => x.id !== b.dataset.pidel);
      saveSettings(); renderDashboard(el); toast('Item deleted');
    });
    drawDashboardCharts(s, months, isCurrent);
  }

  // Groups billable time by invoice (client + billing contact + reference) for a month.
  function invoiceGroups(mk) {
    const rows = state.data.rows.filter(r => C.monthKey(r.date) === mk && isBillable(r.client) && (r.hours || r.kms));
    const g = new Map();
    for (const r of rows) {
      const b = billingFor(r.client, r.project);
      const k = r.client + '|' + (b.contact || r.client) + '|' + (b.reference || '');
      if (!g.has(k)) g.set(k, { client: r.client, contact: b.contact || r.client, reference: b.reference || '', projects: new Set(), hours: 0, amount: 0, kms: 0, kmAmt: 0, first: r.date, last: r.date });
      const x = g.get(k); x.projects.add(r.project); x.hours += r.hours; x.amount += r.amount; x.kms += r.kms; x.kmAmt += r.kmAmt;
      if (r.date < x.first) x.first = r.date; if (r.date > x.last) x.last = r.date;
    }
    return [...g.values()].filter(x => x.amount > 0 || x.kmAmt > 0).map(x => ({ ...x, projects: [...x.projects] })).sort((a, b) => b.amount - a.amount);
  }
  function isInvoiced(mk, client, projects) {
    return state.settings.invoiced.find(i => i.month === mk && i.client === client && projects.every(p => i.projects.includes(p)));
  }
  // ----- check the not-invoiced list against the sales invoices actually in Xero -----
  // A month's work for a customer counts as invoiced when Xero has an invoice (draft, awaiting payment or paid) to the
  // same contact, with the same reference when the reference is specific (a PO or contract, not "Landscaping Services"),
  // dated on or after the last day worked in that group. The first such invoice is shown as the match.
  const normName = v => String(v || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
  const normRef = v => String(v || '').toLowerCase().replace(/^po\W*/, '').replace(/[^a-z0-9]/g, '');
  const genericRef = v => !normRef(v) || /^landscap(e|ing)services?$|^supplyplants$|^services?$/.test(normRef(v));
  function xeroMatch(gx) {
    const list = state.niXero && state.niXero.invoices; if (!list) return null;
    const cid = (state.settings.contacts || {})[gx.contact];
    const name = normName(gx.contact);
    return list.filter(i => (cid && i.contactId === cid) || normName(i.contactName) === name)
      .filter(i => genericRef(gx.reference) || normRef(i.reference) === normRef(gx.reference))
      .filter(i => i.date >= gx.last)
      .sort((a, b) => a.date.localeCompare(b.date) || a.number.localeCompare(b.number))[0] || null;
  }
  const niKey = (mk, gx) => [mk, gx.client, gx.projects.slice().sort().join('+')].join('|');
  const niWaiters = new Set();
  async function loadNiXero(redraw) {
    const x = state.niXero;
    if (x && x.loading) { if (redraw) niWaiters.add(redraw); return; }
    if (x && Date.now() - x.at < 5 * 60 * 1000) return;
    if (redraw) niWaiters.add(redraw);
    state.niXero = Object.assign({}, x, { loading: true });
    try {
      const from = C.monthStart(C.monthKey(state.settings.fromDate || '2026-09-01')), to = todayISO();
      const [r, rb] = await Promise.all([
        fetch(`/api/xero-numbers?from=${from}&to=${to}&unpaid=1`, { headers: { accept: 'application/json' } }),
        fetch('/api/xero-bills', { headers: { accept: 'application/json' } }).catch(() => null)
      ]);
      const j = await r.json().catch(() => ({}));
      if (!r.ok || j.error) throw new Error(j.error || 'Xero ' + r.status);
      const jb = rb ? await rb.json().catch(() => null) : null;
      state.niXero = { at: Date.now(), invoices: (j.invoices || []).filter(i => i.status !== 'VOIDED' && i.status !== 'DELETED'), unpaid: j.unpaid || null,
        bills: jb && Array.isArray(jb.bills) ? jb.bills : null, billsError: jb && jb.error ? jb.error : (rb && !rb.ok && !jb ? 'Xero bills ' + rb.status : null) };
    } catch (e) { state.niXero = { at: Date.now(), error: e.message }; }
    const ws = [...niWaiters]; niWaiters.clear(); ws.forEach(f => { try { f(); } catch (e) { console.warn(e); } });
  }

  // Work invoiced but not yet paid: approved Xero invoices with money still owing, oldest due first
  function unpaidHTML() {
    const xs = state.niXero || {};
    const head = '<div class="panel-head" style="margin-top:22px"><h2>Work invoiced not paid</h2><span class="note">From Xero</span></div>';
    if (xs.loading && !xs.invoices) return head + '<p class="note">Checking Xero...</p>';
    if (xs.error) return head + `<p class="note">Could not read Xero (${esc(xs.error)}).</p>`;
    if (!xs.unpaid) return head + '<p class="note">Upload the updated xero-numbers function to see unpaid invoices here.</p>';
    if (!xs.unpaid.length) return head + '<p class="muted">Every invoice in Xero has been paid.</p>';
    const t = todayISO(), dayMs = 86400000;
    const days = d => Math.round((Date.parse(t) - Date.parse(d)) / dayMs);
    const tot = xs.unpaid.reduce((a, i) => a + (+i.amountDue || 0), 0);
    const over = xs.unpaid.filter(i => i.dueDate && days(i.dueDate) > 0).reduce((a, i) => a + (+i.amountDue || 0), 0);
    return head + `<div class="table-wrap"><table>
      <thead><tr><th>Customer</th><th>Invoice</th><th>Due date</th><th class="num">Amount due</th><th class="num">Days overdue</th></tr></thead>
      <tbody>${xs.unpaid.map(i => { const d = i.dueDate ? days(i.dueDate) : null; return `<tr>
        <td>${esc(i.contactName)}${i.reference ? `<div class="muted mono" style="font-size:.75rem">${esc(i.reference)}</div>` : ''}</td>
        <td style="white-space:nowrap">${esc(i.number)}<div class="muted" style="font-size:.75rem">${C.fmtDateNZ(i.date)}</div></td>
        <td style="white-space:nowrap">${i.dueDate ? C.fmtDateNZ(i.dueDate) : '-'}</td>
        <td class="num">${money(+i.amountDue || 0)}${+i.amountDue < +i.total ? `<div class="muted" style="font-size:.75rem">of ${money(+i.total)}</div>` : ''}</td>
        <td class="num">${d === null ? '' : d > 0 ? `<span style="color:#b3412f;font-weight:600">${d}</span>` : d === 0 ? 'Due today' : `<span class="muted">due in ${-d}</span>`}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td colspan="3">Total owing (incl GST)${over ? `<div class="muted" style="font-size:.75rem;font-weight:400">Overdue ${money(over)}</div>` : ''}</td><td class="num">${money(tot)}</td><td></td></tr></tfoot>
    </table></div>`;
  }

  // ----- Accounts payable: supplier invoices to pay (settings.payables) -----
  // Accounts payable: unpaid supplier bills read from Xero (/api/xero-bills)
  function payablesHTML() {
    const xs = state.niXero || {};
    const head = '<div class="panel-head" style="margin-top:22px"><h2>Accounts payable</h2><span class="note">Bills in Xero</span></div>';
    if (xs.loading && !xs.invoices) return head + '<p class="note">Checking Xero...</p>';
    if (xs.billsError) return head + `<p class="note">Could not read bills from Xero (${esc(xs.billsError)}).</p>`;
    if (!xs.bills) return head + '<p class="note">Upload the xero-bills function to see supplier bills here.</p>';
    if (!xs.bills.length) return head + '<p class="muted">No supplier bills waiting to be paid in Xero.</p>';
    const t = todayISO(), days = d => Math.round((Date.parse(t) - Date.parse(d)) / 86400000);
    const tot = xs.bills.reduce((a, b) => a + (+b.amountDue || 0), 0), over = xs.bills.filter(b => b.dueDate && days(b.dueDate) > 0).reduce((a, b) => a + (+b.amountDue || 0), 0);
    return head + `<div class="table-wrap"><table>
      <thead><tr><th>Supplier</th><th>Invoice</th><th>Due date</th><th class="num">Amount due</th><th class="num">Days overdue</th></tr></thead>
      <tbody>${xs.bills.map(b => { const d = b.dueDate ? days(b.dueDate) : null; return `<tr>
        <td><a href="https://go.xero.com/AccountsPayable/View.aspx?InvoiceID=${esc(b.invoiceId)}" target="_blank" rel="noopener">${esc(b.contactName)}</a>${b.status === 'DRAFT' || b.status === 'SUBMITTED' ? ' <span class="chip warn" style="font-size:.7rem">Not approved</span>' : ''}</td>
        <td style="white-space:nowrap">${esc(b.number)}${b.date ? `<div class="muted" style="font-size:.75rem">${C.fmtDateNZ(b.date)}</div>` : ''}</td>
        <td style="white-space:nowrap">${b.dueDate ? C.fmtDateNZ(b.dueDate) : '-'}</td>
        <td class="num">${money(+b.amountDue || 0)}${+b.amountDue < +b.total ? `<div class="muted" style="font-size:.75rem">of ${money(+b.total)}</div>` : ''}</td>
        <td class="num">${d === null ? '' : d > 0 ? `<span style="color:#b3412f;font-weight:600">${d}</span>` : d === 0 ? 'Due today' : `<span class="muted">due in ${-d}</span>`}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td colspan="3">Total to pay (incl GST)${over ? `<div class="muted" style="font-size:.75rem;font-weight:400">Overdue ${money(over)}</div>` : ''}</td><td class="num">${money(tot)}</td><td></td></tr></tfoot>
    </table></div>
    <p class="note">Pay these in Xero against the bill (or match the bank line to the bill), not as Spend Money, so they come off this list.</p>`;
  }


  // Months before the current one that can still hold uninvoiced work (from the app's start date)
  function nonCurrentMonths(curMk) {
    const from = C.monthKey(state.settings.fromDate || '2026-09-01');
    const ms = new Set();
    for (const r of state.data.rows) { const m = C.monthKey(r.date); if (m >= from && m < curMk) ms.add(m); }
    for (let m = from; m < curMk; m = C.addMonths(m, 1)) ms.add(m);
    return [...ms].sort();
  }
  // Billable work from months before the current one that has not been invoiced, by customer then month,
  // plus items added by hand (settings.pendingItems).
  function notInvoicedHTML(curMk) {
    const months = nonCurrentMonths(curMk);
    const cust = new Map();
    const add = (contact, row) => { if (!cust.has(contact)) cust.set(contact, []); cust.get(contact).push(row); };
    const unmatch = state.settings.xeroUnmatch || {}, matched = [];
    for (const mk of months) for (const gx of invoiceGroups(mk)) {
      if (isInvoiced(mk, gx.client, gx.projects)) continue;
      const key = niKey(mk, gx), m = xeroMatch(gx);
      if (m && unmatch[key] !== m.number) { matched.push({ mk, g: gx, m, key }); continue; }
      add(gx.contact, { mk, g: gx, hours: gx.hours, amt: gx.amount + gx.kmAmt, ignored: m && unmatch[key] === m.number ? m.number : '', key });
    }
    for (const it of (state.settings.pendingItems || [])) if (!it.done) add(it.contact, { mk: it.month, item: it, hours: +it.hours || 0, amt: +it.amount || 0 });
    const list = [...cust.entries()].map(([contact, rows]) => ({ contact, rows: rows.sort((a, b) => a.mk.localeCompare(b.mk) || (a.item ? 1 : 0) - (b.item ? 1 : 0)), hours: rows.reduce((a, r) => a + r.hours, 0), amt: rows.reduce((a, r) => a + r.amt, 0) }))
      .sort((a, b) => a.contact.localeCompare(b.contact));
    const contacts = [...new Set([...Object.keys(state.settings.contacts || {}), ...Object.values(state.settings.projects || {}).map(p => p.contact).filter(Boolean)])].sort((a, b) => a.localeCompare(b));
    const range = months.length ? (months.length > 1 ? `${C.monthLabel(months[0])} to ${C.monthLabel(months[months.length - 1])}` : C.monthLabel(months[0])) : '';
    const xs = state.niXero || {};
    const xNote = xs.loading && !xs.invoices ? '<p class="note">Checking Xero for invoices already raised...</p>'
      : xs.error ? `<p class="note">Could not check Xero (${esc(xs.error)}), so only invoices recorded in this app are taken off. Connect Xero on the Invoicing page.</p>`
      : xs.invoices ? `<p class="note">Checked against ${xs.invoices.length} Xero invoices${matched.length ? `; ${matched.length} item${matched.length === 1 ? '' : 's'} matched and taken off` : ''}.</p>` : '';
    const matchedHTML = matched.length ? `<details class="no-print" style="margin-top:10px"${state.niShowMatched ? ' open' : ''} id="niMatched"><summary class="note" style="cursor:pointer">Matched to Xero invoices (${matched.length})</summary>
        <div class="table-wrap"><table><thead><tr><th>Customer / month</th><th>Work</th><th class="num">Excl GST</th><th>Xero</th><th></th></tr></thead>
        <tbody>${matched.sort((a, b) => a.g.contact.localeCompare(b.g.contact) || a.mk.localeCompare(b.mk)).map(r => `<tr>
          <td>${esc(r.g.contact)}<div class="muted" style="font-size:.75rem">${C.monthLabel(r.mk)}</div></td>
          <td>${esc(r.g.client)}: ${r.g.projects.map(esc).join(', ')}<div class="muted" style="font-size:.75rem">${C.fmtDateNZ(r.g.first)} to ${C.fmtDateNZ(r.g.last)}</div></td>
          <td class="num">${money(r.g.amount + r.g.kmAmt)}</td>
          <td style="white-space:nowrap">${esc(r.m.number)}<div class="muted" style="font-size:.75rem">${C.fmtDateNZ(r.m.date)} · ${money(r.m.total)}${r.m.status === 'DRAFT' ? ' · draft' : r.m.status === 'PAID' ? ' · paid' : ''}</div></td>
          <td><button class="btn btn-small btn-quiet" title="This work is not on ${esc(r.m.number)}: put it back on the list" data-unmatch='${esc(JSON.stringify([r.key, r.m.number]))}'>Not on it</button></td></tr>`).join('')}</tbody></table></div></details>` : '';
    const head = `<div class="panel-head"><h2>Non current work not invoiced</h2><span class="note">${range}</span></div>${xNote}`;
    const form = state.niAdd ? `<form id="niForm" class="no-print" style="display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:6px 0 14px;padding:10px;border:1px solid var(--line);border-radius:8px">
        <label class="field" style="grid-column:1/-1"><span>Bill to</span><input type="text" id="niContact" list="niContacts" required placeholder="Customer name"></label>
        <datalist id="niContacts">${contacts.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
        <label class="field" style="grid-column:1/-1"><span>Description</span><input type="text" id="niDesc" required placeholder="e.g. Garden check 14 Oct, not on INV-0517"></label>
        <label class="field"><span>Month</span><select id="niMonth">${months.slice().reverse().map(m => `<option value="${m}">${C.monthLabel(m)}</option>`).join('')}</select></label>
        <label class="field"><span>Hours (optional)</span><input type="number" id="niHours" min="0" step="0.25"></label>
        <label class="field"><span>Amount excl GST</span><input type="number" id="niAmt" step="0.01" required></label>
        <div style="display:flex;gap:8px;align-items:flex-end"><button class="btn btn-small" type="submit">Add</button><button class="btn btn-small btn-quiet" type="button" id="niCancel">Cancel</button></div>
      </form>` : '';
    const addBtn = `<div style="display:flex;justify-content:flex-end;margin-top:8px"><button class="btn btn-small btn-quiet" id="niAddBtn" type="button">${state.niAdd ? 'Close' : '+ Add item'}</button></div>`;
    if (!list.length) return head + form + `<p class="muted">All billable work before ${C.monthLabel(curMk)} has been invoiced.</p>` + addBtn + matchedHTML + unpaidHTML() + payablesHTML();
    const tH = list.reduce((a, c) => a + c.hours, 0), tA = list.reduce((a, c) => a + c.amt, 0);
    const rowHTML = r => r.item ? `<tr>
            <td style="padding-left:14px">${C.monthLabel(r.mk)}</td>
            <td>${esc(r.item.description)} <span class="chip" style="font-size:.7rem">Added</span></td>
            <td class="num">${r.hours ? hrs(r.hours) : ''}</td><td class="num">${money(r.amt)}</td>
            <td style="white-space:nowrap"><button class="btn btn-small btn-quiet" title="Record that this has been invoiced" data-pidone="${esc(r.item.id)}">Done</button>
            <button class="btn btn-small btn-danger" title="Delete this item" data-pidel="${esc(r.item.id)}">&times;</button></td></tr>` : `<tr>
            <td style="padding-left:14px">${C.monthLabel(r.mk)}</td>
            <td>${esc(r.g.client)}: ${r.g.projects.map(esc).join(', ')}${r.g.reference ? `<div class="muted mono" style="font-size:.75rem">${esc(r.g.reference)}</div>` : ''}${r.ignored ? `<div class="muted" style="font-size:.75rem">Not on Xero ${esc(r.ignored)} <a href="#" data-rematch="${esc(r.key)}">undo</a></div>` : ''}</td>
            <td class="num">${hrs(r.hours)}</td><td class="num">${money(r.amt)}</td>
            <td style="white-space:nowrap"><button class="btn btn-small btn-ghost" data-prep='${esc(JSON.stringify([r.g.client, r.g.projects, r.mk]))}'>Prepare</button>
            <button class="btn btn-small btn-quiet" title="Record that this has been invoiced" data-mkinv='${esc(JSON.stringify({ month: r.mk, client: r.g.client, projects: r.g.projects }))}'>Done</button></td></tr>`;
    return head + form + `<div class="table-wrap"><table>
        <thead><tr><th>Customer / month</th><th>Work</th><th class="num">Hours</th><th class="num">Excl GST</th><th></th></tr></thead>
        <tbody>${list.map(c => `<tr style="background:var(--paper-2, rgba(0,0,0,.03))"><td colspan="2"><strong>${esc(c.contact)}</strong></td><td class="num"><strong>${hrs(c.hours)}</strong></td><td class="num"><strong>${money(c.amt)}</strong></td><td></td></tr>${c.rows.map(rowHTML).join('')}`).join('')}</tbody>
        <tfoot><tr><td colspan="2">Total not invoiced</td><td class="num">${hrs(tH)}</td><td class="num">${money(tA)}</td><td></td></tr></tfoot>
      </table></div>` + addBtn + matchedHTML + unpaidHTML() + payablesHTML();
  }

  function drawDashboardCharts(s, months, isCurrent) {
    if (!window.Chart) return;
    Object.values(state.charts).forEach(c => c.destroy()); state.charts = {};
    const ink = cssVar('--muted'), line = cssVar('--line'), acc = cssVar('--accent'), soil = cssVar('--soil');
    Chart.defaults.font.family = cssVar('--f-body') || 'sans-serif';
    Chart.defaults.color = ink;
    const fmtK = v => '$' + (v >= 1000 ? (v / 1000).toFixed(v >= 10000 ? 0 : 1) + 'k' : v);
    const labels = s.daily.map(x => +x.date.slice(8));
    const actual = s.daily.map(x => x.future ? null : x.cumActual);
    state.charts.cum = new Chart($('#cCum'), {
      type: 'line',
      data: { labels, datasets: [
        { label: 'Actual', data: actual, borderColor: acc, backgroundColor: acc + '22', fill: true, tension: .15, pointRadius: ctx => ctx.dataIndex === actual.filter(v => v !== null).length - 1 ? 4 : 0, pointBackgroundColor: acc, borderWidth: 2.5 },
        { label: 'Target', data: s.daily.map(x => x.cumTarget), borderColor: soil, borderDash: [5, 4], pointRadius: 0, borderWidth: 2, fill: false }
      ] },
      options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { title: i => C.fmtDateLong(s.daily[i[0].dataIndex].date), label: c => `${c.dataset.label}: ${money0(c.parsed.y)}` } } },
        scales: { x: { grid: { display: false }, ticks: { maxTicksLimit: 10, callback: (v, i) => [labels[i], Math.round((i + 1) / labels.length * 100) + '%'] } }, y: { beginAtZero: true, grid: { color: line }, ticks: { callback: fmtK } } } }
    });
    const ms = months.map(m => C.monthStats(state.data, m));
    state.charts.months = new Chart($('#cMonths'), {
      data: { labels: months.map(m => C.monthLabel(m).replace(/ (\d{2})(\d{2})$/, ' $2')), datasets: [
        { type: 'bar', label: 'Timesheet $', data: ms.map(x => x.revenue), backgroundColor: months.map(m => m === s.mk ? acc : acc + '88'), borderRadius: 4, maxBarThickness: 46 },
        { type: 'line', label: 'Target', data: ms.map(x => x.target || null), borderColor: soil, backgroundColor: soil, borderDash: [5, 4], pointRadius: 3, borderWidth: 2 }
      ] },
      options: { maintainAspectRatio: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `${c.dataset.label}: ${money0(c.parsed.y)}` } } },
        scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: line }, ticks: { callback: fmtK } } } }
    });
  }
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (state.view === 'dashboard' && state.data) route(); });


  // ======================================================================
  // PERFORMANCE (financial year to date from Xero, against the same point last year)
  // ======================================================================
  const FY_MONTHS = ['Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar'];
  const nzToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Auckland' }).format(new Date());
  const shortDate = s => { const d = C.parseISO(s); return `${d.getUTCDate()} ${C.MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
  const moneyK = n => { const a = Math.abs(n || 0), s = n < 0 ? '-' : ''; return a >= 1e6 ? `${s}$${(a / 1e6).toFixed(2)}m` : a >= 1e4 ? `${s}$${Math.round(a / 1e3)}k` : a >= 1e3 ? `${s}$${(a / 1e3).toFixed(1)}k` : money0(n); };
  const pctTxt = (n, dp = 1) => (n == null || !isFinite(n)) ? '-' : (Math.round(n * 1000) / 10).toFixed(dp).replace(/\.0$/, '') + '%';
  const signMoney = n => (n > 0 ? '+' : n < 0 ? '-' : '') + moneyK(Math.abs(n));

  function perfAsAt(mode) {
    const t = nzToday();
    return mode === 'today' ? t : C.addDays(C.monthStart(C.monthKey(t)), -1); // last day of the previous month
  }
  async function loadPerf(force) {
    const P = state.perf;
    const asAt = perfAsAt(P.mode);
    P.loading = true; P.error = null;
    try {
      const r = await fetch('/api/xero-performance?asAt=' + asAt, { headers: { accept: 'application/json' } });
      const ct = r.headers.get('content-type') || '';
      if (!ct.includes('json')) throw Object.assign(new Error('The Performance page reads from Xero, which works once the app runs on Netlify.'), { local: true });
      const j = await r.json();
      if (!r.ok) throw Object.assign(new Error(j.error || 'Xero request failed (' + r.status + ')'), { needsReconnect: j.needsReconnect });
      P.cache[asAt] = j; P.data = j;
    } catch (e) { P.error = e; P.data = null; }
    P.loading = false;
    if (state.view === 'performance') route();
  }

  // Everything the page shows, worked out from the Xero data
  function perfModel(X) {
    const lines = new Map();
    const add = (src, which) => (src?.lines || []).forEach(l => {
      const k = l.group + '|' + l.key;
      const o = lines.get(k) || { group: l.group, name: l.name, people: l.people || null, ty: 0, ly: 0 };
      o[which] += l.value; lines.set(k, o);
    });
    add(X.ty, 'ty'); add(X.ly, 'ly');
    const L = [...lines.values()].filter(l => Math.abs(l.ty) > 0.005 || Math.abs(l.ly) > 0.005);
    const sum = (g, w) => L.filter(l => l.group === g).reduce((a, l) => a + l[w], 0);
    const yr = w => {
      const income = sum('income', w), other = sum('otherIncome', w), cogs = sum('cogs', w), exp = sum('expenses', w);
      const people = { wages: 0, kiwisaver: 0, acc: 0, contractors: 0 };
      L.forEach(l => { if (l.people) people[l.people] += l[w]; });
      const employ = people.wages + people.kiwisaver + people.acc;
      return { income, other, cogs, exp, gp: income - cogs, np: income + other - cogs - exp, people, employ, labour: employ + people.contractors };
    };
    const ty = yr('ty'), ly = yr('ly');

    // Monthly series and outlook. Outlook uses completed months only: this year's pace against last
    // year's, applied to last year's remaining months (keeps last year's seasonal pattern).
    const mt = X.months?.ty || [], ml = X.months?.ly || [];
    const lastIsMonthEnd = X.asAt === C.monthEnd(C.monthKey(X.asAt));
    const done = Math.max(0, (X.nMonths || 0) - (lastIsMonthEnd ? 0 : 1));
    const f = (m, k) => m ? (k === 'np' ? m.income + m.otherIncome - m.cogs - m.expenses : k === 'labour' ? m.people.wages + m.people.kiwisaver + m.people.acc + m.people.contractors : m[k]) : 0;
    const part = (arr, k, a, b) => arr.slice(a, b).reduce((s, m) => s + f(m, k), 0);
    const ratio = (a, b) => b ? a / b : 1;
    const haveMonths = ml.some(Boolean);
    let outlook = null;
    if (haveMonths && done > 0) {
      const proj = k => { const g = ratio(part(mt, k, 0, done), part(ml, k, 0, done)); return part(mt, k, 0, done) + g * part(ml, k, done, 12); };
      const income = proj('income') + proj('otherIncome'), costs = proj('cogs') + proj('expenses');
      outlook = { income: proj('income'), np: income - costs, lyIncome: part(ml, 'income', 0, 12), lyNp: part(ml, 'np', 0, 12), done };
    }

    // Revenue by client
    const cty = X.clients?.ty || {}, cly = X.clients?.ly || {};
    const names = [...new Set([...Object.keys(cty), ...Object.keys(cly)])];
    const clients = names.map(n => ({ name: n, ty: cty[n] || 0, ly: cly[n] || 0 })).filter(c => Math.abs(c.ty) > 0.5 || Math.abs(c.ly) > 0.5).sort((a, b) => b.ty - a.ty || b.ly - a.ly);
    const cTot = { ty: clients.reduce((a, c) => a + c.ty, 0), ly: clients.reduce((a, c) => a + c.ly, 0) };
    // Listed: clients over $2,000 this year. Lapsed: over $5,000 last year but under $2,000 this year.
    // Everyone else is grouped as "Other clients", so the total still adds up to all invoiced revenue.
    const MIN_CLIENT = 2000, MIN_LAPSED = 5000;
    const listed = clients.filter(c => c.ty >= MIN_CLIENT);
    const lapsed = clients.filter(c => c.ty < MIN_CLIENT && c.ly >= MIN_LAPSED).sort((a, b) => b.ly - a.ly);
    const small = clients.filter(c => !listed.includes(c) && !lapsed.includes(c));
    if (small.length) listed.push({ name: `Other clients (${small.length})`, ty: small.reduce((a, c) => a + c.ty, 0), ly: small.reduce((a, c) => a + c.ly, 0), other: true });
    clients.splice(0, clients.length, ...listed);

    // Balance sheet and debtor days (receivables include GST, so compare with revenue incl GST)
    const bs = X.bs;
    const days = (from, to) => Math.round((C.parseISO(to) - C.parseISO(from)) / 864e5) + 1;
    const dd = (ar, rev, from, to) => rev > 0 ? ar / (rev * 1.15) * days(from, to) : null;
    const pos = bs ? {
      cash: bs.bank, ar: bs.receivables, ap: bs.payables,
      wc: [0, 1].map(i => (bs.bank[i] || 0) + (bs.currentAssets[i] || 0) - (bs.currentLiabilities[i] || 0)),
      dd: [dd(bs.receivables[0], ty.income, X.fyStart, X.asAt), dd(bs.receivables[1], ly.income, X.lyFyStart, X.lyAsAt)]
    } : null;
    return { L, ty, ly, mt, ml, done, outlook, clients, lapsed, cTot, pos, haveMonths };
  }

  // Part month in "To today" view: the month is not finished and month-end invoices are not raised yet,
  // so add the month's work not yet invoiced (timesheet less what is invoiced in the app or matched in Xero,
  // plus uninvoiced landscaping materials, Other items and pending items). Excl GST.
  function perfWip(X) {
    const mk = C.monthKey(X.asAt);
    if (X.asAt === C.monthEnd(mk) || !X.nMonths) return null;
    const idx = X.nMonths - 1, xs = state.niXero || {};
    const end = C.monthEnd(mk), start = C.monthStart(mk);
    let work = 0, mats = 0, other = 0;
    for (const gx of invoiceGroups(mk)) {
      if (isInvoiced(mk, gx.client, gx.projects) || xeroMatch(gx)) continue;
      work += gx.amount + gx.kmAmt;
    }
    for (const it of (state.settings.pendingItems || [])) if (!it.done && it.month === mk) work += +it.amount || 0;
    for (const x of (state.config.materials || [])) if (!x.invoice && x.date >= start && x.date <= end) mats += C.matCalc(x).total;
    for (const o of (state.config.otherItems || [])) if (!o.invoice && o.date >= start && o.date <= end) other += otherAmt(o);
    return { mk, idx, work, mats, other, total: work + mats + other, checking: !xs.invoices && !xs.error, xeroError: xs.error || null };
  }

  // Change chip: green when the movement is good for the business, red when bad
  function delta(tyV, lyV, goodWhenUp = true, asPts = false, pctOnly = false) {
    if (lyV == null || tyV == null) return '';
    const d = tyV - lyV;
    if (Math.abs(d) < 0.5 && !asPts) return '<span class="delta flat">No change</span>';
    const up = d > 0, good = goodWhenUp == null ? null : up === goodWhenUp;
    const cls = good == null ? 'flat' : good ? 'good' : 'bad';
    const txt = asPts ? `${up ? '+' : ''}${(d * 100).toFixed(1)} pts`
      : pctOnly ? `${up ? '+' : ''}${pctTxt(d / Math.abs(lyV || 1))}`
      : lyV && Math.abs(lyV) >= Math.abs(tyV) * 0.1 ? `${up ? '+' : ''}${pctTxt(d / Math.abs(lyV))} · ${signMoney(d)}` : `${signMoney(d)}`;
    return `<span class="delta ${cls}"><span aria-hidden="true">${up ? '&#9650;' : '&#9660;'}</span>${txt}</span>`;
  }
  function kpi(label, tyV, lyV, { good = true, sub = '', fmt = money0, lead = false, pts = false, pctOnly = false } = {}) {
    return `<div class="kpi ${lead ? 'lead' : ''}">
      <span class="label">${label}</span>
      <span class="value">${tyV == null ? '-' : fmt(tyV)}</span>
      <span class="sub">Last year ${lyV == null ? '-' : fmt(lyV)} ${delta(tyV, lyV, good, pts, pctOnly)}</span>
      ${sub ? `<span class="sub">${sub}</span>` : ''}
    </div>`;
  }

  // ---------- Performance page: headings only, click a heading for the detail ----------
  // Every panel on the page is shut to its heading. Which ones are open is remembered in this browser.
  const perfFold = {
    open: new Set(store.get('gs.perfOpen', [])),
    key: p => { const h = p.querySelector(':scope > .panel-head h2'); return h ? h.textContent.trim().replace(/\s+/g, ' ') : ''; },
    apply(view) {
      for (const p of view.querySelectorAll('.panel')) {
        const k = perfFold.key(p); if (!k) continue;
        const shut = !perfFold.open.has(k);
        if (p.classList.contains('pf') && p.classList.contains('pf-shut') === shut) continue;
        p.classList.add('pf'); p.classList.toggle('pf-shut', shut);
        const head = p.querySelector(':scope > .panel-head');
        head.setAttribute('role', 'button'); head.setAttribute('tabindex', '0'); head.setAttribute('aria-expanded', String(!shut));
        head.title = shut ? 'Click to show the detail' : 'Click to hide the detail';
      }
    },
    toggle(p) {
      const k = perfFold.key(p); if (!k) return;
      if (perfFold.open.has(k)) perfFold.open.delete(k); else perfFold.open.add(k);
      store.set('gs.perfOpen', [...perfFold.open]);
      perfFold.apply($('#view-performance'));
      // charts drawn while their panel was shut have no size yet
      requestAnimationFrame(() => { [...Object.values(state.pcharts || {}), state.cfChart].forEach(c => { try { c && c.resize(); } catch { /* chart gone */ } }); });
    },
    setAll(openAll) {
      const view = $('#view-performance');
      perfFold.open = new Set(openAll ? [...view.querySelectorAll('.panel')].map(perfFold.key).filter(Boolean) : []);
      store.set('gs.perfOpen', [...perfFold.open]);
      perfFold.apply(view);
      requestAnimationFrame(() => { [...Object.values(state.pcharts || {}), state.cfChart].forEach(c => { try { c && c.resize(); } catch { /* chart gone */ } }); });
    },
    init() {
      const view = $('#view-performance'); if (!view || perfFold.ready) return; perfFold.ready = true;
      const st = document.createElement('style');
      st.textContent = `#view-performance .panel.pf > .panel-head{cursor:pointer;user-select:none}
        #view-performance .panel.pf > .panel-head h2::before{content:"";display:inline-block;width:.45em;height:.45em;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(45deg);margin:0 .6em .18em .1em;opacity:.55;transition:transform .15s}
        #view-performance .panel.pf.pf-shut > .panel-head h2::before{transform:rotate(-45deg);margin-bottom:.08em}
        #view-performance .panel.pf.pf-shut > :not(.panel-head){display:none !important}
        #view-performance .panel.pf.pf-shut > .panel-head{margin-bottom:0}
        #view-performance .panel.pf > .panel-head:hover h2{color:var(--accent)}
        #view-performance .panel.pf > .panel-head:focus-visible{outline:2px solid var(--accent);outline-offset:4px;border-radius:4px}
        #view-performance .grid-2{align-items:start}`;
      document.head.appendChild(st);
      const hit = e => { const h = e.target.closest('.panel.pf > .panel-head'); return h && !e.target.closest('button,a,input,select,textarea,label') ? h.parentElement : null; };
      view.addEventListener('click', e => { const p = hit(e); if (p) perfFold.toggle(p); });
      view.addEventListener('keydown', e => { if (e.key !== 'Enter' && e.key !== ' ') return; const p = e.target.matches?.('.panel.pf > .panel-head') ? e.target.parentElement : null; if (p) { e.preventDefault(); perfFold.toggle(p); } });
      // panels are redrawn piece by piece (cashflow, contracts, payroll), so re-apply whenever the page changes
      new MutationObserver(() => perfFold.apply(view)).observe(view, { childList: true, subtree: true });
    }
  };

  function renderPerformance(el) {
    perfFold.init();
    const P = state.perf;
    const asAt = perfAsAt(P.mode);
    if (P.cache[asAt]) P.data = P.cache[asAt];
    else if (!P.loading && !P.error) loadPerf();
    const X = P.cache[asAt] || null;
    const fyLabel = d => { const [y, m] = d.split('-').map(Number); const s = m > 3 ? y : y - 1; return `${s}/${String(s + 1).slice(2)}`; };

    const head = `
      <div class="view-head">
        <div><div class="label">Financial performance</div><h1>${fyLabel(asAt)} year to date</h1>
          <div class="note">${X ? `1 Apr ${X.fyStart.slice(0, 4)} to ${shortDate(X.asAt)}, against 1 Apr ${X.lyFyStart.slice(0, 4)} to ${shortDate(X.lyAsAt)} · from Xero, accrual basis, excl GST` : 'From Xero, compared with the same point last year'}</div></div>
        <div class="controls">
          <div class="seg" role="group" aria-label="Period">
            <button data-pmode="months" aria-pressed="${P.mode === 'months'}" title="Invoices are dated at month end, so completed months give the fairest comparison">To end of ${C.MONTHS[C.parseISO(perfAsAt('months')).getUTCMonth()]}</button>
            <button data-pmode="today" aria-pressed="${P.mode === 'today'}">To today</button>
          </div>
          <button class="btn btn-quiet btn-small" id="pFoldAll" title="Open every section, or shut them all to their headings">${perfFold.open.size ? 'Headings only' : 'Open all'}</button>
          <button class="btn btn-quiet btn-small" id="pRefresh" ${P.loading ? 'disabled' : ''}>${P.loading ? 'Loading ...' : 'Refresh'}</button>
        </div>
      </div>`;

    if (!X) {
      let body = '<div class="panel"><p class="muted">Getting the figures from Xero ...</p></div>';
      if (P.error && !P.loading) {
        const e = P.error;
        body = e.local ? `<div class="callout">${esc(e.message)}</div>`
          : e.needsReconnect ? reconnectHTML(e.message)
          : `<div class="callout">Could not get the figures from Xero: ${esc(e.message)} <button class="btn btn-small btn-quiet" id="pRetry">Try again</button></div>`;
      }
      el.innerHTML = head + body;
      wirePerfHead(el);
      if ($('#pRetry')) $('#pRetry').onclick = () => { loadPerf(true); route(); };
      return;
    }

    // Reports refused (only invoices came back): ask to reconnect rather than show zeros
    if (!X.ty && !X.ly) {
      el.innerHTML = head + reconnectHTML((X.errors || [])[0] || 'Xero did not return the reports');
      wirePerfHead(el);
      return;
    }
    const M = perfModel(X);
    M.wip = perfWip(X);
    if (M.wip) loadNiXero(() => { if (state.view === 'performance') renderPerformance(el); });
    const { ty, ly, pos, outlook } = M;
    const W = M.wip, wMon = W ? C.monthLabel(W.mk).split(' ')[0] : '';
    const margin = (a, b) => b ? a / b : null;
    const top = M.clients[0];
    const updated = new Date(X.fetchedAt).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });

    el.innerHTML = head + `
      ${X.errors?.length ? `<div class="callout">Some figures could not be read from Xero: ${X.errors.map(esc).join('; ')}${X.needsReconnect || X.errors.some(e => /401|not authori[sz]ed/i.test(e)) ? ' · Xero is not allowing this data. <a href="/api/xero-connect?back=performance">Reconnect Xero</a> and allow access when Xero asks.' : ''}</div>` : ''}

      <div class="kpis">
        ${kpi('Revenue', ty.income, ly.income, { lead: true, sub: outlook ? `Full-year outlook ${moneyK(outlook.income)} (last year ${moneyK(outlook.lyIncome)})` : '' })}
        ${kpi('Gross profit', ty.gp, ly.gp, { sub: `Margin ${pctTxt(margin(ty.gp, ty.income))} (last year ${pctTxt(margin(ly.gp, ly.income))})` })}
        ${kpi('Operating expenses', ty.exp, ly.exp, { good: false, sub: `${pctTxt(margin(ty.exp, ty.income))} of revenue (last year ${pctTxt(margin(ly.exp, ly.income))})` })}
        ${kpi('Net profit', ty.np, ly.np, { sub: `Margin ${pctTxt(margin(ty.np, ty.income))} (last year ${pctTxt(margin(ly.np, ly.income))})${outlook ? ` · outlook ${moneyK(outlook.np)}` : ''}` })}
      </div>

      ${pos ? `<div class="kpis kpis-quiet">
        ${kpi(`Cash at bank`, pos.cash[0], pos.cash[1], { sub: `At ${shortDate(X.asAt)}` })}
        ${kpi('Owed to you', pos.ar[0], pos.ar[1], { good: null, sub: pos.dd[0] != null ? `About ${Math.round(pos.dd[0])} days of sales (last year ${pos.dd[1] != null ? Math.round(pos.dd[1]) : '-'})` : 'Incl GST' })}
        ${kpi('You owe suppliers', pos.ap[0], pos.ap[1], { good: false, sub: 'Accounts payable, incl GST' })}
        ${kpi('Working capital', pos.wc[0], pos.wc[1], { sub: 'Bank + current assets - current liabilities' })}
      </div>` : ''}

      <div class="panel" id="cfPanel"></div>

      <div class="panel" id="ctPanel"></div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><h2>Cumulative revenue</h2>
            <div class="legend"><span><i style="background:var(--accent)"></i>This year</span><span><i class="dash" style="--c:var(--soil)"></i>Last year</span>${W ? '<span><i style="background:var(--good-soft);height:8px;border:1px solid var(--good)"></i>Work not yet invoiced</span>' : ''}${outlook ? '<span><i class="dot" style="--c:var(--accent)"></i>Outlook</span>' : ''}</div></div>
          <div class="chart-box"><canvas id="pCum" aria-label="Cumulative revenue this year against last year"></canvas></div>
          ${W ? `<p class="note">${esc(wMon)} is not finished: the dotted part of this year's line is only what is in Xero so far, as month-end invoices are dated the last day of the month. The shaded part adds ${esc(wMon)} work not yet invoiced: ${money0(W.total)}${W.mats || W.other ? ` (timesheet ${money0(W.work)}${W.mats ? `, materials ${money0(W.mats)}` : ''}${W.other ? `, other items ${money0(W.other)}` : ''})` : ' from the timesheet'}, excl GST.${W.checking ? ' Checking Xero for invoices already raised ...' : W.xeroError ? ' Could not check Xero, so only invoices recorded in this app are taken off.' : ''}</p>` : ''}
          ${outlook ? `<p class="note">Outlook: the completed months' pace against last year, applied to last year's remaining months. It keeps last year's seasonal pattern.</p>` : ''}
        </div>
        <div class="panel">
          <div class="panel-head"><h2>What changed net profit</h2><span class="note">Last year to this year, same period</span></div>
          <div class="chart-box tall"><canvas id="pBridge" aria-label="Net profit bridge from last year to this year"></canvas></div>
        </div>
      </div>

      ${wagesHTML(M, X)}
      ${payrollHTML(X)}

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><h2>Net profit by month</h2>
            <div class="legend"><span><i style="background:var(--accent)"></i>This year</span><span><i style="background:var(--soil)"></i>Last year</span></div></div>
          <div class="chart-box"><canvas id="pMonths" aria-label="Net profit by month, this year and last year"></canvas></div>
          ${P.mode === 'today' ? `<p class="note">${C.monthLabel(C.monthKey(X.asAt))} is part way through. Invoices are dated at month end, so it will look low until then.</p>` : ''}
        </div>
        <div class="panel">
          <div class="panel-head"><h2>Revenue by client</h2><span class="note">Clients over $2,000 this year · invoices less credit notes, excl GST</span></div>
          ${top && M.cTot.ty ? `<p class="note" style="margin-top:-6px">${esc(top.name)} is ${pctTxt(top.ty / M.cTot.ty, 0)} of revenue this year${M.cTot.ly && top.ly ? ` (${pctTxt(top.ly / M.cTot.ly, 0)} last year)` : ''}.</p>` : ''}
          <div class="table-wrap"><table>
            <thead><tr><th>Client</th><th class="num">This year</th><th class="num">Last year</th><th class="num">Change</th><th>Share</th></tr></thead>
            <tbody>${M.clients.map(c => `<tr${c.other ? ' class="muted-row"' : ''}>
              <td>${esc(c.name)}</td><td class="num">${money0(c.ty)}</td><td class="num muted">${money0(c.ly)}</td>
              <td class="num">${c.other ? delta(c.ty, c.ly) : !c.ly ? '<span class="delta good">New</span>' : !c.ty ? '<span class="delta bad">None yet</span>' : delta(c.ty, c.ly)}</td>
              <td><div class="bar-cell"><span class="bar" style="flex:none;width:${M.cTot.ty ? Math.max(2, Math.round(c.ty / M.cTot.ty * 100)) : 0}px"></span><span class="muted num">${M.cTot.ty ? Math.round(c.ty / M.cTot.ty * 100) : 0}%</span></div></td>
            </tr>`).join('') || '<tr><td colspan="5" class="muted">No invoices in either period.</td></tr>'}</tbody>
            ${M.lapsed.length ? `<tbody class="lapsed">
              <tr class="group-head"><td colspan="5">Not invoiced this year <span class="note">(over $5,000 last year)</span></td></tr>
              ${M.lapsed.map(c => `<tr><td>${esc(c.name)}</td><td class="num">${money0(c.ty)}</td><td class="num muted">${money0(c.ly)}</td><td class="num"><span class="delta bad">${signMoney(c.ty - c.ly)}</span></td><td class="muted num">${pctTxt(c.ly / (M.cTot.ly || 1), 0)} of last year</td></tr>`).join('')}</tbody>` : ''}
            <tfoot><tr><td>Total, all clients</td><td class="num">${money0(M.cTot.ty)}</td><td class="num">${money0(M.cTot.ly)}</td><td class="num">${delta(M.cTot.ty, M.cTot.ly)}</td><td></td></tr></tfoot>
          </table></div>
        </div>
      </div>

      ${pnlTableHTML(M)}
      <p class="note">Updated from Xero at ${updated}. Refresh picks up anything entered in Xero since.</p>`;

    wirePerfHead(el);
    $$('[data-pnl-all]', el).forEach(b => b.onclick = () => { P.allLines = !P.allLines; renderPerformance(el); });
    if ($('#payRetry')) $('#payRetry').onclick = () => { state.perf.payroll.error = null; route(); };
    drawPerfCharts(M, X);
    renderCashflow($('#cfPanel', el));
    renderContracts($('#ctPanel', el));
    perfFold.apply(el);
  }
  // ======================================================================
  // CONTRACT TRACKER (Performance page)
  // Each contract (a purchase order or offer of service) has a value; claims are the Xero sales invoices to that
  // customer carrying the contract's PO or reference, split by the kind of line on the invoice. Credits are Xero
  // credit notes applied to those invoices plus any credit entered here. Work on the timesheet that is not yet on a
  // Xero invoice is shown separately. All excl GST. Kept in settings.contracts.
  // ======================================================================
  const CT_SEED = [
    { id: 'ac-sf', name: 'AC SF: Sports Delivery Contract Support', contact: 'Auckland Council', refs: '6500136549', term: 'annual', start: '2026-07-01', end: '', value: 119400, hours: 780, km: 3000, variations: [], credits: [],
      note: 'Offer of service: 780 hours at $150 (about 65 a month) plus 3,000 km at $0.80. Contract year taken as 1 July to 30 June. INV-0526 ($2,400, October tender evaluation) is to be credited here once it is paid under the AC Tender PO.' },
    { id: 'ac-tender', name: 'AC Tender: P27 Sports Field Tender Evaluation', contact: 'Auckland Council', refs: '6500168661', term: 'fixed', start: '2026-07-01', end: '', value: 8250, hours: 162, km: 0,
      variations: [{ label: 'VO1, signed 24 Sep 2026 (August, September and October hours)', amount: 10087.5 }, { label: 'VO2 (to process): contract extension, Oct to Dec 2026', amount: 6000 }], credits: [],
      note: 'Contract AC898988: maximum fee $8,250 (55 hours at $150), Variation 1 $10,087.50, then the $6,000 extension still with Council. The November invoice cannot be paid until the extension is through. INV-0526 (October, $2,400) was claimed on the AC SF PO and moves here once the extension is through.' },
    { id: 'ac-riverhead', name: 'AC Riverhead War Memorial: Sports Field Renewal', contact: 'Auckland Council', refs: '3000435011', term: 'fixed', start: '2026-09-01', end: '', value: 3436, hours: 0, km: 0,
      variations: [{ label: 'Variation: Oct to Nov visits, grow-in, soil testing, project report', amount: 2890 }], credits: [],
      note: 'From Fee Proposal.xlsx: September site visits and soil testing $3,436, variation $2,890. Soil testing ($349) is in both figures.' },
    { id: 'tau-stadiums', name: 'TAU Stadiums: Contract Specification Review and Redevelopment', contact: 'Tātaki Auckland Unlimited', refs: '6500170479', term: 'fixed', start: '2026-10-05', end: '', value: 15000, hours: 102, km: 500, variations: [], credits: [],
      note: 'Signed agreement of 5 October 2026, maximum fixed fee $15,000: 62 hours at $150, 40 subcontractor hours at $120, data collection report $500 and 500 km at $0.80. Completion date 4 December 2026, extendable by agreement.' }
  ];
  const CT_REV = 3;
  // Bring contracts saved by an earlier version up to date, once (9 Dec 2026: tender Variation 1, Tātaki contract)
  function ctUpgrade(list) {
    const seed = id => clone(CT_SEED.find(c => c.id === id));
    const has = ref => list.find(c => String(c.refs || '').split(/[,;]/).map(normRef).includes(ref));
    const t = list.find(c => c.id === 'ac-tender') || has('6500168661');
    if (t) {
      const S = seed('ac-tender');
      t.variations = t.variations || [];
      if (!t.variations.some(v => Math.abs((+v.amount || 0) - 10087.5) < 0.005 || /variation 1\b|\bVO1\b/i.test(v.label || ''))) t.variations.unshift(S.variations[0]);
      // 10 Dec 2026: Council's own names for the two variations (only where the wording is still the app's)
      t.variations.forEach(v => { if (/^Variation 1, signed 24 Sep 2026/.test(v.label || '')) v.label = S.variations[0].label; else if (/^Contract extension, Oct to Dec 2026/.test(v.label || '')) v.label = S.variations[1].label; });
      if ((+t.hours || 0) === 95) t.hours = S.hours;
      if (!t.note || /^Offer of service P27 price evaluation/.test(t.note)) t.note = S.note;
    }
    if (!has('6500170479') && !list.some(c => c.id === 'tau-stadiums')) list.push(seed('tau-stadiums'));
  }
  const CT_CATS = ['Site visits', 'Admin and meetings', 'Technical support', 'P27', 'Manurewa LB', 'Consulting services', 'Reports', 'Soil testing', 'Vehicle', 'Parking and tolls', 'Disbursements'];
  // Which column an invoice line belongs in, from its wording
  function claimCategory(desc) {
    const d = String(desc || '').trim();
    if (/^(vehicle|mileage)\b|^travel\b/i.test(d)) return 'Vehicle';
    if (/parking|car ?park|\btolls?\b/i.test(d)) return 'Parking and tolls';
    if (/soil test/i.test(d)) return 'Soil testing';
    if (/subscription|monday\.?com|mondat\.com|printing|disbursement/i.test(d)) return 'Disbursements';
    if (/^p27\b/i.test(d)) return 'P27';
    if (/manurewa/i.test(d)) return 'Manurewa LB';
    if (/^(sports? ?fields? ?|site ?|field ?)visits?\b|^site visits?/i.test(d)) return 'Site visits';
    if (/^(admin|administration|contract a(d)?min)\b|^emails?\s*\//i.test(d)) return 'Admin and meetings';
    if (/technical support|^general technical/i.test(d)) return 'Technical support';
    if (/\breport\b/i.test(d) && !/consult/i.test(d)) return 'Reports';
    return 'Consulting services';
  }
  const ctNonTime = new Set(['Vehicle', 'Parking and tolls', 'Soil testing', 'Disbursements']);
  function contractsList() {
    const S = state.settings;
    if (!Array.isArray(S.contracts)) { S.contracts = clone(CT_SEED); S.contractsRev = CT_REV; }
    else if ((+S.contractsRev || 1) < CT_REV) { ctUpgrade(S.contracts); S.contractsRev = CT_REV; }
    return S.contracts;
  }
  const ctUI = () => (state.perf.ct = state.perf.ct || { open: {}, edit: null, year: {}, data: null, loading: false, error: null, from: null });
  const ctRefs = c => String(c.refs || '').split(/[,;]/).map(normRef).filter(Boolean);
  const ctShift = (s, k) => { const [y, m, d] = s.split('-').map(Number); const mk = `${y + k}-${C.pad(m)}`; const last = +C.monthEnd(mk).slice(8); return `${mk}-${C.pad(Math.min(d, last))}`; };
  const ctValue = c => (+c.value || 0) + (c.variations || []).reduce((a, v) => a + (+v.amount || 0), 0);
  // The period being tracked: the whole contract, or one contract year of an annual one
  function ctPeriod(c, pick) {
    const t = nzToday(), start = /^\d{4}-\d{2}-\d{2}$/.test(c.start || '') ? c.start : t;
    if (c.term !== 'annual') { const end = c.end || ''; return { start, end, to: end && end < t ? end : t, n: 0, count: 1 }; }
    let cur = 0; while (ctShift(start, cur + 1) <= t && cur < 30) cur++;
    const n = Math.min(cur, Math.max(0, pick == null ? cur : +pick));
    const s = ctShift(start, n), e = C.addDays(ctShift(start, n + 1), -1);
    return { start: s, end: e, to: e < t ? e : t, n, count: cur + 1, annual: true };
  }
  const ctDays = (a, b) => Math.round((C.parseISO(b) - C.parseISO(a)) / 864e5) + 1;
  const ctEarliest = () => contractsList().map(c => c.start).filter(s => /^\d{4}-\d{2}-\d{2}$/.test(s || '')).sort()[0] || C.addDays(nzToday(), -365);

  async function loadContracts() {
    const U = ctUI(), from = ctEarliest();
    U.loading = true; U.error = null;
    try {
      const r = await fetch('/api/xero-contracts?from=' + from, { headers: { accept: 'application/json' } });
      const ct = r.headers.get('content-type') || '';
      if (!ct.includes('json')) throw new Error('The contract tracker reads from Xero, which works once the app runs on Netlify with the new xero-contracts file uploaded.');
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(j.error || 'Xero request failed (' + r.status + ')');
      U.data = j; U.from = from;
    } catch (e) { U.error = e; U.data = null; }
    U.loading = false;
    const box = $('#ctPanel'); if (box && state.view === 'performance') renderContracts(box);
  }

  // Everything shown for one contract
  function ctModel(c, J, pick) {
    const P = ctPeriod(c, pick), refs = ctRefs(c);
    const cid = (state.settings.contacts || {})[c.contact], name = normName(c.contact);
    const mine = d => ((cid && d.contactId === cid) || normName(d.contactName) === name) && (!refs.length || refs.includes(normRef(d.reference)));
    const inPeriod = date => date >= P.start && (!P.end || date <= P.end);
    const rows = [], cats = {};
    let hours = 0, km = 0;
    for (const i of (J.invoices || [])) {
      if (!mine(i) || !inPeriod(i.date)) continue;
      const by = {};
      const lines = i.lines && i.lines.length ? i.lines : [{ d: i.heading || '', q: 0, u: 0, a: i.subTotal }];
      for (const l of lines) {
        let k = claimCategory(l.d);
        // a plain "Consulting services - name (dates)" line takes its column from the invoice heading (eg a P27 heading)
        if (k === 'Consulting services' && /^consulting services?\b/i.test(String(l.d || '').trim())) { const hk = claimCategory(i.heading); if (hk === 'P27' || hk === 'Manurewa LB') k = hk; }
        by[k] = C.round2((by[k] || 0) + l.a); cats[k] = C.round2((cats[k] || 0) + l.a);
        if (k === 'Vehicle') km += l.q || 0;
        else if (!ctNonTime.has(k) && l.u >= 40 && l.u <= 400) hours += l.q || 0;
      }
      rows.push({ kind: 'inv', id: i.id, date: i.date, number: i.number, status: i.status, heading: i.heading, by, total: C.round2(lines.reduce((a, l) => a + l.a, 0)), credit: i.credited || 0, creditNote: i.credited ? 'Xero credit note' : '' });
    }
    // Xero credit notes for this contract that are not yet applied to an invoice
    for (const n of (J.creditNotes || [])) {
      if (!mine(n) || !inPeriod(n.date) || !(n.remaining > 0)) continue;
      rows.push({ kind: 'credit', date: n.date, number: n.number, status: 'Credit note', by: {}, total: 0, credit: n.remaining, creditNote: 'Not yet applied to an invoice' });
    }
    // Credits entered here: against a claim when its invoice number is given, otherwise on their own row
    for (const k of (c.credits || [])) {
      if (k.date && !inPeriod(k.date)) continue;
      const amt = +k.amount || 0; if (!amt) continue;
      const hit = k.invoice && rows.find(r => r.kind === 'inv' && r.number === k.invoice);
      if (hit) { hit.credit = C.round2(hit.credit + amt); hit.creditNote = [hit.creditNote, k.label || 'Credit entered here'].filter(Boolean).join('; '); hit.manual = (hit.manual || []).concat(k.id); }
      else rows.push({ kind: 'credit', date: k.date || P.to, number: k.invoice || '', status: 'Credit', by: {}, total: 0, credit: amt, creditNote: k.label || 'Credit entered here', manualId: k.id });
    }
    rows.sort((a, b) => a.date.localeCompare(b.date) || String(a.number).localeCompare(String(b.number)));
    // Timesheet work for this contract that is not on a Xero invoice yet
    const wip = [];
    const first = C.monthKey(P.start > (state.settings.fromDate || '2026-09-01') ? P.start : (state.settings.fromDate || '2026-09-01'));
    for (let mk = first; mk <= C.monthKey(P.to); mk = C.monthKey(C.addDays(C.monthEnd(mk), 1))) {
      for (const gx of invoiceGroups(mk)) {
        if (normName(gx.contact) !== name || (refs.length && !refs.includes(normRef(gx.reference)))) continue;
        if (gx.last < P.start || (P.end && gx.first > P.end)) continue;
        if (isInvoiced(mk, gx.client, gx.projects)) continue;
        if (rows.some(r => r.kind === 'inv' && r.date >= gx.last)) continue;
        wip.push({ mk, amount: C.round2(gx.amount + gx.kmAmt), hours: gx.hours, kms: gx.kms });
      }
    }
    const sum = (xs, f) => C.round2(xs.reduce((a, x) => a + f(x), 0));
    const claimed = sum(rows, r => r.total), credits = sum(rows, r => r.credit), net = C.round2(claimed - credits);
    const wipTot = sum(wip, w => w.amount), value = ctValue(c);
    const used = value ? (net + wipTot) / value : null;
    const elapsed = P.annual ? Math.min(1, ctDays(P.start, P.to) / ctDays(P.start, P.end)) : (P.end ? Math.min(1, ctDays(P.start, P.to) / Math.max(1, ctDays(P.start, P.end))) : null);
    return { c, P, rows, cats: CT_CATS.filter(k => cats[k]), catTot: cats, claimed, credits, net, wip, wipTot, value, remaining: C.round2(value - net - wipTot), used, elapsed,
      hours: hours + sum(wip, w => w.hours || 0), km: km + sum(wip, w => w.kms || 0), drafts: rows.filter(r => r.kind === 'inv' && (r.status === 'DRAFT' || r.status === 'SUBMITTED')).length };
  }

  const ctStatus = s => s === 'PAID' ? '<span class="chip ok">Paid</span>' : s === 'AUTHORISED' ? '<span class="chip">Awaiting payment</span>' : s === 'DRAFT' ? '<span class="chip warn">Draft</span>' : s === 'SUBMITTED' ? '<span class="chip warn">Awaiting approval</span>' : `<span class="chip">${esc(s || '')}</span>`;
  const ctPeriodTxt = P => `${shortDate(P.start)} to ${P.end ? shortDate(P.end) : 'today'}`;
  const ctDash = '<span class="muted">-</span>';
  const ctAmt = n => n ? money(n) : ctDash;

  function ctDetailHTML(M) {
    const { c, P, rows, cats } = M, U = ctUI();
    const span = cats.length + 6;
    const body = rows.map(r => r.kind === 'inv' ? `<tr>
        <td>${C.fmtDateNZ(r.date)}</td><td title="${esc(r.heading || '')}">${esc(r.number)}</td><td>${ctStatus(r.status)}</td>
        ${cats.map(k => `<td class="num">${ctAmt(r.by[k])}</td>`).join('')}
        <td class="num"><strong>${money(r.total)}</strong></td>
        <td class="num" title="${esc(r.creditNote || '')}">${r.credit ? '-' + money(r.credit) : ctDash}</td>
        <td class="num">${money(r.total - r.credit)}</td></tr>`
      : `<tr><td>${C.fmtDateNZ(r.date)}</td><td>${esc(r.number || '')}</td><td><span class="chip warn">${esc(r.status)}</span></td>
        <td colspan="${cats.length + 1}" class="muted">${esc(r.creditNote || '')}</td>
        <td class="num">-${money(r.credit)}${r.manualId ? ` <button class="btn btn-small btn-quiet" data-ct-delcredit="${esc(c.id)}|${esc(r.manualId)}" title="Remove this credit">x</button>` : ''}</td>
        <td class="num">-${money(r.credit)}</td></tr>`).join('');
    const manual = (c.credits || []).filter(k => k.invoice && rows.some(r => (r.manual || []).includes(k.id)));
    const invOpts = rows.filter(r => r.kind === 'inv').map(r => `<option value="${esc(r.number)}">${esc(r.number)} (${C.fmtDateNZ(r.date)})</option>`).join('');
    const facts = [];
    if (+c.hours) facts.push(`<span class="chip ${M.hours > c.hours ? 'bad' : ''}">${hrs(M.hours)} of ${hrs(+c.hours)} hours</span>`);
    else if (M.hours) facts.push(`<span class="chip">${hrs(M.hours)} hours claimed</span>`);
    if (+c.km) facts.push(`<span class="chip ${M.km > c.km ? 'bad' : ''}">${Math.round(M.km).toLocaleString('en-NZ')} of ${(+c.km).toLocaleString('en-NZ')} km</span>`);
    if (P.annual && M.elapsed != null) facts.push(`<span class="chip">${pctTxt(M.elapsed, 0)} of the contract year gone, ${pctTxt(M.used, 0)} of the value used</span>`);
    if (M.drafts) facts.push(`<span class="chip warn">${M.drafts} draft invoice${M.drafts === 1 ? '' : 's'} counted</span>`);
    const yearSel = P.annual && P.count > 1 ? `<label class="field" style="min-width:210px"><span>Contract year</span><select data-ct-year="${esc(c.id)}">${Array.from({ length: P.count }, (_, k) => { const q = ctPeriod(c, k); return `<option value="${k}" ${k === P.n ? 'selected' : ''}>${ctPeriodTxt(q)}</option>`; }).join('')}</select></label>` : '';
    const position = `<table style="max-width:520px"><tbody>
        <tr><td>Contract value${P.annual ? ' (a year)' : ''}</td><td class="num">${money(+c.value || 0)}</td></tr>
        ${(c.variations || []).map(v => `<tr><td>${esc(v.label || 'Variation')}</td><td class="num">${money(+v.amount || 0)}</td></tr>`).join('')}
        ${(c.variations || []).length ? `<tr><td><strong>Approved total</strong></td><td class="num"><strong>${money(M.value)}</strong></td></tr>` : ''}
        <tr><td>Claimed to date${M.credits ? ', less credits' : ''}</td><td class="num">${money(M.net)}</td></tr>
        ${M.wip.map(w => `<tr><td>${esc(C.monthLabel(w.mk))} work not yet invoiced <span class="note">(timesheet${w.hours ? `, ${hrs(w.hours)} hours` : ''})</span></td><td class="num">${money(w.amount)}</td></tr>`).join('')}
      </tbody><tfoot><tr><td>${M.remaining < 0 ? 'Over the approved value by' : 'Remaining'}</td><td class="num" style="${M.remaining < 0 ? 'color:var(--bad)' : ''}">${money(Math.abs(M.remaining))}</td></tr></tfoot></table>`;
    return `<div class="ct-detail" style="display:grid;gap:12px;padding:12px 0 4px;border-top:1px solid var(--line)">
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:end;justify-content:space-between">
        <div><h3 style="margin:0">${esc(c.name)}</h3><div class="note">${esc(c.contact)} · ${c.refs ? 'PO / reference ' + esc(c.refs) : 'all invoices to this customer'} · ${ctPeriodTxt(P)}</div></div>
        <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap">${yearSel}<button class="btn btn-small btn-quiet" data-ct-edit="${esc(c.id)}">${U.edit === c.id ? 'Close set-up' : 'Edit contract'}</button></div>
      </div>
      ${facts.length ? `<div style="display:flex;gap:8px;flex-wrap:wrap">${facts.join('')}</div>` : ''}
      ${c.note ? `<p class="note" style="margin:0">${esc(c.note)}</p>` : ''}
      ${U.edit === c.id ? ctEditHTML(c) : ''}
      <div class="table-wrap"><table>
        <thead><tr><th>Claim date</th><th>Invoice</th><th>Status</th>${cats.map(k => `<th class="num">${esc(k)}</th>`).join('')}<th class="num">Claim total</th><th class="num">Credits</th><th class="num">Net claim</th></tr></thead>
        <tbody>${body || `<tr><td colspan="${span}" class="muted">No Xero invoices with this reference in the period.</td></tr>`}</tbody>
        <tfoot><tr><td colspan="3">Claimed to date</td>${cats.map(k => `<td class="num">${money(M.catTot[k])}</td>`).join('')}<td class="num">${money(M.claimed)}</td><td class="num">${M.credits ? '-' + money(M.credits) : ctDash}</td><td class="num">${money(M.net)}</td></tr>
          ${M.claimed ? `<tr class="muted-row"><td colspan="3">Share of claims</td>${cats.map(k => `<td class="num">${pctTxt(M.catTot[k] / M.claimed, 0)}</td>`).join('')}<td class="num"></td><td class="num"></td><td class="num"></td></tr>` : ''}</tfoot>
      </table></div>
      ${manual.length ? `<p class="note" style="margin:0">Credits entered here against a claim: ${manual.map(k => `${esc(k.invoice)} ${money(+k.amount)}${k.label ? ' (' + esc(k.label) + ')' : ''} <button class="btn btn-small btn-quiet" data-ct-delcredit="${esc(c.id)}|${esc(k.id)}" title="Remove this credit">x</button>`).join(' · ')}</p>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        <label class="field" style="width:150px"><span>Credit date</span><input type="date" data-ct-cdate="${esc(c.id)}" value="${nzToday()}"></label>
        <label class="field" style="width:190px"><span>Against claim</span><select data-ct-cinv="${esc(c.id)}"><option value="">No particular claim</option>${invOpts}</select></label>
        <label class="field" style="flex:1 1 200px"><span>What the credit is for</span><input type="text" data-ct-clabel="${esc(c.id)}" placeholder="eg hours disputed, rate correction"></label>
        <label class="field" style="width:130px"><span>Credit, excl GST</span><input type="number" step="0.01" min="0" data-ct-camt="${esc(c.id)}"></label>
        <button class="btn btn-small" data-ct-addcredit="${esc(c.id)}">Add credit</button>
      </div>
      <p class="note" style="margin:0">Credit notes raised in Xero and applied to these invoices show in the Credits column by themselves. Use the boxes above for a credit that is agreed but not yet in Xero.</p>
      <div class="table-wrap">${position}</div>
    </div>`;
  }
  function ctEditHTML(c) {
    const id = esc(c.id), names = Object.keys(state.settings.contacts || {});
    if (c.contact && !names.includes(c.contact)) names.unshift(c.contact);
    const f = (label, key, type, val, style = '', extra = '') => `<label class="field" style="${style}"><span>${label}</span><input type="${type}" data-ct-f="${id}|${key}" value="${esc(val ?? '')}" ${extra}></label>`;
    return `<div class="callout" style="display:grid;gap:10px">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        ${f('Contract name', 'name', 'text', c.name, 'flex:2 1 260px')}
        <label class="field" style="flex:1 1 200px"><span>Xero customer</span><select data-ct-f="${id}|contact">${names.map(n => `<option ${n === c.contact ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
        ${f('PO or reference on the invoices', 'refs', 'text', c.refs, 'flex:1 1 200px', 'placeholder="more than one: separate with commas"')}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
        <label class="field" style="width:190px"><span>Type</span><select data-ct-f="${id}|term"><option value="annual" ${c.term === 'annual' ? 'selected' : ''}>Value a year</option><option value="fixed" ${c.term !== 'annual' ? 'selected' : ''}>Fixed value</option></select></label>
        ${f(c.term === 'annual' ? 'First contract year starts' : 'Starts', 'start', 'date', c.start, 'width:160px')}
        ${c.term === 'annual' ? '' : f('Ends (optional)', 'end', 'date', c.end, 'width:160px')}
        ${f(c.term === 'annual' ? 'Value a year, excl GST' : 'Contract value, excl GST', 'value', 'number', c.value, 'width:170px', 'step="0.01" min="0"')}
        ${f('Hours allowed', 'hours', 'number', c.hours || '', 'width:120px', 'step="0.25" min="0"')}
        ${f('Km allowed', 'km', 'number', c.km || '', 'width:110px', 'step="1" min="0"')}
      </div>
      ${f('Note', 'note', 'text', c.note, '')}
      <div style="display:grid;gap:6px">
        <span class="note">Variations and further approved offers (added to the value)</span>
        ${(c.variations || []).map((v, k) => `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:end">
          <label class="field" style="flex:1 1 260px"><span>Variation</span><input type="text" data-ct-v="${id}|${k}|label" value="${esc(v.label || '')}"></label>
          <label class="field" style="width:150px"><span>Amount, excl GST</span><input type="number" step="0.01" data-ct-v="${id}|${k}|amount" value="${esc(v.amount ?? '')}"></label>
          <button class="btn btn-small btn-quiet" data-ct-delvar="${id}|${k}">Remove</button></div>`).join('')}
        <div style="display:flex;gap:8px;flex-wrap:wrap;justify-content:space-between">
          <button class="btn btn-small btn-quiet" data-ct-addvar="${id}">Add a variation</button>
          <button class="btn btn-small btn-quiet" data-ct-del="${id}" style="color:var(--bad)">${U_DEL === c.id ? 'Click again to remove this contract' : 'Remove this contract'}</button>
        </div>
      </div>
    </div>`;
  }
  let U_DEL = null;

  function contractsHTML() {
    const U = ctUI(), list = contractsList();
    const head = `<div class="panel-head"><h2>Contract tracker</h2><span class="note">Claims to date against each contract value · from Xero sales invoices by PO or reference, excl GST</span></div>`;
    const add = `<button class="btn btn-small btn-quiet" id="ctAdd">Add a contract</button>`;
    if (U.data && U.from && ctEarliest() < U.from && !U.loading) { U.data = null; }   // a contract now starts earlier than what was fetched
    if (!U.data && !U.loading && !U.error) { U.loading = true; setTimeout(loadContracts); }
    if (!U.data) {
      const e = U.error;
      return `${head}${e ? `<div class="callout">Could not get the invoices from Xero: ${esc(e.message)} <button class="btn btn-small btn-quiet" id="ctRetry">Try again</button></div>` : '<p class="muted">Getting the invoices from Xero ...</p>'}`;
    }
    const models = list.map(c => ctModel(c, U.data, U.year[c.id]));
    const tot = k => C.round2(models.reduce((a, m) => a + m[k], 0));
    const rows = models.map(M => {
      const c = M.c, over = M.remaining < 0, fill = M.used == null ? 0 : Math.max(0, Math.min(1, M.used));
      return `<tr>
        <td style="min-width:210px"><strong>${esc(c.name)}</strong><div class="note">${esc(c.refs || c.contact)} · ${M.P.annual ? 'year ' : ''}${ctPeriodTxt(M.P)}</div></td>
        <td class="num">${money0(M.value)}${M.P.annual ? '<div class="note">a year</div>' : ''}</td>
        <td class="num">${money0(M.claimed)}<div class="note">${M.rows.filter(r => r.kind === 'inv').length} claim${M.rows.filter(r => r.kind === 'inv').length === 1 ? '' : 's'}</div></td>
        <td class="num">${M.credits ? '-' + money0(M.credits) : ctDash}</td>
        <td class="num">${money0(M.net)}</td>
        <td class="num">${M.wipTot ? money0(M.wipTot) : ctDash}</td>
        <td class="num" style="${over ? 'color:var(--bad);font-weight:700' : ''}">${over ? '-' : ''}${money0(Math.abs(M.remaining))}</td>
        <td style="min-width:150px"><div class="meter" title="${M.used == null ? '' : pctTxt(M.used, 0) + ' of the value used'}"><i style="width:${Math.round(fill * 100)}%;${over ? 'background:var(--bad)' : ''}"></i>${M.P.annual && M.elapsed != null ? `<b style="left:${Math.round(M.elapsed * 100)}%" title="${pctTxt(M.elapsed, 0)} of the contract year gone"></b>` : ''}</div>
          <div class="note">${M.used == null ? 'No value set' : pctTxt(M.used, 0) + ' used'}${M.P.annual && M.elapsed != null ? ` · ${pctTxt(M.elapsed, 0)} of year gone` : ''}</div></td>
        <td><button class="btn btn-small btn-quiet" data-ct-open="${esc(c.id)}">${U.open[c.id] ? 'Hide claims' : 'Show claims'}</button></td></tr>`;
    }).join('');
    const updated = new Date(U.data.fetchedAt).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });
    return `${head}
      <div class="table-wrap"><table>
        <thead><tr><th>Contract</th><th class="num">Value</th><th class="num">Claimed</th><th class="num">Credits</th><th class="num">Net claimed</th><th class="num">Not yet invoiced</th><th class="num">Remaining</th><th>Used</th><th></th></tr></thead>
        <tbody>${rows || '<tr><td colspan="9" class="muted">No contracts set up yet.</td></tr>'}</tbody>
        ${models.length > 1 ? `<tfoot><tr><td>All contracts</td><td class="num">${money0(tot('value'))}</td><td class="num">${money0(tot('claimed'))}</td><td class="num">${tot('credits') ? '-' + money0(tot('credits')) : ctDash}</td><td class="num">${money0(tot('net'))}</td><td class="num">${tot('wipTot') ? money0(tot('wipTot')) : ctDash}</td><td class="num">${money0(tot('remaining'))}</td><td></td><td></td></tr></tfoot>` : ''}
      </table></div>
      ${models.filter(M => U.open[M.c.id]).map(ctDetailHTML).join('')}
      ${U.data.creditError ? `<div class="callout">Credit notes could not be read from Xero (${esc(U.data.creditError)}), so the Credits column only shows credits applied to invoices and credits entered here.</div>` : ''}
      <div style="display:flex;gap:10px;flex-wrap:wrap;align-items:center;justify-content:space-between;margin-top:10px">
        <p class="note" style="margin:0">Remaining = value less net claims less timesheet work not yet on a Xero invoice. Draft invoices in Xero count as claims. The line on the bar of a yearly contract is how much of the year has gone. Updated from Xero at ${updated}.</p>${add}
      </div>`;
  }
  function renderContracts(box) {
    if (!box) return;
    const U = ctUI(), y = window.scrollY;
    // keep the cursor in the box being used: a change redraws the panel as the next box takes focus
    const act = document.activeElement, keep = act && box.contains(act) ? ['ctF', 'ctV', 'ctCdate', 'ctCinv', 'ctClabel', 'ctCamt'].map(k => act.dataset[k] != null ? `[data-${k.replace(/[A-Z]/g, m => '-' + m.toLowerCase())}="${act.dataset[k]}"]` : '').find(Boolean) : null;
    const draft = {}; $$('[data-ct-cdate],[data-ct-cinv],[data-ct-clabel],[data-ct-camt]', box).forEach(i => { const k = Object.keys(i.dataset)[0]; draft[k + '|' + i.dataset[k]] = i.value; });
    box.innerHTML = contractsHTML();
    $$('[data-ct-cdate],[data-ct-cinv],[data-ct-clabel],[data-ct-camt]', box).forEach(i => { const k = Object.keys(i.dataset)[0], v = draft[k + '|' + i.dataset[k]]; if (v != null && !box.dataset.clearDraft) i.value = v; });
    delete box.dataset.clearDraft;
    window.scrollTo({ top: y });
    if (keep) { const n = $(keep, box); if (n) { n.focus(); if (n.select && n.type !== 'date') n.select(); } }
    const again = () => renderContracts(box);
    const find = id => contractsList().find(c => c.id === id);
    const saved = () => { saveSettings(); setTimeout(again); };
    if ($('#ctRetry', box)) $('#ctRetry', box).onclick = () => { U.error = null; again(); };
    if ($('#ctAdd', box)) $('#ctAdd', box).onclick = () => {
      const id = 'ct-' + Date.now().toString(36);
      contractsList().push({ id, name: 'New contract', contact: Object.keys(state.settings.contacts || {})[0] || '', refs: '', term: 'fixed', start: nzToday(), end: '', value: 0, hours: 0, km: 0, variations: [], credits: [], note: '' });
      U.open[id] = true; U.edit = id; saved();
    };
    $$('[data-ct-open]', box).forEach(b => b.onclick = () => { const id = b.dataset.ctOpen; U.open[id] = !U.open[id]; if (!U.open[id] && U.edit === id) U.edit = null; again(); });
    $$('[data-ct-edit]', box).forEach(b => b.onclick = () => { U.edit = U.edit === b.dataset.ctEdit ? null : b.dataset.ctEdit; U_DEL = null; again(); });
    $$('[data-ct-year]', box).forEach(s => s.onchange = () => { U.year[s.dataset.ctYear] = +s.value; again(); });
    $$('[data-ct-f]', box).forEach(inp => inp.onchange = () => {
      const [id, key] = inp.dataset.ctF.split('|'), c = find(id); if (!c) return;
      c[key] = ['value', 'hours', 'km'].includes(key) ? (parseFloat(inp.value) || 0) : inp.value.trim();
      if (key === 'term') { delete U.year[id]; if (c.term === 'annual') c.end = ''; }
      saved();
    });
    $$('[data-ct-v]', box).forEach(inp => inp.onchange = () => {
      const [id, k, key] = inp.dataset.ctV.split('|'), c = find(id); if (!c || !c.variations[+k]) return;
      c.variations[+k][key] = key === 'amount' ? (parseFloat(inp.value) || 0) : inp.value.trim(); saved();
    });
    $$('[data-ct-addvar]', box).forEach(b => b.onclick = () => { const c = find(b.dataset.ctAddvar); if (!c) return; (c.variations = c.variations || []).push({ label: '', amount: 0 }); saved(); });
    $$('[data-ct-delvar]', box).forEach(b => b.onclick = () => { const [id, k] = b.dataset.ctDelvar.split('|'), c = find(id); if (!c) return; c.variations.splice(+k, 1); saved(); });
    $$('[data-ct-del]', box).forEach(b => b.onclick = () => {
      const id = b.dataset.ctDel;
      if (U_DEL !== id) { U_DEL = id; again(); return; }
      state.settings.contracts = contractsList().filter(c => c.id !== id); U_DEL = null; U.edit = null; delete U.open[id]; saved(); toast('Contract removed');
    });
    $$('[data-ct-addcredit]', box).forEach(b => b.onclick = () => {
      const id = b.dataset.ctAddcredit, c = find(id); if (!c) return;
      const q = k => $(`[data-ct-${k}="${id}"]`, box), amount = C.round2(parseFloat(q('camt').value) || 0);
      if (!(amount > 0)) { toast('Enter the credit amount, excl GST'); q('camt').focus(); return; }
      (c.credits = c.credits || []).push({ id: 'cr-' + Date.now().toString(36), date: q('cdate').value || nzToday(), invoice: q('cinv').value, label: q('clabel').value.trim(), amount });
      box.dataset.clearDraft = '1'; saved(); toast('Credit added');
    });
    $$('[data-ct-delcredit]', box).forEach(b => b.onclick = () => { const [id, cr] = b.dataset.ctDelcredit.split('|'), c = find(id); if (!c) return; c.credits = (c.credits || []).filter(k => k.id !== cr); saved(); toast('Credit removed'); });
  }

  function reconnectHTML(msg, back = 'performance') {
    return `<div class="panel"><h2>Allow Xero reports</h2>
      <p>This page reads the profit and loss and balance sheet reports, which need one more permission in Xero. Reconnect once and tick the box to allow access when Xero asks. Draft invoicing keeps working as before.</p>
      <p style="display:flex;gap:10px;flex-wrap:wrap;align-items:center"><a class="btn" href="/api/xero-connect?back=${back}">Reconnect Xero</a>
        <a class="btn btn-quiet" href="/api/xero-connect?back=${back}&reports=legacy">Reconnect with the older report permission</a></p>
      <p class="note">Use the first button. If the page still shows this afterwards, use the second one: Xero apps created before March 2026 may only accept the older permission name.</p>
      <p class="note">Xero said: ${esc(msg)}</p></div>`;
  }
  function wirePerfHead(el) {
    $$('[data-pmode]', el).forEach(b => b.onclick = () => { state.perf.mode = b.dataset.pmode; state.perf.error = null; renderPerformance(el); });
    if ($('#pFoldAll', el)) $('#pFoldAll', el).onclick = e => { perfFold.setAll(!perfFold.open.size); e.currentTarget.textContent = perfFold.open.size ? 'Headings only' : 'Open all'; };
    $('#pRefresh', el).onclick = () => { delete state.perf.cache[perfAsAt(state.perf.mode)]; state.perf.payroll = { cache: {}, loading: false, error: null }; if (state.perf.ct) { state.perf.ct.data = null; state.perf.ct.error = null; } loadPerf(true); route(); };
  }

  // ======================================================================
  // 13-WEEK CASHFLOW (Performance page)
  // Opening cash from the Xero balance sheet today; receipts from Xero debtors, work not yet invoiced and
  // the monthly targets; payments from accounts payable, the wages plan, IRD dates (Tax page) and regular
  // payments. Any cell can be overridden and one-off items added; all kept in settings.cashflow.
  // ======================================================================
  const CF_WEEKS = 13;
  const CF_REGULAR_SEED = [
    { name: 'LC Commerce (sub-contractor)', amount: 2300, day: 21 },
    { name: 'smartAR', amount: 325.58, day: 23 },
    { name: 'BizCover', amount: 114.52, day: 4 },
    { name: 'BizCover', amount: 38.43, day: 29 },
    { name: 'AMI Business', amount: 98.36, day: 20 },
    { name: 'AMI', amount: 56.67, day: 25 },
    { name: 'Westpac fee', amount: 7, day: 2 }
  ];
  function cfSettings() {
    const s = state.settings;
    s.cashflow = Object.assign({ over: {}, oneoffs: [], regular: null }, s.cashflow || {});
    s.cashflow.drawings = Object.assign({ rent: 1100, allowance: 50, fuel: 100, from: 20, to: 30 }, s.cashflow.drawings || {});
    if (!Array.isArray(s.cashflow.regular)) s.cashflow.regular = CF_REGULAR_SEED.map(r => ({ id: C.uid(), freq: 'monthly', ...r }));
    return s.cashflow;
  }
  const cfLoad = { tax: false };
  function cfEnsureData(redraw) {
    if (!state.tax.data && !state.tax.loading && !state.tax.error && !cfLoad.tax) {
      cfLoad.tax = true;
      loadTax().then(() => { cfLoad.tax = false; redraw(); });
    }
    loadNiXero(redraw);
  }
  // Last working day of a month (wages)
  function lastWorkingDay(mk) { let d = C.monthEnd(mk); while (C.weekday(d) % 6 === 0 || TAX_HOLIDAYS.has(d)) d = C.addDays(d, -1); return d; }
  function cfModel() {
    const cf = cfSettings(), today = nzToday();
    const wd = C.weekday(today);                                 // 0 Sun .. 6 Sat
    const start0 = C.addDays(today, -((wd + 6) % 7));            // Monday of this week
    const weeks = Array.from({ length: CF_WEEKS }, (_, i) => { const s = C.addDays(start0, i * 7); return { start: s, end: C.addDays(s, 6) }; });
    const lastDay = weeks[CF_WEEKS - 1].end;
    const wi = d => { if (!d) return -1; if (d < weeks[0].start) return 0; if (d > lastDay) return -1; return Math.floor(daysTo(d, start0) / 7); };
    const lines = {};
    const line = (key, label, dir, note) => (lines[key] = { key, label, dir, note, calc: Array(CF_WEEKS).fill(0), items: Array.from({ length: CF_WEEKS }, () => []) });
    const put = (key, d, amt, what) => { const i = wi(d); if (i < 0 || !amt) return; lines[key].calc[i] += amt; lines[key].items[i].push(`${what}: ${money(amt)}${d < today ? ' (overdue)' : ''}`); };
    const X = state.tax.data, xs = state.niXero || {};
    const opening = X && X.bs && isFinite(X.bs.bank) ? X.bs.bank : null;

    // ----- receipts
    line('debtors', 'Customers: invoices in Xero', 'in', 'Unpaid Xero invoices, on their due date (overdue ones this week)');
    for (const i of xs.unpaid || []) put('debtors', i.dueDate || today, +i.amountDue || 0, `${i.number} ${i.contactName}`);
    line('toInvoice', 'Customers: work not yet invoiced', 'in', 'Earlier months not invoiced, invoiced now and paid on the client\'s terms, incl GST');
    const curMk = C.monthKey(today);
    if (state.data) {
      const unmatch = state.settings.xeroUnmatch || {};
      for (const mk of nonCurrentMonths(curMk)) for (const gx of invoiceGroups(mk)) {
        if (isInvoiced(mk, gx.client, gx.projects)) continue;
        const m = xeroMatch(gx); if (m && unmatch[niKey(mk, gx)] !== m.number) continue;
        const due = C.dueDateFor(today, billingFor(gx.client, gx.projects[0]).due);
        put('toInvoice', due < today ? today : due, C.round2((gx.amount + gx.kmAmt) * 1.15), `${gx.contact} ${C.monthLabel(mk)}`);
      }
      for (const it of state.settings.pendingItems || []) if (!it.done) put('toInvoice', C.dueDateFor(today, '20th'), C.round2((+it.amount || 0) * 1.15), `${it.contact}: ${it.description}`);
    }
    line('billings', 'Customers: forecast billings', 'in', 'This month: the larger of timesheet to date and the target, less what is already invoiced in Xero; later months: the monthly target. Invoiced at month end, paid on the 20th of the next month, incl GST');
    if (state.data) {
      const T = state.data.targets || {};
      for (let mk = curMk; C.dueDateFor(C.monthEnd(mk), '20th') <= lastDay; mk = C.addMonths(mk, 1)) {
        const target = (T[mk] && T[mk].target) || 0;
        let excl = target;
        if (mk === curMk) {
          const done = state.data.rows.filter(r => C.monthKey(r.date) === mk && isBillable(r.client)).reduce((a, r) => a + (r.amount || 0) + (r.kmAmt || 0), 0);
          const invoiced = (xs.invoices || []).filter(i => C.monthKey(i.date) === mk).reduce((a, i) => a + (+i.total || 0) / 1.15, 0);
          excl = Math.max(0, Math.max(done, target) - invoiced);
        }
        put('billings', C.dueDateFor(C.monthEnd(mk), '20th'), C.round2(excl * 1.15), `${C.monthLabel(mk)} billings ${money(excl)} + GST`);
      }
    }
    // ----- payments
    line('suppliers', 'Suppliers (accounts payable)', 'out', 'Unpaid supplier bills in Xero, on their due date (overdue ones this week)');
    for (const b of xs.bills || []) put('suppliers', b.dueDate || today, +b.amountDue || 0, `${b.contactName} ${b.number}`);
    const dr = cf.drawings;
    line('drRent', 'Drawings: rent (Fridays)', 'out', `Rent ${money(+dr.rent || 0)} every Friday`);
    line('drDaily', 'Drawings: allowance and fuel', 'out', `Personal allowance ${money(+dr.allowance || 0)} a day, fuel ${money(+dr.fuel || 0)} a week (Fridays)`);
    line('drBulk', `Drawings: balance (${dr.from}th to ${dr.to}th)`, 'out', `Each month's net pay from the FY27 wages plan (after PAYE and KiwiSaver), less the rent, allowance and fuel above, spread evenly from the ${dr.from}th to the ${dr.to}th`);
    line('ird', 'Inland Revenue (GST, PAYE, income tax)', 'out', 'Due dates and amounts from the Tax page; overdue ones this week');
    if (X) {
      let TM = null; try { TM = taxModel(X); } catch (e) { console.warn('tax model', e); }
      if (TM) {
        // Drawings: weekly rent and fuel on Fridays, a daily allowance, and the rest of the month's net pay spread over the 20th to the 30th
        for (const r of TM.paye) {
          const mStart = C.monthStart(r.mk), mEnd = C.monthEnd(r.mk);
          if (mEnd < weeks[0].start || mStart > lastDay) continue;
          const net = C.round2(r.stu + r.rachel - r.stuPaye - r.rPaye - r.ks);
          let fixed = 0;
          for (let d = mStart; d <= mEnd; d = C.addDays(d, 1)) {
            const fri = C.weekday(d) === 5;
            fixed += (+dr.allowance || 0) + (fri ? (+dr.rent || 0) + (+dr.fuel || 0) : 0);
            if (d < today) continue;
            if (fri && +dr.rent) put('drRent', d, +dr.rent, `Rent ${C.fmtDateNZ(d)}`);
            if (+dr.allowance) put('drDaily', d, +dr.allowance, `Allowance ${C.fmtDateNZ(d)}`);
            if (fri && +dr.fuel) put('drDaily', d, +dr.fuel, `Fuel ${C.fmtDateNZ(d)}`);
          }
          const bulk = C.round2(Math.max(0, net - fixed));
          const dim = +mEnd.slice(8), a = Math.min(+dr.from || 20, dim), b = Math.min(Math.max(+dr.to || 30, a), dim);
          const per = C.round2(bulk / (b - a + 1));
          for (let k = a; k <= b; k++) { const d = `${r.mk}-${C.pad(k)}`; if (d >= today) put('drBulk', d, per, `${C.monthLabel(r.mk)}: ${money(net)} net pay less ${money(fixed)} weekly drawings = ${money(bulk)}, ${C.fmtDateNZ(d)}`); }
        }
        for (const e of TM.upcoming) if (!e.paid && e.amount > 0) put('ird', e.date, e.amount, e.what);
      }
    }
    line('regular', 'Regular payments', 'out', 'Set up below');
    for (const r of cf.regular) {
      if (!(+r.amount)) continue;
      for (let mk = C.monthKey(weeks[0].start); C.monthStart(mk) <= lastDay; mk = C.addMonths(mk, 1)) {
        const dim = +C.monthEnd(mk).slice(8), d = `${mk}-${C.pad(Math.min(+r.day || 1, dim))}`;
        if (d >= today) put('regular', d, +r.amount, r.name);
      }
    }
    line('oneIn', 'One-off receipts', 'in', 'Added below');
    line('oneOut', 'One-off payments', 'out', 'Added below');
    for (const o of cf.oneoffs) { const a = +o.amount || 0; if (a) put(a > 0 ? 'oneIn' : 'oneOut', o.date, Math.abs(a), o.desc || 'One-off'); }

    // ----- apply overrides, then totals
    const val = (k, i) => { const o = cf.over[k + '|' + weeks[i].start]; return o != null && o !== '' ? +o : C.round2(lines[k].calc[i]); };
    const ins = Object.values(lines).filter(l => l.dir === 'in'), outs = Object.values(lines).filter(l => l.dir === 'out');
    const tIn = weeks.map((_, i) => ins.reduce((a, l) => a + val(l.key, i), 0));
    const tOut = weeks.map((_, i) => outs.reduce((a, l) => a + val(l.key, i), 0));
    const open = [], close = [];
    let bal = opening || 0;
    weeks.forEach((_, i) => { open.push(bal); bal = C.round2(bal + tIn[i] - tOut[i]); close.push(bal); });
    const lowI = close.reduce((m, v, i) => v < close[m] ? i : m, 0);
    return { cf, today, weeks, lines, ins, outs, val, tIn, tOut, open, close, opening, lowI, X, xs };
  }

  function cashflowHTML() {
    const cf = cfSettings();
    const X = state.tax.data, xs = state.niXero || {};
    const loading = (!X && (state.tax.loading || cfLoad.tax)) || (!xs.invoices && xs.loading);
    const head = `<style>
      .cf-table{font-size:.8rem}.cf-table td,.cf-table th{padding:4px 5px;white-space:nowrap}
      .cf-table td:first-child{position:sticky;left:0;background:var(--panel,#fff);min-width:15em;white-space:normal;z-index:1}
      .cf-table input.cf-in{width:5.6em;min-width:0;height:auto;text-align:right;border:1px solid transparent;background:transparent;padding:2px 3px;font:inherit;border-radius:4px;box-shadow:none}
      .cf-table input.cf-in:hover,.cf-table input.cf-in:focus{border-color:var(--line);background:#fff}.cf-table input.cf-in.edited{background:#fff4d6;border-color:#e3c46b}
      .cf-sec td{font-weight:700;color:var(--muted);text-transform:uppercase;font-size:.7rem;letter-spacing:.04em;padding-top:10px}
      .cf-bal td{border-top:2px solid var(--line)}
      </style><div class="panel-head"><h2>Cashflow: next 13 weeks</h2><span class="note">Weekly, incl GST</span></div>`;
    if (!X) {
      if (loading || !state.tax.error) return head + '<p class="muted">Getting the bank balance and tax dates from Xero ...</p>';
      return head + `<div class="callout">Could not read Xero for the cashflow: ${esc(state.tax.error.message || String(state.tax.error))}</div>`;
    }
    const M = cfModel(), W = M.weeks;
    const wk = w => { const d = C.parseISO(w.start); return `${d.getUTCDate()} ${C.MONTHS[d.getUTCMonth()]}`; };
    const cell = (l, i) => {
      const k = l.key + '|' + W[i].start, o = cf.over[k], v = M.val(l.key, i), tip = l.items[i].join('\n') + (o != null && o !== '' ? `\nCalculated: ${money(l.calc[i])}. Clear the box to go back to it.` : '');
      return `<td class="num"><input type="number" step="1" class="cf-in${o != null && o !== '' ? ' edited' : ''}" data-cf="${esc(k)}" value="${v ? Math.round(v) : ''}" placeholder="-" title="${esc(tip || 'Type an amount to override')}" aria-label="${esc(l.label)} week of ${wk(W[i])}"></td>`;
    };
    const row = l => `<tr><td title="${esc(l.note)}">${esc(l.label)}</td>${W.map((_, i) => cell(l, i)).join('')}<td class="num"><strong>${money0(W.reduce((a, _, i) => a + M.val(l.key, i), 0))}</strong></td></tr>`;
    const sumRow = (label, arr, cls = '') => `<tr class="${cls}"><td><strong>${label}</strong></td>${arr.map(v => `<td class="num"><strong>${money0(v)}</strong></td>`).join('')}<td class="num"><strong>${money0(arr.reduce((a, b) => a + b, 0))}</strong></td></tr>`;
    const balRow = (label, arr) => `<tr class="cf-bal"><td><strong>${label}</strong></td>${arr.map(v => `<td class="num" style="${v < 0 ? 'color:#b3412f;' : ''}font-weight:700">${money0(v)}</td>`).join('')}<td></td></tr>`;
    const low = M.close[M.lowI], end = M.close[CF_WEEKS - 1];
    const bankNote = (X.bs.bankAccounts || []).map(a => `${esc(a.name)} ${money(a.v)}`).join(' · ');
    const regRows = cf.regular.map(r => `<tr><td><input type="text" data-reg="${esc(r.id)}" data-rf="name" value="${esc(r.name)}" aria-label="Payment"></td>
        <td class="num"><input type="number" step="0.01" data-reg="${esc(r.id)}" data-rf="amount" value="${r.amount}" style="width:7em" aria-label="Amount"></td>
        <td class="num"><input type="number" min="1" max="31" data-reg="${esc(r.id)}" data-rf="day" value="${r.day}" style="width:4em" aria-label="Day of month"></td>
        <td><button class="btn btn-small btn-danger" type="button" data-regdel="${esc(r.id)}" aria-label="Remove">&times;</button></td></tr>`).join('');
    const oneRows = cf.oneoffs.slice().sort((a, b) => a.date.localeCompare(b.date)).map(o => `<tr><td>${C.fmtDateNZ(o.date)}</td><td>${esc(o.desc)}</td><td class="num" style="${o.amount < 0 ? 'color:#b3412f' : ''}">${money(o.amount)}</td><td><button class="btn btn-small btn-danger" type="button" data-onedel="${esc(o.id)}" aria-label="Remove">&times;</button></td></tr>`).join('');
    return head + `
      <div class="kpis kpis-quiet" style="margin-bottom:12px">
        <div class="kpi"><span class="label">Cash at bank today</span><span class="value">${money0(M.opening)}</span><span class="sub">${bankNote || 'From Xero'}</span></div>
        <div class="kpi"><span class="label">Lowest point</span><span class="value" style="${low < 0 ? 'color:#b3412f' : ''}">${money0(low)}</span><span class="sub">Week of ${wk(W[M.lowI])}</span></div>
        <div class="kpi"><span class="label">In 13 weeks</span><span class="value" style="${end < 0 ? 'color:#b3412f' : ''}">${money0(end)}</span><span class="sub">Week of ${wk(W[CF_WEEKS - 1])}</span></div>
        <div class="kpi"><span class="label">Receipts less payments</span><span class="value">${money0(M.tIn.reduce((a, b) => a + b, 0) - M.tOut.reduce((a, b) => a + b, 0))}</span><span class="sub">Over the 13 weeks</span></div>
      </div>
      <div class="chart-box"><canvas id="cfChart" aria-label="Closing bank balance by week"></canvas></div>
      <div class="table-wrap cf-wrap"><table class="cf-table">
        <thead><tr><th>Week starting</th>${W.map(w => `<th class="num">${wk(w)}</th>`).join('')}<th class="num">Total</th></tr></thead>
        <tbody>
          ${balRow('Opening balance', M.open)}
          <tr class="cf-sec"><td colspan="${CF_WEEKS + 2}">Receipts</td></tr>
          ${M.ins.map(row).join('')}
          ${sumRow('Total receipts', M.tIn)}
          <tr class="cf-sec"><td colspan="${CF_WEEKS + 2}">Payments</td></tr>
          ${M.outs.map(row).join('')}
          ${sumRow('Total payments', M.tOut)}
          ${sumRow('Net cashflow', M.tIn.map((v, i) => v - M.tOut[i]))}
          ${balRow('Closing balance', M.close)}
        </tbody>
      </table></div>
      <p class="note">Hover over a figure to see what makes it up. Type in any box to override it (shown highlighted); clear the box to go back to the calculated figure.${Object.keys(cf.over).length ? ` <button class="btn btn-small btn-quiet" type="button" id="cfClear">Clear all ${Object.keys(cf.over).length} overrides</button>` : ''}</p>
      <div class="grid-2" style="margin-top:14px">
        <div>
          <h3>One-off items</h3>
          <form id="cfOneForm" style="display:grid;grid-template-columns:auto 1fr auto auto;gap:6px;align-items:end">
            <label class="field"><span>Date</span><input type="date" id="cfOneDate" value="${M.today}" required></label>
            <label class="field"><span>Description</span><input type="text" id="cfOneDesc" required placeholder="e.g. Equipment purchase"></label>
            <label class="field"><span>Amount</span><input type="number" step="0.01" id="cfOneAmt" required style="width:8em" placeholder="-500 = out"></label>
            <button class="btn btn-small" type="submit">Add</button>
          </form>
          <p class="note">Positive amounts are money in, negative are money out (incl GST).</p>
          ${oneRows ? `<div class="table-wrap"><table><tbody>${oneRows}</tbody></table></div>` : ''}
        </div>
        <div>
          <h3>Drawings</h3>
          <div style="display:grid;grid-template-columns:repeat(5,auto);gap:6px;align-items:end;margin-bottom:12px">
            <label class="field"><span>Rent / Fri</span><input type="number" step="1" data-dr="rent" value="${cf.drawings.rent}" style="width:6em"></label>
            <label class="field"><span>Allowance / day</span><input type="number" step="1" data-dr="allowance" value="${cf.drawings.allowance}" style="width:6em"></label>
            <label class="field"><span>Fuel / week</span><input type="number" step="1" data-dr="fuel" value="${cf.drawings.fuel}" style="width:6em"></label>
            <label class="field"><span>Balance from</span><input type="number" min="1" max="31" data-dr="from" value="${cf.drawings.from}" style="width:4em"></label>
            <label class="field"><span>to</span><input type="number" min="1" max="31" data-dr="to" value="${cf.drawings.to}" style="width:4em"></label>
          </div>
          <h3>Regular payments</h3>
          <div class="table-wrap"><table><thead><tr><th>Payment</th><th class="num">Amount</th><th class="num">Day</th><th></th></tr></thead><tbody>${regRows}</tbody></table></div>
          <button class="btn btn-small btn-quiet" type="button" id="cfRegAdd">+ Add regular payment</button>
          <p class="note">Monthly, on that day of the month (incl GST). Started from the payments seen in Westpac in November; insurance (AIA), power and phone amounts were not known, so add them here.</p>
        </div>
      </div>
      <p class="note">Assumptions: customers pay on the due date; bills are paid on their due date; GST, PAYE and income tax as on the Tax page; drawings total each month's net pay from the FY27 wages plan (after PAYE and KiwiSaver), as rent, allowance and fuel through the month with the balance spread over the 20th to the 30th. Opening cash is the Xero bank balance, so anything not yet reconciled in Xero is not in it.</p>`;
  }

  function drawCashflowChart(M) {
    const cv = $('#cfChart'); if (!cv || !window.Chart) return;
    const line = cssVar('--line'), acc = cssVar('--accent');
    state.cfChart = new Chart(cv, {
      type: 'bar',
      data: { labels: M.weeks.map(w => { const d = C.parseISO(w.start); return `${d.getUTCDate()} ${C.MONTHS[d.getUTCMonth()]}`; }),
        datasets: [{ label: 'Closing balance', data: M.close, backgroundColor: M.close.map(v => v < 0 ? '#b3412f' : acc), borderRadius: 4, maxBarThickness: 40 }] },
      options: { maintainAspectRatio: false, animation: false, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => `Closing balance: ${money0(c.parsed.y)}` } } },
        scales: { x: { grid: { display: false } }, y: { grid: { color: line }, ticks: { callback: v => moneyK(v) } } } }
    });
  }

  function renderCashflow(box) {
    if (!box) return;
    const redraw = () => { const b = $('#cfPanel'); if (b && state.view === 'performance') { const y = window.scrollY; renderCashflow(b); window.scrollTo({ top: y }); } };
    cfEnsureData(redraw);
    if (state.cfChart) { try { state.cfChart.destroy(); } catch { /* canvas already gone */ } state.cfChart = null; }
    box.innerHTML = cashflowHTML();
    if (!state.tax.data) return;
    const cf = cfSettings(), M = cfModel();
    drawCashflowChart(M);
    const save = () => { saveSettings(); const y = window.scrollY; renderCashflow(box); window.scrollTo({ top: y }); };
    $$('[data-cf]', box).forEach(inp => inp.onchange = () => {
      const k = inp.dataset.cf, [key, ws] = k.split('|'), i = M.weeks.findIndex(w => w.start === ws);
      const calc = i >= 0 ? Math.round(C.round2(M.lines[key].calc[i])) : 0;
      if (inp.value === '' || +inp.value === calc) delete cf.over[k]; else cf.over[k] = +inp.value;
      save();
    });
    $('#cfClear', box)?.addEventListener('click', () => { cf.over = {}; save(); toast('Overrides cleared'); });
    $('#cfOneForm', box)?.addEventListener('submit', e => {
      e.preventDefault();
      const amt = parseFloat($('#cfOneAmt', box).value), date = $('#cfOneDate', box).value, desc = $('#cfOneDesc', box).value.trim();
      if (!date || !desc || !isFinite(amt) || !amt) { toast('Enter a date, a description and an amount.'); return; }
      cf.oneoffs.push({ id: C.uid(), date, desc, amount: C.round2(amt) }); save(); toast('One-off added');
    });
    $$('[data-onedel]', box).forEach(b => b.onclick = () => { cf.oneoffs = cf.oneoffs.filter(o => o.id !== b.dataset.onedel); save(); });
    $$('[data-reg]', box).forEach(inp => inp.onchange = () => {
      const r = cf.regular.find(x => x.id === inp.dataset.reg); if (!r) return;
      const f = inp.dataset.rf; r[f] = f === 'name' ? inp.value.trim() : (+inp.value || 0); save();
    });
    $$('[data-dr]', box).forEach(inp => inp.onchange = () => { const v = parseFloat(inp.value); cf.drawings[inp.dataset.dr] = isFinite(v) ? v : 0; save(); });
    $$('[data-regdel]', box).forEach(b => b.onclick = () => { cf.regular = cf.regular.filter(r => r.id !== b.dataset.regdel); save(); });
    $('#cfRegAdd', box)?.addEventListener('click', () => { cf.regular.push({ id: C.uid(), name: 'New payment', amount: 0, day: 20, freq: 'monthly' }); save(); });
  }

  // ---------- wages ----------
  function wagesHTML(M, X) {
    const { ty, ly } = M;
    if (!ty.labour && !ly.labour) return '';
    const per = (a, b) => b ? a / b : null;
    const rows = [
      ['Wages and salaries', 'wages'], ['KiwiSaver employer contributions', 'kiwisaver'], ['ACC levies', 'acc'], ['Sub-contractors', 'contractors']
    ].filter(([, k]) => ty.people[k] || ly.people[k]);
    const ch = ty.employ - ly.employ, cch = ty.people.contractors - ly.people.contractors;
    const story = [];
    if (ly.employ) story.push(`Employee costs (wages, KiwiSaver and ACC) are ${ch <= 0 ? 'down' : 'up'} ${moneyK(Math.abs(ch))} (${pctTxt(Math.abs(ch) / ly.employ)}) while revenue is ${ty.income >= ly.income ? 'up' : 'down'} ${pctTxt(Math.abs(ty.income - ly.income) / (ly.income || 1))}.`);
    if (ty.employ && ly.employ) story.push(`Each $1 of employee cost brought in ${money(ty.income / ty.employ)} of revenue, against ${money(ly.income / ly.employ)} last year.`);
    if (cch > 0 && ch < 0) story.push(`Sub-contractor costs rose ${moneyK(cch)}, taking back ${pctTxt(cch / Math.abs(ch), 0)} of the saving on employee costs.`);
    else if (cch) story.push(`Sub-contractor costs are ${cch > 0 ? 'up' : 'down'} ${moneyK(Math.abs(cch))}.`);
    story.push(`All labour together (employees and sub-contractors) is ${pctTxt(per(ty.labour, ty.income))} of revenue, against ${pctTxt(per(ly.labour, ly.income))} last year.`);

    // Cost per hour from the app's own timesheet, for completed months that have timesheet entries
    const months = state.data ? C.monthsInData(state.data) : [];
    const fyStartMk = X.fyStart.slice(0, 7);
    const hourRows = [];
    for (let i = 0; i < M.done; i++) {
      const mk = C.addMonths(fyStartMk, i), m = M.mt[i];
      if (!m || !months.includes(mk)) continue;
      const s = C.monthStats(state.data, mk);
      if (!s.hours) continue;
      const cost = m.people.wages + m.people.kiwisaver + m.people.acc;
      hourRows.push({ mk, hours: s.hours, cost, perHour: cost / s.hours, earned: s.revenue / s.hours });
    }

    return `<div class="panel wages">
      <div class="panel-head"><h2>Wages and labour</h2><span class="note">From the wages, KiwiSaver, ACC and sub-contractor accounts in Xero</span></div>
      <div class="kpis kpis-quiet">
        ${kpi('Employee costs', ty.employ, ly.employ, { good: false, sub: 'Wages + KiwiSaver + ACC' })}
        ${kpi('Employee costs / revenue', per(ty.employ, ty.income), per(ly.employ, ly.income), { good: false, pts: true, fmt: v => pctTxt(v) })}
        ${kpi('Revenue per $1 of wages', per(ty.income, ty.employ), per(ly.income, ly.employ), { fmt: v => money(v), pctOnly: true, sub: 'Revenue / employee costs' })}
        ${kpi('Sub-contractors', ty.people.contractors, ly.people.contractors, { good: false, sub: `All labour ${pctTxt(per(ty.labour, ty.income))} of revenue (last year ${pctTxt(per(ly.labour, ly.income))})` })}
      </div>
      <ul class="story">${story.map(s => `<li>${s}</li>`).join('')}</ul>
      <div class="grid-2">
        <div>
          <div class="panel-head"><h3>Labour cost by month</h3>
            <div class="legend"><span><i style="background:var(--accent)"></i>Wages</span><span><i style="background:var(--good-soft)"></i>KiwiSaver + ACC</span><span><i style="background:var(--soil)"></i>Sub-contractors</span><span><i class="dash" style="--c:var(--muted)"></i>Last year total</span></div></div>
          <div class="chart-box"><canvas id="pWages" aria-label="Labour cost by month"></canvas></div>
        </div>
        <div>
          <div class="table-wrap"><table>
            <thead><tr><th>Account</th><th class="num">This year</th><th class="num">Last year</th><th class="num">Change</th><th class="num">% of revenue</th></tr></thead>
            <tbody>${rows.map(([n, k]) => `<tr><td>${n}</td><td class="num">${money0(ty.people[k])}</td><td class="num muted">${money0(ly.people[k])}</td><td class="num">${delta(ty.people[k], ly.people[k], false)}</td><td class="num">${pctTxt(per(ty.people[k], ty.income))} <span class="muted">(${pctTxt(per(ly.people[k], ly.income))})</span></td></tr>`).join('')}</tbody>
            <tfoot><tr><td>Total labour</td><td class="num">${money0(ty.labour)}</td><td class="num">${money0(ly.labour)}</td><td class="num">${delta(ty.labour, ly.labour, false)}</td><td class="num">${pctTxt(per(ty.labour, ty.income))} <span class="muted">(${pctTxt(per(ly.labour, ly.income))})</span></td></tr></tfoot>
          </table></div>
          ${hourRows.length ? `<h3 style="margin:16px 0 8px">Against timesheet hours</h3>
          <div class="table-wrap"><table>
            <thead><tr><th>Month</th><th class="num">Hours</th><th class="num">Employee cost</th><th class="num">Cost per hour</th><th class="num">Timesheet $ per hour</th></tr></thead>
            <tbody>${hourRows.map(r => `<tr><td>${C.monthLabel(r.mk)}</td><td class="num">${hrs(r.hours)}</td><td class="num">${money0(r.cost)}</td><td class="num">${money(r.perHour)}</td><td class="num">${money(r.earned)}</td></tr>`).join('')}</tbody>
          </table></div>
          <p class="note">Hours are from this app's timesheet (all hours, including admin and travel). Cost per hour only makes sense if the timesheet covers everyone on the payroll.</p>` : ''}
        </div>
      </div>
    </div>`;
  }

  // ---------- wages and PAYE by person (Xero payroll pay runs) ----------
  const payKey = X => `${X.lyFyStart}:${X.asAt}`;
  async function loadPayroll(X) {
    const PR = state.perf.payroll, key = payKey(X);
    PR.loading = true; PR.error = null;
    try {
      const r = await fetch(`/api/xero-payroll?from=${X.lyFyStart}&to=${X.asAt}`, { headers: { accept: 'application/json' } });
      const ct = r.headers.get('content-type') || '';
      if (!ct.includes('json')) throw new Error('The payroll split reads from Xero, which works once the app runs on Netlify.');
      const j = await r.json();
      if (!r.ok) throw Object.assign(new Error(j.error || 'Xero request failed (' + r.status + ')'), { needsReconnect: j.needsReconnect });
      PR.cache[key] = j;
    } catch (e) { PR.error = e; }
    PR.loading = false;
    if (state.view === 'performance') route();
  }
  // Stu first, then everyone else by name
  const personOrder = p => (/^s(tu(art)?)?\b.*cameron/i.test(p.name) ? '0' : '1') + p.name.toLowerCase();
  function payrollModel(J, X) {
    const people = [...J.people].sort((a, b) => personOrder(a) < personOrder(b) ? -1 : 1);
    const blank = () => ({ gross: 0, paye: 0, ksEmployee: 0, ksEmployer: 0, esct: 0, studentLoan: 0, toIrd: 0, net: 0, runs: 0, fromIrd: 0 });
    const add = (o, e) => { for (const k of Object.keys(o)) if (k !== 'runs' && k !== 'fromIrd') o[k] += e[k] || 0; o.runs++; };
    const tot = { ty: {}, ly: {} };
    people.forEach(p => { tot.ty[p.id] = blank(); tot.ly[p.id] = blank(); });
    const fyMk = X.fyStart.slice(0, 7), n = Math.max(1, (X.nMonths || 1));
    const months = Array.from({ length: n }, (_, i) => ({ mk: C.addMonths(fyMk, i), by: Object.fromEntries(people.map(p => [p.id, blank()])) }));
    const mIdx = new Map(months.map((m, i) => [m.mk, i]));
    for (const e of J.entries || []) {
      if (e.date >= X.fyStart && e.date <= X.asAt) {
        add(tot.ty[e.id], e);
        const i = mIdx.get(e.date.slice(0, 7)); if (i != null) add(months[i].by[e.id], e);
      } else if (e.date >= X.lyFyStart && e.date <= X.lyAsAt) add(tot.ly[e.id], e);
    }
    // Pay filed in myIR but not in any posted Xero pay run: shown for MYIR_GAP.person, worked out from myIR.
    // PAYE = myIR PAYE less the pay runs' PAYE; KiwiSaver = the rest of the myIR total, split evenly;
    // gross is estimated from the employee KiwiSaver at MYIR_GAP.ksRate.
    let gapP = people.find(p => p.name.toLowerCase() === MYIR_GAP.person.toLowerCase());
    // Only when every pay run was read: a pay run Xero did not return would otherwise be credited to the wrong person
    const complete = J.complete !== false && !(J.errors || []).length;
    for (const m of complete ? months : []) {
      const f = TAX_IRD.paye[m.mk]; if (!f) continue;
      const v = Object.values(m.by);
      const runTotal = v.reduce((a, o) => a + o.toIrd, 0), runPaye = v.reduce((a, o) => a + o.paye + o.studentLoan, 0);
      const gap = C.round2(f.total - runTotal), gPaye = C.round2(f.paye - runPaye);
      if (gap <= 1 || gPaye < 0) continue;
      if (!gapP) { gapP = { id: 'myir-gap', name: MYIR_GAP.person }; people.push(gapP); tot.ty[gapP.id] = blank(); tot.ly[gapP.id] = blank(); months.forEach(x => { x.by[gapP.id] = blank(); }); }
      const ks = C.round2((gap - gPaye) / 2);
      const e = { gross: C.round2(ks / MYIR_GAP.ksRate), paye: gPaye, ksEmployee: ks, ksEmployer: C.round2(gap - gPaye - ks), toIrd: gap, fromIrd: 1 };
      add(m.by[gapP.id], e); add(tot.ty[gapP.id], e);
      m.by[gapP.id].fromIrd = 1; tot.ty[gapP.id].fromIrd = (tot.ty[gapP.id].fromIrd || 0) + 1;
      m.fromIrd = true;
    }
    people.sort((a, b) => personOrder(a) < personOrder(b) ? -1 : 1);
    for (const m of months) {
      const v = Object.values(m.by);
      m.paye = v.reduce((a, o) => a + o.paye + o.studentLoan, 0);
      m.ks = v.reduce((a, o) => a + o.ksEmployee + o.ksEmployer, 0);
      m.toIrd = v.reduce((a, o) => a + o.toIrd, 0);
      m.ird = TAX_IRD.paye[m.mk] || null;
    }
    // Only people paid in either period
    const shown = people.filter(p => tot.ty[p.id].runs || tot.ly[p.id].runs);
    return { people: shown, tot, months, complete };
  }
  // Stuart only: PAYE taken against what IRD will assess on the year's income (income tax + ACC earner levy).
  // Assumes salary is his only income. Full year = pay runs to date + the FY27 plan for the months still to come.
  const isStu = p => /^s(tu(art)?)?\b.*cameron/i.test(p.name);
  function stuTaxModel(P, X) {
    const stu = P.people.find(isStu); if (!stu) return null;
    const code = taxSettings().stuCode || 'M';
    const a = P.tot.ty[stu.id];
    const toDate = { gross: a.gross, paye: a.paye };
    const asMk = X.asAt.slice(0, 7), endOfMonth = X.asAt === C.monthEnd(asMk);
    const paidIn = new Set(P.months.filter(m => m.by[stu.id]?.runs).map(m => m.mk));
    const rest = TAX_PLAN.months.filter(p => p.mk > asMk || (p.mk === asMk && !endOfMonth && !paidIn.has(p.mk)));
    const restGross = rest.reduce((t, p) => t + p.stu, 0), restPaye = rest.reduce((t, p) => t + payeMonthly(p.stu, code), 0);
    const year = { gross: toDate.gross + restGross, paye: toDate.paye + restPaye };
    const assess = o => { o.tax = C.round2(personalTax(o.gross)); o.acc = C.round2(accLevy(o.gross)); o.ird = C.round2(o.tax + o.acc); o.diff = C.round2(o.paye - o.ird); return o; };
    return { stu, code, toDate: assess(toDate), year: assess(year), rest, restGross, restPaye };
  }
  function stuTaxHTML(T) {
    if (!T) return '';
    const verdict = o => Math.abs(o.diff) < 1 ? '<span class="chip ok">About right</span>'
      : o.diff > 0 ? `<span class="chip ok">Over-deducted: about ${money0(o.diff)} back</span>`
      : `<span class="chip bad">Under-deducted: about ${money0(-o.diff)} to pay</span>`;
    const row = (label, k, note = '') => `<tr><td>${label}${note ? `<div class="note">${note}</div>` : ''}</td><td class="num">${money(T.toDate[k])}</td><td class="num">${money(T.year[k])}</td></tr>`;
    const rng = T.rest.length ? `${C.monthLabel(T.rest[0].mk)} to ${C.monthLabel(T.rest[T.rest.length - 1].mk)}` : '';
    const story = [];
    const y = T.year, d = T.toDate;
    story.push(y.diff >= 0
      ? `If the year finishes as planned, PAYE will be about <b>${money0(y.diff)}</b> more than IRD's assessment on ${money0(y.gross)} of salary, so expect a refund of roughly that after 31 March.`
      : `If the year finishes as planned, PAYE will be about <b>${money0(-y.diff)}</b> short of IRD's assessment on ${money0(y.gross)} of salary, so expect a bill of roughly that after 31 March.`);
    if (Math.abs(d.diff - y.diff) >= 50) story.push(`On pay to date alone the gap is ${money0(Math.abs(d.diff))} ${d.diff >= 0 ? 'over' : 'under'}. Code ${esc(T.code)} taxes each month's pay as if it ran all year, so months with no pay${T.rest.length ? ' and the higher salary to come' : ''} move the result.`);
    return `<div style="margin-top:18px">
      <div class="panel-head"><h3>${esc(T.stu.name)}: tax paid against IRD assessment</h3><span class="note">Tax code ${esc(T.code)} · 2026/27 rates · ACC earner levy ${(TAXR.acc * 100).toFixed(2)}% up to ${money0(TAXR.accCap)}</span></div>
      <div class="table-wrap"><table>
        <thead><tr><th></th><th class="num">Pay to date</th><th class="num">Full year<div class="note">${rng ? `pay to date + plan ${rng}` : 'pay runs'}</div></th></tr></thead>
        <tbody>
          ${row('Gross salary', 'gross')}
          ${row('PAYE deducted', 'paye', 'Includes ACC earner levy' + (T.rest.length ? `; plan months at code ${esc(T.code)}` : ''))}
          ${row('Income tax on that salary', 'tax')}
          ${row('ACC earner levy', 'acc')}
          ${row('IRD assessment', 'ird', 'Income tax + ACC levy, as on the year-end assessment')}
        </tbody>
        <tfoot><tr><td>PAYE less assessment</td><td class="num">${money(d.diff)}<div>${verdict(d)}</div></td><td class="num">${money(y.diff)}<div>${verdict(y)}</div></td></tr></tfoot>
      </table></div>
      <ul class="story">${story.map(x => `<li>${x}</li>`).join('')}</ul>
      <p class="note">Assumes salary is ${esc(T.stu.name.split(' ')[0])}'s only income for 2026/27. Other income (interest, dividends, rent, shareholder salary paid without PAYE) changes the assessment. "Pay to date" treats the pay so far as the whole year's income.</p>
    </div>`;
  }
  function payrollHTML(X) {
    const PR = state.perf.payroll, key = payKey(X), J = PR.cache[key];
    if (!J && !PR.loading && !PR.error) { PR.loading = true; setTimeout(() => loadPayroll(X)); }
    const head = `<div class="panel-head"><h2>Wages and PAYE by person</h2><span class="note">From posted Xero pay runs, by payment date</span></div>`;
    if (!J) {
      const e = PR.error;
      if (!e) return `<div class="panel">${head}<p class="muted">Getting the pay runs from Xero ...</p></div>`;
      if (e.needsReconnect) return `<div class="panel">${head}
        <p>Wages for everyone go into the one Wages &amp; Salaries account in Xero, so the split by person comes from the payroll payslips. That needs read-only access to Xero payroll pay runs and payslips. Reconnect once and allow it when Xero asks.</p>
        <p><a class="btn" href="/api/xero-connect?back=performance&payroll=1">Allow payroll access</a></p>
        <p class="note">Xero said: ${esc(e.message)}</p></div>`;
      return `<div class="panel">${head}<div class="callout">Could not get the pay runs from Xero: ${esc(e.message)} <button class="btn btn-small btn-quiet" id="payRetry">Try again</button></div></div>`;
    }
    const P = payrollModel(J, X), { people, tot, months } = P;
    if (!people.length) return `<div class="panel">${head}<p class="muted">No posted pay runs in Xero for this year or the same period last year.</p></div>`;
    const rate = o => o.gross ? pctTxt(o.paye / o.gross) : '-';
    const cards = people.map(p => {
      const a = tot.ty[p.id], b = tot.ly[p.id];
      const runs = a.runs - (a.fromIrd || 0);
      const sub = a.fromIrd ? `${a.fromIrd} month${a.fromIrd === 1 ? '' : 's'} from myIR, gross estimated${runs ? ` · ${runs} pay run${runs === 1 ? '' : 's'}` : ''} (last year ${b.runs})` : `${a.runs} pay run${a.runs === 1 ? '' : 's'} this year (last year ${b.runs})`;
      return `${kpi(`${esc(p.name)}: gross pay`, a.gross, b.gross, { good: null, sub })}
        ${kpi(`${esc(p.name)}: PAYE`, a.paye + a.studentLoan, b.paye + b.studentLoan, { good: null, sub: `${rate(a)} of gross (last year ${rate(b)}) · incl ACC levy${a.studentLoan ? ' and student loan' : ''}` })}`;
    }).join('');
    const cols = people.map(p => `<th class="num">${esc(p.name)}<div class="note">gross</div></th><th class="num">${esc(p.name)}<div class="note">PAYE</div></th>`).join('');
    const cell = (o, k) => !o.runs ? '<span class="muted">-</span>'
      : o.fromIrd ? (k === 'gross' ? `<span title="Estimated from the KiwiSaver filed in myIR (${pctTxt(MYIR_GAP.ksRate)} of gross)">&asymp; ${money(o.gross)}</span>` : `<span title="From myIR">${money(o.paye + o.studentLoan)}</span>`) + ' <span class="chip">myIR</span>'
      : money(k === 'paye' ? o.paye + o.studentLoan : o[k]);
    const check = m => {
      if (!m.ird) return '<span class="muted">-</span>';
      if (m.fromIrd) return `<span class="chip" title="myIR: PAYE ${money(m.ird.paye)}, total ${money(m.ird.total)}. Part of this month is not in any posted Xero pay run, so it is taken from myIR.">Part from myIR</span>`;
      const d = Math.abs(m.ird.total - m.toIrd) <= 1 && Math.abs(m.ird.paye - m.paye) <= 1;
      return d ? `<span class="chip ok" title="myIR: PAYE ${money(m.ird.paye)}, total ${money(m.ird.total)}">Matches</span>`
        : `<span class="chip warn" title="myIR: PAYE ${money(m.ird.paye)}, total ${money(m.ird.total)}">myIR ${money(m.ird.total)}</span>`;
    };
    const rows = months.map(m => `<tr${m.toIrd ? '' : ' class="muted-row"'}><td>${C.monthLabel(m.mk)}</td>
      ${people.map(p => `<td class="num">${cell(m.by[p.id], 'gross')}</td><td class="num">${cell(m.by[p.id], 'paye')}</td>`).join('')}
      <td class="num">${m.ks ? money(m.ks) : '<span class="muted">-</span>'}</td><td class="num">${m.toIrd ? money(m.toIrd) : '<span class="muted">-</span>'}</td><td>${check(m)}</td></tr>`).join('');
    const sumT = (k) => people.reduce((a, p) => a + tot.ty[p.id][k], 0);
    const foot = `<tr><td>Year to date</td>${people.map(p => `<td class="num">${money0(tot.ty[p.id].gross)}</td><td class="num">${money0(tot.ty[p.id].paye + tot.ty[p.id].studentLoan)}</td>`).join('')}
      <td class="num">${money0(sumT('ksEmployee') + sumT('ksEmployer'))}</td><td class="num">${money0(sumT('toIrd'))}</td><td></td></tr>
      <tr class="muted-row"><td>Last year, same point</td>${people.map(p => `<td class="num">${money0(tot.ly[p.id].gross)}</td><td class="num">${money0(tot.ly[p.id].paye + tot.ly[p.id].studentLoan)}</td>`).join('')}
      <td class="num">${money0(people.reduce((a, p) => a + tot.ly[p.id].ksEmployee + tot.ly[p.id].ksEmployer, 0))}</td><td class="num">${money0(people.reduce((a, p) => a + tot.ly[p.id].toIrd, 0))}</td><td></td></tr>`;
    const ks = people.map(p => { const a = tot.ty[p.id]; return a.ksEmployee || a.ksEmployer ? `${esc(p.name)} ${money0(a.ksEmployee)} employee + ${money0(a.ksEmployer)} employer${a.esct ? ` (incl ${money0(a.esct)} ESCT)` : ''}` : ''; }).filter(Boolean);
    const stuTax = stuTaxHTML(stuTaxModel(P, X));
    return `<div class="panel wages">${head}
      <div class="kpis kpis-quiet">${cards}</div>
      ${!P.complete ? `<div class="callout">${J.missing || 'Some'} pay run${J.missing === 1 ? '' : 's'} could not be read from Xero${J.errors?.length ? ` (${J.errors.map(esc).join('; ')})` : ''}, so these figures are incomplete and nothing is filled in from myIR. Click Refresh at the top of the page in a minute; pay runs already read are kept, so it only asks Xero for the rest.</div>` : ''}
      <div class="table-wrap"><table>
        <thead><tr><th>Pay month</th>${cols}<th class="num">KiwiSaver<div class="note">employee + employer</div></th><th class="num">Total to IRD</th><th>myIR filed</th></tr></thead>
        <tbody>${rows}</tbody>
        <tfoot>${foot}</tfoot>
      </table></div>
      <p class="note">PAYE includes the ACC earner levy${people.some(p => tot.ty[p.id].studentLoan) ? ' and student loan deductions' : ''}. Total to IRD = PAYE + KiwiSaver both sides, as filed in the employment information return. ${ks.length ? 'KiwiSaver this year: ' + ks.join('; ') + '. ' : ''}myIR filed is the snapshot read from myIR on 15 Nov 2026.${months.some(m => m.fromIrd) ? ` Months marked myIR are not in any posted Xero pay run: PAYE and KiwiSaver are what was filed with IRD less the pay runs, credited to ${esc(MYIR_GAP.person)}; gross is estimated from her KiwiSaver at ${pctTxt(MYIR_GAP.ksRate)}. Post those pay runs in Xero to replace the estimates.` : ''}</p>
      ${stuTax}
    </div>`;
  }

  // ---------- profit and loss table ----------
  function pnlTableHTML(M) {
    const { L, ty, ly } = M;
    const P = state.perf;
    const rev = ty.income, lrev = ly.income;
    const row = (name, a, b, { good = true, cls = '', indent = false } = {}) => `<tr class="${cls}">
      <td${indent ? ' class="indent"' : ''}>${esc(name)}</td><td class="num">${money0(a)}</td><td class="num muted">${money0(b)}</td>
      <td class="num">${delta(a, b, good)}</td><td class="num muted">${rev ? pctTxt(a / rev) : '-'}</td></tr>`;
    const group = (g, good) => L.filter(l => l.group === g).sort((a, b) => b.ty - a.ty || b.ly - a.ly);
    let exp = group('expenses');
    const threshold = Math.max(rev, lrev) * 0.01;
    let hidden = [];
    // Lines that always get their own row, however small
    const keep = l => /^accounting\b/i.test(l.name);
    if (!P.allLines) { hidden = exp.filter(l => !keep(l) && Math.abs(l.ty) < threshold && Math.abs(l.ly) < threshold); exp = exp.filter(l => !hidden.includes(l)); }
    const hid = hidden.reduce((a, l) => ({ ty: a.ty + l.ty, ly: a.ly + l.ly }), { ty: 0, ly: 0 });
    return `<div class="panel">
      <div class="panel-head"><h2>Profit and loss against last year</h2>
        <button class="btn btn-quiet btn-small" data-pnl-all>${P.allLines ? 'Group small lines' : 'Show every line'}</button></div>
      <div class="table-wrap"><table class="pnl">
        <thead><tr><th>Account</th><th class="num">This year</th><th class="num">Last year</th><th class="num">Change</th><th class="num">% of revenue</th></tr></thead>
        <tbody>
          ${group('income').map(l => row(l.name, l.ty, l.ly, { indent: true })).join('')}
          ${row('Revenue', ty.income, ly.income, { cls: 'sum' })}
          ${group('cogs').map(l => row(l.name, l.ty, l.ly, { good: false, indent: true })).join('')}
          ${row('Gross profit', ty.gp, ly.gp, { cls: 'sum' })}
          ${group('otherIncome').map(l => row(l.name, l.ty, l.ly, { indent: true })).join('')}
          ${exp.map(l => row(l.name, l.ty, l.ly, { good: false, indent: true })).join('')}
          ${hidden.length ? row(`${hidden.length} smaller expense lines`, hid.ty, hid.ly, { good: false, indent: true, cls: 'muted-row' }) : ''}
          ${row('Operating expenses', ty.exp, ly.exp, { good: false, cls: 'sum' })}
        </tbody>
        <tfoot>${row('Net profit', ty.np, ly.np, { cls: 'total' })}</tfoot>
      </table></div>
    </div>`;
  }

  // ---------- charts ----------
  function drawPerfCharts(M, X) {
    if (!window.Chart) return;
    Object.values(state.pcharts).forEach(c => c.destroy()); state.pcharts = {};
    const ink = cssVar('--muted'), line = cssVar('--line'), acc = cssVar('--accent'), soil = cssVar('--soil'), good = cssVar('--good'), bad = cssVar('--bad'), goodSoft = cssVar('--good-soft');
    Chart.defaults.font.family = cssVar('--f-body') || 'sans-serif';
    Chart.defaults.color = ink;
    const fmtK = v => moneyK(v);
    const f = (m, k) => !m ? null : k === 'np' ? m.income + m.otherIncome - m.cogs - m.expenses : m[k];

    // Cumulative revenue
    if (M.haveMonths && $('#pCum')) {
      const cum = (arr, upto) => { let s = 0; return FY_MONTHS.map((_, i) => { if (i >= upto || !arr[i]) return null; s += arr[i].income; return s; }); };
      const tyN = M.mt.filter(Boolean).length;
      const tyC = cum(M.mt, tyN), lyC = cum(M.ml, 12);
      const W = M.wip, pi = W ? W.idx : -1;
      const ds = [
        { label: W ? 'This year (in Xero)' : 'This year', data: tyC, borderColor: acc, backgroundColor: acc + '22', fill: true, tension: .2, borderWidth: 2.5, pointRadius: ctx => ctx.dataIndex === tyN - 1 ? 4 : 0, pointBackgroundColor: acc,
          segment: { borderDash: ctx => ctx.p1DataIndex === pi ? [3, 4] : undefined } },
        { label: 'Last year', data: lyC, borderColor: soil, borderDash: [5, 4], borderWidth: 2, pointRadius: 0, fill: false, tension: .2 }
      ];
      if (W && W.total > 0.5 && pi > 0 && tyC[pi] != null) {
        const wd = FY_MONTHS.map((_, i) => i === pi - 1 ? tyC[i] : i === pi ? tyC[i] + W.total : null);
        ds.push({ label: 'Incl work not yet invoiced', wip: W.total, data: wd, borderColor: good, backgroundColor: goodSoft || good + '33', borderDash: [3, 4], borderWidth: 2,
          pointRadius: ctx => ctx.dataIndex === pi ? 4 : 0, pointBackgroundColor: good, fill: { target: 0, above: goodSoft || good + '33' }, tension: 0 });
      }
      if (M.outlook) {
        const d = M.outlook.done, g = (() => { let a = 0, b = 0; for (let i = 0; i < d; i++) { a += M.mt[i]?.income || 0; b += M.ml[i]?.income || 0; } return b ? a / b : 1; })();
        let s = M.mt.slice(0, d).reduce((a, m) => a + (m?.income || 0), 0);
        const out = FY_MONTHS.map((_, i) => { if (i < d - 1) return null; if (i === d - 1) return s; s += g * (M.ml[i]?.income || 0); return s; });
        ds.push({ label: 'Outlook', data: out, borderColor: acc, borderDash: [2, 4], borderWidth: 2, pointRadius: 0, fill: false, tension: .2 });
      }
      state.pcharts.cum = new Chart($('#pCum'), {
        type: 'line', data: { labels: FY_MONTHS, datasets: ds },
        options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => c.parsed.y == null || (c.dataset.wip && c.dataIndex !== pi) ? null : c.dataset.wip ? `${c.dataset.label}: ${money0(c.parsed.y)} (+${money0(c.dataset.wip)})` : `${c.dataset.label}: ${money0(c.parsed.y)}` } } },
          scales: { x: { grid: { display: false } }, y: { beginAtZero: true, grid: { color: line }, ticks: { callback: fmtK } } } }
      });
    }

    // Net profit bridge (horizontal waterfall)
    if ($('#pBridge')) {
      const { L, ty, ly } = M;
      const steps = [];
      if (ty.income - ly.income) steps.push(['Revenue', ty.income - ly.income]);
      if (ty.cogs - ly.cogs) steps.push(['Cost of sales', -(ty.cogs - ly.cogs)]);
      if (ty.other - ly.other) steps.push(['Other income', ty.other - ly.other]);
      const ex = L.filter(l => l.group === 'expenses').map(l => [l.name, -(l.ty - l.ly)]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
      const big = ex.slice(0, 6), rest = ex.slice(6).reduce((a, x) => a + x[1], 0);
      steps.push(...big);
      if (Math.abs(rest) >= 1) steps.push([`Other expenses (${ex.length - 6})`, rest]);
      const labels = ['Net profit last year', ...steps.map(s => s[0]), 'Net profit this year'];
      let run = ly.np;
      const data = [[0, ly.np]], colors = [soil];
      steps.forEach(([, v]) => { data.push([run, run + v]); colors.push(v >= 0 ? good : bad); run += v; });
      data.push([0, ty.np]); colors.push(acc);
      const vals = [ly.np, ...steps.map(s => s[1]), ty.np];
      state.pcharts.bridge = new Chart($('#pBridge'), {
        type: 'bar',
        data: { labels, datasets: [{ data, backgroundColor: colors, borderRadius: 3, barPercentage: .75, categoryPercentage: .9 }] },
        options: { indexAxis: 'y', maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => { const i = c.dataIndex, v = vals[i]; return i === 0 || i === vals.length - 1 ? money0(v) : `${v >= 0 ? 'Adds' : 'Takes off'} ${money0(Math.abs(v))}`; } } } },
          scales: { x: { grid: { color: line }, ticks: { callback: fmtK } }, y: { grid: { display: false }, ticks: { autoSkip: false, callback(v) { const s = this.getLabelForValue(v); return s.length > 26 ? s.slice(0, 25) + '...' : s; } } } } }
      });
    }

    // Net profit by month
    if (M.haveMonths && $('#pMonths')) {
      state.pcharts.months = new Chart($('#pMonths'), {
        type: 'bar',
        data: { labels: FY_MONTHS, datasets: [
          { label: 'This year', data: M.mt.map(m => f(m, 'np')), backgroundColor: acc, borderRadius: 3, maxBarThickness: 22 },
          { label: 'Last year', data: M.ml.map(m => f(m, 'np')), backgroundColor: soil + '99', borderRadius: 3, maxBarThickness: 22 }
        ] },
        options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => c.parsed.y == null ? null : `${c.dataset.label}: ${money0(c.parsed.y)}` } } },
          scales: { x: { grid: { display: false } }, y: { grid: { color: line }, ticks: { callback: fmtK } } } }
      });
    }

    // Labour cost by month (stacked) with last year's total as a line
    if (M.haveMonths && $('#pWages')) {
      const p = (m, k) => m ? m.people[k] : null;
      state.pcharts.wages = new Chart($('#pWages'), {
        data: { labels: FY_MONTHS, datasets: [
          { type: 'bar', label: 'Wages', data: M.mt.map(m => p(m, 'wages')), backgroundColor: acc, stack: 'ty', maxBarThickness: 30 },
          { type: 'bar', label: 'KiwiSaver + ACC', data: M.mt.map(m => m ? m.people.kiwisaver + m.people.acc : null), backgroundColor: goodSoft, stack: 'ty', maxBarThickness: 30 },
          { type: 'bar', label: 'Sub-contractors', data: M.mt.map(m => p(m, 'contractors')), backgroundColor: soil, stack: 'ty', maxBarThickness: 30 },
          { type: 'line', label: 'Last year total', data: M.ml.map(m => m ? m.people.wages + m.people.kiwisaver + m.people.acc + m.people.contractors : null), borderColor: ink, borderDash: [5, 4], borderWidth: 2, pointRadius: 2, pointBackgroundColor: ink, fill: false, tension: .2, stack: 'ly' }
        ] },
        options: { maintainAspectRatio: false, interaction: { mode: 'index', intersect: false }, plugins: { legend: { display: false }, tooltip: { callbacks: { label: c => c.parsed.y == null ? null : `${c.dataset.label}: ${money0(c.parsed.y)}` } } },
          scales: { x: { stacked: true, grid: { display: false } }, y: { stacked: true, beginAtZero: true, grid: { color: line }, ticks: { callback: fmtK } } } }
      });
    }
  }
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { if (state.view === 'performance' && state.perf.data) route(); });


  // ======================================================================
  // TAX (GST, PAYE and company income tax, with IRD due dates)
  // ======================================================================
  // FY27 profit and wages plan, agreed 15 Nov 2026 (plan workbook). Apr to Oct were Xero actuals at the time,
  // Nov to Mar are the plan. np = net profit before tax for the month; stu / rachel = gross wages.
  const TAX_PLAN = {
    label: 'FY27 profit and wages plan, agreed 15 Nov 2026',
    ksRate: 0.035,                       // KiwiSaver, employee and employer
    stuRefund: 3548.31, rachelRefund: 245, // what the workbook expects back after 31 March (Rachel on tax code M)
    months: [
      ['2026-04', 6888.60, 14168.27, 0], ['2026-05', -9002.95, 14168.27, 0], ['2026-06', 17216.67, 0, 0], ['2026-07', 20294.73, 0, 0],
      ['2026-08', 17914.92, 0, 0], ['2026-09', -2454.53, 14168.27, 0], ['2026-10', 9043.97, 14168.27, 0],
      ['2026-11', -6411.32, 20676.63, 2000], ['2026-12', -13445.64, 20676.63, 2000], ['2027-01', -12440.74, 20676.63, 2000],
      ['2027-02', -9426.03, 20676.63, 2000], ['2027-03', -9411.32, 20676.63, 2000]
    ].map(([mk, np, stu, rachel]) => ({ mk, np, stu, rachel }))
  };
  // Pay that myIR shows but no posted Xero pay run holds (Jun to Aug 2026), credited to this person on the Performance page
  const MYIR_GAP = { person: 'Lily-Rose Cameron-Lee', ksRate: 0.035 };
  // What myIR showed on 15 Nov 2026 (read by Claude): filed returns, penalties and interest, and whether paid.
  // GST is on the payments (cash) basis, two-monthly, periods ending odd months. Income tax return for FY26 due 31 Mar 2027 (agent).
  const TAX_IRD = {
    asAt: '2026-11-15',
    gst: {
      '2026-05-31': { sales: 49032.86, purchases: 11763.89, toPay: 4991.60, pen: 251.58, int: 18.98, paid: true, paidOn: '2026-07-24' },
      '2026-07-31': { sales: 51772.46, purchases: 10475.66, toPay: 5806.53, pen: 292.65, int: 25.08, paid: true, paidOn: '2026-09-25', amendment: true },
      '2026-09-30': { sales: 45740.64, purchases: 10533.23, toPay: 4616.29, pen: 232.66, int: 22.31, paid: false }
    },
    paye: {
      '2026-04': { total: 5297.78, paye: 4209.82, pen: 267.01, int: 11.94, paid: true, paidOn: '2026-05-29' },
      '2026-05': { total: 5052.15, paye: 4060.37, pen: 282.54, int: 28.34, paid: true, paidOn: '2026-07-24' },
      '2026-06': { total: 108.79, paye: 65.81, pen: 0, int: 0.10, paid: true, paidOn: '2026-07-24' },
      '2026-07': { total: 164.95, paye: 98.97, pen: 0, int: 0.04, paid: true, paidOn: '2026-08-21' },
      '2026-08': { total: 86.63, paye: 51.97, pen: 0, int: 0, paid: true, paidOn: '2026-09-28' },
      '2026-09': { total: 5052.15, paye: 4060.37, pen: 49.65, int: 1.23, paid: true, paidOn: '2026-10-21' },
      '2026-10': { total: 5052.15, paye: 4060.37, pen: 0, int: 0, paid: false }
    }
  };
  // 2026/27 rates (unchanged from 1 April 2025). ACC earners' levy 1.75% to $156,641.
  const TAXR = { brackets: [[15600, 0.105], [53500, 0.175], [78100, 0.30], [180000, 0.33], [Infinity, 0.39]], acc: 0.0175, accCap: 156641, company: 0.28, provisional: 5000 };
  const SECONDARY = { SB: 0.105, S: 0.175, SH: 0.30, ST: 0.33, SA: 0.39 };
  function personalTax(inc) { let t = 0, lo = 0; for (const [hi, r] of TAXR.brackets) { if (inc > lo) t += (Math.min(inc, hi) - lo) * r; lo = hi; } return t; }
  const accLevy = inc => Math.min(Math.max(inc, 0), TAXR.accCap) * TAXR.acc;
  const taxAndAcc = inc => personalTax(inc) + accLevy(inc);
  // Monthly PAYE: main code M treats the month's pay as if paid all year; secondary codes are a flat rate plus ACC
  function payeMonthly(gross, code) {
    if (!gross) return 0;
    if (SECONDARY[code]) return C.round2(gross * (SECONDARY[code] + TAXR.acc));
    return C.round2(taxAndAcc(gross * 12) / 12);
  }

  // IRD moves a due date on a weekend or national public holiday to the next working day
  const TAX_HOLIDAYS = new Set([...Object.keys(C.NZ_HOLIDAYS).filter(d => !/anniversary/i.test(C.NZ_HOLIDAYS[d])),
    '2028-01-03', '2028-01-04', '2028-02-07', '2028-04-14', '2028-04-17', '2028-04-25', '2028-06-05']);
  function workingDay(d) { while (C.weekday(d) % 6 === 0 || TAX_HOLIDAYS.has(d)) d = C.addDays(d, 1); return d; }

  function taxSettings() {
    state.settings.tax = Object.assign({ gstMonths: 2, gstCycle: 'odd', gstBasis: 'payments', agent: true, stuCode: 'M', rachelCode: 'S', rachelOther: 0 }, state.settings.tax || {});
    return state.settings.tax;
  }
  // GST taxable period containing date d
  function gstPeriodOf(d, s) {
    const n = +s.gstMonths || 2;
    const ends = n === 1 ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : n === 6 ? [3, 9] : s.gstCycle === 'even' ? [2, 4, 6, 8, 10, 12] : [1, 3, 5, 7, 9, 11];
    const [y, m] = d.split('-').map(Number);
    let em = ends.find(e => e >= m), ey = y;
    if (!em) { em = ends[0]; ey = y + 1; }
    const endMk = `${ey}-${C.pad(em)}`;
    return { start: C.monthStart(C.addMonths(endMk, -(n - 1))), end: C.monthEnd(endMk) };
  }
  // 28th of the month after the period, except periods ending 30 November (15 January) and 31 March (7 May)
  function gstDue(end) {
    const [y, m] = end.split('-').map(Number);
    return workingDay(m === 11 ? `${y + 1}-01-15` : m === 3 ? `${y}-05-07` : C.addMonths(end.slice(0, 7), 1) + '-28');
  }
  const periodText = p => {
    const a = C.parseISO(p.start), b = C.parseISO(p.end);
    const ma = C.MONTHS[a.getUTCMonth()], mb = C.MONTHS[b.getUTCMonth()];
    return p.start.slice(0, 7) === p.end.slice(0, 7) ? `${mb} ${b.getUTCFullYear()}` : `${ma}${a.getUTCFullYear() !== b.getUTCFullYear() ? ' ' + a.getUTCFullYear() : ''} to ${mb} ${b.getUTCFullYear()}`;
  };
  const daysTo = (d, today) => Math.round((C.parseISO(d) - C.parseISO(today)) / 864e5);
  function whenChip(d, today, paid) {
    if (paid) return '<span class="chip ok">Paid</span>';
    const n = daysTo(d, today);
    if (n < 0) return `<span class="chip bad">${-n} day${n === -1 ? '' : 's'} overdue</span>`;
    if (n === 0) return '<span class="chip bad">Due today</span>';
    return `<span class="chip ${n <= 7 ? 'bad' : n <= 21 ? 'warn' : ''}">In ${n} day${n === 1 ? '' : 's'}</span>`;
  }

  function taxKey() {
    const s = taxSettings(), cur = gstPeriodOf(nzToday(), s), prev = gstPeriodOf(C.addDays(cur.start, -1), s);
    return { key: `${cur.start}:${cur.end},${prev.start}:${prev.end}&basis=${s.gstBasis === 'invoice' ? 'invoice' : 'payments'}`, cur, prev };
  }
  async function loadTax() {
    const T = state.tax, { key } = taxKey();
    T.loading = true; T.error = null;
    try {
      const r = await fetch('/api/xero-tax?periods=' + key, { headers: { accept: 'application/json' } });
      const ct = r.headers.get('content-type') || '';
      if (!ct.includes('json')) throw Object.assign(new Error('The Tax page reads from Xero, which works once the app runs on Netlify.'), { local: true });
      const j = await r.json();
      if (!r.ok) throw Object.assign(new Error(j.error || 'Xero request failed (' + r.status + ')'), { needsReconnect: j.needsReconnect });
      T.data = j; T.key = key;
    } catch (e) { T.error = e; T.data = null; }
    T.loading = false;
    if (state.view === 'tax') route();
  }

  // Everything the Tax page shows, worked out from Xero, the plan and the settings
  function taxModel(X) {
    const s = taxSettings(), today = X.today, curMk = C.monthKey(today);
    const xm = new Map((X.months || []).map(m => [m.mk, m]));
    const pays = X.irdPayments || [];
    const paidOf = (kind, from, to) => pays.filter(p => p.date >= from && p.date <= to && (p.kinds[kind] || (kind === 'gst' && !Object.keys(p.kinds).length && /gst/i.test(p.reference))))
      .reduce((a, p) => a + (p.kinds[kind] != null ? p.kinds[kind] : p.total), 0);

    // ---- PAYE: plan months, with Xero wages replacing the plan for completed months that differ from it
    const paye = TAX_PLAN.months.map(p => {
      const a = xm.get(p.mk), done = p.mk < curMk;
      const xw = a ? a.wages.stu + a.wages.rachel + a.wages.other : null;
      const useX = done && a && Math.abs(xw - (p.stu + p.rachel)) > 1;
      const stu = useX ? a.wages.stu + a.wages.other : p.stu, rachel = useX ? a.wages.rachel : p.rachel;
      const stuPaye = payeMonthly(stu, s.stuCode), rPaye = payeMonthly(rachel, s.rachelCode);
      const ksE = C.round2(stu * TAX_PLAN.ksRate) + C.round2(rachel * TAX_PLAN.ksRate);
      const f = TAX_IRD.paye[p.mk];
      const calc = C.round2(stuPaye + rPaye + ksE * 2);
      const total = f ? f.total : calc;
      const due = workingDay(C.addMonths(p.mk, 1) + '-20');
      const paid = (f && f.paid) || (total ? paidOf('paye', C.monthEnd(p.mk), C.addDays(due, 10)) > 0 : false);
      return { mk: p.mk, done, stu, rachel, stuPaye, rPaye, ks: ksE, total, calc, filed: f || null, due, paid, source: f ? 'ird' : useX ? 'xero' : done && a ? 'match' : 'plan', xw };
    });
    const sumP = k => C.round2(paye.reduce((a, r) => a + r[k], 0));
    const stuYear = sumP('stu'), rachelYear = sumP('rachel');
    const stuRefund = C.round2(sumP('stuPaye') - taxAndAcc(stuYear));
    const other = +s.rachelOther || 0;
    const rachelRefund = C.round2(sumP('rPaye') - (taxAndAcc(other + rachelYear) - taxAndAcc(other)));

    // ---- Company income tax: completed months from Xero + the plan for the rest of the year
    const doneM = (X.months || []).filter(m => m.mk < curMk);
    const taxable = m => m.np + m.incomeTaxExp + m.nonDeductible;
    const actual = C.round2(doneM.reduce((a, m) => a + taxable(m), 0));
    const lastDone = doneM.length ? doneM[doneM.length - 1].mk : null;
    const planRest = C.round2(TAX_PLAN.months.filter(p => !lastDone || p.mk > lastDone).reduce((a, p) => a + p.np, 0));
    const planToDate = C.round2(TAX_PLAN.months.filter(p => lastDone && p.mk <= lastDone).reduce((a, p) => a + p.np, 0));
    const planYear = C.round2(TAX_PLAN.months.reduce((a, p) => a + p.np, 0));
    const projected = C.round2(actual + planRest);
    const coTax = C.round2(Math.max(0, projected) * TAXR.company);
    const threshold = TAXR.provisional / TAXR.company;
    const lyTaxable = X.ly ? X.ly.np + X.ly.incomeTaxExp + X.ly.nonDeductible : null;
    const lyTax = lyTaxable == null ? null : C.round2(Math.max(0, lyTaxable) * TAXR.company);
    const fyEndY = +X.fyStart.slice(0, 4) + 1;              // this FY ends 31 March fyEndY
    const termDate = y => workingDay(s.agent ? `${y + 1}-04-07` : `${y + 1}-02-07`);
    const returnDate = y => workingDay(s.agent ? `${y + 1}-03-31` : `${y}-07-07`);
    const provisionalNow = lyTax != null && lyTax > TAXR.provisional;
    const inc = { actual, lastDone, planRest, planToDate, planYear, projected, coTax, threshold, headroom: C.round2(threshold - projected), lyTaxable, lyTax, provisionalNow, provisionalNext: coTax > TAXR.provisional, fyEndY, termDate, returnDate, balance: X.bs?.incomeTax ?? null, rwt: X.bs?.rwt ?? null };

    // ---- GST: current and previous period from Xero documents (invoice basis)
    const { cur, prev } = taxKey();
    const gp = (X.gst || []).map(g => ({ ...g, net: C.round2(g.sales.gst - g.purchases.gst) }));
    const gCur = gp.find(g => g.start === cur.start) || null, gPrev = gp.find(g => g.start === prev.start) || null;
    // Work in the current month is invoiced at month end, so add it from the timesheet while the month is open
    let toInvoice = 0;
    if (s.gstBasis === 'invoice' && state.data && C.monthEnd(curMk) >= today && curMk >= cur.start.slice(0, 7) && curMk <= cur.end.slice(0, 7))
      toInvoice = C.round2(state.data.rows.filter(r => C.monthKey(r.date) === curMk && isBillable(r.client)).reduce((a, r) => a + (r.amount || 0) + (r.kmAmt || 0), 0));
    const curGst = gCur ? C.round2(gCur.net + toInvoice * 0.15) : null;
    const prevIrd = +s.gstMonths === 2 && s.gstCycle !== 'even' ? TAX_IRD.gst[prev.end] || null : null;
    const prevPaid = paidOf('gst', C.addDays(prev.end, 1), today);
    const prevDone = (prevIrd && prevIrd.paid) || (prevIrd ? prevPaid >= prevIrd.toPay - 1 : prevPaid > 0);
    const history = +s.gstMonths !== 2 ? [] : Object.entries(TAX_IRD.gst).map(([end, h]) => ({ end, start: C.monthStart(C.addMonths(end.slice(0, 7), -1)), ...h, xero: gp.find(g => g.end === end) || null }));
    const gst = { cur, prev, gCur, gPrev, toInvoice, curGst, curDue: gstDue(cur.end), prevDue: gstDue(prev.end), prevPaid, prevIrd, prevDone, history, balance: X.bs?.gst ?? null };

    // ---- Due dates
    const ev = [];
    if (prevIrd) ev.push({ date: gst.prevDue, kind: 'GST', what: `GST return, ${periodText(prev)}${prevDone ? '' : ` (filed; ${money(prevIrd.toPay)} + ${money(prevIrd.pen + prevIrd.int)} penalty and interest at ${shortDate(TAX_IRD.asAt)})`}`, amount: prevDone ? prevIrd.toPay : C.round2(prevIrd.toPay + prevIrd.pen + prevIrd.int), paid: prevDone });
    else if (gPrev) ev.push({ date: gst.prevDue, kind: 'GST', what: `GST return, ${periodText(prev)}`, amount: gPrev.net, est: true, paid: prevDone });
    ev.push({ date: gst.curDue, kind: 'GST', what: `GST return, ${periodText(cur)}`, amount: curGst, est: true });
    let np = gstPeriodOf(C.addDays(cur.end, 1), s);
    for (let i = 0; i < 4; i++) { ev.push({ date: gstDue(np.end), kind: 'GST', what: `GST return, ${periodText(np)}`, amount: null }); np = gstPeriodOf(C.addDays(np.end, 1), s); }
    for (const r of paye) if (r.total) ev.push({ date: r.due, kind: 'PAYE', what: `PAYE and KiwiSaver for ${C.monthLabel(r.mk)} pay${r.filed ? ' (filed)' : ''}`, amount: r.total, est: !r.filed, paid: r.paid });
    const lyEnd = fyEndY - 1;
    ev.push({ date: inc.returnDate(lyEnd), kind: 'Income tax', what: `Company tax return (IR4) for the year to 31 Mar ${lyEnd}`, amount: null, note: s.agent ? 'Extension of time through your tax agent' : '' });
    ev.push({ date: inc.termDate(lyEnd), kind: 'Income tax', what: `Terminal tax for the year to 31 Mar ${lyEnd}`, amount: lyTax, est: true });
    ev.push({ date: inc.returnDate(fyEndY), kind: 'Income tax', what: `Company tax return (IR4) for the year to 31 Mar ${fyEndY}`, amount: null });
    ev.push({ date: inc.termDate(fyEndY), kind: 'Income tax', what: `Terminal tax for the year to 31 Mar ${fyEndY}`, amount: provisionalNow ? null : coTax, est: true });
    if (provisionalNow) {
      const inst = C.round2(lyTax * 1.05 / (+s.gstMonths === 6 ? 2 : 3));
      const dates = +s.gstMonths === 6 ? [`${fyEndY - 1}-10-28`, `${fyEndY}-05-07`] : [`${fyEndY - 1}-08-28`, `${fyEndY}-01-15`, `${fyEndY}-05-07`];
      dates.forEach((d, i) => ev.push({ date: workingDay(d), kind: 'Income tax', what: `Provisional tax instalment ${i + 1} of ${dates.length}`, amount: inst, est: true }));
    }
    if (inc.provisionalNext) {
      const inst = C.round2(coTax * 1.05 / 3);
      [`${fyEndY}-08-28`, `${fyEndY + 1}-01-15`].forEach((d, i) => ev.push({ date: workingDay(d), kind: 'Income tax', what: `Provisional tax instalment ${i + 1} for the year to 31 Mar ${fyEndY + 1}`, amount: inst, est: true }));
    }
    ev.sort((a, b) => a.date.localeCompare(b.date));
    const upcoming = ev.filter(e => e.date >= today || (!e.paid && daysTo(e.date, today) >= -30 && e.amount > 0));
    return { s, today, paye, stuYear, rachelYear, stuRefund, rachelRefund, inc, gst, upcoming, pays };
  }

  function renderTax(el) {
    const T = state.tax, { key } = taxKey();
    if (T.key !== key) { T.data = null; }
    if (!T.data && !T.loading && !T.error) loadTax();
    const X = T.data;
    const head = `
      <div class="view-head">
        <div><div class="label">Tax</div><h1>GST, PAYE and income tax</h1>
          <div class="note">Live from Xero, with the ${esc(TAX_PLAN.label)} for the months still to come</div></div>
        <div class="controls">
          <button class="btn btn-quiet btn-small" id="tRefresh" ${T.loading ? 'disabled' : ''}>${T.loading ? 'Loading ...' : 'Refresh'}</button>
        </div>
      </div>`;
    if (!X) {
      let body = '<div class="panel"><p class="muted">Getting the figures from Xero ...</p></div>';
      if (T.error && !T.loading) {
        const e = T.error;
        body = e.local ? `<div class="callout">${esc(e.message)}</div>`
          : e.needsReconnect ? reconnectHTML(e.message, 'tax')
          : `<div class="callout">Could not get the figures from Xero: ${esc(e.message)} <button class="btn btn-small btn-quiet" id="tRetry">Try again</button></div>`;
      }
      el.innerHTML = head + body + taxSettingsHTML();
      wireTax(el);
      if ($('#tRetry')) $('#tRetry').onclick = () => { loadTax(); route(); };
      return;
    }
    const M = taxModel(X), { gst, inc, paye, s, today } = M;
    const next = M.upcoming.find(e => e.date >= today && e.amount > 0 && !e.paid);
    const nextPaye = paye.find(r => r.total && r.due >= today && !r.paid);
    const restPaye = C.round2(paye.filter(r => r.due >= today && !r.paid).reduce((a, r) => a + r.total, 0));
    const amt = (v, est) => v == null ? '<span class="muted">-</span>' : `${est ? '<span class="muted" title="Estimate">~</span>' : ''}${money(v)}`;
    const updated = new Date(X.fetchedAt).toLocaleTimeString('en-NZ', { hour: 'numeric', minute: '2-digit' });
    const pct = Math.max(0, Math.min(1, inc.projected / inc.threshold));
    const kindChip = k => `<span class="chip">${k}</span>`;

    el.innerHTML = head + `
      ${X.errors?.length ? `<div class="callout">Some figures could not be read from Xero: ${X.errors.map(esc).join('; ')}${X.needsReconnect || X.errors.some(e => /401|not authori[sz]ed/i.test(e)) ? ' · Xero is not allowing this data. <a href="/api/xero-connect?back=tax">Reconnect Xero</a> and allow access when Xero asks.' : ''}</div>` : ''}
      ${gst.prevIrd && !gst.prevDone ? `<div class="callout"><b>GST for ${periodText(gst.prev)} is overdue.</b> myIR showed ${money(gst.prevIrd.toPay + gst.prevIrd.pen + gst.prevIrd.int)} due now at ${shortDate(TAX_IRD.asAt)} (${money(gst.prevIrd.toPay)} GST, ${money(gst.prevIrd.pen)} late payment penalty, ${money(gst.prevIrd.int)} interest, still growing). It was due ${shortDate(gst.prevDue)}.</div>` : ''}

      <div class="kpis">
        <div class="kpi lead"><span class="label">Next payment to IRD</span>
          <span class="value">${next ? money0(next.amount) : '-'}</span>
          <span class="sub">${next ? `${esc(next.what)}, due ${shortDate(next.date)}` : 'Nothing due'}</span>
          ${next ? `<span class="sub">${whenChip(next.date, today)}</span>` : ''}</div>
        <div class="kpi"><span class="label">GST, ${periodText(gst.cur)}</span>
          <span class="value">${gst.curGst == null ? '-' : money0(gst.curGst)}</span>
          <span class="sub">${gst.curGst != null && gst.curGst < 0 ? 'Refund expected · ' : ''}Return due ${shortDate(gst.curDue)}</span>
          <span class="sub">So far from Xero${gst.toInvoice ? ` + ${C.monthLabel(C.monthKey(today))} work still to invoice` : ''}</span></div>
        <div class="kpi"><span class="label">PAYE and KiwiSaver still to pay</span>
          <span class="value">${money0(restPaye)}</span>
          <span class="sub">${nextPaye ? `Next ${money0(nextPaye.total)} on ${shortDate(nextPaye.due)} (${C.monthLabel(nextPaye.mk)} pay)` : 'Nothing left this year'}</span>
          <span class="sub">To 20 Apr ${inc.fyEndY}</span></div>
        <div class="kpi"><span class="label">Company tax, year to 31 Mar ${inc.fyEndY}</span>
          <span class="value">${money0(inc.coTax)}</span>
          <span class="sub">On projected profit of ${money0(inc.projected)} (plan ${money0(inc.planYear)})</span>
          <span class="sub">${inc.provisionalNext ? '<span class="delta bad">Over $5,000: provisional tax next year</span>' : '<span class="delta good">Under $5,000: no provisional tax next year</span>'}</span></div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Coming up</h2><span class="note">IRD due dates, moved to the next working day where they fall on a weekend or public holiday · ~ = estimate</span></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Due</th><th>Tax</th><th>What</th><th class="num">Amount</th><th></th></tr></thead>
          <tbody>${M.upcoming.slice(0, 12).map(e => `<tr>
            <td style="white-space:nowrap">${shortDate(e.date)}</td><td>${kindChip(e.kind)}</td>
            <td>${esc(e.what)}${e.note ? `<div class="note">${esc(e.note)}</div>` : ''}</td>
            <td class="num">${e.amount === 0 ? '<span class="muted">Nil</span>' : amt(e.amount, e.est)}</td>
            <td>${whenChip(e.date, today, e.paid)}</td></tr>`).join('')}</tbody>
        </table></div>
      </div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><h2>GST</h2><span class="note">${+s.gstMonths === 1 ? 'Monthly' : +s.gstMonths === 6 ? 'Six-monthly' : 'Two-monthly'} returns · ${s.gstBasis === 'payments' ? 'payments basis' : 'invoice basis'}</span></div>
          <div class="table-wrap"><table>
            <thead><tr><th></th><th class="num">${periodText(gst.cur)}<div class="note">so far</div></th><th class="num">${periodText(gst.prev)}</th></tr></thead>
            <tbody>
              <tr><td>${s.gstBasis === 'invoice' ? 'Sales and income' : 'Money received'} (excl GST)</td><td class="num">${gst.gCur ? money(gst.gCur.sales.net) : '-'}</td><td class="num muted">${gst.gPrev ? money(gst.gPrev.sales.net) : '-'}</td></tr>
              <tr><td>GST on sales</td><td class="num">${gst.gCur ? money(gst.gCur.sales.gst) : '-'}</td><td class="num muted">${gst.gPrev ? money(gst.gPrev.sales.gst) : '-'}</td></tr>
              <tr><td>${s.gstBasis === 'invoice' ? 'Purchases and expenses' : 'Paid to suppliers'} (excl GST)</td><td class="num">${gst.gCur ? money(gst.gCur.purchases.net) : '-'}</td><td class="num muted">${gst.gPrev ? money(gst.gPrev.purchases.net) : '-'}</td></tr>
              <tr><td>GST on purchases</td><td class="num">${gst.gCur ? money(-gst.gCur.purchases.gst) : '-'}</td><td class="num muted">${gst.gPrev ? money(-gst.gPrev.purchases.gst) : '-'}</td></tr>
              ${gst.toInvoice ? `<tr><td>${C.monthLabel(C.monthKey(today))} work not yet invoiced <div class="note">Timesheet so far, ${money0(gst.toInvoice)} excl GST</div></td><td class="num">${money(gst.toInvoice * 0.15)}</td><td></td></tr>` : ''}
            </tbody>
            <tfoot><tr><td>GST to pay${gst.curGst != null && gst.curGst < 0 ? ' (refund)' : ''}</td><td class="num">${gst.curGst == null ? '-' : money(gst.curGst)}</td><td class="num">${gst.gPrev ? money(gst.gPrev.net) : '-'}</td></tr>
              ${gst.prevIrd ? `<tr><td class="note" style="font-weight:400">Filed with IRD</td><td></td><td class="num note" style="font-weight:400">${money(gst.prevIrd.toPay)}${gst.gPrev && Math.abs(gst.gPrev.net - gst.prevIrd.toPay) > 5 ? ` <span title="Difference between Xero and the filed return">(Xero ${gst.gPrev.net > gst.prevIrd.toPay ? '+' : ''}${money0(gst.gPrev.net - gst.prevIrd.toPay)})</span>` : ''}</td></tr>` : ''}
              <tr><td class="note" style="font-weight:400">Due</td><td class="num note" style="font-weight:400">${shortDate(gst.curDue)}</td><td class="num note" style="font-weight:400">${shortDate(gst.prevDue)}${gst.prevPaid ? ` · paid ${money0(gst.prevPaid)}` : ''}</td></tr></tfoot>
          </table></div>
          ${gst.balance != null ? `<p class="note">The GST account in Xero shows ${money(Math.abs(gst.balance))} ${gst.balance >= 0 ? 'owing to IRD' : 'owed to you by IRD'} today. That should roughly equal the current period once earlier returns are paid; if it is much higher, an earlier return may still be unpaid or a payment not coded to GST.</p>` : ''}
          <p class="note">${s.gstBasis === 'invoice' ? 'Invoice basis: GST counts by invoice and bill date.' : 'Payments basis (as registered with IRD): GST counts when customers pay you and when you pay suppliers, from Xero payments and spend/receive money. Work not yet paid for is not included.'}</p>
          ${gst.history.length ? `<h3 style="margin:14px 0 6px">Filed with IRD <span class="note">(myIR at ${shortDate(TAX_IRD.asAt)})</span></h3>
          <div class="table-wrap"><table>
            <thead><tr><th>Period</th><th class="num">Sales incl GST</th><th class="num">GST to pay</th><th class="num">Penalty + interest</th><th>Paid</th></tr></thead>
            <tbody>${gst.history.map(h => `<tr><td>${periodText(h)}${h.amendment ? ' <span class="chip warn" title="myIR shows an amendment pending for this return">Amendment pending</span>' : ''}</td>
              <td class="num">${money(h.sales)}</td><td class="num">${money(h.toPay)}</td><td class="num">${h.pen + h.int ? money(h.pen + h.int) : '-'}</td>
              <td>${h.paid ? `<span class="chip ok">${shortDate(h.paidOn).replace(/ \d{4}$/, '')}</span>` : (h.end === gst.prev.end && gst.prevDone) ? '<span class="chip ok">Paid</span>' : '<span class="chip bad">Not paid</span>'}</td></tr>`).join('')}</tbody>
          </table></div>` : ''}
        </div>

        <div class="panel">
          <div class="panel-head"><h2>Company income tax</h2><span class="note">Year to 31 Mar ${inc.fyEndY} · 28%</span></div>
          <div class="table-wrap"><table>
            <tbody>
              <tr><td>Profit before tax, Apr to ${inc.lastDone ? C.MONTHS[C.parseISO(inc.lastDone + '-01').getUTCMonth()] : '-'} (Xero)</td><td class="num">${money(inc.actual)}</td><td class="num muted">Plan ${money0(inc.planToDate)}</td></tr>
              <tr><td>Plan for the rest of the year <div class="note">Includes the higher salary and Rachel's wages from November</div></td><td class="num">${money(inc.planRest)}</td><td></td></tr>
            </tbody>
            <tfoot>
              <tr><td>Projected taxable profit</td><td class="num">${money(inc.projected)}</td><td class="num muted">Plan ${money0(inc.planYear)}</td></tr>
              <tr><td>Company tax at 28%</td><td class="num">${money(inc.coTax)}</td><td></td></tr>
            </tfoot>
          </table></div>
          <div style="margin-top:14px">
            <div class="note">Profit against the provisional tax line (${money0(inc.threshold)} of profit = $5,000 of tax)</div>
            <div class="meter" title="Projected profit against the provisional tax threshold"><i style="width:${pct * 100}%;${inc.provisionalNext ? 'background:var(--bad)' : ''}"></i></div>
            <p class="note">${inc.headroom >= 0 ? `${money0(inc.headroom)} of headroom before Greenspace would have to pay provisional tax for the year to 31 Mar ${inc.fyEndY + 1}.` : `${money0(-inc.headroom)} over the line: provisional tax would apply for the year to 31 Mar ${inc.fyEndY + 1}.`}</p>
          </div>
          <ul class="story">
            <li>${inc.lyTaxable == null ? 'Last year\'s result could not be read from Xero.' : `Last year (to 31 Mar ${inc.fyEndY - 1}) Xero shows ${inc.lyTaxable < 0 ? 'a loss of ' + money0(-inc.lyTaxable) : 'a profit of ' + money0(inc.lyTaxable)}, so tax of ${money0(inc.lyTax)}. ${inc.provisionalNow ? 'That is over $5,000, so provisional tax applies this year.' : 'That is under $5,000, so there is no provisional tax this year.'}`}</li>
            <li>Terminal tax for this year is due ${shortDate(inc.termDate(inc.fyEndY))}${s.agent ? ' (with your tax agent\'s extension)' : ''}. Nothing is payable before then unless provisional tax applies.</li>
            ${inc.balance ? `<li>The Income Tax account in Xero shows ${money(Math.abs(inc.balance))} ${inc.balance > 0 ? 'owing to IRD' : 'owed back to the company'}.</li>` : ''}
            ${inc.rwt ? `<li>${money(inc.rwt)} of withholding tax paid (eg RWT on interest) is held in Xero and is credited against the company's tax.</li>` : ''}
          </ul>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>PAYE and KiwiSaver by month</h2><span class="note">${esc(TAX_PLAN.label)} · Stu on code ${esc(s.stuCode)}, Rachel on code ${esc(s.rachelCode)} · KiwiSaver 3.5% each side</span></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Pay month</th><th class="num">Stu gross</th><th class="num">Stu PAYE</th><th class="num">Rachel gross</th><th class="num">Rachel PAYE</th><th class="num">KiwiSaver<div class="note">employee + employer</div></th><th class="num">Total to IRD</th><th>Due</th><th>Source</th><th></th></tr></thead>
          <tbody>${paye.map(r => `<tr${r.total ? '' : ' class="muted-row"'}>
            <td>${C.monthLabel(r.mk)}</td>
            <td class="num">${r.stu ? money(r.stu) : '<span class="muted">-</span>'}</td><td class="num">${r.stuPaye ? money(r.stuPaye) : ''}</td>
            <td class="num">${r.rachel ? money(r.rachel) : '<span class="muted">-</span>'}</td><td class="num">${r.rPaye ? money(r.rPaye) : ''}</td>
            <td class="num">${r.ks ? money(r.ks * 2) : ''}</td>
            <td class="num"><b>${r.total ? money(r.total) : ''}</b></td>
            <td style="white-space:nowrap">${r.total ? shortDate(r.due) : ''}</td>
            <td class="note">${r.source === 'ird' ? `Filed with IRD${Math.abs(r.calc - r.total) > 1 ? ` <span title="Plan or Xero wages give ${money(r.calc)}">(plan ${money0(r.calc)})</span>` : ''}` : !r.total && r.source !== 'xero' ? '' : r.source === 'xero' ? `Xero wages ${money0(r.xw)}` : r.source === 'match' ? 'Xero, as planned' : r.done ? 'Plan (no Xero data)' : 'Plan'}</td>
            <td>${r.total ? (r.due < today && !r.paid ? '<span class="chip">Due date passed</span>' : whenChip(r.due, today, r.paid)) : ''}</td></tr>`).join('')}</tbody>
          <tfoot><tr><td>Year</td><td class="num">${money0(M.stuYear)}</td><td class="num">${money0(paye.reduce((a, r) => a + r.stuPaye, 0))}</td><td class="num">${money0(M.rachelYear)}</td><td class="num">${money0(paye.reduce((a, r) => a + r.rPaye, 0))}</td><td class="num">${money0(paye.reduce((a, r) => a + r.ks * 2, 0))}</td><td class="num">${money0(paye.reduce((a, r) => a + r.total, 0))}</td><td colspan="3"></td></tr></tfoot>
        </table></div>
        <ul class="story">
          <li>Expected back after 31 March, because monthly PAYE assumes the month's pay runs all year: about <b>${money0(M.stuRefund)}</b> for Stu and <b>${money0(M.rachelRefund)}</b> for Rachel${+s.rachelOther ? ` (allowing ${money0(+s.rachelOther)} of other income)` : ' (assuming no other income)'}.</li>
          ${s.rachelCode !== 'M' ? `<li>Rachel is on secondary code ${esc(s.rachelCode)}, so her PAYE is ${money(payeMonthly(2000, s.rachelCode))} on $2,000, against ${money(payeMonthly(2000, 'M'))} in the plan workbook (code M). The extra comes back in her year-end refund.</li>` : ''}
          ${X.bs ? `<li>Xero shows ${money(X.bs.paye + X.bs.deductions)} in PAYE Payable and Wages Deductions Payable today: what posted pay runs owe IRD but has not been paid yet.</li>` : ''}
          <li>Payments are due by the 20th of the month after payday. Xero Payroll files the employment information with IRD when each pay run is posted.</li>
          <li>Late payment penalties and interest charged this year, from myIR: PAYE ${money(Object.values(TAX_IRD.paye).reduce((a, f) => a + f.pen + f.int, 0))}, GST ${money(Object.values(TAX_IRD.gst).reduce((a, f) => a + f.pen + f.int, 0))}. Late payment penalties are not tax deductible; IRD interest is.</li>
        </ul>
      </div>

      ${M.pays.length ? `<div class="panel">
        <div class="panel-head"><h2>Recent payments to IRD</h2><span class="note">Spend and receive money to Inland Revenue, or coded to the GST, PAYE or income tax accounts</span></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Date</th><th>Reference</th><th>For</th><th class="num">Amount</th></tr></thead>
          <tbody>${M.pays.slice(0, 10).map(p => `<tr><td>${shortDate(p.date)}</td><td>${esc(p.reference || p.contact)}</td>
            <td>${Object.entries(p.kinds).map(([k, v]) => `${({ gst: 'GST', paye: 'PAYE', incomeTax: 'Income tax', other: 'Other' })[k]} ${money0(v)}`).join(' · ')}</td>
            <td class="num">${money(p.total)}${p.total < 0 ? ' <span class="note">refund</span>' : ''}</td></tr>`).join('')}</tbody>
        </table></div>
      </div>` : ''}

      ${taxSettingsHTML()}
      <p class="note">Updated from Xero at ${updated}. Estimates only: check against myIR and with your accountant before paying or filing.</p>`;
    wireTax(el);
  }

  function taxSettingsHTML() {
    const s = taxSettings();
    const opt = (v, cur, label) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${label}</option>`;
    return `<details class="panel"><summary><b>Tax settings</b> <span class="note">GST filing, tax agent and tax codes</span></summary>
      <div class="kpis kpis-quiet" style="margin-top:12px">
        <label class="field"><span class="label">GST returns</span><select data-tax="gstMonths">${opt(1, s.gstMonths, 'Monthly')}${opt(2, s.gstMonths, 'Two-monthly')}${opt(6, s.gstMonths, 'Six-monthly')}</select></label>
        <label class="field"><span class="label">Two-monthly periods end</span><select data-tax="gstCycle" ${+s.gstMonths !== 2 ? 'disabled' : ''}>${opt('odd', s.gstCycle, 'Jan, Mar, May, Jul, Sep, Nov')}${opt('even', s.gstCycle, 'Feb, Apr, Jun, Aug, Oct, Dec')}</select></label>
        <label class="field"><span class="label">GST basis</span><select data-tax="gstBasis">${opt('invoice', s.gstBasis, 'Invoice basis')}${opt('payments', s.gstBasis, 'Payments basis')}</select></label>
        <label class="field"><span class="label">Tax agent (extension of time)</span><select data-tax="agent">${opt(true, s.agent, 'Yes: returns 31 Mar, terminal tax 7 Apr')}${opt(false, s.agent, 'No: returns 7 Jul, terminal tax 7 Feb')}</select></label>
        <label class="field"><span class="label">Stu tax code</span><select data-tax="stuCode">${['M', 'SB', 'S', 'SH', 'ST', 'SA'].map(c => opt(c, s.stuCode, c)).join('')}</select></label>
        <label class="field"><span class="label">Rachel tax code</span><select data-tax="rachelCode">${['M', 'SB', 'S', 'SH', 'ST', 'SA'].map(c => opt(c, s.rachelCode, c)).join('')}</select></label>
        <label class="field"><span class="label">Rachel other income this year</span><input data-tax="rachelOther" type="number" step="100" min="0" value="${+s.rachelOther || 0}"></label>
      </div>
      <p class="note">Check your GST frequency and basis in myIR. These settings are saved with the app.</p></details>`;
  }
  function wireTax(el) {
    $('#tRefresh', el).onclick = () => { state.tax.data = null; state.tax.error = null; loadTax(); route(); };
    $$('[data-tax]', el).forEach(i => i.onchange = () => {
      const s = taxSettings(), k = i.dataset.tax;
      s[k] = k === 'agent' ? i.value === 'true' : k === 'gstMonths' || k === 'rachelOther' ? +i.value || 0 : i.value;
      saveSettings();
      const open = $('details.panel', el)?.open;
      if (k.startsWith('gst')) { state.tax.data = null; state.tax.error = null; loadTax(); }
      renderTax(el);
      const d = $('details.panel', el); if (d && open) d.open = true;
    });
  }


  // ======================================================================
  // TIMESHEET (enter and edit time)
  // ======================================================================
  function clientsList() { return [...new Set(state.config.projects.map(p => p.client))].sort((a, b) => a.localeCompare(b)); }
  function projectsFor(client) { return state.config.projects.filter(p => p.client === client).map(p => p.project); }

  function entryFormHTML(e, isNew) {
    const clients = clientsList();
    const client = e.client || clients[0] || '';
    const projects = projectsFor(client);
    const hours = Math.max(0, Math.round((C.toMin(e.end) - C.toMin(e.time)) / 15) / 4);
    return `<form class="entry-form" id="entryForm" data-id="${esc(e.id || '')}" autocomplete="off">
      <div class="ef-grid">
        <label class="field"><span>Start</span><input type="time" step="900" id="fStart" value="${esc(e.time)}" required></label>
        <label class="field"><span>End</span><input type="time" step="900" id="fEnd" value="${esc(e.end)}" required></label>
        <div class="field"><span>Hours</span><output id="fHours" class="ef-hours">${hrs(hours)}</output></div>
        <label class="field"><span>Client</span><select id="fClient">${clients.map(c => `<option ${c === client ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></label>
        <label class="field"><span>Project</span><select id="fProject">${projects.map(p => `<option ${p === e.project ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></label>
        <label class="field ef-wide"><span>Activity</span><input type="text" id="fActivity" value="${esc(e.activity)}" placeholder="What you did, e.g. Site visit Puhoi; call Scott"></label>
        <label class="field"><span>Km</span><input type="number" min="0" step="1" id="fKms" value="${e.kms || ''}" placeholder="0"></label>
        <label class="field ef-wide"><span>Notes (not on invoices)</span><input type="text" id="fNotes" value="${esc(e.notes)}"></label>
      </div>
      <div class="add-lines">
        <button class="btn" type="submit">${isNew ? 'Add entry' : 'Save changes'}</button>
        <button class="btn btn-quiet" type="button" id="fCancel">Cancel</button>
        <span class="note" id="fRate"></span>
      </div>
    </form>`;
  }

  function renderTimesheet(el) {
    const d = state.data;
    const date = state.tsDate || todayISO();
    const mk = C.monthKey(date);
    const entries = d.rows.filter(r => r.date === date).sort((a, b) => (a.time || '').localeCompare(b.time || ''));
    const work = entries.filter(r => r.client);
    const dayRev = work.reduce((a, b) => a + b.amount, 0);
    const dayHrs = work.reduce((a, b) => a + b.hours, 0);
    const perDay = dayTargetFor(date);
    const isWeekend = C.weekday(date) % 6 === 0;
    const cats = {}; work.forEach(b => { cats[b.category] = (cats[b.category] || 0) + b.hours; });
    const kmRows = entries.filter(r => r.kms);
    const kms = kmRows.reduce((a, r) => a + r.kms, 0), kmAmt = kmRows.reduce((a, r) => a + r.kmAmt, 0);

    const wd = C.weekday(date); const mon = C.addDays(date, -((wd + 6) % 7));
    const week = Array.from({ length: 7 }, (_, i) => C.addDays(mon, i)).map(x => ({ date: x, hours: d.rows.filter(r => r.date === x && r.client).reduce((a, r) => a + r.hours, 0) }));
    const maxH = Math.max(10, ...week.map(w => w.hours));

    // new-entry defaults: continue from the last entry
    const lastE = entries[entries.length - 1];
    const recent = d.rows.length ? d.rows[d.rows.length - 1] : null;
    const startT = lastE ? lastE.end : '08:00';
    const newE = { time: startT, end: C.timeAdd(startT, 60), client: (lastE || recent || {}).client || 'AC', project: (lastE || recent || {}).project || 'SF', activity: '', kms: 0, notes: '' };

    let tl = '';
    entries.forEach((b, i) => {
      if (i && entries[i - 1].end < b.time) tl += `<div class="gap">Break ${entries[i - 1].end} to ${b.time}</div>`;
      if (state.editing === b.id) { tl += entryFormHTML(b, false); return; }
      tl += `<div class="block" style="--c:${CAT_COLORS[b.category] || 'var(--accent)'}">
        <div class="t">${esc(b.time)} - ${esc(b.end)}</div>
        <div><div class="who">${esc(b.client)} <span class="muted" style="font-weight:400">· ${esc(b.project)}</span></div>
          <div class="act">${esc(b.activity) || '<span class="muted">No activity noted</span>'}${b.notes ? ` · <em>${esc(b.notes)}</em>` : ''}${b.kms ? ` · ${b.kms} km` : ''}</div></div>
        <div class="amt"><div><strong>${hrs(b.hours)} h</strong></div><div class="muted">${b.amount ? money(b.amount) : 'non-billable'}</div>
          <div class="row-actions"><button class="btn btn-small btn-quiet" data-edit="${esc(b.id)}">Edit</button><button class="btn btn-small btn-danger" data-delete="${esc(b.id)}" aria-label="Delete entry">Delete</button></div></div>
      </div>`;
    });
    const adding = state.editing === 'new';

    const tm = state.tsMonth || mk;
    const monthRows = d.rows.filter(r => C.monthKey(r.date) === tm);
    const byDate = new Map();
    for (const r of monthRows) {
      if (!byDate.has(r.date)) byDate.set(r.date, { date: r.date, hours: 0, amount: 0, kms: 0, clients: new Map() });
      const x = byDate.get(r.date);
      if (r.client) { x.hours += r.hours; x.amount += r.amount; x.clients.set(r.client, (x.clients.get(r.client) || 0) + r.hours); }
      x.kms += r.kms || 0;
    }
    const days = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
    const months = allMonths();

    el.innerHTML = `
      <div class="view-head">
        <div class="daynav">
          <button class="btn btn-quiet btn-small" id="tPrev" aria-label="Previous day">&larr;</button>
          <div><div class="label">Timesheet</div><h1>${C.fmtDateLong(date)}</h1></div>
          <button class="btn btn-quiet btn-small" id="tNext" aria-label="Next day">&rarr;</button>
        </div>
        <div class="controls">
          <input type="date" id="tDate" value="${date}" aria-label="Go to date">
          <button class="btn btn-ghost btn-small" id="tToday">Today</button>
        </div>
      </div>

      <div class="week" role="group" aria-label="This week">${week.map(w => `
        <button data-date="${w.date}" ${w.date === date ? 'aria-current="date"' : ''}>
          <span class="wd">${C.DAYS[C.weekday(w.date)]} ${+w.date.slice(8)}</span>
          <span class="hrs">${w.hours ? hrs(w.hours) + ' h' : '<span class="muted">-</span>'}</span>
          <span class="wbar"><i style="width:${Math.min(100, w.hours / maxH * 100)}%"></i></span>
        </button>`).join('')}</div>

      <div class="day-summary">
        <div class="kpi lead"><span class="label">$ for the day</span><span class="value">${money0(dayRev)}</span>
          <span class="sub">${perDay ? `Target ${money0(perDay)} · ${dayRev >= perDay ? '<span style="color:var(--good)">on target</span>' : `<span style="color:var(--bad)">${money0(dayRev - perDay)}</span>`}` : (isWeekend ? 'Weekend, no target' : 'No target planned for this day')}</span></div>
        <div class="kpi"><span class="label">Hours</span><span class="value">${hrs(dayHrs)}</span>
          <span class="sub">${Object.entries(cats).map(([c, h]) => `<span class="cat-dot" style="background:${CAT_COLORS[c]}"></span>${c} ${hrs(h)}`).join(' &nbsp; ') || 'No time recorded'}</span></div>
        <div class="kpi"><span class="label">Vehicle</span><span class="value">${kms ? kms.toLocaleString() + ' km' : '-'}</span>
          <span class="sub">${kms ? money(kmAmt) + ' mileage · ' + kmRows.map(r => esc(r.client + ' ' + r.project)).join(', ') : 'No mileage recorded'}</span></div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Day</h2>${adding ? '' : '<button class="btn" id="addEntry">+ Add time</button>'}</div>
        <div class="timeline">${tl || (adding ? '' : `<p class="muted">Nothing recorded for ${C.fmtDateLong(date)} yet. Use <strong>Add time</strong> to start.</p>`)}
          ${adding ? entryFormHTML(newE, true) : ''}</div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Days in ${C.monthLabel(tm)}</h2>
          <select id="tMonth" aria-label="Month">${months.map(m => `<option value="${m}" ${m === tm ? 'selected' : ''}>${C.monthLabel(m)}</option>`).join('')}</select></div>
        <div class="table-wrap"><table>
          <thead><tr><th>Date</th><th class="num">Hours</th><th class="num">$</th><th class="num">vs target</th><th>Clients</th><th class="num">Km</th></tr></thead>
          <tbody>${days.map(x => {
            const tgt = dayTargetFor(x.date);
            const v = x.amount - tgt;
            return `<tr class="clickable" data-date="${x.date}" tabindex="0">
              <td>${C.fmtDateLong(x.date)}</td><td class="num">${hrs(x.hours)}</td><td class="num">${money(x.amount)}</td>
              <td class="num" style="color:${v >= 0 ? 'var(--good)' : 'var(--bad)'}">${tgt || x.amount ? (v >= 0 ? '+' : '') + money0(v) : ''}</td>
              <td>${[...x.clients.entries()].sort((a, b) => b[1] - a[1]).map(([c, h]) => `${esc(c)} <span class="muted">${hrs(h)}</span>`).join(', ')}</td>
              <td class="num">${x.kms || ''}</td></tr>`;
          }).join('') || '<tr><td colspan="6" class="muted">No entries.</td></tr>'}</tbody>
          <tfoot><tr><td>Total</td><td class="num">${hrs(days.reduce((a, x) => a + x.hours, 0))}</td><td class="num">${money(days.reduce((a, x) => a + x.amount, 0))}</td>${(() => {
            const ms = C.monthStats(d, tm, todayISO()), isPast = C.monthEnd(tm) < todayISO();
            const tgt = isPast ? ms.target : ms.targetToDate, v = ms.revenue - tgt;
            if (!tgt) return '<td></td>';
            return `<td class="num" style="color:${v >= 0 ? 'var(--good)' : 'var(--bad)'}" title="${isPast ? 'Month' : 'Month to date'}: ${money0(ms.revenue)} against a target of ${money0(tgt)}">${v >= 0 ? '+' : ''}${money0(v)}<div class="muted" style="font-size:.72rem;font-weight:400">${isPast ? 'month' : 'to date'}</div></td>`;
          })()}<td></td><td class="num">${days.reduce((a, x) => a + x.kms, 0) || ''}</td></tr></tfoot>
        </table></div>
      </div>`;

    const rerender = () => renderTimesheet(el);
    const setDate = x => { if (!x) return; state.tsDate = x; state.tsMonth = null; state.editing = null; rerender(); };
    $('#tPrev').onclick = () => setDate(C.addDays(date, -1));
    $('#tNext').onclick = () => setDate(C.addDays(date, 1));
    $('#tToday').onclick = () => setDate(todayISO());
    $('#tDate').onchange = e => setDate(e.target.value);
    $('#tMonth').onchange = e => { state.tsMonth = e.target.value; rerender(); };
    $$('.week button', el).forEach(b => b.onclick = () => setDate(b.dataset.date));
    $$('tr[data-date]', el).forEach(tr => { tr.onclick = () => { setDate(tr.dataset.date); window.scrollTo({ top: 0 }); }; tr.onkeydown = e => { if (e.key === 'Enter') tr.click(); }; });
    $('#addEntry')?.addEventListener('click', () => { state.editing = 'new'; rerender(); $('#fActivity')?.focus(); });
    $$('[data-edit]', el).forEach(b => b.onclick = () => { state.editing = b.dataset.edit; rerender(); $('#fActivity')?.focus(); });
    $$('[data-delete]', el).forEach(b => b.onclick = () => askDelete(b, date, rerender));
    wireEntryForm(el, date, rerender);
  }

  // Inline confirm (the page cannot use confirm dialogs)
  function askDelete(btn, date, rerender) {
    if (btn.dataset.armed) {
      const id = btn.dataset.delete;
      state.data.rows = state.data.rows.filter(r => r.id !== id);
      saveDay(date); rerender(); toast('Entry deleted');
      return;
    }
    btn.dataset.armed = '1'; btn.textContent = 'Confirm delete';
    setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = 'Delete'; } }, 4000);
  }

  function saveDay(date) {
    const dayEntries = state.data.rows.filter(r => r.date === date);
    return track(db.saveDay(date, dayEntries));
  }

  function wireEntryForm(el, date, rerender) {
    const f = $('#entryForm', el); if (!f) return;
    const id = f.dataset.id;
    const prev = id ? state.data.rows.find(r => r.id === id) : null;
    const showRate = () => {
      const c = $('#fClient').value, p = $('#fProject').value;
      const rate = prev && prev.client === c && prev.project === p ? prev.rate : C.rateFor(state.config, c, p);
      const mins = C.toMin($('#fEnd').value) - C.toMin($('#fStart').value);
      const h = Math.max(0, Math.round(mins / 15) / 4);
      $('#fHours').textContent = hrs(h);
      $('#fRate').textContent = rate ? `${money(rate)}/h · ${money(h * rate)}` : 'Non-billable';
    };
    $('#fClient').onchange = () => {
      const ps = projectsFor($('#fClient').value);
      $('#fProject').innerHTML = ps.map(p => `<option>${esc(p)}</option>`).join('');
      showRate();
    };
    $('#fProject').onchange = showRate;
    $('#fStart').onchange = () => { if (C.toMin($('#fEnd').value) <= C.toMin($('#fStart').value)) $('#fEnd').value = C.timeAdd($('#fStart').value, 60); showRate(); };
    $('#fEnd').onchange = showRate;
    $('#fCancel').onclick = () => { state.editing = null; rerender(); };
    showRate();
    f.onsubmit = e => {
      e.preventDefault();
      const vals = { date, time: $('#fStart').value, end: $('#fEnd').value, client: $('#fClient').value, project: $('#fProject').value, activity: $('#fActivity').value, kms: $('#fKms').value, notes: $('#fNotes').value };
      if (!vals.time || !vals.end || C.toMin(vals.end) <= C.toMin(vals.time)) { toast('End time must be after the start time.'); return; }
      if (!vals.client || !vals.project) { toast('Choose a client and project. Add new ones on the Setup page.'); return; }
      const entry = landKm(C.makeEntry(vals, state.config, prev));
      if (prev) state.data.rows = state.data.rows.map(r => r.id === prev.id ? entry : r);
      else state.data.rows.push(entry);
      state.data.rows.sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      state.editing = prev ? null : 'new';
      saveDay(date); rerender();
      if (!prev) $('#fActivity')?.focus();
      toast(prev ? 'Entry updated' : `Added ${hrs(entry.hours)} h ${entry.client} ${entry.project}`);
    };
  }

  // ======================================================================
  // INVOICING
  // ======================================================================
  function billableClients(start, end) {
    const m = new Map();
    for (const x of (state.config.materials || [])) if (!x.invoice && x.date >= C.monthStart(C.monthKey(start)) && x.date <= end) m.set(x.client, (m.get(x.client) || 0) + C.matCalc(x).total);
    for (const r of state.data.rows) if (r.date >= start && r.date <= end && isBillable(r.client) && (r.amount || r.kms)) m.set(r.client, (m.get(r.client) || 0) + r.amount + r.kmAmt);
    for (const o of (state.config.otherItems || [])) if (!o.invoice && o.date >= start && o.date <= end) m.set(o.client, (m.get(o.client) || 0) + otherAmt(o));
    return [...m.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
  }

  // Default project selection = the billing group (same contact + reference) of the client's biggest project in the period.
  function defaultProjects(client, start, end) {
    const m = new Map();
    for (const r of state.data.rows) if (r.client === client && r.date >= start && r.date <= end) m.set(r.project, (m.get(r.project) || 0) + r.amount + r.kmAmt);
    const list = [...m.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]);
    if (list.length < 2) return [];
    const key = p => { const b = billingFor(client, p); return (b.contact || client) + '|' + refFor(client, p); };
    const k0 = key(list[0]);
    const group = list.filter(p => key(p) === k0);
    return group.length === list.length ? [] : group;
  }
  // ----- sports field allocation (stored per client|project|date) -----
  const allocKey = d => state.inv.client + '|' + d.project + '|' + d.date;
  function allocFor(d) {
    const st = (state.settings.alloc || {})[allocKey(d)];
    return st ? st : C.suggestAlloc(d);
  }
  function setAlloc(d, field, value) {
    state.settings.alloc = state.settings.alloc || {};
    const cur = Object.assign({}, allocFor(d)); delete cur.suggested;
    cur[field] = value;
    state.settings.alloc[allocKey(d)] = cur;
    saveSettings();
  }
  const tripKey = d => state.inv.client + '|' + d.project + '|' + d.date;
  function tripFor(d) { const t = (state.settings.trips || {})[tripKey(d)]; return t !== undefined ? t : d.kmNotes.join('; '); }
  // ----- landscaping materials on invoices -----
  // Sites (projects) this invoice covers, for materials tagged to a site: the ticked projects,
  // else every project with time or km in the period; null = no work in the period, so every site.
  function invSites() {
    const inv = state.inv;
    if (inv.projects && inv.projects.length) return inv.projects;
    const ps = [...new Set((inv.days || []).filter(d => d.hours || d.kms).map(d => d.project))];
    return ps.length ? ps : null;
  }
  function invMats() {
    const inv = state.inv; if (!inv || !inv.land) return [];
    const num = (inv.meta && inv.meta.number) || '';
    const sites = invSites();
    return (state.config.materials || []).filter(m => m.client === inv.client && m.date >= C.monthStart(C.monthKey(inv.start)) && m.date <= inv.end && (!m.invoice || m.invoice === num)
      && (!m.project || !sites || sites.includes(m.project)))
      .sort((a, b) => (a.date + a.item).localeCompare(b.date + b.item));
  }
  function includedMats() { const off = state.inv.matOff || {}; return invMats().filter(m => !off[m.id]); }
  const matSum = list => C.round2(list.reduce((a, m) => a + C.matCalc(m).total, 0));
  // Materials go on the invoice line by line: one line per included item, at the top.
  // A description edited on the draft invoice is kept; otherwise it follows the item.
  function syncMatLines() {
    const inv = state.inv; if (!inv || !inv.lines) return;
    const inc = inv.land ? includedMats() : [];
    const old = new Map(inv.lines.filter(l => l.kind === 'mat' && l.itemId).map(l => [l.itemId, l]));
    let nid = Math.max(0, ...inv.lines.map(l => l.id)) + 1;
    const first = inv.lines.findIndex(l => l.kind === 'mat');
    inv.lines = inv.lines.filter(l => l.kind !== 'mat');
    if (!inc.length) return;
    const ml = inc.map(m => { const l = old.get(m.id) || { id: nid++, kind: 'mat', itemId: m.id, project: m.project || '', auto: true }; if (l.auto !== false) l.description = C.matLine(m).description; return l; });
    inv.lines.splice(first >= 0 ? Math.min(first, inv.lines.length) : 0, 0, ...ml);
  }
  function ensureMatLine() { syncMatLines(); }
  // Reference for a project: its own billing set-up, else (landscaping site under a client-wide set-up) the site name
  function refFor(client, p) {
    const own = state.settings.projects[client + '|' + p], b = billingFor(client, p);
    if (!own && b.schedule === 'land' && p && p !== 'Landscaping' && p !== '*') return p;
    return b.reference || '';
  }
  // ----- Other: non-labour project items (lab tests, hire, printing ...), stored in config.otherItems -----
  // { id, client, project, date, description, qty, unit, invoice }
  const otherAmt = o => C.round2((+o.qty || 0) * (+o.unit || 0));
  const findOther = id => (state.config.otherItems || []).find(o => o.id === id);
  function invOthers() {
    const inv = state.inv; if (!inv || !inv.client) return [];
    const num = (inv.meta && inv.meta.number) || '';
    return (state.config.otherItems || []).filter(o => o.client === inv.client && o.date >= inv.start && o.date <= inv.end && (!inv.projects.length || inv.projects.includes(o.project)) && (!o.invoice || o.invoice === num))
      .sort((a, b) => (a.date + a.id).localeCompare(b.date + b.id));
  }
  function includedOthers() { const off = (state.inv && state.inv.otherOff) || {}; return invOthers().filter(o => !off[o.id]); }
  // Keep the invoice's "Other" heading and one line per included item in step with the schedule
  function syncOtherLines() {
    const inv = state.inv; if (!inv.lines) return;
    const inc = includedOthers();
    const old = new Map(inv.lines.filter(l => l.kind === 'other').map(l => [l.itemId, l]));
    let nid = Math.max(0, ...inv.lines.map(l => l.id)) + 1;
    inv.lines = inv.lines.filter(l => l.kind !== 'other' && !(l.otherHead && !inc.length));
    if (!inc.length) return;
    let hi = inv.lines.findIndex(l => l.otherHead);
    if (hi < 0 && !inv.otherHeadOff) { inv.lines.push({ id: nid++, kind: 'heading', otherHead: true, project: '', description: 'Other' }); hi = inv.lines.length - 1; }
    const ol = inc.map(o => { const l = old.get(o.id) || { id: nid++, kind: 'other', itemId: o.id }; l.project = o.project; l.description = o.description; return l; });
    inv.lines.splice(hi >= 0 ? hi + 1 : inv.lines.length, 0, ...ol);
  }
  function setOther(id, field, value) {
    const o = findOther(id); if (!o) return;
    if (field === 'qty' || field === 'unit') { const v = parseFloat(value); o[field] = isFinite(v) ? v : 0; }
    else if (field === 'date') {
      if (!value) return;
      o.date = value;
      if (value < state.inv.start || value > state.inv.end) toast('Date is outside this invoice period, so the item has moved off this invoice. It will show on the invoice for that period.', 6000);
    } else o[field] = String(value).trim();
    saveSettings();
  }
  function otherTableHTML(projChoices) {
    const list = invOthers(), off = state.inv.otherOff || {};
    const inc = list.filter(o => !off[o.id]);
    const addBtn = `<button class="btn btn-small btn-quiet no-print" id="addOther" type="button">+ Add other item</button>`;
    const intro = `<p class="note no-print">Project costs that are not labour, e.g. lab testing, equipment hire, printing, sub-consultants. They go on the invoice under an <strong>Other</strong> heading.</p>`;
    if (!list.length) return `<div class="doc-section no-print"><div class="panel-head" style="margin-bottom:4px"><h3 style="margin:0">Other</h3>${addBtn}</div>${intro}</div>`;
    const showProj = projChoices.length > 1 || new Set(list.map(o => o.project)).size > 1;
    const projs = o => [...new Set([...projChoices, o.project])].filter(Boolean);
    const inp = (o, f, type, extra = '') => `<input type="${type}" class="other-in no-print" data-o="${esc(o.id)}" data-of="${f}" value="${esc(o[f] ?? '')}" ${extra} aria-label="${f}">`;
    return `<div class="doc-section"><div class="panel-head" style="margin-bottom:4px"><h3 style="margin:0">Other</h3>${addBtn}</div><div class="table-wrap"><table class="other-table">
      <thead><tr><th class="no-print"></th><th>Date</th>${showProj ? '<th>Project</th>' : ''}<th>Description</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th><th class="no-print"></th></tr></thead>
      <tbody>${list.map(o => { const isOff = !!off[o.id]; return `<tr class="${isOff ? 'mat-off no-print' : ''}">
        <td class="no-print"><input type="checkbox" data-ooff="${esc(o.id)}" ${isOff ? '' : 'checked'} aria-label="Include on this invoice"></td>
        <td style="white-space:nowrap">${inp(o, 'date', 'date', `min="${state.inv.start}" max="${state.inv.end}"`)}<span class="print-only">${C.fmtDateNZ(o.date)}</span></td>
        ${showProj ? `<td><select class="other-in no-print" data-o="${esc(o.id)}" data-of="project" aria-label="Project">${projs(o).map(p => `<option ${p === o.project ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select><span class="print-only">${esc(o.project)}</span></td>` : ''}
        <td>${inp(o, 'description', 'text', 'placeholder="e.g. Soil lab analysis - 6 samples" style="width:100%"')}<span class="print-only">${esc(o.description) || '-'}</span></td>
        <td class="num">${inp(o, 'qty', 'number', 'step="0.01" style="width:5.5em"')}<span class="print-only">${hrs(o.qty)}</span></td>
        <td class="num">${inp(o, 'unit', 'number', 'step="0.01" style="width:7em"')}<span class="print-only">${money(+o.unit || 0)}</span></td>
        <td class="num">${money(otherAmt(o))}</td>
        <td class="no-print"><button class="btn btn-small btn-danger" type="button" data-odel="${esc(o.id)}" aria-label="Delete item">&times;</button></td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td class="no-print"></td><td colspan="${showProj ? 4 : 3}">Total other</td><td></td><td class="num">${money(inc.reduce((a, o) => a + otherAmt(o), 0))}</td><td class="no-print"></td></tr></tfoot>
    </table></div><p class="note no-print">Untick an item to hold it for a later invoice. Delete removes it for good.</p></div>`;
  }
  function firstProjectFor(client, start, end) {
    const m = new Map();
    for (const r of state.data.rows) if (r.client === client && r.date >= start && r.date <= end) m.set(r.project, (m.get(r.project) || 0) + r.amount + r.kmAmt + 0.001);
    return [...m.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || '*';
  }
  // ----- per-day edits on the schedule (activities wording, Total Hours) -----
  const dayEditKey = d => state.inv.client + '|' + d.project + '|' + d.date;
  function loadDays() {
    const inv = state.inv, ed = state.settings.dayEdits || {};
    inv.days = C.invoiceDays(state.data.rows, inv).map(d => {
      d.hoursRaw = d.hours; d.activityRaw = d.activityText;
      const e = ed[dayEditKey(d)];
      if (e && e.act) { d.activityText = e.act; d.activities = e.act.split(/;\s*/).map(x => x.trim()).filter(Boolean); }
      if (e && !inv.sf && e.adj !== undefined && e.adj !== null && e.adj !== '') { d.hours = +e.adj; d.amount = C.round2(d.hours * d.rate); }
      return d;
    });
  }
  function setDayEdit(d, field, value) {
    state.settings.dayEdits = state.settings.dayEdits || {};
    const k = dayEditKey(d), cur = Object.assign({}, state.settings.dayEdits[k]);
    if (value === '' || value === null || value === undefined) delete cur[field]; else cur[field] = value;
    if (Object.keys(cur).length) state.settings.dayEdits[k] = cur; else delete state.settings.dayEdits[k];
    saveSettings();
  }
  function computeInv() {
    const inv = state.inv;
    if (!inv.sf) inv.lines.forEach(l => {
      if (l.kind === 'heading' && l.auto) {
        const acts = C.uniqueJoin(inv.days.filter(d => d.hours && (!l.project || d.project === l.project)).flatMap(d => d.activities), 600);
        l.description = l.header ? (acts ? `${l.header} - ${acts}` : l.header) : acts || l.project;
      }
    });
    if (inv.sf) {
      const desc = C.sfDescriptions(inv.days, allocFor);
      inv.lines.forEach(l => { if (l.kind === 'alloc' && l.auto) l.description = desc[l.cat]; });
    }
    if (inv.land) inv.lines.forEach(l => {
      if (!l.lump || !l.auto) return;
      if (l.kind === 'time') { const own = inv.lines.filter(t => t.kind === 'time').length > 1 ? inv.days.filter(d => d.hours && (inv.assign[d.key] === l.id || (!inv.assign[d.key] && d.project === l.project))) : inv.days; l.description = C.landLabourText(own); }
      if (l.kind === 'vehicle') l.description = C.landVehicleText(inv.days);
    });
    syncMatLines();
    syncOtherLines();
    const mats = inv.land ? includedMats() : [];
    return C.computeLines(inv.lines, inv.days, inv.assign, allocFor, { matTotal: matSum(mats), mats: Object.fromEntries(mats.map(m => [m.id, m])), others: Object.fromEntries(includedOthers().map(o => [o.id, o])) });
  }

  // Name shown for a project on schedules: its invoice heading from Setup (without {month}), else the timesheet code
  function projectLabel(p) {
    const b = state.inv ? billingFor(state.inv.client, p) : null;
    const h = b && b.header ? b.header.replace(/\s*\{month\}/g, '').trim() : '';
    return h || p;
  }
  // Key for remembering header edits on one invoice (client + projects + period)
  function invKey(inv) {
    const projs = inv.projects && inv.projects.length ? inv.projects.slice().sort() : [...new Set((inv.days || []).filter(d => d.hours || d.kms).map(d => d.project))].sort();
    return [inv.client, projs.join('+'), inv.start, inv.end].join('|');
  }
  // Sports fields / Landscaping / Standard, from the billing set-up of the first ticked project
  function setScheduleType(inv) {
    const first = (inv.projects && inv.projects[0]) || firstProjectFor(inv.client, inv.start, inv.end);
    const bs = billingFor(inv.client, first).schedule;
    inv.sf = bs === 'sf';
    inv.land = bs === 'land' || (!inv.sf && (first === 'Landscaping' || (first === '*' && (state.config.materials || []).some(m => m.client === inv.client))));
  }
  // Keep the open invoice when data or settings change: rebuild its lines on the next render
  function refreshInv() { if (state.inv) state.inv.stale = true; }
  // Remember the open invoice (also across reloads) so the page does not fall back to the first client
  const INV_KEY = 'gs-open-invoice';
  function rememberInv(inv) {
    try { localStorage.setItem(INV_KEY, JSON.stringify({ client: inv.client, projects: inv.projects, start: inv.start, end: inv.end, sf: !!inv.sf, land: !!inv.land, matOff: inv.matOff || {}, otherOff: inv.otherOff || {} })); } catch { /* storage blocked */ }
  }
  function restoreInv() {
    let sv; try { sv = JSON.parse(localStorage.getItem(INV_KEY) || 'null'); } catch { sv = null; }
    if (!sv || !sv.client || !sv.start || !sv.end) return false;
    const known = billableClients(sv.start, sv.end).includes(sv.client) || (state.config.materials || []).some(m => m.client === sv.client);
    if (!known) return false;
    startInvoice(sv.client, sv.projects || [], sv.start, sv.end);
    const inv = state.inv;
    inv.sf = !!sv.sf; inv.land = !!sv.land && !inv.sf; inv.matOff = sv.matOff || {}; inv.otherOff = sv.otherOff || {};
    rebuildInvoice(false);
    return true;
  }
  function startInvoice(client, projects, start, end) {
    if (!projects || !projects.length) projects = client ? defaultProjects(client, start, end) : [];
    state.inv = { client, projects: projects || [], start, end, assign: {}, lines: null, meta: null };
    setScheduleType(state.inv);
    state.inv.matOff = {}; state.inv.otherOff = {};
    rebuildInvoice(true);
  }

  function rebuildInvoice(resetMeta) {
    const inv = state.inv;
    loadDays();
    const monthTxt = (() => { const [y, m] = inv.end.split('-').map(Number); return `${C.MONTHS[m - 1]} ${y}`; })();
    const bill = p => { const b = billingFor(inv.client, p); return { ...b, header: (b.header || '').replace('{month}', monthTxt) }; };
    const firstProj = inv.days.find(x => x.hours)?.project || '*';
    inv.lines = inv.land ? C.landLines(inv.days, includedMats()) : inv.sf ? C.sfLines(inv.days, allocFor, bill(firstProj).header) : C.defaultLines(inv.days, bill, { consultant: state.settings.consultant });
    inv.assign = {}; inv.otherHeadOff = false;
    if (resetMeta || !inv.meta) {
      const projs = [...new Set(inv.days.map(x => x.project))];
      const b = bill(projs[0] || '*');
      const refs = [...new Set(projs.map(p => refFor(inv.client, p)).filter(Boolean))];
      const contactName = b.contact || inv.client;
      inv.meta = {
        contactName, contactId: state.settings.contacts[contactName] || '',
        number: state.settings.nextInvoiceNumber || '', reference: refs[0] || '',
        date: inv.end, due: C.dueDateFor(inv.end, b.due)
      };
      inv.dueRule = b.due;
      const saved = (state.settings.invMeta || {})[invKey(inv)];
      if (saved) Object.assign(inv.meta, saved);
      // an invoice already sent to Xero keeps its real Xero number
      inv.numberSource = saved && saved.xeroNumber ? 'saved' : 'suggested';
      if (saved && saved.xeroNumber) inv.meta.number = saved.xeroNumber;
    }
    // mileage switched off for this invoice (saved with its header): no vehicle line, nothing on the schedule or PDF
    if (inv.meta.noVeh) inv.lines = inv.lines.filter(l => l.kind !== 'vehicle');
    inv.result = null;
  }
  // Leave mileage off (or put it back on) the open invoice; remembered per invoice
  function setNoVehicle(off) {
    const inv = state.inv;
    if (off) inv.meta.noVeh = true; else delete inv.meta.noVeh;
    state.settings.invMeta = state.settings.invMeta || {};
    const keep = Object.assign({}, state.settings.invMeta[invKey(inv)]);
    if (off) keep.noVeh = true; else delete keep.noVeh;
    if (Object.keys(keep).length) state.settings.invMeta[invKey(inv)] = keep; else delete state.settings.invMeta[invKey(inv)];
    saveSettings();
    if (off) inv.lines = inv.lines.filter(l => l.kind !== 'vehicle'); else rebuildInvoice(false);
  }


  // Landscaping: materials table on the schedule (sell prices only; cost and margin stay private)
  function matTableHTML() {
    const list = invMats(), off = state.inv.matOff || {};
    if (!list.length) return `<div class="doc-section no-print"><h3>Materials</h3><p class="muted">No uninvoiced materials for ${esc(state.inv.client)} dated ${C.fmtDateNZ(state.inv.start)} to ${C.fmtDateNZ(state.inv.end)}. Add them on the <a href="#landscaping">Landscaping</a> page.</p></div>`;
    const inc = list.filter(m => !off[m.id]);
    return `<div class="doc-section"><h3>Materials</h3><div class="table-wrap"><table>
      <thead><tr><th class="no-print"></th><th>Item</th><th>Unit</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead>
      <tbody>${list.map(m => { const c = C.matCalc(m), isOff = !!off[m.id]; return `<tr class="${isOff ? 'mat-off no-print' : ''}">
        <td class="no-print"><input type="checkbox" data-matoff="${esc(m.id)}" ${isOff ? '' : 'checked'} aria-label="Include ${esc(m.item)}"></td>
        <td>${esc(m.item)}</td><td>${esc(m.unit)}</td>
        <td class="num">${hrs(m.qty)}</td><td class="num">${money(c.unitPrice)}</td><td class="num">${money(c.total)}</td></tr>`; }).join('')}</tbody>
      <tfoot><tr><td class="no-print"></td><td colspan="4">Total materials</td><td class="num">${money(matSum(inc))}</td></tr></tfoot>
    </table></div><p class="note no-print">Untick anything that should wait for a later invoice. Unticked items are left off the PDF and the invoice.</p></div>`;
  }

  // Landscaping: labour or vehicle as single lines (quantity 1 at the total cost)
  function landLumpHTML(title, lines) {
    lines = lines.filter(l => l.amount);
    if (!lines.length) return '';
    return `<h3 style="margin-bottom:8px">${title}</h3><div class="table-wrap"><table>
      <thead><tr><th>Description</th><th class="num">Qty</th><th class="num">Unit price</th><th class="num">Amount</th></tr></thead>
      <tbody>${lines.map(l => `<tr><td>${esc(l.description)}</td><td class="num">${hrs(l.quantity)}</td><td class="num">${money(l.unitAmount)}</td><td class="num">${money(l.amount)}</td></tr>`).join('')}</tbody>
      ${lines.length > 1 ? `<tfoot><tr><td colspan="3">Total ${title.toLowerCase()}</td><td class="num">${money(lines.reduce((a, l) => a + l.amount, 0))}</td></tr></tfoot>` : ''}
    </table></div>`;
  }

  // Editable activities cell (screen: text box; PDF/print: plain text)
  function actCell(d) {
    const edited = d.activityText !== d.activityRaw;
    return `<td class="act-cell"><textarea class="act-in no-print${edited ? ' edited' : ''}" rows="${Math.min(4, Math.max(1, Math.ceil((d.activityText || '').length / 48)))}" data-act="${esc(d.key)}" aria-label="Activities ${C.fmtDateNZ(d.date)}" title="${edited ? 'Edited. Clear the box to go back to the timesheet wording.' : 'Edit the wording for the schedule and invoice'}">${esc(d.activityText)}</textarea><span class="print-only">${esc(d.activityText) || '-'}</span></td>`;
  }

  // Sports field schedule table (matches the SF month tabs)
  function sfTableHTML(days) {
    const n = v => (+v || 0);
    const cell = (d, f, v, step = 0.25) => `<td class="num"><input type="number" min="0" step="${step}" class="alloc-in no-print" data-alloc="${esc(d.key)}" data-f="${f}" value="${n(v) || ''}" aria-label="${f} ${C.fmtDateNZ(d.date)}"><span class="print-only">${n(v) ? hrs(n(v)) : ''}</span></td>`;
    const tot = { hours: 0, adj: 0, visits: 0, nv: 0, p27: 0, admin: 0, tech: 0, total: 0 };
    let bad = 0, guessed = 0;
    const rowsH = days.map(d => {
      const a = allocFor(d); const total = C.allocTotal(a); const check = Math.round((total - n(a.adj)) * 100) / 100;
      if (check) bad++; if (a.suggested) guessed++;
      tot.hours += d.hours; tot.adj += n(a.adj); tot.visits += n(a.visits); tot.nv += n(a.nv); tot.p27 += n(a.p27); tot.admin += n(a.admin); tot.tech += n(a.tech); tot.total += total;
      return `<tr>
        <td style="white-space:nowrap">${C.fmtDateNZ(d.date)}${a.suggested ? ' <span class="no-print guess" title="First guess from the activity text. Edit any cell to confirm.">&bull;</span>' : ''}</td>
        ${actCell(d)}
        <td class="num screen-only">${hrs(d.hours)}</td>
        ${cell(d, 'adj', a.adj)}${cell(d, 'visits', a.visits)}${cell(d, 'nv', a.nv, 1)}${cell(d, 'p27', a.p27)}${cell(d, 'admin', a.admin)}${cell(d, 'tech', a.tech)}
        <td class="num"><strong>${hrs(total)}</strong></td>
        <td class="num" style="color:${check ? '#b3412f' : '#2e7d4f'}">${check ? (check > 0 ? '+' : '') + hrs(check) : '0'}</td>
      </tr>`;
    }).join('');
    const rate = days.find(d => d.rate)?.rate || 0;
    const tc = Math.round((tot.total - tot.adj) * 100) / 100;
    return `
      <div class="no-print sf-note">${bad ? `<span class="chip bad">${bad} day${bad === 1 ? '' : 's'} where Total does not match Adj Hours</span>` : '<span class="chip ok">All days balance</span>'}
        ${guessed ? `<span class="chip warn">${guessed} day${guessed === 1 ? '' : 's'} using a first guess (&bull;)</span>` : ''}
        <span class="note">Adj Hours is what you bill. Split it across Visits, P27, Reporting-Admin and Technical Support; Check must be 0.</span></div>
      <div class="table-wrap"><table class="sf-table">
        <colgroup><col class="c-date"><col class="c-act"><col class="c-n screen-only"><col class="c-in"><col class="c-in"><col class="c-in"><col class="c-in"><col class="c-in"><col class="c-in"><col class="c-n"><col class="c-n"></colgroup>
        <thead><tr><th>Date</th><th>Activities</th><th class="num screen-only">Hours</th><th class="num"><span class="screen-only">Adj Hours</span><span class="print-only">Total Hours</span></th><th class="num">Visits</th><th class="num">No of Visits</th><th class="num">P27</th><th class="num">Reporting-Admin</th><th class="num">Technical Support</th><th class="num">Total</th><th class="num">Check</th></tr></thead>
        <tbody>${rowsH || '<tr><td colspan="11" class="muted">No time in this period.</td></tr>'}</tbody>
        <tfoot>
          <tr><td colspan="2">Total hours</td><td class="num screen-only">${hrs(tot.hours)}</td><td class="num">${hrs(tot.adj)}</td><td class="num">${hrs(tot.visits)}</td><td class="num">${tot.nv}</td><td class="num">${hrs(tot.p27)}</td><td class="num">${hrs(tot.admin)}</td><td class="num">${hrs(tot.tech)}</td><td class="num">${hrs(tot.total)}</td><td class="num" style="color:${tc ? '#b3412f' : '#2e7d4f'}">${tc ? hrs(tc) : '0'}</td></tr>
          <tr class="sf-money"><td colspan="2">At ${money(rate)}/h</td><td class="screen-only"></td><td class="num">${money(tot.adj * rate)}</td><td class="num">${money(tot.visits * rate)}</td><td></td><td class="num">${money(tot.p27 * rate)}</td><td class="num">${money(tot.admin * rate)}</td><td class="num">${money(tot.tech * rate)}</td><td class="num">${money(tot.total * rate)}</td><td></td></tr>
        </tfoot>
      </table></div>`;
  }

  function renderInvoicing(el) {
    const t = todayISO();
    const months = allMonths();
    if (!state.inv && !restoreInv()) {
      const prev = C.addMonths(C.monthKey(t), -1);
      const mk = months.includes(prev) ? prev : months[months.length - 1];
      const clients = billableClients(C.monthStart(mk), C.monthEnd(mk));
      startInvoice(clients[0] || '', [], C.monthStart(mk), C.monthEnd(mk));
    }
    const inv = state.inv;
    if (inv.stale) { delete inv.stale; rebuildInvoice(false); }
    rememberInv(inv);
    loadDays();
    const clients = billableClients(inv.start, inv.end);
    if (inv.client && !clients.includes(inv.client)) clients.unshift(inv.client);
    // projects with hours for this client & period
    const pm = new Map();
    for (const r of state.data.rows) if (r.client === inv.client && r.date >= inv.start && r.date <= inv.end && (r.hours || r.kms)) {
      const x = pm.get(r.project) || { h: 0, a: 0 }; x.h += r.hours; x.a += r.amount + r.kmAmt; pm.set(r.project, x);
    }
    const projList = [...pm.entries()].sort((a, b) => b[1].a - a[1].a);
    // Only offer the Sports field / Landscaping schedules to clients set up for them on the Setup page
    const schedTypes = new Set(Object.entries(state.settings.projects).filter(([k]) => k.startsWith(inv.client + '|')).map(([, v]) => v.schedule));
    projList.forEach(([p]) => schedTypes.add(billingFor(inv.client, p).schedule));
    const showSF = inv.sf || schedTypes.has('sf');
    const showLand = inv.land || schedTypes.has('land') || (state.config.materials || []).some(x => x.client === inv.client && !x.invoice);
    const unbilled = inv.client ? projList.map(x => x[0]).filter(p => billingFor(inv.client, p).missing) : [];
    const periodMonth = inv.start === C.monthStart(C.monthKey(inv.start)) && inv.end === C.monthEnd(C.monthKey(inv.start)) ? C.monthKey(inv.start) : '';
    applyXeroNumber();
    const comp = computeInv();
    const timeLines = comp.lines.filter(l => l.kind === 'time');
    const allocLines = comp.lines.filter(l => l.kind === 'alloc');
    const m = inv.meta;
    const multiProj = new Set(inv.days.map(x => x.project)).size > 1;
    const workDays = inv.days.filter(x => x.hours);
    const kmAll = inv.days.filter(x => x.kms);
    const kmDays = m.noVeh ? [] : kmAll;
    const labour = timeLines.concat(allocLines).reduce((a, l) => a + l.amount, 0);
    const vehicle = comp.lines.filter(l => l.kind === 'vehicle').reduce((a, l) => a + l.amount, 0);
    const other = comp.lines.filter(l => l.kind === 'manual' || l.kind === 'other').reduce((a, l) => a + l.amount, 0);
    const matAmt = comp.lines.filter(l => l.kind === 'mat').reduce((a, l) => a + l.amount, 0);
    const projTitle = (inv.projects.length ? inv.projects : [...new Set(workDays.map(x => x.project))]).map(projectLabel).join(', ');
    const lineLabel = l => `Line ${comp.lines.indexOf(l) + 1}`;

    el.innerHTML = `
      <div class="view-head">
        <div><div class="label">Invoicing</div><h1>${esc(m.contactName || 'Choose a client')}</h1></div>
        <div class="xero-status" id="xeroStatus">${xeroStatusHTML()}</div>
      </div>
      <div class="inv-layout${inv.sf ? ' wide' : ''}">
        <aside class="inv-side">
          <div class="panel">
            <h3>What to invoice</h3>
            <label class="field"><span>Period</span>
              <select id="iMonth"><option value="">Custom dates</option>${months.slice().reverse().map(mm => `<option value="${mm}" ${mm === periodMonth ? 'selected' : ''}>${C.monthLabel(mm)}</option>`).join('')}</select></label>
            <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
              <label class="field"><span>From</span><input type="date" id="iStart" value="${inv.start}"></label>
              <label class="field"><span>To</span><input type="date" id="iEnd" value="${inv.end}"></label>
            </div>
            <label class="field"><span>Client (timesheet code)</span>
              <select id="iClient">${clients.map(c => `<option ${c === inv.client ? 'selected' : ''}>${esc(c)}</option>`).join('') || '<option value="">No billable time in this period</option>'}</select></label>
            <div class="field"><span>Projects</span>
              <div class="checklist">${projList.map(([p, x]) => `<label><input type="checkbox" class="proj-cb" value="${esc(p)}" ${!inv.projects.length || inv.projects.includes(p) ? 'checked' : ''}> ${esc(p)} <span class="num">${hrs(x.h)} h</span></label>`).join('') || '<span class="muted">None</span>'}</div>
            </div>
            ${showSF ? `<label class="checklist" style="display:flex;gap:8px;align-items:flex-start;font-size:.9rem"><input type="checkbox" id="iSF" ${inv.sf ? 'checked' : ''} style="margin-top:4px"> <span>Sports field schedule<br><span class="muted" style="font-size:.8rem">Split hours into Visits, P27, Reporting-Admin and Technical Support</span></span></label>` : ''}
            ${showLand ? `<label class="checklist" style="display:flex;gap:8px;align-items:flex-start;font-size:.9rem"><input type="checkbox" id="iLand" ${inv.land ? 'checked' : ''} style="margin-top:4px"> <span>Landscaping schedule<br><span class="muted" style="font-size:.8rem">Labour from the timesheet plus this client's materials</span></span></label>` : ''}
            ${kmAll.length ? `<label class="checklist" style="display:flex;gap:8px;align-items:flex-start;font-size:.9rem"><input type="checkbox" id="iVeh" ${m.noVeh ? '' : 'checked'} style="margin-top:4px"> <span>Charge mileage<br><span class="muted" style="font-size:.8rem">${m.noVeh ? `Left off the schedule, PDF and invoice (${kmAll.reduce((a, x) => a + x.kms, 0)} km, ${money(kmAll.reduce((a, x) => a + x.kmAmt, 0))})` : 'Untick to leave mileage off the schedule, PDF and invoice'}</span></span></label>` : ''}
            ${unbilled.length ? `<div class="callout">No billing set up for ${esc(inv.client)} (${unbilled.map(esc).join(', ')}), so the contact shows as "${esc(inv.client)}". If this client was merged or renamed, reload the page; if it still shows, run the merge on the Setup page again.</div>` : ''}
            ${billingFor(inv.client, projList[0]?.[0]).check ? `<div class="callout">Check who this project is billed to on the Setup page.</div>` : ''}
          </div>
          <div class="panel">
            <h3>Totals</h3>
            <div class="doc-totals" style="width:100%;margin:0">
              <div><span>Hours</span><span>${hrs(workDays.reduce((a, x) => a + x.hours, 0))}</span></div>
              <div><span>Labour</span><span>${money(labour)}</span></div>
              ${matAmt ? `<div><span>Materials</span><span>${money(matAmt)}</span></div>` : ''}
              ${vehicle ? `<div><span>Vehicle</span><span>${money(vehicle)}</span></div>` : ''}
              ${other ? `<div><span>Other</span><span>${money(other)}</span></div>` : ''}
              <div><span>GST 15%</span><span>${money(comp.gst)}</span></div>
              <div class="grand"><span>Total NZD</span><span>${money(comp.total)}</span></div>
            </div>
          </div>
        </aside>

        <div class="inv-main">
          <!-- Supporting schedule -->
          <div class="panel">
            <div class="panel-head"><h2>Supporting schedule</h2>
              <div class="doc-tools">
                <button class="btn btn-small" id="pdfBtn">Save PDF</button>
                <button class="btn btn-small btn-quiet" id="pdfOpenBtn">Open PDF</button>
                <button class="btn btn-small btn-quiet" id="printBtn">Print</button>
              </div></div>
            <div class="paper${inv.sf ? ' sf' : ''}" id="scheduleDoc">
              <div class="doc-head">
                <div><div class="org">Greenspace Consulting Limited</div><div style="font-size:.85rem;color:#5d6a61">stu@greenspaceconsulting.co.nz</div></div>
                <div><div class="doc-title">Schedule of Works</div><div style="font-size:.85rem;color:#5d6a61;text-align:right">Supporting document${m.number ? ' for invoice ' + esc(m.number) : ''}</div></div>
              </div>
              <div class="doc-meta">
                <div><span>Client</span>${esc(m.contactName)}</div>
                <div><span>Project</span>${esc(projTitle)}</div>
                <div><span>Period</span>${C.fmtDateNZ(inv.start)} to ${C.fmtDateNZ(inv.end)}</div>
                <div><span>Reference</span>${esc(m.reference) || '-'}</div>
                <div><span>Consultant</span>${esc(state.settings.consultant)}</div>
              </div>
${inv.sf ? sfTableHTML(workDays) : (inv.land && !workDays.length) ? '' : `${inv.land ? landLumpHTML('Labour', timeLines) + '<div class="no-print"><p class="note" style="margin:10px 0 6px">Daily wording and hours (not printed). Edit here to change the labour description above.</p>' : ''}              <div class="table-wrap"><table>
                <thead><tr><th>Date</th>${multiProj ? '<th>Project</th>' : ''}<th>Activities</th><th class="num screen-only">Hours</th><th class="num">Total Hours</th><th class="num">Rate</th><th class="num">Amount</th>${timeLines.length > 1 ? '<th class="no-print">Invoice line</th>' : ''}</tr></thead>
                <tbody>${workDays.map(x => `<tr>
                  <td style="white-space:nowrap">${C.fmtDateNZ(x.date)}</td>${multiProj ? `<td>${esc(x.project)}</td>` : ''}
                  ${actCell(x)}
                  <td class="num screen-only">${hrs(x.hoursRaw)}</td>
                  <td class="num"><input type="number" min="0" step="0.25" class="alloc-in no-print${x.hours !== x.hoursRaw ? ' edited' : ''}" data-adj="${esc(x.key)}" value="${x.hours}" aria-label="Total Hours ${C.fmtDateNZ(x.date)}"><span class="print-only">${hrs(x.hours)}</span></td>
                  <td class="num">${money(x.rate)}</td><td class="num">${money(x.amount)}</td>
                  ${timeLines.length > 1 ? `<td class="no-print"><select class="line-sel" data-day="${esc(x.key)}">${timeLines.map(l => `<option value="${l.id}" ${l.dayKeys.includes(x.key) ? 'selected' : ''}>${lineLabel(l)}${l.project && l.project !== '__split' ? ' · ' + esc(l.project) : ''}</option>`).join('')}</select></td>` : ''}
                </tr>`).join('') || `<tr><td colspan="6" class="muted">No time in this period.</td></tr>`}</tbody>
                <tfoot><tr><td colspan="${multiProj ? 3 : 2}">Total time</td><td class="num screen-only">${hrs(workDays.reduce((a, x) => a + x.hoursRaw, 0))}</td><td class="num">${hrs(workDays.reduce((a, x) => a + x.hours, 0))}</td><td></td><td class="num">${money(workDays.reduce((a, x) => a + x.amount, 0))}</td>${timeLines.length > 1 ? '<td class="no-print"></td>' : ''}</tr></tfoot>
              </table></div>${inv.land ? '</div>' : ''}
`}
              ${inv.land ? matTableHTML() : ''}
              ${inv.land && kmDays.length ? `<div class="doc-section">${landLumpHTML('Vehicle', comp.lines.filter(l => l.kind === 'vehicle'))}</div>` : ''}
              ${kmDays.length && !inv.land ? `<div class="doc-section"><h3>Vehicle</h3><div class="table-wrap"><table>
                <thead><tr><th>Date</th>${multiProj ? '<th>Project</th>' : ''}<th>Trip</th><th class="num">Km</th><th class="num">Rate</th><th class="num">Amount</th></tr></thead>
                <tbody>${kmDays.map(x => `<tr><td>${C.fmtDateNZ(x.date)}</td>${multiProj ? `<td>${esc(x.project)}</td>` : ''}<td>${(() => { const tv = tripFor(x); return `<input type="text" class="trip-in no-print" data-trip="${esc(x.key)}" value="${esc(tv)}" aria-label="Trip ${C.fmtDateNZ(x.date)}"><span class="print-only">${esc(tv) || '-'}</span>`; })()}</td><td class="num">${x.kms}</td><td class="num">${money(x.kms ? x.kmAmt / x.kms : 0)}</td><td class="num">${money(x.kmAmt)}</td></tr>`).join('')}</tbody>
                <tfoot><tr><td colspan="${multiProj ? 3 : 2}">Total vehicle</td><td class="num">${kmDays.reduce((a, x) => a + x.kms, 0)}</td><td></td><td class="num">${money(kmDays.reduce((a, x) => a + x.kmAmt, 0))}</td></tr></tfoot>
              </table></div></div>` : ''}
              ${otherTableHTML(inv.projects.length ? inv.projects : projList.map(x => x[0]))}
              <div class="doc-totals">
                <div><span>Labour</span><span>${money(labour)}</span></div>
                ${matAmt ? `<div><span>Materials</span><span>${money(matAmt)}</span></div>` : ''}
                ${vehicle ? `<div><span>Vehicle</span><span>${money(vehicle)}</span></div>` : ''}
                ${other ? `<div><span>Other</span><span>${money(other)}</span></div>` : ''}
                <div><span>Subtotal (excl GST)</span><span>${money(comp.subtotal)}</span></div>
                <div><span>GST 15%</span><span>${money(comp.gst)}</span></div>
                <div class="grand"><span>Total (incl GST)</span><span>${money(comp.total)}</span></div>
              </div>
              <div class="doc-foot">Prepared from the Greenspace Consulting timesheet. Times are recorded in 15-minute units.</div>
            </div>
          </div>

          <!-- Xero draft invoice -->
          <div class="panel xero">
            <div class="panel-head"><h2>Draft invoice</h2><span class="note">Laid out like a Xero sales invoice</span></div>
            <div class="xero-head">
              <label class="field"><span>To (Xero contact)</span><input type="text" id="mContact" value="${esc(m.contactName)}" list="contactList"></label>
              <label class="field"><span>Invoice number</span><input type="text" id="mNumber" value="${esc(m.number)}"></label>
              <label class="field"><span>Reference</span><input type="text" id="mRef" value="${esc(m.reference)}"></label>
              <label class="field"><span>Date</span><input type="date" id="mDate" value="${m.date}"></label>
              <label class="field"><span>Due date</span><input type="date" id="mDue" value="${m.due}"></label>
            </div>
            ${state.xero.connected ? `<div class="xno-row"><strong>Invoice number:</strong> ${xeroNumberHint()}</div>` : ''}
            <datalist id="contactList">${Object.keys(state.settings.contacts).map(c => `<option value="${esc(c)}">`).join('')}</datalist>
            ${m.contactId ? '' : `<p class="note">No Xero contact ID saved for this name. Xero will match it by name, so make sure it is spelled exactly as in Xero.</p>`}
            ${xeroUpdateHTML()}
            <div class="table-wrap"><table class="xero-lines">
              <thead><tr><th style="width:44%">Description</th><th class="num">Qty</th><th class="num">Unit price</th><th>Account</th><th>Tax rate</th><th class="num">Amount NZD</th><th></th></tr></thead>
              <tbody>${comp.lines.map((l, i) => `<tr class="${l.kind === 'heading' ? 'heading-row' : ''}">
                <td><div class="kind">${{ heading: 'Heading', time: 'Time' + (l.project && l.project !== '__split' ? ' · ' + esc(l.project) : ''), vehicle: 'Vehicle', manual: 'Item', other: 'Other' + (l.project ? ' · ' + esc(l.project) : ''), mat: 'Materials', alloc: { visits: 'Site visits', admin: 'Reporting-Admin', tech: 'Technical Support', p27: 'P27' }[l.cat] + (l.quantity ? '' : ' · no hours, left off the invoice') }[l.kind]}</div>
                  <textarea rows="${l.kind === 'heading' ? 3 : 2}" data-desc="${i}" aria-label="Description line ${i + 1}">${esc(l.description)}</textarea></td>
                ${l.kind === 'heading' ? '<td colspan="5" class="muted" style="font-size:.8rem">Description only</td>' : `
                <td class="num">${l.kind === 'manual' ? `<input type="number" step="0.01" data-qty="${i}" value="${l.quantity0 ?? ''}">` : l.kind === 'other' ? `<input type="number" step="0.01" class="other-in" data-o="${esc(l.itemId)}" data-of="qty" value="${l.quantity}" aria-label="Quantity">` : hrs(l.quantity)}</td>
                <td class="num">${l.kind === 'other' ? `<input type="number" step="0.01" class="other-in" data-o="${esc(l.itemId)}" data-of="unit" value="${l.unitAmount}" aria-label="Unit price">` : l.kind === 'manual' ? `<input type="number" step="0.01" data-unit="${i}" value="${l.unitAmount0 ?? ''}">` : ((l.kind === 'time' && !l.lump) || l.kind === 'alloc') ? `<input type="number" step="0.01" data-rate="${i}" value="${l.unitAmount}" title="Change to override the timesheet rate">` : money(l.unitAmount)}</td>
                <td>${l.accountCode && l.accountCode !== state.settings.accountCode ? esc(l.accountCode) : esc(state.settings.accountCode) + ' Sales'}</td><td>${l.taxType && l.taxType !== 'OUTPUT2' ? esc(l.taxType) : '15% GST on Income'}</td>
                <td class="num">${money(l.amount)}</td>`}
                <td><button class="btn-danger btn" data-del="${i}" aria-label="Remove line ${i + 1}">&times;</button></td>
              </tr>`).join('')}</tbody>
              <tfoot>
                <tr><td colspan="5" class="num">Subtotal</td><td class="num">${money(comp.subtotal)}</td><td></td></tr>
                <tr><td colspan="5" class="num">Total GST 15%</td><td class="num">${money(comp.gst)}</td><td></td></tr>
                <tr><td colspan="5" class="num">Total</td><td class="num">${money(comp.total)}</td><td></td></tr>
              </tfoot>
            </table></div>
            <div class="add-lines">
              <button class="btn btn-small btn-quiet" data-add="heading">+ Heading</button>
              <button class="btn btn-small btn-quiet" data-add="time">+ Time line (split hours)</button>
              <button class="btn btn-small btn-quiet" data-add="manual">+ Item</button>
              <button class="btn btn-small btn-quiet" id="resetLines">Reset lines</button>
            </div>
            <div class="add-lines" style="margin-top:18px;padding-top:14px;border-top:1px solid var(--line)">
              <button class="btn" id="xeroCreate" ${state.xero.connected ? '' : 'disabled'} title="${state.xero.connected ? '' : 'Connect Xero first (available once deployed to Netlify)'}">${inv.xeroTarget ? 'Update ' + esc(inv.xeroTarget.number) + ' in Xero' : 'Create draft in Xero'}</button>
              <button class="btn btn-quiet" id="csvBtn">Download Xero import file</button>
              <button class="btn btn-quiet" id="copyBtn">Copy invoice text</button>
              <button class="btn btn-quiet" id="markBtn">Mark as invoiced</button>
            </div>
            <div class="result" id="invResult">${inv.result || ''}</div>
          </div>
        </div>
      </div>`;

    // ----- wiring -----
    const rerender = () => renderInvoicing(el);
    $('#iMonth').onchange = e => { if (!e.target.value) return; const mk = e.target.value; const cl = billableClients(C.monthStart(mk), C.monthEnd(mk)); startInvoice(cl.includes(inv.client) ? inv.client : (cl[0] || ''), [], C.monthStart(mk), C.monthEnd(mk)); rerender(); };
    $('#iStart').onchange = e => { if (e.target.value) { inv.start = e.target.value; rebuildInvoice(true); rerender(); } };
    $('#iEnd').onchange = e => { if (e.target.value) { inv.end = e.target.value; rebuildInvoice(true); rerender(); } };
    $('#iClient').onchange = e => { startInvoice(e.target.value, [], inv.start, inv.end); rerender(); };
    $$('.proj-cb', el).forEach(cb => cb.onchange = () => {
      const all = $$('.proj-cb', el); const on = all.filter(x => x.checked).map(x => x.value);
      inv.projects = on.length === all.length ? [] : on; if (!on.length) { cb.checked = true; return; }
      setScheduleType(inv); inv.matOff = {}; inv.otherOff = {};
      rebuildInvoice(true); rerender();
    });
    $$('.line-sel', el).forEach(s => s.onchange = () => { inv.assign[s.dataset.day] = +s.value; rerender(); });
    $$('[data-trip]', el).forEach(inp => inp.onchange = () => {
      const d = inv.days.find(x => x.key === inp.dataset.trip); if (!d) return;
      state.settings.trips = state.settings.trips || {};
      state.settings.trips[tripKey(d)] = inp.value.trim();
      saveSettings(); toast('Trip name saved');
      const sp = inp.nextElementSibling; if (sp) sp.textContent = inp.value.trim() || '-';
    });
    $$('[data-act]', el).forEach(t => t.onchange = () => {
      const d = inv.days.find(x => x.key === t.dataset.act); if (!d) return;
      const v = t.value.trim();
      setDayEdit(d, 'act', v && v !== d.activityRaw ? v : '');
      const y = window.scrollY; rerender(); window.scrollTo({ top: y });
    });
    $$('[data-adj]', el).forEach(inp => inp.onchange = () => {
      const d = inv.days.find(x => x.key === inp.dataset.adj); if (!d) return;
      const v = inp.value === '' ? '' : +inp.value;
      setDayEdit(d, 'adj', v === '' || v === d.hoursRaw ? '' : v);
      const y = window.scrollY; rerender(); window.scrollTo({ top: y });
    });
    if ($('#iSF')) $('#iSF').onchange = e => { inv.sf = e.target.checked; if (inv.sf) inv.land = false; rebuildInvoice(false); rerender(); };
    if ($('#iLand')) $('#iLand').onchange = e => { inv.land = e.target.checked; if (inv.land) inv.sf = false; inv.matOff = {}; rebuildInvoice(false); rerender(); };
    const keepScroll = () => { const y = window.scrollY; rerender(); window.scrollTo({ top: y }); };
    $$('[data-of]', el).forEach(inp => inp.onchange = () => { setOther(inp.dataset.o, inp.dataset.of, inp.value); keepScroll(); });
    $$('[data-ooff]', el).forEach(cb => cb.onchange = () => { inv.otherOff[cb.dataset.ooff] = !cb.checked; keepScroll(); });
    $$('[data-odel]', el).forEach(b => b.onclick = () => {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirm'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.innerHTML = '&times;'; } }, 4000); return; }
      state.config.otherItems = (state.config.otherItems || []).filter(o => o.id !== b.dataset.odel);
      saveSettings(); keepScroll(); toast('Item deleted');
    });
    $('#addOther')?.addEventListener('click', () => {
      if (!inv.client) { toast('Choose a client first.'); return; }
      const choices = inv.projects.length ? inv.projects : projList.map(x => x[0]);
      const o = { id: C.uid(), client: inv.client, project: choices[0] || '', date: inv.end, description: '', qty: 1, unit: 0, invoice: '' };
      state.config.otherItems = state.config.otherItems || [];
      state.config.otherItems.push(o); saveSettings(); keepScroll();
      $(`[data-o="${o.id}"][data-of="description"]`, el)?.focus();
    });
    $$('[data-matoff]', el).forEach(cb => cb.onchange = () => { inv.matOff[cb.dataset.matoff] = !cb.checked; ensureMatLine(); const y = window.scrollY; rerender(); window.scrollTo({ top: y }); });
    $$('[data-alloc]', el).forEach(inp => inp.onchange = () => {
      const d = inv.days.find(x => x.key === inp.dataset.alloc); if (!d) return;
      const v = inp.value === '' ? 0 : +inp.value;
      setAlloc(d, inp.dataset.f, isFinite(v) ? v : 0);
      const y = window.scrollY; rerender(); window.scrollTo({ top: y });
    });
    const metaInput = (id, k) => { $(id).onchange = e => {
      m[k] = e.target.value.trim();
      if (k === 'number') inv.numberSource = 'typed';
      if (k === 'contactName') m.contactId = state.settings.contacts[m.contactName] || '';
      if (k === 'date' && inv.dueRule) m.due = C.dueDateFor(m.date, inv.dueRule);
      // remember this invoice's header (not the invoice number, which moves on)
      if (k !== 'number') {
        state.settings.invMeta = state.settings.invMeta || {};
        const keep = Object.assign({}, state.settings.invMeta[invKey(inv)]);
        for (const f of ['contactName', 'contactId', 'reference', 'date', 'due']) if (k === f || (k === 'contactName' && f === 'contactId') || (k === 'date' && f === 'due')) keep[f] = m[f];
        state.settings.invMeta[invKey(inv)] = keep; saveSettings();
      }
      rerender();
    }; };
    metaInput('#mContact', 'contactName'); metaInput('#mNumber', 'number'); metaInput('#mRef', 'reference'); metaInput('#mDate', 'date'); metaInput('#mDue', 'due');
    $$('[data-desc]', el).forEach(t => t.oninput = () => { const l = inv.lines[+t.dataset.desc]; l.description = t.value; l.auto = false; if (l.kind === 'other') { const o = findOther(l.itemId); if (o) { o.description = t.value; saveSettings(); } } });
    $$('[data-desc]', el).forEach(t => t.onchange = rerender);
    $$('[data-rate]', el).forEach(t => t.onchange = () => { const l = inv.lines[+t.dataset.rate]; const v = parseFloat(t.value); l.manualRate = isFinite(v) && v > 0 ? v : null; rerender(); });
    $$('[data-qty]', el).forEach(t => t.onchange = () => { inv.lines[+t.dataset.qty].quantity0 = t.value; rerender(); });
    $$('[data-unit]', el).forEach(t => t.onchange = () => { inv.lines[+t.dataset.unit].unitAmount0 = t.value; rerender(); });
    $$('[data-del]', el).forEach(b => b.onclick = () => { const i = +b.dataset.del; const l = inv.lines[i]; if (l.kind === 'other') inv.otherOff[l.itemId] = true; if (l.kind === 'mat' && l.itemId) { inv.matOff[l.itemId] = true; rerender(); return; } if (l.otherHead) inv.otherHeadOff = true; if (l.kind === 'vehicle') { setNoVehicle(true); rerender(); return; } inv.lines.splice(i, 1); for (const k in inv.assign) if (inv.assign[k] === l.id) delete inv.assign[k]; rerender(); });
    $$('[data-add]', el).forEach(b => b.onclick = () => {
      const id = Math.max(0, ...inv.lines.map(l => l.id)) + 1; const kind = b.dataset.add;
      const first = workDays[0], last = workDays[workDays.length - 1];
      const desc = kind === 'time' ? `Consulting services - ${state.settings.consultant}${first ? ` (${C.rangeText(first.date, last.date)} as per schedule emailed)` : ''}` : '';
      const veh = inv.lines.findIndex(l => l.kind === 'vehicle');
      const line = { id, kind, project: kind === 'time' ? '__split' : '', description: desc };
      if (veh >= 0 && kind !== 'manual') inv.lines.splice(veh, 0, line); else inv.lines.push(line);
      rerender();
      if (kind === 'time') toast('New time line added. Use the Invoice line column in the schedule to move days onto it.', 4500);
    });
    if ($('#iVeh')) $('#iVeh').onchange = e => { setNoVehicle(!e.target.checked); const y = window.scrollY; rerender(); window.scrollTo({ top: y }); toast(e.target.checked ? 'Mileage back on this invoice' : 'Mileage left off this invoice'); };
    $('#resetLines').onclick = () => { rebuildInvoice(false); rerender(); };
    $('#pdfBtn').onclick = () => downloadPDF();
    $('#pdfOpenBtn').onclick = () => openPDF();
    $('#printBtn').onclick = () => printDoc($('#scheduleDoc'));
    $('#csvBtn').onclick = () => {
      const csv = C.xeroCSV(invForExport(), computeInv(), state.settings);
      downloadBlob(new Blob([csv], { type: 'text/csv' }), `Xero import ${m.number || ''} ${m.contactName}.csv`.replace(/\s+/g, ' ').trim());
    };
    $('#copyBtn').onclick = () => copyText(invoiceText());
    $('#markBtn').onclick = () => { markInvoiced(); toast('Recorded as invoiced'); };
    $('#xeroCreate').onclick = createInXero;
    wireXeroUpdate(el, rerender);
    $$('[data-xno]', el).forEach(b => b.onclick = () => { m.number = b.dataset.xno; inv.numberSource = 'picked'; inv.xeroFindNo = b.dataset.xno; const y = window.scrollY; rerender(); window.scrollTo({ top: y }); toast(`Invoice number set to ${b.dataset.xno}. The schedule and PDF now show it.`); });
    lookupXeroNumbers(rerender);
    $('#xeroConnect')?.addEventListener('click', () => { location.href = '/api/xero-connect'; });
  }

  function invForExport() {
    const m = state.inv.meta;
    return { contactName: m.contactName, contactId: m.contactId, number: m.number, reference: m.reference, date: m.date, dueDate: m.due };
  }
  function invoiceText() {
    const inv = state.inv, m = inv.meta, comp = computeInv();
    const lines = comp.lines.map(l => l.kind === 'heading' ? l.description : `${l.description}\t${hrs(l.quantity)} x ${money(l.unitAmount)} = ${money(l.amount)}`);
    return [`To: ${m.contactName}`, `Invoice: ${m.number}`, `Reference: ${m.reference}`, `Date: ${C.fmtDateNZ(m.date)}  Due: ${C.fmtDateNZ(m.due)}`, '', ...lines, '', `Subtotal ${money(comp.subtotal)}`, `GST ${money(comp.gst)}`, `Total ${money(comp.total)}`].join('\n');
  }
  function markInvoiced(number, total) {
    const inv = state.inv;
    const projects = [...new Set(inv.days.map(x => x.project))];
    const mk = C.monthKey(inv.start);
    state.settings.invoiced = state.settings.invoiced.filter(i => !(i.month === mk && i.client === inv.client && i.projects.join() === projects.join()));
    state.settings.invoiced.push({ month: mk, client: inv.client, projects, start: inv.start, end: inv.end, number: number || inv.meta.number, total: total ?? computeInv().total, at: new Date().toISOString() });
    // move the suggested next number on
    const n = (number || inv.meta.number || '').match(/^(.*?)(\d+)$/);
    if (n && (number || inv.meta.number) === state.settings.nextInvoiceNumber) state.settings.nextInvoiceNumber = n[1] + String(+n[2] + 1).padStart(n[2].length, '0');
    if (inv.land) { const num = number || inv.meta.number || 'invoiced'; includedMats().forEach(m => { m.invoice = num; }); }
    { const num = number || inv.meta.number || 'invoiced'; includedOthers().forEach(o => { o.invoice = num; }); }
    saveSettings();
  }

  // ----- files -----
  function downloadBlob(blob, name) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  function pdfName() {
    const m = state.inv.meta; const [y, mo] = state.inv.end.split('-');
    return `Schedule of Works ${m.number ? m.number + ' ' : ''}${m.contactName} ${C.MONTHS[+mo - 1]} ${y}.pdf`.replace(/[\\/:*?"<>|]/g, '');
  }
  // ----- PDF font: Source Sans 3 (handles macrons such as Tātaki). Built-in Helvetica cannot. -----
  const PDF_FONTS = { regular: null, bold: null };
  async function loadPdfFonts() {
    const files = { regular: 'SourceSans3_400Regular.ttf', bold: 'SourceSans3_700Bold.ttf' };
    const cdn = { regular: 'https://cdn.jsdelivr.net/npm/@expo-google-fonts/source-sans-3@0.4.2/400Regular/SourceSans3_400Regular.ttf', bold: 'https://cdn.jsdelivr.net/npm/@expo-google-fonts/source-sans-3@0.4.2/700Bold/SourceSans3_700Bold.ttf' };
    for (const k of ['regular', 'bold']) {
      if (PDF_FONTS[k]) continue;
      for (const url of ['fonts/' + files[k], cdn[k]]) {
        try {
          const r = await fetch(url); if (!r.ok) continue;
          const buf = new Uint8Array(await r.arrayBuffer()); let bin = '';
          for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode.apply(null, buf.subarray(i, i + 0x8000));
          PDF_FONTS[k] = btoa(bin); break;
        } catch { /* try next */ }
      }
    }
  }
  loadPdfFonts();
  // Register the font on a document; returns the font name to use. Falls back to Helvetica without macrons.
  function pdfFont(doc) {
    if (PDF_FONTS.regular && PDF_FONTS.bold) {
      doc.addFileToVFS('SS3-Regular.ttf', PDF_FONTS.regular); doc.addFont('SS3-Regular.ttf', 'SS3', 'normal');
      doc.addFileToVFS('SS3-Bold.ttf', PDF_FONTS.bold); doc.addFont('SS3-Bold.ttf', 'SS3', 'bold');
      return 'SS3';
    }
    return 'helvetica';
  }

  // ----- Schedule of Works PDF (built directly with jsPDF + AutoTable: real text, clean page breaks) -----
  function buildSchedulePDF() {
    const { jsPDF } = window.jspdf;
    const inv = state.inv, m = inv.meta, comp = computeInv();
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    const F = pdfFont(doc);
    if (F === 'helvetica') { // strip macrons so the built-in font does not garble the text
      const plain = t => typeof t === 'string' ? t.normalize('NFD').replace(/[\u0300-\u036f]/g, '') : t;
      const ot = doc.text.bind(doc); doc.text = (t, ...a) => ot(Array.isArray(t) ? t.map(plain) : plain(t), ...a);
      const os = doc.splitTextToSize.bind(doc); doc.splitTextToSize = (t, ...a) => os(plain(t), ...a);
    }
    const W = doc.internal.pageSize.getWidth(), M = 14;
    const green = [44, 106, 68], ink = [27, 36, 30], grey = [93, 106, 97], line = [217, 224, 215];
    const workDays = inv.days.filter(x => x.hours), kmDays = inv.meta.noVeh ? [] : inv.days.filter(x => x.kms);
    const multiProj = new Set(inv.days.map(x => x.project)).size > 1;
    const projTitle = (inv.projects.length ? inv.projects : [...new Set(workDays.map(x => x.project))]).map(projectLabel).join(', ');
    const n = v => (+v || 0), h = v => n(v) ? hrs(n(v)) : '';

    // header
    doc.setFont(F, 'bold'); doc.setFontSize(15); doc.setTextColor(...green);
    doc.text('Greenspace Consulting Limited', M, 18);
    doc.setFont(F, 'normal'); doc.setFontSize(9); doc.setTextColor(...grey);
    doc.text('stu@greenspaceconsulting.co.nz', M, 23);
    doc.setFont(F, 'bold'); doc.setFontSize(13); doc.setTextColor(...ink);
    doc.text('Schedule of Works', W - M, 18, { align: 'right' });
    doc.setFont(F, 'normal'); doc.setFontSize(9); doc.setTextColor(...grey);
    doc.text('Supporting document' + (m.number ? ' for invoice ' + m.number : ''), W - M, 23, { align: 'right' });
    doc.setDrawColor(...green); doc.setLineWidth(0.8); doc.line(M, 27, W - M, 27);
    // meta: row 1 Client / Period / Reference; row 2 Project (two columns wide, wraps) / Consultant
    const colW = (W - 2 * M) / 3;
    const cell = (k, v, x, y, w) => {
      doc.setFontSize(7); doc.setTextColor(...grey); doc.setFont(F, 'bold'); doc.text(k.toUpperCase(), x, y);
      doc.setFontSize(9.5); doc.setTextColor(...ink); doc.setFont(F, 'normal');
      const lines = doc.splitTextToSize(String(v || '-'), w - 4).slice(0, 3);
      doc.text(lines, x, y + 4.5); return lines.length;
    };
    let my = 34;
    const r1 = Math.max(cell('Client', m.contactName, M, my, colW), cell('Period', `${C.fmtDateNZ(inv.start)} to ${C.fmtDateNZ(inv.end)}`, M + colW, my, colW), cell('Reference', m.reference || '-', M + 2 * colW, my, colW));
    my += 7 + r1 * 4.2;
    const r2 = Math.max(cell('Project', projTitle, M, my, 2 * colW), cell('Consultant', state.settings.consultant, M + 2 * colW, my, colW));
    my += 7 + r2 * 4.2;

    const base = {
      theme: 'plain', margin: { left: M, right: M, top: 16, bottom: 16 },
      styles: { font: F, fontSize: 8, textColor: ink, cellPadding: { top: 1.6, bottom: 1.6, left: 1.5, right: 1.5 }, lineColor: line, lineWidth: { bottom: 0.2 }, valign: 'top' },
      headStyles: { fontSize: 6.8, fontStyle: 'bold', textColor: grey, lineWidth: { bottom: 0.4 }, valign: 'bottom' },
      footStyles: { fontStyle: 'bold', lineWidth: { top: 0.5 }, lineColor: line },
      rowPageBreak: 'avoid', showHead: 'everyPage'
    };
    let y = my + 1;
    // Landscaping: labour or vehicle as single lines (quantity 1 at the total cost)
    const pdfLump = (title, lines) => {
      lines = lines.filter(l => l.amount); if (!lines.length) return;
      if (y > 250) { doc.addPage(); y = 18; }
      doc.setFont(F, 'bold'); doc.setFontSize(10); doc.setTextColor(...ink); doc.text(title, M, y); y += 2;
      doc.autoTable({ ...base, startY: y,
        head: [['Description', 'Qty', 'Unit price', 'Amount']],
        body: lines.map(l => [l.description || '-', hrs(l.quantity), money(l.unitAmount), money(l.amount)]),
        ...(lines.length > 1 ? { foot: [[{ content: 'Total ' + title.toLowerCase(), colSpan: 3 }, money(lines.reduce((a, l) => a + l.amount, 0))]] } : {}),
        columnStyles: { 1: { cellWidth: 12, halign: 'right' }, 2: { cellWidth: 22, halign: 'right' }, 3: { cellWidth: 24, halign: 'right' } },
        didParseCell: c => { if ((c.section === 'head' || c.section === 'foot') && c.column.index >= 1) c.cell.styles.halign = 'right'; }
      });
      y = doc.lastAutoTable.finalY + 8;
    };

    if (inv.sf) {
      const rate = workDays.find(d => d.rate)?.rate || 0;
      const t = { adj: 0, visits: 0, nv: 0, p27: 0, admin: 0, tech: 0, total: 0 };
      const body = workDays.map(d => {
        const a = allocFor(d), total = C.allocTotal(a), check = Math.round((total - n(a.adj)) * 100) / 100;
        t.adj += n(a.adj); t.visits += n(a.visits); t.nv += n(a.nv); t.p27 += n(a.p27); t.admin += n(a.admin); t.tech += n(a.tech); t.total += total;
        return [C.fmtDateNZ(d.date), d.activityText || '-', h(a.adj), h(a.visits), n(a.nv) || '', h(a.p27), h(a.admin), h(a.tech), hrs(total), check ? hrs(check) : '0'];
      });
      const tc = Math.round((t.total - t.adj) * 100) / 100;
      doc.autoTable({ ...base, startY: y,
        head: [['Date', 'Activities', 'Total\nHours', 'Visits', 'No of\nVisits', 'P27', 'Reporting-\nAdmin', 'Technical\nSupport', 'Total', 'Check']],
        body,
        foot: [
          ['Total hours', '', hrs(t.adj), hrs(t.visits), String(t.nv), hrs(t.p27), hrs(t.admin), hrs(t.tech), hrs(t.total), tc ? hrs(tc) : '0'],
          [`At ${money(rate)}/h`, '', money0(t.adj * rate), money0(t.visits * rate), '', money0(t.p27 * rate), money0(t.admin * rate), money0(t.tech * rate), money0(t.total * rate), '']
        ],
        columnStyles: { 0: { cellWidth: 18 }, 1: { cellWidth: 'auto' }, 2: { cellWidth: 14, halign: 'right' }, 3: { cellWidth: 13, halign: 'right' }, 4: { cellWidth: 12, halign: 'right' }, 5: { cellWidth: 12, halign: 'right' }, 6: { cellWidth: 16, halign: 'right' }, 7: { cellWidth: 16, halign: 'right' }, 8: { cellWidth: 13, halign: 'right', fontStyle: 'bold' }, 9: { cellWidth: 11, halign: 'right' } },
        didParseCell: c => {
          if (c.section === 'head' && c.column.index >= 2) c.cell.styles.halign = 'right';
          if (c.section === 'foot') { if (c.column.index >= 2) c.cell.styles.halign = 'right'; if (c.row.index === 1) { c.cell.styles.fontStyle = 'normal'; c.cell.styles.textColor = grey; c.cell.styles.fontSize = 7; c.cell.styles.lineWidth = 0; } }
          if (c.column.index === 9 && c.section !== 'head') c.cell.styles.textColor = c.cell.raw && c.cell.raw !== '0' ? [179, 65, 47] : [46, 125, 79];
        }
      });
    } else if (inv.land && workDays.length) {
      pdfLump('Labour', comp.lines.filter(l => l.kind === 'time'));
    } else if (workDays.length) {
      const head = ['Date', ...(multiProj ? ['Project'] : []), 'Activities', 'Total Hours', 'Rate', 'Amount'];
      const body = workDays.map(d => [C.fmtDateNZ(d.date), ...(multiProj ? [d.project] : []), d.activityText || '-', hrs(d.hours), money(d.rate), money(d.amount)]);
      const off = multiProj ? 1 : 0;
      doc.autoTable({ ...base, startY: y, head: [head], body,
        foot: [['Total time', ...(multiProj ? [''] : []), '', hrs(workDays.reduce((a, x) => a + x.hours, 0)), '', money(workDays.reduce((a, x) => a + x.amount, 0))]],
        columnStyles: { 0: { cellWidth: 20 }, [2 + off]: { cellWidth: 16, halign: 'right' }, [3 + off]: { cellWidth: 20, halign: 'right' }, [4 + off]: { cellWidth: 24, halign: 'right' } },
        didParseCell: c => { if ((c.section === 'head' || c.section === 'foot') && c.column.index >= 2 + off) c.cell.styles.halign = 'right'; }
      });
    }
    if (doc.lastAutoTable) y = doc.lastAutoTable.finalY + 8;

    const mats = inv.land ? includedMats() : [];
    if (mats.length) {
      if (y > 250) { doc.addPage(); y = 18; }
      doc.setFont(F, 'bold'); doc.setFontSize(10); doc.setTextColor(...ink); doc.text('Materials', M, y); y += 2;
      doc.autoTable({ ...base, startY: y,
        head: [['Item', 'Unit', 'Qty', 'Unit price', 'Amount']],
        body: mats.map(mm => { const c = C.matCalc(mm); return [mm.item, mm.unit, hrs(mm.qty), money(c.unitPrice), money(c.total)]; }),
        foot: [[{ content: 'Total materials', colSpan: 4 }, money(matSum(mats))]],
        columnStyles: { 1: { cellWidth: 16 }, 2: { cellWidth: 12, halign: 'right' }, 3: { cellWidth: 22, halign: 'right' }, 4: { cellWidth: 24, halign: 'right' } },
        didParseCell: c => { if ((c.section === 'head' || c.section === 'foot') && c.column.index >= 2) c.cell.styles.halign = 'right'; }
      });
      y = doc.lastAutoTable.finalY + 8;
    }
    if (inv.land && kmDays.length) pdfLump('Vehicle', comp.lines.filter(l => l.kind === 'vehicle'));
    else if (kmDays.length) {
      if (y > 250) { doc.addPage(); y = 18; }
      doc.setFont(F, 'bold'); doc.setFontSize(10); doc.setTextColor(...ink); doc.text('Vehicle', M, y); y += 2;
      doc.autoTable({ ...base, startY: y,
        head: [['Date', ...(multiProj ? ['Project'] : []), 'Trip', 'Km', 'Rate', 'Amount']],
        body: kmDays.map(d => [C.fmtDateNZ(d.date), ...(multiProj ? [d.project] : []), tripFor(d) || '-', String(d.kms), money(d.kms ? d.kmAmt / d.kms : 0), money(d.kmAmt)]),
        foot: [['Total vehicle', ...(multiProj ? [''] : []), '', String(kmDays.reduce((a, x) => a + x.kms, 0)), '', money(kmDays.reduce((a, x) => a + x.kmAmt, 0))]],
        columnStyles: { 0: { cellWidth: 20 }, [multiProj ? 3 : 2]: { cellWidth: 16, halign: 'right' }, [multiProj ? 4 : 3]: { cellWidth: 18, halign: 'right' }, [multiProj ? 5 : 4]: { cellWidth: 24, halign: 'right' } },
        didParseCell: c => { if ((c.section === 'head' || c.section === 'foot') && c.column.index >= (multiProj ? 3 : 2)) c.cell.styles.halign = 'right'; }
      });
      y = doc.lastAutoTable.finalY + 8;
    }

    const others = includedOthers();
    if (others.length) {
      if (y > 250) { doc.addPage(); y = 18; }
      const op = new Set(others.map(o => o.project)).size > 1 || multiProj;
      doc.setFont(F, 'bold'); doc.setFontSize(10); doc.setTextColor(...ink); doc.text('Other', M, y); y += 2;
      const oo = op ? 1 : 0;
      doc.autoTable({ ...base, startY: y,
        head: [['Date', ...(op ? ['Project'] : []), 'Description', 'Qty', 'Unit price', 'Amount']],
        body: others.map(o => [C.fmtDateNZ(o.date), ...(op ? [o.project] : []), o.description || '-', hrs(o.qty), money(+o.unit || 0), money(otherAmt(o))]),
        foot: [['Total other', ...(op ? [''] : []), '', '', '', money(others.reduce((a, o) => a + otherAmt(o), 0))]],
        columnStyles: { 0: { cellWidth: 20 }, [2 + oo]: { cellWidth: 14, halign: 'right' }, [3 + oo]: { cellWidth: 22, halign: 'right' }, [4 + oo]: { cellWidth: 24, halign: 'right' } },
        didParseCell: c => { if ((c.section === 'head' || c.section === 'foot') && c.column.index >= 2 + oo) c.cell.styles.halign = 'right'; }
      });
      y = doc.lastAutoTable.finalY + 8;
    }

    // totals block
    const labour = comp.lines.filter(l => l.kind === 'time' || l.kind === 'alloc').reduce((a, l) => a + l.amount, 0);
    const vehicle = comp.lines.filter(l => l.kind === 'vehicle').reduce((a, l) => a + l.amount, 0);
    const other = comp.lines.filter(l => l.kind === 'manual' || l.kind === 'other').reduce((a, l) => a + l.amount, 0);
    const matAmtP = comp.lines.filter(l => l.kind === 'mat').reduce((a, l) => a + l.amount, 0);
    const rows = [...(labour || !matAmtP ? [['Labour', money(labour)]] : []), ...(matAmtP ? [['Materials', money(matAmtP)]] : []), ...(vehicle ? [['Vehicle', money(vehicle)]] : []), ...(other ? [['Other', money(other)]] : []), ['Subtotal (excl GST)', money(comp.subtotal)], ['GST 15%', money(comp.gst)]];
    if (y > 245) { doc.addPage(); y = 20; }
    const x0 = W - M - 80;
    doc.setFontSize(9); doc.setFont(F, 'normal'); doc.setTextColor(...ink);
    rows.forEach(([k, v]) => { doc.text(k, x0, y); doc.text(v, W - M, y, { align: 'right' }); y += 5.5; });
    doc.setDrawColor(...ink); doc.setLineWidth(0.5); doc.line(x0, y - 2.5, W - M, y - 2.5); y += 3;
    doc.setFont(F, 'bold'); doc.setFontSize(11);
    doc.text('Total (incl GST)', x0, y); doc.text(money(comp.total), W - M, y, { align: 'right' });

    // footer on every page
    const pages = doc.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      doc.setPage(i); doc.setFont(F, 'normal'); doc.setFontSize(7.5); doc.setTextColor(...grey);
      doc.text('Prepared from the Greenspace Consulting timesheet. Times are recorded in 15-minute units.', M, 289);
      doc.text(`Page ${i} of ${pages}`, W - M, 289, { align: 'right' });
    }
    return doc;
  }
  // Save: opens a Save As box (Chrome and Edge) to pick the folder and name; it remembers the last folder.
  // Other browsers: a normal download to the Downloads folder.
  async function downloadPDF() {
    if (!window.jspdf || !window.jspdf.jsPDF) { toast('The PDF tool did not load. Reload the page and try again.'); return; }
    let blob, name;
    try { blob = buildSchedulePDF().output('blob'); name = pdfName(); } catch (e) { console.error(e); toast('Could not build the PDF: ' + e.message, 6000); return; }
    if (window.showSaveFilePicker) {
      try {
        const h = await window.showSaveFilePicker({ suggestedName: name, id: 'gs-schedule-pdf', types: [{ description: 'PDF document', accept: { 'application/pdf': ['.pdf'] } }] });
        const w = await h.createWritable(); await w.write(blob); await w.close();
        toast(`Saved "${h.name}"`, 5000); return;
      } catch (e) {
        if (e && e.name === 'AbortError') return; // Save As box cancelled
        console.warn('Save As not available, downloading instead', e);
      }
    }
    const url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    toast(`Downloaded "${name}". It is in your Downloads folder (Ctrl + J shows it).`, 7000);
  }
  // Open: shows the PDF in a new tab to read or print (the tab keeps working, including its own save button)
  function openPDF() {
    if (!window.jspdf || !window.jspdf.jsPDF) { toast('The PDF tool did not load. Reload the page and try again.'); return; }
    const win = window.open('', '_blank');
    try {
      const url = URL.createObjectURL(new File([buildSchedulePDF().output('blob')], pdfName(), { type: 'application/pdf' }));
      if (win) win.location.href = url; else toast('Your browser blocked the new tab. Allow pop-ups for this site, or use Save PDF.', 6000);
    } catch (e) { if (win) win.close(); console.error(e); toast('Could not build the PDF: ' + e.message, 6000); }
  }
  async function pdfBase64() {
    return buildSchedulePDF().output('datauristring').split(',')[1];
  }
  function printDoc(el) {
    el.classList.add('print-target'); document.body.classList.add('printing-doc');
    const done = () => { el.classList.remove('print-target'); document.body.classList.remove('printing-doc'); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    window.print();
    setTimeout(done, 2000);
  }
  async function copyText(t) {
    try { await navigator.clipboard.writeText(t); toast('Copied'); }
    catch { const ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); toast('Copied'); } catch { toast('Copy is blocked here. Select the text manually.'); } ta.remove(); }
  }

  // ----- Xero -----
  function xeroStatusHTML() {
    const x = state.xero;
    if (!x.checked) return '<span class="chip">Checking Xero ...</span>';
    if (!x.available) return '<span class="chip" title="Creating drafts in Xero works once the app runs on Netlify with the Xero keys set">Xero: available on Netlify</span>';
    if (!x.configured) return '<span class="chip warn">Xero keys not set on Netlify</span>';
    if (!x.connected) return '<span class="chip warn">Xero not connected</span><button class="btn btn-small" id="xeroConnect">Connect Xero</button>';
    return `<span class="chip ok">Xero: ${esc(x.tenantName || 'connected')}</span><button class="btn btn-small btn-quiet" id="xeroConnect">Reconnect</button>`;
  }
  async function checkXero() {
    try {
      const r = await fetch('/api/xero-status', { headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error(r.status);
      const j = await r.json();
      state.xero = { checked: true, available: true, configured: !!j.configured, connected: !!j.connected, tenantName: j.tenantName };
    } catch { state.xero = { checked: true, available: false }; }
    const s = $('#xeroStatus'); if (s && state.view === 'invoicing') route();
  }
  // ----- real Xero invoice numbers for the schedule -----
  // Looks up sales invoices in Xero for this period, then picks the one that matches this invoice
  // (same contact and reference, same total if there are several). Otherwise suggests Xero's next free number.
  const xnums = {};
  const xnumRange = inv => ({ from: inv.start, to: C.addDays(inv.end, 25) });
  function lookupXeroNumbers(rerender) {
    const inv = state.inv; if (!inv || !state.xero.connected) return;
    const r = xnumRange(inv), k = r.from + '|' + r.to;
    if (xnums[k]) { applyXeroNumber(); return; }
    xnums[k] = { loading: true, invoices: [], next: '' };
    fetch(`/api/xero-numbers?from=${r.from}&to=${r.to}`, { headers: { accept: 'application/json' } })
      .then(res => res.json().then(j => { if (!res.ok) throw new Error(j.error || res.status); return j; }))
      .then(j => { xnums[k] = { invoices: j.invoices || [], next: j.next || '' }; })
      .catch(e => { xnums[k] = { error: e.message, invoices: [], next: '' }; })
      .finally(() => { if (state.view === 'invoicing' && state.inv === inv) { applyXeroNumber(); const y = window.scrollY; rerender(); window.scrollTo({ top: y }); } });
  }
  function xeroCandidates() {
    const inv = state.inv, m = inv.meta, r = xnumRange(inv), x = xnums[r.from + '|' + r.to];
    if (!x || x.loading) return null;
    const norm = v => String(v || '').toLowerCase().replace(/^po\s*/, '').replace(/\s+/g, '');
    const sameContact = i => (m.contactId && i.contactId === m.contactId) || norm(i.contactName) === norm(m.contactName);
    const list = x.invoices.filter(sameContact);
    const total = computeInv().total;
    const refMatch = list.filter(i => m.reference && norm(i.reference) === norm(m.reference));
    const exact = (refMatch.length ? refMatch : list).filter(i => Math.abs((+i.total || 0) - total) < 0.01);
    const best = exact.length === 1 ? exact[0] : refMatch.length === 1 ? refMatch[0] : null;
    return { list, refMatch, best, next: x.next, error: x.error };
  }
  function applyXeroNumber() {
    const inv = state.inv; if (!inv || ['typed', 'picked', 'saved', 'xero'].includes(inv.numberSource)) return;
    const c = xeroCandidates(); if (!c) return;
    if (c.best) { inv.meta.number = c.best.number; inv.numberSource = 'matched'; inv.xeroFindNo = c.best.number; }
    else if (c.next && inv.numberSource !== 'matched') { inv.meta.number = c.next; inv.numberSource = 'next'; }
  }
  function xeroNumberHint() {
    const inv = state.inv; if (!state.xero.connected) return '';
    const c = xeroCandidates();
    if (!c) return '<span class="xno-hint">Checking Xero ...</span>';
    if (c.error) return `<span class="xno-hint">Could not check Xero numbers: ${esc(c.error)}</span>`;
    const chip = i => `<button type="button" class="xno${i.number === inv.meta.number ? ' on' : ''}" data-xno="${esc(i.number)}" title="${esc(i.reference || '')} · ${esc(i.date)}">${esc(i.number)} ${money(i.total)}</button>`;
    const shown = c.refMatch.length ? c.refMatch : c.list;
    const src = { matched: 'Matched in Xero', saved: 'Sent from this app', next: 'Not in Xero yet: next free number', picked: 'Picked', typed: 'Typed', xero: 'From Xero' }[inv.numberSource] || '';
    return `<span class="xno-hint">${src ? esc(src) + '. ' : ''}${shown.length ? `In Xero for this contact${c.refMatch.length ? ' and reference' : ''}: ${shown.map(chip).join(' ')}` : (inv.numberSource === 'next' ? '' : `Next free number in Xero: <button type="button" class="xno" data-xno="${esc(c.next)}">${esc(c.next)}</button>`)}</span>`;
  }

  // ----- update an existing Xero invoice -----
  const XSTATUS = { DRAFT: 'Draft', SUBMITTED: 'Awaiting approval', AUTHORISED: 'Awaiting payment', PAID: 'Paid', VOIDED: 'Voided', DELETED: 'Deleted' };
  function savedXeroLink(inv) { return (state.settings.invMeta || {})[invKey(inv)] || {}; }
  function xeroUpdateHTML() {
    const inv = state.inv, x = inv.xeroTarget, saved = savedXeroLink(inv);
    const val = inv.xeroFindNo ?? (x ? x.number : '');
    let card = '';
    if (x) {
      const locked = ['PAID', 'VOIDED', 'DELETED'].includes(x.status) || x.amountPaid > 0 || x.amountCredited > 0;
      card = `<div class="xero-target${locked ? ' locked' : ''}">
        <div><strong>${esc(x.number)}</strong> · ${esc(x.contactName)} · ${esc(XSTATUS[x.status] || x.status)} · ${money(x.total)} incl GST · ${x.lineItems.length} line${x.lineItems.length === 1 ? '' : 's'} in Xero · <a href="${esc(x.url)}" target="_blank" rel="noopener">Open in Xero</a></div>
        ${locked ? `<p class="callout">This invoice is ${x.amountPaid > 0 ? 'part paid' : x.amountCredited > 0 ? 'credited' : (XSTATUS[x.status] || x.status).toLowerCase()} in Xero, so it cannot be updated from here.</p>`
          : `<p class="note">Updating replaces <strong>all</strong> the lines on ${esc(x.number)} with the lines below, along with the contact, reference and dates above.${x.status === 'AUTHORISED' ? ' It is already approved: it stays approved, and if it has been sent, the online copy shows the new version.' : ''} To keep its current lines and change them, use <strong>Load its lines to edit</strong> first.</p>`}
        <div class="add-lines">${locked ? '' : '<button class="btn btn-small" id="xLoad" type="button">Load its lines to edit</button>'}<button class="btn btn-small btn-quiet" id="xClear" type="button">Create a new invoice instead</button></div>
      </div>`;
    } else if (saved.xeroNumber) {
      card = `<p class="note">This invoice was sent to Xero as <strong>${esc(saved.xeroNumber)}</strong>. Find it to update it rather than create another.</p>`;
    }
    return `<div class="xero-update">
      <div class="xero-find"><label class="field"><span>Update an existing Xero invoice</span><input type="text" id="xFindNo" value="${esc(val || (x ? '' : saved.xeroNumber || ''))}" placeholder="Invoice number, e.g. INV-0528"></label>
        <button class="btn btn-small btn-quiet" id="xFind" type="button" ${state.xero.connected ? '' : 'disabled title="Connect Xero first"'}>Find in Xero</button></div>
      ${card}</div>`;
  }
  function wireXeroUpdate(el, rerender) {
    const inv = state.inv, m = inv.meta;
    const keep = () => { const y = window.scrollY; rerender(); window.scrollTo({ top: y }); };
    $('#xFindNo', el).oninput = e => { inv.xeroFindNo = e.target.value; };
    $('#xFindNo', el).onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#xFind', el).click(); } };
    $('#xFind', el).onclick = async () => {
      const no = ($('#xFindNo', el).value || '').trim(); if (!no) { toast('Type the Xero invoice number first.'); return; }
      const b = $('#xFind', el); b.disabled = true; b.textContent = 'Finding ...';
      try {
        const r = await fetch('/api/xero-find?number=' + encodeURIComponent(no), { headers: { accept: 'application/json' } });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(j.error || ('Xero returned ' + r.status));
        inv.xeroTarget = j; inv.xeroFindNo = j.number; m.number = j.number; inv.numberSource = 'xero';
        keep(); toast(`Found ${j.number}. The button below now updates it.`);
      } catch (e) { toast('Could not find it: ' + e.message, 6000); b.disabled = false; b.textContent = 'Find in Xero'; }
    };
    $('#xClear', el)?.addEventListener('click', () => { inv.xeroTarget = null; inv.xeroFindNo = ''; inv.numberSource = 'suggested'; m.number = state.settings.nextInvoiceNumber || ''; applyXeroNumber(); keep(); });
    $('#xLoad', el)?.addEventListener('click', () => {
      const x = inv.xeroTarget; if (!x) return;
      let id = 1;
      const others = includedOthers().map(o => (o.description || '').trim().toLowerCase());
      inv.lines = x.lineItems
        .filter(l => !(others.includes((l.description || '').trim().toLowerCase()) && (l.quantity || l.unitAmount)))
        .filter(l => !(/^other$/i.test((l.description || '').trim()) && !l.quantity && !l.unitAmount && others.length))
        .map(l => !(+l.quantity) && !(+l.unitAmount)
          ? { id: id++, kind: 'heading', project: '', description: l.description, auto: false }
          : { id: id++, kind: 'manual', project: '', description: l.description, quantity0: l.quantity ?? 1, unitAmount0: l.unitAmount ?? 0, accountCode: l.accountCode, taxType: l.taxType });
      inv.assign = {};
      Object.assign(m, { contactName: x.contactName, contactId: x.contactId, reference: x.reference, date: x.date || m.date, due: x.due || m.due, number: x.number }); inv.numberSource = 'xero';
      keep(); toast(`Loaded ${x.lineItems.length} lines from ${x.number}. Edit them, then click Update ${x.number} in Xero. Reset lines goes back to the timesheet lines.`, 7000);
    });
  }

  async function createInXero() {
    const inv = state.inv, m = inv.meta, x = inv.xeroTarget;
    const comp = computeInv();
    if (!m.contactName) { toast('Add the Xero contact first.'); return; }
    const label = x ? `Update ${x.number} in Xero` : 'Create draft in Xero';
    const btn = $('#xeroCreate'); btn.disabled = true; btn.textContent = x ? 'Updating ...' : 'Creating draft ...';
    const out = $('#invResult');
    try {
      const payload = C.xeroPayload(invForExport(), comp, state.settings);
      let attachment = null;
      if (!x && state.settings.attachPdf && window.jspdf) { try { attachment = { fileName: pdfName(), base64: await pdfBase64() }; } catch (e) { console.warn('PDF for attachment failed', e); } }
      const r = await fetch('/api/xero-invoice', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ invoice: payload, attachment, invoiceId: x ? x.invoiceId : undefined }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || ('Xero returned ' + r.status));
      markInvoiced(j.invoiceNumber, j.total);
      // remember which Xero invoice this one is, so it can be found and updated later
      state.settings.invMeta = state.settings.invMeta || {};
      state.settings.invMeta[invKey(inv)] = Object.assign({}, state.settings.invMeta[invKey(inv)], { xeroId: j.invoiceId, xeroNumber: j.invoiceNumber });
      saveSettings();
      if (j.invoiceNumber) { m.number = j.invoiceNumber; inv.numberSource = 'xero'; inv.xeroFindNo = j.invoiceNumber; }
      for (const k in xnums) delete xnums[k];
      if (x) { x.total = j.total; x.status = j.status || x.status; x.lineItems = payload.LineItems.map(l => ({ description: l.Description, quantity: l.Quantity ?? null, unitAmount: l.UnitAmount ?? null, accountCode: l.AccountCode || '', taxType: l.TaxType || '' })); }
      inv.result = x
        ? `<p><span class="chip ok">Updated</span> ${esc(j.invoiceNumber || x.number)} now totals ${money(j.total ?? comp.total)}. <a href="${esc(j.url)}" target="_blank" rel="noopener">Open in Xero</a></p>`
        : `<p><span class="chip ok">Draft created</span> ${esc(j.invoiceNumber || '')} for ${money(j.total ?? comp.total)}${j.attached ? ', schedule attached' : ''}. <a href="${esc(j.url)}" target="_blank" rel="noopener">Open in Xero</a></p>`;
      toast(x ? `${x.number} updated in Xero` : `Draft ${j.invoiceNumber || ''} created in Xero. Save the PDF now so it shows this number.`, 6000);
      route();
    } catch (e) {
      out.innerHTML = `<p class="callout">Xero did not accept ${x ? 'the update' : 'the draft'}: ${esc(e.message)}</p>`;
    } finally { btn.disabled = false; btn.textContent = label; }
  }



  // ======================================================================
  // MATERIALS (landscaping client materials and subcontractors)
  // ======================================================================
  function renderMaterials(el) {
    const cfg = state.config, s = state.settings, tiers = s.tiers;
    cfg.materials = cfg.materials || [];
    const landClients = [...new Set([...cfg.projects.filter(p => p.project === 'Landscaping').map(p => p.client), ...cfg.materials.map(m => m.client)])].sort((a, b) => a.localeCompare(b));
    if (!state.matClient || !landClients.includes(state.matClient)) state.matClient = landClients.find(c => cfg.materials.some(m => m.client === c && !m.invoice)) || landClients[0] || '';
    const show = state.matShow || 'open';
    const list = cfg.materials.filter(m => m.client === state.matClient && (show === 'all' || !m.invoice)).sort((a, b) => (b.date + a.item).localeCompare(a.date + b.item));
    const tierOpts = v => { const opts = [['A', tiers.A], ['B', tiers.B], ['C', tiers.C], ['D', tiers.D], ['0', 0]]; const known = opts.some(([, x]) => Math.abs(x - v) < 1e-9);
      return opts.map(([k, x]) => `<option value="${x}" ${Math.abs(x - v) < 1e-9 ? 'selected' : ''}>${k === '0' ? 'No margin' : 'Tier ' + k} (${Math.round(x * 100)}%)</option>`).join('') + (known ? '' : `<option value="${v}" selected>Other (${Math.round(v * 1000) / 10}%)</option>`) + '<option value="custom">Other ...</option>'; };
    const T = { cost: 0, sell: 0, margin: 0, incl: 0 };
    // Sites: a client with more than one project (e.g. one per address) can tag each item to a site
    const sites = projectsFor(state.matClient);
    const showSite = sites.length > 1 || list.some(m => m.project);
    const siteSel = m => `<td><select data-mf="project" aria-label="Site" style="min-width:11em"><option value="" ${m.project ? '' : 'selected'}>Any site</option>${[...new Set([...sites, m.project].filter(Boolean))].map(p => `<option ${p === m.project ? 'selected' : ''}>${esc(p)}</option>`).join('')}</select></td>`;
    const rowsH = list.map(m => { const c = C.matCalc(m); T.cost += c.costTotal; T.sell += c.total; T.margin += c.marginTotal; T.incl += c.totalIncl;
      return `<tr data-mid="${esc(m.id)}">
        <td><button class="btn btn-danger btn-small mat-del" data-mdel="${esc(m.id)}" aria-label="Delete ${esc(m.item)}" title="Delete this line">Delete</button></td>
        <td><input type="month" data-mf="date" value="${esc(m.date.slice(0, 7))}" aria-label="Month"></td>
        <td><input type="text" data-mf="item" value="${esc(m.item)}" aria-label="Item"></td>${showSite ? siteSel(m) : ''}
        <td><input type="text" data-mf="supplier" value="${esc(m.supplier)}" list="supplierList" aria-label="Supplier"></td>
        <td><input type="text" data-mf="unit" value="${esc(m.unit)}" aria-label="Unit" style="width:5em"></td>
        <td><input type="number" step="any" data-mf="qty" value="${m.qty}" aria-label="Quantity" style="width:5.5em;text-align:right"></td>
        <td><input type="number" step="0.01" data-mf="cost" value="${C.round2(m.cost)}" aria-label="Cost per unit" style="width:6.5em;text-align:right"></td>
        <td><select data-mf="margin" aria-label="Margin">${tierOpts(+m.margin || 0)}</select></td>
        <td class="num">${money(c.unitPrice)}</td><td class="num"><strong>${money(c.total)}</strong></td><td class="num muted">${money(c.marginTotal)}</td>
        <td>${m.invoice ? `<span class="chip ok">${esc(m.invoice)}</span> <button class="btn btn-small btn-quiet" data-unbill="${esc(m.id)}" title="Make this item available to invoice again">Undo</button>` : '<span class="chip warn">To invoice</span>'}</td>
      </tr>`; }).join('');
    const suppliers = [...new Set(cfg.materials.map(m => m.supplier).filter(Boolean))].sort();

    el.innerHTML = `
      <div class="view-head">
        <div><div class="label">Landscaping</div><h1>${esc(state.matClient || 'Landscaping')}</h1></div>
        <div class="controls">
          <select id="mClient" aria-label="Client">${landClients.map(c => { const open = cfg.materials.filter(m => m.client === c && !m.invoice).length; return `<option value="${esc(c)}" ${c === state.matClient ? 'selected' : ''}>${esc(c)}${open ? ` (${open} to invoice)` : ''}</option>`; }).join('')}</select>
          <div class="seg" role="group" aria-label="Show"><button id="mOpen" aria-pressed="${show === 'open'}">Not yet invoiced</button><button id="mAll" aria-pressed="${show === 'all'}">All</button></div>
        </div>
      </div>
      <div class="kpis">
        <div class="kpi lead"><span class="label">To charge (excl GST)</span><span class="value">${money0(T.sell)}</span><span class="sub">${money(T.incl)} incl GST</span></div>
        <div class="kpi"><span class="label">Cost</span><span class="value">${money0(T.cost)}</span><span class="sub">${list.length} item${list.length === 1 ? '' : 's'}</span></div>
        <div class="kpi"><span class="label">Margin</span><span class="value">${money0(T.margin)}</span><span class="sub">${T.sell ? Math.round(T.margin / T.sell * 100) : 0}% of sell price</span></div>
      </div>
      <div class="panel">
        <div class="panel-head"><h2>Materials and subcontractors</h2>
          <div class="add-lines" style="margin:0"><button class="btn" id="mAdd">+ Add item</button><button class="btn btn-quiet" id="mPrep" ${list.some(m => !m.invoice) ? '' : 'disabled'}>Prepare invoice</button></div></div>
        ${list.some(m => !m.invoice) ? `<form id="mBulk" class="add-lines" style="margin:0 0 12px;align-items:end">
          <label class="field"><span>Already billed? Items up to</span><input type="month" id="mBulkTo" value="${esc(list.filter(m => !m.invoice).map(m => m.date.slice(0, 7)).sort().slice(-1)[0] || '')}"></label>
          <label class="field"><span>Invoice number</span><input type="text" id="mBulkNo" placeholder="e.g. INV-0520" style="width:9em"></label>
          <button class="btn btn-small btn-quiet" type="submit">Mark as invoiced</button></form>` : ''}
        ${showSite ? `<p class="note">Pick the site for each item so it goes on that site's invoice. Items left on "Any site" go on any invoice for ${esc(state.matClient)}.</p>` : ''}
        <div class="table-wrap"><table class="setup-table mat-table">
          <thead><tr><th></th><th>Month</th><th>Item</th>${showSite ? '<th>Site</th>' : ''}<th>Supplier</th><th>Unit</th><th class="num">Qty</th><th class="num">Cost $ (unit)</th><th>Margin</th><th class="num">Unit price</th><th class="num">Total excl GST</th><th class="num">Margin $</th><th>Invoice</th></tr></thead>
          <tbody>${rowsH || `<tr><td colspan="${showSite ? 13 : 12}" class="muted">No ${show === 'open' ? 'uninvoiced ' : ''}materials for ${esc(state.matClient)}. Use Add item, or bring them in from the workbook below.</td></tr>`}</tbody>
          <tfoot><tr><td></td><td colspan="${showSite ? 8 : 7}">Total</td><td class="num">${money(T.sell)}</td><td class="num">${money(T.margin)}</td><td></td></tr></tfoot>
        </table></div>
        <datalist id="supplierList">${suppliers.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
      </div>
      <div class="grid-2">
        <div class="panel" style="display:grid;gap:10px;align-content:start">
          <h2>Margin tiers</h2>
          <div class="add-lines" style="margin:0">${['A', 'B', 'C', 'D'].map(k => `<label class="field"><span>Tier ${k} %</span><input type="number" min="0" step="0.5" data-tier="${k}" value="${Math.round(tiers[k] * 1000) / 10}" style="width:6em"></label>`).join('')}</div>
          <p class="note">Changing a tier updates the choices for new items. Items keep the margin they were given.</p>
        </div>
        <div class="panel" style="display:grid;gap:10px;align-content:start">
          <h2>Bring in from the workbook</h2>
          <p class="note">Reads every client tab with Month, ITEM, Supplier, Unit, Quantity, Cost and Margin columns. Replaces items previously brought in from the workbook; items added in the app are kept.</p>
          <div><label class="btn btn-quiet" for="matFile">Choose workbook</label><input type="file" id="matFile" accept=".xlsx,.xlsm" hidden></div>
        </div>
      </div>`;

    const rerender = () => { const y = window.scrollY; renderMaterials(el); window.scrollTo({ top: y }); };
    const save = () => { refreshInv(); saveSettings(); };
    $('#mClient').onchange = e => { state.matClient = e.target.value; rerender(); };
    $('#mOpen').onclick = () => { state.matShow = 'open'; rerender(); };
    $('#mAll').onclick = () => { state.matShow = 'all'; rerender(); };
    $('#mAdd').onclick = () => {
      const last = cfg.materials.filter(m => m.client === state.matClient).slice(-1)[0];
      cfg.materials.push({ id: C.uid(), client: state.matClient, date: C.monthKey(todayISO()) + '-01', item: '', supplier: last ? last.supplier : '', unit: 'Ea', qty: 1, cost: 0, margin: tiers.A, source: 'app', invoice: '' });
      save(); rerender(); const first = el.querySelector('tbody [data-mf="item"]'); if (first) first.focus();
    };
    $('#mPrep').onclick = () => {
      const open = cfg.materials.filter(m => m.client === state.matClient && !m.invoice).map(m => m.date).sort();
      startInvoice(state.matClient, [], C.monthStart(C.monthKey(open[0])), C.monthEnd(C.monthKey(open[open.length - 1]))); state.inv.land = true; state.inv.sf = false; rebuildInvoice(false); go('invoicing');
    };
    $$('[data-mf]', el).forEach(inp => inp.onchange = () => {
      const m = cfg.materials.find(x => x.id === inp.closest('tr').dataset.mid); if (!m) return;
      const f = inp.dataset.mf; let v = inp.value;
      if (f === 'margin' && v === 'custom') { inp.outerHTML = `<input type="number" step="0.5" data-mf="marginPct" value="${Math.round(m.margin * 1000) / 10}" style="width:5em" aria-label="Margin percent">`; const ni = el.querySelector('[data-mf="marginPct"]'); ni.focus(); ni.onchange = () => { m.margin = (+ni.value || 0) / 100; save(); rerender(); }; return; }
      if (f === 'date') m.date = (v || C.monthKey(todayISO())) + '-01';
      else if (f === 'qty' || f === 'cost' || f === 'margin') m[f] = +v || 0;
      else m[f] = v.trim();
      save(); rerender();
    });
    $$('[data-mdel]', el).forEach(b => b.onclick = () => {
      if (!b.dataset.armed) { b.dataset.armed = '1'; b.textContent = 'Confirm delete'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = 'Delete'; } }, 4000); return; }
      cfg.materials = cfg.materials.filter(x => x.id !== b.dataset.mdel); save(); rerender(); toast('Item deleted');
    });
    $$('[data-unbill]', el).forEach(b => b.onclick = () => { const m = cfg.materials.find(x => x.id === b.dataset.unbill); if (m) { m.invoice = ''; save(); rerender(); } });
    $('#mBulk')?.addEventListener('submit', e => {
      e.preventDefault();
      const to = $('#mBulkTo').value, no = $('#mBulkNo').value.trim();
      if (!to || !no) { toast('Choose the month and enter the invoice number.'); return; }
      let n = 0; cfg.materials.forEach(m => { if (m.client === state.matClient && !m.invoice && m.date.slice(0, 7) <= to) { m.invoice = no; n++; } });
      save(); rerender(); toast(`${n} item${n === 1 ? '' : 's'} marked as ${no}`);
    });
    $$('[data-tier]', el).forEach(inp => inp.onchange = () => { tiers[inp.dataset.tier] = (+inp.value || 0) / 100; save(); rerender(); toast('Tier saved'); });
    $('#matFile').onchange = async e => {
      const file = e.target.files[0]; e.target.value = ''; if (!file) return;
      try {
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const sheets = {}; for (const n of wb.SheetNames) sheets[n] = XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1, raw: true, defval: null });
        const mats = C.parseMaterials(sheets);
        // keep invoice stamps for items already invoiced in the app
        const stamp = new Map(cfg.materials.filter(m => m.source === 'workbook' && m.invoice).map(m => [m.client + '|' + m.date + '|' + m.item + '|' + m.qty, m.invoice]));
        mats.forEach(m => { const k = m.client + '|' + m.date + '|' + m.item + '|' + m.qty; if (stamp.has(k)) m.invoice = stamp.get(k); });
        cfg.materials = cfg.materials.filter(m => m.source !== 'workbook').concat(mats);
        save(); rerender(); toast(`Brought in ${mats.length} items from ${file.name}`, 4000);
      } catch (err) { toast('Could not read the workbook: ' + err.message, 6000); }
    };
  }

  // ======================================================================
  // SETUP
  // ======================================================================
  function allProjectKeys() { return [...new Set([...state.config.projects.map(p => p.client + '|' + p.project), ...state.data.rows.filter(r => r.client).map(r => r.client + '|' + r.project)])].sort((a, b) => a.localeCompare(b)); }
  function allClientCodes() { return [...new Set([...clientsList(), ...state.data.rows.map(r => r.client).filter(Boolean)])].sort((a, b) => a.localeCompare(b)); }
  // Move everything held under client code `from` to client code `to` (merge, or rename when `to` is new).
  async function mergeClient(from, to) {
    const cfg = state.config, s = state.settings;
    const moveKeys = obj => {
      if (!obj) return;
      for (const k of Object.keys(obj)) {
        if (!k.startsWith(from + '|')) continue;
        const nk = to + k.slice(from.length);
        if (obj[nk] && typeof obj[nk] === 'object') obj[nk] = Object.assign({}, obj[k], Object.fromEntries(Object.entries(obj[nk]).filter(([, v]) => v !== '' && v !== null && v !== undefined)));
        else if (!(nk in obj)) obj[nk] = obj[k];
        delete obj[k];
      }
    };
    cfg.projects = cfg.projects.filter(p => p.client !== from || !cfg.projects.some(q => q.client === to && q.project === p.project));
    cfg.projects.forEach(p => { if (p.client === from) p.client = to; });
    moveKeys(s.projects); moveKeys(s.dayEdits); moveKeys(s.invMeta);
    for (const list of [s.invoiced, cfg.materials, cfg.otherItems, cfg.archivedMaterials]) (list || []).forEach(x => { if (x && x.client === from) x.client = to; });
    s.nonBillable = s.nonBillable.map(c => c === from ? to : c).filter((c, i, a) => a.indexOf(c) === i);
    state.inv = null;
    clearTimeout(cfgTimer); await track(db.saveConfig(state.config));
    if (state.saveError) throw new Error(state.saveError);
    let moved = 0;
    for (const d of [...new Set(state.data.rows.filter(r => r.client === from).map(r => r.date))].sort()) {
      state.data.rows.forEach(r => { if (r.date === d && r.client === from) { r.client = to; moved++; } });
      await saveDay(d);
      if (state.saveError) throw new Error(state.saveError + ' (reload the page, then merge again)');
    }
    return moved;
  }
  // Move one project (client code + project name) to a new client code and/or project name.
  // Moves timesheet entries, the project and rate, billing set-up, schedule edits, invoice headers, invoice records and Other items.
  async function moveProject(fc, fp, tc, tp) {
    const cfg = state.config, s = state.settings, fromK = fc + '|' + fp, toK = tc + '|' + tp;
    // project list and rate (if the new name already exists, it keeps its own rate)
    if (cfg.projects.some(p => p.client === tc && p.project === tp)) cfg.projects = cfg.projects.filter(p => !(p.client === fc && p.project === fp));
    else cfg.projects.forEach(p => { if (p.client === fc && p.project === fp) { p.client = tc; p.project = tp; } });
    // billing set-up: the moved project's set-up wins over any default for the new name
    if (s.projects[fromK]) { s.projects[toK] = Object.assign({}, s.projects[toK] || {}, s.projects[fromK]); delete s.projects[fromK]; }
    // schedule day edits: client|project|date
    for (const k of Object.keys(s.dayEdits || {})) if (k.startsWith(fromK + '|')) { const nk = toK + k.slice(fromK.length); if (!(nk in s.dayEdits)) s.dayEdits[nk] = s.dayEdits[k]; delete s.dayEdits[k]; }
    // invoice header edits: client|p1+p2|start|end. When the client changes, the moved project leaves any shared record
    // and joins a record already moved to the new client for the same period (so a two-project invoice stays one invoice).
    for (const k of Object.keys(s.invMeta || {})) {
      const [c, projs, ...rest] = k.split('|'); if (c !== fc) continue;
      const list = projs.split('+'); if (!list.includes(fp)) continue;
      const meta = s.invMeta[k]; delete s.invMeta[k];
      if (tc === fc) { const nk = [tc, [...new Set(list.map(x => x === fp ? tp : x))].sort().join('+'), ...rest].join('|'); if (!(nk in s.invMeta)) s.invMeta[nk] = meta; continue; }
      const left = list.filter(x => x !== fp); if (left.length) s.invMeta[[fc, left.join('+'), ...rest].join('|')] = meta;
      const tail = rest.join('|'), prior = Object.keys(s.invMeta).find(x => x.startsWith(tc + '|') && x.split('|').slice(2).join('|') === tail);
      const joined = prior ? [...new Set([...prior.split('|')[1].split('+'), tp])].sort().join('+') : tp;
      const pm = prior ? s.invMeta[prior] : meta; if (prior) delete s.invMeta[prior];
      s.invMeta[[tc, joined, ...rest].join('|')] = pm;
    }
    // invoice records, joined the same way
    for (const i of (s.invoiced || []).slice()) {
      if (i.client !== fc || !(i.projects || []).includes(fp)) continue;
      if (tc === fc) { i.projects = [...new Set(i.projects.map(x => x === fp ? tp : x))]; continue; }
      const same = x => x !== i && x.client === tc && x.month === i.month && (x.start || '') === (i.start || '') && (x.end || '') === (i.end || '') && (x.number || '') === (i.number || '');
      const prior = s.invoiced.find(same);
      if (prior) { if (!prior.projects.includes(tp)) prior.projects.push(tp); }
      else if (i.projects.length > 1) s.invoiced.push(Object.assign({}, i, { client: tc, projects: [tp] }));
      if (i.projects.length > 1) i.projects = i.projects.filter(x => x !== fp);
      else if (prior) s.invoiced.splice(s.invoiced.indexOf(i), 1);
      else { i.client = tc; i.projects = [tp]; }
    }
    (cfg.otherItems || []).forEach(o => { if (o.client === fc && o.project === fp) { o.client = tc; o.project = tp; } });
    state.inv = null;
    clearTimeout(cfgTimer); await track(db.saveConfig(state.config));
    if (state.saveError) throw new Error(state.saveError);
    let moved = 0;
    for (const d of [...new Set(state.data.rows.filter(r => r.client === fc && r.project === fp).map(r => r.date))].sort()) {
      state.data.rows.forEach(r => { if (r.date === d && r.client === fc && r.project === fp) { r.client = tc; r.project = tp; moved++; } });
      await saveDay(d);
      if (state.saveError) throw new Error(state.saveError + ' (reload the page, then move again)');
    }
    return moved;
  }
  function renderSetup(el) {
    const s = state.settings, cfg = state.config;
    const used = new Map();
    for (const r of state.data.rows) if (r.client) used.set(r.client + '|' + r.project, (used.get(r.client + '|' + r.project) || 0) + r.hours);
    const billKeys = [...new Set([...Object.keys(s.projects), ...[...used.keys(), ...cfg.projects.map(p => p.client + '|' + p.project)].filter(k => isBillable(k.split('|')[0]))])].sort();
    const contacts = Object.keys(s.contacts).sort();
    const projects = cfg.projects.slice().sort((a, b) => (a.client + a.project).localeCompare(b.client + b.project));
    const t = todayISO();
    const tMonths = []; for (let m = C.monthKey(s.fromDate || '2026-09-01'); m <= C.addMonths(C.monthKey(t), 12); m = C.addMonths(m, 1)) tMonths.push(m);

    el.innerHTML = `
      <div class="view-head"><div><div class="label">Setup</div><h1>Rates, targets and billing</h1></div></div>

      <div class="grid-2">
        <div class="panel">
          <div class="panel-head"><h2>Clients, projects and rates</h2><span class="note">Rate per hour, excl GST. Changing a rate applies to new entries.</span></div>
          <div class="table-wrap" style="max-height:520px;overflow:auto"><table class="setup-table">
            <thead><tr><th>Client</th><th>Project</th><th class="num">Rate $/h</th><th class="num">Hours</th><th></th></tr></thead>
            <tbody>${projects.map(p => { const i = cfg.projects.indexOf(p); return `<tr>
              <td class="key">${esc(p.client)}</td><td>${esc(p.project)}</td>
              <td><input type="number" min="0" step="0.5" data-rate-i="${i}" value="${p.rate}" aria-label="Rate for ${esc(p.client + ' ' + p.project)}" style="text-align:right"></td>
              <td class="num muted">${used.has(p.client + '|' + p.project) ? hrs(used.get(p.client + '|' + p.project)) : ''}</td>
              <td>${used.has(p.client + '|' + p.project) ? '' : `<button class="btn btn-danger btn-small" data-rm-i="${i}" aria-label="Remove ${esc(p.client + ' ' + p.project)}">Remove</button>`}</td></tr>`; }).join('')}</tbody>
          </table></div>
          <form id="addProj" class="add-lines" style="align-items:end">
            <label class="field"><span>Client code</span><input type="text" id="npClient" list="clientCodes" required style="width:9em"></label>
            <label class="field"><span>Project</span><input type="text" id="npProject" required style="width:12em"></label>
            <label class="field"><span>Rate</span><input type="number" id="npRate" min="0" step="0.5" value="150" style="width:6em"></label>
            <button class="btn btn-small" type="submit">Add project</button>
          </form>
          <datalist id="clientCodes">${clientsList().map(c => `<option value="${esc(c)}">`).join('')}</datalist>
          <h3 style="margin-top:16px">Merge or rename a client</h3>
          <p class="note">Moves every timesheet entry, project, rate, billing set-up, invoice record, material and Other item from one client code to another. Where both clients have a project with the same name, the hours join together and the second client's rate and billing are kept. Type a new code to rename.</p>
          <form id="mergeCli" class="add-lines" style="align-items:end">
            <label class="field"><span>Move client</span><select id="mgFrom" style="width:12em">${allClientCodes().map(c => `<option>${esc(c)}</option>`).join('')}</select></label>
            <label class="field"><span>Into client</span><input type="text" id="mgTo" list="clientCodes" required style="width:12em"></label>
            <button class="btn btn-small" type="submit" id="mgBtn">Merge</button>
          </form>
          <p class="note" id="mgInfo"></p>
          <h3 style="margin-top:16px">Move or rename a project</h3>
          <p class="note">Moves one project's timesheet entries, rate, billing set-up, schedule edits, invoice records and Other items to a new client code and/or project name. Rates and amounts already entered do not change.</p>
          <form id="moveProj" class="add-lines" style="align-items:end">
            <label class="field"><span>Project</span><select id="mpFrom" style="width:16em">${allProjectKeys().map(k => `<option value="${esc(k)}">${esc(k.replace('|', ' | '))}</option>`).join('')}</select></label>
            <label class="field"><span>New client code</span><input type="text" id="mpClient" list="clientCodes" required style="width:9em"></label>
            <label class="field"><span>New project name</span><input type="text" id="mpProject" required style="width:14em"></label>
            <button class="btn btn-small" type="submit" id="mpBtn">Move</button>
          </form>
          <p class="note" id="mpInfo"></p>
        </div>

        <div class="panel" style="grid-column:1 / -1">
          <div class="panel-head"><h2>Monthly targets</h2><span class="note">Working days are the weekdays in the month. Net working days set the daily target.</span></div>
          <div class="table-wrap" style="max-height:520px;overflow:auto"><table class="setup-table">
            <thead><tr><th>Month</th><th class="num">Target $</th><th class="num">Working days</th><th class="num">Stats</th><th class="num">Sick</th><th class="num">Annual Leave</th><th class="num">Net working days</th><th class="num">$ per day</th><th>Daily plan</th></tr></thead>
            <tbody>${tMonths.map(m => { const x = targetParts(m); const day = (f, v, l) => `<td><input type="number" min="0" step="0.5" data-tg="${m}" data-f="${f}" value="${v || ''}" placeholder="0" style="text-align:right;width:4.5em" aria-label="${l} in ${C.monthLabel(m)}"></td>`; return `<tr>
              <td class="key">${C.monthLabel(m)}</td>
              <td><input type="number" min="0" step="100" data-tg="${m}" data-f="target" value="${x.target || ''}" style="text-align:right" aria-label="Target for ${C.monthLabel(m)}"></td>
              <td class="num">${x.wd}</td>
              ${day('stats', x.stats, 'Stat days').replace('<td>', `<td title="${esc(x.hols.map(h => C.fmtDateNZ(h.date) + ' ' + h.name).join('\n') || 'No public holidays on weekdays')}">`)}${day('sick', x.sick, 'Sick days')}${day('leave', x.leave, 'Annual leave days')}
              <td class="num"><strong>${hrs(x.net)}</strong></td>
              <td class="num">${(() => { const pl = (cfg.targets[m] || {}).plan, tot = pl ? planTotal(pl) : x.net; return x.target && tot ? money0(x.target / tot) + (pl ? ' avg' : '') : ''; })()}</td>
              <td>${(cfg.targets[m] || {}).plan ? `<button class="btn btn-small" data-plan="${m}">Edit plan</button> <span class="chip ok">${hrs(planTotal(cfg.targets[m].plan))} days</span>` : `<button class="btn btn-small btn-quiet" data-plan="${m}">Plan days</button>`}</td></tr>`; }).join('')}</tbody>
          </table></div>
          ${state.planMonth ? planHTML(state.planMonth) : ''}
          <div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:12px"><label class="field" style="max-width:220px"><span>Mileage rate $/km</span><input type="number" min="0" step="0.01" id="sMileage" value="${cfg.mileageRate}"></label>
          <label class="field" style="max-width:220px"><span>Landscaping mileage $/km</span><input type="number" min="0" step="0.01" id="sLandMileage" value="${cfg.landMileageRate}"></label></div>
          <p class="note">Landscaping mileage applies to Landscaping projects and any project set to the Landscaping schedule, except months already invoiced.</p>
        </div>
      </div>

      <div class="panel">
        <div class="panel-head"><h2>Who each project is billed to</h2><span class="note">Fills the draft invoice. "Client|*" covers every project for that client. Use {month} in a heading to insert the invoice month.</span></div>
        <div class="table-wrap"><table class="setup-table">
          <thead><tr><th>Client | Project</th><th>Xero contact</th><th>Reference / PO</th><th>Invoice heading</th><th>Due</th><th>Schedule</th></tr></thead>
          <tbody>${billKeys.map(k => { const p = s.projects[k] || { contact: '', reference: '', header: '', due: '20th' }, all = s.projects[k.split('|')[0] + '|*'] || {}, ph = f => !s.projects[k] && all[f] ? ` placeholder="${esc(all[f])}"` : ''; return `<tr data-key="${esc(k)}">
            <td class="key">${esc(k.replace('|', ' | '))}${p.check ? ' <span class="chip warn">check</span>' : ''}</td>
            <td><input type="text" data-f="contact" value="${esc(p.contact)}"${ph('contact')} list="contactList2" aria-label="Xero contact for ${esc(k)}"></td>
            <td><input type="text" data-f="reference" value="${esc(p.reference)}"${ph('reference')} aria-label="Reference for ${esc(k)}"></td>
            <td><input type="text" data-f="header" value="${esc(p.header)}"${ph('header')} aria-label="Heading for ${esc(k)}"></td>
            <td><select data-f="due" aria-label="Due date rule for ${esc(k)}">${[['20th', '20th of next month'], ['7', '7 days'], ['3', '3 days'], ['2', '2 days'], ['14', '14 days'], ['30', '30 days']].map(([v, tx]) => `<option value="${v}" ${String(p.due) === v ? 'selected' : ''}>${tx}</option>`).join('')}</select></td>
            <td><select data-f="schedule" aria-label="Schedule type for ${esc(k)}"><option value="">Standard</option><option value="sf" ${p.schedule === 'sf' ? 'selected' : ''}>Sports fields</option><option value="land" ${p.schedule === 'land' ? 'selected' : ''}>Landscaping</option></select></td></tr>`; }).join('')}</tbody>
        </table></div>
        <datalist id="contactList2">${contacts.map(c => `<option value="${esc(c)}">`).join('')}</datalist>
      </div>

      <div class="grid-2">
        <div class="panel" style="display:grid;gap:12px;align-content:start">
          <h2>Invoice defaults</h2>
          <label class="field"><span>Consultant name on invoice lines</span><input type="text" id="sConsultant" value="${esc(s.consultant)}"></label>
          <label class="field"><span>Next invoice number</span><input type="text" id="sNext" value="${esc(s.nextInvoiceNumber)}"></label>
          <label class="field"><span>Sales account code</span><input type="text" id="sAcct" value="${esc(s.accountCode)}"></label>
          <label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="sAttach" ${s.attachPdf ? 'checked' : ''}> Attach the Schedule of Works PDF to Xero drafts</label>
          <label class="field"><span>Not invoiced (internal time), comma separated</span><input type="text" id="sNonBill" value="${esc(s.nonBillable.join(', '))}"></label>
          <h3 style="margin-top:6px">Xero contacts</h3>
          <div class="table-wrap"><table><thead><tr><th>Name</th><th>Contact ID</th></tr></thead>
            <tbody>${contacts.map(c => `<tr><td>${esc(c)}</td><td class="mono" style="font-size:.75rem">${esc(s.contacts[c])}</td></tr>`).join('')}</tbody></table></div>
        </div>
        <div class="panel" style="display:grid;gap:12px;align-content:start">
          <h2>Your data</h2>
          <p class="note">${state.data.rows.length.toLocaleString()} timesheet entries${state.data.rows.length ? `, ${C.fmtDateLong(state.data.rows[0].date)} to ${C.fmtDateLong(state.data.rows[state.data.rows.length - 1].date)}` : ''}. ${db.mode === 'server' ? 'Stored on your Netlify site.' : 'Stored in this browser only (the database works once the app runs on Netlify).'}${s.importedFile ? ` Imported from ${esc(s.importedFile)} on ${new Date(s.importedAt).toLocaleDateString('en-NZ')}.` : ''}</p>
          <div class="add-lines">
            <button class="btn btn-small" id="xlsxBtn">Download timesheet (Excel)</button>
            <button class="btn btn-small btn-quiet" id="backupBtn">Download full backup</button>
          </div>
          <h3 style="margin-top:6px">Import from the workbook</h3>
          <p class="note">Replaces app entries from the chosen date onward with the workbook's Timesheet. Entries before that date are kept, and a backup is saved first. Use this once to bring your history across.</p>
          <div class="add-lines" style="align-items:end">
            <label class="field"><span>Replace entries from</span><input type="date" id="impFrom" value="${esc(s.fromDate || '2026-09-01')}"></label>
            <label class="btn btn-small btn-quiet" for="fileInput">Choose workbook</label>
          </div>
        </div>
      </div>`;

    const saved = () => { refreshInv(); saveSettings(); };
    $$('[data-rate-i]', el).forEach(inp => inp.onchange = () => { cfg.projects[+inp.dataset.rateI].rate = +inp.value || 0; saved(); toast('Rate saved'); });
    $$('[data-rm-i]', el).forEach(b => b.onclick = () => { cfg.projects.splice(+b.dataset.rmI, 1); saved(); renderSetup(el); toast('Project removed'); });
    $('#addProj').onsubmit = e => {
      e.preventDefault();
      const client = $('#npClient').value.trim(), project = $('#npProject').value.trim();
      if (!client || !project) return;
      if (cfg.projects.some(p => p.client === client && p.project === project)) { toast('That project already exists.'); return; }
      cfg.projects.push({ client, project, rate: +$('#npRate').value || 0 });
      saved(); renderSetup(el); toast(`Added ${client} | ${project}`);
    };
    const mgInfo = () => {
      const from = $('#mgFrom').value, to = $('#mgTo').value.trim(), n = state.data.rows.filter(r => r.client === from);
      const btn = $('#mgBtn'); delete btn.dataset.armed; btn.textContent = 'Merge';
      $('#mgInfo').textContent = from ? `${from}: ${n.length} timesheet entries, ${hrs(n.reduce((a, r) => a + (+r.hours || 0), 0))} hours, projects ${projectsFor(from).join(', ') || 'none'}.` + (to && to !== from ? ` They will move to ${to}${clientsList().includes(to) ? ' (projects ' + (projectsFor(to).join(', ') || 'none') + ')' : ' (new code)'}.` : '') : '';
    };
    $('#mgFrom').onchange = mgInfo; $('#mgTo').oninput = mgInfo; mgInfo();
    $('#mergeCli').onsubmit = async e => {
      e.preventDefault();
      const from = $('#mgFrom').value, to = $('#mgTo').value.trim(), btn = $('#mgBtn');
      if (!from || !to || from === to) { toast('Choose two different client codes.'); return; }
      if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = `Confirm: merge ${from} into ${to}`; return; }
      btn.disabled = true;
      try { const n = await mergeClient(from, to); toast(`Merged ${from} into ${to}: ${n} timesheet entries moved.`, 5000); }
      catch (err) { toast('Merge not finished: ' + err.message + '. Run it again to complete.', 8000); }
      renderSetup(el);
    };
    const mpInfo = () => {
      const [fc, fp] = ($('#mpFrom').value || '|').split('|'), tc = $('#mpClient').value.trim(), tp = $('#mpProject').value.trim();
      const n = state.data.rows.filter(r => r.client === fc && r.project === fp);
      const btn = $('#mpBtn'); delete btn.dataset.armed; btn.textContent = 'Move';
      $('#mpInfo').textContent = fc ? `${fc} | ${fp}: ${n.length} timesheet entries, ${hrs(n.reduce((a, r) => a + (+r.hours || 0), 0))} hours.` + (tc && tp ? ` They will move to ${tc} | ${tp}${state.config.projects.some(p => p.client === tc && p.project === tp) ? ' (already exists: hours join together)' : ''}.` : '') : '';
    };
    $('#mpFrom').onchange = () => { const [fc, fp] = $('#mpFrom').value.split('|'); $('#mpClient').value = fc; $('#mpProject').value = fp; mpInfo(); };
    $('#mpClient').oninput = mpInfo; $('#mpProject').oninput = mpInfo; $('#mpFrom').onchange();
    $('#moveProj').onsubmit = async e => {
      e.preventDefault();
      const [fc, fp] = $('#mpFrom').value.split('|'), tc = $('#mpClient').value.trim(), tp = $('#mpProject').value.trim(), btn = $('#mpBtn');
      if (!fc || !tc || !tp || (tc === fc && tp === fp)) { toast('Type a new client code or project name.'); return; }
      if (tc.includes('|') || tp.includes('|') || tp.includes('+')) { toast('Names cannot contain | or +.'); return; }
      if (!btn.dataset.armed) { btn.dataset.armed = '1'; btn.textContent = `Confirm: move to ${tc} | ${tp}`; return; }
      btn.disabled = true;
      try { const n = await moveProject(fc, fp, tc, tp); toast(`Moved ${fc} | ${fp} to ${tc} | ${tp}: ${n} timesheet entries moved.`, 5000); }
      catch (err) { toast('Move not finished: ' + err.message + '. Run it again to complete.', 8000); }
      renderSetup(el);
    };
    $$('[data-tg]', el).forEach(inp => inp.onchange = () => {
      const m = inp.dataset.tg, cur = targetParts(m);
      const t = cfg.targets[m] = Object.assign({}, cfg.targets[m], { stats: cur.stats, sick: cur.sick, leave: cur.leave });
      t[inp.dataset.f] = +inp.value || 0;
      t.targetDays = targetParts(m).net; // net working days drive the daily target everywhere
      state.data.targets = effectiveTargets();
      saved(); renderSetup(el); toast('Saved');
    });
    $('#sMileage').onchange = e => { cfg.mileageRate = +e.target.value || 0.8; state.data.mileageRate = cfg.mileageRate; saved(); toast('Saved'); };
    $('#sLandMileage').onchange = e => { const v = parseFloat(e.target.value); cfg.landMileageRate = isFinite(v) && v >= 0 ? v : 0.5; state.data.rows.forEach(landKm); saved(); toast('Saved'); };
    $$('tr[data-key] [data-f]', el).forEach(inp => inp.onchange = () => {
      const k = inp.closest('tr').dataset.key;
      const p = s.projects[k] = Object.assign({ contact: '', reference: '', header: '', due: '20th' }, s.projects[k]);
      p[inp.dataset.f] = inp.value.trim(); delete p.check;
      saved(); toast('Saved');
    });
    const bind = (id, fn) => { $(id).onchange = e => { fn(e.target.value.trim()); saved(); toast('Saved'); }; };
    bind('#sConsultant', v => s.consultant = v);
    bind('#sNext', v => s.nextInvoiceNumber = v);
    bind('#sAcct', v => s.accountCode = v || '200');
    $('#sAttach').onchange = e => { s.attachPdf = e.target.checked; saveSettings(); toast(s.attachPdf ? 'PDF will be attached to Xero drafts' : 'PDF will not be attached'); };
    bind('#sNonBill', v => s.nonBillable = v.split(',').map(x => x.trim()).filter(Boolean));
    wirePlanner(el);
    $('#xlsxBtn').onclick = exportExcel;
    $('#backupBtn').onclick = () => downloadBlob(new Blob([JSON.stringify({ exportedAt: new Date().toISOString(), entries: state.data.rows, config: state.config }, null, 1)], { type: 'application/json' }), `Greenspace Finance backup ${todayISO()}.json`);
  }

  // Daily plan for one month: weight per date (1 full day, 0.5 half day, 0 off). Target is spread in proportion.
  function planHTML(mk) {
    const t = state.config.targets[mk] || {}, x = targetParts(mk);
    const plan = t.plan || defaultPlan(mk), tot = planTotal(plan);
    const first = C.monthStart(mk), lead = (C.weekday(first) + 6) % 7; // Monday first
    const cells = [];
    for (let i = 0; i < lead; i++) cells.push('<div class="pl-cell pl-empty"></div>');
    for (let d = first; d <= C.monthEnd(mk); d = C.addDays(d, 1)) {
      const w = +plan[d] || 0, hol = C.NZ_HOLIDAYS[d], we = C.weekday(d) % 6 === 0;
      cells.push(`<div class="pl-cell${w ? '' : ' pl-off'}${we ? ' pl-we' : ''}">
        <div class="pl-top"><span class="pl-d">${C.DAYS[C.weekday(d)]} ${+d.slice(8)}</span>${hol ? `<span class="pl-hol" title="${esc(hol)}">${esc(hol)}</span>` : ''}</div>
        <select data-pw="${d}" aria-label="Working day ${C.fmtDateNZ(d)}">${[0, 0.25, 0.5, 0.75, 1, 1.25, 1.5].map(v => `<option value="${v}" ${Math.abs(v - w) < 1e-9 ? 'selected' : ''}>${v === 0 ? 'Off' : v === 1 ? 'Full day' : v + ' day'}</option>`).join('')}</select>
        <div class="pl-amt">${w && tot && x.target ? money0(x.target * w / tot) : '-'}</div></div>`);
    }
    const diff = Math.round((tot - x.net) * 100) / 100;
    return `<div class="planner" id="planner">
      <div class="panel-head"><h3>Daily plan: ${C.monthLabel(mk)}</h3>
        <div class="add-lines" style="margin:0">${t.plan ? '<button class="btn btn-small btn-quiet" id="plReset">Back to even split</button>' : ''}<button class="btn btn-small btn-quiet" id="plClose">Close</button></div></div>
      <p class="note">Set how much of each day you plan to work. The ${money0(x.target)} target is shared across the planned days in proportion, and the Timesheet and Dashboard use each day's figure.
        Planned <strong>${hrs(tot)}</strong> days${diff ? `, <span style="color:var(--warn)">${diff > 0 ? diff + ' more' : -diff + ' fewer'} than the ${hrs(x.net)} net working days above</span>` : ', matching the net working days above'}.${t.plan ? '' : ' <em>Not saved yet: change any day to save this plan.</em>'}</p>
      <div class="pl-grid">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<div class="pl-head">${d}</div>`).join('')}${cells.join('')}</div>
    </div>`;
  }
  function defaultPlan(mk) { const p = {}; for (let d = C.monthStart(mk); d <= C.monthEnd(mk); d = C.addDays(d, 1)) p[d] = C.defaultWeight(d); return p; }
  function wirePlanner(el) {
    const cfg = state.config, mk = state.planMonth;
    $$('[data-plan]', el).forEach(b => b.onclick = () => { state.planMonth = b.dataset.plan; renderSetup(el); $('#planner')?.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
    if (!mk) return;
    $('#plClose').onclick = () => { state.planMonth = null; renderSetup(el); };
    $('#plReset')?.addEventListener('click', () => { delete cfg.targets[mk].plan; state.data.targets = effectiveTargets(); saveSettings(); renderSetup(el); toast('Back to an even split'); });
    $$('[data-pw]', el).forEach(sel => sel.onchange = () => {
      cfg.targets[mk] = Object.assign({}, cfg.targets[mk]);
      const plan = cfg.targets[mk].plan = Object.assign(defaultPlan(mk), cfg.targets[mk].plan || {});
      plan[sel.dataset.pw] = +sel.value;
      state.data.targets = effectiveTargets(); saveSettings();
      const y = window.scrollY; renderSetup(el); window.scrollTo({ top: y });
    });
  }

  function exportExcel() {
    if (!window.XLSX) { toast('The spreadsheet tool did not load.'); return; }
    const rows = state.data.rows.map(r => ({ Date: r.date, Start: r.time, End: r.end, Client: r.client, Project: r.project, Activity: r.activity, Hours: r.hours, Rate: r.rate, Amount: r.amount, Kms: r.kms || '', 'Km $': r.kmAmt || '', Category: r.category, Notes: r.notes }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(rows), 'Timesheet');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(state.config.projects.map(p => ({ Client: p.client, Project: p.project, Rate: p.rate }))), 'Rates');
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(Object.entries(state.config.targets).sort().map(([m, x]) => ({ Month: m, Target: x.target, 'Working days': x.targetDays }))), 'Targets');
    XLSX.writeFile(wb, `Greenspace timesheet ${todayISO()}.xlsx`);
  }

  // ---------- boot ----------
  (async function boot() {
    route();
    const res = await db.load();
    // carry over settings saved by the earlier browser-only version
    let cfg = res.config;
    const oldSettings = store.get('gs.settings', null);
    if (!cfg && oldSettings) cfg = { settings: oldSettings };
    applyConfig(cfg);
    state.baseConfig = clone(state.config);
    setRows(res.entries || []);
    state.firstRun = !!res.empty && !(res.entries || []).length;
    pickDates();
    updateChip();
    route();
    checkXero();
  })();

  // When you come back to this tab, pick up settings changed in another tab or on another device,
  // so this tab is not working from an old copy.
  // Tell a tab that is still running an older copy of the app once a new version has been uploaded
  const appStamp = async () => { try { const r = await fetch('js/app.js', { method: 'HEAD', cache: 'no-store' }); return r.headers.get('etag') || r.headers.get('last-modified') || ''; } catch { return ''; } };
  let loadedStamp = null; appStamp().then(v => { loadedStamp = v; });
  async function checkAppVersion() {
    if (!loadedStamp || document.getElementById('updBanner')) return;
    const now = await appStamp();
    if (!now || now === loadedStamp) return;
    const b = document.createElement('div'); b.id = 'updBanner';
    b.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:9999;background:#1b241e;color:#fff;padding:10px 14px;border-radius:8px;box-shadow:0 4px 18px rgba(0,0,0,.25);font-size:.9rem;display:flex;gap:12px;align-items:center';
    b.innerHTML = 'A new version of the app has been uploaded. This tab is still running the old one. <button class="btn btn-small" type="button">Reload now</button>';
    b.querySelector('button').onclick = () => location.reload();
    document.body.appendChild(b);
  }
  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState === 'visible') checkAppVersion();
    if (document.visibilityState !== 'visible' || db.mode !== 'server' || !state.data || state.saving) return;
    try {
      const res = await db.getJSON('/api/db');
      if (state.saving) return;
      let redraw = false;
      // settings first, so the entries below are shown with the current clients and billing
      const config = res.config;
      if (config && config.savedAt !== db.base) {
        const theirs = normaliseConfig(config);
        const changedHere = state.baseConfig && JSON.stringify(state.config) !== JSON.stringify(state.baseConfig);
        const before = stable([state.config.projects, state.settings.projects]);
        applyConfig(changedHere ? merge3(state.baseConfig, clone(state.config), theirs) : theirs);
        db.base = config.savedAt; state.baseConfig = clone(theirs);
        if (changedHere) saveSettings();
        if (stable([state.config.projects, state.settings.projects]) !== before) { refreshInv(); redraw = true; }
        if (['setup', 'dashboard'].includes(state.view)) redraw = true;
      }
      // timesheet entries: pick up changes made elsewhere (a client merged, or entries edited on another device)
      // compare like with like: sorted, with the landscaping mileage rate applied
      const fresh = (res.entries || []).map(r => landKm(clone(r))).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
      if (stable(fresh) !== stable(state.data.rows) && !state.editing) { setRows(fresh); redraw = true; }
      if (redraw && !state.editing) route();
    } catch { /* offline: the next save will sort it out */ }
  });
})();
