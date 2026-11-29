"use strict";

function createTransitLiveLocation({
  geolocation = globalThis.navigator?.geolocation, now = Date.now,
  schedule = globalThis.setTimeout, cancel = globalThis.clearTimeout,
} = {}) {
  const maxFixAge = 10_000;
  const maxDisplayAccuracy = 100;
  const maxArrivalAccuracy = 30;
  const arrivalRadius = 45;
  let active = null;

  function validPoint(point) {
    if (!Array.isArray(point) || point.length !== 2 || !point.every(Number.isFinite)) return null;
    const [latitude, longitude] = point;
    return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? [latitude, longitude] : null;
  }

  function distanceInMeters([latitude, longitude], [targetLatitude, targetLongitude]) {
    const radians = Math.PI / 180;
    const latitudeDelta = (targetLatitude - latitude) * radians / 2;
    const longitudeDelta = (targetLongitude - longitude) * radians / 2;
    const haversine = Math.sin(latitudeDelta) ** 2 +
      Math.cos(latitude * radians) * Math.cos(targetLatitude * radians) * Math.sin(longitudeDelta) ** 2;
    return 2 * 6_371_000 * Math.asin(Math.min(1, Math.sqrt(haversine)));
  }

  function stop() {
    const session = active;
    active = null;
    if (!session) return;
    clearProximity(session);
    if (session.watchId != null) geolocation.clearWatch(session.watchId);
  }

  function cancelConfirmation(session) {
    const request = session.confirmation;
    session.confirmation = null;
    if (request?.timer != null) cancel(request.timer);
  }

  function clearProximity(session) {
    session.firstNearAt = null;
    cancelConfirmation(session);
  }

  function setTarget(point) {
    if (!active) return;
    const target = validPoint(point);
    if (target?.[0] === active.target?.[0] && target?.[1] === active.target?.[1]) return;
    active.target = target;
    clearProximity(active);
    active.arrived = false;
  }

  function start({ target, onPosition, onArrival, onStatus } = {}) {
    stop();
    if (typeof geolocation?.watchPosition !== "function" || typeof geolocation?.clearWatch !== "function") {
      onStatus?.("unsupported");
      return false;
    }

    const session = { target: validPoint(target), watchId: null, status: null, lastFixAt: 0,
      firstNearAt: null, arrived: false, confirmation: null };
    active = session;
    function report(status) {
      if (session.status === status) return;
      session.status = status;
      onStatus?.(status);
    }

    function requestConfirmation() {
      if (typeof geolocation.getCurrentPosition !== "function") return;
      const request = { timer: null };
      session.confirmation = request;
      request.timer = schedule(() => {
        request.timer = null;
        if (active !== session || session.confirmation !== request) return;
        const complete = () => {
          if (active !== session || session.confirmation !== request) return false;
          session.confirmation = null;
          return true;
        };
        try {
          // A stationary phone may not deliver a second watch update on its own.
          geolocation.getCurrentPosition((position) => {
            if (complete()) positionChanged(position, false);
          }, complete, { enableHighAccuracy: true, maximumAge: 0, timeout: 6_000 });
        } catch {
          complete();
        }
      }, 1_250);
    }

    function positionChanged({ coords, timestamp }, scheduleConfirmation = true) {
      if (active !== session) return;
      const age = now() - timestamp;
      if (!Number.isFinite(timestamp) || timestamp <= session.lastFixAt || age > maxFixAge || age < -2_000) return;
      const point = validPoint([coords?.latitude, coords?.longitude]);
      const accuracy = coords?.accuracy;
      if (!point || !Number.isFinite(accuracy) || accuracy < 0) return;

      session.lastFixAt = timestamp;
      const currentTarget = session.target;
      report(accuracy <= (currentTarget ? maxArrivalAccuracy : maxDisplayAccuracy) ? "tracking" : "inaccurate");
      if (active !== session) return;
      const fix = { point, accuracy, timestamp };
      if (accuracy <= maxDisplayAccuracy) onPosition?.(fix);
      if (active !== session || session.target !== currentTarget || !currentTarget || session.arrived) return;

      // Treat the fix as near only if its accuracy circle fits inside the arrival radius.
      const near = accuracy <= maxArrivalAccuracy && distanceInMeters(point, currentTarget) + accuracy <= arrivalRadius;
      if (!near) {
        clearProximity(session);
      } else if (session.firstNearAt === null || timestamp - session.firstNearAt > maxFixAge) {
        cancelConfirmation(session);
        session.firstNearAt = timestamp;
        if (scheduleConfirmation) requestConfirmation();
      } else if (timestamp - session.firstNearAt >= 1_000) {
        session.arrived = true;
        clearProximity(session);
        onArrival?.(fix);
      }
    }

    function positionFailed(error) {
      if (active !== session) return;
      if (error?.code === 1 || error?.name === "SecurityError") {
        stop();
        report("denied");
        return;
      }
      clearProximity(session);
      report("unavailable");
    }

    report("waiting");
    if (active !== session) return false;
    let watchId;
    try {
      watchId = geolocation.watchPosition(positionChanged, positionFailed, { enableHighAccuracy: true, maximumAge: 0, timeout: 12_000 });
    } catch (error) {
      if (active === session) {
        stop();
        report(error?.name === "SecurityError" ? "denied" : "unavailable");
      }
      return false;
    }
    if (active !== session) {
      if (watchId != null) geolocation.clearWatch(watchId);
      return false;
    }
    session.watchId = watchId;
    return true;
  }

  return { start, setTarget, stop };
}
