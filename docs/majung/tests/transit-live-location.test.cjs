const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { test } = require("node:test");
const { runInNewContext } = require("node:vm");

const source = readFileSync(join(__dirname, "..", "scripts", "transit-live-location.js"), "utf8");
const createTracker = runInNewContext(source + "\ncreateTransitLiveLocation;");
const station = [37.555, 126.972];
const approach = [37.5545, 126.972];

function gpsFixture({ confirm = false } = {}) {
  let time = 1_700_000_000_000;
  let timerId = 0;
  const timers = new Map();
  const confirmations = [];
  const watches = [];
  const cleared = [];
  const statuses = [];
  const positions = [];
  const arrivals = [];
  const geolocation = {
    watchPosition(success, failure, options) {
      watches.push({ success, failure, options });
      return watches.length - 1;
    },
    clearWatch(id) { cleared.push(id); },
  };
  if (confirm) geolocation.getCurrentPosition = (success, failure, options) => confirmations.push({ success, failure, options });
  const tracker = createTracker({ geolocation, now: () => time,
    schedule(callback, ms) {
      timers.set(++timerId, { callback, at: time + ms });
      return timerId;
    },
    cancel(id) { timers.delete(id); },
  });
  const controls = {
    start(target = station) {
      return tracker.start({ target, onStatus: (status) => statuses.push(status),
        onPosition: (fix) => positions.push(fix), onArrival: (fix) => arrivals.push(fix) });
    },
    step(ms) {
      time += ms;
      for (const [id, timer] of timers) {
        if (timer.at > time) continue;
        timers.delete(id);
        timer.callback();
      }
    },
    emit(point, { accuracy = 8, offset = 0, watch = watches.at(-1) } = {}) {
      watch.success({ coords: { latitude: point[0], longitude: point[1], accuracy }, timestamp: time + offset });
    },
  };
  return { ...controls, tracker, watches, cleared, statuses, positions, arrivals, confirmations };
}

test("live position moves and two fresh nearby fixes confirm arrival only once", () => {
  const gps = gpsFixture();
  assert.equal(gps.start(), true);
  assert.deepEqual(gps.statuses, ["waiting"]);
  assert.equal(gps.watches[0].options.maximumAge, 0);
  assert.equal(gps.watches[0].options.enableHighAccuracy, true);
  gps.emit(approach);
  gps.step(1_500);
  gps.emit(station);
  gps.emit(station);
  gps.step(750);
  gps.emit(station);
  assert.equal(gps.arrivals.length, 0);
  gps.step(500);
  gps.emit(station);
  gps.step(1_200);
  gps.emit(station);
  assert.equal(gps.arrivals.length, 1);
  assert.equal(gps.positions.length, 5);
  assert.deepEqual([...gps.positions[0].point], approach);
  assert.deepEqual([...gps.arrivals[0].point], station);
  assert.deepEqual(gps.statuses, ["waiting", "tracking"]);
});

test("inaccurate, far-away, and stale fixes cannot confirm boarding-point arrival", () => {
  const gps = gpsFixture();
  gps.start();
  gps.emit(station);
  gps.step(1_500);
  gps.emit(station, { accuracy: 35 });
  gps.step(1_500);
  gps.emit(station);
  gps.step(1_500);
  gps.emit([37.55534, 126.972], { accuracy: 12 });
  gps.step(1_500);
  gps.emit(station);
  gps.step(1_500);
  gps.emit(station, { offset: -12_000 });
  assert.equal(gps.arrivals.length, 0);
  gps.step(10_500);
  gps.emit(station);
  assert.equal(gps.arrivals.length, 0);
  gps.step(1_500);
  gps.emit(station);
  assert.equal(gps.arrivals.length, 1);
  assert.ok(gps.statuses.includes("inaccurate"));
});

test("retargeting preserves live pin updates without sharing old proximity evidence", () => {
  const gps = gpsFixture();
  gps.start();
  gps.emit(station);
  gps.tracker.setTarget(null);
  gps.step(2_000);
  gps.emit(station);
  assert.equal(gps.arrivals.length, 0);
  assert.equal(gps.positions.length, 2);
  gps.tracker.setTarget(station);
  gps.step(2_000);
  gps.emit(station);
  gps.tracker.setTarget([...station]);
  gps.step(2_000);
  gps.emit(station);
  assert.equal(gps.watches.length, 1);
  assert.equal(gps.arrivals.length, 1);
});

test("stopping and restarting ignore queued callbacks across watches", () => {
  const gps = gpsFixture();
  gps.start();
  gps.emit(station);
  gps.start(approach);
  const [oldWatch, currentWatch] = gps.watches;
  gps.step(2_000);
  gps.emit(station, { watch: oldWatch });
  oldWatch.failure({ code: 1 });
  gps.emit(approach, { watch: currentWatch });
  gps.tracker.stop();
  gps.step(2_000);
  gps.emit(approach, { watch: currentWatch });
  assert.deepEqual(gps.cleared, [0, 1]);
  assert.equal(gps.positions.length, 2);
  assert.equal(gps.arrivals.length, 0);
  assert.ok(!gps.statuses.includes("denied"));
});

test("temporary location loss recovers and permission denial cancels tracking", () => {
  const gps = gpsFixture();
  gps.start();
  gps.emit(station);
  gps.watches[0].failure({ code: 3 });
  gps.step(2_000);
  gps.emit(station);
  assert.equal(gps.arrivals.length, 0);
  gps.watches[0].failure({ code: 1 });
  gps.step(2_000);
  gps.emit(station);
  assert.equal(gps.arrivals.length, 0);
  assert.deepEqual(gps.cleared, [0]);
  assert.deepEqual(gps.statuses, ["waiting", "tracking", "unavailable", "tracking", "denied"]);
});

test("a stationary phone confirms arrival through one uncached follow-up fix", () => {
  const gps = gpsFixture({ confirm: true });
  gps.start();
  gps.emit(station);
  gps.step(1_249);
  assert.equal(gps.confirmations.length, 0);
  assert.equal(gps.arrivals.length, 0);
  gps.step(1);
  const [confirmation] = gps.confirmations;
  assert.equal(confirmation.options.maximumAge, 0);
  gps.emit(station, { watch: confirmation });
  assert.equal(gps.arrivals.length, 1);
  gps.step(12_000);
  assert.equal(gps.confirmations.length, 1);
  assert.equal(gps.watches.length, 1);
});

test("retargeting ignores in-flight confirmation and new watch fixes cancel the pending check", () => {
  const gps = gpsFixture({ confirm: true });
  gps.start();
  gps.emit(station);
  gps.step(1_250);
  const [staleConfirmation] = gps.confirmations;
  gps.tracker.setTarget(approach);
  gps.step(250);
  gps.emit(station, { watch: staleConfirmation });
  staleConfirmation.failure({ code: 1 });
  assert.equal(gps.positions.length, 1);
  assert.ok(!gps.statuses.includes("denied"));
  gps.emit(approach);
  gps.step(1_050);
  gps.emit(approach);
  assert.equal(gps.arrivals.length, 1);
  gps.step(1_500);
  assert.equal(gps.confirmations.length, 1);
});
