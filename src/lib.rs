//! Relays between the two pages, which cannot reach each other: the scroll-sync panel (an editor panel,
//! the only frame that sees and scrolls the text editor) and the preview (the custom editor beside it).
//! The preview's Ctrl+click moves the text editor's caret to the line and column it names.
//! The sections are the document's symbols, for Structure and the breadcrumbs.

use openidea_plugin::language_features::{Document, DocumentSymbol, LanguageFeatures};
use openidea_plugin::views::{View, ViewEvent, Viewport, Views};
use openidea_plugin::{Error, Invocation, Plugin, Position, Range, host, register_plugin};
use serde_json::{Value, json};

pub const PREVIEW: &str = "preview";
pub const SCROLL_SYNC: &str = "scroll-sync";

#[derive(Default)]
pub struct AsciiDoc;

impl Plugin for AsciiDoc {
    fn run_command(&mut self, id: &str, _ctx: &Invocation, _arg: Option<&str>) -> Result<Option<String>, Error> {
        Err(Error::NotFound(format!("command {id}")))
    }
}

impl Views for AsciiDoc {
    fn render(&mut self, view: &str, _viewport: Option<Viewport>, _ctx: &Invocation) -> Result<View, Error> {
        Err(Error::NotFound(view.into()))
    }

    fn handle(&mut self, view: &str, event: ViewEvent, ctx: &Invocation) -> Result<(), Error> {
        let ViewEvent::Message(message) = event else { return Ok(()) };
        let Ok(msg) = serde_json::from_str::<Value>(&message) else { return Ok(()) };
        let line = msg.get("line").and_then(Value::as_f64).unwrap_or(0.0).max(0.0);
        match (view, msg.get("op").and_then(Value::as_str)) {
            // The panel names its file itself.
            (SCROLL_SYNC, Some("scroll")) => host::post_view_message(PREVIEW, &message),
            (PREVIEW, Some(op @ ("scroll" | "goto"))) => {
                let editor = ctx.editor().ok_or_else(|| Error::Invalid("the preview needs its document".into()))?;
                let path = editor.path();
                if op == "goto" {
                    let column = msg.get("column").and_then(Value::as_u64).unwrap_or(0);
                    host::open_location(&path, line as u32, column as u32)
                } else {
                    host::post_view_message(SCROLL_SYNC, &json!({ "op": "scroll", "path": path, "line": line }).to_string())
                }
            }
            _ => Ok(()),
        }
    }
}

impl LanguageFeatures for AsciiDoc {
    fn document_symbols(&mut self, doc: &Document) -> Vec<DocumentSymbol> {
        sections(&doc.text)
    }
}

register_plugin!(AsciiDoc, views, language_features);

struct Heading<'a> {
    line: u32,
    level: usize,
    title: &'a str,
}

/// `----`, `....`, `====` and the like (four or more of one delimiter character), or a fenced block.
fn is_delimiter(line: &str) -> bool {
    let mut chars = line.chars();
    let Some(first) = chars.next() else { return false };
    line == "```" || (line.len() >= 4 && "-.+/_*=".contains(first) && chars.all(|c| c == first))
}

/// `== Title` or `## Title`: the level (1 = document title) and the title.
fn heading(line: &str) -> Option<(usize, &str)> {
    let marker = line.chars().next().filter(|c| *c == '=' || *c == '#')?;
    let level = line.chars().take_while(|c| *c == marker).count();
    let rest = &line[level..];
    let title = rest.trim();
    (level <= 6 && rest.starts_with([' ', '\t']) && !title.is_empty()).then_some((level, title))
}

fn headings(text: &str) -> Vec<Heading<'_>> {
    let mut found = Vec::new();
    let mut block: Option<&str> = None;
    for (n, raw) in text.lines().enumerate() {
        let line = raw.trim_end();
        if let Some(open) = block {
            if line == open {
                block = None;
            }
        } else if is_delimiter(line) {
            block = Some(line);
        } else if let Some((level, title)) = heading(line) {
            found.push(Heading { line: n as u32, level, title });
        }
    }
    found
}

/// Each section from its title to the line before the next title of the same or a higher level,
/// nested under the nearest higher one before it.
pub fn sections(text: &str) -> Vec<DocumentSymbol> {
    let lines: Vec<&str> = text.lines().collect();
    let line_end = |n: u32| Position::new(n, lines.get(n as usize).map_or(0, |l| l.encode_utf16().count() as u32));
    let found = headings(text);
    found
        .iter()
        .enumerate()
        .map(|(i, h)| {
            let end = found[i + 1..]
                .iter()
                .find(|next| next.level <= h.level)
                .map_or(lines.len().saturating_sub(1) as u32, |next| next.line - 1);
            let parent = found[..i].iter().rposition(|p| p.level < h.level).map(|p| p as u32);
            DocumentSymbol {
                name: h.title.to_owned(),
                detail: String::new(),
                kind: "module".into(),
                range: Range::new(Position::new(h.line, 0), line_end(end)),
                selection_range: Range::new(Position::new(h.line, 0), line_end(h.line)),
                parent,
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use openidea_plugin::mock::MockHost;

    fn send(view: &str, msg: &str, host: &MockHost) {
        AsciiDoc.handle(view, ViewEvent::Message(msg.into()), &host.invocation()).unwrap();
    }

    #[test]
    fn relays_scrolls_and_moves_the_caret() {
        let host = MockHost::install().with_capabilities(&["editor.read", "project.read"]);
        host.open_editor("/project/a.adoc", "asciidoc", "= A\n\ntext\n", &[(0, 0, 0, 0)]);

        let from_panel = r#"{"op":"scroll","path":"/project/a.adoc","line":2.5}"#;
        send(SCROLL_SYNC, from_panel, &host);
        send(PREVIEW, r#"{"op":"scroll","line":1.5}"#, &host);
        send(PREVIEW, r#"{"op":"goto","line":2,"column":7}"#, &host);
        send(PREVIEW, "garbage", &host);

        let posted = host.view_messages();
        assert_eq!(posted[0], (PREVIEW.into(), from_panel.into()));
        assert_eq!(posted[1].0, SCROLL_SYNC);
        let relayed: Value = serde_json::from_str(&posted[1].1).unwrap();
        assert_eq!((relayed["path"].as_str(), relayed["line"].as_f64()), (Some("/project/a.adoc"), Some(1.5)));
        assert_eq!(posted.len(), 2);
        assert_eq!(host.opened_locations(), vec![("/project/a.adoc".into(), 2, 7)]);
    }

    #[test]
    fn sections_nest_and_skip_delimited_blocks() {
        let text = "= Doc\n\n== A\ntext\n------\n== not a title\n------\n=== A.1\n## B\n====\nx\n";
        let s = sections(text);
        let names: Vec<_> = s.iter().map(|d| (d.name.as_str(), d.parent)).collect();
        assert_eq!(names, vec![("Doc", None), ("A", Some(0)), ("A.1", Some(1)), ("B", Some(0))]);
        // A ends on the line before B; A.1 with it; the title spans the document.
        assert_eq!((s[1].range.start.line, s[1].range.end.line), (2, 7));
        assert_eq!(s[2].range.end.line, 7);
        assert_eq!(s[0].range.end, Position::new(10, 1));
        assert_eq!(s[1].selection_range.end, Position::new(2, 4));
        assert!(sections("==no space\n=\n").is_empty());
    }
}
