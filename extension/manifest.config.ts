import { defineManifest } from '@crxjs/vite-plugin';

export default defineManifest({
  manifest_version: 3,
  name: 'ScreenTutor',
  version: '0.1.0',
  description: 'A floating AI tutor that sees your screen, speaks, and draws the explanation on it.',
  permissions: ['activeTab', 'scripting', 'storage', 'offscreen'],
  host_permissions: ['http://localhost:8787/*'],
  optional_host_permissions: ['https://*/*'],
  background: { service_worker: 'src/background/index.ts', type: 'module' },
  action: { default_popup: 'src/popup/index.html' },
  options_ui: { page: 'src/options/index.html', open_in_tab: true },
  web_accessible_resources: [{
    // The offscreen STT host page: crxjs only bundles manifest-referenced
    // files, so the offscreen document is declared here to get it into dist.
    // (Deviation from "font only" in brief section 6 — flagged to the tech lead;
    // the page has no UI and does nothing unless the SW tells it to listen.)
    resources: ['src/background/offscreen/stt.html'],
    matches: ['<all_urls>']
  }],
  commands: {
    'toggle-orb': {
      suggested_key: { default: 'Alt+Shift+A' },
      description: 'Toggle the ScreenTutor orb'
    }
  },
  content_scripts: [{
    matches: ['<all_urls>'],
    js: ['src/content/index.ts'],
    run_at: 'document_idle',
    all_frames: false
  }]
});
