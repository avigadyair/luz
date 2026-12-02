/* LuzHebcal – Hebrew date and Jewish holidays (Israel customs), computed on the device with the built-in Hebrew calendar. */
(function (root) {
  'use strict';
  const MONTH_HE = {
    'Tishri': 'תשרי', 'Heshvan': 'חשוון', 'Kislev': 'כסלו', 'Tevet': 'טבת', 'Shevat': 'שבט', 'Adar': 'אדר',
    'Adar I': 'אדר א׳', 'Adar II': 'אדר ב׳', 'Nisan': 'ניסן', 'Iyar': 'אייר', 'Sivan': 'סיוון', 'Tamuz': 'תמוז', 'Av': 'אב', 'Elul': 'אלול'
  };

  // ---- self-contained Hebrew calendar arithmetic (does not depend on the phone's Intl/ICU data) ----
  // months: 1 Nisan … 6 Elul, 7 Tishri … 11 Shevat, 12 Adar (I), 13 Adar II
  const EPOCH = -1373428;
  const isLeap = y => (1 + y * 7) % 19 < 7;
  const monthsInYear = y => isLeap(y) ? 13 : 12;
  const elapsedCache = {};
  function elapsedDays(year) {
    if (elapsedCache[year] !== undefined) return elapsedCache[year];
    const py = year - 1;
    const mEl = 235 * Math.floor(py / 19) + 12 * (py % 19) + Math.floor(((py % 19) * 7 + 1) / 19);
    const pEl = 204 + 793 * (mEl % 1080);
    const hEl = 5 + 12 * mEl + 793 * Math.floor(mEl / 1080) + Math.floor(pEl / 1080);
    const parts = (pEl % 1080) + 1080 * (hEl % 24);
    const day = 1 + 29 * mEl + Math.floor(hEl / 24);
    let alt = day;
    if (parts >= 19440 || (day % 7 === 2 && parts >= 9924 && !isLeap(year)) || (day % 7 === 1 && parts >= 16789 && isLeap(py))) alt++;
    if (alt % 7 === 0 || alt % 7 === 3 || alt % 7 === 5) alt++;
    return (elapsedCache[year] = alt);
  }
  const daysInYear = y => elapsedDays(y + 1) - elapsedDays(y);
  function daysInMonth(m, y) {
    if ([2, 4, 6, 10, 13].includes(m)) return 29;
    if (m === 12 && !isLeap(y)) return 29;
    if (m === 8 && daysInYear(y) % 10 !== 5) return 29;
    if (m === 9 && daysInYear(y) % 10 === 3) return 29;
    return 30;
  }
  function heb2abs(y, m, d) {
    let t = d;
    if (m < 7) {
      for (let k = 7; k <= monthsInYear(y); k++) t += daysInMonth(k, y);
      for (let k = 1; k < m; k++) t += daysInMonth(k, y);
    } else for (let k = 7; k < m; k++) t += daysInMonth(k, y);
    return EPOCH + elapsedDays(y) + t - 1;
  }
  function abs2heb(abs) {
    let y = Math.floor((abs - EPOCH) / 365.24682220597794);
    while (EPOCH + elapsedDays(y + 1) <= abs) y++;
    let m = abs < heb2abs(y, 1, 1) ? 7 : 1;
    while (abs > heb2abs(y, m, daysInMonth(m, y))) m = m % monthsInYear(y) + 1;
    return { y, m, d: 1 + abs - heb2abs(y, m, 1) };
  }
  const NAMES = [null, 'Nisan', 'Iyar', 'Sivan', 'Tamuz', 'Av', 'Elul', 'Tishri', 'Heshvan', 'Kislev', 'Tevet', 'Shevat', 'Adar', 'Adar II'];

  function gematria(n) {
    const ones = ['', 'א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ז', 'ח', 'ט'];
    const tens = ['', 'י', 'כ', 'ל', 'מ', 'נ', 'ס', 'ע', 'פ', 'צ'];
    const hund = ['', 'ק', 'ר', 'ש', 'ת', 'תק', 'תר', 'תש', 'תת', 'תתק'];
    n = n % 1000;
    let s = hund[Math.floor(n / 100)];
    let r = n % 100;
    if (r === 15) s += 'טו';
    else if (r === 16) s += 'טז';
    else s += tens[Math.floor(r / 10)] + ones[r % 10];
    if (s.length === 1) return s + '׳';
    return s.slice(0, -1) + '״' + s.slice(-1);
  }

  /** Hebrew date parts of a local calendar day (y, m0 = 0-based month, d). */
  function hdate(y, m0, d) {
    const abs = Math.floor(Date.UTC(y, m0, d) / 86400000) + 719163;
    const h = abs2heb(abs);
    let name = NAMES[h.m];
    if (h.m === 12 && isLeap(h.y)) name = 'Adar I';
    return { day: h.d, month: name, year: h.y };
  }

  function format(h) {
    return `${gematria(h.day)} ב${MONTH_HE[h.month] || h.month} ${gematria(h.year)}`;
  }

  /** Holidays and special days for a local date (Date object). Returns [{name, kind}] kind: 'chag' | 'moed' | 'fast' | 'day' | 'rc'. */
  function holidays(date) {
    const y = date.getFullYear(), m0 = date.getMonth(), d = date.getDate();
    const dow = new Date(y, m0, d, 12).getDay(); // 0 = Sunday, 6 = Shabbat
    const h = hdate(y, m0, d);
    const at = off => { const x = new Date(y, m0, d + off, 12); return { h: hdate(x.getFullYear(), x.getMonth(), x.getDate()), dow: x.getDay() }; };
    const out = [];
    const add = (name, kind) => out.push({ name, kind });
    const M = h.month, D = h.day;
    const isAdarMain = M === 'Adar' || M === 'Adar II';

    // Rosh Chodesh
    if (D === 30) add(`ראש חודש ${MONTH_HE[at(1).h.month]}`, 'rc');
    if (D === 1 && M !== 'Tishri') add(`ראש חודש ${MONTH_HE[M]}`, 'rc');

    if (M === 'Elul' && D === 29) add('ערב ראש השנה', 'day');
    if (M === 'Tishri') {
      if (D === 1 || D === 2) add('ראש השנה', 'chag');
      if ((D === 3 && dow !== 6) || (D === 4 && dow === 0)) add('צום גדליה', 'fast');
      if (D === 9) add('ערב יום כיפור', 'day');
      if (D === 10) add('יום כיפור', 'chag');
      if (D === 14) add('ערב סוכות', 'day');
      if (D === 15) add('סוכות', 'chag');
      if (D >= 16 && D <= 20) add('חול המועד סוכות', 'moed');
      if (D === 21) add('הושענא רבה', 'moed');
      if (D === 22) add('שמיני עצרת · שמחת תורה', 'chag');
    }
    // Chanukah: 25 Kislev + 8 days
    for (let k = 0; k < 8; k++) {
      const p = at(-k).h;
      if (p.month === 'Kislev' && p.day === 25) { add(`חנוכה – נר ${gematria(k + 1)}`, 'moed'); break; }
    }
    if (M === 'Tevet' && D === 10) add('עשרה בטבת', 'fast');
    if (M === 'Shevat' && D === 15) add('ט״ו בשבט', 'day');
    if (M === 'Adar I' && D === 14) add('פורים קטן', 'day');
    if (isAdarMain) {
      if ((D === 13 && dow !== 6) || (D === 11 && dow === 4)) add('תענית אסתר', 'fast');
      if (D === 14) add('פורים', 'moed');
      if (D === 15) add('שושן פורים', 'moed');
    }
    if (M === 'Nisan') {
      if (D === 14) add('ערב פסח', 'day');
      if (D === 15) add('פסח', 'chag');
      if (D >= 16 && D <= 20) add('חול המועד פסח', 'moed');
      if (D === 21) add('שביעי של פסח', 'chag');
      // Yom HaShoah 27 Nisan (Fri → Thu, Sun → Mon)
      if ((D === 27 && dow !== 5 && dow !== 0) || (D === 26 && dow === 4) || (D === 28 && dow === 1)) add('יום השואה', 'day');
    }
    if (M === 'Iyar') {
      // Yom HaAtzmaut 5 Iyar: Fri/Sat → Thu; Mon → Tue. Yom HaZikaron the day before.
      const atz = (D === 5 && dow >= 2 && dow <= 4) || (D === 4 && dow === 4) || (D === 3 && dow === 4) || (D === 6 && dow === 2);
      const zik = (D === 4 && dow >= 1 && dow <= 3) || (D === 3 && dow === 3) || (D === 2 && dow === 3) || (D === 5 && dow === 1);
      if (zik) add('יום הזיכרון', 'day');
      if (atz) add('יום העצמאות', 'moed');
      if (D === 18) add('ל״ג בעומר', 'day');
      if (D === 28) add('יום ירושלים', 'day');
    }
    if (M === 'Sivan') {
      if (D === 5) add('ערב שבועות', 'day');
      if (D === 6) add('שבועות', 'chag');
    }
    if (M === 'Tamuz' && ((D === 17 && dow !== 6) || (D === 18 && dow === 0))) add('צום י״ז בתמוז', 'fast');
    if (M === 'Av') {
      if ((D === 9 && dow !== 6) || (D === 10 && dow === 0)) add('תשעה באב', 'fast');
      if (D === 15) add('ט״ו באב', 'day');
    }
    return out;
  }

  const api = { hdate, format, holidays, gematria };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.LuzHebcal = api;
})(typeof window !== 'undefined' ? window : globalThis);
