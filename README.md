# slidev-check

[![npm version](https://img.shields.io/npm/v/slidev-check.svg)](https://www.npmjs.com/package/slidev-check)
[![license](https://img.shields.io/npm/l/slidev-check.svg)](https://www.npmjs.com/package/slidev-check)
[![Test](https://github.com/WillBooster/slidev-check/actions/workflows/test.yml/badge.svg)](https://github.com/WillBooster/slidev-check/actions/workflows/test.yml)
[![semantic-release](https://img.shields.io/badge/%20%20%F0%9F%93%A6%F0%9F%9A%80-semantic--release-e10079.svg)](https://github.com/semantic-release/semantic-release)
[![wbfy](https://img.shields.io/badge/wbfy-22.16.1-1e90ff.svg)](https://github.com/WillBooster/shared/tree/main/packages/wbfy)

![slidev-check](docs/hero.svg)

Audits the _rendered_ output of a [Slidev](https://sli.dev) deck and reports layout and content guideline problems, linter-style.

It is not a static analyzer: the deck is rendered by Slidev's own dev server (the same code path as `slidev export`) inside headless Chromium, and rules inspect the resulting DOM and geometry.

## Usage

![Example output of slidev-check](docs/usage.svg)

```sh
bun add -d slidev-check                      # @slidev/cli and playwright-chromium are peer dependencies
bunx playwright-chromium install chromium    # once, if Chromium is not installed yet
bunx slidev-check slides.md
```

The deck is rendered with the `@slidev/cli` and theme installed in _your_ project, so the checked output matches what `slidev` itself shows.

Nothing is printed when no rule is violated. Otherwise each violation is reported with its location, cause, and a `help:` suggestion, and the exit code is `1` if any errors are found. Warnings alone keep exit code `0` unless they exceed `--max-warnings <n>`, so `--max-warnings 0` makes every warning fail the check:

```
3: error no-overflow: Element `<div.absolute>wide` overflows the slide by 220px at the right. help: Consider splitting the content into multiple slides.

Found 0 warnings and 1 error.
Finished in 3521ms with 11 rules.
```

A wrong command line gives exit code `2`.

Options: `--theme <name>`, `--wait <ms>`, `--timeout <ms>`, `--max-warnings <n>`, `--json`, `--fix`.

`--fix` rewrites the slide files with the fixes that rules attach to their findings and reports what remains (with `--json`, as `{ "fixed": N, "violations": [...] }`). Currently `optimal-zoom` provides fixes: for an element with an inline `zoom` style (typically a `<div style="zoom: 0.8">` around the whole slide body), it finds the largest zoom at which the content still keeps a margin (one text line by default) above the slide bottom (or above an absolutely positioned element below the content, such as a box pinned to the slide bottom, which does not count as content) and within the slide width, warns when the declared zoom is smaller (the content could be larger) or larger (the content is too tight, sticks out, or overflows; a zoom above 1 that still keeps the margin is left alone), and `--fix` replaces the declared value with the optimal one. Several wrappers on one slide are optimized in document order, so their fixes are consistent with each other. A slide without a wrapper whose content is too tight at zoom 1 is reported with the wrapper to add. On Slidev 52.10 or later, a slide that sets `zoom` in its frontmatter as a number (and has no wrapper) is measured by changing that zoom on the whole slide, heading included (content the layout keeps at its bottom edge, such as a bottom slot or footer, bounds the space instead of counting as content), so it is reported with the frontmatter value to set when the current one does not keep the margin or a larger one still does. A slide that holds an element excluded with `data-slidev-check-ignore` (in its layout or a slide layer), which the zoom also scales but the rule does not measure, is analyzed as a slide without a zoom. `--fix` does not rewrite frontmatter.

Add `data-slidev-check-ignore` to an element to exclude it (and its descendants) from all rules.

A deck sets a rule's severity or options under `slidevCheck` in its headmatter, keyed by rule id. A bare severity keeps the rule's default options; a `[severity, options]` pair merges the options over them. Each deck can thus use the limits that fit its kind (e.g., a lecture or a progress report):

```yaml
---
slidevCheck:
  max-body-characters: [warn, { max: 400 }]
  max-table-rows: off
---
```

A setting passed to `check()` (`settings`) replaces the headmatter's setting of the same rule. A rule id that no rule has is an error, unless the deck is excluded as described below.

`slidevCheck: off` excludes the whole deck: the deck is not rendered, its theme and addons are not resolved, the frontmatter of its other slides is not interpreted, no rule runs (including the theme's rules and those passed to `check()`), rule ids and settings are not validated, and the check succeeds without a violation:

```yaml
---
slidevCheck: off
---
```

A slide ignores the findings of a rule on it under `slidevCheckIgnore` in its frontmatter, mapping the rule id to the reason, which is required. Only rules marked `suppressible` can be ignored: those whose false positives no change to the rule can rule out, such as rules judged by a language model. A false positive of any other rule is a bug of the rule. An entry that ignores no finding is not reported, because the findings of such a rule vary between runs: a run without the finding does not show that the entry is stale. Review the entry whenever the slide changes:

```yaml
---
slidevCheckIgnore:
  example/title-form: The title is a product name, not an adjective.
---
```

## Custom rules

Rules come from three sources, run in this order:

1. The built-in rules (`allRules`).
2. The rules of the deck's theme. When the theme package has a `./slidev-check` entry in its `package.json` `exports`, slidev-check imports it and runs its default export. A deck using the theme needs no configuration.
3. `rules` of the `check` API.

```json
{
  "name": "slidev-theme-example",
  "exports": { "./slidev-check": "./slidevCheck.ts" }
}
```

A rule (`Rule` from `slidev-check`) has:

- `id`: unique across all three sources.
- `description`.
- `defaultSetting`: a severity (`'error'`, `'warn'`, or `'off'`), or `[severity, options]`. The rule receives the options as `context.options`.
- `suppressible` (optional): whether slides can ignore its findings with `slidevCheckIgnore`.
- `check(context)`: called once with the page, the canvas size, the options, and every visible slide (`slides`: location, markdown source, and the CSS selector of its container). It returns findings, each naming its `slide`, with `message`, `help`, and an optional `fix`.

`perSlide(fn)` builds `check` from a function that checks one slide at a time and returns findings without `slide`. The built-in rules use it. Its slides are checked one after another; implement `check` directly to compare slides or to run slow per-slide work concurrently.

Inside `page.evaluate`, `globalThis.slidevCheck` provides the helpers the built-in rules use (`BrowserHelpers`). They exclude ignored and hidden content the same way for every rule:

- `isChecked(element)` is false for hidden elements and for elements inside `[data-slidev-check-ignore]`. It does not look at descendants.
- `checkedText(element)` returns the text of the element's descendants that pass `isChecked`.

slidev-check cannot filter what a rule reads from the page. A rule must pass every element it inspects through `isChecked` and read text with `checkedText`.

```ts
import { perSlide, type Rule, type SlideFinding } from 'slidev-check';

const noTodo: Rule = {
  id: 'example/no-todo',
  description: 'Slides must not contain TODO.',
  defaultSetting: 'warn',
  check: perSlide(({ page, containerSelector }) => page.evaluate(findTodos, containerSelector)),
};

function findTodos(containerSelector: string): SlideFinding[] {
  const { checkedText, describe, isChecked } = globalThis.slidevCheck;
  return [...document.querySelectorAll(`${containerSelector} .slidev-layout p`)]
    .filter((p) => isChecked(p) && checkedText(p).includes('TODO'))
    .map((p) => ({ message: `\`${describe(p)}\` contains TODO.`, help: 'Consider resolving it.' }));
}

export default [noTodo] satisfies Rule[];
```

`settings` of the `check` API overrides settings by `id`. A bare severity keeps the rule's default options; a `[severity, options]` pair merges the options over them. For a deck that is not excluded with `slidevCheck: off`, a duplicate `id`, or a setting for an unknown `id`, fails the check before the deck is rendered.

## Content guidelines

The following rules run by default as warnings, based on the [slide guidelines](https://github.com/WillBooster/agentic-workflows/pull/665):

| Rule                  | Limit                                       |
| --------------------- | ------------------------------------------- |
| `max-body-characters` | 350 non-whitespace characters per slide     |
| `max-list-depth`      | 2 nested list levels                        |
| `max-table-rows`      | 8 visible rows per table, including headers |
| `min-list-items`      | 2 visible items per list                    |
| `min-font-scale`      | 0.6× the theme's default text size          |
| `min-heading-scale`   | 1× the theme's default slide heading size   |

Character counts include prose, lists, inline code, and table text inside `.slidev-layout`, excluding headings, ruby annotations (`<rt>` and `<rp>`, so furigana do not add to the count), hidden content, and elements marked `data-slidev-check-ignore`. Unicode grapheme clusters count as single characters, including emoji and combining marks. Text in code blocks (`<pre>` and the code of Slidev's code blocks, including `{monaco}` ones, but not their titles) and in elements marked `data-slidev-check-code` (e.g., a theme's prompt block) is not counted by default, because such text is usually shown verbatim for readers to copy rather than read in full; `no-overflow` and `min-font-scale` still check its layout. A deck whose readers must read the code sets the `codeWeight` option of `max-body-characters` (the characters each of them counts as, 0 by default), e.g., `[warn, { codeWeight: 1 }]`. Laid-out ignored or hidden text preserves character boundaries without contributing to the count. Inline markup does not count text twice. Whitespace, formatting-only controls, and DOM separators do not add characters. Theme content outside the layout and speaker notes are not counted.

Custom layouts must mark their content root with `class="slidev-layout"`. Visibility checks respect display, visibility, opacity, and content-visibility; visible text inside boxless `display: contents` wrappers is counted. Text skipped by `content-visibility: hidden` is excluded; the same declaration on elements where it has no effect does not hide visible text. Text clipped or clamped by CSS still counts. Use `data-slidev-check-ignore` for intentionally excluded content. Text metrics inspect HTML/SVG text nodes directly present in the document. SVG resource definitions and text instantiated through `<use>` are outside the count, as are shadow-root text and direct native MathML; these require manual review. Slidev's standard KaTeX HTML rendering is counted.

`max-table-rows` identifies each over-limit table separately. Structure budgets count visible row and list-item boxes, including empty boxes and boxes whose contents are skipped by `content-visibility: hidden`. A hidden row or list item becomes countable only through measurable DOM text that passes the visibility checks; an empty visible descendant is insufficient. Graphic-only visibility overrides inside hidden structures require manual review.

`min-list-items` counts the direct visible items of each `<ul>`/`<ol>` in the layout, so a nested list with one item is reported too. Lists inside table cells are skipped because a column often keeps the same shape in every cell, and so are parts of a numbered list that Markdown split around other content (sibling `<ol>`s whose `start` continues the previous part).

`min-font-scale` and `min-heading-scale` compare the rendered size of text (its font size multiplied by every `zoom`, `scale`, and `transform` scale above it) with its size when the slide author's scaling is removed: inline `zoom`, `font-size`, `scale`, and `transform` styles (including Slidev's `<Transform :scale>`), the `zoom` frontmatter, and the slide's `<style>` blocks. Styles of the theme, Slidev, the deck's global stylesheets, and utility classes such as `text-sm` belong to the default. `min-font-scale` reports each shrunk region once, at its outermost shrunk element (typically a zoom wrapper). `min-heading-scale` checks the text of the first heading of each slide, including inline markup inside it, excluding the deck title on cover and intro layouts, so a heading shrunk to fit on one line is reported even when `max-heading-lines` no longer is. Verbatim source quotations, which the guideline allows to be shrunk further, need `data-slidev-check-ignore`.

These warnings suggest shortening or splitting content and do not provide automatic fixes. The guideline's ten-line visual budget and semantic requirements need manual review. Existing layout rules still check geometry, and `min-font-size` retains its 14 CSS pixel default rather than the guideline's 18pt.

## Development

```sh
bun run check   # type check
bun test
```

## License

Apache License &copy; WillBooster Inc.
