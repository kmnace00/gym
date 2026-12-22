const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("node:events");
const { watchConsole } = require("../e2e/helpers");

test("watchConsole ignores only Chrome's environment AudioContext and blocked-vibrate messages", () => {
  const page = new EventEmitter();
  const errors = watchConsole(page);
  const consoleError = (text) => ({ type: () => "error", text: () => text });

  page.emit("console", consoleError("The AudioContext encountered an error from the audio device or the WebAudio renderer."));
  page.emit("console", consoleError("Blocked call to navigator.vibrate because user hasn't tapped on the frame or any embedded frame yet: https://www.chromestatus.com/feature/5644273861001216."));
  page.emit("console", consoleError("Uncaught TypeError: boom"));
  page.emit("console", consoleError("AudioContext was not allowed to start."));
  page.emit("console", consoleError("Uncaught TypeError: navigator.vibrate is not a function"));
  page.emit("console", consoleError("Uncaught TypeError: Cannot read properties of undefined (reading 'vibrate')"));
  page.emit("console", { type: () => "warning", text: () => "a warning" });
  page.emit("pageerror", new Error("page broke"));

  assert.deepStrictEqual(errors, [
    "Uncaught TypeError: boom",
    "AudioContext was not allowed to start.",
    "Uncaught TypeError: navigator.vibrate is not a function",
    "Uncaught TypeError: Cannot read properties of undefined (reading 'vibrate')",
    "Error: page broke"
  ]);
});

test("watchConsole appends to a shared errors array across pages", () => {
  const shared = [];
  const first = new EventEmitter();
  const second = new EventEmitter();
  assert.strictEqual(watchConsole(first, shared), shared);
  watchConsole(second, shared);

  first.emit("console", { type: () => "error", text: () => "first page error" });
  second.emit("console", { type: () => "error", text: () => "The AudioContext encountered an error from the audio device or the WebAudio renderer." });
  second.emit("pageerror", new Error("second page broke"));

  assert.deepStrictEqual(shared, ["first page error", "Error: second page broke"]);
});
