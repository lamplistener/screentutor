// Phase 1 fixture lesson: one step per action type so the overlay engine can
// be exercised end to end on any page (dispatch the 'screentutor:fixture'
// DOM event, or from the test page's button). Anchors are textMatch-based;
// the path step targets the element marked data-screentutor-id="chart1".
import type { Step } from '../../shared/schema';

const ENZYME_DIAGRAM = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 220">
  <rect x="2" y="2" width="316" height="216" rx="10" fill="#f4f2ff" stroke="#5b3fd1" stroke-width="2"/>
  <ellipse cx="130" cy="110" rx="72" ry="56" fill="#d9d2ff" stroke="#5b3fd1" stroke-width="3"/>
  <path d="M 130 54 L 130 96 L 196 96" fill="none" stroke="#5b3fd1" stroke-width="3"/>
  <text x="130" y="118" text-anchor="middle" font-size="16" font-family="sans-serif" fill="#2a2352">enzyme</text>
  <circle cx="262" cy="70" r="16" fill="#8ea6ff" stroke="#3a5bf0" stroke-width="2"/>
  <circle cx="262" cy="150" r="16" fill="#8ea6ff" stroke="#3a5bf0" stroke-width="2"/>
  <text x="262" y="196" text-anchor="middle" font-size="13" font-family="sans-serif" fill="#2a2352">substrates</text>
  <text x="160" y="30" text-anchor="middle" font-size="14" font-family="sans-serif" fill="#2a2352">active site fits substrate</text>
</svg>`;

export function fixtureLesson(): Step[] {
  return [
    {
      narration: 'This page is about enzyme kinetics. Let me highlight the key phrase for you.',
      actions: [
        { type: 'highlight', anchor: { textMatch: 'enzyme kinetics' } },
        { type: 'badge', n: 1, anchor: { textMatch: 'enzyme kinetics' } }
      ]
    },
    {
      narration: 'The Michaelis-Menten model describes how the rate saturates.',
      actions: [
        { type: 'circle', anchor: { textMatch: 'Michaelis-Menten' } },
        { type: 'label', text: 'Key concept', anchor: { textMatch: 'Michaelis-Menten' } }
      ]
    },
    {
      narration: 'Watch this paragraph stay attached while the layout shifts.',
      actions: [
        { type: 'highlight', anchor: { textMatch: 'This is the anchor paragraph' } },
        { type: 'circle', anchor: { textMatch: 'This is the anchor paragraph' } }
      ]
    },
    {
      narration: 'Substrates flow into the enzyme here, and products leave there.',
      actions: [
        { type: 'arrow', from: { textMatch: 'substrate binds' }, to: { textMatch: 'product releases' } }
      ]
    },
    {
      narration: 'Now watch me trace the saturation curve on the chart.',
      actions: [
        {
          type: 'path',
          of: 'chart1',
          points: [[0.08, 0.82], [0.3, 0.6], [0.5, 0.4], [0.72, 0.3], [0.92, 0.26]]
        }
      ],
      orbTarget: { target: 'chart1' }
    },
    {
      narration: 'And the plateau itself sits in the top right corner of that chart.',
      actions: [
        { type: 'highlight', anchor: { grid: 'I2', of: 'chart1' } },
        { type: 'circle', anchor: { grid: 'D4', of: 'chart1' } }
      ],
      orbTarget: { grid: 'E5', of: 'chart1' }
    },
    {
      narration: 'And here is a small diagram of how the substrate fits the active site.',
      actions: [
        {
          type: 'diagram',
          svg: ENZYME_DIAGRAM,
          caption: 'Substrate binds to the enzyme active site'
        }
      ]
    },
    {
      narration: 'That is the whole story. Let me clear the board.',
      actions: [{ type: 'clear' }]
    }
  ];
}
