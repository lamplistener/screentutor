// ScreenTutor content script entry — mounts the overlay in a Shadow DOM on
// activation (orb click or the toggle-orb hotkey), keeps page CSS out.
import { mount } from './overlay/root';

let mounted: { unmount: () => void } | null = null;

function toggle() {
  if (mounted) { mounted.unmount(); mounted = null; }
  else mounted = mount();
}

toggle();

chrome.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'TOGGLE_ORB') toggle();
});
