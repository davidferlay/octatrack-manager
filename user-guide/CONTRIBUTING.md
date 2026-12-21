# User Guide — Contributing Guidelines

## Useful Commands

All commands run from the `user-guide/` directory:

| Command | Description |
|---------|-------------|
| `npm start` | Start local dev server with hot reload |
| `npm run build` | Production build (validates all links, images) |
| `npm run serve` | Serve the production build locally |
| `npm run optimize-images` | Optimize screenshot file sizes with sharp |
| `npm run generate-pdf` | Generate PDF from docs (uses Puppeteer) |
| `npm run clear` | Clear Docusaurus cache (useful after config changes) |

## Image Sizing in Documentation

### Full-app screenshots (2724px native @2x)

Full-app screenshots are taken of the app window at 1362x854 points, which a Retina display captures as 2724x1708 px. They display at 100% container width via standard markdown syntax. No special sizing needed:

```md
![Alt text](/img/screenshots/full-app-screenshot.png)
```

### Cropped / partial screenshots

Cropped screenshots must be explicitly sized so their UI elements appear at the **same visual scale** as in full-app screenshots.

**Formula:** `width = native_px / 2724 * 100%`, then multiply by **1.6** to keep them readable (capped at 100%).

For example, a 1070px-wide crop: `1070 / 2724 * 100 * 1.6 ≈ 63%`

Use `<img>` with `require()` and percentage-based `style`. Center with `display: block` + `margin: 0 auto`:

```jsx
<img
  src={require('@site/static/img/screenshots/cropped-screenshot.png').default}
  alt="Description"
  style={{width: '63%', display: 'block', margin: '0 auto'}}
/>
```

**Reference table (native px → display %):**

| Native width | Display % | Examples |
|-------------|-----------|---------|
| ~300px      | 18%       | hide-empty toggle, search bar, column selector button |
| ~650–700px  | 38–41%    | hover tooltips, file browser |
| ~800px      | 47%       | slot selectors (side-by-side, no centering) |
| ~850px      | 50%       | column filter popups, save/reload buttons |
| ~950–1000px | 56–59%    | confirmation modals, slot menus, warning dialogs |
| ~1050–1080px| 62–63%    | Audio Pool card |
| ~1150–1190px| 68–70%    | copy buttons |

### Inline icon-sized screenshots

For tiny UI element captures (buttons, badges, version numbers) displayed inline with text, constrain by **height** (not width) and use `verticalAlign: 'middle'`:

```jsx
<img
  src={require('@site/static/img/screenshots/button.png').default}
  alt="Button"
  style={{height: '44px', verticalAlign: 'middle'}}
/>
```

Use `34px` height for thinner/shorter elements (status badges, version numbers).  
Use `44px` height for standard button captures.

### Important notes

- **Always use `require('@site/static/...')`** — bare paths like `/img/...` break in dev server due to `baseUrl: '/octatrack-manager/'`.
- Standard markdown `![alt](path)` automatically handles `baseUrl`; raw `<img src="...">` does not.
- Markdown `![alt](path)` always renders at 100% width, so use it only for full-app screenshots and for crops whose formula width reaches 100% (about 1700px native or wider). A narrower crop written with markdown syntax is shown enlarged; use the `<img>` form with the formula width instead.
- The space below a standalone `<img>` (or a `<div>` of side-by-side images) comes from a rule in `src/css/custom.css`: MDX does not wrap such an image in a `<p>`, and the inline `margin: 0 auto` would otherwise leave no gap before the next paragraph, list or admonition. Keep `margin: '0 auto'` in the inline style; do not add `<br />` or extra blank lines.
- **Side-by-side images** (e.g., One/Range mode): use the formula width without centering so they sit next to each other. If the widths of one row add up to more than about 95%, scale them down together so the row stays on one line.
- Run `npm run build` to verify all images resolve correctly after changes.
