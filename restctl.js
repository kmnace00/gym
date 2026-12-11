/* ── rest controller: orchestration between the pure clock and the DOM ──────
   Owns the rest *controller* state (the Machine state plus the small context
   the timer surface needs) and turns every user action into a plain effect
   list. It never touches the DOM, never starts an interval and never reads a
   global — the shell (app.js) applies effects and renders the returned view
   model, so this file is frozen-clock testable in Node.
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

  /* One silent heads-up per rest this many s before GO (15 s since v384; push latency ate ~5 s of 10). */
  var PRE_NOTIFY_SEC = 15;

  /**
   * @typedef {{phase: string, secs: number, progress: number, label: string,
   *            msg: string, nextText: string, skipLabel: string,
   *            showPrep: boolean, prepIdx: number, prepName: string,
   *            prepLoad: string, prepReps: string, elapsedSec: number | null}} RestView
   * @typedef {{type: string, [key: string]: any}} RestEffect
   * @typedef {{state: {phase: string, pending: boolean},
   *            view: RestView, effects: RestEffect[], focusLift?: boolean}} RestOut
   * @typedef {{Machine: any, Rest: any, now: () => number, cur: () => string,
   *            idx: () => number, dayLen: () => number, done: () => number,
   *            sets: () => number, exRest: () => number, editSet: () => number,
   *            firstOpen: (from: number) => number,
    *            elapsed?: () => number,
   *            prep: (tIdx: number) => {name: string, load: string, reps: string}}} RestDeps
   */

  /**
   * Build a rest controller bound to the shell's data accessors.
   * @param {RestDeps} deps
   */
  function createRestController(deps) {
    var Machine = deps.Machine, Rest = deps.Rest;

    var rest = Machine.idle();
    /* Orchestration context. Every field mirrors what the old app.js object
       held, minus the interval/arm timer handles, which are shell concerns.
       The rest's own label lives in `startLabel`: +15 at GO restarts the rest
       with it, so the lift line survives the 15 s instead of going blank.    */
    var ctx = {
      pending: false, pIdx: -1, pDay: "",
      note: "", nextText: "", msg: "", goAtMs: 0, finishUntil: 0, frozen: false,
      preNotified: false,
      startLabel: "", idleLabel: "", idleMsg: "", hint: ""
    };

    /** 0 when idle, the full fraction at GO. */
    function view() {
      var now = deps.now(), phase = rest.phase;
      var armed = Rest.finishArmed(now, ctx.finishUntil);
      var label = "", msg = "", nextText = "", skipLabel = "End rest";
      if (phase === "go") {
        var adv = Rest.canAdvance(ctx.pending, deps.cur(), ctx.pDay, deps.idx(), ctx.pIdx, deps.done() >= deps.sets());
        var nx = adv ? Rest.nextLift(deps.idx(), deps.dayLen(), deps.firstOpen(deps.idx() + 1), deps.firstOpen(0)) : -1;
        var atEnd = adv && nx < 0;
        label = "GO";
        msg = Rest.goLabel(adv, atEnd);
        nextText = ctx.nextText.replace("Up next —", "Up now —");
        skipLabel = armed
          ? "Tap again to finish"
          : Rest.advanceLabel(adv, atEnd);
      } else if (phase === "paused") {
        label = ctx.startLabel;
        msg = "Paused — tap Resume to continue.";
        nextText = ctx.nextText;
        skipLabel = armed ? "Tap again to finish" : "End rest";
      } else if (phase === "active") {
        label = ctx.startLabel;
        msg = ctx.msg;
        nextText = ctx.nextText;
        skipLabel = armed ? "Tap again to finish" : "End rest";
      } else {
        label = ctx.idleLabel;
        msg = ctx.idleMsg;
      }
      /* B5-02: the prep target is this lift while its sets are open, the
         next lift the day offers once this one is done, or nothing. */
      var tIdx = deps.idx();
      var nextIdx = Rest.nextLift(tIdx, deps.dayLen(), deps.firstOpen(tIdx + 1), deps.firstOpen(0));
      var prepIdx = Rest.prepTarget(phase, deps.editSet(), deps.done(), deps.sets(), tIdx, nextIdx);
      var prep = prepIdx >= 0 ? deps.prep(prepIdx) : null;
      return {
        phase: phase,
        ticking: phase === "active" && !ctx.frozen,
        secs: Machine.remaining(rest, now),
        progress: Machine.progress(rest, now),
        label: label, msg: msg, nextText: nextText, skipLabel: skipLabel,
        showPrep: prepIdx >= 0, prepIdx: prepIdx,
        prepName: prep ? prep.name : "",
        prepLoad: prep ? prep.load : "",
        prepReps: prep ? prep.reps : "",
        /* session elapsed seconds, when the host supplies the getter (B3-16) */
        elapsedSec: typeof deps.elapsed === "function" ? Math.max(0, Math.round(deps.elapsed())) : null
      };
    }

    /** @param {RestEffect[]} effects @returns {RestOut} */
    function out(effects, focusLift = false) {
      return { state: { phase: rest.phase, pending: ctx.pending }, view: view(), effects: effects, focusLift: !!focusLift };
    }

    /** Back to idle, clearing exactly what the old timerIdle cleared. */
    function toIdle(label, msg) {
      rest = Machine.idle();
      ctx.pending = false; ctx.pIdx = -1; ctx.pDay = "";
      ctx.finishUntil = 0; ctx.frozen = false; ctx.preNotified = false;
      ctx.idleLabel = label || ""; ctx.idleMsg = msg || "";
    }

    function go(nowMs) {
      ctx.goAtMs = nowMs;
      ctx.finishUntil = 0;
      ctx.frozen = false;
      /* current finishRest order: vibrate, beep, notification. The cancel
         kills the Worker's scheduled push: it fires 4 s after this moment,
         so a live page's cancel always wins — a suspended page can't emit
         it, and gets the banner instead (P2, worker/README.md).         */
      return out([{ type: "vibrate", ms: 200 }, { type: "beep" }, { type: "notify" }, { type: "pushCancel" }]);
    }

    /** Away pushes ride a Worker (P2): the shell POSTs this schedule. The
        GO time is the machine's own endMs; prepAt mirrors the 15 s heads-up
        and is omitted when the rest is too short to have one.            */
    function pushSchedule() {
      var goAt = rest.endMs;
      return {
        type: "pushSchedule", goAt: goAt,
        prepAt: goAt - deps.now() > PRE_NOTIFY_SEC * 1000 ? goAt - PRE_NOTIFY_SEC * 1000 : 0
      };
    }

    function start(sec, label, lastSet, note, nextText, hint) {
      rest = Machine.start(sec, deps.now());
      ctx.pending = !!lastSet;
      if (ctx.pending) { ctx.pIdx = deps.idx(); ctx.pDay = deps.cur(); }
      ctx.startLabel = label;
      ctx.note = note || ""; ctx.nextText = nextText || "";
      ctx.hint = hint || "";
      ctx.finishUntil = 0; ctx.frozen = false; ctx.preNotified = false;
      ctx.msg = Rest.restMsg(note, sec, deps.exRest(), ctx.hint);
      return out([{ type: "closeDetails" }, { type: "blurIfOutside" }].concat(sec > 0 ? [pushSchedule()] : []));
    }

    function setNextText(t) { ctx.nextText = t || ""; }

    function idle(label, msg) {
      toIdle(label, msg);
      /* end-rest, reset-day, finish-from-summary — the push dies with the rest */
      return out([{ type: "pushCancel" }]);
    }

    function tick(nowMs) {
      if (rest.phase !== "active") return out([]);
      rest = Machine.tick(rest, nowMs);
      if (rest.phase === "go") return go(nowMs);
      if (ctx.preNotified || Machine.remaining(rest, nowMs) > PRE_NOTIFY_SEC) return out([]);
      ctx.preNotified = true; // one banner per rest — the 200 ms ticks must not repeat it
      return out([{ type: "notifyPrep" }]);
    }

    function pause() {
      if (rest.phase !== "active") return out([]);
      rest = Machine.pause(rest, deps.now());
      ctx.frozen = false;
      ctx.finishUntil = 0; // an armed finish dies with the pause
      /* paused has no GO moment — the push dies until resume() re-arms it */
      return out([{ type: "pushCancel" }]);
    }

    function resume() {
      if (rest.phase !== "paused") return out([]);
      rest = Machine.resume(rest, deps.now());
      ctx.frozen = false;
      return out([pushSchedule()]);
    }

    function extend15() {
      if (rest.phase === "idle") return out([]);
      if (rest.phase === "go") return start(15, ctx.startLabel, ctx.pending, ctx.note, ctx.nextText, ctx.hint);
      ctx.frozen = false;
      ctx.finishUntil = 0; // +15 means more rest, so an armed finish is cancelled
      rest = Machine.extend(rest, 15);
      /* a paused extend has no running clock to schedule against */
      return out(rest.phase === "active" ? [pushSchedule()] : []);
    }

    function skip(fromTimerBar) {
      /* the whole timer surface is the advance button at GO, but not for the
         same tap that just finished the rest */
      if (fromTimerBar && deps.now() - ctx.goAtMs < 400) return out([]);
      var isGo = rest.phase === "go";
      var adv = Rest.canAdvance(ctx.pending, deps.cur(), ctx.pDay, deps.idx(), ctx.pIdx, deps.done() >= deps.sets());
      if (adv) {
        var nx = Rest.nextLift(deps.idx(), deps.dayLen(), deps.firstOpen(deps.idx() + 1), deps.firstOpen(0));
        if (nx >= 0) {
          ctx.pending = false;
          toIdle("", "Next lift — go.");
          return out([{ type: "pushCancel" }, { type: "advanceTo", idx: nx }, { type: "commit" }, { type: "render" }], true);
        }
        /* last lift done — require a second tap so a stray tap can't end the session */
        if (!Rest.finishArmed(deps.now(), ctx.finishUntil)) {
          ctx.finishUntil = Rest.armFinish(deps.now());
          if (rest.phase !== "go") ctx.frozen = true;
          return out([{ type: "scheduleFinishReset", ms: 2600 }]);
        }
        toIdle("", "Workout complete — nice work.");
        return out([{ type: "pushCancel" }, { type: "finishWorkout" }]);
      }
      toIdle("", isGo ? "Next set — go." : "Skipped — next set, go.");
      return out([{ type: "pushCancel" }], true);
    }

    /** The 2,600 ms two-tap window expired: forget the arm and thaw the clock. */
    function finishReset() {
      ctx.finishUntil = 0;
      ctx.frozen = false;
      return out([]);
    }

    /** Manual navigation cancels a pending auto-advance; callers never render. */
    function cancelPendingAdvance() {
      if (rest.phase !== Machine.IDLE) ctx.pending = false;
      ctx.finishUntil = 0; ctx.frozen = false;
      return out([]);
    }

    return {
      start: start, tick: tick, idle: idle,
      pause: pause, resume: resume, extend15: extend15, skip: skip,
      finishReset: finishReset, cancelPendingAdvance: cancelPendingAdvance,
      setNextText: setNextText, view: view
    };
  }

  return { createRestController: createRestController };
});
