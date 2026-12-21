import type { Plugin, Rule } from 'postcss';

/**
 * PostCSS plugin (wired in vite.config.ts). Flex `gap` needs Safari 14.1, and Tauri's macOS
 * webview is the system WebKit, which follows the OS: macOS 10.13 and 10.14 run Safari 11-13
 * engines, which lay flex items out with no gap at all. For every rule that sets display:flex
 * and a gap, this adds a margin fallback scoped to `html.no-flex-gap`, a class
 * src/legacyWebKit.ts sets only where flex gap is missing: current engines never match it.
 *
 * ponytail: sees display and gap in the same rule only; a container that takes its display
 * from another rule needs a hand-written `.no-flex-gap` rule (src/legacyWebKit.css). Main axis
 * only: wrapped lines touch, as a cross-axis margin would make a line taller and stretch the
 * items beside it. On those old engines the margin replaces the children's own right/bottom one.
 */
export const flexGapFallback: Plugin = {
  postcssPlugin: 'flex-gap-fallback',
  Once(root, { Rule }) {
    root.walkRules((rule) => {
      const margins = marginsFor(rule);
      // A pseudo-element has no children to space, and one invalid selector drops a whole list
      const selectors = rule.selectors.filter((s) => !s.includes('::'));
      if (!margins.length || !selectors.length) return;
      const selector = selectors.map((s) => `.no-flex-gap ${s} > :not(:last-child)`).join(', ');
      rule.after(new Rule({ selector }).append(...margins));
    });
  },
};

function marginsFor(rule: Rule): { prop: string; value: string }[] {
  let display = '';
  let column = false;
  let rowGap = '';
  let colGap = '';
  // In source order, so a later declaration wins as it does in the cascade
  rule.each((node) => {
    if (node.type !== 'decl') return;
    const value = node.value.trim();
    if (node.prop === 'display') display = value;
    else if (node.prop === 'flex-direction') column = value.startsWith('column');
    else if (node.prop === 'gap') [rowGap, colGap = rowGap] = value.split(/\s+/);
    else if (node.prop === 'row-gap') rowGap = value;
    else if (node.prop === 'column-gap') colGap = value;
  });
  const gap = column ? rowGap : colGap;
  if (!display.includes('flex') || gap === '' || /^(0[a-z%]*|normal)$/.test(gap)) return [];
  return [{ prop: column ? 'margin-bottom' : 'margin-right', value: gap }];
}
