import React, { useState, useEffect, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  X, Activity, Clock, RotateCw, BatteryCharging, Thermometer, Lock,
  MapPin, AlertTriangle, CheckCircle2, Bell, Hourglass, Radio, ShieldCheck
} from 'lucide-react';
import { useTheme } from '../../../context/ThemeContext';
import { useSimulatorContext } from '../../../context/SimulatorContext';
import InteractiveLiveMap from './InteractiveLiveMap';

// ─── Uber-style Start / End Pin SVGs ──────────────────────────────────────────
const OriginPin = () => (
  <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
    <circle cx="12" cy="12" r="11" fill="#dcfce7" />
    <circle cx="12" cy="12" r="7" fill="#16a34a" />
    <circle cx="12" cy="12" r="2.8" fill="white" />
  </svg>
);

const DestinationPin = () => (
  <svg width="24" height="26" viewBox="0 0 24 26" fill="none">
    <path
      d="M12 1.5C6.75 1.5 2.5 5.65 2.5 10.75C2.5 17.55 12 24.5 12 24.5C12 24.5 21.5 17.55 21.5 10.75C21.5 5.65 17.25 1.5 12 1.5Z"
      fill="#ef4444"
    />
    <circle cx="12" cy="10.75" r="3.6" fill="white" />
  </svg>
);

const formatTimestamp = () => {
  const now = new Date();
  return (
    now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) +
    ', ' +
    now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
  );
};

const formatClockEta = (minutes) => {
  if (!minutes || minutes <= 0) return '—';
  const target = new Date(Date.now() + minutes * 60_000);
  return target.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' });
};

const formatDurationText = (minutes) => {
  if (!minutes || minutes <= 0) return '—';
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  }
  return `${Math.round(minutes)} min`;
};

const LiveTrackingModal = ({ isOpen, onClose, transportData, onMarkAsDone, liveTelemetry }) => {
  const { isDayMode } = useTheme();
  const sim = useSimulatorContext();
  const telemetry = sim?.telemetry;
  const setSimMissionContext = sim?.setMissionContext;
  const [refreshCountdown, setRefreshCountdown] = useState(30);
  const [lastUpdatedTime, setLastUpdatedTime] = useState(formatTimestamp);
  const [isOffline, setIsOffline] = useState(false);
  const [routeMetrics, setRouteMetrics] = useState(null);
  const [emergencyBusy, setEmergencyBusy] = useState(false);
  const [arrivingBusy, setArrivingBusy] = useState(false);
  const [actionToast, setActionToast] = useState(null);

  const lastTelemetryMsRef = React.useRef(Date.now());
  const telemetrySourceRef = React.useRef('none');

  const handleRouteMetrics = useCallback((metrics) => {
    setRouteMetrics(prev => {
      if (
        prev &&
        prev.remainingMin === metrics.remainingMin &&
        prev.routeKey === metrics.routeKey &&
        prev.computedSpeedKmh === metrics.computedSpeedKmh
      ) {
        return prev;
      }
      return metrics;
    });
  }, []);

  useEffect(() => {
    if (liveTelemetry) {
      lastTelemetryMsRef.current = Date.now();
      telemetrySourceRef.current = liveTelemetry.source || 'hardware';
    }
  }, [liveTelemetry]);

  const effectiveTelemetry = liveTelemetry || (telemetry ? {
    temperature:     telemetry.temperature,
    batteryLevel:    telemetry.batteryLevel,
    lat:             telemetry.lat,
    lng:             telemetry.lng,
    speedKmh:        0,
    isTampered:      telemetry.tampered || false,
    tampered:        telemetry.tampered || false,
    spiked:          telemetry.spiked || false,
    reedStatus:      telemetry.tampered ? 'Box Open' : 'Box Closed',
    buzzerStatus:    telemetry.tampered || telemetry.spiked ? 'Beeping Alert' : 'Normal',
    relayStatus:     'Locked',
    rfidLastScanned: '',
    firmwareVersion: 'Simulator',
    source:          'simulator',
  } : null);

  // Lock simulator context onto this modal's exact origin/destination hospitals when open
  const modalMissionId = transportData?.id || transportData?.missionId;
  const modalOrganType = transportData?.organType || 'KIDNEY';
  const modalBoxId     = transportData?.iotBoxId;
  const modalOrigin    = transportData?.originHospital;
  const modalDest      = transportData?.destinationHospital;
  useEffect(() => {
    if (!isOpen || !modalMissionId || !setSimMissionContext) return;
    setSimMissionContext(
      modalMissionId,
      modalOrganType,
      modalBoxId,
      modalOrigin,
      modalDest
    );
  }, [isOpen, modalMissionId, modalOrganType, modalBoxId, modalOrigin, modalDest, setSimMissionContext]);

  // Escape key closes modal cleanly
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      setRefreshCountdown(prev => {
        if (prev <= 1) {
          setLastUpdatedTime(formatTimestamp());
          return 30;
        }
        return prev - 1;
      });
      const msSince = Date.now() - lastTelemetryMsRef.current;
      const wasHardware = telemetrySourceRef.current === 'hardware';
      if (wasHardware && msSince > 15000) setIsOffline(true);
      else if (msSince <= 15000) setIsOffline(false);
    }, 1000);
    return () => clearInterval(interval);
  }, [isOpen]);

  useEffect(() => {
    if (liveTelemetry || telemetry) {
      setLastUpdatedTime(formatTimestamp());
    }
  }, [liveTelemetry, telemetry]);

  if (!isOpen) return null;

  const formatAddressString = (addr) => {
    if (!addr) return 'Hospital Campus Address';
    if (typeof addr === 'string') return addr;
    if (typeof addr === 'object') {
      if (addr.address && typeof addr.address === 'string') return addr.address;
      const parts = [
        addr.street || addr.addressLine1,
        addr.city || addr.district,
        addr.state,
        addr.pincode || addr.pin,
      ].filter(Boolean);
      return parts.length > 0 ? parts.join(', ') : 'Hospital Campus Address';
    }
    return String(addr);
  };

  const hasValidGps =
    effectiveTelemetry &&
    typeof effectiveTelemetry.lat === 'number' &&
    typeof effectiveTelemetry.lng === 'number' &&
    !(effectiveTelemetry.lat === 0 && effectiveTelemetry.lng === 0);

  const displayBattery = isOffline
    ? '—'
    : effectiveTelemetry
      ? `${effectiveTelemetry.batteryLevel}%`
      : (transportData?.iotData?.battery || '98%');
  const batteryVal     = isOffline ? 0 : effectiveTelemetry ? effectiveTelemetry.batteryLevel : parseFloat(displayBattery);
  const isBatteryLow   = batteryVal < 20 && !isOffline;
  const displayTemp    = isOffline
    ? '—'
    : effectiveTelemetry
      ? `${effectiveTelemetry.temperature}°C`
      : (transportData?.iotData?.temp || '4.0°C');
  const isTempSpiked   = !isOffline && (effectiveTelemetry?.spiked || parseFloat(displayTemp) > 8 || parseFloat(displayTemp) < 2);
  const isTampered     = effectiveTelemetry ? (effectiveTelemetry.tampered || effectiveTelemetry.isTampered) : false;
  const isBoxOpen      = effectiveTelemetry ? effectiveTelemetry.reedStatus === 'Box Open' : isTampered;
  const buzzerVal      = effectiveTelemetry?.buzzerStatus || (isTampered || isTempSpiked ? 'Beeping Alert' : 'Normal');
  const buzzerActive   = buzzerVal === 'Beeping Alert' || buzzerVal === 'TAMPER ALERT';
  const relayVal       = effectiveTelemetry?.relayStatus || 'Locked';
  const isUnlocked     = relayVal === 'Unlocked';

  // Live OSRM ETA + Time Remaining (never ugly blank dashes when route is available)
  const liveEtaClock   = routeMetrics?.remainingMin
    ? formatClockEta(routeMetrics.remainingMin)
    : (transportData?.expectedArrival || formatClockEta(35));
  const liveTimeLeft   = routeMetrics?.remainingMin
    ? formatDurationText(routeMetrics.remainingMin)
    : (transportData?.eta || transportData?.duration || '35 min');

  const data = {
    id:                 transportData?.id || 'TRN-8901',
    origin:             transportData?.origin || 'CityCare Hospital',
    originAddress:      formatAddressString(transportData?.originAddress || transportData?.originHospital?.address),
    destination:        transportData?.destination || 'Green Valley Hospital',
    destinationAddress: formatAddressString(transportData?.destinationAddress || transportData?.destinationHospital?.address),
    eta:                liveEtaClock,
    timeRemaining:      liveTimeLeft,
    iotBoxId:           typeof transportData?.iotBoxId === 'object'
      ? (transportData.iotBoxId.deviceId || transportData.iotBoxId.boxId || transportData.iotBoxId._id || 'IOT-BOX')
      : (transportData?.iotBoxId || 'IOT-78231'),
    organType:          (transportData?.organType || 'KIDNEY').toUpperCase(),
  };

  // Day/Night surface tokens (Day matches Screenshot 2 pixel-for-pixel)
  const surface = isDayMode
    ? {
        modalBg: '#ffffff',
        headerBorder: '#f1f5f9',
        titleText: '#0f172a',
        mutedText: '#64748b',
        cardBg: '#ffffff',
        cardBorder: '#e2e8f0',
        etaBg: 'linear-gradient(135deg, #eff5ff 0%, #f5f8ff 100%)',
        etaBorder: '#dbeafe',
        tileBg: '#ffffff',
        tileBorder: '#eef2f6',
        tileValue: '#0f172a',
        footerBg: '#ffffff',
      }
    : {
        modalBg: '#0f172a',
        headerBorder: '#1e293b',
        titleText: '#f8fafc',
        mutedText: '#94a3b8',
        cardBg: '#1e293b',
        cardBorder: '#334155',
        etaBg: 'linear-gradient(135deg, #172554 0%, #1e293b 100%)',
        etaBorder: '#1d4ed8',
        tileBg: '#1e293b',
        tileBorder: '#334155',
        tileValue: '#f8fafc',
        footerBg: '#0f172a',
      };

  const SensorTile = ({ icon, label, value, sub, valueColor, statusAlert = false }) => (
    <div style={{
      padding: '10px 11px',
      borderRadius: 12,
      background: statusAlert ? '#fef2f2' : surface.tileBg,
      border: `1px solid ${statusAlert ? '#fecaca' : surface.tileBorder}`,
      boxShadow: isDayMode ? '0 1px 2px rgba(15,23,42,0.03)' : 'none',
      display: 'flex',
      flexDirection: 'column',
      justifyContent: 'space-between',
      minHeight: 74,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
        {icon}
        <span style={{
          fontSize: 9,
          fontWeight: 700,
          color: '#94a3b8',
          letterSpacing: '0.06em',
          textTransform: 'uppercase',
          whiteSpace: 'nowrap',
        }}>
          {label}
        </span>
      </div>
      <div style={{
        fontSize: 13.5,
        fontWeight: 800,
        color: valueColor || surface.tileValue,
        lineHeight: 1.2,
        whiteSpace: 'nowrap',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
      }}>
        {value}
      </div>
      {sub && (
        <div style={{
          fontSize: 9.5,
          color: '#94a3b8',
          marginTop: 3,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}>
          {sub}
        </div>
      )}
    </div>
  );

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18 }}
      onClick={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}
      style={{
        position: 'fixed', inset: 0, background: 'rgba(15,23,42,0.6)', backdropFilter: 'blur(6px)',
        zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16,
        fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.97, y: 12 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 320, damping: 28 }}
        style={{
          background: surface.modalBg, borderRadius: 22, boxShadow: '0 32px 80px rgba(15,23,42,0.28)',
          width: '100%', maxWidth: 1140, maxHeight: '92vh', display: 'flex', flexDirection: 'column',
          overflow: 'hidden', border: `1px solid ${surface.cardBorder}`,
        }}
      >

        {/* ── Modal Header ── */}
        <div style={{
          padding: '16px 24px', borderBottom: `1px solid ${surface.headerBorder}`,
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{
              width: 42, height: 42, borderRadius: 12,
              background: isDayMode ? '#eff6ff' : '#1e3a8a',
              border: `1px solid ${isDayMode ? '#dbeafe' : '#1d4ed8'}`,
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Activity size={20} color="#2563eb" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 17.5, fontWeight: 800, color: surface.titleText, letterSpacing: '-0.02em' }}>
                  Live Transportation Tracking
                </h2>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  fontSize: 10.5, fontWeight: 700, color: '#16a34a',
                  background: '#ecfdf5', border: '1px solid #bbf7d0',
                  borderRadius: 20, padding: '2px 10px',
                }}>
                  <span style={{ width: 6.5, height: 6.5, borderRadius: '50%', background: '#22c55e', display: 'inline-block' }} />
                  LIVE
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: 11.5, color: surface.mutedText }}>
                Transportation ID:{' '}
                <span style={{ color: '#16a34a', fontWeight: 700, fontFamily: 'monospace' }}>{data.id}</span>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            style={{
              width: 34, height: 34, borderRadius: 10, border: `1px solid ${surface.cardBorder}`,
              background: surface.modalBg, cursor: 'pointer', display: 'flex', alignItems: 'center',
              justifyContent: 'center', color: '#94a3b8', transition: 'all 0.15s',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* ── Main Split Content: Left Data + Right Interactive Map ── */}
        <div style={{ display: 'flex', flex: 1, overflow: 'hidden', minHeight: 0, flexWrap: 'nowrap' }}>

          {/* ── LEFT PANEL ── */}
          <div style={{
            width: 408, flexShrink: 0, padding: '18px 20px 14px 24px', overflowY: 'auto',
            display: 'flex', flexDirection: 'column', gap: 14,
          }}>

            {/* 1. From → To Route Card (Screenshot 2 Style) */}
            <div style={{
              padding: '15px 16px',
              background: surface.cardBg,
              border: `1px solid ${surface.cardBorder}`,
              borderRadius: 16,
              boxShadow: isDayMode ? '0 1px 4px rgba(15,23,42,0.04)' : 'none',
            }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flexShrink: 0, paddingTop: 2 }}>
                  <OriginPin />
                  <div style={{ width: 2, height: 28, borderLeft: '2px dashed #cbd5e1', margin: '4px 0' }} />
                </div>
                <div style={{ flex: 1, minWidth: 0, paddingBottom: 10 }}>
                  <div style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 600, marginBottom: 1 }}>From</div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: surface.titleText, lineHeight: 1.25 }}>{data.origin}</div>
                  <div style={{ fontSize: 11, color: surface.mutedText, marginTop: 2, lineHeight: 1.35 }}>{data.originAddress}</div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <div style={{ flexShrink: 0, paddingTop: 1 }}>
                  <DestinationPin />
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 10.5, color: '#94a3b8', fontWeight: 600, marginBottom: 1 }}>To</div>
                  <div style={{ fontSize: 14, fontWeight: 800, color: surface.titleText, lineHeight: 1.25 }}>{data.destination}</div>
                  <div style={{ fontSize: 11, color: surface.mutedText, marginTop: 2, lineHeight: 1.35 }}>{data.destinationAddress}</div>
                </div>
              </div>
            </div>

            {/* 2. ETA / Time Remaining / On Route Banner (Screenshot 2 Signature Card) */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              background: surface.etaBg,
              border: `1px solid ${surface.etaBorder}`,
              borderRadius: 14,
              padding: '11px 14px',
              gap: 8,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, flex: 1, minWidth: 0 }}>
                <div style={{
                  width: 30, height: 30, borderRadius: '50%',
                  background: isDayMode ? '#ffffff' : '#1e3a8a',
                  border: `1px solid ${surface.etaBorder}`,
                  display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
                }}>
                  <Clock size={14} color="#2563eb" />
                </div>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10, color: surface.mutedText, fontWeight: 600 }}>ETA</div>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: surface.titleText, whiteSpace: 'nowrap' }}>{data.eta}</div>
                </div>
              </div>

              <div style={{ width: 1, height: 28, background: surface.etaBorder }} />

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0 }}>
                <Hourglass size={15} color="#2563eb" style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 10, color: surface.mutedText, fontWeight: 600, whiteSpace: 'nowrap' }}>Time Remaining</div>
                  <div style={{ fontSize: 13.5, fontWeight: 800, color: surface.titleText, whiteSpace: 'nowrap' }}>{data.timeRemaining}</div>
                </div>
              </div>

              <span style={{
                display: 'inline-flex', alignItems: 'center', gap: 5,
                padding: '5px 11px', borderRadius: 9999,
                background: isOffline ? '#fee2e2' : '#dcfce7',
                color: isOffline ? '#dc2626' : '#15803d',
                fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0,
              }}>
                <span style={{
                  width: 6.5, height: 6.5, borderRadius: '50%',
                  background: isOffline ? '#ef4444' : '#22c55e', display: 'inline-block',
                }} />
                {isOffline ? 'Offline' : 'On Route'}
              </span>
            </div>

            {/* 3. Live IoT Data 3x2 Grid */}
            <div style={{
              padding: '13px 14px',
              background: isDayMode ? '#f8fafc' : surface.cardBg,
              border: `1px solid ${surface.cardBorder}`,
              borderRadius: 16,
            }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Radio size={15} color="#2563eb" />
                  <span style={{ fontSize: 12.5, fontWeight: 800, color: surface.titleText }}>Live IoT Data</span>
                </div>
                <span style={{ fontSize: 10, color: '#94a3b8', fontFamily: 'monospace' }}>
                  {String(data.iotBoxId).slice(-12)}
                </span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                <SensorTile
                  icon={<Thermometer size={12} color={isTempSpiked ? '#ef4444' : '#f43f5e'} />}
                  label="TEMP"
                  value={displayTemp}
                  sub="2–8°C normal"
                  valueColor={isTempSpiked ? '#dc2626' : surface.tileValue}
                  statusAlert={isTempSpiked}
                />
                <SensorTile
                  icon={<BatteryCharging size={12} color={isBatteryLow ? '#f59e0b' : '#22c55e'} />}
                  label="BATTERY"
                  value={displayBattery}
                  sub="8h left"
                  valueColor={isBatteryLow ? '#d97706' : surface.tileValue}
                />
                <SensorTile
                  icon={<MapPin size={12} color="#3b82f6" />}
                  label="GPS"
                  value={hasValidGps ? `${effectiveTelemetry.lat.toFixed(2)}°N` : 'Standby'}
                  sub={
                    (effectiveTelemetry?.speedKmh || routeMetrics?.computedSpeedKmh) > 0
                      ? `${Number(effectiveTelemetry?.speedKmh || routeMetrics?.computedSpeedKmh).toFixed(1)} km/h`
                      : hasValidGps ? '0.0 km/h' : 'At Origin'
                  }
                  valueColor={surface.tileValue}
                />
                <SensorTile
                  icon={<ShieldCheck size={12} color={isBoxOpen ? '#ef4444' : '#16a34a'} />}
                  label="REED MAGNETIC"
                  value={isBoxOpen ? 'Box Open' : 'Box Closed'}
                  sub={isBoxOpen ? '⚠ Tamper Active' : 'Magnet Sealed ✓'}
                  valueColor={isBoxOpen ? '#dc2626' : '#16a34a'}
                  statusAlert={isBoxOpen}
                />
                <SensorTile
                  icon={<Bell size={12} color={buzzerActive ? '#f59e0b' : '#64748b'} />}
                  label="BUZZER"
                  value={buzzerActive ? 'Alerting' : 'Normal'}
                  sub={buzzerActive ? 'Audio Warning' : 'Silent'}
                  valueColor={buzzerActive ? '#d97706' : surface.tileValue}
                  statusAlert={buzzerActive}
                />
                <SensorTile
                  icon={<Lock size={12} color={isUnlocked ? '#f97316' : '#16a34a'} />}
                  label="RELAY"
                  value={isUnlocked ? 'Unlocked' : 'Locked'}
                  sub="Solenoid Hardware"
                  valueColor={isUnlocked ? '#ea580c' : '#16a34a'}
                />
              </div>

              {(isBoxOpen || isTempSpiked) && (
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {isBoxOpen && (
                    <div style={{ padding: '7px 10px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, fontSize: 11, fontWeight: 700, color: '#dc2626', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={13} /> Box OPEN — Tamper in progress
                    </div>
                  )}
                  {isTempSpiked && (
                    <div style={{ padding: '7px 10px', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, fontSize: 11, fontWeight: 700, color: '#ea580c', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <AlertTriangle size={13} /> Cold-chain breach: {displayTemp}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* ── RIGHT PANEL: Clean Rounded Uber Map ── */}
          <div style={{ flex: 1, padding: '18px 24px 14px 4px', display: 'flex', minHeight: 490 }}>
            <div style={{
              flex: 1, position: 'relative', borderRadius: 16, overflow: 'hidden',
              border: `1px solid ${surface.cardBorder}`,
              boxShadow: isDayMode ? '0 4px 18px rgba(15,23,42,0.06)' : 'none',
            }}>
              <InteractiveLiveMap
                originName={data.origin}
                destinationName={data.destination}
                originAddress={data.originAddress}
                destinationAddress={data.destinationAddress}
                liveTelemetry={effectiveTelemetry}
                originHospitalData={transportData?.originHospital}
                destHospitalData={transportData?.destinationHospital}
                organType={data.organType}
                missionStartedAt={transportData?.startedAt}
                onRouteMetrics={handleRouteMetrics}
              />
            </div>
          </div>
        </div>

        {/* ── Inline Action Toast Banner (Emergency / API feedback, zero blocking alert()) ── */}
        {actionToast && (
          <div style={{
            padding: '8px 24px',
            background: actionToast.ok ? '#ecfdf5' : '#fef2f2',
            borderTop: `1px solid ${actionToast.ok ? '#a7f3d0' : '#fecaca'}`,
            color: actionToast.ok ? '#047857' : '#b91c1c',
            fontSize: 12, fontWeight: 700,
            display: 'flex', alignItems: 'center', justifyContent: 'space-between',
          }}>
            <span>{actionToast.text}</span>
            <button
              type="button"
              onClick={() => setActionToast(null)}
              style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 800, fontSize: 13 }}
            >
              ✕
            </button>
          </div>
        )}

        {/* ── Single Unified Footer Bar (Matches Screenshot 2) ── */}
        <div style={{
          padding: '12px 24px', borderTop: `1px solid ${surface.headerBorder}`,
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0,
          background: surface.footerBg,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontSize: 11, color: surface.mutedText }}>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <Clock size={12} color="#94a3b8" />
              Last Updated: {lastUpdatedTime}
            </span>
            <span style={{ color: '#cbd5e1' }}>|</span>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <RotateCw size={11} color="#2563eb" className="animate-spin" />
              Auto-refresh in {refreshCountdown}s
            </span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              disabled={emergencyBusy}
              onClick={async () => {
                setEmergencyBusy(true);
                setActionToast(null);
                try {
                  const { reportEmergency } = await import('../../../services/api');
                  await reportEmergency(data.id, 'Manual emergency reported from Tracking Dashboard.');
                  setActionToast({ ok: true, text: 'Emergency alert dispatched and notarized on blockchain.' });
                } catch {
                  setActionToast({ ok: false, text: 'Could not dispatch emergency alert — check backend connection.' });
                } finally {
                  setEmergencyBusy(false);
                }
              }}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '8px 16px', borderRadius: 10, border: '1px solid #fecaca',
                background: isDayMode ? 'white' : '#1e293b', color: '#dc2626', fontWeight: 700, fontSize: 12,
                cursor: emergencyBusy ? 'wait' : 'pointer', opacity: emergencyBusy ? 0.65 : 1,
                transition: 'all 0.15s',
              }}
            >
              <AlertTriangle size={14} /> {emergencyBusy ? 'Dispatching…' : 'Report Emergency'}
            </button>
            <button
              type="button"
              disabled={arrivingBusy}
              onClick={async () => {
                if (!onMarkAsDone || arrivingBusy) return;
                setArrivingBusy(true);
                try {
                  await onMarkAsDone(data.id);
                } finally {
                  setArrivingBusy(false);
                }
              }}
              style={{
                display: 'flex', alignItems: 'center', gap: 6,
                padding: '9px 22px', borderRadius: 10, border: 'none',
                background: '#2563eb', color: 'white', fontWeight: 700, fontSize: 12,
                cursor: arrivingBusy ? 'wait' : 'pointer', opacity: arrivingBusy ? 0.75 : 1,
                boxShadow: '0 3px 12px rgba(37,99,235,0.35)', transition: 'all 0.15s',
              }}
            >
              <CheckCircle2 size={14} /> {arrivingBusy ? 'Confirming…' : 'Mark as Arrived'}
            </button>
          </div>
        </div>

      </motion.div>
    </motion.div>
  );
};

export default LiveTrackingModal;
