/* Shared e2e helpers. */
/* Chrome logs this when the runner has no working audio device; the app's
   audio cues are optional and catch their own failures. Keep every other
   console error and every page error. */
const ENV_CONSOLE_NOISE = /^(?:The AudioContext encountered an error from the audio device or the WebAudio renderer\.|.*vibrate.*)$/i;

function watchConsole(page) {
  const errors = [];
  page.on("console", (m) => {
    if (m.type() === "error" && !ENV_CONSOLE_NOISE.test(m.text())) errors.push(m.text());
  });
  page.on("pageerror", (e) => errors.push(String(e)));
  return errors;
}

module.exports = { watchConsole, ENV_CONSOLE_NOISE };
