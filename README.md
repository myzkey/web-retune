# WebRetune

[日本語](README.ja.md)

A Chrome extension that lets you select elements on existing websites and adjust their size, spacing, visibility, and visual order. Layout changes stay on your device.

## Try it in Chrome

```sh
bun install --frozen-lockfile
bun run build
```

1. Open `chrome://extensions` and enable Developer mode.
2. Click **Load unpacked** and select this project's **dist** folder.
3. Open a regular web page, click WebRetune, then **Edit layout**.
4. Select an element and drag anywhere along the green right border for width, the bottom border for height, or the bottom-right corner for both. You can also enter dimensions.

Use **Allow automatic restore** to restore saved changes on future visits to that host. Without this optional permission, your changes are still saved and can be reapplied by opening the editor.

## Languages

**English is the default language**, regardless of Chrome's UI language. Use the language menu in the popup or settings page to select English, 日本語, or **Browser default**. Browser default is opt-in: it follows Chrome's UI language and falls back to English for unsupported languages. Existing explicit language choices are preserved. Removing the setting resets the UI to English. The choice is saved locally and updates open WebRetune screens.

Switching languages keeps saved layouts and Undo/Redo history. Unfinished previews are canceled. WebRetune does not translate the content of websites. Chrome's own permission dialogs and extension metadata follow Chrome's UI language.

## Editing

Select a container, then drag its green border or use the numeric fields. The cursor changes over a draggable border; the central grips are optional, even when they are offscreen. Use **Select parent** and **Select child** to navigate the element hierarchy. Sizes update while dragging and are saved when you release the handle. A corner resize saves both dimensions as one Undo/Redo step. Clicking a handle without resizing saves nothing. Size constraints require approval before changes to the selected element or its ancestors are saved.

- Sidebar widths keep adjacent content aligned while you drag. YouTube uses its shared drawer/content widths; recognized fixed or absolute sidebars update the reserved space of an adjacent main region. The linked changes share one save, Undo/Redo step, and removal group.
- Adjust padding and margins using numeric fields or sliders.
- Hide an element and restore it from **Saved changes**.
- Reorder simple, non-interactive flex items using the drag handle or earlier/later buttons. Only the visual order changes; reading and Tab order stay the same.
- Choose a page, path and subpages, or entire-site scope. URL queries and fragments are excluded.
- Use Undo/Redo, Cmd/Ctrl+Z, or Cmd/Ctrl+Shift+Z. Esc cancels an active drag, clears a selection, or exits the editor.
- **Done** closes the editor and keeps saved changes active.
- Manage, pause, disable, remove, and rebind saved changes from the popup and settings page.

## Compatibility and privacy

Designed for desktop Chrome 120+ and regular http(s) pages. The initial version supports block layouts and simple horizontal, non-wrapping flex layouts. Width can also be adjusted on non-wrapping column flex items and fixed/absolute positioned elements; their height and corner controls remain unavailable. Positioned elements keep their existing anchors. Adjacent content follows when the page uses the recognized YouTube drawer structure or a semantic main region with an existing left margin beside a fixed/absolute sidebar. Other positioned layouts and overlay drawers keep their existing behavior. Grid, table cells, scaled/rotated/translated or vertical content, iframe/shadow-root internals, and canvas content are outside its supported editing scope. Identity transforms do not prevent resizing. Chrome internal pages, the Web Store, and other extensions are restricted.

Website CSS and DOM structure can prevent a change from working. Unsupported or ambiguous targets are skipped. Layout failure detection is limited to measurable constraints, scrolling, and overflow; compatibility with every website is not guaranteed.

No account, analytics, external API, or cloud storage is used. The extension saves only layout rules, URL origins and paths, minimal element locators, revisions, site settings, and your display-language preference in chrome.storage.local. It does not collect page text, form values, cookies, or credentials.

Required permissions: activeTab, scripting, and storage. Host access is optional and requested only when you enable automatic restore for a site. Chrome host access spans ports; saved layout scopes still use the exact origin.

## Development

Bun 1.4.5 or later is required. Unit tests use bun:test; browser tests use an isolated Chromium profile with the extension loaded.

```sh
bunx --bun playwright install chromium
bun run check
HEADLESS=1 bun run test:e2e
bun run demo
bun run package
```

The demo runs at http://127.0.0.1:4173/news. Release ZIPs are generated in artifacts/. Translation files are in public/_locales/. See [localization design](docs/localization.md) for adding languages. Store submission and broad compatibility testing on third-party sites have not been completed.
