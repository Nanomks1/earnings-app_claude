// عناصر العمل: سجل بما نفّذته (جهاز + مشكلة + ثمن)، مقارنته بأجر اليوم، إحصاءات، وتحويل عناصر «عن بعد» إلى أجرة.
// يُحمَّل بعد app.js ويستعمل دوالّه ومتغيراته العامة (state, save, savePrefs, esc, num, money, fmtDay, undoBar ...).
// لا يمسّ حساب الأجر: البيانات في state.jobs والإعدادات في state.jobsCfg (تدخل النسخ الاحتياطية والمزامنة تلقائيًا).
(function () {
  'use strict';
  const cfg = () => state.jobsCfg;
  const on = () => !!(state.jobsCfg && state.jobsCfg.on);
  const k1 = s => String(s || '').trim().toLowerCase().replace(/\s+/g, ' ');
  const SEP = /\s*(?:،|,|\+|\/|\n)\s*/;
  const splitPr = s => String(s || '').split(SEP).map(x => x.trim()).filter(Boolean);
  const prKey = s => splitPr(s).map(k1).sort().join('|');
  const tailSplit = v => { const m = /^([\s\S]*(?:،|,|\+|\/)\s*)([^،,+\/]*)$/.exec(v); return m ? { head: m[1], tail: m[2] } : { head: '', tail: v }; };
  const clean1 = s => String(s || '').replace(/[،,+\/]/g, ' ').replace(/\s+/g, ' ').trim();
  const sum = a => round2(a.reduce((t, j) => t + j.amt, 0));
  const defDate = () => (state.open && state.open.date) || today();
  const ids = () => new Set(allItems().map(i => i.id));
  const settled = (j, have) => !!j.rid && have.has(j.rid);
  // أجر اليوم = سجلات العمل العادية + أجرة «عن بعد» المرتبطة بعناصر ذلك اليوم (إن كانت عناصر التحويل كلها من يوم واحد)
  const wageParts = () => {
    const tot = {}, rem = {}, ok = new Set(), grp = {}, all = allItems();
    all.forEach(i => { if (i.type === 'work' && !i.remote) tot[i.date] = round2((tot[i.date] || 0) + i.amount); });
    allJobs().forEach(j => { if (j.remote && j.rid) { const g = grp[j.rid] = grp[j.rid] || { ds: new Set(), ids: [] }; g.ds.add(j.date); g.ids.push(j.id); } });
    all.forEach(i => {
      const g = grp[i.id];
      if (i.type !== 'work' || !i.remote || !g || g.ds.size !== 1) return;
      const d = [...g.ds][0];
      tot[d] = round2((tot[d] || 0) + i.amount); rem[d] = round2((rem[d] || 0) + i.amount);
      g.ids.forEach(id => ok.add(id));
    });
    return { tot, rem, ok };
  };
  const wageMap = () => wageParts().tot;
  const minsMap = () => { const m = {}; allItems().forEach(i => { if (i.type === 'work' && !i.remote) m[i.date] = (m[i.date] || 0) + (i.mins || 0); }); return m; };
  const isoD = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  let editId = 0, showDays = 31, query = '', jv = 'list', per = 'a', scope = 'cur', renKind = '', renKey = '';
  const remSel = new Set(), openB = new Set();

  // ---------- الدفعة الحالية والدفعات السابقة ----------
  // عناصر الدفعة الحالية في state.jobs، وعناصر كل دفعة سابقة داخل أرشيفها (a.jobs) وتنتقل معها عند استلام الدفعة.
  const archJ = () => state.archive.flatMap(a => a.jobs || []);
  const hasArc = () => state.archive.some(a => a.jobs && a.jobs.length);
  const scoped = () => scope === 'all' ? allJobs() : scope === 'prev' ? archJ() : state.jobs;
  const scopedItems = () => scope === 'all' ? allItems() : scope === 'prev' ? state.archive.flatMap(a => a.items) : state.items;
  const findJ = id => {
    const j = state.jobs.find(x => x.id === id); if (j) return { j, arr: state.jobs, a: null };
    for (const a of state.archive) { const k = a.jobs && a.jobs.find(x => x.id === id); if (k) return { j: k, arr: a.jobs, a }; }
    return null;
  };
  const putBack = (j, ab) => { const a = ab && state.archive.find(x => x.id === ab); if (a) (a.jobs = a.jobs || []).push(j); else state.jobs.push(j); };
  function renderScope() {
    const el = $('jScope'), has = hasArc();
    el.hidden = !has;
    if (!has) { scope = 'cur'; return; }
    el.innerHTML = [['cur', 'الدفعة الحالية'], ['all', 'كل شيء'], ['prev', 'دفعات سابقة']].map(p => '<button type="button" data-s="' + p[0] + '"' + (p[0] === scope ? ' class="on"' : '') + '>' + p[1] + '</button>').join('');
  }
  $('jScope').onclick = e => { const b = e.target.closest('button[data-s]'); if (!b) return; scope = b.dataset.s; showDays = 31; render(); };

  // ---------- التبويب ----------
  function apply() { // يُستدعى من render(): إظهار التبويب أو إخفاؤه حسب الإعداد
    pc = null;
    const o = on();
    $('tabJobs').hidden = !o;
    document.querySelector('.tabs').classList.toggle('five', o);
    if (!o && view === 'jobs') setView('list');
  }
  function render() {
    if (!$('jList')) return;
    renderScope();
    [...$('jView').children].forEach(b => b.classList.toggle('on', b.dataset.v === jv));
    $('jListWrap').hidden = jv !== 'list'; $('jStats').hidden = jv !== 'stats';
    if (jv === 'stats') renderStats(); else renderList();
  }
  $('jView').onclick = e => { const b = e.target.closest('button'); if (!b) return; jv = b.dataset.v === 'stats' ? 'stats' : 'list'; render(); };

  function dayCards(list, have, limit) {
    const wp = wageParts(), wm = wp.tot, days = {}, rw = { a: new Map(), n: new Map() };
    allItems().forEach(i => { if (i.type === 'work' && i.remote) rw.a.set(i.id, i.amount); });
    allJobs().forEach(j => { if (j.remote && j.rid && rw.a.has(j.rid)) rw.n.set(j.rid, (rw.n.get(j.rid) || 0) + 1); });
    list.forEach(j => (days[j.date] = days[j.date] || []).push(j));
    const keys = Object.keys(days).sort().reverse(), shown = limit ? keys.slice(0, limit) : keys;
    return { more: keys.length > shown.length, html: shown.map(d => {
      const g = days[d].sort((a, b) => a.t - b.t || a.id - b.id);
      const shopL = g.filter(j => !j.remote), remL = g.filter(j => j.remote), shop = sum(shopL), rem = sum(remL), wage = wm[d] || 0, remW = wp.rem[d] || 0, cells = [];
      const cell = (k, v, hl) => '<div' + (hl ? ' class="jhl"' : '') + '><small>' + k + '</small><b>' + v + '</b></div>';
      const ratioOk = wage > 0 && shop + rem > 0 && remL.every(j => wp.ok.has(j.id)), grid = ratioOk || remL.length > 0;
      if (wage > 0) cells.push(cell('الأجر', money(wage)));
      if (shopL.length) cells.push(cell('العناصر', money(shop), true));
      if (ratioOk) cells.push(cell('النسبة', num(Math.round(shop / wage * 10) / 10) + '×'));
      const sub = remW > 0 ? '<i>' + (wage - remW > 0 ? '<span class="nw">' + num(round2(wage - remW)) + ' ساعات +</span> <span class="nw">' + num(remW) + ' عن بعد</span>' : 'عن بعد') + '</i>' : '';
      const tiles3 = '<div class="jw"><small>الأجر</small><b>' + (wage > 0 ? money(wage) : '—') + '</b>' + sub + '</div><div class="jhl"><small>العناصر</small><b>' + money(shop + rem) + '</b></div><div class="jr"><small>النسبة</small><b>' + (ratioOk ? num(Math.round((shop + rem) / wage * 10) / 10) + '×' : '—') + '</b></div>';
      const row2 = j => {
        const ty = splitPr(j.pr).map(esc).join(' · '), un = j.remote && !settled(j, have);
        const sub = (j.remote ? '<svg class="ic" aria-label="عن بعد"><use href="#i-home"/></svg>' : '') + (ty ? '<span class="jty">' + ty + '</span>' : '') + (un ? '<s>غير محسوبة</s>' : '');
        const w = j.remote && j.rid ? rw.a.get(j.rid) : undefined;
        return '<button class="jrow j2" type="button" data-id="' + j.id + '"><span class="jn"><b><bdi>' + esc(j.dev) + '</bdi></b>' + (sub ? '<em>' + sub + '</em>' : '') + '</span><span class="jp num"><b>' + money(j.amt) + '</b>' + (w !== undefined ? '<small>' + (rw.n.get(j.rid) > 1 ? 'ضمن أجرة ' : 'أجرة ') + money(w) + '</small>' : '') + '</span></button>';
      };
      return '<div class="jcard"><div class="jh"><b>' + fmtDay(d) + '</b></div><div class="jk' + (grid ? ' jk3' : '') + '">' + (grid ? tiles3 : cells.join('')) + '</div>' +
        g.map(row2).join('') + '</div>';
    }).join('') };
  }
  function batchLines(have) {
    const yr = today().slice(0, 4);
    return state.archive.filter(a => a.jobs && a.jobs.length).reverse().map(a => {
      const js = a.jobs, ds = js.map(j => j.date).sort(), d1 = ds[0], z = ds[ds.length - 1], open = openB.has(a.id);
      const rng = (d1 === z ? fmtNoYear(d1) : fmtNoYear(d1) + ' – ' + fmtNoYear(z)) + (z.slice(0, 4) !== yr ? ' ' + z.slice(0, 4) : '');
      return '<button class="jbat' + (open ? ' open' : '') + '" type="button" data-b="' + a.id + '"><span class="jbt"><b><bdi dir="rtl">' + rng + '</bdi></b><small>' + js.length + ' عنصرًا · ' + money(sum(js)) + '</small></span><svg class="ic chev"><use href="#i-chev"/></svg></button>' +
        (open ? dayCards(js, have, 0).html : '');
    }).join('');
  }
  function renderList() {
    const box = $('jList'), srch = cfg().sq !== false, q = srch ? k1(query) : '', have = ids();
    $('jqBox').hidden = !srch; $('jqClr').hidden = !query;
    const all = (q ? allJobs() : scoped()).filter(j => !q || k1(j.dev + ' ' + j.pr).includes(q));
    const lines = !q && scope !== 'all' ? batchLines(have) : '', onlyLines = !q && scope === 'prev';
    if (!all.length && !lines) {
      $('jSum').textContent = '';
      box.innerHTML = q ? emptyBox('search', 'لا توجد نتائج مطابقة.') : emptyBox('list', 'لا توجد عناصر بعد.<br>اضغط «عنصر» لتسجيل أول عنصر.');
      return;
    }
    $('jSum').innerHTML = all.length ? '<div><small>العدد</small><b>' + all.length + '</b></div><div><small>المجموع</small><b>' + money(sum(all)) + '</b></div>' : '';
    const pend = q || scope === 'prev' ? [] : state.jobs.filter(j => j.remote && !settled(j, have));
    const conv = pend.length ? '<div class="jcard"><div class="jh"><b>عن بعد · غير محسوبة</b><span class="jc"><b>' + pend.length + '</b> • <b>' + num(sum(pend)) + '</b></span></div><button class="jrow jconv" id="jConv" type="button">حوّل إلى أجرة عن بعد</button></div>' : '';
    const cur = onlyLines ? { html: '', more: false } : dayCards(all, have, showDays);
    box.innerHTML = conv + (onlyLines ? '' : all.length ? cur.html : emptyBox('list', 'لا توجد عناصر في الدفعة الحالية بعد.')) +
      (cur.more ? '<button class="jmore" id="jMore" type="button">عرض أيام أقدم</button>' : '') +
      (lines ? (scope === 'cur' ? '<div class="jbh">الدفعات السابقة</div>' : '') + lines : '');
  }
  $('jList').onclick = e => {
    if (e.target.closest('#jMore')) { showDays += 31; render(); return; }
    if (e.target.closest('#jConv')) { openRem(); return; }
    const bt = e.target.closest('.jbat'); if (bt) { const id = Number(bt.dataset.b); if (openB.has(id)) openB.delete(id); else openB.add(id); renderList(); return; }
    const b = e.target.closest('.jrow'); if (b && b.dataset.id) openDlg(Number(b.dataset.id));
  };
  $('jq').oninput = () => { query = $('jq').value; showDays = 31; render(); };
  $('jqClr').onclick = () => { query = ''; $('jq').value = ''; render(); $('jq').focus(); };

  // ---------- الإحصاءات ----------
  function inRange(p) {
    const t = today();
    if (p === 'm') return d => d.slice(0, 7) === t.slice(0, 7);
    if (p === 'w') { const x = new Date(t + 'T00:00:00'); x.setDate(x.getDate() - 6); const f = isoD(x); return d => d >= f && d <= t; }
    return () => true;
  }
  function renderStats() {
    const box = $('jStats'), rg = inRange(per), J = scoped().filter(j => rg(j.date));
    const seg = '<div class="seg" id="jPer">' + [['m', 'هذا الشهر'], ['w', '7 أيام'], ['a', 'الكل']].map(p => '<button type="button" data-p="' + p[0] + '"' + (p[0] === per ? ' class="on"' : '') + '>' + p[1] + '</button>').join('') + '</div>';
    if (!J.length) { box.innerHTML = seg + emptyBox('bars', 'لا توجد عناصر في هذه الفترة.'); return; }
    const tot = sum(J), mx = J.reduce((m, j) => Math.max(m, j.amt), 0), g = (k, v) => '<div class="jg"><small>' + k + '</small><b>' + v + '</b></div>';
    let html = seg;
    // مقارنة بالأجر: أيام فيها عناصر في المحل، أو عناصر «عن بعد» محسوبة بأجرة ليوم واحد
    const wp = wageParts(), wm = wp.tot, mm = minsMap(), sd = {};
    J.filter(j => !j.remote || wp.ok.has(j.id)).forEach(j => { sd[j.date] = round2((sd[j.date] || 0) + j.amt); });
    const dk = Object.keys(sd), shop = round2(dk.reduce((t, d) => t + sd[d], 0)), wage = round2(dk.reduce((t, d) => t + (wm[d] || 0), 0)), hrs = dk.reduce((t, d) => t + (mm[d] || 0), 0) / 60;
    const shopOnly = round2(J.filter(j => !j.remote).reduce((t, j) => t + j.amt, 0));
    const kv = (k, v) => '<div class="srow"><span>' + k + '</span><b>' + v + '</b></div>';
    let cmp = '';
    const ratio = wage > 0 && shop > 0 ? Math.round(shop / wage * 10) / 10 : 0;
    if (dk.length) {
      const best = dk.sort((a, b) => sd[b] - sd[a])[0], mxc = Math.max(shop, wage, 1), pcw = v => Math.max(3, Math.round(v / mxc * 100));
      cmp += '<div class="stcmp"><div class="stt a"><small>عناصر هذه الأيام</small><div class="n">' + money(shop) + '</div><div class="sttr"><i style="width:' + pcw(shop) + '%"></i></div></div>' +
        '<div class="stt"><small>أجر نفس الأيام</small><div class="n">' + money(wage) + '</div><div class="sttr"><i style="width:' + pcw(wage) + '%"></i></div></div></div>' +
        '<div class="stmm"><div><small>الثمن لكل ساعة عمل</small><b>' + (hrs > 0 ? money(round2(shopOnly / hrs)) : '—') + '</b></div>' +
        '<div><small>أفضل يوم • <bdi dir="rtl">' + fmtNoYear(best) + '</bdi></small><b>' + money(sd[best]) + '</b></div></div>';
    }
    const plab = per === 'm' ? 'هذا الشهر' : per === 'w' ? '7 أيام' : (hasArc() ? { cur: 'الدفعة الحالية', prev: 'دفعات سابقة', all: 'الكل' }[scope] : 'الكل');
    html += '<div class="jgrid"><div class="jhero"><div class="jh1"><span>مجموع العناصر</span><i>' + plab + '</i></div><div class="jh2"><b>' + num(tot) + '</b><small>' + esc((state.currency || '').trim()) + '</small></div>' +
      (wage > 0 && shop > 0 ? '<div class="jh3"><span class="p">' + num(Math.round(shop / wage * 10) / 10) + '×</span><span>العناصر مقارنة بأجر نفس الأيام</span></div>' : '') + '</div>' +
      g('العدد', J.length) + g('متوسط الثمن', money(round2(tot / J.length))) + g('الأعلى', money(mx)) + '</div>';
    if (dk.length) { // أعمدة: الأجر مقابل عناصر المحل لكل يوم (آخر 10 أيام فيها عناصر)
      const ds = Object.keys(sd).sort().slice(-7), mxv = Math.max(1, ...ds.map(d => Math.max(sd[d] || 0, wm[d] || 0))), ht = v => v > 0 ? Math.max(4, Math.round(v / mxv * 78)) : 2;
      html += '<div class="jbox"><div class="mh">الأجر مقابل العناصر لكل يوم</div><div class="jleg"><span><i class="w"></i>الأجر</span><span><i class="it"></i>العناصر</span></div><div class="jdb">' +
        ds.map(d => '<div class="d"><div class="p"><div class="c"><span class="v num">' + (wm[d] ? kfmt(wm[d]) : '') + '</span><i class="w" style="height:' + ht(wm[d] || 0) + 'px"></i></div><div class="c"><span class="v num">' + (sd[d] ? kfmt(sd[d]) : '') + '</span><i class="it" style="height:' + ht(sd[d] || 0) + 'px"></i></div></div><span class="n num">' + Number(d.slice(8)) + '/' + Number(d.slice(5, 7)) + '</span></div>').join('') + '</div></div>';
    }
    const remJ = J.filter(j => j.remote);
    if (remJ.length) {
      const rw = round2(scopedItems().reduce((t, i) => t + (i.type === 'work' && i.remote && rg(i.date) ? i.amount : 0), 0));
      cmp += kv('عناصر عن بعد', money(sum(remJ))) + kv('أجور عن بعد في الفترة', money(rw));
    }
    if (cmp) html += '<div class="jbox"><div class="mh sth"><span>مقارنة بالأجر</span>' + (ratio ? '<span class="p">' + num(ratio) + '×</span>' : '') + '</div>' + cmp + '</div>';
    // حسب الماركة (أول كلمة من اسم الجهاز) وحسب المشكلة
    const grp = fn => { const m = new Map(); J.forEach(j => fn(j).forEach(p => { const o = m.get(p[0]) || { s: p[1], n: 0, t: 0 }; o.n++; o.t = round2(o.t + j.amt); m.set(p[0], o); })); return [...m.values()]; };
    const probs = grp(j => splitPr(j.pr).map(p => [k1(p), p])).sort((a, b) => b.t - a.t || b.n - a.n).slice(0, 8);
    const hrow = (o, pc, top) => '<div class="hrow"><div class="hl"><span class="hn"><bdi>' + esc(o.s) + '</bdi><em>' + o.n + '×</em></span><div class="ht"><b>' + money(o.t) + '</b><small>متوسط ' + num(round2(o.t / o.n)) + '</small></div></div><div class="hbar"><i' + (top ? ' class="gd"' : '') + ' style="width:' + Math.max(3, Math.round(pc)) + '%"></i></div></div>';
    const mxP = Math.max(1, ...probs.map(o => o.t));
    if (probs.length) html += '<div class="jbox"><div class="mh">حسب النوع</div>' + probs.map((o, i) => hrow(o, o.t / mxP * 100, i === 0)).join('') + '</div>';
    box.innerHTML = html;
  }
  $('jStats').onclick = e => { const b = e.target.closest('button[data-p]'); if (!b) return; per = b.dataset.p; render(); };

  // ---------- الاقتراحات (من إدخالاتك السابقة) ----------
  function tally(kind) {
    const m = new Map();
    allJobs().forEach(j => (kind === 'd' ? [j.dev] : splitPr(j.pr)).forEach(p => {
      if (!p) return;
      const k = k1(p), o = m.get(k) || { k, n: 0, t: 0, s: p };
      o.n++; if (j.t >= o.t) { o.t = j.t; o.s = p; }
      m.set(k, o);
    }));
    return [...m.values()].sort((a, b) => b.n - a.n || b.t - a.t);
  }
  const hiddenSet = kind => new Set(kind === 'd' ? cfg().hd : cfg().hp);
  function fillSug(kind) {
    const el = $(kind === 'd' ? 'jDevSug' : 'jPrSug'), v = $(kind === 'd' ? 'jDev' : 'jPr').value;
    if (!(kind === 'd' ? cfg().sd : cfg().sp)) el.innerHTML = '';
    else {
      const hid = hiddenSet(kind), ts = kind === 'p' ? tailSplit(v) : { head: '', tail: v };
      const q = k1(ts.tail), before = new Set(splitPr(ts.head).map(k1));
      const list = tally(kind).filter(o => !hid.has(o.k) && !before.has(o.k) && (!q || (o.k.includes(q) && o.k !== q)));
      if (q) list.sort((a, b) => b.k.startsWith(q) - a.k.startsWith(q));
      el.innerHTML = list.slice(0, cfg().n).map(o => '<button type="button" class="sg" data-v="' + esc(o.s) + '">' + esc(o.s) + '</button>').join('');
    }
    hint();
  }
  function hint() { // «آخر مرة»: آخر ثمن لنفس الجهاز مع نفس المشكلة
    const b = $('jLast'); b.hidden = true;
    if (!cfg().lp) return;
    const dk = k1($('jDev').value), pk = prKey($('jPr').value);
    if (!dk) return;
    let best = null;
    allJobs().forEach(j => { if (j.id !== editId && k1(j.dev) === dk && prKey(j.pr) === pk && (!best || j.t >= best.t)) best = j; });
    if (!best || !best.amt) return;
    b.textContent = 'آخر مرة: ' + num(best.amt); b.dataset.v = String(best.amt); b.hidden = false;
  }
  $('jLast').onclick = () => { $('jAmt').value = $('jLast').dataset.v; $('jAmt').focus(); };
  $('jDevSug').onclick = e => {
    const b = e.target.closest('.sg'); if (!b) return;
    $('jDev').value = b.dataset.v; fillSug('d'); $('jPr').focus();
  };
  $('jPrSug').onclick = e => {
    const b = e.target.closest('.sg'); if (!b) return;
    $('jPr').value = tailSplit($('jPr').value).head + b.dataset.v + '، '; fillSug('p'); $('jPr').focus();
  };
  $('jDev').oninput = () => fillSug('d');
  $('jPr').oninput = () => fillSug('p');

  // ملاحظة سجل «عن بعد»: «جهاز مشكلة , جهاز مشكلة» (تُقصّ عند الطول الكبير)
  function remNote(list) {
    let note = list.slice().sort((x, y) => x.date.localeCompare(y.date) || x.t - y.t || x.id - y.id)
      .map(j => (j.dev + ' ' + splitPr(j.pr).join(' + ')).trim()).join(' , ');
    if (note.length > 150) { const c = note.lastIndexOf(' , ', 146); note = (c > 20 ? note.slice(0, c) : note.slice(0, 146).trimEnd()) + ' …'; }
    return note;
  }
  // سجل «عن بعد» موجود لنفس اليوم (أُنشئ من عناصر) لإضافة الأجرة إليه
  const remTarget = date => state.items.filter(i => i.type === 'work' && i.remote && !i.mins && i.date === date && state.jobs.some(j => j.rid === i.id)).sort((a, b) => b.id - a.id)[0];
  const wageOk = () => { if ($('jRemote').checked === false) return false; if (!editId) return true; const j = (findJ(editId) || {}).j; return !!j && !settled(j, ids()); };
  function updWage() {
    const ok = wageOk(), on = ok && $('jWageOn').checked;
    $('jWageBox').hidden = !ok; $('jWageF').hidden = !on;
    if (!on) return;
    const w = parseFloat($('jWage').value), t = remTarget($('jDate').value);
    $('jWageNote').textContent = t
      ? 'يُضاف إلى سجل «عن بعد» لهذا اليوم (الحالي ' + num(t.amount) + (w > 0 ? '، المجموع بعد الحفظ ' + num(round2(t.amount + w)) : '') + ')'
      : 'سيُنشأ سجل «عن بعد» لهذا اليوم.';
  }
  // ---------- نافذة الإدخال ----------
  function openDlg(id) {
    const j = id ? (findJ(id) || {}).j : null;
    if (id && !j) return;
    editId = j ? j.id : 0;
    $('jobTitle').textContent = j ? 'تعديل العنصر' : 'عنصر جديد';
    $('jDev').value = j ? j.dev : ''; $('jPr').value = j ? j.pr : ''; $('jAmt').value = j && j.amt ? j.amt : '';
    $('jDate').value = j ? j.date : defDate(); $('jRemote').checked = !!(j && j.remote);
    $('jDel').hidden = !j;
    $('jWageOn').checked = false; $('jWage').value = ''; updWage();
    $('jSaveMore').hidden = !!j;
    const rec = j && j.rid ? allItems().find(i => i.id === j.rid) : null, sn = $('jSetNote');
    sn.hidden = !rec; if (rec) sn.textContent = 'محسوب ضمن أجرة ' + money(rec.amount) + '، تعديله لا يغيّر الأجرة.';
    fillSug('d'); fillSug('p');
    $('jobDlg').showModal();
    if (!j) setTimeout(() => { try { $('jDev').focus(); } catch (e) {} }, 60);
  }
  $('addJob').onclick = () => openDlg(0);
  $('jCancel').onclick = () => $('jobDlg').close();
  $('jRemote').onchange = $('jWageOn').onchange = $('jDate').onchange = updWage;
  $('jWage').oninput = $('jDate').oninput = updWage;
  let jBusy = false;
  async function saveJob(more) { if (jBusy) return; jBusy = true; try { await saveJob1(more); } finally { jBusy = false; } }
  async function saveJob1(more) {
    const dev = $('jDev').value.trim(), pr = splitPr($('jPr').value).join('، '), a = parseFloat($('jAmt').value), date = $('jDate').value;
    if (!dev) return toast('اكتب اسم الجهاز');
    if (!(a >= 0)) return toast('أدخل الثمن');
    if (!JOB_RE.test(date)) return toast('اختر التاريخ');
    const amt = round2(a), remote = $('jRemote').checked;
    if (!editId && allJobs().some(j => j.date === date && k1(j.dev) === k1(dev) && prKey(j.pr) === prKey(pr) && j.amt === amt)) {
      if (!(await ask('العنصر موجود', [dev, pr, num(amt)].filter(Boolean).join(' · ') + ' مسجّل في هذا اليوم. أضيفه مرة أخرى؟', { ok: 'أضف مرة أخرى', cancel: 'إلغاء' }))) return;
    }
    const wageOn = remote && wageOk() && $('jWageOn').checked, w = round2(parseFloat($('jWage').value));
    if (wageOn && !(w > 0)) return toast('أدخل الأجرة');
    let jb, wmsg = '';
    if (editId) {
      const j = (findJ(editId) || {}).j;
      if (j) { Object.assign(j, { dev, pr, amt, date, remote }); if (!remote) delete j.rid; jb = j; }
    } else {
      const id = allJobs().reduce((m, j) => Math.max(m, j.id + 1), Date.now());
      jb = { id, date, t: Date.now(), dev, pr, amt, remote };
      state.jobs.push(jb);
    }
    if (wageOn && jb) {
      const t = remTarget(date);
      if (t) { t.amount = round2(t.amount + w); jb.rid = t.id; t.note = remNote(state.jobs.filter(x => x.rid === t.id)); wmsg = 'أُضيفت ' + num(w) + ' إلى أجرة عن بعد (المجموع ' + num(t.amount) + ')'; }
      else {
        const have = ids(); let id = Date.now(); while (have.has(id)) id++;
        jb.rid = id;
        state.items = [...state.items, { id, type: 'work', date, note: remNote([jb]), remote: true, mins: 0, amount: w }];
        wmsg = 'سُجّلت أجرة عن بعد ' + num(w);
      }
    }
    if (more) { $('jDev').value = ''; $('jPr').value = ''; $('jAmt').value = ''; $('jWageOn').checked = false; $('jWage').value = ''; }
    else $('jobDlg').close();
    save();
    if (more) { updWage(); fillSug('d'); fillSug('p'); try { $('jDev').focus(); } catch (e) {} }
    if (wmsg) toast(wmsg); else if (more) toast('حُفظ العنصر');
  }
  $('jSave').onclick = () => saveJob(false);
  $('jSaveMore').onclick = () => saveJob(true);
  $('jAmt').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); saveJob(); } };
  $('jDel').onclick = () => {
    const f = findJ(editId); if (!f) return;
    const j = f.j, ab = f.a ? f.a.id : 0;
    f.arr.splice(f.arr.indexOf(j), 1);
    if (f.a && !f.a.jobs.length) delete f.a.jobs;
    state.jobsTrash = [{ ...j, delAt: Date.now(), ...(ab ? { ab } : {}) }, ...(state.jobsTrash || [])];
    $('jobDlg').close(); save(); updTrashLabel();
    undoBar('حُذف العنصر (في سلة المحذوفات)', () => { state.jobsTrash = (state.jobsTrash || []).filter(x => x.id !== j.id); if (!findJ(j.id)) putBack(j, ab); save(); updTrashLabel(); });
  };

  // ---------- تحويل عناصر «عن بعد» إلى أجرة ----------
  function remInfo() {
    const s = state.jobs.filter(j => remSel.has(j.id));
    const multi = new Set(s.map(j => j.date)).size > 1;
    $('jRemInfo').textContent = 'المحدّد: ' + s.length + ' • مجموع الأثمنة: ' + money(sum(s)) + ' — أدخل أجرتك أنت منها.' + (multi ? ' العناصر من أكثر من يوم، فلن تُنسب الأجرة ليوم محدد في البطاقات؛ حوّل كل يوم على حدة لتظهر له النسبة.' : '');
  }
  function openRem() {
    const have = ids(), list = state.jobs.filter(j => j.remote && !settled(j, have)).sort((a, b) => a.date.localeCompare(b.date) || a.t - b.t);
    if (!list.length) return toast('لا توجد عناصر عن بعد غير محسوبة');
    remSel.clear(); list.forEach(j => remSel.add(j.id));
    $('jRemList').innerHTML = list.map(j => '<div class="tg"><span><bdi>' + esc(j.dev) + '</bdi>' + (j.pr ? ' · ' + esc(j.pr) : '') + ' • ' + num(j.amt) + '</span><input type="checkbox" data-id="' + j.id + '" checked></div>').join('');
    const rd = new Set(list.map(j => j.date));
    $('jRemAmt').value = ''; $('jRemDate').value = rd.size === 1 ? list[0].date : today(); remInfo();
    $('jRemDlg').showModal();
  }
  $('jRemList').onchange = e => {
    const b = e.target; if (!b || !b.dataset || !b.dataset.id) return;
    const id = Number(b.dataset.id); if (b.checked) remSel.add(id); else remSel.delete(id);
    remInfo();
  };
  $('jRemCancel').onclick = () => $('jRemDlg').close();
  $('jRemSave').onclick = () => {
    const a = parseFloat($('jRemAmt').value), date = $('jRemDate').value;
    if (!remSel.size) return toast('حدّد عنصرًا واحدًا على الأقل');
    if (isNaN(a) || a <= 0) return toast('أدخل أجرة العمل عن بعد');
    if (!date) return toast('أدخل التاريخ');
    const have = ids(); let id = Date.now(); while (have.has(id)) id++;
    const note = remNote(state.jobs.filter(j => remSel.has(j.id)));
    state.items = [...state.items, { id, type: 'work', date, note, remote: true, mins: 0, amount: a }];
    state.jobs.forEach(j => { if (remSel.has(j.id)) j.rid = id; });
    $('jRemDlg').close(); save();
  };

  // ---------- المشاركة: «ما تم تنفيذه» ----------
  let shareFlag = false, sharePr = true;
  const isoName = s => '\u2068' + clean(s) + '\u2069'; // اتجاه تلقائي: اسم لاتيني أو عربي يظهر سليمًا
  // مجموعة العناصر المعنية بالتقرير: 'cur' = الحالية، {pool} = عناصر دفعة محددة، وإلا كل العناصر
  const poolOf = r => r === 'cur' ? state.jobs : (r && r.pool) ? r.pool : allJobs();
  let pc = null; // فهرس قصير العمر: التاريخ ← العناصر (يُبطَل مع كل رسم)
  function idx(r) {
    const key = r === 'cur' ? 'c' : (r && r.pool) ? r.pool : 'a';
    if (pc && pc.key === key && Date.now() - pc.at < 1500) return pc.m;
    const m = new Map();
    poolOf(r).forEach(j => { const l = m.get(j.date); if (l) l.push(j); else m.set(j.date, [j]); });
    pc = { key, at: Date.now(), m };
    return m;
  }
  function lines(d, r) {
    const g = (idx(r).get(d) || []).slice().sort((a, b) => a.t - b.t || a.id - b.id);
    if (!g.length) return [];
    const out = g.map(j => '🛠 ' + isoName(j.dev) + (j.pr ? ' — ' + isoName(j.pr) : '') + (j.remote ? ' (عن بعد)' : '') + (sharePr ? ' — ' + bold(ltr(moneyP(j.amt))) : ''));
    if (sharePr && g.length > 1) out.push('🧾 مجموع العناصر: ' + bold(ltr(moneyP(sum(g)))));
    return out;
  }
  const datesIn = (a, z, r) => [...idx(r).keys()].filter(d => d >= a && d <= z);
  // أيام العناصر ضمن مدى التقرير: 'cur' = الدفعة الحالية، {lo,hi,pool} = مدى محدد، وإلا من a إلى z (أول وآخر يوم عمل)
  const rangeDates = (r, a, z) => {
    if (r === 'cur') return [...idx('cur').keys()];
    if (r && typeof r === 'object') return datesIn(r.lo || '0000-00-00', r.hi || '9999-12-31', r);
    return datesIn(a, z);
  };
  const canShare = () => on() && (state.jobs.length > 0 || hasArc());
  const shareOn = () => shareFlag && on();
  function setShare(inc, pr, persist) {
    shareFlag = !!inc; sharePr = !!pr;
    if (persist && (cfg().sj !== !!inc || cfg().sc !== !!pr)) { cfg().sj = !!inc; cfg().sc = !!pr; savePrefs(); }
  }
  function attachPdf(c) { // قسم «ما تم تنفيذه» في تقرير الـ PDF ضمن مدى تواريخ التقرير
    if (!c || !shareOn() || !c.items || !c.items.length) return;
    const ds = c.items.map(i => i.date).sort(), a = ds[0], z = ds[ds.length - 1];
    const okD = new Set(rangeDates(c.rng, a, z));
    const rows = poolOf(c.rng).filter(j => okD.has(j.date)).sort((x, y) => x.date.localeCompare(y.date) || x.t - y.t || x.id - y.id);
    if (rows.length) { c.jobs = rows.map(j => ({ date: j.date, dev: j.dev, pr: j.pr, amt: j.amt, remote: j.remote })); c.jobsPr = sharePr; }
  }

  // ---------- صفحة الإعدادات ----------
  function manage() {
    const c = cfg();
    const sec = (kind, title) => {
      const hid = hiddenSet(kind), vis = tally(kind).filter(o => !hid.has(o.k)).slice(0, 40);
      return '<div class="mh">' + title + '</div>' + (vis.length
        ? vis.map(o => '<div class="mrow"><span>' + esc(o.s) + '</span><small>' + o.n + '</small><button type="button" data-r="' + kind + '" data-v="' + esc(o.k) + '" aria-label="إعادة تسمية">✎</button><button type="button" data-k="' + kind + '" data-v="' + esc(o.k) + '" aria-label="إخفاء من الاقتراحات">×</button></div>').join('')
        : '<div class="hint">لا توجد اقتراحات بعد.</div>');
    };
    const nh = c.hd.length + c.hp.length;
    $('jManage').innerHTML = '<div class="hint" style="margin-top:8px">✎ لإعادة التسمية أو الدمج في كل العناصر، و× لإخفاء اقتراح من الشريط فقط. لا يُحذف أي عنصر مسجَّل.</div>' + sec('d', 'الأجهزة') + sec('p', 'المشاكل') +
      (nh ? '<button class="mlink" type="button" data-reset="1">إظهار الاقتراحات المخفية (' + nh + ')</button>' : '');
  }
  function cfgShow() {
    const c = cfg();
    $('jOn').checked = c.on; $('jSet').hidden = !c.on; $('jSearch').checked = c.sq !== false;
    $('jSugD').checked = c.sd; $('jSugP').checked = c.sp; $('jLastP').checked = c.lp;
    [...$('jNum').children].forEach(b => b.classList.toggle('on', Number(b.dataset.n) === c.n));
    manage();
  }
  $('jOn').onchange = () => { cfg().on = $('jOn').checked; savePrefs(); $('jSet').hidden = !cfg().on; apply(); };
  $('jSearch').onchange = () => { cfg().sq = $('jSearch').checked; if (!cfg().sq) { query = ''; $('jq').value = ''; showDays = 31; } savePrefs(); render(); };
  $('jSugD').onchange = () => { cfg().sd = $('jSugD').checked; savePrefs(); };
  $('jSugP').onchange = () => { cfg().sp = $('jSugP').checked; savePrefs(); };
  $('jLastP').onchange = () => { cfg().lp = $('jLastP').checked; savePrefs(); };
  $('jNum').onclick = e => {
    const b = e.target.closest('button'); if (!b) return;
    cfg().n = Number(b.dataset.n); savePrefs(); cfgShow();
  };
  $('jManage').onclick = e => {
    const c = cfg();
    if (e.target.closest('[data-reset]')) { c.hd = []; c.hp = []; savePrefs(); manage(); return; }
    const r = e.target.closest('button[data-r]'); if (r) { openRen(r.dataset.r, r.dataset.v); return; }
    const b = e.target.closest('button[data-k]'); if (!b) return;
    const arr = b.dataset.k === 'd' ? c.hd : c.hp;
    if (!arr.includes(b.dataset.v)) arr.push(b.dataset.v);
    savePrefs(); manage();
  };

  // ---------- إعادة تسمية / دمج وسم ----------
  function openRen(kind, key) {
    const o = tally(kind).find(x => x.k === key); if (!o) return;
    renKind = kind; renKey = key;
    $('jRenInfo').textContent = 'يُغيَّر في كل العناصر المسجَّلة. إن كان الاسم الجديد موجودًا فسيُدمج معه.';
    $('jRenIn').value = o.s;
    $('jRenDlg').showModal();
    setTimeout(() => { try { $('jRenIn').focus(); $('jRenIn').select(); } catch (e) {} }, 60);
  }
  $('jRenCancel').onclick = () => $('jRenDlg').close();
  $('jRenSave').onclick = () => {
    const nv = clean1($('jRenIn').value).slice(0, 80);
    if (!nv) return toast('اكتب الاسم الجديد');
    if (renKind === 'd') allJobs().forEach(j => { if (k1(j.dev) === renKey) j.dev = nv; });
    else allJobs().forEach(j => {
      const parts = splitPr(j.pr);
      if (!parts.some(p => k1(p) === renKey)) return;
      const seen = new Set(), out = [];
      parts.forEach(p => { const v = k1(p) === renKey ? nv : p, kk = k1(v); if (!seen.has(kk)) { seen.add(kk); out.push(v); } });
      j.pr = out.join('، ').slice(0, 160);
    });
    $('jRenDlg').close(); save(); manage();
  };

  function renderTrash() {
    const el = $('trashJobs'), t = (state.jobsTrash || []).slice().sort((a, b) => (b.delAt || 0) - (a.delAt || 0));
    el.innerHTML = t.length ? '<div class="jbh">العناصر المحذوفة</div>' + t.map(j => '<button class="jrow" type="button" data-tj="' + j.id + '"><span class="jt"><b><bdi>' + esc(j.dev) + '</bdi></b>' + (j.pr ? '<span class="jm">' + esc(j.pr) + '</span>' : '') + '<span class="jx"> · ' + fmtNoYear(j.date) + '</span></span><span class="jp num">' + money(j.amt) + '</span></button>').join('') : '';
  }
  $('trashJobs').onclick = async e => {
    const b = e.target.closest('[data-tj]'); if (!b) return;
    const t = (state.jobsTrash || []).find(x => x.id == b.dataset.tj); if (!t) return;
    if (!(await ask('استعادة العنصر؟', 'سيعود إلى قائمة العناصر.', { ok: 'استعادة' }))) return;
    const { delAt, ab, ...j } = t;
    state.jobsTrash = state.jobsTrash.filter(x => x.id !== j.id);
    if (!findJ(j.id)) putBack(j, ab);
    save(); renderTrash(); updTrashLabel(); render(); toast('تمت استعادة العنصر');
  };
  window.Jobs = { apply, render, renderTrash, cfgShow, canShare, shareOn, setShare, lines, datesIn, rangeDates, attachPdf };
  apply();
  if (view === 'jobs') render();
})();
