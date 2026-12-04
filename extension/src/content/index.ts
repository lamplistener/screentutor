// ScreenTutor content script entry — mounts the overlay in a Shadow DOM on
// activation (orb click or the toggle-orb hotkey), keeps page CSS out.
import { mount } from './overlay/root';
import { initDevLog } from './devlog';
import type { Player } from './player/player';
import { fixtureLesson } from './player/fixture';

initDevLog();

let mounted: { unmount: () => void; player: Player } | null = null;

function toggle() {
  if (mounted) { mounted.unmount(); mounted = null; }
  else mounted = mount();
}

toggle();

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'TOGGLE_ORB') toggle();
});

// Phase 1 acceptance hook: play the full fixture lesson (every action type).
// On any page: dispatch the 'screentutor:fixture' DOM event from DevTools, or
// click the button on tests/fixtures/page.html.
window.addEventListener('screentutor:fixture', () => {
  if (!mounted) mounted = mount();
  mounted.player.enqueueValid(...fixtureLesson());
});
