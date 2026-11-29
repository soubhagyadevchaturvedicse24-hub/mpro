import React, { useEffect, useState } from 'react';
import { MapContainer, TileLayer, Marker, Polyline, Popup, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Navigation } from 'lucide-react';
import { useSimulatorContext } from '../../../context/SimulatorContext';
import { getHospitalByName } from '../../../data/hospitals';
import { useLiveRoutePipeline } from '../../../hooks/useLiveRoutePipeline';

// ─── Organ cold-ischemia hours ─────────────────────────────────────────────────
const ORGAN_HOURS = { KIDNEY: 36, LIVER: 12, HEART: 6, LUNGS: 8, PANCREAS: 18, CORNEA: 336 };
const ORGAN_EMOJI = { KIDNEY: '🫘', LIVER: '🫀', HEART: '❤️', LUNGS: '🫁', PANCREAS: '🧬', CORNEA: '👁️' };

// ─── Uber-style hospital label marker ─────────────────────────────────────────
const createHospitalLabelIcon = (name, color = '#22c55e') => L.divIcon({
  className: '',
  html: `
    <div style="display:flex;flex-direction:column;align-items:center;white-space:nowrap;">
      <div style="
        background:${color};
        color:white;
        font-size:11px;
        font-weight:800;
        font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;
        padding:5px 10px;
        border-radius:8px;
        box-shadow:0 3px 12px rgba(0,0,0,0.25);
        white-space:nowrap;
        max-width:180px;
        overflow:hidden;
        text-overflow:ellipsis;
        letter-spacing:-0.01em;
      ">${name.length > 22 ? name.slice(0, 22) + '…' : name}</div>
      <div style="
        width:0;height:0;
        border-left:7px solid transparent;
        border-right:7px solid transparent;
        border-top:8px solid ${color};
        margin-top:-1px;
      "></div>
      <div style="
        width:14px;height:14px;border-radius:50%;
        background:${color};border:3px solid white;
        box-shadow:0 2px 8px rgba(0,0,0,0.3);
        margin-top:2px;
      "></div>
    </div>`,
  iconSize: [1, 1],
  iconAnchor: [90, 54],
  popupAnchor: [0, -58],
});

// ─── Rotating ambulance marker ─────────────────────────────────────────────────
const createAmbulanceIcon = (bearing = 0) => L.divIcon({
  className: '',
  html: `
    <div style="position:relative;width:50px;height:50px;">
      <span style="
        position:absolute;inset:0;border-radius:50%;
        background:rgba(37,99,235,0.3);
        animation:ping 1.8s cubic-bezier(0,0,0.2,1) infinite;
      "></span>
      <div style="
        position:relative;width:50px;height:50px;
        background:white;border:3px solid #2563eb;border-radius:50%;
        display:flex;align-items:center;justify-content:center;
        box-shadow:0 4px 20px rgba(37,99,235,0.45);
        transform:rotate(${bearing}deg);
        transition:transform 0.4s ease-out;
      ">
        <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"
          fill="none" stroke="#2563eb" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M10 10H6"/>
          <path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/>
          <path d="M19 18h2a1 1 0 0 0 1-1v-3.28a1 1 0 0 0-.3-.7l-4.2-4.2a1 1 0 0 0-.7-.3H14"/>
          <circle cx="7" cy="18" r="2"/>
          <circle cx="17" cy="18" r="2"/>
        </svg>
      </div>
    </div>`,
  iconSize: [50, 50],
  iconAnchor: [25, 25],
});

// ─── Recenter FAB ──────────────────────────────────────────────────────────────
const RecenterFAB = ({ displayPos }) => {
  const map = useMap();
  const [panned, setPanned] = useState(false);
  useEffect(() => {
    const onDrag = () => setPanned(true);
    map.on('dragstart', onDrag);
    return () => map.off('dragstart', onDrag);
  }, [map]);
  if (!panned) return null;
  return (
    <div
      title="Re-center on ambulance"
      onClick={() => { map.panTo(displayPos, { animate: true, duration: 0.8 }); setPanned(false); }}
      style={{
        position: 'absolute', bottom: 24, right: 12, zIndex: 1000,
        width: 42, height: 42, borderRadius: '50%',
        background: 'white', boxShadow: '0 2px 14px rgba(0,0,0,0.22)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        cursor: 'pointer', border: '2px solid #e2e8f0',
      }}
    >
      <Navigation size={18} color="#2563eb" />
    </div>
  );
};

// ─── Auto pan to displayPos ────────────────────────────────────────────────────
const MapRecenter = ({ center }) => {
  const map = useMap();
  useEffect(() => {
    if (center && center[0] && center[1]) {
      map.panTo(center, { animate: true, duration: 1.0 });
    }
  }, [center, map]);
  return null;
};

// ─── Viability countdown overlay ───────────────────────────────────────────────
const ViabilityOverlay = ({ organType = 'KIDNEY', missionStartedAt }) => {
  const totalHours = ORGAN_HOURS[organType] || 36;
  const startMs    = missionStartedAt ? new Date(missionStartedAt).getTime() : Date.now();

  const computeLeft = () => Math.max(totalHours - (Date.now() - startMs) / 3_600_000, 0);
  const [hoursLeft, setHoursLeft] = useState(computeLeft);

  useEffect(() => {
    const computeLeftFn = () => Math.max(totalHours - (Date.now() - startMs) / 3_600_000, 0);
    const id = setInterval(() => setHoursLeft(computeLeftFn()), 60_000);
    return () => clearInterval(id);
  }, [startMs, totalHours]);

  const pct   = (hoursLeft / totalHours) * 100;
  const color = pct > 50 ? '#16a34a' : pct > 25 ? '#d97706' : '#dc2626';
  const h = Math.floor(hoursLeft);
  const m = Math.round((hoursLeft - h) * 60);

  return (
    <div style={{
      position: 'absolute', top: 10, right: 10, zIndex: 500,
      background: 'rgba(15,23,42,0.85)', backdropFilter: 'blur(8px)',
      color: 'white', padding: '7px 14px', borderRadius: 12,
      fontSize: 12, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 8,
      boxShadow: '0 2px 16px rgba(0,0,0,0.3)', border: `1.5px solid ${color}55`,
      fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    }}>
      <span style={{ fontSize: 16 }}>{ORGAN_EMOJI[organType] || '🫀'}</span>
      <span style={{ color }}>{h}h {m}m left</span>
      <span style={{ color: '#64748b', fontSize: 10, fontWeight: 400 }}>/ {totalHours}h limit</span>
    </div>
  );
};

// ─── ETA pill on the ambulance marker ─────────────────────────────────────────
// Rendered as a Leaflet DivOverlay via Tooltip inside Marker Popup is noisy,
// so we render it as a plain absolute-positioned div over the map.
// We track the ambulance lat/lng → pixel conversion via useMap().
const EtaPill = ({ displayPos, etaMin, map }) => {
  const [point, setPoint] = useState(null);

  useEffect(() => {
    if (!map || !displayPos) return;
    const updatePoint = () => {
      try {
        const p = map.latLngToContainerPoint(displayPos);
        setPoint(p);
      } catch {}
    };
    updatePoint();
    map.on('move zoom viewreset', updatePoint);
    return () => map.off('move zoom viewreset', updatePoint);
  }, [map, displayPos]);

  if (!point || etaMin <= 0) return null;
  return (
    <div style={{
      position: 'absolute',
      left: point.x + 28,
      top: point.y - 18,
      zIndex: 600,
      background: '#1d4ed8',
      color: 'white',
      fontSize: 11,
      fontWeight: 700,
      padding: '4px 10px',
      borderRadius: 20,
      boxShadow: '0 2px 10px rgba(29,78,216,0.5)',
      whiteSpace: 'nowrap',
      pointerEvents: 'none',
      fontFamily: '-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif',
    }}>
      {etaMin} min left
    </div>
  );
};

// Map inner component that can access map instance
const MapInner = ({ displayPos, traveledPath, remainingPath, originCoords, destCoords,
  originHosp, destHosp, bearing, gpsUnavailable, hasSimTelemetry, rawLivePos, etaMin }) => {
  const map = useMap();
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    setMapReady(true);
  }, []);

  // Traffic segments
  const remThird = remainingPath && remainingPath.length > 1
    ? Math.max(1, Math.floor(remainingPath.length / 3)) : 0;
  const remSeg1 = remThird > 0 ? remainingPath.slice(0, remThird + 1) : [];
  const remSeg2 = remThird > 0 ? remainingPath.slice(remThird, 2 * remThird + 1) : [];
  const remSeg3 = remThird > 0 ? remainingPath.slice(2 * remThird) : [];

  const originLabelIcon = createHospitalLabelIcon(originHosp.name, '#16a34a', true);
  const destLabelIcon   = createHospitalLabelIcon(destHosp.name, '#dc2626', false);
  const ambulanceIcon   = createAmbulanceIcon(bearing);

  return (
    <>
      <MapRecenter center={displayPos} />
      <RecenterFAB displayPos={displayPos} />

      {/* Origin labeled marker */}
      <Marker position={originCoords} icon={originLabelIcon}>
        <Popup><strong>{originHosp.name}</strong><br />Dispatch Origin</Popup>
      </Marker>

      {/* Destination labeled marker */}
      <Marker position={destCoords} icon={destLabelIcon}>
        <Popup><strong>{destHosp.name}</strong><br />Destination</Popup>
      </Marker>

      {/* Leg 1: Traveled — thick blue solid */}
      {traveledPath && traveledPath.length > 1 && (
        <Polyline positions={traveledPath} color="#2563eb" weight={6} opacity={1} />
      )}

      {/* Leg 2: Remaining — 3-segment traffic colors */}
      {remSeg1.length > 1 && <Polyline positions={remSeg1} color="#22c55e" weight={5} opacity={0.9} />}
      {remSeg2.length > 1 && <Polyline positions={remSeg2} color="#f59e0b" weight={5} opacity={0.9} />}
      {remSeg3.length > 1 && <Polyline positions={remSeg3} color="#ef4444" weight={5} opacity={0.9} />}

      {/* Ambulance live marker */}
      <Marker position={displayPos} icon={ambulanceIcon}>
        <Popup closeButton={false}>
          <div style={{ fontFamily: '-apple-system,sans-serif', fontSize: 12, minWidth: 160 }}>
            <strong style={{ fontSize: 13 }}>🚑 Live Transport</strong><br />
            <span style={{ color: gpsUnavailable ? '#dc2626' : '#16a34a', fontWeight: 700 }}>
              {gpsUnavailable ? '📡 GPS Unavailable' : hasSimTelemetry ? '🔵 Simulator Active' : '🟢 Live GPS'}
            </span><br />
            <span style={{ color: '#6b7280' }}>
              {displayPos[0].toFixed(5)}° N, {displayPos[1].toFixed(5)}° E
            </span><br />
            <span>🌡 {rawLivePos?.temperature || 4.0}°C</span>
          </div>
        </Popup>
      </Marker>

      {/* ETA pill floating next to ambulance */}
      {mapReady && <EtaPill displayPos={displayPos} etaMin={etaMin} map={map} />}
    </>
  );
};

// ─── Main component ────────────────────────────────────────────────────────────
const InteractiveLiveMap = ({
  originName, destinationName, liveTelemetry,
  originHospitalData, destHospitalData,
  organType = 'KIDNEY', missionStartedAt,
}) => {
  const sim = useSimulatorContext();

  const resolveHospital = (hospitalData, name) => {
    if (hospitalData?.geoLocation?.coordinates?.length === 2) {
      const [lng, lat] = hospitalData.geoLocation.coordinates;
      if (lat && lng && !(lat === 0 && lng === 0))
        return { lat, lng, name: hospitalData.name || name || 'Hospital', address: typeof hospitalData.address === 'string' ? hospitalData.address : '' };
    }
    if (hospitalData?.lat && hospitalData?.lng)
      return { lat: hospitalData.lat, lng: hospitalData.lng, name: hospitalData.name || name || 'Hospital', address: '' };
    const found = getHospitalByName(name);
    if (found?.lat && found?.lng) return found;
    return { lat: 20.5937, lng: 78.9629, name: name || 'Hospital' };
  };

  const originHosp = resolveHospital(originHospitalData, originName);
  const destHosp   = resolveHospital(destHospitalData, destinationName);

  const hasLiveTelemetry = !!(liveTelemetry?.lat && liveTelemetry?.lng);
  const hasSimTelemetry  = !!(sim?.telemetry?.lat && sim?.telemetry?.lng && sim?.running);
  const gpsUnavailable   = !hasLiveTelemetry && !hasSimTelemetry;

  const SSIPMT_RAIPUR = { lat: 21.1348, lng: 81.6686 };
  const rawLivePos = hasLiveTelemetry ? liveTelemetry : hasSimTelemetry ? sim.telemetry : SSIPMT_RAIPUR;

  const { displayPos, bearing, traveledPath, remainingPath, originCoords, destCoords } =
    useLiveRoutePipeline({ origin: originHosp, destination: destHosp, rawLivePos, lerpDuration: 2000 });

  // ETA from remaining path distance (60 km/h avg)
  const haversineKm = (lat1, lng1, lat2, lng2) => {
    const R = 6371, dLat = (lat2 - lat1) * Math.PI / 180, dLon = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  };
  const pathKm = remainingPath && remainingPath.length > 1
    ? remainingPath.reduce((d, p, i) => i === 0 ? 0 : d + haversineKm(remainingPath[i - 1][0], remainingPath[i - 1][1], p[0], p[1]), 0)
    : 0;
  const etaMin = pathKm > 0 ? Math.max(1, Math.round((pathKm / 60) * 60)) : 0;

  const defaultCenter = [(originHosp.lat + destHosp.lat) / 2, (originHosp.lng + destHosp.lng) / 2];

  return (
    <div style={{ width: '100%', height: '100%', minHeight: 480, position: 'relative' }}>
      {/* GPS lost banner */}
      {gpsUnavailable && (
        <div style={{
          position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)',
          zIndex: 500, background: 'rgba(220,38,38,0.9)', color: 'white',
          padding: '5px 14px', borderRadius: 20, fontSize: 11, fontWeight: 700,
          display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap',
          boxShadow: '0 2px 12px rgba(0,0,0,0.25)', backdropFilter: 'blur(4px)',
        }}>
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#fca5a5', display: 'inline-block' }} />
          📡 GPS Signal Lost — Showing base location
        </div>
      )}

      {/* Organ viability */}
      <ViabilityOverlay organType={organType} missionStartedAt={missionStartedAt} />

      <style>{`
        .leaflet-container { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif !important; }
        @keyframes ping {
          0%, 100% { transform: scale(1); opacity: 0.4; }
          50% { transform: scale(1.6); opacity: 0; }
        }
      `}</style>

      <MapContainer
        center={defaultCenter}
        zoom={6}
        scrollWheelZoom={true}
        zoomControl={true}
        style={{ width: '100%', height: '100%', minHeight: 480 }}
      >
        {/* Light Uber-style tiles — Carto Positron (clean, no dark colours) */}
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>'
          url="https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png"
          maxZoom={19}
        />

        <MapInner
          displayPos={displayPos}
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
        />
      </MapContainer>
    </div>
  );
};

export default InteractiveLiveMap;
