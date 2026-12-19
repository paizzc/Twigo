chrome.action.onClicked.addListener(tab => {
  if (tab.windowId == null) return;
  // Call open synchronously so the browser can use the toolbar click.
  chrome.sidePanel.open({ windowId: tab.windowId }).catch(console.warn);
  if (tab.id == null || !tab.url?.startsWith('https://chatgpt.com/')) return;
  chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['chatgpt-page.js'] }).then(
    () => chrome.runtime.sendMessage({ type: 'synapse:attached', tabId: tab.id }).catch(() => {}),
    () => {}
  );
});
