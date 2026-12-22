const test = require("node:test");
const assert = require("node:assert");
const { EventEmitter } = require("node:events");
const { watchConsole } = require("../e2e/helpers");

test("watchConsole ignores only Chrome's environment AudioContext error", () => {
  const page = new EventEmitter();
  const errors = watchConsole(page);
  const consoleError = (text) => ({ type: () => "error", text: () => text });

  page.emit("console", consoleError("The AudioContext encountered an error from the audio device or the WebAudio renderer."));
  page.emit("console", consoleError("Uncaught TypeError: boom"));
  page.emit("console", consoleError("AudioContext was not allowed to start."));
  page.emit("console", { type: () => "warning", text: () => "a warning" });
  page.emit("pageerror", new Error("page broke"));

  assert.deepStrictEqual(errors, [
    "Uncaught TypeError: boom",
    "AudioContext was not allowed to start.",
    "Error: page broke"
  ]);
});
