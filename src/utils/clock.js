'use strict';

// Single source of "now" for the services. Simulation tooling (scripts/replay.js)
// pins it so replayed traffic is stamped with the simulated timeline.
let pinned = null;

function now() {
  return pinned ? new Date(pinned.getTime()) : new Date();
}

function pin(date) {
  pinned = date ? new Date(date) : null;
}

module.exports = { now, pin };
