// ScreenTutor overlay root: Shadow DOM host, SVG annotation layer, UI layer,
// the draggable orb and the caption pill. Page CSS cannot reach inside.
import { Orb } from './orb';
import { Caption } from './caption';
import { Player } from '../player/player';

export interface Overlay {
  unmount: () => void;
  player: Player;
}

export function mount(): Overlay {
  const host = document.createElement('div');
  host.id = 'screentutor-root';
  host.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;';
  const shadow = host.attachShadow({ mode: 'open' });

  const svgLayer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svgLayer.setAttribute('width', String(window.innerWidth));
  svgLayer.setAttribute('height', String(window.innerHeight));
  svgLayer.style.cssText = 'position:fixed;top:0;left:0;pointer-events:none;overflow:visible;';
  const uiLayer = document.createElement('div');
  uiLayer.style.cssText = 'position:fixed;top:0;left:0;width:100vw;height:100vh;pointer-events:none;';

  const style = document.createElement('style');
  style.textContent = `
    .st-orb { pointer-events: auto; cursor: grab; }
    .st-caption { pointer-events: none; }
  `;
  shadow.append(style, svgLayer, uiLayer);
  document.documentElement.appendChild(host);

  const orb = new Orb(uiLayer);
  const caption = new Caption(uiLayer, orb);
  const player = new Player({ svgLayer, uiLayer, orb, caption });

  // placeholder question path until the popup lands: orb double-click asks
  orb.onAsk = (q) => {
    chrome.runtime.sendMessage({ type: 'ASK', question: q }).catch(() => {});
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') player.interrupt();
  };
  document.addEventListener('keydown', onKey, true);

  const onStep = (msg: unknown) => {
    const m = msg as { type?: string; step?: unknown };
    if (m.type === 'LESSON_STEP') player.enqueue(m.step);
    if (m.type === 'LESSON_DONE') player.finish();
    if (m.type === 'LESSON_ERROR') player.fail(String((m as { error?: string }).error || 'unknown error'));
  };
  chrome.runtime.onMessage.addListener(onStep);

  const onResize = () => {
    svgLayer.setAttribute('width', String(window.innerWidth));
    svgLayer.setAttribute('height', String(window.innerHeight));
  };
  window.addEventListener('resize', onResize);

  return {
    player,
    unmount() {
      player.interrupt();
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onResize);
      chrome.runtime.onMessage.removeListener(onStep);
      orb.destroy();
      caption.destroy();
      host.remove();
    }
  };
}
