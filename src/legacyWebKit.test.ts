import { describe, expect, it } from 'vitest';
import postcss from 'postcss';
import { installPointerEventsShim } from './legacyWebKit';
import { flexGapFallback } from './flexGapFallback';

/** A window like Safari 12's: no PointerEvent, no setPointerCapture (jsdom has none either).
 *  An iframe's, so the shim patches its own Element and MouseEvent, not the test's. */
function windowWithoutPointerEvents() {
  const iframe = document.createElement('iframe');
  document.body.appendChild(iframe);
  const win = iframe.contentWindow as Window & typeof globalThis;
  win.document.body.innerHTML = '<div id="a"></div><div id="b"></div>';
  delete (win as { PointerEvent?: unknown }).PointerEvent;
  return win;
}

describe('installPointerEventsShim', () => {
  it('leaves an engine with Pointer Events alone', () => {
    expect(installPointerEventsShim(window)).toBe(false);
  });

  it('turns mouse events into pointer events, honouring pointer capture', () => {
    const win = windowWithoutPointerEvents();
    expect(installPointerEventsShim(win)).toBe(true);
    const a = win.document.getElementById('a')!;
    const b = win.document.getElementById('b')!;
    const seen: string[] = [];
    a.addEventListener('pointerdown', (e) => {
      const p = e as PointerEvent;
      seen.push(`down ${p.pointerId} ${p.pointerType} ${p.isPrimary} ${p.button} ${p.clientX} ${p instanceof win.PointerEvent}`);
      a.setPointerCapture(p.pointerId);
    });
    a.addEventListener('pointermove', (e) => seen.push(`move@a ${(e as PointerEvent).clientX}`));
    b.addEventListener('pointermove', () => seen.push('move@b'));
    a.addEventListener('pointerup', () => seen.push('up@a'));
    a.addEventListener('lostpointercapture', () => seen.push('lost@a'));

    const mouse = (el: Element, type: string, clientX: number) =>
      el.dispatchEvent(new win.MouseEvent(type, { bubbles: true, button: 0, clientX }));
    mouse(a, 'mousedown', 5);
    mouse(b, 'mousemove', 9); // captured: retargeted to a
    mouse(b, 'mouseup', 9); // pointerup on a, then capture is released
    mouse(b, 'mousemove', 12); // no capture any more: reaches b

    expect(seen).toEqual(['down 1 mouse true 0 5 true', 'move@a 9', 'up@a', 'lost@a', 'move@b']);
    expect(a.hasPointerCapture(1)).toBe(false);
  });
});

describe('flexGapFallback', () => {
  /** selector -> "prop:value; ..." of every rule the plugin added */
  const fallbacks = (css: string) => {
    const out: Record<string, string> = {};
    postcss.parse(postcss([flexGapFallback]).process(css, { from: undefined }).css).walkRules((r) => {
      if (r.selector.includes('.no-flex-gap')) {
        out[r.selector] = r.nodes.map((d) => (d.type === 'decl' ? `${d.prop}:${d.value}` : '')).join('; ');
      }
    });
    return out;
  };

  it('adds a margin on the main axis only, wrapping or not', () => {
    expect(fallbacks(`
      .row { display: flex; gap: 4px }
      .col { display: flex; flex-direction: column; gap: 1rem 2rem }
      .wrap { display: inline-flex; flex-wrap: wrap; gap: 1px 3px }
      .longhand { display: flex; column-gap: 5px }
    `)).toEqual({
      '.no-flex-gap .row > :not(:last-child)': 'margin-right:4px',
      '.no-flex-gap .col > :not(:last-child)': 'margin-bottom:1rem',
      // A cross-axis margin would make its line taller, and stretch the other items to match
      '.no-flex-gap .wrap > :not(:last-child)': 'margin-right:3px',
      '.no-flex-gap .longhand > :not(:last-child)': 'margin-right:5px',
    });
  });

  it('scopes every selector of a list, and skips what old engines lay out fine or cannot match', () => {
    expect(fallbacks(`
      .a, .b::before, .c { display: flex; gap: 2px }
      .grid { display: grid; gap: 4px }
      .unknown { gap: 4px }
      .zero { display: flex; gap: 0 }
      .pseudo::after { display: flex; gap: 2px }
    `)).toEqual({
      '.no-flex-gap .a > :not(:last-child), .no-flex-gap .c > :not(:last-child)': 'margin-right:2px',
    });
  });
});

describe('App.css on Safari < 14', () => {
  it('uses no :is() or :where(), which drop the whole rule there', async () => {
    // Read from disk: vitest hands a CSS import over empty. Untyped: the app has no Node types
    const fs = 'node:fs';
    const { readFileSync } = await import(/* @vite-ignore */ fs);
    const css = (readFileSync('src/App.css', 'utf8') as string).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(css.match(/[^\n]*:(is|where)\([^\n]*/g)).toBeNull();
  });
});
