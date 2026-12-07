var statusEl = document.getElementById('status');
var toggleEl = document.getElementById('toggle');

function render(paused) {
  statusEl.textContent = paused ? 'Stopped' : 'Running';
  toggleEl.textContent = paused ? 'Start' : 'Stop';
  toggleEl.style.background = paused ? '#2ee6a8' : '#3a4048';
  toggleEl.style.color = paused ? '#06110c' : '#fff';
}

chrome.storage.local.get('prs').then(function (raw) {
  render(!!(raw.prs && raw.prs.paused));
});

toggleEl.addEventListener('click', async function () {
  var raw = await chrome.storage.local.get('prs');
  var next = Object.assign({}, raw.prs || {}, { paused: !(raw.prs && raw.prs.paused) });
  await chrome.storage.local.set({ prs: next });
  render(!!next.paused);
  chrome.runtime.sendMessage({ type: 'pr:paused', paused: !!next.paused });
});
