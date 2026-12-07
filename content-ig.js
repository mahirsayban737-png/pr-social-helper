/* Instagram side: follow the profile or like the post, wait until Instagram
   shows it worked, then hand control back to pr.social. */
;(function () {
  if (!/(^|\.)instagram\.com$/.test(location.hostname)) return;
  if (window.__prsIg) return;
  window.__prsIg = true;

  var P = window.PRS;
  if (!P) return;

  var POLL = 200;
  var badge = null;

  /* The profile tab is on screen while the follow/like happens: hold it on. */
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

  keepScreenOn();
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) keepScreenOn();
  });

  function say(t) {
    if (!badge) badge = P.badge(t);
    else badge.set(t);
  }

  function findFollow() {
    var scopes = [
      document.querySelector('header'),
      document.querySelector('main'),
      document.body
    ].filter(Boolean);

    for (var s = 0; s < scopes.length; s++) {
      var nodes = scopes[s].querySelectorAll('button, div[role="button"], a[role="button"], [aria-label]');
      for (var i = 0; i < nodes.length; i++) {
        var el = nodes[i];
        if (!P.isVisible(el)) continue;
        var t = P.textOf(el);
        if (!t) t = P.norm(el.getAttribute('aria-label'));
        if (/^(follow|follow back)$/.test(t)) return { el: el, state: 'follow' };
        if (/^(following|requested)$/.test(t)) return { el: el, state: 'following' };
      }
    }
    return null;
  }

  function redish(str) {
    var m = String(str || '').match(/rgba?\(([^)]+)\)/);
    if (!m) return false;
    var p = m[1].split(',').map(function (x) { return parseFloat(x); });
    if (p.length > 3 && p[3] === 0) return false;
    return (p[0] || 0) > 140 && (p[1] || 0) < 130 && (p[2] || 0) < 130;
  }

  function heartRed(el) {
    if (!el) return false;
    var svg = (el.tagName && el.tagName.toLowerCase() === 'svg')
      ? el
      : (el.querySelector ? el.querySelector('svg') : null);
    if (!svg) return false;
    var nodes = [svg];
    try { nodes = nodes.concat(Array.prototype.slice.call(svg.querySelectorAll('path, g, use'))); } catch (e) {}
    for (var i = 0; i < nodes.length; i++) {
      var cs;
      try { cs = getComputedStyle(nodes[i]); } catch (e) { continue; }
      if (redish(cs.fill) || redish(cs.color) || redish(cs.stroke)) return true;
      var f = nodes[i].getAttribute && nodes[i].getAttribute('fill');
      if (f && (redish(f) || /^(#ed4956|#ff3040|red)$/i.test(String(f).trim()))) return true;
    }
    return false;
  }

  /* Instagram labels the heart "Like" when it is empty and "Unlike" when the
     post is liked. The main heart is picked by size and position, so the tiny
     hearts on comments are never touched. */
  function findLike() {
    var nodes = document.querySelectorAll('[aria-label]');
    var best = null, bestScore = -1;
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      if (!P.isVisible(el)) continue;
      var t = P.norm(el.getAttribute('aria-label'));
      if (t !== 'like' && t !== 'unlike') continue;
      var btn = (el.closest && el.closest('button, [role="button"], a')) || el;
      var r = btn.getBoundingClientRect();
      var score = r.width * r.height;
      if (btn.closest && btn.closest('li, ul, [class*="comment" i]')) score *= 0.2;
      if (btn.closest && btn.closest('article, section, [role="dialog"]')) score += 500;
      if (score > bestScore) {
        bestScore = score;
        best = { el: btn, svg: el, state: t === 'unlike' ? 'liked' : 'like' };
      }
    }
    return best;
  }

  function loginWall() {
    if (/\/accounts\/login/.test(location.pathname)) return true;
    return !!document.querySelector('input[name="username"]');
  }

  function deadPage() {
    var t = (document.body && document.body.innerText) || '';
    return /page isn.t available|page not found|link you followed may be broken/i.test(t);
  }

  function highlight(el) {
    try {
      el.style.outline = '4px solid #2ee6a8';
      el.style.outlineOffset = '3px';
      el.style.borderRadius = '8px';
      el.style.boxShadow = '0 0 0 10px rgba(46,230,168,.22)';
    } catch (e) {}
  }

  async function doFollow(found) {
    var f = found;
    if (!f) return { ok: false, missing: true };
    if (f.state === 'following') return { ok: true };

    highlight(f.el);
    for (var i = 0; i < 4; i++) {
      say(i ? 'Following again…' : 'Following…');
      P.click(f.el);
      var done = await P.waitFor(function () {
        var n = findFollow();
        return n && n.state !== 'follow' ? n : null;
      }, 8000, POLL);
      if (done) return { ok: true };

      var again = findFollow();
      if (!again) return { ok: false, missing: true };
      if (again.state !== 'follow') return { ok: true };
      f = again;
    }
    return { ok: false };
  }

  async function doLike(found) {
    var f = found;
    if (!f) return { ok: false, missing: true };
    if (f.state === 'liked' || heartRed(f.svg)) return { ok: true };

    highlight(f.el);
    for (var i = 0; i < 4; i++) {
      say(i ? 'Liking again…' : 'Liking the post…');
      P.click(f.el);
      var done = await P.waitFor(function () {
        var n = findLike();
        if (!n) return null;
        return (n.state === 'liked' || heartRed(n.svg)) ? n : null;
      }, 8000, POLL);
      if (done) return { ok: true };

      var again = findLike();
      if (!again) return { ok: false, missing: true };
      if (again.state === 'liked' || heartRed(again.svg)) return { ok: true };
      f = again;
    }
    return { ok: false };
  }

  (async function run() {
    var cfg = await P.send({ type: 'ig:hello' });
    if (!cfg || !cfg.runId) return;   /* not opened by the helper: stay out of the way */

    var runId = cfg.runId;
    var kind = cfg.kind || '';
    var likeUrl = /^\/(p|reel|reels|tv)\//i.test(location.pathname);
    if (!kind) kind = likeUrl ? 'like' : 'follow';

    say('On Instagram — looking for the button…');

    function finish(res) {
      return P.send({
        type: 'ig:finished',
        runId: runId,
        ok: !!res.ok,
        missing: !!res.missing,
        login: !!res.login,
        kind: kind
      });
    }

    var end = Date.now() + 25000;
    var result = null;

    while (Date.now() < end) {
      if (loginWall()) { say('Log in to Instagram first'); await finish({ login: true }); return; }
      if (deadPage()) { say('This page is not available'); await finish({ missing: true }); return; }

      var like = findLike();
      var follow = findFollow();

      if (kind === 'like' && like) { result = await doLike(like); break; }
      if (kind === 'follow' && follow) { result = await doFollow(follow); break; }
      if (!kind) {
        if (like) { result = await doLike(like); break; }
        if (follow) { result = await doFollow(follow); break; }
      }

      await P.sleep(POLL);
    }

    if (!result) {
      say(loginWall() ? 'Log in to Instagram first' : 'No Follow or Like button here');
      await finish({ missing: !loginWall(), login: loginWall() });
      return;
    }

    if (result.ok) say('Done — back to pr.social');
    else say(result.missing ? 'Nothing to press — back to pr.social' : 'That did not go through');

    await finish(result);
  })();
})();
