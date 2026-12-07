// ScreenTutor options page (@manifestops lane, brief section 11 + section 12
// Phase 4 plumbing). Vanilla TS, no React — the scaffold's popup is vanilla
// and adding React would be a new dependency (contract rule 6). Settings live
// in chrome.storage.local: backendUrl, voiceURI, inkColor, fadeOpacity,
// fixtureMode. The content overlay reads inkColor/fadeOpacity/voiceURI from
// storage directly; the SW reads backendUrl (proxy URL) and fixtureMode.

const KEYS = ['backendUrl', 'voiceURI', 'inkColor', 'fadeOpacity', 'fixtureMode', 'lessonLevel'] as const;

const backendUrl = document.getElementById('backendUrl') as HTMLInputElement;
const byokEnabled = document.getElementById('byokEnabled') as HTMLInputElement;
const byokKey = document.getElementById('byokKey') as HTMLInputElement;
const byokUrl = document.getElementById('byokUrl') as HTMLInputElement;
const byokModel = document.getElementById('byokModel') as HTMLInputElement;
const voiceSelect = document.getElementById('voice') as HTMLSelectElement;
const levelSelect = document.getElementById('level') as HTMLSelectElement;
const inkColor = document.getElementById('inkColor') as HTMLInputElement;
const fade = document.getElementById('fade') as HTMLSelectElement;
const fixture = document.getElementById('fixture') as HTMLInputElement;
const saved = document.getElementById('saved') as HTMLSpanElement;

function populateVoices(selected: string): void {
  const voices = speechSynthesis.getVoices();
  // keep "Browser default" + previously selected first
  voiceSelect.length = 1;
  for (const v of voices) {
    const opt = document.createElement('option');
    opt.value = v.voiceURI;
    opt.textContent = `${v.name} (${v.lang})`;
    voiceSelect.appendChild(opt);
  }
  voiceSelect.value = selected && voices.some((v) => v.voiceURI === selected) ? selected : '';
}
speechSynthesis.onvoiceschanged = () => void populateVoices(voiceSelect.value);

async function load(): Promise<void> {
  const s = await chrome.storage.local.get([...KEYS]);
  backendUrl.value = typeof s.backendUrl === 'string' && s.backendUrl ? s.backendUrl : 'http://20.239.187.104:8787';
  const byok = (s.byok as { enabled?: boolean; apiKey?: string; baseUrl?: string; model?: string } | undefined) || {};
  byokEnabled.checked = byok.enabled === true;
  byokKey.value = typeof byok.apiKey === 'string' ? byok.apiKey : '';
  byokUrl.value = typeof byok.baseUrl === 'string' && byok.baseUrl ? byok.baseUrl : 'https://api.ilmu.ai/v1';
  byokModel.value = typeof byok.model === 'string' && byok.model ? byok.model : 'ilmu-glm-5.3-flash';
  inkColor.value = typeof s.inkColor === 'string' && s.inkColor ? s.inkColor : '#5b3fd1';
  fade.value = typeof s.fadeOpacity === 'number' ? String(s.fadeOpacity) : '0.35';
  fixture.checked = s.fixtureMode === true;
  const level = typeof s.lessonLevel === 'string' && ['beginner', 'intermediate', 'advanced'].includes(s.lessonLevel)
    ? s.lessonLevel : 'beginner';
  levelSelect.value = level;
  populateVoices(typeof s.voiceURI === 'string' ? s.voiceURI : '');
}

document.getElementById('save')?.addEventListener('click', async () => {
  const url = backendUrl.value.trim() || 'http://localhost:8787';
  await chrome.storage.local.set({
    backendUrl: url,
    byok: {
      enabled: byokEnabled.checked,
      apiKey: byokKey.value.trim(),
      baseUrl: byokUrl.value.trim() || 'https://api.ilmu.ai/v1',
      model: byokModel.value.trim() || 'ilmu-glm-5.3-flash'
    },
    voiceURI: voiceSelect.value,
    inkColor: inkColor.value,
    fadeOpacity: Number(fade.value),
    fixtureMode: fixture.checked,
    lessonLevel: levelSelect.value
  });
  saved.style.visibility = 'visible';
  setTimeout(() => { saved.style.visibility = 'hidden'; }, 1600);
});

document.getElementById('hotkeyBtn')?.addEventListener('click', () => {
  void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' });
});

// the BYO direct mode fetches the endpoint from the service worker: Chrome
// needs the host permission for it — request it when a backup URL is set
const saveBtn = document.getElementById('save');
saveBtn?.addEventListener('click', () => {
  const base = byokUrl.value.trim().replace(/\/+$/, '');
  if (byokEnabled.checked && base.startsWith('https://')) {
    try {
      void chrome.permissions.request({
        origins: [base + '/*']
      }).then((granted) => {
        if (!granted) console.log('BYO host permission not granted — direct mode may fail');
      });
    } catch { /* unsupported context */ }
  }
});

void load();
