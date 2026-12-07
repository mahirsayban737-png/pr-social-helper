/* pr.social task loop.
   Reads the screen, does the next obvious thing, and never sits still:
   pick the filter, open a task, do Instagram, check it, next task. */
;(function () {
  if (!/(^|\.)pr\.social$/.test(location.hostname)) return;
  if (window.__prsTaskHelper) return;
  window.__prsTaskHelper = true;

  var P = window.PRS;
  if (!P) return;

  var TRIED_KEY = 'prsTriedCards';
  var RELOAD_KEY = 'prsReloadAt';
  var POLL = 250;
  var RELOAD_GAP = 2000;
  var STUCK_MS = 60000;
  var CHECK_EVERY = 1000;
  var IG_WAIT = 70000;

  var S = {
    running: false,
    paused: false,
    filter: '',
    filterAt: 0,
    menuMaybe: false,
    triedAlt: false,
    current: null,
    progressAt: Date.now(),
    startAt: Date.now(),
    reloadAt: 0,
    tabId: null,
    owner: null,
    panel: null,
    status: null,
    toggle: null
  };

  try { S.reloadAt = Number(sessionStorage.getItem(RELOAD_KEY) || 0) || 0; } catch (e) {}

  /* ---------- little bits ---------- */

  function say(t) {
    if (S.status) S.status.textContent = t || '';
  }

  function paint() {
    if (!S.panel) return;
    var dot = S.panel.querySelector('.prs-dot');
    if (dot) dot.style.background = S.paused ? '#8b93a1' : (S.running ? '#2ee6a8' : '#f4a32a');
    if (S.toggle) S.toggle.textContent = S.paused ? 'Start' : 'Stop';
    if (S.paused) say('Paused');
    else if (!S.running) say('Open the Tasks page');
  }

  function onTasks() {
    return /\/tasks/.test(location.pathname);
  }

  /* Hold the screen on. The wake lock belongs to the page and chrome.power to
     the extension; together they keep the phone from dimming or locking. */
  var wakeLock = null;
  function keepScreenOn() {
    try {
      if (!navigator.wakeLock) return;
      if (wakeLock && !wakeLock.released) return;
      navigator.wakeLock.request('screen').then(function (w) {
        wakeLock = w;
        try {
          w.addEventListener('release', function () { wakeLock = null; });
        } catch (e) {}
      }).catch(function () {});
    } catch (e) {}
  }

  var textCache = { t: '', at: 0 };
  function bodyText() {
    var now = Date.now();
    if (now - textCache.at < 250) return textCache.t;
    textCache = { t: (document.body && document.body.innerText) || '', at: now };
    return textCache.t;
  }

  function loadTried() {
    var o = {};
    try { o = JSON.parse(sessionStorage.getItem(TRIED_KEY) || '{}') || {}; } catch (e) { o = {}; }
    var now = Date.now();
    Object.keys(o).forEach(function (k) {
      if (now - o[k] > 10 * 60 * 1000) delete o[k];
    });
    return o;
  }

  function markTried(h) {
    if (!h) return;
    var o = loadTried();
    o[String(h).toLowerCase()] = Date.now();
    try { sessionStorage.setItem(TRIED_KEY, JSON.stringify(o)); } catch (e) {}
  }

  function isTried(h) {
    if (!h) return false;
    var o = loadTried();
    return !!o[String(h).toLowerCase()];
  }

  function markRow(row, on) {
    if (!row) return;
    if (on) {
      row.dataset.prsOutline = row.style.outline || '';
      row.style.outline = '3px solid #1fd18a';
      row.style.outlineOffset = '2px';
      row.style.borderRadius = '12px';
    } else {
      row.style.outline = row.dataset.prsOutline || '';
      delete row.dataset.prsOutline;
    }
  }

  /* ---------- the task-card filter bar ---------- */

  function typeControl() {
    var els = document.querySelectorAll('div,span,button,a,p');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (!P.isVisible(el)) continue;
      if (P.textOf(el) !== 'type') continue;
      var box = el;
      for (var k = 0; k < 3 && box.parentElement; k++) {
        box = box.parentElement;
        var r = box.getBoundingClientRect();
        if (r.width >= 70 && r.width <= 430 && r.height >= 34 && r.height <= 130) break;
      }
      return box;
    }
    return null;
  }

  function currentFilter() {
    var c = typeControl();
    var t = c ? P.textOf(c) : '';
    if (/\bfollows?\b/.test(t)) return 'follows';
    if (/\blikes?\b/.test(t)) return 'likes';
    return '';
  }

  /* The menu is a sheet at the bottom, so the match lowest on the screen wins. */
  function menuRow(re) {
    var els = document.querySelectorAll('div,span,li,button,p,[role="menuitem"],[role="button"]');
    var ctl = typeControl();
    var best = null, bestTop = -1;
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.closest && el.closest('#prs-panel')) continue;
      if (!P.isVisible(el)) continue;
      var t = P.textOf(el);
      if (!t || t.length > 26) continue;
      if (!re.test(t)) continue;
      if (ctl && ctl.contains(el)) continue;
      var r = el.getBoundingClientRect();
      if (r.top > bestTop) { bestTop = r.top; best = el; }
    }
    return best;
  }

  async function openTypeMenu() {
    var ctl = typeControl();
    if (!ctl) return false;
    P.click(ctl);
    S.menuMaybe = true;
    var opened = await P.waitFor(function () {
      return menuRow(/^all types\b/) || menuRow(/^follows\b/) || menuRow(/^likes\b/);
    }, 4000, 200);
    return !!opened;
  }

  async function chooseFilter(kind) {
    say('Setting the filter to ' + kind + '…');
    if (!(await openTypeMenu())) { await closeSheet(); return false; }
    await P.sleep(350);

    var wanted = kind === 'likes' ? /^likes\b/ : /^follows\b/;
    var other = kind === 'likes' ? /^follows\b/ : /^likes\b/;
    var row = menuRow(wanted);
    if (!row) {
      row = menuRow(other);
      if (row) kind = kind === 'likes' ? 'follows' : 'likes';
    }
    if (!row) { await closeSheet(); return false; }

    P.click(row);
    await P.sleep(600);
    if (sheetOpen()) {
      var again = menuRow(wanted) || menuRow(other);
      if (again) { P.click(again); await P.sleep(500); }
    }
    if (sheetOpen()) await closeSheet();

    S.filter = kind;
    S.filterAt = Date.now();
    S.triedAlt = false;
    S.menuMaybe = !!menuRow(/^all types\b/);
    await P.sleep(400);
    return true;
  }

  /* ---------- the sheet that opens on a task ---------- */

  /* The open task card. Kept narrow so the list behind it never counts. */
  var sheetCache = { el: null, at: 0 };
  function sheetEl() {
    var now = Date.now();
    if (now - sheetCache.at < 250 && sheetCache.el && sheetCache.el.isConnected) return sheetCache.el;
    var ctl = typeControl();
    var best = null, bestLen = -1;
    var els = document.querySelectorAll('[role="dialog"], div, section');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.closest && el.closest('#prs-panel')) continue;
      if (!P.isVisible(el)) continue;
      var t = el.innerText || '';
      if (!t || t.length > 1400) continue;
      /* The page around the list contains these, the sheet itself never does. */
      if (/all networks/i.test(t)) continue;
      if (ctl && el.contains(ctl)) continue;
      if (!/(type of task|all types|start · |in progress|check my (follow|like)|you have another task in progress|you already took this task|could not start the task|on review|we check it by ourselves)/i.test(t)) continue;
      /* The sheet is the biggest box that still reads as one card. */
      if (t.length > bestLen) { bestLen = t.length; best = el; }
    }
    sheetCache = { el: best, at: now };
    return best;
  }

  /* A close button with no words at all lives in the top-right of a sheet.
     The sheet is searched first so a banner × elsewhere is never touched. */
  function findCloseBtn() {
    var sheet = sheetEl();
    var scopes = sheet ? [sheet, document] : [document];

    for (var s = 0; s < scopes.length; s++) {
      var all = scopes[s].querySelectorAll('button,[role="button"],[class*="close" i]');
      var i, b, t, r, label;

      for (i = 0; i < all.length; i++) {
        b = all[i];
        if (!P.isVisible(b)) continue;
        t = P.textOf(b);
        label = P.norm((b.getAttribute('aria-label') || '') + ' ' + (b.getAttribute('title') || ''));
        if (/^(close|dismiss|×|✕|x)$/.test(t)) return b;
        if (/^(close|dismiss)$/.test(label)) return b;
      }

      var cands = [];
      for (i = 0; i < all.length; i++) {
        b = all[i];
        if (!P.isVisible(b)) continue;
        if (P.textOf(b)) continue;
        r = b.getBoundingClientRect();
        if (r.width < 22 || r.width > 90) continue;
        if (r.height < 22 || r.height > 90) continue;
        if (r.right < window.innerWidth * 0.68) continue;
        if (r.top < 120) continue;
        cands.push(b);
      }
      if (cands.length) {
        cands.sort(function (a, b2) {
          return a.getBoundingClientRect().top - b2.getBoundingClientRect().top;
        });
        return cands[0];
      }
    }
    return null;
  }

  /* A sheet only counts when it also has that wordless close button; the
     "Task in progress … Continue" banner has none. */
  function sheetOpen() {
    return !!sheetEl() && !!findCloseBtn();
  }

  async function closeSheet() {
    var b = findCloseBtn();
    if (!b) { await P.sleep(250); b = findCloseBtn(); }
    if (b) { P.click(b); await P.sleep(450); }
  }

  function sheetText() {
    var el = sheetEl();
    return el ? (el.innerText || '') : '';
  }

  /* ---------- finding a task card ---------- */

  function findCard() {
    var nodes = document.querySelectorAll('div,span,p,h1,h2,h3,h4,strong,b');
    var sheet = sheetEl();
    var cards = [];
    var seen = {};

    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (el.closest && el.closest('#prs-panel')) continue;
      if (!P.isVisible(el)) continue;
      var t = P.textOf(el);
      if (t !== 'follow on instagram' && t !== 'like on instagram') continue;
      if (sheet && sheet.contains(el)) continue;

      var row = el, raw = '';
      for (var k = 0; k < 8 && row; k++) {
        raw = row.innerText || '';
        if (raw.length > 420) { row = null; break; }
        if (/@[A-Za-z0-9._]+/.test(raw) && (raw.indexOf('·') !== -1 || raw.indexOf('•') !== -1 || /\d\s*left\b/.test(raw))) break;
        row = row.parentElement;
      }
      if (!row) continue;

      var m = raw.match(/@([A-Za-z0-9._]+)/);
      if (!m) continue;
      var key = m[1].toLowerCase();
      if (seen[key]) continue;
      seen[key] = 1;

      cards.push({
        row: row,
        kind: t.charAt(0) === 'f' ? 'follow' : 'like',
        handle: m[1],
        title: t.charAt(0) === 'f' ? 'Follow on Instagram' : 'Like on Instagram'
      });
    }

    /* Follows first; a like card is taken only when no follow card is left. */
    var pick = null;
    for (var j = 0; j < cards.length; j++) {
      if (isTried(cards[j].handle)) continue;
      if (cards[j].kind === 'follow') return cards[j];
      if (!pick) pick = cards[j];
    }
    return pick;
  }

  /* ---------- Instagram link inside the sheet ---------- */

  function instagramUrl(card) {
    var sheet = sheetEl();
    var scopes = [sheet, document];
    for (var s = 0; s < scopes.length; s++) {
      if (!scopes[s]) continue;
      var as = scopes[s].querySelectorAll('a[href*="instagram.com"]');
      for (var i = 0; i < as.length; i++) {
        var href = as[i].href || '';
        if (/instagram\.com\//i.test(href)) return href;
      }
    }

    var text = sheet ? (sheet.innerText || '') : bodyText();
    var m = text.match(/https?:\/\/[^\s]*instagram\.com[^\s]*/i) || text.match(/www\.instagram\.com\/[^\s]*/i);
    if (m && !/\.\.\.$/.test(m[0])) {
      return /^https?:/i.test(m[0]) ? m[0] : 'https://' + m[0];
    }

    if (card && card.handle) return 'https://www.instagram.com/' + card.handle + '/';

    var h = text.match(/@([A-Za-z0-9._]{3,})/) || bodyText().match(/@([A-Za-z0-9._]{3,})/);
    if (h) return 'https://www.instagram.com/' + h[1] + '/';
    return '';
  }

  async function openInstagram(url, card) {
    var runId = 'r' + Date.now() + Math.floor(Math.random() * 1000);
    var res = await P.send({
      type: 'pr:openIg',
      url: url,
      runId: runId,
      kind: card ? card.kind : '',
      handle: card ? card.handle : ''
    });
    if (!res || !res.ok) return null;
    return runId;
  }

  async function waitForIg(runId, timeout) {
    var end = Date.now() + timeout;
    while (Date.now() < end) {
      var raw = await chrome.storage.local.get('prsIg');
      var r = raw && raw.prsIg;
      if (r && r.runId === runId) return r;
      /* Waiting on Instagram is real work: the watchdog must not cut it off. */
      S.progressAt = Date.now();
      await P.sleep(250);
    }
    return null;
  }

  function closeIg() {
    return P.send({ type: 'pr:closeIg' });
  }

  /* ---------- the task itself ---------- */

  async function cancelTask() {
    if (S.current) markTried(S.current.handle);
    say('Cancelling this task…');
    var c = await P.waitFor(function () { return P.findBtn(/^cancel task\b/); }, 4000, 250);
    if (!c) { await closeSheet(); return; }
    P.click(c);
    await P.sleep(600);
    var yes = await P.waitFor(function () {
      return P.findBtn(/^yes,? cancel( it)?$/) || P.findBtn(/^cancel( it)?$/);
    }, 4000, 250);
    if (yes) { P.click(yes); await P.sleep(800); }
    else await closeSheet();
    await P.sleep(300);
  }

  async function skipTask(msg) {
    if (S.current) markTried(S.current.handle);
    say(msg || 'Skipping this task');
    await closeSheet();
    await P.sleep(400);
  }

  /* Press "Check my follow" and keep at it: every two seconds it is pressed
     again until pr.social accepts it (the "On review" screen with "Next
     task"). A card that falls back to Start is restarted, never dropped. */
  async function confirmStep(card) {
    S.progressAt = Date.now();
    say('Checking the task…');

    function findCheck() {
      return P.findBtn(/^check my (follow|like)\b/) ||
        P.findBtn(/^check (follow|like)\b/) ||
        P.findBtn(/^(check|confirm|verify|submit)\b/);
    }

    var t0 = Date.now();
    var lastClick = 0;
    var lastSeen = '';

    while (Date.now() - t0 < 180000) {
      if (!sheetOpen()) return 'closed';

      /* Only a real change on screen counts as progress. If this stays the
         same for a minute the watchdog steps in and refreshes the page. */
      var here = sheetText();
      if (here !== lastSeen) { lastSeen = here; S.progressAt = Date.now(); }

      /* The sheet ended for any reason — accepted, "all places are taken",
         "hourly limit reached" — take the orange button it offers. */
      var other = P.findBtn(/^show other tasks\b/);
      if (other) {
        if (card && card.handle) markTried(card.handle);
        say('Nothing more of these — showing other tasks');
        P.click(other);
        await P.sleep(800);
        return 'done';
      }

      var next = P.findBtn(/^next task\b/);
      if (next) {
        say('Task finished — on to the next one');
        P.click(next);
        await P.sleep(900);
        return 'done';
      }

      /* The card dropped back to Start: the task was reset, so do it again. */
      if (P.findBtn(/^start\b/)) return 'restart';

      var check = findCheck();
      if (check) {
        var now = Date.now();
        if (!lastClick || now - lastClick >= CHECK_EVERY) {
          say(lastClick ? 'Checking again…' : 'Checking the task…');
          P.click(check);
          lastClick = now;
          S.progressAt = now;
        }
      }

      await P.sleep(250);
    }

    return 'timeout';
  }

  async function handleSheet(card) {
    var t0 = Date.now();

    while (Date.now() - t0 < 120000) {
      if (!sheetOpen()) return;

      var text = bodyText();

      /* The filter menu looks like a sheet too: just close it. */
      if (/type of task/i.test(text) || /all types/i.test(text)) {
        await closeSheet();
        return;
      }

      if (/you already took this task/i.test(text)) {
        await skipTask('You already took this one');
        return;
      }
      if (/could not start the task/i.test(text)) {
        await skipTask('That task would not start');
        return;
      }

      /* "Hourly limit reached" / "All places are taken": show other tasks. */
      var other = P.findBtn(/^show other tasks\b/);
      if (other) {
        if (card && card.handle) markTried(card.handle);
        say('Nothing more of these — showing other tasks');
        P.click(other);
        await P.sleep(800);
        return;
      }

      if (/you have another task in progress/i.test(text)) {
        var open = P.findBtn(/^open that task\b/);
        if (open) {
          say('Opening the task already in progress…');
          P.click(open);
          await P.sleep(900);
          continue;
        }
      }

      var start = P.findBtn(/^start\b/);
      if (start) {
        say('Starting the task…');
        P.click(start);
        await P.sleep(700);
        continue;
      }

      var url = instagramUrl(card);
      if (url) {
        S.progressAt = Date.now();
        say('Opening Instagram…');
        var runId = await openInstagram(url, card);
        if (!runId) { await cancelTask(); return; }

        say('On Instagram — doing the follow or like…');
        var res = await waitForIg(runId, IG_WAIT);
        await closeIg();

        if (!res) {
          say('Instagram did not answer — leaving this one');
          await closeSheet();
          return;
        }
        if (res.login) {
          say('Log in to Instagram, then press Start');
          await setPaused(true);
          return;
        }
        if (res.missing) {
          say('Nothing to follow or like — handing it back');
          await cancelTask();
          return;
        }
        if (!res.ok) {
          say('The follow or like did not go through — cancelling');
          await cancelTask();
          return;
        }

        var outcome = await confirmStep(card);
        if (outcome === 'restart') continue;
        if (outcome === 'timeout') await cancelTask();
        return;
      }

      var next = P.findBtn(/^next task\b/);
      if (next) { P.click(next); await P.sleep(900); return; }

      if (P.findBtn(/^cancel task\b/)) {
        await cancelTask();
        return;
      }

      await P.sleep(POLL);
    }

    say('This task is stuck — leaving it');
    await cancelTask();
  }

  async function doTask(card) {
    S.current = card;
    S.progressAt = Date.now();
    say('Opening ' + card.title + ' @' + card.handle + '…');
    markRow(card.row, true);

    P.click(card.row);
    await P.sleep(500);

    if (!sheetOpen()) {
      var a = card.row.querySelector('a[href]');
      if (a) { P.click(a); await P.sleep(600); }
    }

    if (!sheetOpen()) {
      say('That task did not open — trying another');
      markTried(card.handle);
      markRow(card.row, false);
      return;
    }

    await handleSheet(card);
    markRow(card.row, false);
    S.current = null;
    await P.sleep(700);
  }

  /* ---------- when nothing can be done: filter, or refresh ---------- */

  function listReady() {
    return !!typeControl() || /all networks|tasks in \d/i.test(bodyText());
  }

  async function reloadSoon() {
    /* A slow page load is not "no tasks": give it a few seconds first. */
    if (!listReady() && Date.now() - S.startAt < 8000) {
      await P.sleep(700);
      return;
    }

    var wait = RELOAD_GAP - (Date.now() - S.reloadAt);
    if (wait > 0) await P.sleep(wait + 100);

    say('No task in sight — refreshing the page…');
    S.reloadAt = Date.now();
    try { sessionStorage.setItem(RELOAD_KEY, String(S.reloadAt)); } catch (e) {}
    S.running = false;
    await P.sleep(250);
    location.reload();
  }

  async function idleTick() {
    if (!S.filter) {
      S.filter = currentFilter();
      S.filterAt = Date.now();
      if (!S.filter) {
        var ok = await chooseFilter('follows');
        if (!ok) await reloadSoon();
      }
      return;
    }

    /* Give a freshly filtered list a moment to draw before calling it empty. */
    if (Date.now() - S.filterAt < 1200) {
      await P.sleep(500);
      return;
    }

    if (!S.triedAlt) {
      S.triedAlt = true;
      var alt = S.filter === 'follows' ? 'likes' : 'follows';
      if (await chooseFilter(alt)) {
        await P.sleep(600);
        if (findCard()) return;
      }
    }

    await reloadSoon();
  }

  /* ---------- the loop ---------- */

  async function loop() {
    while (S.running && !S.paused) {
      keepScreenOn();
      if (S.owner && S.tabId && S.owner !== S.tabId) {
        S.running = false;
        break;
      }
      if (!onTasks()) { await P.sleep(1500); continue; }

      /* A leftover Type menu blocks the whole list: close it first. */
      if (S.menuMaybe) {
        if (menuRow(/^all types\b/)) { await closeSheet(); await P.sleep(400); }
        else S.menuMaybe = false;
        continue;
      }

      var cont = P.findBtn(/^continue\b/);
      if (cont && !sheetOpen()) {
        say('Resuming the task in progress…');
        P.click(cont);
        await P.sleep(1000);
        await handleSheet(S.current);
        continue;
      }

      if (sheetOpen()) {
        await handleSheet(S.current);
        continue;
      }

      if (!S.filter) {
        await idleTick();
        continue;
      }

      var card = findCard();
      if (card) {
        await doTask(card);
        continue;
      }

      await idleTick();
    }

    S.running = false;
    paint();
  }

  function start() {
    if (S.running || S.paused) return;
    if (!onTasks()) {
      location.href = location.origin + '/tasks';
      return;
    }
    S.running = true;
    S.progressAt = Date.now();
    keepScreenOn();
    say('Looking at the task list…');
    paint();
    loop().catch(function (e) {
      S.running = false;
      say('Something went wrong — press Start');
      paint();
      console.log('[helper]', e);
    });
  }

  async function setPaused(p) {
    var raw = await chrome.storage.local.get('prs');
    var next = Object.assign({}, raw.prs || {}, { paused: !!p });
    await chrome.storage.local.set({ prs: next });
    S.paused = !!p;
    if (S.paused) S.running = false;
    paint();
    P.send({ type: 'pr:paused', paused: S.paused });
    if (!S.paused) start();
  }

  /* ---------- the small on-page panel ---------- */

  function makePanel() {
    if (S.panel && S.panel.isConnected) return;
    var el = document.createElement('div');
    el.id = 'prs-panel';
    el.style.cssText = [
      'position:fixed', 'left:10px', 'bottom:84px', 'z-index:2147483646',
      'display:flex', 'align-items:center', 'gap:8px', 'padding:6px 8px 6px 10px',
      'border-radius:999px', 'background:rgba(18,21,26,.92)', 'color:#fff',
      'font:12px/1.2 -apple-system,Roboto,sans-serif',
      'box-shadow:0 4px 16px rgba(0,0,0,.35)',
      'border:1px solid rgba(255,255,255,.14)', 'max-width:76vw'
    ].join(';');

    var dot = document.createElement('span');
    dot.className = 'prs-dot';
    dot.style.cssText = 'width:8px;height:8px;border-radius:50%;background:#f4a32a;flex:0 0 auto';

    var txt = document.createElement('span');
    txt.style.cssText = 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:44vw';
    txt.textContent = 'Starting…';
    S.status = txt;

    var btn = document.createElement('button');
    btn.textContent = 'Stop';
    btn.style.cssText = [
      'border:0', 'border-radius:999px', 'padding:4px 10px',
      'background:#2ee6a8', 'color:#06110c', 'font:600 12px/1 -apple-system,Roboto,sans-serif',
      'cursor:pointer'
    ].join(';');
    btn.addEventListener('click', function () { setPaused(!S.paused); });
    S.toggle = btn;

    el.appendChild(dot);
    el.appendChild(txt);
    el.appendChild(btn);
    (document.body || document.documentElement).appendChild(el);
    S.panel = el;
  }

  /* ---------- watchdog: nothing happened for 90 seconds ---------- */

  function watchdog() {
    if (!S.running) return;
    if (Date.now() - S.progressAt < STUCK_MS) return;

    S.running = false;
    say('Stuck — refreshing the page…');
    P.send({ type: 'pr:closeIg' });
    closeSheet();

    setTimeout(function () {
      if (onTasks()) location.reload();
      else location.href = location.origin + '/tasks';
    }, 500);
  }

  /* ---------- boot ---------- */

  (async function boot() {
    makePanel();

    var raw = await chrome.storage.local.get('prs');
    S.paused = !!(raw.prs && raw.prs.paused);
    paint();

    var hello = await P.send({ type: 'pr:hello' });
    if (hello && hello.tabId != null) {
      S.tabId = hello.tabId;
      S.owner = hello.originTabId != null ? hello.originTabId : hello.tabId;
    }

    chrome.storage.onChanged.addListener(function (changes, area) {
      if (area !== 'local' || !changes.prs) return;
      var v = changes.prs.newValue || {};
      if (v.originTabId != null) S.owner = v.originTabId;
      var was = S.paused;
      S.paused = !!v.paused;
      if (was === S.paused) return;
      paint();
      if (!S.paused && onTasks()) start();
    });

    setInterval(watchdog, 4000);

    /* A steady heartbeat: the screen stays on while the helper is running,
       even after the tab has been in the background for a while. */
    setInterval(function () {
      if (!S.running) return;
      keepScreenOn();
      P.send({ type: 'pr:awake' });
    }, 10000);

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden && S.running) keepScreenOn();
    });

    await P.sleep(700);
    if (onTasks() && !S.paused) start();
  })();
})();
