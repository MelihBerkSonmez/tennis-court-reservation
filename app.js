import {at, isCourse, nameOf, now, past, plus, weekday, HOURS, suggestions} from './schedule.js';
import {load, save} from './storage.js';
import {translate} from './labels.js?v=3';
import {setupPwa, keepSnapshot, readSnapshot, forgetSnapshot} from './pwa.js';

const $ = id => document.getElementById(id);
const popup = $('popup');
const tokenKey = 'tcr_token_v1';
let token = sessionStorage.getItem(tokenKey) || localStorage.getItem(tokenKey) || '';
let lang = localStorage.getItem('tcr_lang_v1') === 'en' ? 'en' : 'tr';
let selected = now().date;
let mode = matchMedia('(max-width: 760px)').matches ? 'day' : 'week';
let data, synced, failure, loading = false, saving = false, revision = 0;
let lastDay = now().date;
let named = true;
const offline = () => navigator.onLine === false;
const t = key => translate(key,lang);
const editable = () => !!(data && token && !failure && !saving && !offline());
const locale = () => lang === 'tr' ? 'tr-TR' : 'en-GB';
const formats = new Map();
function fmt(date, options = {day:'numeric',month:'long',weekday:'long'}) {
  const key = lang + JSON.stringify(options);
  if (!formats.has(key)) formats.set(key, new Intl.DateTimeFormat(locale(),{...options,timeZone:'UTC'}));
  return formats.get(key).format(new Date(date+'T00:00:00Z'));
}
const short = date => fmt(date,{day:'numeric',month:'short',year:'numeric'});
const detail = (d,h) => fmt(d) + ' · ' + h;
function el(tag, cls='', text='') {
  const n = document.createElement(tag);
  n.className = cls;
  n.textContent = text;
  return n;
}
function btn(text, action, cls='') {
  const b = el('button', cls, text);
  b.type = 'button';
  if (action) b.onclick = action;
  return b;
}
function field(label, input) {
  const n = el('label','field',label);
  n.append(input);
  return n;
}
function input(type,value='') {
  const n = el('input');
  n.type = type;
  n.value = value;
  return n;
}
function check(label,checked=false) {
  const n = el('label','check');
  const box = input('checkbox');
  box.checked = checked;
  n.append(box,label);
  return n;
}
function notice(message) {
  clearTimeout(notice.timer);
  $('toast').textContent = message;
  $('toast').hidden = false;
  notice.timer = setTimeout(() => $('toast').hidden = true, 3000);
}
function errorText(e) {
  return t(e.code || 'offline') + (e.date ? ' · ' + short(e.date) : '');
}
function warn(message='') {
  $('error').hidden = !message;
  $('error').textContent = message;
  if (message) $('error').scrollIntoView({block:'nearest'});
}
function modal(label,...content) {
  $('heading').textContent = label;
  $('body').replaceChildren(...content);
  warn();
  if (!popup.open) popup.showModal();
  popup.scrollTop = 0;
}
function close() { if (!saving) popup.close(); }
$('close').onclick = close;
popup.oncancel = e => { if (saving) e.preventDefault(); };

function setStatus() {
  const state = failure ? (synced ? t('stale') : '') : loading ? t('loading') :
    token ? t('synced') : t('viewer');
  const stamp = synced && now(new Date(synced));
  const when = stamp ? (failure ? short(stamp.date) + ' · ' : '') + stamp.time : '';
  $('status').textContent = state + (when && !loading ? ' · ' + when : '');
  $('admin').classList.toggle('active', !!token && !failure);
  $('alert').hidden = !failure;
  const stale = failure?.code === 'offline' && !!data;
  $('alert').dataset.stale = String(stale);
  $('alert').querySelector('span').textContent = stale ? t('readOnlyCopy') : failure ? errorText(failure) : '';
  $('retry').disabled = $('refresh').disabled = loading || saving;
}
function confirmed(fresh) {
  data = fresh;
  named = true;
  synced = Date.now();
  failure = offline() ? {code:'offline'} : null;
  keepSnapshot(data,synced,!!token,!!token && token === localStorage.getItem(tokenKey));
}
function restoreLast() {
  const saved = readSnapshot(!!token);
  if (saved && (!synced || saved.stamp > synced)) {
    data = saved.data;
    named = saved.named;
    synced = saved.stamp;
  }
}
function disconnected() {
  if (!saving) { ++revision; loading = false; }
  restoreLast();
  failure = {code:'offline'};
  if (popup.open && !saving) warn(t('offlineEdit'));
  render();
}
async function refresh() {
  if (saving) return;
  if (offline()) return disconnected();
  const seq = ++revision;
  loading = true;
  setStatus();
  try {
    const fresh = await load(token);
    if (revision === seq) confirmed(fresh.data);
  } catch(e) {
    if (revision === seq) {
      if (e.code === 'offline') restoreLast();
      failure = e;
    }
  } finally {
    if (revision === seq) { loading = false; render(); }
  }
}
function busy(button, state) {
  saving = state;
  if (state) {
    ++revision;
    loading = false;
    warn();
    button.dataset.label = button.textContent;
    button.textContent = t('saving');
  } else button.textContent = button.dataset.label;
  for (const e of popup.querySelectorAll('input,select,button')) {
    if (state) { e.dataset.disabled = String(e.disabled); e.disabled = true; }
    else e.disabled = e.dataset.disabled === 'true';
  }
}
async function commit(edit, button) {
  if (saving) return;
  if (offline() || failure?.code === 'offline') {
    warn(t('offlineEdit'));
    return;
  }
  busy(button,true);
  let success = false;
  try {
    const fresh = await save(token,edit,confirmed);
    confirmed(fresh);
    if (!edit.remove) selected = edit.date;
    success = true;
  } catch(e) {
    if (['invalid','offline','denied','limit','uncertain'].includes(e.code)) failure = e;
    warn(errorText(e));
    if (e.code === 'uncertain' || e.code === 'changed') button.dataset.disabled = 'true';
    if (e.code === 'occupied' && edit.weekly && e.date > edit.date &&
        at(data,e.date,edit.time).every(r => !isCourse(r))) {
      const skip = btn(t('except')+' · '+short(e.date), () => {
        const exceptions = [...(edit.exceptions || []),e.date];
        commit({...edit,exceptions},button);
      },'secondary');
      $('error').append(skip);
    }
  } finally {
    busy(button,false);
    render();
  }
  if (success) {
    close();
    notice(t(edit.remove ? 'removed' : edit.weekly ? 'lessonSaved' : 'saved'));
  }
}

function openAdmin() {
  const form = el('form');
  const key = input('password');
  const reveal = btn(t('show'),()=>{
    key.type = key.type === 'password' ? 'text' : 'password';
    reveal.textContent = t(key.type === 'password' ? 'show' : 'hide');
  },'secondary');
  key.autocomplete = 'off';
  key.required = true;
  key.placeholder = 'github_pat_…';
  const remember = check(t('remember'),!!localStorage.getItem(tokenKey));
  const submit = btn(t(token ? 'replace' : 'connect'),null,'primary');
  submit.type = 'submit';
  if (token) form.append(btn(t('logout'), () => {
    sessionStorage.removeItem(tokenKey);
    localStorage.removeItem(tokenKey);
    token = '';
    forgetSnapshot();
    close();
    render();
    refresh();
    notice(t('loggedOut'));
  },'secondary'));
  form.append(el('p','hint',t('keyHelp')),field(t('key'),key),reveal,remember,submit);
  form.onsubmit = async e => {
    e.preventDefault();
    if (saving || !key.value.trim()) return;
    const candidate = key.value.trim();
    busy(submit,true);
    try {
      const fresh = await load(candidate);
      sessionStorage.setItem(tokenKey,candidate);
      if (remember.firstChild.checked) localStorage.setItem(tokenKey,candidate);
      else localStorage.removeItem(tokenKey);
      token = candidate;
      confirmed(fresh.data);
      key.value = '';
      popup.close();
      notice(t('loginOk'));
    } catch(e) { warn(errorText(e)); }
    finally { busy(submit,false); render(); }
  };
  modal(t('admin'),form);
}

function pickDate(date) {
  if (date < '1900-01-01' || date > '9998-12-31') return;
  selected = date;
  render();
}
function cell(date,time,clock,compact) {
  const rows = at(data,date,time);
  const first = rows[0];
  const type = !first ? 'free' : rows.length > 1 ? 'duplicate' : isCourse(first) ? 'course' : 'booked';
  const expired = past(date,time,clock);
  const label = first && token && named && rows.length === 1 ? nameOf(first) : t(type);
  const b = btn('', () => {
    if (!editable()) return;
    if (!first) editor(date,time);
    else if (rows.length === 1) details(first,date);
    else modal(t('duplicate'),el('p','summary',detail(date,time)),
      ...rows.map(r => btn(nameOf(r),()=>details(r,date),'secondary')));
  }, 'slot '+type+(expired ? ' past' : ''));
  if (!compact) b.append(el('strong','hour',time));
  b.append(el('span','slotName', (type === 'course' ? '↻ ' : '') + label));
  if (!expired && (!first && compact || editable() && (!first || !compact))) {
    const icon = el('span', !first && editable() ? 'action plus' : 'action');
    if (first) {
      // Center the chevron in the day-row circle independently of the font baseline.
      icon.innerHTML = '<svg viewBox="0 0 20 20"><path d="M7 5 L13 10 L7 15"/></svg>';
    } else if (!editable()) icon.textContent = '·';
    icon.setAttribute('aria-hidden','true');
    b.append(icon);
  }
  if (rows.length > 1 && token && named) b.title = rows.map(nameOf).join(' / ');
  else b.title = label;
  b.setAttribute('aria-label',detail(date,time)+' · '+t(type)+(label !== t(type) ? ' · '+label : ''));
  b.disabled = !editable() || expired;
  return b;
}
function render() {
  const clock = now();
  const start = plus(selected,-weekday(selected));
  const days = Array.from({length:7},(_,i)=>plus(start,i));
  const daily = mode === 'day';
  setStatus();
  $('day').setAttribute('aria-pressed',daily);
  $('week').setAttribute('aria-pressed',!daily);
  $('jump').value = selected;
  const month = d => fmt(d,{month:'long',year:'numeric'});
  const range = start.slice(0,7) === days[6].slice(0,7) ? month(start) :
    fmt(start,{month:'short'}) + ' – ' + fmt(days[6],{month:'short',year:'numeric'});
  $('range').textContent = daily ? month(selected) : range;
  $('strip').hidden = !daily;
  $('strip').replaceChildren();
  const agenda = $('agenda');
  agenda.replaceChildren();
  if (daily) for (const date of days) {
    const b = btn('',()=>pickDate(date),date === clock.date ? 'current' : '');
    b.append(el('span','',fmt(date,{weekday:'short'})),el('strong','',String(+date.slice(-2))));
    b.setAttribute('aria-pressed',date === selected);
    b.setAttribute('aria-label',fmt(date));
    $('strip').append(b);
  }
  if (!data) {
    agenda.append(el('p','empty',failure ? t(failure.code === 'offline' ? 'offlineEmpty' : 'offline') : t('loading')));
    return;
  }
  if (!token && !failure) agenda.append(btn(t('signIn'),openAdmin,'signin'));
  if (daily) {
    const free = HOURS.filter(h => !past(selected,h,clock) && !at(data,selected,h).length);
    const summary = el('div','dayTitle');
    summary.append(el('strong','',fmt(selected)),el('span','',free.length+' '+t('openCount')));
    agenda.append(summary);
    if (editable() && free.length && selected === clock.date) {
      const fast = btn('',()=>{ if (editable()) editor(selected,free[0]); },'fast');
      fast.append(el('span','',t('nextFree')),el('strong','',free[0]),el('span','action plus'));
      agenda.append(fast);
    }
    const list = el('div','list');
    for (const h of HOURS) list.append(cell(selected,h,clock,false));
    agenda.append(list);
  } else {
    const grid = el('div','grid');
    grid.append(el('span','corner',t('time')));
    for (const date of days) {
      const head = btn('',()=>{ mode='day'; pickDate(date); },'head'+(date===clock.date?' current':''));
      head.append(el('span','',fmt(date,{weekday:'short'})),el('strong','',String(+date.slice(-2))));
      head.setAttribute('aria-label',fmt(date));
      grid.append(head);
    }
    for (const h of HOURS) {
      grid.append(el('strong','hour',h));
      for (const date of days) grid.append(cell(date,h,clock,true));
    }
    agenda.append(grid);
  }
}

function details(row,date) {
  const course = isCourse(row);
  const summary = el('p','summary',detail(date,row.startTime));
  const edit = scope => editor(date,row.startTime,row,scope);
  function confirmRemoval(scope,key,info) {
    const remove = btn(t(key),()=>commit({source:row,on:date,scope,remove:true,
      date,time:row.startTime,weekly:course},remove),'danger');
    const content = [el('p','summary',nameOf(row)+' · '+detail(date,row.startTime))];
    if (info) content.push(el('p','hint',t(info)));
    modal(t('confirm'),...content,btn(t('keep'),()=>details(row,date),'secondary'),remove);
  }
  if (course) {
    modal(nameOf(row),summary,el('p','hint',t('recurring')+' · '+t('since')+' '+short(row.startDate)+
      (row.endDate ? ' · '+t('until')+' '+short(row.endDate) : '')),
      btn(t('editOne'),()=>edit('once'),'primary'),
      btn(t('editMore'),()=>edit('future'),'secondary'),
      btn(t('skip'),()=>confirmRemoval('once','skip','onceInfo'),'destructive'),
      btn(t('stop'),()=>confirmRemoval('future','stop','stopInfo'),'destructive'),
      btn(t('erase'),()=>confirmRemoval('all','erase','eraseInfo'),'destructive'));
  } else {
    modal(nameOf(row),summary,btn(t('edit'),()=>edit('once'),'primary'),
      btn(t('cancelBooking'),()=>confirmRemoval('once','cancelBooking'),'destructive'));
  }
}

function editor(on, originalTime, source, scope='once') {
  const course = source && isCourse(source);
  const future = scope === 'future';
  const form = el('form');
  form.oninput = () => warn();
  const name = input('text',source ? nameOf(source) : '');
  name.autocomplete = 'off';
  name.placeholder = t('hint');
  name.required = true;
  name.maxLength = 100;
  name.enterKeyHint = 'done';
  const matches = el('div','matches');
  name.oninput = () => {
    matches.replaceChildren();
    for (const item of suggestions(data,name.value)) {
      matches.append(btn(item,()=>{ name.value=item; matches.replaceChildren(); }));
    }
  };
  const date = input('date',on);
  date.min = future ? on : now().date;
  date.max = '9998-12-31';
  date.required = true;
  const time = el('select');
  time.required = true;
  const repeat = check(t('weekly'),future);
  const end = input('date',future ? source.endDate || '' : '');
  end.max = date.max;
  const ending = field(t('end'),end);
  const submit = btn(t(source ? 'update' : 'save'),null,'primary');
  submit.type = 'submit';
  function updateRepeat() {
    ending.hidden = !repeat.firstChild.checked;
    end.disabled = ending.hidden;
    end.min = date.value;
  }
  repeat.onchange = updateRepeat;
  function fillTimes() {
    const chosen = time.value || originalTime;
    const clock = now();
    time.replaceChildren();
    for (const h of HOURS) {
      const elapsed = past(date.value,h,clock);
      const blocked = !date.value || elapsed ||
        at(data,date.value,h).some(r => r.id !== source?.id ||
          (course && !future && date.value !== on));
      const option = new Option(h + (elapsed ? ' · —' : blocked ? ' · '+t('booked') : ''),h);
      option.disabled = blocked;
      time.append(option);
    }
    const same = [...time.options].find(o => !o.disabled && o.value === chosen);
    if (same) time.value = chosen;
    else {
      const any = [...time.options].some(o => !o.disabled);
      time.prepend(new Option(any ? t('time') : t('noTimes'),''));
      time.value = '';
    }
    updateRepeat();
  }
  date.onchange = fillTimes;
  fillTimes();
  if (source) {
    const pair = el('div','pair');
    pair.append(field(t('date'),date),field(t('time'),time));
    form.append(pair);
    if (course) form.append(el('p','hint',t(future ? 'splitInfo' : 'onetime')));
  } else form.append(el('p','summary',detail(on,originalTime)));
  form.append(field(t('name'),name),matches,el('small','hint',t('nameOnly')));
  if (!course) form.append(repeat);
  form.append(ending,submit,btn(t('cancel'),close,'quiet'));
  const id = crypto.randomUUID();
  form.onsubmit = e => {
    e.preventDefault();
    if (!name.value.trim()) { warn(t('check')); name.focus(); return; }
    commit({source,on,scope,date:date.value,time:time.value,id,name:name.value.trim(),
      weekly:repeat.firstChild.checked,end:end.value},submit);
  };
  modal(t(!source ? 'new' : course ? (future ? 'editMore' : 'editOne') : 'edit'),form);
  if (!source) name.focus();
}

function translatePage() {
  document.documentElement.lang = lang;
  document.title = t('title');
  $('language').textContent = lang === 'tr' ? 'EN' : 'TR';
  document.querySelectorAll('[data-t]').forEach(n => n.textContent = t(n.dataset.t));
  for (const key of ['prev','next','jump','close']) $(key).setAttribute('aria-label',t(key));
  render();
}
$('language').onclick = () => {
  lang = lang === 'tr' ? 'en' : 'tr';
  localStorage.setItem('tcr_lang_v1',lang);
  translatePage();
};
$('admin').onclick = openAdmin;
$('day').onclick = () => { mode='day'; render(); };
$('week').onclick = () => { mode='week'; render(); };
$('prev').onclick = () => pickDate(plus(selected,-7));
$('next').onclick = () => pickDate(plus(selected,7));
$('today').onclick = () => pickDate(now().date);
$('jump').onchange = e => { if (e.target.value) pickDate(e.target.value); };
$('jump').onclick = e => { try { e.target.showPicker(); } catch {} };
$('retry').onclick = $('refresh').onclick = refresh;
function tick() {
  const today = now().date;
  if (today !== lastDay && selected === lastDay && !popup.open) selected = today;
  lastDay = today;
  if (!popup.open && !saving) render();
}
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { tick(); refresh(); }
});
setInterval(() => { if (!document.hidden) tick(); },60000);
window.addEventListener('offline',disconnected);
window.addEventListener('online',refresh);
setupPwa({
  install: $('install'), update: $('update'),
  safeToReload: () => !saving && !popup.open,
  help(key) {
    const steps = el('ol','installSteps');
    for (const step of t(key).split('|')) steps.append(el('li','',step));
    modal(t('install'),steps,btn(t('gotIt'),close,'primary'));
  }
});
translatePage();
refresh();
