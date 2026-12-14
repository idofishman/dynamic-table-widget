# WWX Dynamic Table — Embed Guide

A dependency-free JS/CSS widget for embedding a fully configurable,
accessible, responsive data table in any CMS or static page. Two files, no
build step, no framework requirement — safe to drop into any page template.

```
dynamic-table.js     renderer (server and browser) + tab/tooltip behavior
dynamic-table.css    default styling, fully overridable via CSS variables
demo.html            worked example (an investment-fund comparison table),
                     server-rendered, with controls for mobile mode / RTL / width
demo.config.json     the demo table's config
scripts/prerender-demo.js  renders demo.config.json into demo.html
```

## 1. Embedding

Include the two files once per page (in `<head>` or before `</body>`):

```html
<link rel="stylesheet" href="/assets/dynamic-table/dynamic-table.css">
<script src="/assets/dynamic-table/dynamic-table.js"></script>
```

### Recommended: server-side rendering (SEO/GEO)

Render the table to HTML on the server and put that HTML in the page. The
page source then holds a real `<table>` for every category tab, which is what
search engines and AI crawlers read. Most AI crawlers (GPTBot, ClaudeBot,
PerplexityBot and others) don't run JavaScript, so a table that's only built
in the browser is invisible to them.

`dynamic-table.js` works in Node with no DOM, so the CMS's page renderer can
call it directly:

```js
const WWXDynamicTable = require("./dynamic-table.js");
const html = WWXDynamicTable.renderToString(config); // full widget markup
```

In a React server render:

```jsx
<div dangerouslySetInnerHTML={{ __html: WWXDynamicTable.renderToString(config) }} />
```

On the client, the same script finds the server-rendered markup
(`data-wwx-rendered`) and only adds behavior: tab switching and tooltips.
It doesn't re-render or replace anything. If the markup is inserted after
page load (a client-side route change, a lazy section), call
`WWXDynamicTable.enhance(element)` or `WWXDynamicTable.autoInit(container)`
once it's in the DOM.

Set `config.id` to a stable value (e.g. the CMS block id) so element ids are
the same on every render and unique on the page.

### Fallback: client-only rendering

Crawlers that don't run JavaScript will **not** see the table this way. Use
it only for previews or pages where search visibility doesn't matter:

```html
<div data-wwx-dynamic-table>
  <script type="application/json">
    { "columns": [...], "categories": [...], ... }
  </script>
</div>
```

or `WWXDynamicTable.render(element, config)`.

`demo.html` uses the server-side path: `node scripts/prerender-demo.js`
renders `demo.config.json` into it, the same way a CMS would. Edit the
config, then re-run the script.

## 2. Config schema

```ts
{
  id?: string,                                              // stable id prefix for element ids (recommended with SSR)
  heading?: { text: string, level: "h1" | "h2" | "h3" },  // optional heading
  subheading?: string,                                      // optional sub-heading (plain text)
  sourceLine?: string,                                      // optional source/date line (plain text)
  rtl?: boolean,                                             // default: inherit page direction; true/false forces dir
  lang?: string,                                             // BCP-47 tag (e.g. "he"); set when this table's language differs from the host page's
  ariaLabel?: string,                                        // accessible name for the table region when there's no `heading` to use instead
  mobileMode: "scroll" | "cards",                            // per-component mobile behavior

  columns: [
    { id: string, label: string, type: ColumnType, align?: "start" | "center" | "end",
      tooltip?: string,    // optional plain-text explanation, shown from an (i) icon next to the label
      hideLabel?: boolean } // label read by screen readers only (e.g. a button column); never leave label empty
  ],
  tooltipButtonLabel?: string,  // accessible name of the (i) button; default "מידע נוסף" for Hebrew, else "More info"

  // Use `categories` when the table has tabs. Omit it (use `rows` instead)
  // for a table with no tabs. Every category must use the SAME `columns` above.
  categories?: [
    { label: string, rows: Row[] }
  ],
  rows?: Row[],   // used only when `categories` is omitted

  disclaimer?: string,   // optional rich text below the table (b/i/u/a/br/p/ul/ol/li allowed)
  cta?: { text: string, href: string, target?: "_self" | "_blank" }  // optional CTA below the table
}
```

`Row` = `{ cells: { [columnId]: Cell } }`. A column with no entry for a given
row, or a cell with `{ "type": "empty" }`, renders as a blank cell — empty
cells are allowed and never break the layout.

### Column types

| `type`     | Cell shape                                                                 | Notes |
|------------|------------------------------------------------------------------------------|-------|
| `richtext` | `{ html }` or `{ text }`                                                     | `html` is sanitized to `b/strong/i/em/u/br/a/span/p/ul/ol/li`; `text` is escaped plain text. |
| `number`   | `{ value, prefix?, suffix?, sentiment?: "positive"\|"negative"\|"neutral" }` | `sentiment` maps to the three design-token colors — editors pick a meaning, not a raw color. |
| `link`     | `{ text, href, target? }`                                                    | Works for internal, external, file, or anchor (`#...`) URLs — it's just an `href`. |
| `email`    | `{ address, text? }`                                                         | Rendered as `mailto:`. |
| `phone`    | `{ number, text? }`                                                          | Rendered as `tel:`; non-digit characters are stripped for the `href` only, display text is untouched. |
| `button`   | `{ text, href, target?, style?: "primary"\|"secondary"\|"outline" }`        | One button per cell, styled from the same token set as the CTA button. |
| `badge`    | `{ text, tone?: "success"\|"warning"\|"danger"\|"info"\|"neutral" }`        | Colors come from design tokens, never arbitrary hex — same rationale as `number.sentiment`. |
| `empty`    | *(no fields)*                                                                | Explicit empty cell. |

### Column tooltips

Set `tooltip` on a column to add an (i) icon after its header label. The
text shows on mouse hover, on keyboard focus, and on tap (tap again or tap
elsewhere to close); Escape closes it. It is plain text and is escaped.
Accessibility (WAI-ARIA APG tooltip pattern, WCAG 2.2 AA): the icon is a
real `<button>` named "מידע נוסף: <column>" (or "More info: <column>", or
`tooltipButtonLabel`), the text is its `aria-describedby` description so
screen readers read it on focus, the target is 24x24px (SC 2.5.8), and the
bubble stays open while hovered and closes with Escape (SC 1.4.13).

In `cards` mobile mode the icon moves to each card's column label, since the
table header is hidden there. The bubble renders in the browser's popover
top layer (falling back to `position: fixed`), so no scroll container or
sticky header cell can clip or cover it, and it flips above the icon when
there's no room below. Colors: `--wwx-dt-tip-icon`, `--wwx-dt-tip-icon-hover`,
`--wwx-dt-tip-bg`, `--wwx-dt-tip-text`.

A cell may set its own `type` to override the column's declared type for that
one row (rarely needed — normally every cell in a column shares the column's
type).

## 3. Styling to match your design system

Every color, spacing value, radius, and font is a CSS custom property scoped
to `.wwx-dt`, defined at the top of `dynamic-table.css`. **Don't fork the
CSS file** — override the variables from your own stylesheet, after the
widget's stylesheet loads:

```css
.wwx-dt {
  --wwx-dt-font: "Your Brand Sans", Arial, sans-serif;
  --wwx-dt-border: #e2e2e2;
  --wwx-dt-positive: #0a7d3c;
  --wwx-dt-negative: #d32f2f;
  --wwx-dt-btn-primary-bg: #1a56db;
  /* ...etc, see the full list in dynamic-table.css */
}
```

This keeps the component's markup/behavior and your visual system decoupled,
so a future rebrand only touches CSS variables.

## 4. Responsive behavior

- **Desktop:** standard table, laid out per the page grid.
- **Mobile — `mobileMode: "scroll"`:** the table keeps its structure; the
  first column stays pinned (`position: sticky`) while the rest scrolls
  horizontally. Uses logical CSS properties (`inset-inline-start`), so it
  pins to the correct edge automatically in both RTL and LTR — no separate
  mirrored stylesheet needed.
- **Mobile — `mobileMode: "cards"`:** each row becomes a card; each cell
  shows its column's label above the value. No columns or data are ever
  hidden on mobile in either mode.

The choice is per-component (set wherever the config is authored, passed as
`mobileMode`), not automatic.

## 5. Accessibility

- Header/data association: every row's first column renders as `<th scope="row">`
  (it's the row's identifying label — a track/plan name), and every column
  header is `<th scope="col">`, so a screen reader announces both the column
  *and* row header for any data cell, not just the column. This holds in
  **both** mobile modes (in card mode the `<thead>` is visually hidden but
  stays in the DOM/accessibility tree; each cell's label instead appears as
  visible CSS-generated text inside the card, which screen readers announce,
  so the label–value relationship survives for screen reader users).
- Each `<table>` gets a visually-hidden `<caption>` (built from the heading
  text and, when tabs are present, the active category's label) so the table
  has its own accessible name independent of any surrounding landmark.
- The table only becomes an ARIA `region` landmark, with `aria-label`, when
  it actually has a name to give it (`heading.text` or `ariaLabel`) — an
  unlabeled landmark is worse for screen reader users scanning a page's
  landmark list than no landmark at all, so we skip it rather than guess.
- Category tabs implement the full WAI-ARIA Tabs pattern: `role="tablist"`/`"tab"`/`"tabpanel"`,
  roving `tabindex`, Arrow/Home/End keyboard navigation, and a focusable
  (`tabindex="0"`) panel so keyboard users can move straight into its content
  after activating a tab.
- All interactive cell types (`link`, `email`, `phone`, `button`) render as
  real, keyboard-focusable `<a>` elements with a visible focus ring.
- Sentiment/tone colors (`number`, `badge`) are never the only signal — pair
  them with clear label text (e.g. "high risk"), not color alone.

## 6. SEO and GEO

- **Real table markup in the page source** (with server-side rendering, above):
  `<table>`, `<caption>`, `<thead>`, `<th scope="col">`, `<tbody>`, and a
  `<th scope="row">` for each row's first cell. No `<canvas>`, no images, no
  div-based grid. Search engines and LLMs can extract it as a data table.
- **Every tab is in the HTML.** Each category is its own `<table>`. Inactive
  panels are `hidden`, not missing or fetched later, and switching tabs never
  changes the URL, so there's no separate page per tab.
- **Each table names itself.** Its `<caption>` is "heading – category"
  (e.g. "השוואת מסלולי השקעה בקרן השתלמות – 12 חודשים"), so a table quoted on
  its own still says what it is and which period it covers.
- **Clean cell text.** Cells contain only their value: the card-mode column
  label is drawn by CSS (`::before` from `data-label`) and isn't part of the
  cell text. Tooltip explanations sit after the table as plain text, so header
  cells contain only the column name.
- **Numbers keep their sign.** Number and phone values are wrapped in `<bdi>`,
  so "-1.2%" stays "-1.2%" inside RTL text instead of flipping to "1.2%-".
- **Headings and context** (`heading`, `subheading`, `sourceLine`) are real
  `<h2>`/`<p>` elements next to the table, which helps answer engines attribute
  the data and its date.

## 7. What the backend should store

The renderer expects a simple data model: column definitions (id/label/type/order),
row/cell data and order, per-cell type-specific settings (URL, color/sentiment/tone,
number format), category definitions (name/order/data), the per-component
mobile-mode choice, and the optional component-level fields (heading, source
line, disclaimer, CTA). No field in this widget requires any external API —
it's designed to work entirely off editor-authored data.

## 8. Out of scope (by design)

No sort/search/filter/pagination, no import/export, no API-fed data, no
validation of cell content. The widget intentionally does not implement any
of these — it's meant to stay a small, predictable rendering layer.
