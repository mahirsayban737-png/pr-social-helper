/* Small shared helpers. Loaded before the page scripts. */
;(function () {
  if (window.PRS) return;

  var P = {};

  P.sleep = function (ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  };

  P.norm = function (s) {
    return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toLowerCase();
  };

  P.isVisible = function (el) {
    if (!el || !el.isConnected) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4) return false;
    var cs;
    try { cs = getComputedStyle(el); } catch (e) { return false; }
    if (!cs) return false;
    if (cs.visibility === 'hidden' || cs.display === 'none') return false;
    if (parseFloat(cs.opacity) === 0) return false;
    return true;
  };

  /* The text of an element, lowercased and squashed onto one line. */
  P.textOf = function (el) {
    if (!el) return '';
    var t = P.norm(el.innerText || el.textContent || '');
    if (!t && el.getAttribute) {
      t = P.norm(el.getAttribute('aria-label') || el.getAttribute('title') || '');
    }
    return t;
  };

  /* A believable click: pointer + mouse events, then the real click. */
  P.click = function (el) {
    if (!el) return false;
    try { el.scrollIntoView({ block: 'center' }); } catch (e) {}
    var r;
    try { r = el.getBoundingClientRect(); } catch (e) { r = { left: 0, top: 0, width: 0, height: 0 }; }
    var o = {
      bubbles: true,
      cancelable: true,
      view: window,
      clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2
    };
    try { el.dispatchEvent(new PointerEvent('pointerdown', o)); } catch (e) {}
    try { el.dispatchEvent(new MouseEvent('mousedown', o)); } catch (e) {}
    try { el.dispatchEvent(new PointerEvent('pointerup', o)); } catch (e) {}
    try { el.dispatchEvent(new MouseEvent('mouseup', o)); } catch (e) {}
    try { el.click(); } catch (e) {}
    return true;
  };

  /* Find a visible thing whose text matches. Buttons first, then plain text
     blocks, because pr.social draws some buttons as styled divs. */
  P.findBtn = function (re, opts) {
    opts = opts || {};
    var sel = 'button,a,[role="button"],[role="tab"],[role="menuitem"],input[type="button"],input[type="submit"],[class*="btn" i],[class*="button" i]';
    var nodes = document.querySelectorAll(sel);
    var i, el, t;
    for (i = 0; i < nodes.length; i++) {
      el = nodes[i];
      if (el.closest && el.closest('#prs-panel')) continue;
      if (!P.isVisible(el)) continue;
      t = P.textOf(el);
      if (!t || t.length > (opts.maxText || 70)) continue;
      if (re.test(t)) return el;
    }
    if (opts.noFallback) return null;
    var loose = document.querySelectorAll('div,span,li,strong,p');
    var cap = Math.min(loose.length, 5000);
    for (i = 0; i < cap; i++) {
      el = loose[i];
      if (el.closest && el.closest('#prs-panel')) continue;
      if (!P.isVisible(el)) continue;
      t = P.textOf(el);
      if (!t || t.length > 40) continue;
      if (re.test(t)) return el;
    }
    return null;
  };

  /* Poll fn() until it returns something, or time runs out. */
  P.waitFor = function (fn, timeout, interval) {
    var start = Date.now();
    interval = interval || 300;
    return new Promise(function (resolve) {
      (function step() {
        var v = null;
        try { v = fn(); } catch (e) {}
        if (v) return resolve(v);
        if (Date.now() - start >= timeout) return resolve(null);
        setTimeout(step, interval);
      })();
    });
  };

  P.send = function (msg) {
    return new Promise(function (res) {
      try {
        chrome.runtime.sendMessage(msg, function (r) {
          void chrome.runtime.lastError;
          res(r || null);
        });
      } catch (e) {
        res(null);
      }
    });
  };

  /* A small status pill in the corner of the page. */
  P.badge = function (text) {
    var el = document.getElementById('prs-badge');
    if (!el) {
      el = document.createElement('div');
      el.id = 'prs-badge';
      el.style.cssText = [
        'position:fixed', 'left:50%', 'transform:translateX(-50%)', 'bottom:24px',
        'z-index:2147483647', 'max-width:88vw', 'padding:9px 14px',
        'border-radius:999px', 'background:rgba(17,20,24,.94)', 'color:#fff',
        'font:13px/1.4 -apple-system,Roboto,sans-serif', 'text-align:center',
        'box-shadow:0 6px 20px rgba(0,0,0,.4)', 'pointer-events:none',
        'border:1px solid rgba(255,255,255,.14)'
      ].join(';');
      (document.body || document.documentElement).appendChild(el);
    }
    el.textContent = text || '';
    return {
      set: function (t) { el.textContent = t || ''; },
      remove: function () { if (el.parentNode) el.parentNode.removeChild(el); }
    };
  };

  window.PRS = P;
})();
