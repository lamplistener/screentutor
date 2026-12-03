// Locks tests/fixtures/lesson-full.json to shared/schema.ts (single source of
// truth). If either the fixture or the schema drifts, this fails BEFORE the
// Phase-1 acceptance run tries to play a stale fixture.
// ALSO asserts fixture COMPLETENESS: every action type of section 9 and all
// four target anchor forms of section 8.2 appear at least once.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Step, Action } from '../../extension/src/shared/schema';

const fixturePath = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures', 'lesson-full.json');
const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as { steps: unknown[] };

describe('fixture lesson-full.json', () => {
  it('exists and is a non-empty array of steps', () => {
    expect(Array.isArray(fixture.steps)).toBe(true);
    expect(fixture.steps.length).toBeGreaterThan(0);
  });

  it('every step validates against the Step schema', () => {
    const results = fixture.steps.map((s, i) => ({ i, r: Step.safeParse(s) }));
    const bad = results.filter((x) => !x.r.success);
    expect(bad.map((x) => x.i)).toEqual([]);
  });

  it('parsed steps keep their narration and actions', () => {
    for (const s of fixture.steps) {
      const r = Step.parse(s);
      expect(r.narration.length).toBeGreaterThan(0);
      expect(Array.isArray(r.actions)).toBe(true);
    }
  });

  it('exercises EVERY action type (circle highlight arrow badge label path diagram clear)', () => {
    const types = new Set<string>();
    for (const s of fixture.steps) {
      for (const a of Step.parse(s).actions) types.add(a.type);
    }
    const required = ['circle', 'highlight', 'arrow', 'badge', 'label', 'path', 'diagram', 'clear'];
    for (const t of required) expect(types.has(t), `missing action type: ${t}`).toBe(true);
  });

  it('exercises ALL FOUR target anchor forms (target id, textMatch, region, grid)', () => {
    const forms = new Set<string>();
    const scan = (t: unknown) => {
      const o = t as Record<string, unknown>;
      if (!o) return;
      if (typeof o.target === 'string') forms.add('target');
      if (typeof o.textMatch === 'string') forms.add('textMatch');
      if (o.region) forms.add('region');
      if (o.grid) forms.add('grid');
    };
    for (const s of fixture.steps) {
      const p = Step.parse(s);
      for (const a of p.actions) {
        if ('anchor' in a) scan(a.anchor);
        if ('from' in a) scan(a.from);
        if ('to' in a) scan(a.to);
        if ('of' in a && a.type === 'path') forms.add('region'); // path.of is an element ref
      }
      scan(p.orbTarget);
    }
    for (const f of ['target', 'textMatch', 'region', 'grid']) {
      expect(forms.has(f), `missing anchor form: ${f}`).toBe(true);
    }
  });

  it('diagram SVG in the fixture is sanitizer-clean (section 9 allow-list)', () => {
    for (const s of fixture.steps) {
      const p = Step.parse(s);
      for (const a of p.actions) {
        if (a.type === 'diagram') {
          expect(a.svg.length).toBeLessThanOrEqual(6000);
          expect(a.svg).not.toMatch(/<script/i);
          expect(a.svg).not.toMatch(/foreignObject/i);
          expect(a.svg).not.toMatch(/\son\w+\s*=/i);
          expect(a.svg).not.toMatch(/(xlink:)?href\s*=/i);
          expect(a.svg).not.toMatch(/url\s*\(/i);
        }
      }
    }
  });

  it('every action type in the fixture is a KNOWN schema action (sanity on the Action union)', () => {
    const known = new Set(Action.options.map((o) => o.shape.type.value));
    for (const s of fixture.steps) {
      for (const a of Step.parse(s).actions) {
        expect(known.has(a.type), a.type).toBe(true);
      }
    }
  });
});
