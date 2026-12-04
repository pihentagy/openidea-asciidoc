// Draws nothing: an editor panel is the only frame that sees and scrolls the text editor, so this one
// reports the editor's scroll to the plugin (for the preview) and scrolls the editor when the preview is scrolled.
const ECHO_MS = 200;

function start(bridge) {
  const editor = bridge.editor;
  let path = null;
  let echoUntil = 0;

  const retarget = (info) => {
    path = info?.path ?? null;
  };
  editor.onTarget(retarget);
  void editor.get().then(retarget);

  editor.onViewport((v) => {
    if (path && Date.now() >= echoUntil) bridge.postMessage(JSON.stringify({ op: "scroll", path, line: v.firstLine }));
  });
  bridge.onMessage((raw) => {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (msg.op !== "scroll" || msg.path !== path) return;
    echoUntil = Date.now() + ECHO_MS;
    void editor.scrollTo(msg.line);
  });
}

if (window.openidea?.editor) start(window.openidea);
