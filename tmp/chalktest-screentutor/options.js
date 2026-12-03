// extension/src/options/main.ts
var KEYS = ["backendUrl", "voiceURI", "inkColor", "fadeOpacity", "fixtureMode"];
var backendUrl = document.getElementById("backendUrl");
var voiceSelect = document.getElementById("voice");
var inkColor = document.getElementById("inkColor");
var fade = document.getElementById("fade");
var fixture = document.getElementById("fixture");
var saved = document.getElementById("saved");
function populateVoices(selected) {
  const voices = speechSynthesis.getVoices();
  voiceSelect.length = 1;
  for (const v of voices) {
    const opt = document.createElement("option");
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    voiceSelect.appendChild(opt);
  }
  voiceSelect.value = selected && voices.some((v) => v.voiceURI === selected) ? selected : "";
}
speechSynthesis.onvoiceschanged = () => void populateVoices(voiceSelect.value);
async function load() {
  const s = await chrome.storage.local.get([...KEYS]);
  backendUrl.value = typeof s.backendUrl === "string" && s.backendUrl ? s.backendUrl : "http://localhost:8787";
  inkColor.value = typeof s.inkColor === "string" && s.inkColor ? s.inkColor : "#5b3fd1";
  fade.value = typeof s.fadeOpacity === "number" ? String(s.fadeOpacity) : "0.35";
  fixture.checked = s.fixtureMode === true;
  populateVoices(typeof s.voiceURI === "string" ? s.voiceURI : "");
}
document.getElementById("save")?.addEventListener("click", async () => {
  const url = backendUrl.value.trim() || "http://localhost:8787";
  await chrome.storage.local.set({
    backendUrl: url,
    voiceURI: voiceSelect.value,
    inkColor: inkColor.value,
    fadeOpacity: Number(fade.value),
    fixtureMode: fixture.checked
  });
  saved.style.visibility = "visible";
  setTimeout(() => {
    saved.style.visibility = "hidden";
  }, 1600);
});
document.getElementById("hotkeyBtn")?.addEventListener("click", () => {
  void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
});
void load();
