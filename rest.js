/* ── rest orchestration helpers (pure) ──────────────────────────────────────
   The controller is restctl.js (over machine.js); the *decisions* it makes
   at GO (advance vs stay, next-lift index, two-tap finish arming) are pure
   and unit-tested here. No DOM, no timers, no globals.
   Browser global (window.Gym) + Node module (module.exports).               */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else {
    /* flat-namespace registration with a collision guard: two modules that
       export the same key must never silently clobber each other.            */
    root.Gym = root.Gym || {};
    var mod = factory(), k;
    for (k in mod) if (Object.prototype.hasOwnProperty.call(mod, k)) {
      if (Object.prototype.hasOwnProperty.call(root.Gym, k) && typeof console === "object") console.warn("[gym] duplicate export: " + k);
      root.Gym[k] = mod[k];
    }
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  /**
   * True when GO should move to the next lift: a lift was just completed and
   * the user is still looking at that same lift. Manual navigation clears
   * `pending`, so GO can never jump somewhere the user did not choose.
   * @param {boolean} pending
   * @param {string} cur
   * @param {string} pDay
   * @param {number} idx
   * @param {number} pIdx
   * @param {boolean} complete
   * @returns {boolean}
   */
  function canAdvance(pending, cur, pDay, idx, pIdx, complete) {
    return !!(pending && cur === pDay && idx === pIdx && complete);
  }

  /**
   * Index of the lift GO should open after the current one: the first open lift
   * after `idx`, else the earliest open lift anywhere (wrap), else -1 when the
   * whole day is done. `firstAny` is the same search from index 0.
   * @param {number} idx
   * @param {number} len
   * @param {number} firstOpen
   * @param {number} [firstAny]
   * @returns {number}
   */
  function nextLift(idx, len, firstOpen, firstAny) {
    if (firstOpen >= 0) return firstOpen;
    if (typeof firstAny === "number" && firstAny >= 0 && firstAny < len) return firstAny;
    return -1;
  }

  /**
   * Arm the two-tap finish guard and return the deadline.
   * @param {number} nowMs
   * @param {number} [windowMs]
   * @returns {number}
   */
  function armFinish(nowMs, windowMs) { return nowMs + (typeof windowMs === "number" ? windowMs : 2600); }

  /**
   * True while the second tap is still valid.
   * @param {number} nowMs
   * @param {number} untilMs
   * @returns {boolean}
   */
  function finishArmed(nowMs, untilMs) { return untilMs > 0 && nowMs <= untilMs; }

  /**
   * Label for the GO / advance button.
   * @param {boolean} isAdvance
   * @param {boolean} isLastLift
   * @returns {string}
   */
  function advanceLabel(isAdvance, isLastLift) {
    if (!isAdvance) return "Start next set";
    return isLastLift ? "Finish" : "Next lift";
  }

  /**
   * Rest-screen message: partials cue on flagged lifts (PR hint appended,
   * ND-1), else the hint, else the stretch cue; "+30s" prefix if lengthened.
   * @param {string} note
   * @param {number} sec
   * @param {number} baseRest
   * @param {string} [hint]
   * @returns {string}
   */
  function restMsg(note, sec, baseRest, hint) {
    /* ND-1: cue + PR append; queued-at-GO would die in resetEdit. */
    var msg = note === "partials"
      ? "Add bottom-half partials to failure — then rest." + (hint ? " " + hint : "")
      : (hint || "Stretch — set up the next set.");
    return sec > baseRest ? "+30s for 0–1 RIR · " + msg : msg;
  }

  /**
   * Copy for the GO screen: moving to the next lift, finishing the workout,
   * or just another set of the same lift.
   * @param {boolean} isAdvance
   * @param {boolean} isLastLift
   * @returns {string}
   */
  function goLabel(isAdvance, isLastLift) {
    if (!isAdvance) return "Next set — go.";
    return isLastLift ? "Workout complete — nice work." : "Lift done — next up.";
  }

  /**
   * Which exercise the rest-screen prep steppers target: this lift while its
   * sets are still open, otherwise the lift the day offers next (the B3-34
   * nextLift contract) — so the steppers stay useful during the inter-lift
   * rest. -1 hides the cluster: idle, at GO, or while a logged set is being
   * edited.
   * @param {string} phase
   * @param {number} editSet
   * @param {number} done
   * @param {number} sets
   * @param {number} idx
   * @param {number} nextIdx
   * @returns {number}
   */
  function prepTarget(phase, editSet, done, sets, idx, nextIdx) {
    if (phase === "idle" || phase === "go" || editSet >= 0) return -1;
    if (done < sets) return idx;
    return (typeof nextIdx === "number" && nextIdx >= 0) ? nextIdx : -1;
  }

  return {
    canAdvance: canAdvance, nextLift: nextLift,
    armFinish: armFinish, finishArmed: finishArmed, advanceLabel: advanceLabel,
    restMsg: restMsg, goLabel: goLabel, prepTarget: prepTarget
  };
});
