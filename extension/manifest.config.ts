import { defineManifest } from '@crxjs/vite-plugin';

export default defineManifest({
  manifest_version: 3,
  name: 'ScreenTutor',
  version: '0.1.0',
  description: 'A floating AI tutor that sees your screen, speaks, and draws the explanation on it.',
  permissions: ['activeTab', 'scripting', 'storage'],
  host_permissions: ['http://localhost:8787/*'],
  optional_host_permissions: ['https://*/*'],
  background: { service_worker: 'src/background/index.ts', type: 'module' },
  action: { default_popup: 'src/popup/index.html' },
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
