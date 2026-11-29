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
 * Manages:
 * 1. Safe coordinate fallback & validation
 * 2. 60 FPS LERP position interpolation (gliding between pings)
 * 3. Bearing/Heading angle computation (with initial route-tangent heading)
 * 4. Cached OSRM driving route + split into Traveled & Remaining legs + live ETA
 */
export const useLiveRoutePipeline = ({
  origin,       // { lat, lng, name }
  destination,  // { lat, lng, name }
  rawLivePos,   // { lat, lng } or [lat, lng]
  lerpDuration = 2000,
}) => {
  // ── 1. Extract and sanitize coordinates ──
  const origLat = origin && isValidLatLng(origin.lat, origin.lng) ? Number(origin.lat) : 20.5937;
  const origLng = origin && isValidLatLng(origin.lat, origin.lng) ? Number(origin.lng) : 78.9629;
  const destLat = destination && isValidLatLng(destination.lat, destination.lng) ? Number(destination.lat) : origLat;
  const destLng = destination && isValidLatLng(destination.lat, destination.lng) ? Number(destination.lng) : origLng;

  const safeOrigin = useRef({ lat: origLat, lng: origLng });
  const safeDest   = useRef({ lat: destLat, lng: destLng });
  safeOrigin.current = { lat: origLat, lng: origLng };
  safeDest.current   = { lat: destLat, lng: destLng };

  // Parse raw live position
  let targetLat = origLat;
  let targetLng = origLng;

  if (Array.isArray(rawLivePos) && isValidLatLng(rawLivePos[0], rawLivePos[1])) {
    targetLat = Number(rawLivePos[0]);
    targetLng = Number(rawLivePos[1]);
  } else if (rawLivePos && isValidLatLng(rawLivePos.lat, rawLivePos.lng)) {
    targetLat = Number(rawLivePos.lat);
    targetLng = Number(rawLivePos.lng);
  }

  // ── 2. Smooth LERP State ──
  const [displayPos, setDisplayPos] = useState([targetLat, targetLng]);
  const [bearing, setBearing] = useState(() => calculateBearing(origLat, origLng, destLat, destLng));

  const currentPosRef = useRef([targetLat, targetLng]);
  const animRef       = useRef(null);
  const startTimeRef  = useRef(null);
  const startPosRef   = useRef([targetLat, targetLng]);

  // Trigger LERP animation when target position changes
  useEffect(() => {
    const [startLat, startLng] = currentPosRef.current;

    // Compute bearing if vehicle moved noticeably (> 1 meter)
    const distSq = Math.pow(targetLat - startLat, 2) + Math.pow(targetLng - startLng, 2);
    if (distSq > 0.00000001) {
      setBearing(calculateBearing(startLat, startLng, targetLat, targetLng));
    }

    startPosRef.current = [startLat, startLng];
    startTimeRef.current = performance.now();

    const animate = (now) => {
      const elapsed = now - (startTimeRef.current || now);
      const progress = Math.min(elapsed / lerpDuration, 1.0);

      // Smooth step easing (cubic easeOut)
      const ease = 1 - Math.pow(1 - progress, 3);

      const curLat = startPosRef.current[0] + (targetLat - startPosRef.current[0]) * ease;
      const curLng = startPosRef.current[1] + (targetLng - startPosRef.current[1]) * ease;

      currentPosRef.current = [curLat, curLng];
      setDisplayPos([curLat, curLng]);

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

  // ── 3. OSRM Route Segment Generators & Cache ──
  const [fullRoute, setFullRoute]         = useState([]);
  const [traveledPath, setTraveledPath]   = useState([]);
  const [remainingPath, setRemainingPath] = useState([]);
  const [routeMetrics, setRouteMetrics]   = useState({
    distanceKm: 0,
    durationMin: 0,
    remainingKm: 0,
    remainingMin: 0,
    routeKey: '',
  });

  const originCoords = useMemo(() => [origLat, origLng], [origLat, origLng]);
  const destCoords   = useMemo(() => [destLat, destLng], [destLat, destLng]);

  // Cache keyed by "origLat,origLng->destLat,destLng"
  const routeCacheRef  = useRef(null); // { coords, distanceKm, durationMin }
  const routeKeyRef    = useRef('');
  const lastFullKeyRef = useRef('');

  const buildLegPoints = useCallback((from, to, steps = 24) => {
    const points = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      points.push([from[0] + t * (to[0] - from[0]), from[1] + t * (to[1] - from[1])]);
    }
    return points;
  }, []);

  // Dynamically fetch/split the OSRM driving route into Traveled + Remaining legs
  const updateRouteLegs = useCallback(async () => {
    const orig = { lat: origLat, lng: origLng };
    const dest = { lat: destLat, lng: destLng };
    const cur  = displayPos;

    // Guard against identical coordinates
    const odDistKm = haversineDistanceKm(orig.lat, orig.lng, dest.lat, dest.lng);
    if (odDistKm < 0.02) {
      const single = [[orig.lat, orig.lng], [dest.lat, dest.lng]];
      if (lastFullKeyRef.current !== 'same') {
        lastFullKeyRef.current = 'same';
        setFullRoute(single);
      }
      setTraveledPath([]);
      setRemainingPath(single);
      setRouteMetrics(prev =>
        prev.routeKey === 'same' ? prev : { distanceKm: 0, durationMin: 1, remainingKm: 0, remainingMin: 1, routeKey: 'same' }
      );
      return;
    }

    const cacheKey = `${orig.lat.toFixed(5)},${orig.lng.toFixed(5)}->${dest.lat.toFixed(5)},${dest.lng.toFixed(5)}`;

    try {
      // Fetch OSRM route only when origin/destination changes (not on every GPS ping)
      if (cacheKey !== routeKeyRef.current || !routeCacheRef.current) {
        const url = `https://router.project-osrm.org/route/v1/driving/${orig.lng},${orig.lat};${dest.lng},${dest.lat}?overview=full&geometries=geojson`;
        const res  = await fetch(url, { signal: AbortSignal.timeout(8000) });
        const data = await res.json();

        const routeObj = data?.routes?.[0];
        if (routeObj?.geometry?.coordinates?.length > 1) {
          // OSRM returns [lng, lat] — convert to Leaflet [lat, lng]
          const coords = routeObj.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
          const distanceKm  = routeObj.distance > 0 ? routeObj.distance / 1000 : computePolylineKm(coords);
          const durationMin = routeObj.duration > 0 ? Math.max(1, routeObj.duration / 60) : Math.max(1, (distanceKm / 40) * 60);
          routeCacheRef.current = { coords, distanceKm, durationMin };
          routeKeyRef.current   = cacheKey;
        } else {
          routeCacheRef.current = null;
          routeKeyRef.current   = '';
        }
      }

      if (routeCacheRef.current && routeCacheRef.current.coords.length > 1) {
        const { coords: route, distanceKm, durationMin } = routeCacheRef.current;

        // Check if current GPS is reasonably near the route corridor
        let closestIdx = 0;
        let minDist = Infinity;
        for (let i = 0; i < route.length; i++) {
          const d = haversineDistanceKm(cur[0], cur[1], route[i][0], route[i][1]);
          if (d < minDist) {
            minDist = d;
            closestIdx = i;
          }
        }

        // If vehicle is right at origin (stationary before dispatch), split cleanly at 0
        const distFromOrig = haversineDistanceKm(cur[0], cur[1], orig.lat, orig.lng);
        if (distFromOrig < 0.05) {
          closestIdx = 0;
        }

        const leg1 = closestIdx > 0 ? [...route.slice(0, closestIdx + 1), cur] : [];
        const leg2 = closestIdx === 0 && distFromOrig < 0.05
          ? route
          : [cur, ...route.slice(closestIdx + 1)];

        const remKm  = leg2.length > 1 ? computePolylineKm(leg2) : 0;
        const ratio  = distanceKm > 0 ? Math.min(1, remKm / distanceKm) : 1;
        const remMin = Math.max(1, Math.round(durationMin * ratio));

        // Orient stationary ambulance along starting road segment so it points down the road
        if (closestIdx < route.length - 1 && distFromOrig < 0.05) {
          const nextIdx = Math.min(route.length - 1, closestIdx + 3);
          setBearing(calculateBearing(route[closestIdx][0], route[closestIdx][1], route[nextIdx][0], route[nextIdx][1]));
        }

        if (lastFullKeyRef.current !== cacheKey) {
          lastFullKeyRef.current = cacheKey;
          setFullRoute(route);
        }
        setTraveledPath(leg1);
        setRemainingPath(leg2.length > 1 ? leg2 : [cur, [dest.lat, dest.lng]]);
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

    // Straight-line fallback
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
  }, [displayPos, origLat, origLng, destLat, destLng, buildLegPoints]);

  useEffect(() => {
    updateRouteLegs();
  }, [updateRouteLegs]);

  // Return complete pipeline state
  return {
    displayPos,        // [lat, lng] for smooth 60fps rendering
    bearing,           // angle in degrees (0..360)
    fullRoute,         // Complete Origin -> Destination waypoints
    traveledPath,      // Origin -> Current Live Position
    remainingPath,     // Current Live Position -> Destination
    routeMetrics,      // { distanceKm, durationMin, remainingKm, remainingMin, routeKey }
    originCoords,
    destCoords,
    bounds: buildSafeBounds([[origLat, origLng], displayPos, [destLat, destLng]]),
  };
};
