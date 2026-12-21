import './legacyWebKit.css';

/*
 * Old macOS webviews. Tauri renders through the system WebKit, which follows the macOS
 * version: 10.13 and 10.14 (e.g. a Mojave user's 10.14.6) run Safari 11-13 engines.
 * Each piece is a no-op on current engines:
 * - Pointer Events (Safari 13+): installPointerEventsShim
 * - flex `gap` (Safari 14.1+): flagMissingFlexGap + the PostCSS plugin in flexGapFallback.ts
 * - Font Awesome 7 glyphs (`:is()`, Safari 14+): legacyWebKit.css
 * The JS itself is lowered to Safari 11 by build.target in vite.config.ts.
 */

type Win = Window & typeof globalThis;

/**
 * Pointer Events made from mouse events, for engines without them (Safari < 13). Every drag
 * in the app listens to pointer events only: LFO drawing, dnd-kit rows, knobs, the player's
 * volume, column resizing. Mouse only: those engines run on Macs without touch screens.
 * Returns whether it installed.
 */
export function installPointerEventsShim(win: Win = window): boolean {
  // typeof, not `in`: `in` would narrow win to never, Window types always having PointerEvent
  if (typeof win.PointerEvent === 'function') return false;

  class PointerEventShim extends win.MouseEvent {
    readonly pointerId = 1;
    readonly pointerType = 'mouse';
    readonly isPrimary = true;
  }
  Object.assign(win, { PointerEvent: PointerEventShim });

  let captured: Element | null = null;
  const release = () => {
    const el = captured;
    captured = null;
    el?.dispatchEvent(new PointerEventShim('lostpointercapture', { bubbles: true }));
  };
  const proto = win.Element.prototype;
  proto.setPointerCapture = function (this: Element) { captured = this; };
  proto.releasePointerCapture = function (this: Element) { if (captured === this) release(); };
  proto.hasPointerCapture = function (this: Element) { return captured === this; };

  // Capture phase on the window: seen before any handler in the page can stop the mouse event
  const forward = (mouseType: string, pointerType: string) =>
    win.addEventListener(mouseType, (e) => {
      const m = e as MouseEvent;
      const target = (pointerType !== 'pointerdown' && captured) || m.target;
      if (!target) return;
      target.dispatchEvent(new PointerEventShim(pointerType, {
        bubbles: true, cancelable: true, view: win,
        screenX: m.screenX, screenY: m.screenY, clientX: m.clientX, clientY: m.clientY,
        ctrlKey: m.ctrlKey, shiftKey: m.shiftKey, altKey: m.altKey, metaKey: m.metaKey,
        // A move changes no button: -1, as the spec has it
        button: pointerType === 'pointermove' ? -1 : m.button,
        buttons: m.buttons,
      }));
      if (pointerType === 'pointerup' && captured) release();
    }, true);
  forward('mousedown', 'pointerdown');
  forward('mousemove', 'pointermove');
  forward('mouseup', 'pointerup');
  return true;
}

/**
 * Sets `html.no-flex-gap` where flex containers ignore `gap` (Safari < 14.1); the margin
 * fallbacks flexGapFallback.ts generates are scoped to it.
 */
export function flagMissingFlexGap(doc: Document = document): void {
  const probe = doc.createElement('div');
  probe.style.cssText = 'display:flex;flex-direction:column;row-gap:1px;position:absolute';
  probe.append(doc.createElement('div'), doc.createElement('div'));
  doc.body.appendChild(probe);
  if (probe.scrollHeight !== 1) doc.documentElement.classList.add('no-flex-gap');
  probe.remove();
}
