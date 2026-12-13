/**
 * The Studio bridge script (Wave 3 `04` §1).
 *
 * The upstream Studio reads `globalThis.openfilmHost` when its own modules load
 * (`packages/openfilm/studio/ui/src/lib/host.ts`). That is a hard ordering constraint:
 * the host has to exist *before* the Studio's deferred module scripts run, so the bridge
 * is a **classic** script placed at the end of the body — it runs while the document is
 * still being parsed, and the module scripts run after it.
 *
 * A module script would be too late, and the failure would be silent: the Studio would
 * simply have no host, and the page would look like an ordinary editor with no panel.
 *
 * The script is served by the Gateway from the Host's own process, so it carries no
 * secret: the panel reaches the Host through the Gateway's session cookie and the
 * Gateway's service surface, never through a Narralens Host bearer.
 */
export const STUDIO_HOST_BRIDGE_SCRIPT = `/* The Narralens panel's bridge into the pinned OpenFilm Studio. */
(function () {
  "use strict";
  /* The target project id is read *now*, before the Studio's own modules run: the Studio
     rewrites the address when it routes to a project, and it does not carry an unknown
     query parameter along. The panel therefore gets the id from here, not from the URL it
     might find later. */
  window.narralensTarget = new URLSearchParams(window.location.search).get("target") || "";

  var mount = document.createElement("div");
  mount.id = "narralens-m5-panel";
  mount.setAttribute("data-studio-host-panel", "");
  mount.setAttribute("role", "region");
  mount.setAttribute("aria-label", "Narralens 导演面板");
  var attach = function () {
    if (document.body && !document.body.contains(mount)) document.body.appendChild(mount);
  };
  attach();
  document.addEventListener("DOMContentLoaded", attach);

  /* The pinned Studio's timeline scroller is programmatically scrollable but carries no
     focus target. The integration owns the composed page, so it closes that keyboard
     accessibility seam without forking the pinned upstream. */
  var repairScrollableRegions = function () {
    var timeline = document.querySelector(".tl-scroll");
    if (timeline && !timeline.hasAttribute("tabindex")) {
      timeline.setAttribute("tabindex", "0");
      timeline.setAttribute("aria-label", "原生时间线滚动区域");
    }
  };
  document.addEventListener("DOMContentLoaded", repairScrollableRegions);
  new MutationObserver(repairScrollableRegions).observe(document.documentElement, { childList: true, subtree: true });

  var listeners = [];
  var panelListeners = [];
  var panelState = { open: true, width: 380, assetsOpen: false, assetsBottom: 0 };
  var notify = function () {
    for (var index = 0; index < panelListeners.length; index += 1) {
      try { panelListeners[index](panelState); } catch (error) { /* a listener must not break the panel */ }
    }
  };

  /* The native observation ingress (A-R2, L05).
     The Studio's own document and hydration callbacks are forwarded to the Host's single
     observation route. Nothing here decides anything: the Host compares what arrives
     with what it computed independently, and only the Host writes an acknowledgement.

     The sequence is strictly increasing inside the session, and it survives a reload:
     the editor may be reloaded while the session is reused, and a sequence that went
     backwards would be refused by the Host. The counter is kept in the session's own
     storage and in the shared high-water mark of this origin, so a second tab of the
     same editor starts above what the first tab already sent. */
  var observationSequence = (function () {
    try {
      var stored = parseInt(sessionStorage.getItem("narralens.native.observation.sequence") || "0", 10);
      var shared = parseInt(localStorage.getItem("narralens.native.observation.sequence") || "0", 10);
      var value = isFinite(stored) && stored > shared ? stored : shared;
      if (!isFinite(value) || value < 0) { value = 0; }
      return value;
    } catch (error) { return 0; }
  })();
  var rememberSequence = function (value) {
    try { sessionStorage.setItem("narralens.native.observation.sequence", String(value)); } catch (error) {}
    try {
      var shared = parseInt(localStorage.getItem("narralens.native.observation.sequence") || "0", 10);
      if (!isFinite(shared) || shared < value) { localStorage.setItem("narralens.native.observation.sequence", String(value)); }
    } catch (error) {}
  };
  var nativeSessionPresent = function () {
    try { return !!sessionStorage.getItem("narralens.native.session"); } catch (error) { return false; }
  };
  /* One bounded transport flight preserves producer order. Concurrent POSTs can arrive
     out of sequence or supersede an asynchronous selection mapping. This is not a Job
     queue: nothing is durable or retried, and only Host facts can acknowledge a view. */
  var observationSessionStamp = (function () { try { return sessionStorage.getItem("narralens.native.session"); } catch (error) { return null; } })();
  var observationDocumentDelivered = false;
  var observationDocumentSequence = 0;
  var observationQueue = [];
  var observationSending = false;
  var observationFailed = false;
  var observationController = null;
  var publishObservationStatus = function () {
    var status = { state: observationFailed ? "failed" : (observationSending || observationQueue.length || !observationDocumentDelivered ? "pending" : "settled"), pending: observationQueue.length + (observationSending ? 1 : 0) };
    window.narralensObservationStatus = status;
    window.dispatchEvent(new CustomEvent("narralens:observation-transport", { detail: status }));
  };
  var failObservations = function () {
    observationFailed = true;
    observationQueue.length = 0;
    if (observationController) observationController.abort();
    publishObservationStatus();
  };
  var drainObservations = async function () {
    if (observationSending || observationFailed) return;
    observationSending = true;
    try {
      while (observationQueue.length && !observationFailed) {
        var body = observationQueue.shift();
        if (!observationSessionStamp || sessionStorage.getItem("narralens.native.session") !== observationSessionStamp) throw new Error("NATIVE_OBSERVATION_SESSION_CHANGED");
        publishObservationStatus();
        observationController = new AbortController();
        var timer = setTimeout(function () { if (observationController) observationController.abort(); }, 30000);
        try {
          var response = await fetch("/narralens/native/observation", {
            method: "POST", credentials: "same-origin", cache: "no-store", redirect: "error",
            signal: observationController.signal,
            headers: { "Content-Type": "application/json" }, body: body
          });
          if (!response.ok) throw new Error("NATIVE_OBSERVATION_TRANSPORT_FAILED");
          // Consume the response before issuing the next envelope. A negative Host
          // outcome never becomes an acknowledgement here; context.read remains final.
          var envelope = JSON.parse(body);
          var outcome = JSON.parse(await response.text());
          if (!outcome || outcome.format !== "narralens.native-observation-outcome@1" || typeof outcome.accepted !== "boolean"
              || outcome.sequence !== envelope.sequence || typeof outcome.reason !== "string") throw new Error("NATIVE_OBSERVATION_RESPONSE_INVALID");
          var bootstrapHydration = !observationDocumentDelivered && envelope.event_kind === "hydration" && outcome.reason === "HYDRATION_VIEW_MISMATCH";
          if (!outcome.accepted && outcome.reason !== "DOCUMENT_INVALIDATED" && outcome.reason !== "SELECTION_NOT_MAPPABLE" && !bootstrapHydration) throw new Error("NATIVE_OBSERVATION_REJECTED");
          if (envelope.event_kind === "document" && envelope.sequence === observationDocumentSequence) observationDocumentDelivered = outcome.accepted && outcome.reason === "DOCUMENT_ACCEPTED";
        } finally { clearTimeout(timer); observationController = null; }
      }
    } catch (error) { failObservations(); }
    finally { observationSending = false; publishObservationStatus(); }
  };
  var sendObservation = function (event_kind, event) {
    if (observationFailed) return;
    if (!nativeSessionPresent() || observationQueue.length + (observationSending ? 1 : 0) >= 64) { failObservations(); return; }
    observationSequence += 1;
    if (event_kind === "document") { observationDocumentDelivered = false; observationDocumentSequence = observationSequence; }
    rememberSequence(observationSequence);
    try {
      observationQueue.push(JSON.stringify({ format: "narralens.native-observation@1", sequence: observationSequence, event_kind: event_kind, event: event }));
      publishObservationStatus();
      void drainObservations();
    } catch (error) { failObservations(); }
  };
  publishObservationStatus();
  window.addEventListener("pagehide", failObservations, { once: true });

  /* The selection is reported when it *changes*, not on every playhead tick: the Host
     owns the selection version, and the selection it records is a range of shots, not
     a moment in time. */
  var lastSelectionIdentity = null;
  var selectionIdentity = function (selection) {
    try {
      return JSON.stringify({
        refs: selection && selection.refs ? selection.refs : [],
        range: selection && selection.range ? selection.range : null
      });
    } catch (error) { return null; }
  };

  /* The Studio asks the app what is selected, and tells the app when it changes. */
  var host = {
    version: 1,
    name: "Narralens",
    onSelection: function (selection) {
      var event = new CustomEvent("narralens:studio-selection", { detail: selection });
      window.dispatchEvent(event);
      var identity = selectionIdentity(selection);
      if (identity !== null && identity !== lastSelectionIdentity) {
        lastSelectionIdentity = identity;
        sendObservation("selection", selection);
      }
    },
    onCommand: function (listener) {
      listeners.push(listener);
    },
    /* The optional managed extensions of the pinned 013 candidate. They report; they
       never write, and they carry no approval authority. */
    narralensObservation: {
      version: 1,
      onDocumentState: function (state) { sendObservation("document", state); }
    },
    narralensHydration: {
      version: 1,
      onState: function (state) { sendObservation("hydration", state); }
    },
    panel: {
      label: "Narralens",
      open: true,
      width: 380,
      setOpen: function (open) { panelState.open = Boolean(open); notify(); },
      setWidth: function (width) { panelState.width = Number(width) || 0; notify(); },
      onChange: function (listener) { panelListeners.push(listener); listener(panelState); },
    },
  };
  window.openfilmHost = host;

  /* The panel asks the Studio to show something, through the seam the Studio offered. */
  window.narralensStudio = {
    command: function (command) {
      for (var index = 0; index < listeners.length; index += 1) {
        try { listeners[index](command); } catch (error) { /* a command must not break the panel */ }
      }
    },
    panel: function () { return panelState; },
  };

  /* The panel itself is a module: it may use the module syntax the rest of the app uses. */
  var style = document.createElement("link");
  style.rel = "stylesheet";
  style.href = "/narralens/panel.css";
  document.head.appendChild(style);

  var script = document.createElement("script");
  script.type = "module";
  script.src = "/narralens/panel.js";
  script.onerror = function () {
    mount.textContent = "Narralens 面板未构建（dist/m5/narralens-panel.js 缺失）";
    mount.setAttribute("data-narralens-panel", "missing");
  };
  document.head.appendChild(script);
})();
`;
