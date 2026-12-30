import {validate} from './schedule.js';

const snapshotKey = 'tcr_confirmed_v1';

// Store only calendar fields. Names persist across launches only when the
// organizer also chose to remember access on this device.
export function keepSnapshot(data, stamp, admin, remember) {
  const minimize = includeNames => ({
    stamp, named: includeNames,
    data: {
      reservations: data.reservations.map(({id,court,date,startTime,customerName}) =>
        ({id,court,date,startTime,customerName:includeNames ? customerName : '—'})),
      courses: data.courses.map(({id,court,dayOfWeek,startTime,courseName,startDate,endDate,skipDates}) =>
        ({id,court,dayOfWeek,startTime,startDate,endDate,skipDates,courseName:includeNames ? courseName : '—'}))
    }
  });
  try {
    if (admin && !remember) sessionStorage.setItem(snapshotKey, JSON.stringify(minimize(true)));
    else sessionStorage.removeItem(snapshotKey);
    localStorage.setItem(snapshotKey, JSON.stringify(minimize(admin && remember)));
  } catch { /* A full or disabled cache must not turn a successful save into an error. */ }
}
export function forgetSnapshot() {
  for (const store of [localStorage,sessionStorage]) {
    try { store.removeItem(snapshotKey); } catch {}
  }
}
export function readSnapshot(admin) {
  const candidates = [];
  for (const store of [localStorage, sessionStorage]) {
    try {
      const copy = JSON.parse(store.getItem(snapshotKey));
      if (!copy || !Number.isFinite(copy.stamp) || copy.stamp <= 0 ||
          !Number.isFinite(new Date(copy.stamp).getTime()) || typeof copy.named !== 'boolean') continue;
      if (copy.named && !admin) continue;
      validate(copy.data);
      candidates.push(copy);
    } catch { /* A partial or corrupt snapshot is unusable. */ }
  }
  return candidates.sort((a,b) => b.stamp - a.stamp || Number(b.named) - Number(a.named))[0];
}

export function setupPwa({install, update, help, safeToReload}) {
  const standalone = matchMedia('(display-mode: standalone)');
  let prompt, installed = false;
  function showInstall() {
    install.hidden = installed || standalone.matches || navigator.standalone === true;
  }
  showInstall();
  standalone.addEventListener?.('change',showInstall);
  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    prompt = event;
    showInstall();
  });
  window.addEventListener('appinstalled', () => {
    installed = true;
    prompt = undefined;
    showInstall();
  });
  install.onclick = async () => {
    if (navigator.onLine === false) return help('installOnline');
    const device = /iPhone|iPod|iPad/i.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iosSteps' :
      /Android/i.test(navigator.userAgent) ? 'androidSteps' : 'desktopSteps';
    try {
      if (prompt) {
        const event = prompt;
        prompt = undefined;
        await event.prompt();
        if ((await event.userChoice).outcome === 'accepted') install.hidden = true;
        return;
      }
      if (typeof navigator.install === 'function') {
        await navigator.install();
        install.hidden = true;
        return;
      }
    } catch (error) {
      if (error.name === 'AbortError') return;
    }
    help(device);
  };

  if (!('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  let controlled = !!sw.controller;
  let pendingReload = false;
  function reloadIfSafe() {
    if (pendingReload && safeToReload()) location.reload();
  }
  sw.addEventListener('controllerchange', () => {
    if (controlled) {
      pendingReload = true;
      reloadIfSafe();
    }
    controlled = true;
  });
  document.getElementById('popup').addEventListener('close',reloadIfSafe);
  sw.register('./service-worker.js', {scope:'./', updateViaCache:'none'}).then(reg => {
    function offer() {
      if (!reg.waiting || !sw.controller) return;
      update.hidden = false;
      update.onclick = () => {
        if (!safeToReload()) return;
        if (reg.waiting) reg.waiting.postMessage('activate-update');
        else location.reload();
      };
    }
    function watch() {
      const worker = reg.installing;
      worker?.addEventListener('statechange', () => {
        if (worker.state === 'installed') offer();
      });
    }
    offer();
    watch();
    reg.addEventListener('updatefound',watch);
    let lastCheck = Date.now();
    function check() {
      if (document.hidden || !navigator.onLine || Date.now() - lastCheck < 3600000) return;
      lastCheck = Date.now();
      reg.update().catch(() => {});
    }
    document.addEventListener('visibilitychange',check);
    window.addEventListener('online',check);
    setInterval(check,3600000);
  }).catch(() => {
    if (!sw.controller && navigator.onLine) document.getElementById('cacheWarning').hidden = false;
  });
}
