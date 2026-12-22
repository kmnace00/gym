/* B3-33: the deploy tag lives in exactly one place. index.html loads this file
   and sw.js importScripts() it, so the cache is keyed on the same tag. Bump
   GYM_VERSION when an asset changes; tools/check-sw-cache.js keeps the
   CACHE-HASH in sw.js honest.                                            */
var GYM_VERSION = "gym-v429";

if (typeof module === "object" && module.exports) module.exports = { GYM_VERSION: GYM_VERSION };
