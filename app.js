/* לוז משפחתי – web UI. Runs inside the Android app (window.Android bridge); in a normal browser it shows a demo. */
'use strict';
window.LUZ_APP = true;

const DEMO = !window.Android;
const A = window.Android || makeDemoBridge();

const $ = (s, el) => (el || document).querySelector(s);
const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
const escH = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = n => String(n).padStart(2, '0');
const DOW = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת'];
const DOW_SHORT = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'];
const RRULE_DAY = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const REMINDERS = [[-1, 'ללא תזכורת'], [0, 'בזמן האירוע'], [5, '5 דקות לפני'], [10, '10 דקות לפני'], [15, 'רבע שעה לפני'],
  [30, 'חצי שעה לפני'], [60, 'שעה לפני'], [120, 'שעתיים לפני'], [1440, 'יום לפני']];
const QUICK_MSGS = ['אני בדרך הביתה', 'מי אוסף את הילדים היום?', 'תתקשר/י אליי כשאפשר', 'הוספתי משהו ללוז, תציץ/י', 'אני מאחר/ת קצת'];

const state = { tab: 'day', lists: {}, owner: null, day: null, cfg: null, events: [], voiceTarget: 'event', scrolledFor: null, sheetBack: null };

/* ---------- dates ---------- */
function parseISO(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d, 12); }
function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function todayISO() { return iso(new Date()); }
function addDays(s, n) { const d = parseISO(s); d.setDate(d.getDate() + n); return iso(d); }
function hm(min) { min = Math.max(0, Math.min(min, 24 * 60 - 1)); return pad(Math.floor(min / 60)) + ':' + pad(min % 60); }
function minOf(v) { const [h, m] = String(v || '0:0').split(':').map(Number); return h * 60 + (m || 0); }
function clock(ms) { const d = new Date(ms); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
function dayLabel(s) { const d = parseISO(s); return `יום ${DOW[d.getDay()]} ${d.getDate()}/${d.getMonth() + 1}`; }

/* ---------- helpers ---------- */
function toast(t) {
  const el = $('#toast'); el.textContent = t; el.classList.remove('hidden');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.add('hidden'), 2600);
}
function cfg() { return state.cfg; }
function colName(i) { return (cfg().columns[i] || {}).name || ''; }
function myName() { return colName(cfg().myColumn); }
function otherIdx() { return cfg().myColumn === 0 ? 1 : 0; }
function saveCfg(partial) { state.cfg = JSON.parse(A.setConfig(JSON.stringify(partial))); }

/* ---------- boot ---------- */
const FONTS = [['heebo', 'היבו'], ['rubik', 'רוביק'], ['assistant', 'אסיסטנט + סקולר'], ['varela', 'ורלה עגול'],
  ['frank', 'פרנק רוהל'], ['david', 'דוד'], ['miriam', 'מרים'], ['alef', 'אלף']];
const SIZES = [['s', 'קטן', 0.9], ['m', 'רגיל', 1], ['l', 'גדול', 1.15], ['xl', 'גדול מאוד', 1.3]];
const ext = () => (cfg() && cfg().extra) || {};
const aliases = () => [0, 1, 2].map(i => ((ext().aliases || [])[i] || []));
const parseOpts = () => ({ names: cfg().columns.map(x => x.name), myColumn: cfg().myColumn, aliases: aliases() });
function applyFont() {
  const q = (location.search.match(/[?&]font=(\w+)/) || [])[1];
  document.documentElement.dataset.font = q || ext().font || 'heebo';
  const z = (SIZES.find(x => x[0] === ext().appSize) || SIZES[1])[2];
  document.documentElement.style.zoom = z;
}
function boot() {
  state.day = todayISO();
  state.cfg = JSON.parse(A.getConfig());
  applyFont();
  bindChrome();
  if (!A.hasPermission()) return renderPermission();
  render();
  if (!cfg().configured) openSettings(true);
  else { ['shopping', 'tasks', 'home'].forEach(k => { try { loadList(k); } catch (e) { } }); updateBadges(); handleLaunch(); }
}

function bindChrome() {
  $('#prevDay').onclick = () => go(-1);
  $('#nextDay').onclick = () => go(1);
  $('#todayBtn').onclick = () => { state.day = todayISO(); render(); };
  $('#settingsBtn').onclick = () => openSettings(false);
  $('#dateBtn').onclick = () => { const p = $('#datePick'); p.value = state.day; if (p.showPicker) p.showPicker(); else p.click(); };
  $('#datePick').onchange = e => { if (e.target.value) { state.day = e.target.value; render(); } };
  $$('#tabs button').forEach(b => b.onclick = () => setTab(b.dataset.tab));
  $('#addBtn').onclick = () => state.tab === 'day' ? openAdd({}) : focusAdder();
  $('#voiceBtn').onclick = () => startVoice(state.tab === 'day' ? 'event' : 'list');
  $('#msgBtn').onclick = () => openMessage('');
  $('#overlay').addEventListener('click', e => { if (e.target.id === 'overlay') closeSheet(); });

  const grid = $('#grid');
  grid.addEventListener('click', e => {
    if (state.tab !== 'day') return listClick(e);
    const chip = e.target.closest('.chip');
    if (chip) return openEvent(state.events[+chip.dataset.i]);
    const cell = e.target.closest('.cell');
    if (cell) openAdd({ column: +cell.dataset.col, hour: +cell.dataset.h, date: state.day });
  });
  let sx = 0, sy = 0;
  grid.addEventListener('touchstart', e => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; }, { passive: true });
  grid.addEventListener('touchend', e => {
    const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy;
    if (state.tab === 'day' && Math.abs(dx) > 70 && Math.abs(dy) < 50) go(dx > 0 ? 1 : -1);
  }, { passive: true });
}

function go(n) { state.day = addDays(state.day, n); render(); }

/* ---------- main grid ---------- */
function render() {
  if (state.tab !== 'day') return renderList();
  const c = cfg();
  const isToday = state.day === todayISO();
  const dd = parseISO(state.day);
  const rel = isToday ? 'היום' : (state.day === addDays(todayISO(), 1) ? 'מחר' : (state.day === addDays(todayISO(), -1) ? 'אתמול' : ''));
  const greg = `יום ${DOW[dd.getDay()]} · ${dd.getDate()}.${dd.getMonth() + 1}.${dd.getFullYear()}`;
  if (window.LuzHebcal) {
    $('#dateTitle').textContent = LuzHebcal.format(LuzHebcal.hdate(dd.getFullYear(), dd.getMonth(), dd.getDate()));
    $('#dateSub').textContent = greg + (rel ? ' · ' + rel : '');
  } else {
    $('#dateTitle').textContent = dayLabel(state.day);
    $('#dateSub').textContent = rel;
  }
  const hol = (window.LuzHebcal && ext().showHolidays !== false) ? LuzHebcal.holidays(dd) : [];
  if (dd.getDay() === 6 && window.LuzParasha && ext().showHolidays !== false) {
    const pv = LuzParasha[dd.getFullYear() * 10000 + (dd.getMonth() + 1) * 100 + dd.getDate()];
    if (pv) {
      if (pv[1]) hol.unshift({ name: pv[1], kind: 'day' });
      if (pv[0]) hol.unshift({ name: 'פרשת ' + pv[0], kind: 'parasha' });
    }
  }
  for (let i = 0; i < 3; i++) $('#head' + i).textContent = colName(i);

  state.events = JSON.parse(A.getEvents(state.day, 1));
  const dayStart = parseISO(state.day); dayStart.setHours(0, 0, 0, 0);
  const startMs = dayStart.getTime();
  const hourOf = e => e.begin < startMs ? 0 : new Date(e.begin).getHours();
  const timed = state.events.map((e, i) => ({ e, i })).filter(x => !x.e.allDay);
  const allDay = state.events.map((e, i) => ({ e, i })).filter(x => x.e.allDay);
  const minH = Math.min(c.dayStartHour, ...timed.map(x => hourOf(x.e)), 24);
  const nowH = isToday ? new Date().getHours() : -1;

  const chip = x => {
    const e = x.e;
    const t = e.allDay ? '' : (new Date(e.begin).getMinutes() || e.end - e.begin !== 3600000 ? `<small>\u2066${clock(e.begin)}–${clock(e.end)}\u2069</small>` : '');
    const st = e.color ? ` style="background:${e.color}2e;border-inline-start-color:${e.color}"` : '';
    return `<button class="chip c${e.column}"${st} data-i="${x.i}">${escH(e.title)}${e.recurring ? ' 🔁' : ''}${t}</button>`;
  };
  const cells = (list, h) => [0, 1, 2].map(col =>
    `<div class="cell" data-col="${col}" data-h="${h}">${list.filter(x => x.e.column === col).map(chip).join('')}</div>`).join('');

  let html = '';
  if (DEMO) html += `<div class="card" style="margin-top:8px">מצב הדגמה – באפליקציה המותקנת יוצגו היומנים שלכם.</div>`;
  if (!c.configured) html += `<div class="empty-state"><h2>כמעט מוכן</h2>צריך לבחור איזה יומן מוצג בכל טור.<br><br><button class="btn primary" onclick="openSettings(true)">להגדרות</button></div>`;
  const HICON = { chag: '✡', moed: '✨', fast: '🕯', rc: '🌙', day: '📅', parasha: '📖' };
  if (hol.length) html += `<div class="holiday">${hol.map(h => `<span class="hk-${h.kind}">${h.name.startsWith('חנוכה') ? '🕎' : h.name === 'פורים' || h.name === 'שושן פורים' ? '🎭' : HICON[h.kind]} ${escH(h.name)}</span>`).join('')}</div>`;
  if (allDay.length) html += `<div class="row allday"><div class="hour">כל היום</div>${cells(allDay, -1)}</div>`;
  for (let h = minH; h < 24; h++) {
    html += `<div class="row${h === nowH ? ' now' : ''}" id="h${h}"><div class="hour">${pad(h)}:00</div>${cells(timed.filter(x => hourOf(x.e) === h), h)}</div>`;
  }
  $('#grid').innerHTML = html;

  if (state.scrolledFor !== state.day) {
    state.scrolledFor = state.day;
    const target = isToday ? Math.max(minH, nowH - 1) : Math.max(minH, Math.min(8, ...timed.map(x => hourOf(x.e))));
    const el = document.getElementById('h' + target);
    const banner = $('#grid .holiday');
    $('#grid').scrollTop = el ? el.offsetTop - $('#grid').offsetTop - (banner ? banner.offsetHeight : 0) : 0;
  }
}

function renderPermission() {
  $('#grid').innerHTML = `<div class="empty-state"><h2>ברוכים הבאים ללוז המשפחתי</h2>
    כדי להציג את הלוז, האפליקציה צריכה גישה ליומן שבטלפון (שמסונכרן עם יומן גוגל) ואישור לשלוח התראות.<br><br>
    <button class="btn primary" id="permBtn">מתן הרשאות</button></div>`;
  $('#permBtn').onclick = () => A.requestPermissions();
}
window.onPermissions = ok => {
  state.cfg = JSON.parse(A.getConfig());
  if (!ok) return renderPermission();
  render();
  if (!cfg().configured) openSettings(true);
};

/* ---------- sheets ---------- */
function openSheet(html, back) {
  $('#sheet').innerHTML = html;
  $('#overlay').classList.remove('hidden');
  $('#sheet').scrollTop = 0;
  state.sheetBack = back || null;
}
function closeSheet() { $('#overlay').classList.add('hidden'); $('#sheet').innerHTML = ''; state.sheetBack = null; }
window.onBack = () => {
  if ($('#overlay').classList.contains('hidden')) return false;
  if (state.sheetBack) state.sheetBack(); else closeSheet();
  return true;
};

/* ---------- event colors (Google's event colors; needs app version with listEventColors) ---------- */
const COLOR_NAMES = { '1': 'לבנדר', '2': 'מרווה', '3': 'ענבים', '4': 'פלמינגו', '5': 'בננה', '6': 'מנדרינה', '7': 'טווס', '8': 'גרפיט', '9': 'אוכמניות', '10': 'בזיליקום', '11': 'עגבנייה' };
const colorCache = {};
function eventColors(calId) {
  if (typeof A.listEventColors !== 'function' || calId == null || calId < 0) return [];
  if (!colorCache[calId]) { try { colorCache[calId] = JSON.parse(A.listEventColors(String(calId))); } catch (e) { colorCache[calId] = []; } }
  return colorCache[calId];
}
function colorRow(id, calId, selectedHex, col) {
  const list = eventColors(calId);
  if (!list.length) return '';
  const sel = (selectedHex || '').toUpperCase();
  return `<label class="f">צבע</label><div class="colors" id="${id}">
    <button data-k="" class="sw def c${col}${!sel ? ' on' : ''}" title="ברירת מחדל"></button>
    ${list.map(c => `<button data-k="${c.key}" class="sw${c.color.toUpperCase() === sel ? ' on' : ''}" style="background:${c.color}" title="${COLOR_NAMES[c.key] || ''}"></button>`).join('')}</div>`;
}
function bindColorRow(id, onPick) {
  $$('#' + id + ' .sw').forEach(b => b.onclick = () => { $$('#' + id + ' .sw').forEach(x => x.classList.remove('on')); b.classList.add('on'); if (onPick) onPick(b.dataset.k); });
}

/* ---------- add event ---------- */
function openAdd(pre) {
  const c = cfg();
  const now = new Date();
  const f = {
    title: pre.title || '',
    column: pre.column != null ? pre.column : c.myColumn,
    date: pre.date || state.day,
    allDay: pre.allDay != null ? pre.allDay : pre.hour === -1,
    startMin: pre.startMin != null ? pre.startMin : (pre.hour >= 0 ? pre.hour * 60 : Math.min(23, now.getHours() + 1) * 60),
    endMin: pre.endMin,
    repeat: pre.repeat || 'NONE',
    weekdays: new Set(pre.weekdays || []),
    reminder: pre.reminder != null ? pre.reminder : c.defaultReminder,
    heard: pre.heard || ''
  };
  if (f.endMin == null) f.endMin = f.startMin + 60;
  const notifyDefault = f.column !== c.myColumn;
  const remOpts = REMINDERS.some(r => r[0] === f.reminder) ? REMINDERS : REMINDERS.concat([[f.reminder, f.reminder + ' דקות לפני']]);

  openSheet(`
    <h2>אירוע חדש</h2>
    ${f.heard ? `<div class="heard">🎤 שמעתי: „${escH(f.heard)}”<br><small>בדקו שהכול נכון לפני שמירה</small></div>` : ''}
    <div class="line"><input type="text" id="fTitle" placeholder="מה?" value="${escH(f.title)}">
      <button class="btn small" id="fMic" style="flex:0 0 auto">🎤</button></div>
    <label class="f">של מי</label>
    <div class="seg" id="fCol">${[0, 1, 2].map(i => `<button data-v="${i}" class="c${i}${f.column === i ? ' on' : ''}">${escH(colName(i))}</button>`).join('')}</div>
    <label class="f">תאריך</label>
    <input type="date" id="fDate" value="${f.date}">
    <label class="check"><input type="checkbox" id="fAllDay" ${f.allDay ? 'checked' : ''}> כל היום</label>
    <div class="line" id="fTimes"${f.allDay ? ' style="display:none"' : ''}>
      <div><label class="f">משעה</label><input type="time" id="fStart" value="${hm(f.startMin)}"></div>
      <div><label class="f">עד</label><input type="time" id="fEnd" value="${hm(f.endMin)}"></div>
    </div>
    <label class="f">חזרה</label>
    <select id="fRepeat">
      <option value="NONE">חד־פעמי</option><option value="DAILY">כל יום</option>
      <option value="SCHOOL">ימים א׳–ה׳</option><option value="WEEKLY">כל שבוע (בחירת ימים)</option>
      <option value="MONTHLY">כל חודש</option>
    </select>
    <div class="days" id="fDays"${f.repeat === 'WEEKLY' ? '' : ' style="display:none"'}>
      ${DOW_SHORT.map((d, i) => `<button data-v="${i}" class="${f.weekdays.has(i) ? 'on' : ''}">${d}</button>`).join('')}
    </div>
    <label class="f">תזכורת</label>
    <select id="fRem">${remOpts.map(r => `<option value="${r[0]}"${r[0] === f.reminder ? ' selected' : ''}>${r[1]}</option>`).join('')}</select>
    <div id="fColorBox">${colorRow('fColor', (c.columns[f.column] || {}).calendarId, null, f.column)}</div>
    <label class="check"><input type="checkbox" id="fNotify" ${notifyDefault ? 'checked' : ''}> לשלוח הודעה ל${escH(colName(otherIdx()))}</label>
    <div class="actions"><button class="btn primary" id="fSave">שמירה</button><button class="btn" id="fCancel">ביטול</button></div>
  `);
  $('#fRepeat').value = f.repeat;
  $$('#fCol button').forEach(b => b.onclick = () => {
    $$('#fCol button').forEach(x => x.classList.remove('on')); b.classList.add('on');
    $('#fNotify').checked = +b.dataset.v !== cfg().myColumn;
    $('#fColorBox').innerHTML = colorRow('fColor', (cfg().columns[+b.dataset.v] || {}).calendarId, null, +b.dataset.v);
    bindColorRow('fColor');
  });
  bindColorRow('fColor');
  $('#fAllDay').onchange = e => { $('#fTimes').style.display = e.target.checked ? 'none' : ''; };
  $('#fStart').onchange = () => {
    const s = minOf($('#fStart').value), e = minOf($('#fEnd').value);
    if (e <= s) $('#fEnd').value = hm(s + 60);
  };
  $('#fRepeat').onchange = e => {
    $('#fDays').style.display = e.target.value === 'WEEKLY' ? '' : 'none';
    if (e.target.value === 'WEEKLY' && !$$('#fDays .on').length) {
      const d = parseISO($('#fDate').value || state.day).getDay();
      $$('#fDays button')[d].classList.add('on');
    }
  };
  $$('#fDays button').forEach(b => b.onclick = () => b.classList.toggle('on'));
  $('#fMic').onclick = () => startVoice('event');
  $('#fCancel').onclick = closeSheet;
  $('#fSave').onclick = saveForm;
  if (!f.title && !f.heard) setTimeout(() => $('#fTitle') && $('#fTitle').focus(), 250);
}

function saveForm() {
  const c = cfg();
  const title = $('#fTitle').value.trim();
  if (!title) { toast('חסרה כותרת'); $('#fTitle').focus(); return; }
  const column = +($('#fCol .on') || {}).dataset.v || 0;
  const calendarId = (c.columns[column] || {}).calendarId;
  if (calendarId == null || calendarId < 0) { toast('לא נבחר יומן לטור הזה – בהגדרות'); return; }
  let date = $('#fDate').value || state.day;
  const allDay = $('#fAllDay').checked;
  const startMin = minOf($('#fStart').value);
  let endMin = minOf($('#fEnd').value);
  if (endMin <= startMin) endMin = startMin + 60;
  const repeat = $('#fRepeat').value;
  let rrule = null, days = [];
  if (repeat === 'DAILY') rrule = 'FREQ=DAILY';
  if (repeat === 'MONTHLY') rrule = 'FREQ=MONTHLY';
  if (repeat === 'WEEKLY' || repeat === 'SCHOOL') {
    days = repeat === 'SCHOOL' ? [0, 1, 2, 3, 4] : $$('#fDays .on').map(b => +b.dataset.v);
    if (!days.length) days = [parseISO(date).getDay()];
    for (let i = 0; i < 7 && !days.includes(parseISO(date).getDay()); i++) date = addDays(date, 1);
    rrule = 'FREQ=WEEKLY;WKST=SU;BYDAY=' + days.map(d => RRULE_DAY[d]).join(',');
  }
  const reminder = +$('#fRem').value;
  const colorKey = ($('#fColor .sw.on') || { dataset: {} }).dataset.k || null;
  const res = JSON.parse(A.insertEvent(JSON.stringify({ title, calendarId, date, allDay, startMin, endMin, rrule, reminder, colorKey })));
  if (!res.ok) {
    toast('השמירה נכשלה – ייתכן שאין הרשאת עריכה ליומן הזה');
    console.log(res.error);
    return;
  }
  if ($('#fNotify').checked && c.topic) {
    A.sendMessage(`נוסף ללוז · ${myName()}`, `${title} – ${colName(column)}\n${describeWhen(date, allDay, startMin, endMin, repeat, days)}`);
  }
  closeSheet();
  toast('נשמר ✓');
  state.day = date;
  render();
}

function describeWhen(date, allDay, s, e, repeat, days) {
  let t = dayLabel(date) + ' · ' + (allDay ? 'כל היום' : `\u2066${hm(s)}–${hm(e)}\u2069`);
  if (repeat === 'DAILY') t += ' · כל יום';
  if (repeat === 'MONTHLY') t += ' · כל חודש';
  if (repeat === 'SCHOOL') t += ' · ימים א׳–ה׳';
  if (repeat === 'WEEKLY') t += ' · כל שבוע (' + days.map(d => DOW_SHORT[d] + '׳').join(', ') + ')';
  return t;
}

/* ---------- event details ---------- */
function openEvent(e) {
  if (!e) return;
  const when = e.allDay ? 'כל היום' : `\u2066${clock(e.begin)}–${clock(e.end)}\u2069`;
  openSheet(`
    <h2>${escH(e.title)}</h2>
    <div class="card c${e.column}"><div class="meta">
      🗓 ${dayLabel(state.day)} · ${when}<br>👤 ${escH(colName(e.column))}
      ${e.recurring ? '<br>🔁 אירוע חוזר' : ''}${e.location ? '<br>📍 ' + escH(e.location) : ''}
    </div></div>
    ${colorRow('eColor', e.calendarId, e.color, e.column)}
    <div class="actions"><button class="btn" id="eOpen">עריכה ביומן</button><button class="btn" id="eRemind">תזכורת ל${escH(colName(otherIdx()))}</button></div>
    <div class="actions" id="eDelBox"><button class="btn danger" id="eDel">מחיקה</button><button class="btn" id="eClose">סגירה</button></div>
  `);
  $('#eClose').onclick = closeSheet;
  bindColorRow('eColor', key => {
    const r = JSON.parse(A.setEventColor(String(e.eventId), key || ''));
    if (!r.ok) return toast('לא ניתן לשנות צבע לאירוע הזה');
    toast(e.recurring ? 'הצבע עודכן לכל הסדרה ✓' : 'הצבע עודכן ✓');
    setTimeout(render, 300);
  });
  $('#eOpen').onclick = () => { A.openEvent(String(e.eventId), String(e.begin), String(e.end)); closeSheet(); };
  $('#eRemind').onclick = () => {
    if (!cfg().topic) return toast('צריך קוד משפחתי בהגדרות');
    A.sendMessage(`תזכורת מ${myName()}`, `${e.title} – ${dayLabel(state.day)} ${when}`);
    closeSheet();
  };
  $('#eDel').onclick = () => {
    $('#eDelBox').innerHTML = e.recurring
      ? `<button class="btn danger" id="dOne">רק הפעם</button><button class="btn danger" id="dAll">כל הסדרה</button><button class="btn" id="dNo">ביטול</button>`
      : `<button class="btn danger" id="dAll">כן, למחוק</button><button class="btn" id="dNo">ביטול</button>`;
    $('#dNo').onclick = closeSheet;
    const del = only => {
      const r = JSON.parse(A.deleteEvent(String(e.eventId), String(e.begin), only));
      if (!r.ok) return toast('המחיקה נכשלה – ייתכן שאין הרשאת עריכה');
      closeSheet(); toast('נמחק'); render();
    };
    $('#dAll').onclick = () => del(false);
    if ($('#dOne')) $('#dOne').onclick = () => del(true);
  };
}

/* ---------- messages ---------- */
function openMessage(prefill) {
  const c = cfg();
  const other = colName(otherIdx());
  if (!c.topic) {
    openSheet(`<h2>הודעה ל${escH(other)}</h2>
      <p>כדי לשלוח הודעות בין הטלפונים צריך להגדיר פעם אחת "קוד משפחתי" זהה בשני הטלפונים. בהגדרות לוחצים „🎲 קוד אקראי” ומשתפים אותו.</p>
      <div class="actions"><button class="btn primary" id="toSet">להגדרות</button><button class="btn" id="mC">סגירה</button></div>`);
    $('#toSet').onclick = () => openSettings(false);
    $('#mC').onclick = closeSheet;
    return;
  }
  openSheet(`<h2>הודעה ל${escH(other)}</h2>
    <div class="line"><textarea id="msgText" placeholder="מה לכתוב?">${escH(prefill)}</textarea></div>
    <div class="quick">${QUICK_MSGS.map(q => `<button>${escH(q)}</button>`).join('')}</div>
    <div class="actions"><button class="btn primary" id="mSend">שליחה</button><button class="btn small" id="mMic">🎤</button><button class="btn" id="mC">ביטול</button></div>`);
  $$('.quick button').forEach(b => b.onclick = () => { $('#msgText').value = b.textContent; });
  $('#mMic').onclick = () => startVoice('message');
  $('#mC').onclick = closeSheet;
  $('#mSend').onclick = () => {
    const t = $('#msgText').value.trim();
    if (!t) return toast('ההודעה ריקה');
    A.sendMessage(`הודעה מ${myName()}`, t);
    closeSheet();
    toast('שולח…');
  };
}
window.onMessageSent = (ok, err) => toast(ok ? 'ההודעה נשלחה ✓' : 'השליחה נכשלה – בדקו אינטרנט ושהאתר ntfy.sh פתוח בסינון');

/* ---------- voice ---------- */
function startVoice(target) { state.voiceTarget = target; A.startVoice(); }
window.onVoiceResult = (text, err) => {
  text = cleanSpeech(text);
  if (!text) {
    if (err === 'no-recognizer') toast('לא נמצא זיהוי דיבור – עדכנו את אפליקציית Google בטלפון');
    return;
  }
  if (state.voiceTarget === 'list') return addToList(state.tab, text);
  const routed = routeVoice(text);
  if (routed) { setTab(routed.key); return addToList(routed.key, routed.text); }
  if (state.voiceTarget === 'message') {
    const ta = $('#msgText');
    if (ta) ta.value = (ta.value ? ta.value + ' ' : '') + text; else openMessage(text);
    return;
  }
  openFromText(text);
};
function openFromText(text) {
  const c = cfg();
  const p = LuzParser.parse(text, new Date(), parseOpts());
  openAdd({
    title: p.title, column: p.column != null ? p.column : c.myColumn, date: p.date, allDay: p.allDay,
    startMin: p.startMin, endMin: p.endMin, repeat: p.repeat, weekdays: p.weekdays,
    reminder: p.reminder != null ? p.reminder : c.defaultReminder, heard: text
  });
}

/* ---------- settings ---------- */
function openSettings(first) {
  const c = cfg();
  const cals = JSON.parse(A.listCalendars());
  const guess = i => {
    const cur = c.columns[i].calendarId;
    if (cur >= 0) return cur;
    if (i === c.myColumn) { const p = cals.find(x => x.primary); return p ? p.id : -1; }
    if (i === 2) { const f = cals.find(x => /משפח|ילד|family|kids/i.test(x.name)); return f ? f.id : -1; }
    return -1;
  };
  const calOpts = sel => `<option value="-1">— לא נבחר —</option>` + cals.map(k =>
    `<option value="${k.id}"${k.id === sel ? ' selected' : ''}>${escH(k.name)}${k.name !== k.account ? ' · ' + escH(k.account) : ''}${k.writable ? '' : ' (צפייה בלבד)'}${k.synced ? '' : ' (לא מסונכרן)'}</option>`).join('');
  const remSel = REMINDERS.map(r => `<option value="${r[0]}"${r[0] === c.defaultReminder ? ' selected' : ''}>${r[1]}</option>`).join('');
  const hours = [4, 5, 6, 7, 8, 9, 10].map(h => `<option value="${h}"${h === c.dayStartHour ? ' selected' : ''}>${pad(h)}:00</option>`).join('');

  openSheet(`
    <h2>${first ? 'הגדרה ראשונית' : 'הגדרות'}</h2>
    ${first ? '<p class="help">בוחרים שם ויומן לכל אחד משלושת הטורים. את אותה הגדרה עושים גם בטלפון השני.</p>' : ''}
    <h3>של מי הטלפון הזה?</h3>
    <div class="seg" id="sMe">${[0, 1].map(i => `<button data-v="${i}" class="${c.myColumn === i ? 'on' : ''}">${escH(colName(i))}</button>`).join('')}</div>

    <h3>הטורים</h3>
    ${[0, 1, 2].map(i => `<div class="card c${i}">
      <label class="f" style="margin-top:0">שם הטור</label><input type="text" id="sName${i}" value="${escH(colName(i))}">
      <label class="f">כינויים לזיהוי בהקלטה (מופרדים בפסיק)</label><input type="text" id="sAlias${i}" value="${escH(aliases()[i].join(', '))}" placeholder="${i === 2 ? 'למשל: שמות הילדים' : 'למשל: שם פרטי'}">
      <label class="f">יומן ראשי (לשם נוספים אירועים חדשים)</label><select id="sCal${i}">${calOpts(guess(i))}</select>
      <details style="margin:8px 0 0"><summary style="font-weight:600;font-size:14px">יומנים נוספים בטור הזה (${(c.columns[i].extraIds || []).length})</summary>
        ${cals.map(k => `<label class="check" style="margin:6px 0"><input type="checkbox" class="sExtra${i}" value="${k.id}"${(c.columns[i].extraIds || []).includes(k.id) ? ' checked' : ''}> ${escH(k.name)}${k.name !== k.account ? ' · ' + escH(k.account) : ''}</label>`).join('') || '<p class="help">לא נמצאו יומנים</p>'}
        <p class="help">למשל: חגים בישראל, יומן בית הספר, יומן משותף נוסף. מוצגים בטור, ואירועים חדשים נשמרים ביומן הראשי.</p>
      </details></div>`).join('')}
    ${cals.length ? '' : '<p class="help">⚠ לא נמצאו יומנים בטלפון. ודאו שאפליקציית Google Calendar מותקנת ומסונכרנת.</p>'}

    <h3>הודעות בין הטלפונים</h3>
    <p class="help">שני הטלפונים צריכים את אותו קוד. בטלפון אחד לוחצים „🎲 קוד אקראי” ← „שיתוף הקוד”, ובשני מדביקים ושומרים.</p>
    <input type="text" id="sTopic" class="code" value="${escH(c.topic || (first ? A.newTopic() : ''))}" placeholder="קוד משפחתי">
    <div class="actions" style="margin-top:8px">
      <button class="btn small" id="sNew">🎲 קוד אקראי</button><button class="btn small" id="sShare">שיתוף הקוד</button><button class="btn small" id="sTest">הודעת בדיקה</button>
    </div>
    <label class="check"><input type="checkbox" id="sNtfy" ${c.usesNtfyApp ? 'checked' : ''}> מקבלים הודעות דרך אפליקציית ntfy (מיידי)</label>
    <p class="help" style="margin-top:-6px">בלי ntfy ההודעות נבדקות כל ~15 דקות ובכל פתיחה של האפליקציה.</p>

    <h3>התראות</h3>
    <label class="check"><input type="checkbox" id="sMorning" ${c.morningEnabled ? 'checked' : ''}> סיכום בוקר של הלוז</label>
    <div class="line"><div><label class="f" style="margin-top:0">שעת הסיכום</label><input type="time" id="sMorningTime" value="${hm(c.morningMinutes)}"></div>
      <div><label class="f" style="margin-top:0">תזכורת לאירוע חדש</label><select id="sRem">${remSel}</select></div></div>
    <label class="f">הלוח מתחיל בשעה</label><select id="sStart">${hours}</select>
    <h3>מראה</h3>
    <label class="f" style="margin-top:0">גופן</label>
    <select id="sFont">${FONTS.map(f => `<option value="${f[0]}"${f[0] === document.documentElement.dataset.font ? ' selected' : ''}>${f[1]}</option>`).join('')}</select>
    <p class="help" style="margin:4px 0 0">הגופן חל גם על הווידג'ט.</p>
    <label class="check"><input type="checkbox" id="sHol" ${ext().showHolidays !== false ? 'checked' : ''}> הצגת חגים, צומות, ראשי חודשים ופרשת השבוע</label>
    <div class="line"><div><label class="f">גודל טקסט באפליקציה</label><select id="sAppSize">${SIZES.map(x => `<option value="${x[0]}"${x[0] === (ext().appSize || 'm') ? ' selected' : ''}>${x[1]}</option>`).join('')}</select></div>
      <div><label class="f">גודל טקסט בווידג'ט</label><select id="sWidgetSize">${SIZES.map(x => `<option value="${x[0]}"${x[0] === (ext().widgetSize || 'm') ? ' selected' : ''}>${x[1]}</option>`).join('')}</select></div></div>
    <p class="help" style="margin:4px 0 0">את גודל הווידג'ט עצמו משנים במסך הבית: לחיצה ארוכה עליו ← גרירת המסגרת.</p>

    <details><summary>איך מחברים את היומנים של שנינו?</summary><div class="help">
      <ol>
        <li>במחשב, בכתובת calendar.google.com: ליד היומן שלך ← ⋮ ← „הגדרות ושיתוף” ← „שיתוף עם אנשים מסוימים” ← מוסיפים את המייל של בן/בת הזוג עם ההרשאה „ביצוע שינויים באירועים”. עושים אותו דבר גם מהחשבון השני.</li>
        <li>ליומן הילדים והמשפחה: „יומנים אחרים” ← ＋ ← „יצירת יומן חדש” בשם „משפחה”, ומשתפים אותו באותה דרך.</li>
        <li>בטלפון, באפליקציית יומן Google: תפריט ← הגדרות ← בחשבון שלכם מסמנים שהיומנים המשותפים מסונכרנים ומוצגים.</li>
        <li>חוזרים לכאן ובוחרים יומן לכל טור.</li>
      </ol></div></details>

    <div class="actions"><button class="btn primary" id="sSave">שמירה</button>${first ? '' : '<button class="btn" id="sCancel">ביטול</button>'}</div>
    <div class="foot">גרסת אפליקציה ${escH(A.appVersion())} · ${A.isLocalCopy() ? 'עותק שמור (האתר לא נגיש כרגע)' : 'מחובר לעדכונים'}<br>
      <button class="btn small" id="sReload" style="margin-top:8px">בדיקת עדכונים</button></div>
  `, first ? () => toast('צריך לשמור את ההגדרות') : null);

  $$('#sMe button').forEach(b => b.onclick = () => { $$('#sMe button').forEach(x => x.classList.remove('on')); b.classList.add('on'); });
  [0, 1].forEach(i => $('#sName' + i).oninput = e => { $$('#sMe button')[i].textContent = e.target.value || '—'; });
  $('#sNew').onclick = () => { $('#sTopic').value = A.newTopic(); };
  $('#sShare').onclick = () => {
    const t = $('#sTopic').value.trim();
    if (!t) return toast('קודם יוצרים קוד');
    A.share(`הקוד המשפחתי ללוז:\n${t}\n\nבאפליקציה „לוז משפחתי” ← הגדרות ← מדביקים בשדה „קוד משפחתי” ← שמירה.`);
  };
  $('#sTest').onclick = () => {
    collectSettings();
    if (!cfg().topic) return toast('קודם יוצרים קוד');
    A.sendMessage('בדיקה', `הודעת בדיקה מ${myName()} ✓`);
    toast('שולח הודעת בדיקה…');
  };
  $('#sSave').onclick = () => { collectSettings(); closeSheet(); toast('נשמר ✓'); state.scrolledFor = null; render(); handleLaunch(); };
  if ($('#sCancel')) $('#sCancel').onclick = closeSheet;
  $('#sFont').onchange = e => { document.documentElement.dataset.font = e.target.value; };
  $('#sReload').onclick = () => { toast('טוען מחדש…'); A.reloadApp(); };
}

function collectSettings() {
  const me = +(($('#sMe .on') || {}).dataset || {}).v || 0;
  saveCfg({
    columns: [0, 1, 2].map(i => ({ name: $('#sName' + i).value.trim(), calendarId: +$('#sCal' + i).value, extraIds: $$('.sExtra' + i + ':checked').map(x => +x.value).filter(id => id !== +$('#sCal' + i).value) })),
    myColumn: me,
    topic: $('#sTopic').value.trim(),
    usesNtfyApp: $('#sNtfy').checked,
    morningEnabled: $('#sMorning').checked,
    morningMinutes: minOf($('#sMorningTime').value || '06:30'),
    defaultReminder: +$('#sRem').value,
    dayStartHour: +$('#sStart').value,
    extra: Object.assign({}, ext(), { showHolidays: $('#sHol').checked, aliases: [0, 1, 2].map(i => $('#sAlias' + i).value.split(/[,،]/).map(x => x.trim()).filter(Boolean)), font: $('#sFont').value, appSize: $('#sAppSize').value, widgetSize: $('#sWidgetSize').value })
  });
  applyFont();
}


/* ---------- lists: shopping / tasks / home (stored in the family Google calendar, synced between phones) ---------- */
const LISTS = {
  shopping: { title: 'רשימת קניות', placeholder: 'מה לקנות? (אפשר כמה, מופרדים בפסיק)', owners: false, doneLabel: 'נקנו', empty: 'הרשימה ריקה.<br>מוסיפים בכתב למעלה, או בלחיצה על 🎤:<br>„חלב, לחם ושתי עגבניות”' },
  tasks: { title: 'משימות', placeholder: 'משימה חדשה', owners: true, doneLabel: 'בוצעו', empty: 'אין משימות פתוחות 👍<br>מוסיפים בכתב או ב-🎤, למשל:<br>„לאבא לשלם ארנונה”' },
  home: { title: 'דברים לטיפול בבית', placeholder: 'מה צריך לטפל?', owners: true, doneLabel: 'טופלו', empty: 'אין כרגע דברים לטיפול 🏠<br>למשל: „ברז מטפטף במקלחת”' }
};

function setTab(t) {
  state.tab = t;
  $$('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === t));
  $('#heads').classList.toggle('hidden', t !== 'day');
  $('.top .nav#prevDay').style.visibility = $('.top .nav#nextDay').style.visibility = t === 'day' ? '' : 'hidden';
  $('#todayBtn').style.visibility = t === 'day' ? '' : 'hidden';
  if (t !== 'day') state.lists[t] = null;
  render();
  if (t !== 'day') $('#grid').scrollTop = 0;
}

function parseList(text) {
  const names = cfg().columns.map(c => c.name);
  return String(text || '').split('\n').map(l => l.trim()).filter(Boolean).map(l => {
    const m = l.match(/^\[( |x|X)\]\s?(.*)$/);
    let done = false, t = l, owner = null;
    if (m) { done = m[1] !== ' '; t = m[2]; }
    const o = t.match(/^(.*?)\s*\(([^()]+)\)$/);
    if (o && names.includes(o[2].trim())) { t = o[1]; owner = names.indexOf(o[2].trim()); }
    return { text: t.trim(), done, owner };
  }).filter(x => x.text);
}
function serializeList(items) {
  return items.map(i => `${i.done ? '[x]' : '[ ]'} ${i.text}${i.owner != null ? ` (${colName(i.owner)})` : ''}`).join('\n');
}
function loadList(key) {
  const r = JSON.parse(A.getNote(key));
  if (!r.ok) { state.lists[key] = { error: r.error, items: [] }; return state.lists[key]; }
  state.lists[key] = { items: parseList(r.text) };
  return state.lists[key];
}
/* read fresh → change → write, so changes from the other phone aren't lost */
function listOp(key, fn) {
  const l = loadList(key);
  if (l.error) { toast(l.error === 'no-calendar' ? 'צריך לבחור יומן לטור המשפחה בהגדרות' : 'שגיאה בגישה ליומן'); return false; }
  fn(l.items);
  const w = JSON.parse(A.setNote(key, serializeList(l.items)));
  if (!w.ok) { toast('השמירה נכשלה – אולי אין הרשאת עריכה ליומן המשפחה'); return false; }
  updateBadges();
  return true;
}

const cleanSpeech = t => String(t || '').replace(/[\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff\u00a0]/g, ' ').replace(/[״“”]/g, '"').replace(/\s+/g, ' ').trim();
const LIST_WORD = /^[ולב]{0,2}ה?(?:רשימת|רשימה|רשימות|קניות|קנייה|קניה|סל|לקנות|קנות|משימות|משימה|לטיפול|טיפול|בבית|הבית|לבית)[,.:;!?]*$/;
function splitShopping(text) {
  let t = ' ' + cleanSpeech(text) + ' ';
  t = t.replace(/(?<![א-ת])(?:תוסיף|תוסיפי|הוסף|תכניס|תכניסי|תרשום|תרשמי|צריך|צריכה|צריכים|גם)(?![א-ת])/g, ' ')
       .replace(/(?<![א-ת])(?:ל|ב)?(?:רשימת\s)?ה?קניות(?![א-ת])/g, ' ')
       .replace(/(?<![א-ת])(?:לקנות|לרשימה|ברשימה)(?![א-ת])/g, ' ');
  const EXC = new Set(['ופל', 'ופלים', 'וניל', 'וודקה', 'וזלין', 'ויטמין', 'ויטמינים', 'ופלה']);
  const out = [];
  t.split(/[,،]|\s+וגם\s+/).forEach(chunk => {
    let cur = [];
    chunk.trim().split(/\s+/).filter(Boolean).forEach(w => {
      if (cur.length && w.length > 2 && w[0] === 'ו' && !EXC.has(w)) { out.push(cur.join(' ')); cur = [w.slice(1)]; }
      else cur.push(w);
    });
    if (cur.length) out.push(cur.join(' '));
  });
  return out.map(x => x.split(' ').filter(w => !LIST_WORD.test(w) && !/^(?:תוסיף|תוסיפי|הוסף|תכניס|תכניסי|תרשום|תרשמי)$/.test(w)).join(' ').replace(/^[,.:;\s]+|[,.:;\s]+$/g, '').trim())
    .filter(x => x.length > 1);
}
function cleanTask(text) {
  return (' ' + cleanSpeech(text) + ' ').replace(/(?<![א-ת])(?:תוסיף|תוסיפי|הוסף|תכניס|תרשום|תרשמי|למשימות|משימה|לרשימת הבית|לטיפול בבית|לבית)(?![א-ת])/g, ' ').replace(/\s+/g, ' ').trim();
}
function routeVoice(text) {
  const t = cleanSpeech(text);
  if (/^(?:תוסיף |תוסיפי |הוסף |תכניס |תכניסי |תרשום |תרשמי )?(?:ל?רשימת ה?(?:קניות|קנייה|קניה)|לקניות|קניות|לקנות|לסל)(?![א-ת])/.test(t) || /(?<![א-ת])(?:ל|ב)רשימת ה?קניות$/.test(t)) return { key: 'shopping', text: t };
  if (/^(?:תוסיף |תוסיפי |הוסף |תכניס |תרשום )?(?:למשימות|משימה)(?![א-ת])/.test(t)) return { key: 'tasks', text: t };
  if (/^(?:תוסיף |תוסיפי |הוסף |תכניס |תרשום )?(?:לטיפול בבית|לרשימת הבית|לבית)(?![א-ת])/.test(t)) return { key: 'home', text: t };
  return null;
}

function addToList(key, text, owner) {
  const def = LISTS[key];
  let entries;
  if (key === 'shopping') entries = splitShopping(text).map(t => ({ text: t, owner: null }));
  else {
    let o = owner != null ? owner : null, t = text;
    if (o == null) {
      const p = LuzParser.parse(text, new Date(), parseOpts());
      const explicit = /(?<![א-ת])(?:של|ל|בשביל)\s?(?:ה)?(?:אבא|אמא|אשתי|בעלי|ילדים)|שלי|טור|יומן/.test(text) || cfg().columns.some(c => text.includes(c.name)) || aliases().some(a => a.some(x => text.includes(x)));
      if (explicit && p.column != null) o = p.column;
      t = t.replace(/(?<![א-ת])(?:ל|ב|של)?(?:ה)?(?:טור|יומן)\s(?:של\s)?\S+/, ' ');
      cfg().columns.forEach(c => { t = t.replace(new RegExp(`(?<![א-ת])(?:של|ל|בשביל)\\s?(?:ה)?${c.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![א-ת])`), ' '); });
      t = t.replace(/(?<![א-ת])(?:לאשתי|לבעלי|של אשתי|של בעלי|שלי)(?![א-ת])/g, ' ');
    }
    t = cleanTask(t);
    entries = t ? [{ text: t, owner: o }] : [];
  }
  if (!entries.length) return toast('לא הבנתי מה להוסיף');
  const ok = listOp(key, items => {
    entries.slice().reverse().forEach(e => {
      const ex = items.find(i => i.text === e.text);
      if (ex) { ex.done = false; if (e.owner != null) ex.owner = e.owner; }
      else items.unshift({ text: e.text, done: false, owner: e.owner });
    });
  });
  if (ok) {
    toast(`נוסף ל${def.title}: ${entries.map(e => e.text).join(', ')}`);
    if (state.tab === key) renderList(true);
  }
}

function renderList(keepInput) {
  const key = state.tab, def = LISTS[key];
  const prevVal = keepInput === true && $('#adderInput') ? '' : ($('#adderInput') ? $('#adderInput').value : '');
  const l = state.lists[key] || loadList(key);
  const other = colName(otherIdx());
  if (state.owner === undefined) state.owner = null;
  const row = (i, idx) => `<div class="item${i.done ? ' done' : ''}" data-idx="${idx}">
      <button class="box" data-act="toggle">${i.done ? '✓' : ''}</button>
      <div class="txt" data-act="toggle">${escH(i.text)}</div>
      ${i.owner != null ? `<span class="who c${i.owner}">${escH(colName(i.owner))}</span>` : ''}
      <button class="edit" data-act="edit" aria-label="עריכה">✎</button>
      <button class="del" data-act="del" aria-label="מחיקה">×</button></div>`;
  const open = l.items.map((i, idx) => [i, idx]).filter(x => !x[0].done);
  const done = l.items.map((i, idx) => [i, idx]).filter(x => x[0].done);
  let html = `<div class="list-wrap">
    <div class="adder"><input type="text" id="adderInput" placeholder="${def.placeholder}" enterkeyhint="done" value="${escH(prevVal)}"><button class="btn primary" data-act="add">הוספה</button></div>`;
  if (def.owners) html += `<div class="owners">${[[null, 'כללי'], [0, colName(0)], [1, colName(1)], [2, colName(2)]].map(o =>
      `<button data-act="owner" data-o="${o[0] == null ? '' : o[0]}" class="${o[0] == null ? '' : 'c' + o[0]}${state.owner === o[0] ? ' on' : ''}">${escH(o[1])}</button>`).join('')}</div>`;
  if (l.error) html += `<div class="list-empty">${l.error === 'no-calendar' ? 'כדי לשמור רשימות צריך לבחור יומן לטור „' + escH(colName(2)) + '” בהגדרות.' : 'לא הצלחתי לקרוא את הרשימה מהיומן.'}</div>`;
  else if (!l.items.length) html += `<div class="list-empty">${def.empty}</div>`;
  else {
    html += open.map(x => row(x[0], x[1])).join('');
    if (done.length) html += `<div class="sec">${def.doneLabel} (${done.length})</div>` + done.map(x => row(x[0], x[1])).join('');
    html += `<div class="list-actions">
      ${done.length ? `<button class="btn" data-act="clear">ניקוי מה שסומן (${done.length})</button>` : ''}
      ${open.length && cfg().topic ? `<button class="btn" data-act="send">📣 שליחה ל${escH(other)}</button>` : ''}
      ${open.length ? `<button class="btn" data-act="share">שיתוף</button>` : ''}
    </div>`;
  }
  html += `<p class="help" style="text-align:center;margin-top:18px;color:#9AA3AF;font-size:12px">הרשימה משותפת לשני הטלפונים ומסתנכרנת דרך יומן Google</p></div>`;
  $('#grid').innerHTML = html;
  const inp = $('#adderInput');
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); submitAdder(); } };
  updateBadges();
}

function submitAdder() {
  const inp = $('#adderInput'); const v = inp.value.trim();
  if (!v) return inp.focus();
  inp.value = '';
  if (state.tab === 'shopping') addToList('shopping', v);
  else addToList(state.tab, v, state.owner);
  setTimeout(() => $('#adderInput') && $('#adderInput').focus(), 50);
}
function focusAdder() { const i = $('#adderInput'); if (i) i.focus(); }

function listClick(e) {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act, key = state.tab;
  const itemEl = e.target.closest('.item');
  const cur = state.lists[key] && state.lists[key].items;
  const target = itemEl && cur ? cur[+itemEl.dataset.idx] : null;
  const same = (a, b) => a.text === b.text;
  if (act === 'add') return submitAdder();
  if (act === 'owner') { state.owner = b.dataset.o === '' ? null : +b.dataset.o; return renderList(); }
  if (act === 'toggle' && target) { listOp(key, items => { const i = items.find(x => same(x, target)); if (i) i.done = !i.done; }); return renderList(); }
  if (act === 'edit' && target) return openEditItem(key, target);
  if (act === 'del' && target) { listOp(key, items => { const k = items.findIndex(x => same(x, target)); if (k >= 0) items.splice(k, 1); }); return renderList(); }
  if (act === 'clear') { listOp(key, items => { for (let k = items.length - 1; k >= 0; k--) if (items[k].done) items.splice(k, 1); }); return renderList(); }
  const openItems = (cur || []).filter(i => !i.done).map(i => '• ' + i.text + (i.owner != null ? ` (${colName(i.owner)})` : '')).join('\n');
  if (act === 'send') { A.sendMessage(`${LISTS[key].title} · ${myName()}`, openItems); toast('שולח…'); }
  if (act === 'share') A.share(`${LISTS[key].title}:\n${openItems}`);
}

function openEditItem(key, item) {
  const def = LISTS[key];
  let owner = item.owner;
  openSheet(`<h2>עריכה – ${escH(def.title)}</h2>
    <input type="text" id="eiText" value="${escH(item.text)}">
    ${def.owners ? `<label class="f">של מי</label><div class="owners" style="margin:0">${[[null, 'כללי'], [0, colName(0)], [1, colName(1)], [2, colName(2)]].map(o =>
      `<button data-o="${o[0] == null ? '' : o[0]}" class="${o[0] == null ? '' : 'c' + o[0]}${owner === o[0] ? ' on' : ''}">${escH(o[1])}</button>`).join('')}</div>` : ''}
    <label class="check"><input type="checkbox" id="eiDone" ${item.done ? 'checked' : ''}> ${def.doneLabel === 'נקנו' ? 'נקנה' : 'בוצע'}</label>
    <div class="actions"><button class="btn primary" id="eiSave">שמירה</button><button class="btn danger" id="eiDel">מחיקה</button><button class="btn" id="eiCancel">ביטול</button></div>`);
  $$('#sheet .owners button').forEach(b => b.onclick = () => {
    $$('#sheet .owners button').forEach(x => x.classList.remove('on')); b.classList.add('on');
    owner = b.dataset.o === '' ? null : +b.dataset.o;
  });
  const inp = $('#eiText');
  setTimeout(() => { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); }, 200);
  inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('#eiSave').click(); } };
  $('#eiCancel').onclick = closeSheet;
  $('#eiDel').onclick = () => {
    listOp(key, items => { const k = items.findIndex(x => x.text === item.text); if (k >= 0) items.splice(k, 1); });
    closeSheet(); renderList(); toast('נמחק');
  };
  $('#eiSave').onclick = () => {
    const t = inp.value.trim();
    if (!t) return toast('הטקסט ריק');
    const done = $('#eiDone').checked;
    listOp(key, items => {
      const i = items.find(x => x.text === item.text);
      if (i) { i.text = t; i.owner = def.owners ? owner : null; i.done = done; }
      else items.unshift({ text: t, owner: def.owners ? owner : null, done });
    });
    closeSheet(); renderList(); toast('עודכן ✓');
  };
}

function updateBadges() {
  ['shopping', 'tasks', 'home'].forEach(k => {
    const l = state.lists[k]; const btn = $(`#tabs button[data-tab="${k}"]`);
    const n = l && l.items ? l.items.filter(i => !i.done).length : 0;
    const label = { shopping: '🛒 קניות', tasks: '✅ משימות', home: '🔧 בית' }[k];
    btn.innerHTML = label + (n ? `<span class="badge">${n}</span>` : '');
  });
}

/* ---------- launches from widget / share ---------- */
function handleLaunch() {
  let a = {};
  try { a = JSON.parse(A.consumeLaunchAction() || '{}'); } catch (e) { }
  if (!a.action || !cfg().configured) return;
  if (a.action === 'voice') startVoice('event');
  else if (a.action === 'add') openAdd({});
  else if (a.action === 'message') openMessage('');
  else if (a.action === 'text' && a.text) openFromText(a.text);
  else if (['shopping', 'tasks', 'home'].includes(a.action)) setTab(a.action);
}
window.onLaunchAction = () => { if (A.hasPermission()) handleLaunch(); };
const LOADED_AT = Date.now();
window.onAppResume = () => {
  if (Date.now() - LOADED_AT > 20 * 60 * 1000 && typeof A.reloadApp === 'function' && $('#overlay').classList.contains('hidden')) { A.reloadApp(); return; }
  if (!state.cfg || !A.hasPermission()) return;
  state.cfg = JSON.parse(A.getConfig());
  if (state.tab !== 'day') state.lists[state.tab] = null;
  if ($('#overlay').classList.contains('hidden') && !(document.activeElement && document.activeElement.id === 'adderInput')) render();
};

/* ---------- demo bridge (plain browser) ---------- */
const demoNotes = { shopping: '[ ] חלב\n[ ] לחם\n[ ] 2 עגבניות\n[ ] שמן זית\n[x] ביצים', tasks: '[ ] לשלם ארנונה (אבא)\n[ ] להזמין תור לרופא ילדים (אמא)\n[x] לחדש ביטוח רכב (אבא)', home: '[ ] ברז מטפטף במקלחת (אבא)\n[ ] להחליף נורה במסדרון\n[ ] לתלות מדף בחדר ילדים' };
function makeDemoBridge() {
  let conf = {
    columns: [{ name: 'אבא', calendarId: 1 }, { name: 'אמא', calendarId: 2 }, { name: 'ילדים ומשפחה', calendarId: 3 }],
    myColumn: 0, topic: '', usesNtfyApp: false, morningEnabled: true, morningMinutes: 390, defaultReminder: 15,
    dayStartHour: 6, configured: true, extra: {}
  };
  const at = (h, m) => { const d = parseISO(state.day || todayISO()); d.setHours(h, m || 0, 0, 0); return d.getTime(); };
  return {
    appVersion: () => 'demo', isLocalCopy: () => false, hasPermission: () => true, canNotify: () => true,
    getConfig: () => JSON.stringify(conf),
    setConfig: j => { conf = Object.assign(conf, JSON.parse(j)); return JSON.stringify(conf); },
    requestPermissions: () => { }, listCalendars: () => JSON.stringify([
      { id: 1, name: 'אבא', account: 'abba@gmail.com', writable: true, primary: true, synced: true },
      { id: 2, name: 'אמא', account: 'ima@gmail.com', writable: true, primary: false, synced: true },
      { id: 3, name: 'משפחה', account: 'abba@gmail.com', writable: true, primary: false, synced: true }]),
    getEvents: () => JSON.stringify([
      { eventId: 1, title: 'שיעור', begin: at(6, 15), end: at(7), allDay: false, column: 0, recurring: true },
      { eventId: 2, title: 'עבודה', begin: at(8), end: at(16), allDay: false, column: 0, recurring: true },
      { eventId: 3, title: 'הסעה לגן', begin: at(7, 30), end: at(8), allDay: false, column: 1, recurring: true },
      { eventId: 4, title: 'חוג שחייה', begin: at(16), end: at(17), allDay: false, column: 2, recurring: true },
      { eventId: 5, title: 'רופא שיניים', begin: at(10), end: at(11), allDay: false, column: 1, recurring: false },
      { eventId: 6, title: 'ארוחת ערב אצל סבא', begin: at(19), end: at(21), allDay: false, column: 2, recurring: false },
      { eventId: 7, title: 'יום הולדת לנועה', begin: at(0), end: at(0) + 864e5, allDay: true, column: 2, recurring: false }]),
    listEventColors: () => JSON.stringify([['1', '#7986CB'], ['2', '#33B679'], ['3', '#8E24AA'], ['4', '#E67C73'], ['5', '#F6BF26'], ['6', '#F4511E'], ['7', '#039BE5'], ['8', '#616161'], ['9', '#3F51B5'], ['10', '#0B8043'], ['11', '#D50000']].map(x => ({ key: x[0], color: x[1] }))),
    setEventColor: () => JSON.stringify({ ok: true }),
    getNote: k => JSON.stringify({ ok: true, text: demoNotes[k] || '' }),
    setNote: (k, t) => { demoNotes[k] = t; return JSON.stringify({ ok: true }); },
    insertEvent: () => JSON.stringify({ ok: true, id: 9 }), deleteEvent: () => JSON.stringify({ ok: true }),
    openEvent: () => toast('בטלפון ייפתח יומן Google'),
    startVoice: () => {
      const t = prompt('הדגמה – מה הייתם אומרים?', 'כל יום שלישי חוג ב16:00 של הילדים');
      setTimeout(() => window.onVoiceResult(t || ''), 50);
    },
    sendMessage: () => setTimeout(() => window.onMessageSent(true, ''), 300),
    newTopic: () => 'luz-demo' + Math.random().toString(36).slice(2, 10),
    share: () => toast('בטלפון ייפתח חלון שיתוף'), toast: t => toast(t),
    consumeLaunchAction: () => '{}', refreshWidget: () => { }, reloadApp: () => location.reload(), openUrl: u => window.open(u)
  };
}

function demoHooks() {
  if (!DEMO) return;
  const h = location.hash;
  if (h === '#form') openFromText('כל יום שלישי חוג ב16:00 של הילדים');
  if (h === '#event') openEvent(state.events[3]);
  if (h === '#msg') { cfg().topic = 'demo'; openMessage(''); }
  if (h === '#settings') openSettings(false);
  if (h === '#shopping' || h === '#tasks' || h === '#home') setTab(h.slice(1));
}
function start() { boot(); demoHooks(); }
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
