import { useState, useEffect, useRef, useCallback, useMemo } from 'react';

// Leaflet safety check for SSR/Node test environments
let L;
if (typeof window !== 'undefined') {
  L = await import('leaflet').then(m => m.default || m);
}

/**
 * Validates whether a coordinate object or array is valid lat/lng numbers.
 */
export const isValidLatLng = (lat, lng) => {
  const nLat = Number(lat);
  const nLng = Number(lng);
  return (
    !isNaN(nLat) &&
    !isNaN(nLng) &&
    nLat >= -90 &&
    nLat <= 90 &&
    nLng >= -180 &&
    nLng <= 180 &&
    !(nLat === 0 && nLng === 0)
  );
};

/**
 * Computes Haversine distance in kilometers between two lat/lng points.
 */
export const haversineDistanceKm = (lat1, lng1, lat2, lng2) => {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

/**
 * Computes total polyline distance in kilometers.
 */
const computePolylineKm = (points = []) => {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += haversineDistanceKm(points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
  }
  return total;
};

/**
 * Downsamples large cross-state polylines while always keeping start/end intact
 * so 2,000+ km routes stay at 60fps in Leaflet without choking distance loops.
 */
const downsampleRoute = (coords = [], maxPts = 900) => {
  if (!Array.isArray(coords) || coords.length <= maxPts) return coords;
  const out = [coords[0]];
  const step = (coords.length - 1) / (maxPts - 1);
  for (let i = 1; i < maxPts - 1; i++) {
    out.push(coords[Math.round(i * step)]);
  }
  out.push(coords[coords.length - 1]);
  return out;
};

/**
 * Fetches driving path from OSRM: tries detailed geometry first, automatically
 * falls back to simplified overview for long cross-state routes before giving up.
 */
const fetchOsrmRoute = async (fromLng, fromLat, toLng, toLat) => {
  const attempts = [
    { overview: 'full', timeoutMs: 12000 },
    { overview: 'simplified', timeoutMs: 10000 },
  ];
  for (const { overview, timeoutMs } of attempts) {
    try {
      const url = `https://router.project-osrm.org/route/v1/driving/${fromLng},${fromLat};${toLng},${toLat}?overview=${overview}&geometries=geojson`;
      const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!res.ok) continue;
      const data = await res.json();
      const routeObj = data?.routes?.[0];
      if (routeObj?.geometry?.coordinates?.length > 1) {
        const rawCoords = routeObj.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        const coords = downsampleRoute(rawCoords, 900);
        const distanceKm  = routeObj.distance > 0 ? routeObj.distance / 1000 : computePolylineKm(coords);
        const durationMin = routeObj.duration > 0 ? Math.max(1, routeObj.duration / 60) : Math.max(1, (distanceKm / 45) * 60);
        return { coords, distanceKm, durationMin };
      }
    } catch {
      // try next overview level
    }
  }
  return null;
};

/**
 * Projects point P onto line segment AB in equirectangular local coordinates.
 * Returns the closest snapped [lat, lng] on segment AB.
 */
const snapPointToSegment = (p, a, b) => {
  const dx = b[1] - a[1];
  const dy = b[0] - a[0];
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-14) return a;
  const t = Math.max(0, Math.min(1, ((p[1] - a[1]) * dx + (p[0] - a[0]) * dy) / lenSq));
  return [a[0] + t * dy, a[1] + t * dx];
};

/**
 * Calculates geographical bearing (angle in degrees 0..360) between two coordinates.
 */
export const calculateBearing = (startLat, startLng, destLat, destLng) => {
  const startLatRad = (startLat * Math.PI) / 180;
  const startLngRad = (startLng * Math.PI) / 180;
  const destLatRad = (destLat * Math.PI) / 180;
  const destLngRad = (destLng * Math.PI) / 180;

  const dLng = destLngRad - startLngRad;

  const y = Math.sin(dLng) * Math.cos(destLatRad);
  const x =
    Math.cos(startLatRad) * Math.sin(destLatRad) -
    Math.sin(startLatRad) * Math.cos(destLatRad) * Math.cos(dLng);

  const brng = (Math.atan2(y, x) * 180) / Math.PI;
  return (brng + 360) % 360;
};

/**
 * Safe bounds builder to prevent Leaflet bounds crashes.
 */
export const buildSafeBounds = (points = []) => {
  const validPoints = points.filter(p => p && isValidLatLng(p[0], p[1]));
  if (validPoints.length === 0) return null;
  if (typeof window === 'undefined' || typeof L === 'undefined') {
    return { validCount: validPoints.length, points: validPoints };
  }
  if (validPoints.length === 1) {
    const [lat, lng] = validPoints[0];
    return L.latLngBounds([[lat - 0.01, lng - 0.01], [lat + 0.01, lng + 0.01]]);
  }
  return L.latLngBounds(validPoints);
};

/**
 * Ultra-robust 3-Point Live Route Pipeline Hook
 *
 * Designed for 1–5s real hardware GPS telemetry streams:
 * 1. Continuous 60 FPS LERP glide between consecutive pings (default 2900ms for 3s ticks)
 * 2. Live speed computation (km/h) even when firmware emits raw [lat, lng]
 * 3. Throttled route leg splitting so 60fps marker animation never triggers React update storms
 * 4. Road-corridor snapping (< 80m) & dynamic OSRM rerouting if vehicle detours (> 250m)
 */
export const useLiveRoutePipeline = ({
  origin,       // { lat, lng, name }
  destination,  // { lat, lng, name }
  rawLivePos,   // { lat, lng } or [lat, lng]
  lerpDuration = 2900,
}) => {
  // ── 1. Extract and sanitize coordinates ──
  const origLat = origin && isValidLatLng(origin.lat, origin.lng) ? Number(origin.lat) : 20.5937;
  const origLng = origin && isValidLatLng(origin.lat, origin.lng) ? Number(origin.lng) : 78.9629;
  const destLat = destination && isValidLatLng(destination.lat, destination.lng) ? Number(destination.lat) : origLat;
  const destLng = destination && isValidLatLng(destination.lat, destination.lng) ? Number(destination.lng) : origLng;

  let targetLat = origLat;
  let targetLng = origLng;

  if (Array.isArray(rawLivePos) && isValidLatLng(rawLivePos[0], rawLivePos[1])) {
    targetLat = Number(rawLivePos[0]);
    targetLng = Number(rawLivePos[1]);
  } else if (rawLivePos && isValidLatLng(rawLivePos.lat, rawLivePos.lng)) {
    targetLat = Number(rawLivePos.lat);
    targetLng = Number(rawLivePos.lng);
  }

  // ── 2. Smooth 60fps LERP + Throttled Route Anchor + Speedometer State ──
  const [displayPos, setDisplayPos]           = useState([targetLat, targetLng]);
  const [routeAnchor, setRouteAnchor]         = useState([targetLat, targetLng]);
  const [bearing, setBearing]                 = useState(() => calculateBearing(origLat, origLng, destLat, destLng));
  const [computedSpeedKmh, setComputedSpeedKmh] = useState(0);

  const currentPosRef      = useRef([targetLat, targetLng]);
  const animRef            = useRef(null);
  const startTimeRef       = useRef(null);
  const startPosRef        = useRef([targetLat, targetLng]);
  const lastPingRef        = useRef({ lat: targetLat, lng: targetLng, ts: Date.now() });
  const lastTargetRef      = useRef({ lat: null, lng: null });
  const lastAnchorTimeRef  = useRef(0);

  useEffect(() => {
    const prevTarget = lastTargetRef.current;
    if (
      prevTarget.lat !== null &&
      Math.abs(prevTarget.lat - targetLat) < 1e-7 &&
      Math.abs(prevTarget.lng - targetLng) < 1e-7
    ) {
      return;
    }
    lastTargetRef.current = { lat: targetLat, lng: targetLng };

    const [startLat, startLng] = currentPosRef.current;
    const nowMs = Date.now();
    const dtHours = Math.max((nowMs - lastPingRef.current.ts) / 3_600_000, 0.0002);
    const deltaKm = haversineDistanceKm(lastPingRef.current.lat, lastPingRef.current.lng, targetLat, targetLng);

    if (deltaKm > 0.002 && deltaKm < 5) {
      const spd = Math.min(140, deltaKm / dtHours);
      setComputedSpeedKmh(prev => Math.round((prev * 0.35 + spd * 0.65) * 10) / 10);
      lastPingRef.current = { lat: targetLat, lng: targetLng, ts: nowMs };
    } else if (deltaKm <= 0.002 && nowMs - lastPingRef.current.ts > 6000) {
      setComputedSpeedKmh(prev => (prev === 0 ? prev : 0));
    }

    // Large route switch (> 15 km jump) snaps immediately rather than gliding across cities
    const jumpKm = haversineDistanceKm(startLat, startLng, targetLat, targetLng);
    if (jumpKm > 15) {
      if (animRef.current) cancelAnimationFrame(animRef.current);
      currentPosRef.current = [targetLat, targetLng];
      lastPingRef.current = { lat: targetLat, lng: targetLng, ts: nowMs };
      setDisplayPos([targetLat, targetLng]);
      setRouteAnchor([targetLat, targetLng]);
      return;
    }

    // Update vehicle heading when vehicle moved > 1 meter
    const distSq = Math.pow(targetLat - startLat, 2) + Math.pow(targetLng - startLng, 2);
    if (distSq > 0.00000001) {
      const nextBrg = calculateBearing(startLat, startLng, targetLat, targetLng);
      setBearing(prev => (Math.abs(prev - nextBrg) < 0.5 ? prev : nextBrg));
    }

    startPosRef.current = [startLat, startLng];
    startTimeRef.current = performance.now();

    const animate = (now) => {
      const elapsed = now - (startTimeRef.current || now);
      const progress = Math.min(elapsed / lerpDuration, 1.0);
      const ease = 1 - Math.pow(1 - progress, 2.2);

      const curLat = startPosRef.current[0] + (targetLat - startPosRef.current[0]) * ease;
      const curLng = startPosRef.current[1] + (targetLng - startPosRef.current[1]) * ease;

      currentPosRef.current = [curLat, curLng];
      setDisplayPos([curLat, curLng]);

      // Throttle polyline leg recalculations (~3fps or on animation end) to prevent React commit storms
      if (progress >= 1.0 || now - lastAnchorTimeRef.current >= 350) {
        lastAnchorTimeRef.current = now;
        setRouteAnchor(prev => (
          Math.abs(prev[0] - curLat) < 1e-6 && Math.abs(prev[1] - curLng) < 1e-6
            ? prev
            : [curLat, curLng]
        ));
      }

      if (progress < 1.0) {
        animRef.current = requestAnimationFrame(animate);
      }
    };

    if (animRef.current) cancelAnimationFrame(animRef.current);
    animRef.current = requestAnimationFrame(animate);

    return () => {
      if (animRef.current) cancelAnimationFrame(animRef.current);
    };
  }, [targetLat, targetLng, lerpDuration]);

  // ── 3. OSRM Route Segment Generators, Road-Snap & Reroute Cache ──
  const [fullRoute, setFullRoute]         = useState([]);
  const [traveledPath, setTraveledPath]   = useState([]);
  const [remainingPath, setRemainingPath] = useState([]);
  const [routeMetrics, setRouteMetrics]   = useState({
    distanceKm:   0,
    durationMin:  0,
    remainingKm:  0,
    remainingMin: 0,
    routeKey:     '',
  });

  const originCoords = useMemo(() => [origLat, origLng], [origLat, origLng]);
  const destCoords   = useMemo(() => [destLat, destLng], [destLat, destLng]);

  const anchorLat = routeAnchor[0];
  const anchorLng = routeAnchor[1];

  const routeCacheRef  = useRef(null); // { coords, distanceKm, durationMin }
  const routeKeyRef    = useRef('');
  const lastFullKeyRef = useRef('');
  const lastRerouteRef = useRef(0);

  const buildLegPoints = useCallback((from, to, steps = 24) => {
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      points.push([from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1])]);
    }
    return points;
  }, []);

  useEffect(() => {
    let cancelled = false;

    const updateRouteLegs = async () => {
      const orig = { lat: origLat, lng: origLng };
      const dest = { lat: destLat, lng: destLng };
      const cur  = [anchorLat, anchorLng];

      const odDistKm = haversineDistanceKm(orig.lat, orig.lng, dest.lat, dest.lng);
      if (odDistKm < 0.02) {
        if (cancelled) return;
        const single = [[orig.lat, orig.lng], [dest.lat, dest.lng]];
        if (lastFullKeyRef.current !== 'same') {
          lastFullKeyRef.current = 'same';
          setFullRoute(single);
        }
        setTraveledPath(prev => (prev.length === 0 ? prev : []));
        setRemainingPath(single);
        setRouteMetrics(prev =>
          prev.routeKey === 'same' ? prev : { distanceKm: 0, durationMin: 1, remainingKm: 0, remainingMin: 1, routeKey: 'same' }
        );
        return;
      }

      const cacheKey = `${orig.lat.toFixed(5)},${orig.lng.toFixed(5)}->${dest.lat.toFixed(5)},${dest.lng.toFixed(5)}`;

      try {
        if (cacheKey !== routeKeyRef.current || !routeCacheRef.current) {
          const fetched = await fetchOsrmRoute(orig.lng, orig.lat, dest.lng, dest.lat);
          if (cancelled) return;
          if (fetched) {
            routeCacheRef.current = fetched;
            routeKeyRef.current   = cacheKey;
          } else {
            routeCacheRef.current = null;
            routeKeyRef.current   = '';
          }
        }

        if (routeCacheRef.current && routeCacheRef.current.coords.length > 1) {
          const { coords: route, distanceKm, durationMin } = routeCacheRef.current;

          let closestIdx = 0;
          let minDist = Infinity;
          for (let i = 0; i < route.length; i++) {
            const d = haversineDistanceKm(cur[0], cur[1], route[i][0], route[i][1]);
            if (d < minDist) {
              minDist = d;
              closestIdx = i;
            }
          }

          // Dynamic off-route OSRM rerouting if vehicle is > 250m from cached road
          const nowMs = Date.now();
          if (minDist > 0.25 && nowMs - lastRerouteRef.current > 6000) {
            lastRerouteRef.current = nowMs;
            const [rrRemaining, rrTraveled] = await Promise.all([
              fetchOsrmRoute(cur[1], cur[0], dest.lng, dest.lat),
              haversineDistanceKm(orig.lat, orig.lng, cur[0], cur[1]) > 0.25
                ? fetchOsrmRoute(orig.lng, orig.lat, cur[1], cur[0])
                : Promise.resolve(null),
            ]);
            if (cancelled) return;
            if (rrRemaining) {
              setTraveledPath(prev => {
                if (rrTraveled?.coords?.length > 1) return rrTraveled.coords;
                return prev.length > 0 ? [...prev, cur] : [[orig.lat, orig.lng], cur];
              });
              setRemainingPath(rrRemaining.coords);
              setRouteMetrics({
                distanceKm,
                durationMin: Math.round(durationMin),
                remainingKm: rrRemaining.distanceKm,
                remainingMin: Math.round(rrRemaining.durationMin),
                routeKey: cacheKey,
              });
              return;
            }
          }

          const distFromOrig = haversineDistanceKm(cur[0], cur[1], orig.lat, orig.lng);
          if (distFromOrig < 0.05) {
            closestIdx = 0;
          }

          let anchorPos = cur;
          if (minDist < 0.08 && route.length > 1) {
            const nextIdx = Math.min(route.length - 1, closestIdx + 1);
            const prevIdx = Math.max(0, closestIdx - 1);
            const candA = snapPointToSegment(cur, route[closestIdx], route[nextIdx]);
            const candB = snapPointToSegment(cur, route[prevIdx], route[closestIdx]);
            anchorPos = haversineDistanceKm(cur[0], cur[1], candA[0], candA[1]) <=
              haversineDistanceKm(cur[0], cur[1], candB[0], candB[1])
              ? candA
              : candB;
          }

          const leg1 = closestIdx > 0 ? [...route.slice(0, closestIdx + 1), anchorPos] : [];
          const leg2 = closestIdx === 0 && distFromOrig < 0.05
            ? route
            : [anchorPos, ...route.slice(closestIdx + 1)];

          const remKm  = leg2.length > 1 ? computePolylineKm(leg2) : 0;
          const ratio  = distanceKm > 0 ? Math.min(1, remKm / distanceKm) : 1;
          const remMin = Math.max(1, Math.round(durationMin * ratio));

          if (cancelled) return;

          if (closestIdx < route.length - 1 && distFromOrig < 0.05) {
            const lookAhead = Math.min(route.length - 1, closestIdx + 3);
            const nextBrg = calculateBearing(route[closestIdx][0], route[closestIdx][1], route[lookAhead][0], route[lookAhead][1]);
            setBearing(prev => (Math.abs(prev - nextBrg) < 0.5 ? prev : nextBrg));
          }

          if (lastFullKeyRef.current !== cacheKey) {
            lastFullKeyRef.current = cacheKey;
            setFullRoute(route);
          }
          setTraveledPath(leg1);
          setRemainingPath(leg2.length > 1 ? leg2 : [anchorPos, [dest.lat, dest.lng]]);
          const durRounded = Math.round(durationMin);
          setRouteMetrics(prev =>
            prev.routeKey === cacheKey && prev.remainingMin === remMin && prev.durationMin === durRounded
              ? prev
              : { distanceKm, durationMin: durRounded, remainingKm: remKm, remainingMin: remMin, routeKey: cacheKey }
          );
          return;
        }
      } catch {
        // Network / OSRM failure — fall through to straight-line fallback silently
      }

      if (cancelled) return;

      const full = buildLegPoints([orig.lat, orig.lng], [dest.lat, dest.lng], 30);
      const distFromOrig = haversineDistanceKm(cur[0], cur[1], orig.lat, orig.lng);
      const leg1 = distFromOrig > 0.05 ? buildLegPoints([orig.lat, orig.lng], cur, 15) : [];
      const leg2 = buildLegPoints(cur, [dest.lat, dest.lng], 24);
      const remKm = computePolylineKm(leg2);
      const estMin = Math.max(1, Math.round((remKm / 45) * 60));

      const fallbackKey = `${cacheKey}-fb`;
      if (lastFullKeyRef.current !== fallbackKey) {
        lastFullKeyRef.current = fallbackKey;
        setFullRoute(full);
      }
      setTraveledPath(leg1);
      setRemainingPath(leg2);
      const totalDur = Math.max(1, Math.round((odDistKm / 45) * 60));
      setRouteMetrics(prev =>
        prev.routeKey === fallbackKey && prev.remainingMin === estMin
          ? prev
          : { distanceKm: odDistKm, durationMin: totalDur, remainingKm: remKm, remainingMin: estMin, routeKey: fallbackKey }
      );
    };

    updateRouteLegs();
    return () => { cancelled = true; };
  }, [anchorLat, anchorLng, origLat, origLng, destLat, destLng, buildLegPoints]);

  const bounds = useMemo(
    () => buildSafeBounds([[origLat, origLng], [targetLat, targetLng], [destLat, destLng]]),
    [origLat, origLng, targetLat, targetLng, destLat, destLng]
  );

  return {
    displayPos,        // [lat, lng] for smooth 60fps rendering
    bearing,           // heading degrees (0..360)
    computedSpeedKmh,  // smoothed real speed from consecutive GPS fixes
    fullRoute,         // Complete Origin -> Destination waypoints
    traveledPath,      // Origin -> Current Live Position
    remainingPath,     // Current Live Position -> Destination
    routeMetrics,      // { distanceKm, durationMin, remainingKm, remainingMin, routeKey }
    originCoords,
    destCoords,
    bounds,
  };
};
