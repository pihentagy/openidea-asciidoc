# AsciiDoc Preview for OpenIDEA

A live preview for `.adoc` and `.asciidoc` files in [OpenIDEA](https://github.com/l0ng-ai/openidea), in the spirit
of the [AsciiDoc plugin for IntelliJ](https://github.com/asciidoctor/asciidoctor-intellij-plugin).

- **Live preview** beside the text editor (Editor / Editor and Preview / Preview switch), rendered with
  [Asciidoctor.js](https://github.com/asciidoctor/asciidoctor.js) as you type, in the IDE's light or dark theme.
  Asciidoctor's warnings show at the top of the preview with their line.
- **Scroll sync** both ways between the text and the preview.
- **Ctrl+click** (⌘+click on macOS) in the preview puts the caret on the clicked word in the source: in a table
  on the cell's line, elsewhere on the word itself. Rendered text that differs from the source (attribute
  references, replacements such as `(C)`) falls back to the block's first line.
- **Structure**: the sections in the Structure tool window and the breadcrumbs.

AsciiDoc syntax highlighting is OpenIDEA's own.

## Capabilities

| Capability    | Why                                                                                       |
| ------------- | ----------------------------------------------------------------------------------------- |
| `editor.read` | A blank 40 px panel at the editor's edge reads the text editor's scroll and scrolls it.   |
| `project.read`| Ctrl+click opens the file at a line and column (the caret move).                          |

No network, no processes. The preview page runs in OpenIDEA's sandboxed frame and only sees the document.

## Limitations

- `include::` directives are ignored (secure mode) and images from the project are not shown: the preview page
  can load only its own files.
- Scroll sync needs a blank 40 px strip at the right edge of AsciiDoc editors: an editor panel is the only frame
  OpenIDEA lets see the text editor's scroll, and 40 px is its narrowest width.
- Two open files with the same name scroll together.

## Building

```sh
npm ci --ignore-scripts && npm run build    # web/asciidoctor.js, pinned in package-lock.json
cargo test && npm test
cargo build --release --target wasm32-wasip2
mkdir -p dist && cp target/wasm32-wasip2/release/openidea_plugin_asciidoc.wasm dist/plugin.wasm
openidea-plugin check .
```

Then Settings › Plugins › *Install Plugin from Disk…* and pick this folder.

The code (`src/lib.rs`) relays messages between the preview page (`web/main.js`) and the scroll-sync panel
(`web/scroll-sync.js`), moves the caret, and lists the sections. `web/asciidoctor.js` is Asciidoctor.js's
browser build, copied unchanged from the npm package; see [NOTICE.md](NOTICE.md).

## License

MIT, see [LICENSE](LICENSE).
