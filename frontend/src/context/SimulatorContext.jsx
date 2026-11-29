import { createContext, useContext, useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { getBaseUrl } from '../services/api';

const SimulatorContext = createContext(null);

const defaults = {
  boxId:        'BOX-2026-FABRIC-ALPHA',
  deviceSecret: 'secret123',
  missionId:    'TRN-KID-2026-001',
  organType:    'KIDNEY',
  interval:     5,        // seconds
  tempTarget:   2.0,      // target temperature
  minTemp:      0.0,
  maxTemp:      4.0,
  notes:        '0–4°C. Also increasingly uses machine perfusion (hypothermic, ~4-8°C) to extend viability beyond static storage.',
  tempSpike:    0.0,      // NO automatic random temp spikes (user controlled only)
  tamperChance: 0.0,      // NO automatic random lid open (user controlled only)
  batteryDrain: 0.0,      // NO automatic battery drain (user controlled only)
  startLat:     21.1348,
  startLng:     81.6686,
};

export const ORGAN_PROFILES = {
  KIDNEY:   { organType: 'KIDNEY',   tempTarget: 2.0, min: 0.0, max: 4.0, notes: '0–4°C. Also increasingly uses machine perfusion (hypothermic, ~4-8°C) to extend viability beyond static storage.' },
  LIVER:    { organType: 'LIVER',    tempTarget: 2.0, min: 0.0, max: 4.0, notes: '0–4°C. Machine perfusion (both hypothermic and normothermic) increasingly used.' },
  HEART:    { organType: 'HEART',    tempTarget: 4.0, min: 3.0, max: 5.0, notes: '4°C (Tight range 3-5°C). Very time-sensitive even at cold temp; newer "warm perfusion" devices keep it beating at near-body temp (~34-37°C) instead.' },
  LUNGS:    { organType: 'LUNGS',    tempTarget: 6.0, min: 4.0, max: 8.0, notes: '4–8°C. Ex-vivo lung perfusion (EVLP) systems can recondition lungs at normothermic temps before transplant.' },
  PANCREAS: { organType: 'PANCREAS', tempTarget: 2.0, min: 0.0, max: 4.0, notes: '0–4°C. Very sensitive to warm ischemia (islet cells damage quickly).' },
  CORNEA:   { organType: 'CORNEA',   tempTarget: 4.0, min: 2.0, max: 8.0, notes: '2–8°C (short-term) or -196°C (liquid nitrogen, for long-term eye bank storage). Corneas tolerate much longer storage.' },
};

export const normalizeOrganKey = (rawOrgan) => {
  const upper = String(rawOrgan || 'KIDNEY').trim().toUpperCase();
  if (upper === 'LUNG') return 'LUNGS';
  return ORGAN_PROFILES[upper] ? upper : 'KIDNEY';
};

const extractCoordPair = (hosp, fallbackLat, fallbackLng) => {
  if (!hosp || typeof hosp !== 'object' || 'nativeEvent' in hosp) {
    return { lat: fallbackLat, lng: fallbackLng, valid: false };
  }
  if (Array.isArray(hosp.geoLocation?.coordinates) && hosp.geoLocation.coordinates.length === 2) {
    const [lng, lat] = hosp.geoLocation.coordinates.map(Number);
    if (lat && lng && !(lat === 0 && lng === 0)) return { lat, lng, name: hosp.name, valid: true };
  }
  const lat = Number(hosp.lat);
  const lng = Number(hosp.lng);
  if (!isNaN(lat) && !isNaN(lng) && lat !== 0 && lng !== 0) {
    return { lat, lng, name: hosp.name, valid: true };
  }
  return { lat: fallbackLat, lng: fallbackLng, name: hosp.name, valid: false };
};

export const SimulatorProvider = ({ children }) => {
  const [cfg, setCfg]                       = useState({ ...defaults });
  const [running, setRunning]               = useState(false);
  const [telemetry, setTelemetry]           = useState(null);
  const [logs, setLogs]                     = useState([]);
  const [ticks, setTicks]                   = useState(0);
  const [connected, setConnected]           = useState(null);
  const [isManualMode, setIsManualMode]     = useState(false);
  const [isTamperedMode, setIsTamperedMode] = useState(false);

  // States to drive slider inputs instantly without lag
  const [currentTemp, setCurrentTemp]       = useState(defaults.tempTarget);
  const [currentBattery, setCurrentBattery] = useState(100);
  const [routePolyline, setRoutePolyline]   = useState([]);

  const state = useRef({
    temp:           cfg.tempTarget,
    battery:        100,
    lat:            cfg.startLat,
    lng:            cfg.startLng,
    isManual:       false,
    isTampered:     false,
    routePoints:    [],
    routeIndex:     0,
    activeRouteKey: '',
  });

  // Always hold fresh refs to avoid regenerating callbacks & breaking effect deps
  const cfgRef           = useRef(cfg);
  cfgRef.current         = cfg;
  const activeOriginRef  = useRef(null);
  const activeDestRef    = useRef(null);
  const runningRef       = useRef(false);
  runningRef.current     = running;
  const currentTempRef   = useRef(currentTemp);
  currentTempRef.current = currentTemp;
  const currentBatRef    = useRef(currentBattery);
  currentBatRef.current  = currentBattery;
  const tamperedRef      = useRef(isTamperedMode);
  tamperedRef.current    = isTamperedMode;
  const timerRef         = useRef(null);

  // Sync baseline target temp only when tempTarget changes and user is not overriding
  useEffect(() => {
    if (!state.current.isManual) {
      state.current.temp = cfg.tempTarget;
      setCurrentTemp(cfg.tempTarget);
    }
  }, [cfg.tempTarget]);

  const addLog = useCallback((type, msg) => {
    setLogs(prev => [{
      id:   Date.now() + Math.random(),
      type,
      msg,
      ts:   new Date().toLocaleTimeString('en-IN', { hour12: false }),
    }, ...prev].slice(0, 200));
  }, []);

  // Fetch realistic route coordinates via OSRM (full -> simplified fallback) or interpolation
  const setRoute = useCallback(async (origin, destination) => {
    const o = extractCoordPair(origin, 21.2561, 81.5789);      // AIIMS Raipur default
    const d = extractCoordPair(destination, 21.1887, 81.3154); // JLN Hospital Bhilai default
    const startLat = o.lat;
    const startLng = o.lng;
    const endLat   = d.lat;
    const endLng   = d.lng;

    const routeKey = `${startLat.toFixed(4)},${startLng.toFixed(4)}->${endLat.toFixed(4)},${endLng.toFixed(4)}`;

    if ((runningRef.current || state.current.activeRouteKey === routeKey) && state.current.routePoints?.length > 1) {
      setRoutePolyline(state.current.routePoints);
      return state.current.routePoints;
    }

    state.current.activeRouteKey = routeKey;
    state.current.lat = startLat;
    state.current.lng = startLng;
    state.current.routeIndex = 0;

    addLog('info', `Fetching optimized OSRM route from ${o.name || 'Origin'} to ${d.name || 'Destination'}...`);

    for (const overview of ['full', 'simplified']) {
      try {
        const url = `https://router.project-osrm.org/route/v1/driving/${startLng},${startLat};${endLng},${endLat}?overview=${overview}&geometries=geojson`;
        const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
        if (res.ok) {
          const data = await res.json();
          if (data.routes?.[0]?.geometry?.coordinates?.length > 1) {
            const coords = data.routes[0].geometry.coordinates.map(([lng, lat]) => [lat, lng]);
            state.current.routePoints = coords;
            setRoutePolyline(coords);
            addLog('success', `✓ OSRM Route (${overview}) loaded: ${coords.length} waypoints (${(data.routes[0].distance / 1000).toFixed(1)} km)`);
            return coords;
          }
        }
      } catch (err) {
        if (overview === 'simplified') {
          addLog('warn', `OSRM unreachable, generating fallback route: ${err.message}`);
        }
      }
    }

    // Last-resort interpolation if offline
    const points = [];
    const steps = 40;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      points.push([startLat + t * (endLat - startLat), startLng + t * (endLng - startLng)]);
    }
    state.current.routePoints = points;
    setRoutePolyline(points);
    return points;
  }, [addLog]);

  const tick = useCallback(async () => {
    const s = state.current;
    const c = cfgRef.current;

    const spiked = s.temp > c.maxTemp || s.temp < c.minTemp;
    const tampered = s.isTampered || false;

    setCurrentTemp(parseFloat(s.temp.toFixed(2)));
    setCurrentBattery(parseFloat(s.battery.toFixed(1)));

    // Advance proportionally along route so short city trips AND long cross-state routes animate smoothly
    if (s.routePoints && s.routePoints.length > 0) {
      const jumpStep = Math.max(1, Math.min(250, Math.round(s.routePoints.length / 45)));
      if (s.routeIndex < s.routePoints.length - 1) {
        s.routeIndex = Math.min(s.routePoints.length - 1, s.routeIndex + jumpStep);
      }
      const [curLat, curLng] = s.routePoints[s.routeIndex];
      s.lat = curLat;
      s.lng = curLng;
    }

    const payload = {
      missionId:    c.missionId,
      organType:    c.organType,
      temperature:  parseFloat(s.temp.toFixed(2)),
      batteryLevel: parseFloat(s.battery.toFixed(1)),
      isTampered:   tampered,
      geoLocation:  { type: 'Point', coordinates: [s.lng, s.lat] },
    };

    setTelemetry({ ...payload, lat: s.lat, lng: s.lng, spiked, tampered, routeIndex: s.routeIndex });
    setTicks(t => t + 1);

    const logMsg = `[TICK] Lat:${s.lat.toFixed(4)} Lng:${s.lng.toFixed(4)} Temp:${payload.temperature}°C Bat:${payload.batteryLevel}%`;
    addLog('send', logMsg);

    try {
      const API = getBaseUrl();
      const res = await fetch(`${API}/device/telemetry`, {
        method: 'POST',
        headers: {
          'Content-Type':    'application/json',
          'x-device-id':     c.boxId,
          'x-device-secret': c.deviceSecret,
        },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(4000),
      });

      if (res.ok) {
        setConnected(true);
        addLog('success', `✓ Backend accepted  [${res.status}]`);
      } else {
        const txt = await res.text().catch(() => '');
        setConnected(false);
        addLog('warn', `✗ Backend rejected  [${res.status}] ${txt.slice(0, 80)}`);
      }
    } catch (err) {
      setConnected(false);
      addLog('error', `✗ Cannot reach backend — ${err.message} (packet generated locally)`);
    }
  }, [addLog]);

  const fastForward = useCallback((startedAtStr) => {
    if (!state.current.routePoints || state.current.routePoints.length === 0 || !startedAtStr) return;
    try {
      const now = new Date();
      const match = startedAtStr.match(/(\d+):(\d+)\s*(AM|PM)/i);
      if (match) {
        let hours = parseInt(match[1], 10);
        const mins = parseInt(match[2], 10);
        const ampm = match[3].toUpperCase();
        if (ampm === 'PM' && hours < 12) hours += 12;
        if (ampm === 'AM' && hours === 12) hours = 0;

        const started = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hours, mins, 0);
        let diffSecs = (now.getTime() - started.getTime()) / 1000;
        if (diffSecs < 0) diffSecs += 86400;

        if (diffSecs > 0) {
          const ticksToAdvance = Math.floor(diffSecs / cfgRef.current.interval);
          const newIndex = Math.min(ticksToAdvance, state.current.routePoints.length - 1);
          state.current.routeIndex = newIndex;
          const [curLat, curLng] = state.current.routePoints[newIndex];
          state.current.lat = curLat;
          state.current.lng = curLng;
          addLog('info', `Fast-forwarded simulation by ${Math.floor(diffSecs / 60)} mins.`);
        }
      }
    } catch {
      // ignore invalid time string
    }
  }, [addLog]);

  const lastCtxKeyRef = useRef('');
  const setMissionContext = useCallback((missionId, organType, boxId, originHospital = null, destinationHospital = null) => {
    if (originHospital) activeOriginRef.current = originHospital;
    if (destinationHospital) activeDestRef.current = destinationHospital;
    if (!missionId) return;

    const rawBox = typeof boxId === 'object' ? (boxId?.deviceId || boxId?.boxId || '') : (boxId || '');
    // Preserve authentic registered deviceId; ignore Mongo ObjectIds or display-only IOT-* strings
    const validDeviceId = rawBox && !/^[a-f0-9]{24}$/i.test(rawBox) && !/^IOT-\d+$/i.test(rawBox) ? rawBox : '';
    const normOrgan = organType ? normalizeOrganKey(organType) : '';
    const oPair = extractCoordPair(originHospital, 0, 0);
    const dPair = extractCoordPair(destinationHospital, 0, 0);
    const key = `${missionId}|${normOrgan}|${validDeviceId}|${oPair.lat},${oPair.lng}|${dPair.lat},${dPair.lng}`;
    if (lastCtxKeyRef.current === key) return;
    lastCtxKeyRef.current = key;

    // Preload OSRM route quietly if not running yet so simulator Start is instant
    if (!runningRef.current && oPair.valid && dPair.valid) {
      state.current.activeRouteKey = '';
      state.current.routePoints = [];
      state.current.lat = oPair.lat;
      state.current.lng = oPair.lng;
    }

    const profile = normOrgan ? ORGAN_PROFILES[normOrgan] : null;
    setCfg(prev => {
      const nextOrgan = normOrgan || prev.organType;
      const nextBox   = validDeviceId || prev.boxId;
      if (prev.missionId === missionId && prev.organType === nextOrgan && prev.boxId === nextBox) {
        return prev;
      }
      return {
        ...prev,
        missionId,
        organType: nextOrgan,
        boxId: nextBox,
        ...(profile ? {
          tempTarget: profile.tempTarget,
          minTemp:    profile.min,
          maxTemp:    profile.max,
          notes:      profile.notes,
        } : {}),
      };
    });
    addLog('info', `Linked simulator to Mission: ${missionId}`);
  }, [addLog]);

  const start = useCallback((originHospital, destinationHospital, fastForwardTimeStr = null, missionContext = null) => {
    if (runningRef.current) return;
    const c = cfgRef.current;

    if (missionContext?.missionId) {
      const normOrgan = missionContext.organType ? normalizeOrganKey(missionContext.organType) : '';
      const rawBox = typeof missionContext.boxId === 'object'
        ? (missionContext.boxId?.deviceId || missionContext.boxId?.boxId || '')
        : (missionContext.boxId || '');
      const validDeviceId = rawBox && !/^[a-f0-9]{24}$/i.test(rawBox) && !/^IOT-\d+$/i.test(rawBox) ? rawBox : '';
      const profile = normOrgan ? ORGAN_PROFILES[normOrgan] : null;
      setCfg(prev => ({
        ...prev,
        missionId: missionContext.missionId,
        ...(normOrgan ? {
          organType: normOrgan,
          tempTarget: profile.tempTarget,
          minTemp: profile.min,
          maxTemp: profile.max,
          notes: profile.notes,
        } : {}),
        ...(validDeviceId ? { boxId: validDeviceId } : {}),
      }));
    }

    const resolvedOrigin = (originHospital && typeof originHospital === 'object' && !('nativeEvent' in originHospital))
      ? originHospital
      : activeOriginRef.current;
    const resolvedDest = (destinationHospital && typeof destinationHospital === 'object' && !('nativeEvent' in destinationHospital))
      ? destinationHospital
      : activeDestRef.current;

    addLog('info', `▶ Simulator started — Box:${c.boxId}  Mission:${missionContext?.missionId || c.missionId}  Interval:${c.interval}s`);
    runningRef.current = true;
    setRunning(true);

    setRoute(resolvedOrigin, resolvedDest).then(() => {
      if (!runningRef.current) return;
      if (fastForwardTimeStr && typeof fastForwardTimeStr === 'string') {
        fastForward(fastForwardTimeStr);
      }
      tick();
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(tick, cfgRef.current.interval * 1000);
    });
  }, [tick, addLog, setRoute, fastForward]);

  const stop = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    runningRef.current = false;
    setRunning(false);
    addLog('info', '■ Simulator stopped.');
  }, [addLog]);

  const reset = useCallback(() => {
    stop();
    const c = cfgRef.current;
    const oPair = extractCoordPair(activeOriginRef.current, c.startLat, c.startLng);
    state.current = {
      temp:           c.tempTarget,
      battery:        100,
      lat:            oPair.lat,
      lng:            oPair.lng,
      isManual:       false,
      isTampered:     false,
      routePoints:    [],
      routeIndex:     0,
      activeRouteKey: '',
    };
    setIsManualMode(false);
    setIsTamperedMode(false);
    setCurrentTemp(c.tempTarget);
    setCurrentBattery(100);
    setTelemetry(null);
    setTicks(0);
    setConnected(null);
    setRoutePolyline([]);
    setLogs([{
      id:   Date.now() + Math.random(),
      type: 'info',
      msg:  '↺ Simulator reset.',
      ts:   new Date().toLocaleTimeString('en-IN', { hour12: false }),
    }]);
  }, [stop]);

  const overrideTemp = useCallback((val) => {
    const numeric = Number.isFinite(val) ? val : cfgRef.current.tempTarget;
    state.current.temp = numeric;
    state.current.isManual = true;
    setIsManualMode(true);
    setCurrentTemp(numeric);
    addLog('info', `Manual override: Temp set to ${numeric}°C`);
    tick();
  }, [addLog, tick]);

  const overrideBattery = useCallback((val) => {
    const numeric = Number.isFinite(val) ? val : 100;
    state.current.battery = numeric;
    state.current.isManual = true;
    setIsManualMode(true);
    setCurrentBattery(numeric);
    addLog('info', `Manual override: Battery set to ${numeric}%`);
    tick();
  }, [addLog, tick]);

  const overrideTamper = useCallback((val) => {
    const boolVal = Boolean(val);
    state.current.isTampered = boolVal;
    state.current.isManual = true;
    setIsManualMode(true);
    setIsTamperedMode(boolVal);
    addLog('info', `Manual override: Tamper set to ${boolVal ? 'ON' : 'OFF'}`);
    tick();
  }, [addLog, tick]);

  const releaseManual = useCallback(() => {
    const target = cfgRef.current.tempTarget;
    state.current.isManual = false;
    setIsManualMode(false);
    setIsTamperedMode(false);
    state.current.isTampered = false;
    state.current.temp = target;
    setCurrentTemp(target);
    addLog('info', 'Manual override released.');
    tick();
  }, [addLog, tick]);

  const setOrganProfile = useCallback((typeKey) => {
    const canonical = normalizeOrganKey(typeKey);
    const profile = ORGAN_PROFILES[canonical];
    if (!profile) return;
    const shortType = canonical.substring(0, 3).toUpperCase();

    if (runningRef.current) stop();

    setCfg(prev => ({
      ...prev,
      missionId:  `TRN-${shortType}-2026-001`,
      organType:  canonical,
      tempTarget: profile.tempTarget,
      minTemp:    profile.min,
      maxTemp:    profile.max,
      notes:      profile.notes,
    }));

    addLog('info', `Switched organ profile to ${canonical}`);
  }, [stop, addLog]);

  const triggerMilestone = useCallback(async (milestone) => {
    addLog('info', `⚡ Triggering Milestone: ${milestone}`);
    const c = cfgRef.current;
    try {
      const stepId = String(milestone).replace('.', '_'); // transport.created -> transport_created
      const API = getBaseUrl();
      const bodyPayload = {
        temperature:  currentTempRef.current ?? c.tempTarget,
        batteryLevel: currentBatRef.current ?? 100,
        isTampered:   tamperedRef.current ?? false,
      };
      let res = await fetch(`${API}/simulator/execute-step`, {
        method: 'POST',
        headers: {
          'Content-Type':    'application/json',
          'x-device-id':     c.boxId,
          'x-device-secret': c.deviceSecret,
        },
        body: JSON.stringify({ stepId, missionId: c.missionId, organType: c.organType, payload: bodyPayload }),
      });

      if (!res.ok && res.status === 404) {
        // Fail-safe fallback to device milestone endpoint
        res = await fetch(`${API}/device/milestone`, {
          method: 'POST',
          headers: {
            'Content-Type':    'application/json',
            'x-device-id':     c.boxId,
            'x-device-secret': c.deviceSecret,
          },
          body: JSON.stringify({
            milestone,
            missionId: c.missionId,
            payload: bodyPayload,
          }),
        });
      }

      if (res.ok) {
        addLog('success', `✓ Backend Generated & Notarized Milestone: ${milestone}`);
      } else {
        addLog('warn', `✗ Milestone rejected [${res.status}]`);
      }
    } catch (err) {
      addLog('error', `✗ Milestone error — ${err.message}`);
    }
  }, [addLog]);

  useEffect(() => () => {
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const contextValue = useMemo(() => ({
    cfg,
    setCfg,
    running,
    telemetry,
    logs,
    ticks,
    connected,
    isManualMode,
    isTamperedMode,
    defaults,
    currentTemp,
    currentBattery,
    routePolyline,
    setRoute,
    setMissionContext,
    start,
    stop,
    reset,
    overrideTemp,
    overrideBattery,
    overrideTamper,
    releaseManual,
    triggerMilestone,
    setOrganProfile,
  }), [
    cfg,
    running,
    telemetry,
    logs,
    ticks,
    connected,
    isManualMode,
    isTamperedMode,
    currentTemp,
    currentBattery,
    routePolyline,
    setRoute,
    setMissionContext,
    start,
    stop,
    reset,
    overrideTemp,
    overrideBattery,
    overrideTamper,
    releaseManual,
    triggerMilestone,
    setOrganProfile,
  ]);

  return (
    <SimulatorContext.Provider value={contextValue}>
      {children}
    </SimulatorContext.Provider>
  );
};

export const useSimulatorContext = () => useContext(SimulatorContext);
