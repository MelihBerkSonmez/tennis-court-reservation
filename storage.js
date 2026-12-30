import {change, validate, fail, nameOf} from './schedule.js';

const URL = 'https://api.github.com/repos/MelihBerkSonmez/tennis-court-reservation/contents/data/reservations.json';

function encode(text) {
  let bytes = '';
  for (const byte of new TextEncoder().encode(text)) bytes += String.fromCharCode(byte);
  return btoa(bytes);
}
function decode(encoded) {
  const bytes = Uint8Array.from(atob(encoded), c => c.charCodeAt(0));
  return new TextDecoder('utf-8', {fatal:true}).decode(bytes);
}

async function request(token, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 18000);
  try {
    const headers = {Accept: 'application/vnd.github+json'};
    if (token) headers.Authorization = 'Bearer ' + token;
    if (body) headers['Content-Type'] = 'application/json';
    const response = await fetch(URL + (body ? '' : '?ref=main'), {
      headers, cache: 'no-store', signal: controller.signal,
      method: body ? 'PUT' : 'GET', body: body && JSON.stringify(body)
    });
    if (body && response.status === 409) return null;
    if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0' && !response.ok)
      fail('limit');
    if ([401,403].includes(response.status)) fail('denied');
    if (!response.ok) fail(body && response.status >= 500 ? 'uncertain' : body ? 'rejected' : 'offline');
    return await response.json();
  } catch (error) {
    if (typeof error.code === 'string') throw error;
    fail(body ? 'uncertain' : 'offline');
  } finally { clearTimeout(timer); }
}

export async function load(token) {
  const file = await request(token);
  try {
    if (!file.sha || !file.content) fail('invalid');
    return {sha:file.sha, data:validate(JSON.parse(decode(file.content)))};
  } catch { fail('invalid'); }
}

export async function save(token, edit, reportFresh) {
  if (!token) fail('denied');
  const action = edit.remove ? 'Cancel' : edit.source ? 'Update' : 'Book';
  const message = [action, edit.scope, edit.weekly ? 'weekly' : '', edit.date, edit.time,
    '(' + (edit.remove ? nameOf(edit.source) : edit.name) + ')'].filter(Boolean).join(' ');
  for (let tries = 0; tries < 3; tries++) {
    const current = await load(token);
    reportFresh(current.data);
    const proposed = change(current.data, edit);
    const text = JSON.stringify(proposed, null, 2);
    try {
      const result = await request(token, {
        message, branch:'main', sha:current.sha, content:encode(text)
      });
      if (result === null) continue;
      if (!result?.content?.sha) fail('uncertain');
      return proposed;
    } catch (error) {
      if (error.code !== 'uncertain') throw error;
      // Lost acknowledgement: never retry the PUT blindly.
      try {
        const actual = await load(token);
        reportFresh(actual.data);
        if (JSON.stringify(actual.data, null, 2) === text) return actual.data;
      } catch { /* No confirmation. Keep the last good schedule. */ }
      fail('uncertain');
    }
  }
  fail('changed');
}
