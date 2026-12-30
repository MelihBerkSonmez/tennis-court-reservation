// Calendar dates are YYYY-MM-DD in the court's timezone. Day 0 is Monday.
export const COURT = 'Ana Kort';
export const HOURS = Array.from({length: 10}, (_, i) => (14 + i) + ':00');
export const ZONE = 'Europe/Istanbul';
export function now(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: ZONE, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
  }).formatToParts(date);
  const p = Object.fromEntries(parts.map(x => [x.type, x.value]));
  return {date: p.year + '-' + p.month + '-' + p.day, time: p.hour + ':' + p.minute};
}

export function plus(date, n) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0,10);
}
export const weekday = date => (new Date(date + 'T00:00:00Z').getUTCDay() + 6) % 7;
export const past = (date, time, clock) =>
  date < clock.date || (date === clock.date && time < clock.time);
const validDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d)
  && Number.isFinite(Date.parse(d)) && plus(d,0) === d;
const nonempty = s => typeof s === 'string' && !!s.trim();
export function fail(code, date) {
  throw Object.assign(new Error(code), {code, date});
}

// Reject malformed schedules before any edit. Keep unrecognized metadata intact.
export function validate(data) {
  if (!Array.isArray(data?.reservations)) fail('invalid');
  if (!Object.hasOwn(data, 'courses')) data.courses = [];
  if (!Array.isArray(data.courses)) fail('invalid');
  const ids = new Set();
  for (const key of ['reservations', 'courses']) {
    for (const item of data[key]) {
      if (!nonempty(item?.id) || ids.has(item.id) || item.court !== COURT ||
          !HOURS.includes(item.startTime)) fail('invalid');
      ids.add(item.id);
      if (key === 'reservations') {
        if (!validDate(item.date) || !nonempty(item.customerName) || 'courseName' in item) fail('invalid');
      } else {
        if (!validDate(item.startDate) || !nonempty(item.courseName) ||
            item.dayOfWeek !== weekday(item.startDate) ||
            ('endDate' in item && (!validDate(item.endDate) || item.endDate < item.startDate)) ||
            ('skipDates' in item && (!Array.isArray(item.skipDates) ||
              !item.skipDates.every(d => validDate(d) && weekday(d) === item.dayOfWeek)))) fail('invalid');
      }
    }
  }
  return data;
}
export const isCourse = r => !!r.courseName;
export const nameOf = r => r.courseName || r.customerName;
export const occurs = (c, d) => c.startDate <= d && (!c.endDate || d <= c.endDate)
  && c.dayOfWeek === weekday(d) && !c.skipDates?.includes(d);
export function at(data, date, time) {
  return [
    ...data.reservations.filter(r => r.date === date && r.startTime === time),
    ...data.courses.filter(c => occurs(c,date) && c.startTime === time)
  ];
}

export function suggestions(data, input) {
  const normalize = s => s.trim().toLocaleLowerCase('tr').normalize('NFD')
    .replace(/\p{M}/gu, '').replaceAll('ı','i');
  const search = normalize(input);
  if (!search) return [];
  const names = new Map();
  for (const r of [...data.reservations, ...data.courses].reverse()) {
    const key = normalize(nameOf(r));
    if (key.startsWith(search) && key !== search && !names.has(key)) names.set(key, nameOf(r));
  }
  return [...names.values()].slice(0,5);
}

// Compare patterns directly, including open-ended courses. Avoid a fixed
// lookahead window that could miss a reservation several months from now.
function conflictDate(data, course) {
  const dates = data.reservations.filter(r =>
    r.startTime === course.startTime && occurs(course, r.date)).map(r => r.date);
  for (const c of data.courses) {
    if (c.dayOfWeek !== course.dayOfWeek || c.startTime !== course.startTime) continue;
    let d = c.startDate > course.startDate ? c.startDate : course.startDate;
    while ((!c.endDate || d <= c.endDate) && (!course.endDate || d <= course.endDate)) {
      if (occurs(c,d) && occurs(course,d)) { dates.push(d); break; }
      d = plus(d, 7);
    }
  }
  return dates.sort()[0];
}

// 'once' on a course makes an exception plus an independent booking.
// 'future' splits the pattern so prior lessons and previous skips survive.
export function change(original, edit, clock = now()) {
  const data = validate(structuredClone(original));
  const {source, on, scope, remove, weekly, date, time, name, end, id} = edit;
  let skips = [];
  if (source) {
    const row = at(data, on, source.startTime).find(x => x.id === source.id);
    if (!row || JSON.stringify(row) !== JSON.stringify(source)) fail('changed');
    if (past(on, source.startTime, clock)) fail('elapsed');
    if (isCourse(row)) {
      if (scope === 'once') {
        (row.skipDates ??= []).push(on);
      } else if (scope === 'future') {
        // A different weekday must never silently reintroduce skipped lessons.
        if (!remove && date < on) fail('before');
        const upcoming = (row.skipDates || []).filter(d => d >= on);
        if (!remove && weekday(date) !== row.dayOfWeek && upcoming.length) fail('skipped');
        skips = upcoming.filter(d => d >= date && (!end || d <= end));
        if (on === row.startDate) data.courses.splice(data.courses.indexOf(row),1);
        else {
          row.endDate = plus(on,-1);
          row.skipDates = (row.skipDates || []).filter(d => d < on);
        }
      } else if (scope === 'all' && remove) {
        data.courses.splice(data.courses.indexOf(row), 1);
      } else fail('invalid');
    } else {
      data.reservations.splice(data.reservations.indexOf(row),1);
    }
  } else if (remove) fail('invalid');
  if (remove) return validate(data);
  if (!validDate(date) || !HOURS.includes(time) || !nonempty(name)) fail('check');
  if (past(date,time,clock)) fail('elapsed');
  const base = {id: source && !isCourse(source) ? source.id : id, court: COURT, startTime: time};
  if (weekly) {
    if (end && (!validDate(end) || end < date)) fail('badEnd');
    if (skips.includes(date)) fail('skipped');
    for (const d of edit.exceptions || []) {
      if (d <= date || !data.reservations.some(r => r.date === d && r.startTime === time)) fail('changed');
      if (!skips.includes(d)) skips.push(d);
    }
    const course = {...base, courseName: name.trim(), startDate: date, dayOfWeek: weekday(date),
      ...(end && {endDate: end}), ...(skips.length && {skipDates: skips})};
    const conflict = conflictDate(data,course);
    if (conflict) fail('occupied', conflict);
    data.courses.push(course);
  } else {
    if (at(data,date,time).length) fail('occupied', date);
    data.reservations.push({...base, customerName: name.trim(), date});
  }
  return validate(data);
}
