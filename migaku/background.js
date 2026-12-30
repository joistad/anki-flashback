/* Inject the database reader only when a Migaku tab asks for it. */
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== 'flashback-load-db') return;
  const tabId = sender.tab && sender.tab.id;
  if (tabId == null) {
    reply({ ok: false, error: 'Flashback could not find this tab' });
    return;
  }
  chrome.scripting.executeScript({
    target: { tabId, frameIds: [sender.frameId || 0] },
    files: ['src/db.js'],
    world: 'ISOLATED',
  }).then(() => reply({ ok: true })).catch((e) => {
    reply({ ok: false, error: e && e.message ? e.message : String(e) });
  });
  return true;
});
