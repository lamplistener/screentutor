const input = document.getElementById('q') as HTMLInputElement;
const ask = document.getElementById('ask') as HTMLButtonElement;

ask.addEventListener('click', async () => {
  const q = input.value.trim();
  if (!q) return;
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (tab?.id) {
    chrome.tabs.sendMessage(tab.id, { type: 'TOGGLE_ORB' }).catch(() => {});
    setTimeout(() => {
      chrome.tabs.sendMessage(tab.id!, { type: 'ASK', question: q }).catch(() => {});
    }, 300);
  }
  window.close();
});
