
chrome.action.onClicked.addListener(async (tab) => {
  if (!tab.id || !/^https:\/\/play\.nightcamp\.app\//.test(tab.url || '')) return;
  await chrome.scripting.executeScript({
    target: { tabId: tab.id },
    world: 'MAIN',
    func: () => {
      const bot = window.__ncAutoFish;
      if (!bot) { alert('บอทยังไม่โหลด ลองรีเฟรชหน้าเกม'); return; }
      bot.show();
      bot.toggle();
    },
  });
});
