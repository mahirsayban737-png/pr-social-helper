/* Service worker: opens the Instagram tab, closes it again, keeps track of the
   pr.social tab, and passes the result of the Instagram step back to the page. */

var KEY = 'prs';

async function getState() {
  var raw = await chrome.storage.local.get(KEY);
  return Object.assign({ paused: false, originTabId: null, igTabId: null, running: false }, raw[KEY] || {});
}

async function setState(patch) {
  var s = await getState();
  var next = Object.assign({}, s, patch);
  await chrome.storage.local.set({ prs: next });
  return next;
}

function keepAwake(on) {
  try {
    if (on) chrome.power.requestKeepAwake('display');
    else chrome.power.releaseKeepAwake();
  } catch (e) {}
}

/* Never leave a pile of Instagram tabs behind. */
async function closeStrayIg(keepId) {
  var found = [];
  try { found = await chrome.tabs.query({ url: ['*://*.instagram.com/*'] }); } catch (e) { return; }
  for (var i = 0; i < found.length; i++) {
    var t = found[i];
    if (!t || t.id == null) continue;
    if (keepId != null && t.id === keepId) continue;
    try { await chrome.tabs.remove(t.id); } catch (e) {}
  }
}

async function focusTab(tabId) {
  if (!tabId) return;
  try { await chrome.tabs.update(tabId, { active: true }); } catch (e) {}
  try {
    var t = await chrome.tabs.get(tabId);
    if (t && t.windowId != null) await chrome.windows.update(t.windowId, { focused: true });
  } catch (e) {}
}

chrome.runtime.onMessage.addListener(function (msg, sender, respond) {
  (async function () {
    try {
      if (msg.type === 'pr:hello') {
        var st = await getState();
        var patch = { originTabId: sender.tab ? sender.tab.id : st.originTabId };
        await setState(patch);
        keepAwake(!st.paused);
        var ig = await chrome.storage.local.get('prsIg');
        respond({
          paused: st.paused,
          tabId: sender.tab ? sender.tab.id : null,
          originTabId: sender.tab ? sender.tab.id : st.originTabId,
          igResult: (ig && ig.prsIg) || null
        });
        return;
      }

      if (msg.type === 'pr:paused') {
        keepAwake(!msg.paused);
        respond({ ok: true });
        return;
      }

      /* Heartbeat from the page: keep the display awake while it works. */
      if (msg.type === 'pr:awake') {
        keepAwake(true);
        respond({ ok: true });
        return;
      }

      if (msg.type === 'pr:openIg') {
        var s1 = await getState();
        await closeStrayIg(null);
        await chrome.storage.local.remove('prsIg');
        await chrome.storage.local.set({
          prsIgTask: {
            runId: msg.runId || '',
            kind: msg.kind || '',
            handle: msg.handle || '',
            at: Date.now()
          }
        });
        var tab = await chrome.tabs.create({ url: msg.url, active: true });
        await setState({
          originTabId: sender.tab ? sender.tab.id : s1.originTabId,
          igTabId: tab.id,
          running: true
        });
        keepAwake(true);
        respond({ ok: true, tabId: tab.id });
        return;
      }

      if (msg.type === 'pr:closeIg') {
        var s2 = await getState();
        if (s2.igTabId) {
          try { await chrome.tabs.remove(s2.igTabId); } catch (e) {}
        }
        await closeStrayIg(null);
        await setState({ igTabId: null });
        await focusTab(s2.originTabId);
        respond({ ok: true });
        return;
      }

      if (msg.type === 'ig:hello') {
        var raw = await chrome.storage.local.get('prsIgTask');
        var t = raw.prsIgTask || {};
        respond({ runId: t.runId || '', kind: t.kind || '', handle: t.handle || '' });
        return;
      }

      if (msg.type === 'ig:finished') {
        var s3 = await getState();
        var tabId = sender.tab ? sender.tab.id : null;

        await chrome.storage.local.set({
          prsIg: {
            runId: msg.runId || '',
            ok: !!msg.ok,
            missing: !!msg.missing,
            login: !!msg.login,
            kind: msg.kind || '',
            at: Date.now()
          }
        });

        await focusTab(s3.originTabId);
        if (tabId) { try { await chrome.tabs.remove(tabId); } catch (e) {} }
        await closeStrayIg(null);
        await setState({ igTabId: null });

        respond({ ok: true });
        return;
      }

      respond({ ok: false, error: 'unknown message' });
    } catch (e) {
      respond({ ok: false, error: String(e && e.message ? e.message : e) });
    }
  })();
  return true;
});

chrome.runtime.onStartup.addListener(function () {
  keepAwake(false);
});
