import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Navigation } from 'lucide-react';
import { useSimulatorContext } from '../../../context/SimulatorContext';
import { getHospitalByName, getCityCoordinates, getKnownHospitalCoordinates } from '../../../data/hospitals';
import { useLiveRoutePipeline, haversineDistanceKm, isValidLatLng } from '../../../hooks/useLiveRoutePipeline';

// ─── Organ cold-ischemia hours (mirrors backend organDefaults.js) ──────────────
const ORGAN_HOURS = { KIDNEY: 36, LIVER: 12, HEART: 6, LUNGS: 8, PANCREAS: 18, CORNEA: 336 };
const ORGAN_EMOJI = { KIDNEY: '🫘', LIVER: '🫀', HEART: '❤️', LUNGS: '🫁', PANCREAS: '🧬', CORNEA: '👁️' };

// ─── Optional API-Keyed Map Provider Resolver (Zero-API-Key Esri Light Default) ──
const resolveTileConfig = () => {
  const customUrl  = import.meta.env.VITE_MAP_TILE_URL;
  const mapboxTok  = import.meta.env.VITE_MAPBOX_TOKEN;
  const stadiaKey  = import.meta.env.VITE_STADIA_API_KEY;
  const cartoKey   = import.meta.env.VITE_CARTO_API_KEY;

  if (customUrl) {
    return { baseUrl: customUrl, refUrl: null, attribution: '&copy; OpenStreetMap contributors', maxNativeZoom: 19 };
  }
  if (mapboxTok) {
    return {
      baseUrl: `https://api.mapbox.com/styles/v1/mapbox/light-v11/tiles/256/{z}/{x}/{y}@2x?access_token=${mapboxTok}`,
      refUrl: null,
      attribution: '&copy; Mapbox &copy; OpenStreetMap',
      maxNativeZoom: 19,
    };
  }
  if (stadiaKey) {
    return {
      baseUrl: `https://tiles.stadiamaps.com/tiles/alidade_smooth/{z}/{x}/{y}{r}.png?api_key=${stadiaKey}`,
      refUrl: null,
      attribution: '&copy; Stadia Maps &copy; OpenStreetMap',
      maxNativeZoom: 19,
    };
  }
  if (cartoKey) {
    return {
      baseUrl: `https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png?api_key=${cartoKey}`,
      refUrl: null,
      attribution: '&copy; OpenStreetMap contributors &copy; CARTO',
      maxNativeZoom: 19,
    };
  }
  // Free, Zero-API-Key Uber-style Light Gray Canvas + Subtle Road/Place Labels
  return {
    baseUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}',
    refUrl: 'https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Reference/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri, HERE, Garmin, OpenStreetMap contributors',
    maxNativeZoom: 16,
  };
};

// ─── In-memory & localStorage Nominatim geocoding cache (Zero API Key) ─────────
const geocodeCache = new Map();
const extractCityHint = (text = '') => {
  const cities = [
    'new delhi', 'delhi', 'gurugram', 'gurgaon', 'noida', 'faridabad', 'ghaziabad',
    'mumbai', 'pune', 'bengaluru', 'bangalore', 'chennai', 'hyderabad',
    'kolkata', 'ranchi', 'ahmedabad', 'raipur', 'bhilai', 'durg', 'bilaspur',
  ];
  const lower = String(text).toLowerCase();
  for (const c of cities) {
    if (lower.includes(c)) return c;
  }
  return '';
};

const lookupHospitalByFuzzyName = (name) => {
  if (!name) return null;
  const direct = getHospitalByName(name);
  if (direct?.lat && direct?.lng) return direct;

  // Strip trailing city tokens e.g. "Max Super Speciality Hospital Delhi" -> "Max Super Speciality Hospital"
  const stripped = String(name)
    .replace(/\b(new delhi|delhi|mumbai|bengaluru|bangalore|chennai|raipur|bhilai)\b/gi, '')
    .trim();
  if (stripped && stripped.length >= 4) {
    const partial = getHospitalByName(stripped);
    if (partial?.lat && partial?.lng) return partial;
  }
  return null;
};

// ─── Uber-style Hospital Callout Markers (0,0 exact coordinate anchor!) ────────
const createOriginPinIcon = (name) => {
  const safeName = String(name || 'Origin').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const shortName = safeName.length > 26 ? `${safeName.slice(0, 26)}…` : safeName;
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -14],
    html: `
      <div style="position:relative;width:0;height:0;pointer-events:auto;">
        <div style="
          position:absolute;left:-10px;top:-10px;
          width:20px;height:20px;border-radius:50%;
          background:#16a34a;border:3.5px solid white;
          box-shadow:0 3px 10px rgba(22,163,74,0.45);
          display:flex;align-items:center;justify-content:center;
        ">
          <div style="width:6px;height:6px;border-radius:50%;background:white;"></div>
        </div>
        <div style="
          position:absolute;right:16px;top:-15px;
          background:white;color:#0f172a;
          font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
          font-size:11px;font-weight:700;
          padding:5px 11px;border-radius:10px;
          border:1px solid #e2e8f0;
          box-shadow:0 4px 16px rgba(15,23,42,0.12);
          white-space:nowrap;letter-spacing:-0.01em;
        ">${shortName}</div>
      </div>`,
  });
};

const createDestinationPinIcon = (name) => {
  const safeName = String(name || 'Destination').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const shortName = safeName.length > 26 ? `${safeName.slice(0, 26)}…` : safeName;
  return L.divIcon({
    className: '',
    iconSize: [0, 0],
    iconAnchor: [0, 0],
    popupAnchor: [0, -34],
    html: `
      <div style="position:relative;width:0;height:0;pointer-events:auto;">
        <!-- Exact anchor dot on the road -->
        <div style="
          position:absolute;left:-5px;top:-5px;
          width:10px;height:10px;border-radius:50%;
          background:white;border:2.5px solid #0f172a;
          box-shadow:0 2px 6px rgba(0,0,0,0.3);
        "></div>
        <!-- Red pin stem + badge head -->
        <div style="
          position:absolute;left:-1px;top:-22px;
          width:2px;height:17px;background:#dc2626;
        "></div>
        <div style="
          position:absolute;left:-13px;top:-42px;
          width:26px;height:26px;border-radius:50% 50% 50% 4px;
          transform:rotate(-45deg);
          background:#dc2626;border:2.5px solid white;
          box-shadow:0 4px 12px rgba(220,38,38,0.4);
          display:flex;align-items:center;justify-content:center;
        ">
          <div style="width:8px;height:8px;border-radius:2px;background:white;transform:rotate(45deg);"></div>
        </div>
        <!-- Crisp white floating label card -->
        <div style="
          position:absolute;left:18px;top:-42px;
          background:white;color:#0f172a;
          font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
          font-size:11px;font-weight:700;
          padding:6px 12px;border-radius:10px;
          border:1px solid #e2e8f0;
          box-shadow:0 4px 16px rgba(15,23,42,0.14);
          white-space:nowrap;letter-spacing:-0.01em;
        ">${shortName}</div>
      </div>`,
  });
};

// ─── Sleek Top-Down Rotating Ambulance SVG (Matches Screenshot 2) ───────────────
const createAmbulanceIcon = (bearing = 0) => L.divIcon({
  className: '',
  iconSize: [44, 44],
  iconAnchor: [22, 22],
  html: `
    <div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">
      <span style="
        position:absolute;inset:2px;border-radius:50%;
        background:rgba(37,99,235,0.22);
        animation:uberPing 2s cubic-bezier(0,0,0.2,1) infinite;
      "></span>
      <div style="
        position:relative;width:36px;height:36px;
        display:flex;align-items:center;justify-content:center;
        transform:rotate(${bearing}deg);
        transition:transform 0.35s ease-out;
        filter:drop-shadow(0 4px 8px rgba(15,23,42,0.35));
      ">
        <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 36 36">
          <!-- Vehicle shadow/body -->
          <rect x="9" y="3" width="18" height="30" rx="5" fill="#ffffff" stroke="#1e293b" stroke-width="1.6"/>
          <!-- Windshield -->
          <path d="M11.5 11.5 C11.5 9.2, 24.5 9.2, 24.5 11.5 L23.5 15 L12.5 15 Z" fill="#1e293b"/>
          <!-- Rear window -->
          <rect x="12.5" y="27.5" width="11" height="2.8" rx="1" fill="#334155"/>
          <!-- Roof light bar (emergency blue/red) -->
          <rect x="13" y="15.8" width="4.8" height="2" rx="0.8" fill="#2563eb"/>
          <rect x="18.2" y="15.8" width="4.8" height="2" rx="0.8" fill="#ef4444"/>
          <!-- Medical cross on roof -->
          <rect x="16.8" y="19.3" width="2.4" height="6.4" rx="0.5" fill="#ef4444"/>
          <rect x="14.8" y="21.3" width="6.4" height="2.4" rx="0.5" fill="#ef4444"/>
          <!-- Side mirrors -->
          <rect x="6.5" y="10.5" width="2.5" height="3.5" rx="1" fill="#475569"/>
          <rect x="27" y="10.5" width="2.5" height="3.5" rx="1" fill="#475569"/>
        </svg>
      </div>
    </div>`,
});

// ─── Uber Route Auto-Framing & Recenter Controller ─────────────────────────────
const MapViewportController = ({ fullRoute, originCoords, destCoords, displayPos }) => {
  const map = useMap();
  const [panned, setPanned] = useState(false);
  const lastFittedKeyRef = useRef('');
  const isProgrammaticMoveRef = useRef(false);

  const fitFullRoute = useCallback((duration = 0.8) => {
    const pts = (fullRoute && fullRoute.length > 1)
      ? [...fullRoute, originCoords, destCoords]
      : [originCoords, destCoords];
    const valid = pts.filter(p => p && isValidLatLng(p[0], p[1]));
    if (valid.length === 0) return;

    isProgrammaticMoveRef.current = true;
    if (valid.length === 1) {
      map.setView(valid[0], 14, { animate: true, duration });
    } else {
      const bounds = L.latLngBounds(valid);
      map.fitBounds(bounds, {
        paddingTopLeft: [125, 68],
        paddingBottomRight: [155, 62],
        maxZoom: 15,
        animate: true,
        duration,
      });
    }
    setTimeout(() => { isProgrammaticMoveRef.current = false; }, 950);
  }, [map, fullRoute, originCoords, destCoords]);

  // Mark manual user pan/drag so camera never fights user exploration
  useEffect(() => {
    const markUserInteraction = () => {
      if (!isProgrammaticMoveRef.current) {
        setPanned(true);
      }
    };
    map.on('dragstart', markUserInteraction);
    map.on('zoomstart', markUserInteraction);
    return () => {
      map.off('dragstart', markUserInteraction);
      map.off('zoomstart', markUserInteraction);
    };
  }, [map]);

  // Fit bounds when route geometry first arrives or changes
  useEffect(() => {
    const key = `${originCoords[0].toFixed(4)},${originCoords[1].toFixed(4)}-${destCoords[0].toFixed(4)},${destCoords[1].toFixed(4)}-${fullRoute?.length || 0}`;
    if (!panned && key !== lastFittedKeyRef.current) {
      lastFittedKeyRef.current = key;
      fitFullRoute(0.85);
    }
  }, [originCoords, destCoords, fullRoute, panned, fitFullRoute]);

  // Smoothly keep moving vehicle inside view when actively moving
  useEffect(() => {
    if (panned || !displayPos || !isValidLatLng(displayPos[0], displayPos[1])) return;
    try {
      const safeInner = map.getBounds().pad(-0.18);
      if (!safeInner.contains(displayPos)) {
        isProgrammaticMoveRef.current = true;
        map.panTo(displayPos, { animate: true, duration: 0.7 });
        setTimeout(() => { isProgrammaticMoveRef.current = false; }, 750);
      }
    } catch {
      // ignore if map not ready
    }
  }, [displayPos, panned, map]);

  if (!panned) return null;

  return (
    <button
      type="button"
      title="Re-center route & ambulance"
      onClick={() => {
        setPanned(false);
        fitFullRoute(0.75);
      }}
      style={{
        position: 'absolute', bottom: 18, right: 14, zIndex: 1000,
        width: 42, height: 42, borderRadius: '50%',
        background: 'white', boxShadow: '0 4px 16px rgba(15,23,42,0.18)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', border: '1px solid #e2e8f0',
      }}
    >
      <Navigation size={18} color="#2563eb" />
    </button>
  );
};

// ─── Clean White Organ Viability Countdown Pill (Top-Right) ────────────────────
const ViabilityOverlay = ({ organType = 'KIDNEY', missionStartedAt }) => {
  const totalHours = ORGAN_HOURS[organType] || 36;
  const fallbackStartRef = useRef(Date.now());
  const validStartMs = useMemo(() => {
    if (missionStartedAt) {
      const parsed = new Date(missionStartedAt).getTime();
      if (Number.isFinite(parsed)) return parsed;
    }
    return fallbackStartRef.current;
  }, [missionStartedAt]);

  const [hoursLeft, setHoursLeft] = useState(() =>
    Math.max(totalHours - (Date.now() - validStartMs) / 3_600_000, 0)
  );

  useEffect(() => {
    const compute = () => Math.max(totalHours - (Date.now() - validStartMs) / 3_600_000, 0);
    setHoursLeft(compute());
    const id = setInterval(() => setHoursLeft(compute()), 60_000);
    return () => clearInterval(id);
  }, [validStartMs, totalHours]);

  const pct   = (hoursLeft / totalHours) * 100;
  const color = pct > 50 ? '#16a34a' : pct > 25 ? '#d97706' : '#dc2626';
  const totalMins = Math.max(0, Math.round(hoursLeft * 60));
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;

  return (
    <div style={{
      position: 'absolute', top: 12, right: 12, zIndex: 550,
      background: 'rgba(255,255,255,0.95)', backdropFilter: 'blur(8px)',
      color: '#0f172a', padding: '6px 12px', borderRadius: 12,
      fontSize: 11.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 6,
      boxShadow: '0 4px 14px rgba(15,23,42,0.12)', border: '1px solid #e2e8f0',
      fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    }}>
      <span style={{ fontSize: 14 }}>{ORGAN_EMOJI[organType] || '🫀'}</span>
      <span style={{ width: 7, height: 7, borderRadius: '50%', background: color, display: 'inline-block' }} />
      <span style={{ color }}>{h}h {m}m left</span>
      <span style={{ color: '#94a3b8', fontSize: 10, fontWeight: 500 }}>/ {totalHours}h</span>
    </div>
  );
};

// ─── Floating Blue ETA Pill beside Ambulance (GPU translate3d, zero setState) ──
const EtaPill = ({ displayPos, etaMin, map }) => {
  const pillRef = useRef(null);
  const posLat = displayPos?.[0];
  const posLng = displayPos?.[1];
  const label = etaMin >= 60 ? `${Math.floor(etaMin / 60)}h ${etaMin % 60}m left` : `${etaMin} min left`;

  useEffect(() => {
    const el = pillRef.current;
    if (!el || !map || !Number.isFinite(posLat) || !Number.isFinite(posLng)) return;
    const updatePoint = () => {
      try {
        if (etaMin <= 0) {
          el.style.display = 'none';
          return;
        }
        const next = map.latLngToContainerPoint([posLat, posLng]);
        el.style.display = 'block';
        el.style.transform = `translate3d(${Math.round(next.x + 24)}px, ${Math.round(next.y - 14)}px, 0)`;
      } catch {
        // ignore if projection unavailable
      }
    };
    updatePoint();
    map.on('move zoom viewreset zoomanim moveend zoomend', updatePoint);
    return () => {
      map.off('move zoom viewreset zoomanim moveend zoomend', updatePoint);
    };
  }, [map, posLat, posLng, etaMin]);

  if (etaMin <= 0) return null;

  return (
    <div
      ref={pillRef}
      style={{
        position: 'absolute',
        left: 0,
        top: 0,
        display: 'none',
        zIndex: 600,
        background: '#2563eb',
        color: 'white',
        fontSize: 11,
        fontWeight: 700,
        padding: '4px 11px',
        borderRadius: 20,
        boxShadow: '0 4px 12px rgba(37,99,235,0.45)',
        whiteSpace: 'nowrap',
        pointerEvents: 'none',
        willChange: 'transform',
        fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      }}
    >
      {label}
    </div>
  );
};

// ─── Map Inner Layer with Uber Reveal Animation + Traffic Polylines ────────────
const MapInner = ({
  displayPos, fullRoute, traveledPath, remainingPath, originCoords, destCoords,
  originHosp, destHosp, bearing, gpsUnavailable, hasSimTelemetry, rawLivePos, etaMin, routeKey,
}) => {
  const map = useMap();
  const [mapReady, setMapReady] = useState(false);

  // Uber-style progressive route reveal animation (Origin -> Destination)
  const [revealRatio, setRevealRatio] = useState(1);
  const animatedKeyRef = useRef('');

  useEffect(() => {
    setMapReady(true);
  }, []);

  useEffect(() => {
    if (!routeKey || animatedKeyRef.current === routeKey) return;
    animatedKeyRef.current = routeKey;

    setRevealRatio(0);
    const startTime = performance.now();
    const duration = 750; // smooth 0.75s Uber route draw Origin -> Destination

    const iv = setInterval(() => {
      const t = Math.min(1, (performance.now() - startTime) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setRevealRatio(eased);
      if (t >= 1) {
        clearInterval(iv);
      }
    }, 16);

    const guardTimer = setTimeout(() => setRevealRatio(1), duration + 80);
    return () => {
      clearInterval(iv);
      clearTimeout(guardTimer);
    };
  }, [routeKey]);

  // Slice remainingPath dynamically during the initial reveal animation
  const animatedRemaining = (() => {
    if (!remainingPath || remainingPath.length < 2) return [];
    if (revealRatio >= 0.999) return remainingPath;
    const maxIdx = Math.max(2, Math.ceil(remainingPath.length * revealRatio));
    return remainingPath.slice(0, maxIdx);
  })();

  // Uber traffic style: main cobalt-blue route + final approach traffic highlights
  const remLen = animatedRemaining.length;
  const splitA = remLen > 3 ? Math.max(2, Math.floor(remLen * 0.55)) : remLen;
  const splitB = remLen > 4 ? Math.max(splitA, Math.floor(remLen * 0.80)) : remLen;
  const remClearSeg   = remLen > 1 ? animatedRemaining.slice(0, splitA + 1) : [];
  const remAmberSeg   = splitB > splitA ? animatedRemaining.slice(splitA, splitB + 1) : [];
  const remTrafficSeg = remLen > splitB + 1 ? animatedRemaining.slice(splitB) : [];

  const roundedBearing = Math.round(bearing || 0);
  const originPinIcon = useMemo(() => createOriginPinIcon(originHosp.name), [originHosp.name]);
  const destPinIcon   = useMemo(() => createDestinationPinIcon(destHosp.name), [destHosp.name]);
  const ambulanceIcon = useMemo(() => createAmbulanceIcon(roundedBearing), [roundedBearing]);

  return (
    <>
      <MapViewportController
        fullRoute={fullRoute}
        originCoords={originCoords}
        destCoords={destCoords}
        displayPos={displayPos}
      />

      {/* Origin labeled pin */}
      <Marker position={originCoords} icon={originPinIcon}>
        <Popup><strong>{originHosp.name}</strong><br />Dispatch Origin</Popup>
      </Marker>

      {/* Destination labeled pin */}
      <Marker position={destCoords} icon={destPinIcon}>
        <Popup><strong>{destHosp.name}</strong><br />Destination Hospital</Popup>
      </Marker>

      {/* Soft blue glow halo under active route (Screenshot 2 signature look) */}
      {animatedRemaining.length > 1 && (
        <Polyline
          positions={animatedRemaining}
          pathOptions={{ color: '#60a5fa', weight: 12, opacity: 0.28, lineCap: 'round', lineJoin: 'round' }}
        />
      )}

      {/* Leg 1: Traveled route (solid deep cobalt blue) */}
      {traveledPath && traveledPath.length > 1 && (
        <Polyline
          positions={traveledPath}
          pathOptions={{ color: '#1d4ed8', weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }}
        />
      )}

      {/* Leg 2: Main clear path (vivid blue + flowing light pulse) */}
      {remClearSeg.length > 1 && (
        <>
          <Polyline
            positions={remClearSeg}
            pathOptions={{ color: '#2563eb', weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' }}
          />
          <Polyline
            positions={remClearSeg}
            pathOptions={{
              color: '#93c5fd',
              weight: 3,
              opacity: 0.85,
              dashArray: '10, 18',
              lineCap: 'round',
              className: 'uber-route-pulse',
            }}
          />
        </>
      )}

      {/* Mid-route caution segment (amber over dark casing) */}
      {remAmberSeg.length > 1 && (
        <>
          <Polyline positions={remAmberSeg} pathOptions={{ color: '#1e293b', weight: 7, opacity: 0.75, lineCap: 'round' }} />
          <Polyline positions={remAmberSeg} pathOptions={{ color: '#f59e0b', weight: 4.5, opacity: 0.95, lineCap: 'round' }} />
        </>
      )}

      {/* Final approach congestion segment (red over dark casing, matching Screenshot 2) */}
      {remTrafficSeg.length > 1 && (
        <>
          <Polyline positions={remTrafficSeg} pathOptions={{ color: '#1e293b', weight: 7, opacity: 0.85, lineCap: 'round' }} />
          <Polyline positions={remTrafficSeg} pathOptions={{ color: '#ef4444', weight: 4.5, opacity: 0.98, lineCap: 'round' }} />
        </>
      )}

      {/* Smooth 60 FPS animated top-down ambulance marker */}
      <Marker position={displayPos} icon={ambulanceIcon} zIndexOffset={400}>
        <Popup closeButton={false}>
          <div style={{ fontFamily: '-apple-system,sans-serif', fontSize: 12, minWidth: 165 }}>
            <strong style={{ fontSize: 13 }}>🚑 Live Organ Transport</strong><br />
            <span style={{ color: gpsUnavailable ? '#64748b' : '#16a34a', fontWeight: 700 }}>
              {gpsUnavailable ? '⏳ Awaiting Live GPS' : hasSimTelemetry ? '🔵 Simulator Active' : '🟢 Live GPS Active'}
            </span><br />
            <span style={{ color: '#6b7280' }}>
              {displayPos[0].toFixed(5)}° N, {displayPos[1].toFixed(5)}° E
            </span><br />
            <span>🌡 {rawLivePos?.temperature ?? 4.0}°C</span>
          </div>
        </Popup>
      </Marker>

      {/* Floating blue ETA pill beside ambulance */}
      {mapReady && <EtaPill displayPos={displayPos} etaMin={etaMin} map={map} />}
    </>
  );
};

// ─── Main InteractiveLiveMap Component ─────────────────────────────────────────
const InteractiveLiveMap = ({
  originName,
  destinationName,
  originAddress,
  destinationAddress,
  liveTelemetry,
  originHospitalData,
  destHospitalData,
  organType = 'KIDNEY',
  missionStartedAt,
  onRouteMetrics,
}) => {
  const sim = useSimulatorContext();
  const tileConfig = resolveTileConfig();

  // Base synchronous coordinate resolver
  const resolveHospitalSync = useCallback((hospitalData, name, addrStr) => {
    if (hospitalData?.geoLocation?.coordinates?.length === 2) {
      const [lng, lat] = hospitalData.geoLocation.coordinates;
      if (isValidLatLng(lat, lng)) {
        return { lat: Number(lat), lng: Number(lng), name: hospitalData.name || name || 'Origin Hospital', exact: true };
      }
    }
    if (hospitalData && isValidLatLng(hospitalData.lat, hospitalData.lng)) {
      return { lat: Number(hospitalData.lat), lng: Number(hospitalData.lng), name: hospitalData.name || name || 'Hospital', exact: true };
    }
    const knownCoords = getKnownHospitalCoordinates(name, addrStr);
    if (knownCoords) {
      return { lat: knownCoords.lat, lng: knownCoords.lng, name: name || 'Hospital', exact: true };
    }
    const found = lookupHospitalByFuzzyName(name);
    if (found && isValidLatLng(found.lat, found.lng)) {
      return { ...found, name: found.name || name, exact: true };
    }
    const cityHint = extractCityHint(addrStr || name);
    if (cityHint) {
      const cityCoords = getCityCoordinates(cityHint);
      return { lat: cityCoords.lat, lng: cityCoords.lng, name: name || 'Hospital', exact: false };
    }
    return { lat: 20.5937, lng: 78.9629, name: name || 'Hospital', exact: false };
  }, []);

  const syncOrigin = useMemo(
    () => resolveHospitalSync(originHospitalData, originName, originAddress),
    [resolveHospitalSync, originHospitalData, originName, originAddress]
  );
  const syncDest = useMemo(
    () => resolveHospitalSync(destHospitalData, destinationName, destinationAddress),
    [resolveHospitalSync, destHospitalData, destinationName, destinationAddress]
  );

  const [geocodedOrigin, setGeocodedOrigin] = useState(null);
  const [geocodedDest, setGeocodedDest]     = useState(null);

  // Async Nominatim fallback ONLY if exact DB/registry coords weren't found
  useEffect(() => {
    let active = true;
    const geocodeAddress = async (name, addrStr, setter) => {
      const query = [name, addrStr].filter(Boolean).join(', ');
      if (!query || query.length < 4) return;

      if (geocodeCache.has(query)) {
        if (active) setter(geocodeCache.get(query));
        return;
      }
      const lsKey = `geo_v1_${query.toLowerCase().slice(0, 80)}`;
      try {
        const saved = localStorage.getItem(lsKey);
        if (saved) {
          const parsed = JSON.parse(saved);
          if (isValidLatLng(parsed?.lat, parsed?.lng)) {
            geocodeCache.set(query, parsed);
            if (active) setter(parsed);
            return;
          }
        }
      } catch {
        // ignore storage restrictions
      }

      try {
        const res = await fetch(
          `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=in&q=${encodeURIComponent(query)}`,
          { signal: AbortSignal.timeout(5000) }
        );
        const items = await res.json();
        if (Array.isArray(items) && items[0]?.lat && items[0]?.lon) {
          const coord = { lat: Number(items[0].lat), lng: Number(items[0].lon), name, exact: true };
          geocodeCache.set(query, coord);
          try { localStorage.setItem(lsKey, JSON.stringify(coord)); } catch { /* ignore */ }
          if (active) setter(coord);
          return;
        }
      } catch {
        // silent fallback to sync city coords
      }
      if (active) setter(null);
    };

    if (!syncOrigin.exact) {
      geocodeAddress(originName, originAddress, setGeocodedOrigin);
    } else {
      setGeocodedOrigin(null);
    }
    if (!syncDest.exact) {
      geocodeAddress(destinationName, destinationAddress, setGeocodedDest);
    } else {
      setGeocodedDest(null);
    }
    return () => { active = false; };
  }, [originName, destinationName, originAddress, destinationAddress, syncOrigin.exact, syncDest.exact]);

  const originHosp = useMemo(() => geocodedOrigin || syncOrigin, [geocodedOrigin, syncOrigin]);
  const destHosp   = useMemo(() => geocodedDest || syncDest, [geocodedDest, syncDest]);

  // GPS source priority:
  // 1. Live ESP32 hardware telemetry
  // 2. Active IoT Simulator telemetry
  // 3. Dispatch origin hospital (keeps route & vehicle together on standby!)
  const hasLiveTelemetry = !!(liveTelemetry && isValidLatLng(liveTelemetry.lat, liveTelemetry.lng));
  const hasSimTelemetry  = !!(sim?.telemetry && isValidLatLng(sim.telemetry.lat, sim.telemetry.lng) && sim?.running);
  const gpsUnavailable   = !hasLiveTelemetry && !hasSimTelemetry;

  const rawLivePos = useMemo(() => {
    if (hasLiveTelemetry) return liveTelemetry;
    if (hasSimTelemetry) return sim.telemetry;
    return { lat: originHosp.lat, lng: originHosp.lng };
  }, [hasLiveTelemetry, hasSimTelemetry, liveTelemetry, sim?.telemetry, originHosp.lat, originHosp.lng]);

  const {
    displayPos,
    bearing,
    computedSpeedKmh,
    fullRoute,
    traveledPath,
    remainingPath,
    routeMetrics,
    originCoords,
    destCoords,
  } = useLiveRoutePipeline({
    origin: originHosp,
    destination: destHosp,
    rawLivePos,
    lerpDuration: 2900,
  });

  // Notify parent modal only when derived metrics meaningfully change
  const lastSentMetricsRef = useRef('');
  useEffect(() => {
    if (!onRouteMetrics || !(routeMetrics?.remainingMin > 0)) return;
    const key = `${routeMetrics.routeKey}|${routeMetrics.remainingMin}|${routeMetrics.durationMin}|${computedSpeedKmh}`;
    if (lastSentMetricsRef.current === key) return;
    lastSentMetricsRef.current = key;
    onRouteMetrics({ ...routeMetrics, computedSpeedKmh });
  }, [onRouteMetrics, routeMetrics, computedSpeedKmh]);

  const fallbackKm = haversineDistanceKm(originCoords[0], originCoords[1], destCoords[0], destCoords[1]);
  const etaMin = routeMetrics?.remainingMin > 0
    ? routeMetrics.remainingMin
    : Math.max(1, Math.round((fallbackKm / 45) * 60));

  const defaultCenter = [(originHosp.lat + destHosp.lat) / 2, (originHosp.lng + destHosp.lng) / 2];

  return (
    <div className="uber-live-map-root" style={{ width: '100%', height: '100%', minHeight: 490, position: 'relative', background: '#f1f5f9' }}>
      {/* Subtle bottom-left status indicator — zero clash with top route or viability badge */}
      <div style={{
        position: 'absolute', bottom: 14, left: 12, zIndex: 550,
        background: 'rgba(255,255,255,0.92)', backdropFilter: 'blur(8px)',
        color: '#334155', padding: '5px 12px', borderRadius: 20,
        fontSize: 11, fontWeight: 600, display: 'flex', alignItems: 'center', gap: 6,
        boxShadow: '0 2px 10px rgba(15,23,42,0.12)', border: '1px solid #e2e8f0',
        fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
      }}>
        <span style={{
          width: 7, height: 7, borderRadius: '50%',
          background: gpsUnavailable ? '#f59e0b' : hasSimTelemetry ? '#2563eb' : '#16a34a',
          display: 'inline-block',
        }} />
        {gpsUnavailable ? 'Awaiting Live GPS · At Origin' : hasSimTelemetry ? 'Simulator GPS Active' : 'Live GPS Tracking'}
      </div>

      {/* Organ viability countdown pill — top-right */}
      <ViabilityOverlay organType={organType} missionStartedAt={missionStartedAt} />

      <style>{`
        .uber-live-map-root .leaflet-container {
          font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif !important;
          background: #eef2f6 !important;
        }
        .uber-live-map-root .leaflet-control-zoom {
          border: 1px solid #e2e8f0 !important;
          border-radius: 12px !important;
          overflow: hidden;
          box-shadow: 0 4px 14px rgba(15,23,42,0.12) !important;
        }
        .uber-live-map-root .leaflet-control-zoom a {
          width: 34px !important;
          height: 34px !important;
          line-height: 34px !important;
          color: #1e293b !important;
          background: rgba(255,255,255,0.96) !important;
          font-weight: 700 !important;
          border-color: #f1f5f9 !important;
        }
        .uber-live-map-root .leaflet-control-zoom a:hover {
          background: #f8fafc !important;
          color: #2563eb !important;
        }
        .uber-live-map-root .leaflet-popup-content-wrapper,
        .uber-live-map-root .leaflet-popup-tip {
          background: #ffffff !important;
          color: #0f172a !important;
          border: 1px solid #e2e8f0 !important;
          box-shadow: 0 8px 24px rgba(15,23,42,0.14) !important;
          border-radius: 12px !important;
        }
        .uber-route-pulse {
          animation: uberDashFlow 1.6s linear infinite;
        }
        @keyframes uberDashFlow {
          from { stroke-dashoffset: 56; }
          to   { stroke-dashoffset: 0; }
        }
        @keyframes uberPing {
          0%   { transform: scale(0.95); opacity: 0.45; }
          70%  { transform: scale(1.65); opacity: 0; }
          100% { transform: scale(1.65); opacity: 0; }
        }
      `}</style>

      <MapContainer
        center={defaultCenter}
        zoom={12}
        scrollWheelZoom={true}
        zoomControl={true}
        style={{ width: '100%', height: '100%', minHeight: 490 }}
      >
        {/* Crisp Uber-style Light Gray Base Tiles (Zero API key required) */}
        <TileLayer
          attribution={tileConfig.attribution}
          url={tileConfig.baseUrl}
          maxNativeZoom={tileConfig.maxNativeZoom}
          maxZoom={19}
        />
        {/* Optional subtle street & district reference labels */}
        {tileConfig.refUrl && (
          <TileLayer
            url={tileConfig.refUrl}
            maxNativeZoom={tileConfig.maxNativeZoom}
            maxZoom={19}
            opacity={0.72}
          />
        )}

        <MapInner
          displayPos={displayPos}
          fullRoute={fullRoute}
          traveledPath={traveledPath}
          remainingPath={remainingPath}
          originCoords={originCoords}
          destCoords={destCoords}
          originHosp={originHosp}
          destHosp={destHosp}
          bearing={bearing}
          gpsUnavailable={gpsUnavailable}
          hasSimTelemetry={hasSimTelemetry}
          rawLivePos={rawLivePos}
          etaMin={etaMin}
          routeKey={routeMetrics?.routeKey || ''}
        />
      </MapContainer>
    </div>
  );
};

export default InteractiveLiveMap;
