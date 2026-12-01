/* LuzParser – turns a spoken Hebrew sentence into an event draft.
 * Example: "כל יום שלישי חוג ב16:00 של הילדים" → weekly on Tuesday, 16:00–17:00, kids column, title "חוג". */
(function (root) {
  'use strict';
  const B0 = '(?<![א-ת])';
  const B1 = '(?![א-ת])';
  const DAY_WORDS = { 'ראשון': 0, 'שני': 1, 'שלישי': 2, 'רביעי': 3, 'חמישי': 4, 'שישי': 5, 'שבת': 6 };
  const DAY_ALT = 'ראשון|שלישי|שני|רביעי|חמישי|שישי|שבת';
  const HOUR_WORDS = {
    'אחת עשרה': 11, 'אחת-עשרה': 11, 'שתים עשרה': 12, 'שתיים עשרה': 12, 'שתים-עשרה': 12,
    'אחת': 1, 'שתיים': 2, 'שתים': 2, 'שלוש': 3, 'ארבע': 4, 'חמש': 5, 'שש': 6, 'שבע': 7,
    'שמונה': 8, 'תשע': 9, 'עשר': 10
  };
  const MIN_WORDS = {
    'וארבעים וחמישה': 45, 'וארבעים וחמש': 45, 'וחצי': 30, 'ורבע': 15, 'ועשרים': 20, 'ועשרה': 10,
    'ועשר': 10, 'וחמישה': 5, 'וחמש': 5, 'ושלושים': 30, 'וארבעים': 40, 'וחמישים': 50
  };
  const MONTHS = {
    'ינואר': 1, 'פברואר': 2, 'מרץ': 3, 'מרס': 3, 'אפריל': 4, 'מאי': 5, 'יוני': 6, 'יולי': 7,
    'אוגוסט': 8, 'ספטמבר': 9, 'אוקטובר': 10, 'נובמבר': 11, 'דצמבר': 12
  };
  const byLen = o => Object.keys(o).sort((a, b) => b.length - a.length);
  const HW = byLen(HOUR_WORDS).join('|');
  const MW = byLen(MIN_WORDS).join('|');
  const TIME = `(\\d{1,2}:\\d{2}|\\d{1,2}(?:\\s?(?:${MW}))?|(?:${HW})(?:\\s?(?:${MW}))?)`;
  const TEND = '(?![\\d:א-ת])';
  const PRE = '(?:בשעה|משעה|מהשעה|בסביבות|סביבות|החל מ|שעה|ב|מ)';
  const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const R = (src, flags) => new RegExp(src, flags || '');

  function dayOnly(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 12); }
  function addDays(d, n) { const x = new Date(d); x.setDate(x.getDate() + n); return x; }
  function iso(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function mkDate(day, month, today, year) {
    let d = new Date(year || today.getFullYear(), month - 1, day, 12);
    if (!year && d < today) d = new Date(today.getFullYear() + 1, month - 1, day, 12);
    return d;
  }
  function nextDow(today, dow, strict) {
    let diff = (dow - today.getDay() + 7) % 7;
    if (diff === 0 && strict) diff = 7;
    return addDays(today, diff);
  }

  // ---- fuzzy column matching ----
  function stem(w) { return w.replace(/^ה/, '').replace(/(יות|ים|ות|ית|י|ה)$/, ''); }
  function wordMatches(word, alias) {
    const a = alias.replace(/^ה/, ''), b = word.replace(/^ה/, '');
    if (a === b) return true;
    const sa = stem(a), sb = stem(b);
    return sa.length >= 3 && sb.length >= 3 && (sa === sb || ((sb.startsWith(sa) || sa.startsWith(sb)) && Math.abs(a.length - b.length) <= 3));
  }
  function resolveColumn(word, cols, exact) {
    const cands = [word];
    let w = word;
    for (let k = 0; k < 2; k++) if (/^[ולבמשה]/.test(w) && w.length > 3) { w = w.slice(1); cands.push(w); }
    for (const c of cands) for (let i = 0; i < cols.length; i++) if (cols[i].some(a => exact ? a === c : wordMatches(c, a))) return i;
    return null;
  }

  function normalize(t) {
    return String(t || '')
      .replace(/[״“”]/g, '"').replace(/[׳’‘`]/g, "'").replace(/[–—]/g, '-')
      .replace(/([א-ת])-(?=\d)/g, '$1 ')
      .replace(/([א-ת])(?=\d)/g, '$1 ')
      .replace(/(\d)-(?=[א-ת])/g, '$1 ')
      .replace(/[,!?;]/g, ' ')
      .replace(/\.(?!\d)/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function parseTime(t) {
    t = String(t).trim();
    const m = t.match(/^(\d{1,2}):(\d{2})$/);
    if (m) return { h: +m[1], m: +m[2], colon: true };
    let min = 0;
    for (const w of byLen(MIN_WORDS)) {
      if (t.endsWith(w)) { min = MIN_WORDS[w]; t = t.slice(0, -w.length).trim(); break; }
    }
    const h = /^\d+$/.test(t) ? +t : HOUR_WORDS[t];
    if (h === undefined || h > 24 || min > 59) return null;
    return { h, m: min, colon: false };
  }

  function toMin(tm, period) {
    if (tm.abs) return tm.h * 60 + tm.m;
    let h = tm.h;
    if (h === 24) h = 0;
    if (h >= 1 && h <= 12) {
      if (period === 'A') { if (h === 12) h = 0; }
      else if (period === 'N') { if (h <= 6) h += 12; }
      else if (period === 'F' || period === 'E') { if (h <= 11) h += 12; }
      else if (h <= 7) h += 12;
    }
    return h * 60 + tm.m;
  }

  function parse(input, today, opts) {
    opts = opts || {};
    const names = opts.names || ['אבא', 'אמא', 'ילדים ומשפחה'];
    const my = opts.myColumn || 0;
    const other = my === 0 ? 1 : 0;
    const now = opts.now || (today instanceof Date ? today : new Date());
    today = dayOnly(today || new Date());
    let s = ' ' + normalize(input) + ' ';
    const r = {
      column: null, reminder: null, repeat: 'NONE', weekdays: new Set(), date: null,
      duration: null, period: null, start: null, end: null, startObj: null,
      weekNext: false, dow: null, dowStrict: false
    };
    function cut(re, fn) {
      const m = s.match(re);
      if (!m) return false;
      fn(m);
      s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
      return true;
    }

    // ---- whose column ----
    const userAliases = [0, 1, 2].map(i => ((opts.aliases || [])[i] || []).map(x => String(x).trim()).filter(x => x.length > 1));
    const BUILTIN = [[], [], ['משפחה', 'ילדים', 'ילד', 'ילדה', 'כולם', 'קטנים', 'בית']];
    BUILTIN[my] = BUILTIN[my].concat(['שלי', 'אני', 'עצמי']);
    BUILTIN[other] = BUILTIN[other].concat(['אשתי', 'אישתי', 'בעלי', 'אשה', 'בעל']);
    const cols = [0, 1, 2].map(i => String(names[i] || '').split(/\s+/).map(x => x.replace(/^ו/, ''))
      .filter(x => x.length > 1).concat(BUILTIN[i], userAliases[i]));
    // explicit: "לטור המשפחתי", "ביומן של אמא", "ללוח של הילדים"
    {
      const m = s.match(R(`${B0}(?:ל|ב|של|אל)?(?:ה)?(?:טור|יומן|לוח|לו"ז|לוז|עמודה)\\s(?:של\\s)?([א-ת"'-]+)(?:\\s(?:ו)?(?:ה)?(?:משפחה|ילדים))?`));
      if (m) {
        const c = resolveColumn(m[1], cols);
        if (c !== null) { r.column = c; s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); }
      }
    }
    names.forEach((n, i) => {
      n = String(n || '').trim();
      if (n.length < 2 || r.column !== null) return;
      cut(R(`${B0}(?:של|בשביל|עבור|ל)\\s?(?:ה)?${esc(n)}${B1}`), () => { r.column = i; });
    });
    const FAM = 'כל המשפחה|המשפחה|משפחה|הילדים|ילדים|הילד|ילד|הילדה|ילדה|הקטנים';
    if (r.column === null) cut(R(`${B0}(?:של|בשביל|עבור|ל)\\s?(?:${FAM})${B1}`), () => { r.column = 2; });
    if (r.column === null) cut(R(`${B0}(?:של|בשביל|עבור|ל)\\s?(?:אשתי|אישתי|בעלי)${B1}`), () => { r.column = other; });
    if (r.column === null) cut(R(`${B0}(?:שלי|בשבילי|עבורי)${B1}`), () => { r.column = my; });
    if (r.column === null) {
      // a user-defined alias (e.g. a child's name: "חוג לרני") anywhere in the sentence; it stays in the title
      for (const w of s.split(/\s+/).filter(Boolean)) {
        const c = resolveColumn(w.replace(/["'.,]/g, ''), userAliases, true);
        if (c !== null) { r.column = c; break; }
      }
    }
    if (r.column === null && R(`${B0}[ולבה]{0,2}(?:ילדים|ילד|ילדה|משפחה|משפחתי|חוג|חוגים|גן|צהרון|אסיפת הורים|בית ספר)${B1}`).test(s)) r.column = 2;

    // ---- reminder ("שעה לפני", "10 דקות לפני") ----
    const REM_W = { 'חצי שעה': 30, 'רבע שעה': 15, 'שעתיים': 120, 'שעה': 60, 'יומיים': 2880, 'יום': 1440, 'ערב': 1440 };
    cut(R(`(?:${B0}(?:עם\\s)?(?:תזכורת|תזכירי?\\s?לי|להזכיר\\s?לי|תזכירי?)\\s)?(?:(\\d+)\\s?(דקות|דק'|דקה|שעות|שעה|ימים|יום)|(חצי שעה|רבע שעה|שעתיים|שעה|יומיים|יום|ערב))\\s?(?:לפני|מראש|קודם)${B1}`), m => {
      if (m[1]) r.reminder = +m[1] * (m[2].startsWith('דק') ? 1 : m[2].startsWith('שע') ? 60 : 1440);
      else r.reminder = REM_W[m[3]];
    });
    while (cut(R(`${B0}(?:עם\\s)?(?:תזכורת|תזכירי?(?:\\s?(?:לי|לנו|לו|לה))?|להזכיר(?:\\s?(?:לי|לנו|לו|לה))?)${B1}`), () => {
      if (r.reminder === null) r.reminder = 0;
    })) { /* remove all */ }

    // ---- repetition ----
    cut(R(`${B0}(?:כל|מדי|בימי|ימי)\\s(?:יום\\s|ימי\\s)?((?:\\s?ו?(?:${DAY_ALT})${B1})+)`), m => {
      r.repeat = 'WEEKLY';
      (m[1].match(R(DAY_ALT, 'g')) || []).forEach(d => r.weekdays.add(DAY_WORDS[d]));
    });
    if (r.repeat === 'NONE') cut(R(`${B0}(?:כל|מדי)\\s(יום|בוקר|ערב|לילה|צהריים)${B1}`), m => {
      r.repeat = 'DAILY';
      if (m[1] === 'בוקר') r.period = 'A';
      if (m[1] === 'ערב' || m[1] === 'לילה') r.period = 'E';
      if (m[1] === 'צהריים') r.period = 'N';
    });
    if (r.repeat === 'NONE') cut(R(`${B0}(?:יומי|יומית)${B1}`), () => { r.repeat = 'DAILY'; });
    if (r.repeat === 'NONE') cut(R(`${B0}(?:(?:כל|מדי)\\s|פעם\\sב)שבוע${B1}|${B0}שבועי(?:ת)?${B1}`), () => { r.repeat = 'WEEKLY'; });
    if (r.repeat === 'NONE') cut(R(`${B0}(?:(?:כל|מדי)\\s|פעם\\sב)חודש${B1}|${B0}חודשי(?:ת)?${B1}`), () => { r.repeat = 'MONTHLY'; });

    // ---- dates ----
    if (!cut(R(`${B0}(?:ל|מ)?מחרתיים${B1}`), () => { r.date = addDays(today, 2); }))
      cut(R(`${B0}(?:ל|מ)?מחר${B1}`), () => { r.date = addDays(today, 1); });
    cut(R(`${B0}(?:הערב|הלילה)${B1}`), () => { r.date = r.date || today; r.period = r.period || 'E'; });
    cut(R(`${B0}הבוקר${B1}`), () => { r.date = r.date || today; r.period = r.period || 'A'; });
    cut(R(`${B0}(?:ל|מ)?היום${B1}`), () => { r.date = r.date || today; });
    cut(R(`${B0}(?:עוד|בעוד)\\s(?:(\\d+)\\s?(דקות|דק'|שעות)|(חצי שעה|רבע שעה|שעה וחצי|שעתיים|שעה|דקה))${B1}`), m => {
      const W = { 'חצי שעה': 30, 'רבע שעה': 15, 'שעה וחצי': 90, 'שעתיים': 120, 'שעה': 60, 'דקה': 1 };
      const add = m[1] ? +m[1] * (m[2] === 'שעות' ? 60 : 1) : W[m[3]];
      const t = new Date(now.getTime() + add * 60000);
      let mm = Math.round(t.getMinutes() / 5) * 5, hh = t.getHours();
      if (mm === 60) { mm = 0; hh = (hh + 1) % 24; }
      r.date = dayOnly(t);
      r.startObj = { h: hh, m: mm, colon: true, abs: true };
    });
    cut(R(`${B0}בעוד\\s(?:(\\d+)\\s(?:ימים|יום)|(יומיים)|(שבועיים)|(שבוע))${B1}`), m => {
      r.date = addDays(today, m[1] ? +m[1] : m[2] ? 2 : m[3] ? 14 : 7);
    });
    cut(R(`${B0}(?:ב)?שבוע\\sה?בא${B1}`), () => { r.weekNext = true; });
    cut(R(`${B0}(?:(?:ב|ה|ל)\\s?)?(\\d{1,2})\\s?(?:ב|ל)?(${Object.keys(MONTHS).join('|')})${B1}`), m => {
      r.date = mkDate(+m[1], MONTHS[m[2]], today);
    });
    {
      const re = /(?<![\d:])(\d{1,2})[./](\d{1,2})(?:[./](\d{2,4}))?(?![\d:])/g;
      let m;
      while ((m = re.exec(s))) {
        const d = +m[1], mo = +m[2];
        if (d >= 1 && d <= 31 && mo >= 1 && mo <= 12) {
          let y = m[3] ? +m[3] : null;
          if (y && y < 100) y += 2000;
          r.date = mkDate(d, mo, today, y);
          s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length);
          break;
        }
      }
    }
    cut(R(`${B0}[בו]?יום\\s?([אבגדהו])'(?:\\s(הקרוב|הבא))?`), m => {
      r.dow = 'אבגדהו'.indexOf(m[1]); r.dowStrict = m[2] === 'הבא';
    });
    if (r.dow === null) cut(R(`${B0}(?:[בו]?יום\\s(?:ה)?|ו?ב)(${DAY_ALT})${B1}(?:\\s(הקרוב|הקרובה|הבא|הבאה))?`), m => {
      r.dow = DAY_WORDS[m[1]];
      r.dowStrict = m[2] === 'הבא' || m[2] === 'הבאה';
    });

    // ---- duration ----
    const DUR_W = { 'שעה וחצי': 90, 'חצי שעה': 30, 'רבע שעה': 15, 'שעתיים': 120, 'שלוש שעות': 180, 'שעה': 60 };
    const durOf = m => m[1] ? +m[1] * (m[2] === 'דקות' ? 1 : 60) : DUR_W[m[3]];
    if (!cut(R(`${B0}(?:ל|ב)?משך\\s(?:של\\s)?(?:(\\d+)\\s?(דקות|שעות|שעה)|(שעה וחצי|חצי שעה|רבע שעה|שעתיים|שלוש שעות|שעה))${B1}`), m => { r.duration = durOf(m); }))
      cut(R(`${B0}(?:(\\d+)\\s?(דקות|שעות)|(שעה וחצי|חצי שעה|שעתיים))${B1}`), m => { r.duration = durOf(m); });

    // ---- part of day ----
    if (!cut(R(`${B0}(?:ב|ל)?(?:אחר|אחרי)\\s(?:ה)?צהריים${B1}|${B0}אחה"צ|${B0}אחהצ${B1}`), () => { r.period = 'F'; }))
      cut(R(`${B0}(?:ב|ל|ה)?צהריים${B1}`), () => { r.period = r.period || 'N'; });
    cut(R(`${B0}(?:לפנות\\s)?(?:ב|ל)?בוקר${B1}`), () => { r.period = r.period || 'A'; });
    cut(R(`${B0}(?:לפנות\\s)?(?:ב|ל)?(?:ערב|לילה)${B1}`), () => { r.period = r.period || 'E'; });

    // ---- times ----
    cut(/(?<![\d:])(\d{1,2}:\d{2})\s?-\s?(\d{1,2}:\d{2})(?![\d:])/, m => { r.start = m[1]; r.end = m[2]; });
    if (!r.start) cut(R(`${B0}(?:בין\\sהשעות|בין|משעה|מהשעה|מ)\\s?${TIME}\\s?(?:עד\\sהשעה|ועד|עד|ל|-)\\s?${TIME}${TEND}`), m => { r.start = m[1]; r.end = m[2]; });
    if (!r.end) cut(R(`${B0}(?:עד\\sהשעה|ועד|עד)\\s?${TIME}${TEND}`), m => { r.end = m[1]; });
    if (!r.start) cut(R(`${B0}(?:${PRE}\\s?)?רבע\\sל\\s?(${HW}|\\d{1,2})${TEND}`), m => {
      const t = parseTime(m[1]);
      if (t) r.startObj = { h: t.h - 1 || 12, m: 45, colon: false };
    });
    if (!r.start && !r.startObj) cut(R(`(?:${B0}${PRE}\\s?)?(?<![\\d:])(\\d{1,2}:\\d{2})(?![\\d:])`), m => { r.start = m[1]; });
    if (!r.start && !r.startObj) cut(R(`${B0}${PRE}\\s?${TIME}${TEND}`), m => { r.start = m[1]; });

    // ---- compute ----
    let startMin = null, endMin = null;
    const st = r.startObj || (r.start ? parseTime(r.start) : null);
    const et = r.end ? parseTime(r.end) : null;
    if (st) startMin = toMin(st, r.period);
    else if (et) startMin = Math.max(0, toMin(et, r.period) - (r.duration || 60));
    else if (r.period) startMin = { A: 8 * 60, N: 12 * 60, F: 16 * 60, E: 19 * 60 }[r.period];
    if (startMin !== null) {
      if (et) {
        endMin = toMin(et, r.period);
        if (endMin <= startMin) endMin = (endMin + 720 > startMin && endMin + 720 <= 1440) ? endMin + 720 : startMin + (r.duration || 60);
      } else endMin = startMin + (r.duration || 60);
    }

    let date = r.date;
    if (r.weekNext) {
      const nextSunday = addDays(today, 7 - today.getDay());
      date = r.dow !== null ? addDays(nextSunday, r.dow) : (date || addDays(today, 7));
    } else if (!date && r.dow !== null) date = nextDow(today, r.dow, r.dowStrict);
    if (r.repeat === 'WEEKLY' && r.weekdays.size === 0 && r.dow !== null) r.weekdays.add(r.dow);
    if (!date && r.repeat === 'WEEKLY' && r.weekdays.size) {
      for (let i = 0; i < 7; i++) { const d = addDays(today, i); if (r.weekdays.has(d.getDay())) { date = d; break; } }
    }
    if (!date) date = today;
    if (r.repeat === 'WEEKLY' && r.weekdays.size === 0) r.weekdays.add(date.getDay());

    // ---- title ----
    const CMD = 'תוסיף|תוסיפי|הוסף|הוסיפי|להוסיף|תכניס|תכניסי|הכנס|הכניסי|להכניס|תרשום|תרשמי|רשום|רשמי|לרשום|תקבע|תקבעי|קבע|קבעי|לקבוע|תשים|תשימי|שים|שימי|תזמן|תזמני|אני רוצה|אני צריך|אני צריכה|צריך|צריכה|צריכים|יש לי|יש לנו|יש|בבקשה|תודה|אירוע|לפנות';
    s = s.replace(R(`${B0}(?:${CMD})${B1}`, 'g'), ' ');
    s = s.replace(R(`${B0}(?:ל|ב|מ)?(?:ה)?(?:לוז|לו"ז|יומן)${B1}`, 'g'), ' ');
    s = s.replace(R(`${B0}(?:לי|לנו|לו|לה)${B1}`, 'g'), ' ');
    const INNER = new Set(['בשעה', 'השעה', 'ביום', 'בין', 'עד', 'ועד', '-', '"', "'", 'לטור', 'בטור', 'טור']);
    const EDGE = new Set(['את', 'של', 'עם', 'גם', 'על', 'כל', 'יום', 'זה', 'הזה', 'שעה', 'אז', 'ואז', 'וגם']);
    let words = s.split(/\s+/).map(w => w.replace(/^[.,:"]+|[.,:"]+$/g, '')).filter(w => w && !INNER.has(w) && !(w.length === 1 && /[א-ת]/.test(w)));
    while (words.length && EDGE.has(words[0])) words.shift();
    while (words.length && EDGE.has(words[words.length - 1])) words.pop();
    const title = words.join(' ').trim() || 'אירוע';

    return {
      title,
      date: iso(date),
      allDay: startMin === null,
      startMin, endMin,
      repeat: r.repeat,
      weekdays: [...r.weekdays].sort((a, b) => a - b),
      column: r.column,
      reminder: r.reminder
    };
  }

  const api = { parse, normalize };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LuzParser = api;
})(typeof window !== 'undefined' ? window : globalThis);
