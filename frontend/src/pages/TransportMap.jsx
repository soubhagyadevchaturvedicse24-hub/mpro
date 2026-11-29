import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, Circle, useMap } from 'react-leaflet';
import L from 'leaflet';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Activity, Thermometer, Battery, Navigation,
  AlertTriangle, CheckCircle2, MapPin, RefreshCw,
  Cpu, Play, Square, RotateCcw, Lock, Unlock,
  Wifi, WifiOff, X, ChevronUp, Truck, Radio
} from 'lucide-react';
import { getMissions, getLiveMission } from '../services/api';
import { useSocket } from '../context/SocketContext';
import { useSimulatorContext } from '../context/SimulatorContext';
import { useLiveRoutePipeline } from '../hooks/useLiveRoutePipeline';
import { getHospitalByName, getKnownHospitalCoordinates } from '../data/hospitals';
import styles from './TransportMap.module.css';

// ═══════════════════════════════════════════════════
// Leaflet icon setup
// ═══════════════════════════════════════════════════
delete L.Icon.Default.prototype._getIconUrl;
L.Icon.Default.mergeOptions({
  iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
  iconUrl:       'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
  shadowUrl:     'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
});

/* SVG-based pulsing icon for the moving transport box */
const makeBoxIcon = (status) => {
  const col = status === 'CRITICAL' ? '#f87171' : status === 'WARNING' ? '#fbbf24' : '#22d3a0';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36">
    <circle cx="18" cy="18" r="16" fill="${col}" opacity="0.15">
      <animate attributeName="r" values="14;18;14" dur="2s" repeatCount="indefinite"/>
      <animate attributeName="opacity" values="0.2;0.05;0.2" dur="2s" repeatCount="indefinite"/>
    </circle>
    <circle cx="18" cy="18" r="10" fill="${col}" stroke="white" stroke-width="2.5"/>
    <circle cx="18" cy="18" r="3.5" fill="white"/>
  </svg>`;
  return new L.DivIcon({
    html: svg,
    className: '',
    iconSize:   [36, 36],
    iconAnchor: [18, 18],
  });
};

/* Rotating top-down ambulance icon — rotates to match bearing */
const makeAmbulanceIcon = (bearing = 0, status) => {
  const col = status === 'CRITICAL' ? '#f87171' : status === 'WARNING' ? '#fbbf24' : '#22d3a0';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">
    <g transform="rotate(${bearing}, 22, 22)">
      <!-- Pulsing glow ring -->
      <circle cx="22" cy="22" r="20" fill="${col}" opacity="0.12">
        <animate attributeName="r" values="16;21;16" dur="2s" repeatCount="indefinite"/>
        <animate attributeName="opacity" values="0.18;0.04;0.18" dur="2s" repeatCount="indefinite"/>
      </circle>
      <!-- Ambulance body (top-down) -->
      <rect x="13" y="8" width="18" height="28" rx="4" fill="${col}" stroke="white" stroke-width="2"/>
      <!-- Direction arrow at top -->
      <polygon points="22,4 17,12 27,12" fill="white" opacity="0.9"/>
      <!-- Red cross -->
      <rect x="19.5" y="16" width="5" height="12" rx="1" fill="white"/>
      <rect x="15.5" y="20" width="13" height="4" rx="1" fill="white"/>
      <!-- Wheels -->
      <rect x="10" y="12" width="4" height="6" rx="1.5" fill="#1e293b"/>
      <rect x="30" y="12" width="4" height="6" rx="1.5" fill="#1e293b"/>
      <rect x="10" y="26" width="4" height="6" rx="1.5" fill="#1e293b"/>
      <rect x="30" y="26" width="4" height="6" rx="1.5" fill="#1e293b"/>
    </g>
  </svg>`;
  return new L.DivIcon({
    html: svg,
    className: '',
    iconSize:   [44, 44],
    iconAnchor: [22, 22],
  });
};

/* Inline haversine for ETA calculation */
const haversineKm = (lat1, lng1, lat2, lng2) => {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lng2 - lng1) * Math.PI / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
};

const computePathKm = (path) => {
  let d = 0;
  for (let i = 1; i < path.length; i++) {
    d += haversineKm(path[i - 1][0], path[i - 1][1], path[i][0], path[i][1]);
  }
  return d;
};

const HospitalIcon = (color) => new L.DivIcon({
  html: `<div style="width:14px;height:14px;border-radius:3px;background:${color};border:2px solid white;box-shadow:0 0 8px ${color};"></div>`,
  className: '',
  iconSize:   [14, 14],
  iconAnchor: [7, 7],
});

/* Auto-fit map bounds to include origin, destination, and current position */
const MapBounds = ({ points }) => {
  const map = useMap();
  const lastKeyRef = useRef('');
  useEffect(() => {
    if (points && points.length > 0) {
      const valid = points.filter(p => p && (p[0] !== 0 || p[1] !== 0));
      const key = valid.slice(0, 2).map(p => `${p[0].toFixed(3)},${p[1].toFixed(3)}`).join('|');
      if (!key || key === lastKeyRef.current) return;
      lastKeyRef.current = key;
      if (valid.length > 1) {
        const bounds = L.latLngBounds(valid);
        map.fitBounds(bounds, { padding: [55, 55], maxZoom: 14, animate: true, duration: 0.9 });
      } else if (valid.length === 1) {
        map.setView(valid[0], 11, { animate: true, duration: 0.9 });
      }
    }
  }, [points, map]);
  return null;
};

/* Safely extract string from potentially-populated MongoDB object */
const safeStr = (val, fallback = '—') => {
  if (val === null || val === undefined) return fallback;
  if (typeof val === 'string') return val || fallback;
  if (typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (typeof val === 'object' && !Array.isArray(val)) {
    return val.name || val.missionId || val.deviceId || val._id?.toString() || fallback;
  }
  return fallback;
};

/* Get status color */
const statusColor = (s) => {
  if (!s) return '#9090b0';
  const up = String(s).toUpperCase();
  if (up === 'IN_TRANSIT' || up === 'DISPATCHED') return '#22d3a0';
  if (up === 'COMPLETED') return '#a78bfa';
  if (up === 'CANCELLED') return '#f87171';
  if (up === 'PENDING') return '#fbbf24';
  return '#60a5fa';
};

// ═══════════════════════════════════════════════════
// Simulator Overlay Component
// ═══════════════════════════════════════════════════
const SimulatorOverlay = ({ onClose }) => {
  const sim = useSimulatorContext();
  if (!sim) return null;

  const tempColor = sim.currentTemp > 8 ? '#ef4444' : sim.currentTemp > 6 ? '#f59e0b' : '#34d399';
  const batColor = sim.currentBattery < 20 ? '#ef4444' : '#34d399';
  const tempPct = Math.min((sim.currentTemp / 15) * 100, 100);
  const batPct = Math.min(sim.currentBattery, 100);

  return (
    <motion.div
      className={styles.simOverlay}
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', stiffness: 300, damping: 30 }}
    >
      {/* Header */}
      <div className={styles.simHeader}>
        <Cpu size={16} style={{ color: '#fbbf24' }} />
        <span className={styles.simTitle}>IoT Simulator Panel</span>
        {sim.connected === true && (
          <span className={`${styles.connBadge} ${styles.connOnline}`}><Wifi size={10} /> Live</span>
        )}
        {sim.connected === false && (
          <span className={`${styles.connBadge} ${styles.connOffline}`}><WifiOff size={10} /> Offline</span>
        )}
        <button className={styles.simClose} onClick={onClose}><X size={12} /> Close</button>
      </div>

      <div className={styles.simControls}>
        {/* Left: Controls */}
        <div className={styles.simSection}>
          {/* Start/Stop/Reset buttons */}
          <div style={{ display: 'flex', gap: '6px', marginBottom: '6px' }}>
            {!sim.running ? (
              <button className={`${styles.simBtn} ${styles.simBtnStart}`} onClick={() => sim.start()}>
                <Play size={12} fill="#0f172a" /> Start Telemetry
              </button>
            ) : (
              <button className={`${styles.simBtn} ${styles.simBtnStop}`} onClick={sim.stop}>
                <Square size={12} fill="#fff" /> Stop
              </button>
            )}
            <button className={`${styles.simBtn} ${styles.simBtnReset}`} onClick={sim.reset}>
              <RotateCcw size={12} /> Reset
            </button>
          </div>

          {/* Temp Slider */}
          <div className={styles.simSliderGroup}>
            <div className={styles.simSliderLabel}>
              <span><Thermometer size={11} style={{ color: tempColor }} /> Temperature</span>
              <span className={styles.simSliderVal} style={{ color: tempColor }}>{sim.currentTemp}°C</span>
            </div>
            <input
              type="range" min="0" max="15" step="0.5"
              value={sim.currentTemp}
              onChange={e => sim.overrideTemp(parseFloat(e.target.value))}
              disabled={!sim.running}
              className={styles.simSlider}
              style={{ accentColor: tempColor }}
            />
            <div className={styles.simGaugeTrack}>
              <div className={styles.simGaugeFill} style={{ width: `${tempPct}%`, background: tempColor }} />
            </div>
          </div>

          {/* Battery Slider */}
          <div className={styles.simSliderGroup}>
            <div className={styles.simSliderLabel}>
              <span><Battery size={11} style={{ color: batColor }} /> Battery</span>
              <span className={styles.simSliderVal} style={{ color: batColor }}>{sim.currentBattery}%</span>
            </div>
            <input
              type="range" min="0" max="100" step="1"
              value={sim.currentBattery}
              onChange={e => sim.overrideBattery(parseFloat(e.target.value))}
              disabled={!sim.running}
              className={styles.simSlider}
              style={{ accentColor: batColor }}
            />
            <div className={styles.simGaugeTrack}>
              <div className={styles.simGaugeFill} style={{ width: `${batPct}%`, background: batColor }} />
            </div>
          </div>
        </div>

        {/* Right: Tamper & Status */}
        <div className={styles.simSection}>
          {/* Tamper control */}
          <div className={`${styles.simTamperRow} ${sim.isTamperedMode ? styles.simTamperOpen : styles.simTamperSecure}`}>
            {sim.isTamperedMode ? <Unlock size={14} /> : <Lock size={14} />}
            <span style={{ flex: 1 }}>{sim.isTamperedMode ? 'TAMPERED — Lid Open!' : 'SECURE — Box Sealed'}</span>
            <input
              type="checkbox"
              className={styles.simCheckbox}
              checked={sim.isTamperedMode}
              onChange={e => sim.overrideTamper(e.target.checked)}
              disabled={!sim.running}
            />
          </div>

          {/* Manual override release */}
          {sim.isManualMode && (
            <button className={styles.simManualRelease} onClick={sim.releaseManual}>
              Manual Override Active — Click to Release
            </button>
          )}

          {/* Config info */}
          <div style={{ fontSize: '0.7rem', color: '#475569', display: 'flex', flexDirection: 'column', gap: '3px', marginTop: '4px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Box ID:</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: '#94a3b8' }}>{sim.cfg.boxId}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Mission:</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: '#94a3b8' }}>{sim.cfg.missionId}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Interval:</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: '#94a3b8' }}>{sim.cfg.interval}s</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Ticks Sent:</span>
              <span style={{ fontFamily: 'var(--font-mono)', color: '#60a5fa' }}>{sim.ticks}</span>
            </div>
          </div>

          {/* ESP32 Ready badge */}
          <div style={{
            marginTop: '6px',
            display: 'flex', alignItems: 'center', gap: '6px',
            padding: '6px 10px', borderRadius: '8px',
            background: 'rgba(96,165,250,0.08)',
            border: '1px solid rgba(96,165,250,0.2)',
            fontSize: '0.68rem', color: '#60a5fa',
          }}>
            <Radio size={11} />
            <span>ESP32-ready — same <code style={{ background: 'rgba(0,0,0,0.3)', padding: '1px 4px', borderRadius: '3px' }}>transport:telemetry</code> socket event</span>
          </div>
        </div>
      </div>
    </motion.div>
  );
};

// ═══════════════════════════════════════════════════
// Main Component
// ═══════════════════════════════════════════════════
const TransportMap = () => {
  const [allMissions, setAllMissions] = useState([]);
  const [activeMissionId, setActiveMissionId] = useState(null);
  const [mission, setMission] = useState(null);
  const [loading, setLoading] = useState(true);
  const [lastUpdate, setLastUpdate] = useState(null);
  const [tempHistory, setTempHistory] = useState([4.0, 4.1, 3.9, 4.2, 4.0, 4.3, 4.1]);
  const [showSim, setShowSim] = useState(false);
  const socket = useSocket();
  const sim = useSimulatorContext();
  const prevMissionRef = useRef(null);

  // ── Fetch all missions for the switcher ──
  const fetchAllMissions = useCallback(async () => {
    try {
      const data = await getMissions();
      const arr = Array.isArray(data) ? data : (data?.missions || []);
      setAllMissions(arr);
      return arr;
    } catch {
      return [];
    }
  }, []);

  // ── Load a specific mission by ID ──
  const loadMission = useCallback(async (missionId) => {
    try {
      const data = await getLiveMission(missionId);
      if (!data) return;

      let initialLoc = { lat: 0, lng: 0 };
      const trail = [];

      if (data.originHospital?.geoLocation) {
        initialLoc = {
          lat: data.originHospital.geoLocation.coordinates[1],
          lng: data.originHospital.geoLocation.coordinates[0],
        };
        trail.push([initialLoc.lat, initialLoc.lng]);
      }

      if (data.chainOfCustody?.length > 0) {
        const lastPoint = [...data.chainOfCustody].reverse().find(e => e.location?.coordinates);
        if (lastPoint) {
          initialLoc = {
            lat: lastPoint.location.coordinates[1],
            lng: lastPoint.location.coordinates[0],
          };
        }
        data.chainOfCustody.forEach(evt => {
          if (evt.location?.coordinates) {
            trail.push([evt.location.coordinates[1], evt.location.coordinates[0]]);
          }
        });
      }

      setMission({
        ...data,
        currentLocation: initialLoc,
        telemetry: data.telemetry || { temperature: 4.0, batteryLevel: 100, isTampered: false },
        health: data.health || { status: 'NORMAL' },
        trail,
      });
      setLastUpdate(new Date());
    } catch (err) {
      console.error('Failed to load mission:', err);
    }
  }, []);

  // ── Initial load ──
  useEffect(() => {
    const init = async () => {
      setLoading(true);
      const missions = await fetchAllMissions();

      if (missions.length > 0) {
        // Prefer IN_TRANSIT, then most recent
        const active = missions.find(m => m.status === 'IN_TRANSIT')
          || missions.find(m => m.status === 'DISPATCHED')
          || missions[0];
        const id = active.missionId || active._id;
        setActiveMissionId(id);
        await loadMission(id);
      }
      setLoading(false);
    };
    init();
  }, [fetchAllMissions, loadMission]);

  // ── Switch mission ──
  const switchMission = useCallback(async (m) => {
    const id = m.missionId || m._id;
    if (id === activeMissionId) return;
    setActiveMissionId(id);
    setTempHistory([4.0, 4.1, 3.9, 4.2, 4.0, 4.3, 4.1]);
    await loadMission(id);
  }, [activeMissionId, loadMission]);

  // ── Socket real-time updates ──
  useEffect(() => {
    if (!socket || !mission) return;

    // Leave previous mission room
    if (prevMissionRef.current && prevMissionRef.current !== mission._id) {
      socket.emit('leave_mission', prevMissionRef.current);
    }
    prevMissionRef.current = mission._id;
    socket.emit('join_mission', mission._id);

    const handleTelemetry = (payload) => {
      if (payload.missionId !== mission._id && payload.missionId !== activeMissionId) return;

      if (payload.temperature !== undefined) {
        setTempHistory(prev => [...prev, payload.temperature].slice(-20));
      }

      setMission(prev => {
        if (!prev) return prev;
        const lat = payload.location?.coordinates?.[1] ?? prev.currentLocation.lat;
        const lng = payload.location?.coordinates?.[0] ?? prev.currentLocation.lng;
        const trail = [...(prev.trail || []), [lat, lng]];
        if (trail.length > 200) trail.shift();

        return {
          ...prev,
          currentLocation: { lat, lng },
          telemetry: {
            temperature: payload.temperature ?? prev.telemetry?.temperature,
            batteryLevel: payload.batteryLevel ?? prev.telemetry?.batteryLevel,
            isTampered: payload.isTampered ?? prev.telemetry?.isTampered,
            arweaveTxId: payload.arweaveTxId ?? prev.telemetry?.arweaveTxId,
          },
          trail,
        };
      });
      setLastUpdate(new Date());
    };

    const handleHealthChange = (payload) => {
      if (payload.missionId !== mission._id && payload.missionId !== activeMissionId) return;
      setMission(prev => prev ? { ...prev, health: payload.health } : prev);
    };

    socket.on('transport:telemetry', handleTelemetry);
    socket.on('transport:health_change', handleHealthChange);

    return () => {
      socket.off('transport:telemetry', handleTelemetry);
      socket.off('transport:health_change', handleHealthChange);
    };
  }, [socket, mission?._id, activeMissionId]);

  // ── Also consume simulator context telemetry for map updates when sim is running ──
  useEffect(() => {
    if (!sim?.telemetry || !sim.running) return;
    const t = sim.telemetry;

    setTempHistory(prev => [...prev, t.temperature].slice(-20));

    setMission(prev => {
      if (!prev) return prev;
      const lat = t.lat ?? prev.currentLocation.lat;
      const lng = t.lng ?? prev.currentLocation.lng;
      const trail = [...(prev.trail || []), [lat, lng]];
      if (trail.length > 200) trail.shift();

      const healthStatus = t.spiked || t.tampered ? (t.temperature > 8 ? 'CRITICAL' : 'WARNING') : 'NORMAL';

      return {
        ...prev,
        currentLocation: { lat, lng },
        telemetry: {
          temperature: t.temperature,
          batteryLevel: t.batteryLevel,
          isTampered: t.tampered,
        },
        health: { status: healthStatus },
        trail,
      };
    });
    setLastUpdate(new Date());
  }, [sim?.telemetry, sim?.running]);

  // ─── Derived data ───
  const health = mission?.health || { status: 'NORMAL' };
  const telemetry = mission?.telemetry || { temperature: 4.0, batteryLevel: 100, isTampered: false };
  const currentLocation = mission?.currentLocation || { lat: 20.5937, lng: 78.9629 }; // India center fallback
  const trail = mission?.trail || [];
  const healthColor =
    health.status === 'CRITICAL' ? 'var(--status-critical)' :
    health.status === 'WARNING'  ? 'var(--status-warning)'  : 'var(--status-online)';

  const origin = useMemo(() => {
    const hospObj = mission?.originHospital;
    if (!hospObj) return null;
    const hName = safeStr(hospObj.name, 'Origin Hospital');
    const known = getKnownHospitalCoordinates(hName, hospObj.address) || getHospitalByName(hName);
    const lat = hospObj.geoLocation?.coordinates?.[1] || hospObj.lat || known?.lat || 0;
    const lng = hospObj.geoLocation?.coordinates?.[0] || hospObj.lng || known?.lng || 0;
    return { name: hName, lat, lng };
  }, [mission?.originHospital]);

  const dest = useMemo(() => {
    const hospObj = mission?.destinationHospital;
    if (!hospObj) return null;
    const hName = safeStr(hospObj.name, 'Destination Hospital');
    const known = getKnownHospitalCoordinates(hName, hospObj.address) || getHospitalByName(hName);
    const lat = hospObj.geoLocation?.coordinates?.[1] || hospObj.lat || known?.lat || 0;
    const lng = hospObj.geoLocation?.coordinates?.[0] || hospObj.lng || known?.lng || 0;
    return { name: hName, lat, lng };
  }, [mission?.destinationHospital]);

  // Map points for bounds fitting
  const boundsPoints = [
    origin && [origin.lat, origin.lng],
    dest && [dest.lat, dest.lng],
    mission && [currentLocation.lat, currentLocation.lng],
  ].filter(Boolean);

  const setSimMissionContext = sim?.setMissionContext;

  // Keep SimulatorContext locked onto currently selected mission route
  useEffect(() => {
    if (mission && setSimMissionContext && origin?.lat && dest?.lat) {
      setSimMissionContext(
        mission.missionId || mission._id,
        mission.organType || 'KIDNEY',
        mission.boxId?.boxId || mission.boxId?.deviceId || mission.boxId,
        origin,
        dest
      );
    }
  }, [mission, origin, dest, setSimMissionContext]);

  // Smooth Live 3-Point Route Pipeline
  const {
    displayPos,
    bearing,
    traveledPath,
    remainingPath,
  } = useLiveRoutePipeline({
    origin: origin || { lat: 21.2561, lng: 81.5789 },
    destination: dest || { lat: 21.1887, lng: 81.3154 },
    rawLivePos: currentLocation,
    lerpDuration: 2900,
  });

  // ─── Render: Loading ───
  // Pre-compute traffic segments and ETA for use in JSX (avoids IIFE in JSX)
  const remThird = remainingPath && remainingPath.length > 1
    ? Math.max(1, Math.floor(remainingPath.length / 3))
    : 0;
  const remSeg1 = remThird > 0 ? remainingPath.slice(0, remThird + 1) : [];
  const remSeg2 = remThird > 0 ? remainingPath.slice(remThird, 2 * remThird + 1) : [];
  const remSeg3 = remThird > 0 ? remainingPath.slice(2 * remThird) : [];

  const etaDistKm = remainingPath && remainingPath.length > 1 ? computePathKm(remainingPath) : 0;
  const etaMin    = etaDistKm > 0 ? Math.max(1, Math.round((etaDistKm / 60) * 60)) : 0;
  const etaDestName = dest?.name || safeStr(mission?.destinationHospital, 'Destination');

  if (loading) {
    return (
      <div className={styles.page} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px', color: 'var(--text-secondary)' }}>
          <div className={styles.spinning} style={{ width: 32, height: 32, border: '3px solid rgba(255,255,255,0.08)', borderTop: '3px solid #22d3a0', borderRadius: '50%' }} />
          <span>Loading transport missions…</span>
        </div>
      </div>
    );
  }


  // Build custody timeline
  const custodyEvents = [];
  if (mission) {
    const t0 = new Date(mission.createdAt || Date.now());
    custodyEvents.push({
      time: t0.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      event: 'Mission Created & Allocated',
      courier: 'Platform System',
      done: true,
    });
    if (mission.status === 'IN_TRANSIT' || mission.status === 'COMPLETED' || mission.status === 'DISPATCHED') {
      custodyEvents.push({
        time: new Date(mission.updatedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        event: 'Dispatch Handover Verified',
        courier: 'Transport Team (RFID Tag Verified)',
        done: true,
      });
    } else {
      custodyEvents.push({ time: 'Pending', event: 'Dispatch Handover', courier: 'Transport Team', done: false });
    }
    if (mission.status === 'COMPLETED') {
      custodyEvents.push({
        time: new Date(mission.updatedAt || Date.now()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        event: 'Recipient Handshake Verified',
        courier: 'Receiving Surgical Team',
        done: true,
      });
    } else {
      custodyEvents.push({ time: 'In Progress', event: 'Recipient Handshake', courier: 'Receiving Surgical Team', done: false });
    }
  }

  return (
    <div className={styles.page}>
      {/* ── Header ── */}
      <motion.div className={styles.header} initial={{ opacity: 0, y: -12 }} animate={{ opacity: 1, y: 0 }}>
        <div>
          <h1 className={`gradient-text ${styles.title}`}>Live Transport Map</h1>
          <p className={styles.subtitle}>Real-time GPS tracking, IoT health monitoring & mission control</p>
        </div>
        <div className={styles.headerRight}>
          {lastUpdate && (
            <span className={styles.lastUpdate}>
              <RefreshCw size={11} /> {lastUpdate.toLocaleTimeString('en-IN', { hour12: false })}
            </span>
          )}
          {mission && (
            <span className={`badge ${health.status === 'CRITICAL' ? 'badge-danger' : health.status === 'WARNING' ? 'badge-warning' : 'badge-online'}`}>
              {health.status === 'CRITICAL' && <AlertTriangle size={10} />}
              {health.status === 'NORMAL' && <CheckCircle2 size={10} />}
              {health.status}
            </span>
          )}
        </div>
      </motion.div>

      {/* ── Mission Switcher Bar ── */}
      {allMissions.length > 0 && (
        <motion.div className={styles.missionBar} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.1 }}>
          {allMissions.map((m) => {
            const mid = m.missionId || m._id;
            const isActive = mid === activeMissionId;
            const sc = statusColor(m.status);
            return (
              <button
                key={mid}
                className={`${styles.missionTab} ${isActive ? styles.missionTabActive : ''}`}
                onClick={() => switchMission(m)}
              >
                <span className={styles.missionTabDot} style={{ background: sc, boxShadow: `0 0 6px ${sc}` }} />
                <span className={styles.missionTabId}>{safeStr(m.missionId, mid?.toString().slice(-8))}</span>
                <span className={styles.missionTabStatus} style={{ color: sc }}>{m.status || 'PENDING'}</span>
              </button>
            );
          })}
        </motion.div>
      )}

      {/* ── Main Layout: Map + Side Panel ── */}
      <div className={styles.layout}>
        {/* Map Area */}
        <div className={styles.mapWrap}>
          {!mission ? (
            <div className={styles.emptyMap}>
              <Truck size={48} style={{ opacity: 0.3 }} />
              <h3>No Transport Missions</h3>
              <p>Create a transport mission from the <strong>Data Entry Hub</strong> or the <strong>IoT Simulator</strong> page, then come back here to track it live.</p>
            </div>
          ) : (
            <>
            <MapContainer
              center={[currentLocation.lat, currentLocation.lng]}
              zoom={5}
              className={styles.map}
              zoomControl={true}
            >
              <TileLayer
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' className="map-tiles-dark"
                maxZoom={19}
              />

              {/* Auto-fit bounds */}
              <MapBounds points={boundsPoints} />

              {/* Leg 1: Traveled Path — solid teal */}
              {traveledPath && traveledPath.length > 1 && (
                <Polyline
                  positions={traveledPath}
                  color="#22d3a0"
                  weight={4}
                  opacity={0.9}
                />
              )}

              {/* Leg 2: Remaining Path — 3-segment traffic colors (green→amber→red) */}
              {remSeg1.length > 1 && <Polyline positions={remSeg1} color="#22c55e" weight={3} opacity={0.75} />}
              {remSeg2.length > 1 && <Polyline positions={remSeg2} color="#f59e0b" weight={3} opacity={0.75} />}
              {remSeg3.length > 1 && <Polyline positions={remSeg3} color="#ef4444" weight={3} opacity={0.75} />}

              {/* Origin marker */}
              {origin && (
                <Marker position={[origin.lat, origin.lng]} icon={HospitalIcon('#60a5fa')}>
                  <Popup><strong>Origin Hospital</strong><br />{origin.name}</Popup>
                </Marker>
              )}

              {/* Destination marker */}
              {dest && (
                <Marker position={[dest.lat, dest.lng]} icon={HospitalIcon('#a78bfa')}>
                  <Popup><strong>Destination Hospital</strong><br />{dest.name}</Popup>
                </Marker>
              )}

              {/* Moving box live marker — rotating ambulance (60 FPS interpolated) */}
              <Marker position={displayPos} icon={makeAmbulanceIcon(bearing, health.status)}>
                <Popup>
                  <strong>{safeStr(mission.boxId?.deviceId || mission.boxId, mission.missionId)}</strong><br />
                  Temp: {telemetry.temperature}°C<br />
                  Battery: {telemetry.batteryLevel}%<br />
                  Status: {health.status}
                </Popup>
              </Marker>

              {/* Alert radius when health not NORMAL */}
              {health.status !== 'NORMAL' && (
                <Circle
                  center={displayPos}
                  radius={60000}
                  color={healthColor}
                  fillOpacity={0.04}
                  weight={1}
                />
              )}
            </MapContainer>

            {/* ── ETA Bar — absolute overlay at top of map ── */}
            {mission && etaDistKm > 0 && (
              <div style={{
                position: 'absolute', top: 10, left: '50%', transform: 'translateX(-50%)',
                zIndex: 500, background: 'rgba(0,0,0,0.78)', backdropFilter: 'blur(10px)',
                color: 'white', padding: '8px 20px', borderRadius: 24,
                fontSize: 13, fontWeight: 700, display: 'flex', alignItems: 'center',
                gap: 10, boxShadow: '0 4px 20px rgba(0,0,0,0.5)', whiteSpace: 'nowrap',
                border: '1px solid rgba(255,255,255,0.12)',
                pointerEvents: 'none',
              }}>
                <Navigation size={15} style={{ color: '#22d3a0', flexShrink: 0 }} />
                <span style={{ color: '#22d3a0' }}>{etaMin} min</span>
                <span style={{ color: '#94a3b8', fontWeight: 400, fontSize: 11 }}>→</span>
                <span style={{ maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>
                  {etaDestName}
                </span>
                <span style={{ color: '#64748b', fontWeight: 400, fontSize: 11 }}>
                  {etaDistKm.toFixed(1)} km
                </span>
              </div>
            )}
            </>
          )}

          {/* Simulator toggle button — always visible at bottom-left */}
          <button
            className={`${styles.simToggle} ${showSim ? styles.simToggleActive : ''}`}
            onClick={() => setShowSim(s => !s)}
          >
            <Cpu size={14} />
            {showSim ? 'Hide Simulator' : 'IoT Simulator'}
            {sim?.running && <span className="live-dot" />}
          </button>

          {/* Simulator overlay — always available */}
          <AnimatePresence>
            {showSim && <SimulatorOverlay onClose={() => setShowSim(false)} />}
          </AnimatePresence>
        </div>

        {/* ── Side Panel ── */}
        <div className={styles.sidePanel}>
          {mission ? (
            <>
              {/* Health Monitor Card */}
              <motion.div className={`glass-panel ${styles.card}`} layout>
                <div className={styles.cardHead}>
                  <Activity size={15} style={{ color: healthColor }} />
                  <h3>Health Monitor</h3>
                  <span style={{ marginLeft: 'auto' }}><span className="live-dot" /></span>
                </div>

                <div className={styles.healthBadge} style={{
                  background: `color-mix(in srgb,${healthColor} 12%,transparent)`,
                  borderColor: `color-mix(in srgb,${healthColor} 40%,transparent)`,
                  color: healthColor,
                }}>
                  {health.status === 'CRITICAL' && <AlertTriangle size={15} />}
                  {health.status === 'NORMAL' && <CheckCircle2 size={15} />}
                  {health.status === 'WARNING' && <AlertTriangle size={15} />}
                  {health.status}
                </div>

                <div className={styles.metrics}>
                  {/* Temperature */}
                  <div className={styles.metric}>
                    <div className={styles.metricLeft}>
                      <Thermometer size={15} style={{
                        color: telemetry.temperature > 8 ? 'var(--status-critical)' :
                               telemetry.temperature > 6 ? 'var(--status-warning)' : 'var(--brand-blue)',
                      }} />
                      <span className={styles.metricLabel}>Temperature</span>
                    </div>
                    <span className={styles.metricVal} style={{
                      color: telemetry.temperature > 8 ? 'var(--status-critical)' : 'var(--text-primary)',
                    }}>{telemetry.temperature}°C</span>
                  </div>
                  <div className={styles.metricBar}>
                    <motion.div
                      className={styles.metricBarFill}
                      style={{ background: telemetry.temperature > 8 ? 'var(--status-critical)' : 'var(--brand-blue)' }}
                      animate={{ width: `${Math.min((telemetry.temperature / 12) * 100, 100)}%` }}
                      transition={{ type: 'spring', stiffness: 80 }}
                    />
                  </div>

                  {/* Temperature Sparkline */}
                  <div style={{ padding: '5px', background: 'rgba(0,0,0,0.2)', borderRadius: '6px' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.65rem', color: 'var(--text-tertiary)', marginBottom: '3px' }}>
                      <span>Temp History</span>
                      <span className="mono">{telemetry.temperature}°C</span>
                    </div>
                    <svg width="100%" height="28" viewBox="0 0 150 28" style={{ overflow: 'visible' }}>
                      {(() => {
                        const minT = 0, maxT = 10;
                        const pts = tempHistory.map((val, idx) => {
                          const x = (idx / Math.max(1, tempHistory.length - 1)) * 150;
                          const y = 28 - ((val - minT) / (maxT - minT)) * 28;
                          return `${x},${Math.max(2, Math.min(26, y))}`;
                        }).join(' ');
                        return (
                          <>
                            <polyline points={pts} fill="none" stroke="var(--brand-blue)" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                            {tempHistory.map((val, idx) => {
                              const x = (idx / Math.max(1, tempHistory.length - 1)) * 150;
                              const y = 28 - ((val - minT) / (maxT - minT)) * 28;
                              return <circle key={idx} cx={x} cy={Math.max(2, Math.min(26, y))} r="2" fill={val > 8 ? '#f87171' : 'var(--brand-green)'} />;
                            })}
                          </>
                        );
                      })()}
                    </svg>
                  </div>

                  {/* Battery */}
                  <div className={styles.metric}>
                    <div className={styles.metricLeft}>
                      <Battery size={15} style={{ color: telemetry.batteryLevel < 20 ? 'var(--status-critical)' : 'var(--brand-green)' }} />
                      <span className={styles.metricLabel}>Battery</span>
                    </div>
                    <span className={styles.metricVal}>{telemetry.batteryLevel}%</span>
                  </div>
                  <div className={styles.metricBar}>
                    <motion.div
                      className={styles.metricBarFill}
                      style={{ background: telemetry.batteryLevel < 20 ? 'var(--status-critical)' : 'var(--brand-green)' }}
                      animate={{ width: `${telemetry.batteryLevel}%` }}
                      transition={{ type: 'spring', stiffness: 80 }}
                    />
                  </div>

                  {/* Tamper Alert */}
                  <AnimatePresence>
                    {telemetry.isTampered && (
                      <motion.div className={styles.tamperAlert} initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }}>
                        <AlertTriangle size={13} /> TAMPER DETECTED
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>

              {/* Mission Details Card */}
              <div className={`glass-panel ${styles.card}`}>
                <div className={styles.cardHead}>
                  <MapPin size={15} style={{ color: 'var(--brand-purple)' }} />
                  <h3>Mission Details</h3>
                </div>
                <div className={styles.missionInfo}>
                  <div className={styles.infoRow}><span>Mission ID</span><span className="mono">{safeStr(mission.missionId, mission._id)}</span></div>
                  <div className={styles.infoRow}><span>Status</span><span className="mono" style={{ color: statusColor(mission.status) }}>{mission.status}</span></div>
                  <div className={styles.infoRow}><span>Box ID</span><span className="mono">{safeStr(mission.boxId?.deviceId || mission.boxId, '—')}</span></div>
                </div>
                {(origin || dest) && (
                  <div className={styles.route}>
                    {origin && (
                      <div className={styles.routePoint}>
                        <div className={styles.routeDot} style={{ background: '#60a5fa' }} />
                        <div><div className={styles.routeLabel}>Origin</div><div className={styles.routeName}>{origin.name}</div></div>
                      </div>
                    )}
                    <div className={styles.routeConnector} />
                    {dest && (
                      <div className={styles.routePoint}>
                        <div className={styles.routeDot} style={{ background: '#a78bfa' }} />
                        <div><div className={styles.routeLabel}>Destination</div><div className={styles.routeName}>{dest.name}</div></div>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* RFID Custody Chain */}
              <div className={`glass-panel ${styles.card}`}>
                <div className={styles.cardHead}>
                  <Activity size={15} style={{ color: 'var(--brand-amber)' }} />
                  <h3>RFID Custody Chain</h3>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  {custodyEvents.map((evt, idx) => (
                    <div key={idx} className={`${styles.custodyStep} ${evt.done ? styles.custodyCompleted : styles.custodyPending}`}>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 600, color: 'var(--text-primary)', fontSize: '0.72rem' }}>{evt.event}</div>
                        <div style={{ color: 'var(--text-tertiary)', fontSize: '0.65rem' }}>{evt.courier}</div>
                      </div>
                      <span className="mono" style={{ fontSize: '0.65rem', color: evt.done ? '#22d3a0' : '#fbbf24' }}>{evt.time}</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* GPS Coordinates */}
              <div className={`glass-panel ${styles.card}`}>
                <div className={styles.cardHead}>
                  <Navigation size={15} style={{ color: 'var(--brand-green)' }} />
                  <h3>GPS Coordinates</h3>
                </div>
                <div className={`mono ${styles.gpsDisplay}`}>
                  <div><span style={{ color: 'var(--text-tertiary)' }}>LAT</span>  {currentLocation.lat.toFixed(5)}°N</div>
                  <div><span style={{ color: 'var(--text-tertiary)' }}>LNG</span>  {currentLocation.lng.toFixed(5)}°E</div>
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.68rem', marginTop: '4px' }}>
                    {sim?.running ? '↑ Via IoT Simulator' : '↑ Via Socket.IO / ESP32 stream'}
                  </div>
                </div>
              </div>

              {/* Arweave Telemetry Verification */}
              {telemetry.arweaveTxId && (
                <div className={`glass-panel ${styles.card}`}>
                  <div className={styles.cardHead}>
                    <Database size={15} style={{ color: '#22d3a0' }} />
                    <h3>Decentralized Telemetry</h3>
                  </div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                    <div style={{ fontSize: '0.75rem', color: 'var(--text-tertiary)' }}>
                      Immutable data stored on Arweave Permaweb via Irys Devnet.
                    </div>
                    <div className="mono" style={{ fontSize: '0.7rem', wordBreak: 'break-all', background: 'rgba(0,0,0,0.2)', padding: '6px', borderRadius: '4px' }}>
                      TX: {telemetry.arweaveTxId}
                    </div>
                    <a
                      href={`https://gateway.irys.xyz/${telemetry.arweaveTxId}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.arweaveLink}
                      style={{
                        display: 'inline-flex', alignItems: 'center', gap: '6px',
                        background: 'rgba(34, 211, 160, 0.1)', border: '1px solid rgba(34, 211, 160, 0.2)',
                        color: '#22d3a0', padding: '6px 12px', borderRadius: '6px', fontSize: '0.75rem',
                        textDecoration: 'none', justifyContent: 'center', marginTop: '4px'
                      }}
                    >
                      <Database size={12} /> View Raw on Gateway
                    </a>
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className={`glass-panel ${styles.card}`} style={{ textAlign: 'center', padding: '2rem', color: 'var(--text-tertiary)' }}>
              <MapPin size={32} style={{ opacity: 0.3, marginBottom: '12px' }} />
              <p style={{ fontSize: '0.85rem' }}>Select or create a mission to view telemetry data</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default TransportMap;
