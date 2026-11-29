import React, { useState, useEffect } from 'react';
import { 
  X, Activity, Clock, RotateCw, BatteryCharging, Thermometer, Lock,
  MapPin, AlertTriangle, CheckCircle2, Bell,
  Timer, Radio
} from 'lucide-react';
import { useSimulatorContext } from '../../../context/SimulatorContext';
import InteractiveLiveMap from './InteractiveLiveMap';

// ─── Uber-style pin SVG ───────────────────────────────────────────────────────
const GreenPin = () => (
  <svg width="22" height="28" viewBox="0 0 22 28" fill="none">
    <circle cx="11" cy="11" r="10" fill="#22c55e" stroke="white" strokeWidth="2.5"/>
    <circle cx="11" cy="11" r="4" fill="white"/>
    <line x1="11" y1="21" x2="11" y2="28" stroke="#22c55e" strokeWidth="2.5" strokeLinecap="round"/>
  </svg>
);
const RedPin = () => (
  <svg width="22" height="28" viewBox="0 0 22 28" fill="none">
    <circle cx="11" cy="11" r="10" fill="#ef4444" stroke="white" strokeWidth="2.5"/>
    <circle cx="11" cy="11" r="4" fill="white"/>
    <line x1="11" y1="21" x2="11" y2="28" stroke="#ef4444" strokeWidth="2.5" strokeLinecap="round"/>
  </svg>
);

const LiveTrackingModal = ({ isOpen, onClose, transportData, onMarkAsDone, liveTelemetry }) => {
  const { telemetry } = useSimulatorContext() || {};
  const [refreshCountdown, setRefreshCountdown] = useState(30);
  const [lastUpdatedTime, setLastUpdatedTime] = useState(() => {
    const now = new Date();
    return now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ', ' +
      now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
  });
  const [isOffline, setIsOffline] = useState(false);

  const lastTelemetryMsRef = React.useRef(Date.now());
  const telemetrySourceRef = React.useRef('none');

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

  useEffect(() => {
    if (!isOpen) return;
    const interval = setInterval(() => {
      setRefreshCountdown(prev => {
        if (prev <= 1) {
          const now = new Date();
          setLastUpdatedTime(
            now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ', ' +
            now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
          );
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
      const now = new Date();
      setLastUpdatedTime(
        now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) + ', ' +
        now.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' })
      );
    }
  }, [liveTelemetry, telemetry]);

  if (!isOpen) return null;

  const formatAddressString = (addr) => {
    if (!addr) return 'Hospital Campus Address';
    if (typeof addr === 'string') return addr;
    if (typeof addr === 'object') {
      if (addr.address && typeof addr.address === 'string') return addr.address;
      const parts = [addr.street || addr.addressLine1, addr.city || addr.district, addr.state, addr.pincode || addr.pin].filter(Boolean);
      return parts.length > 0 ? parts.join(', ') : 'Hospital Campus Address';
    }
    return String(addr);
  };

  const hasValidGps = effectiveTelemetry &&
    typeof effectiveTelemetry.lat === 'number' &&
    typeof effectiveTelemetry.lng === 'number' &&
    !(effectiveTelemetry.lat === 0 && effectiveTelemetry.lng === 0);

  const displayBattery  = isOffline ? '—' : effectiveTelemetry ? `${effectiveTelemetry.batteryLevel}%` : (transportData?.iotData?.battery || '98%');
  const batteryVal      = isOffline ? 0 : effectiveTelemetry ? effectiveTelemetry.batteryLevel : parseFloat(displayBattery);
  const isBatteryLow    = batteryVal < 20 && !isOffline;
  const displayTemp     = isOffline ? '—' : effectiveTelemetry ? `${effectiveTelemetry.temperature}°C` : (transportData?.iotData?.temp || '4.0°C');
  const isTempSpiked    = !isOffline && (effectiveTelemetry?.spiked || (parseFloat(displayTemp) > 8 || parseFloat(displayTemp) < 2));
  const isTampered      = effectiveTelemetry ? (effectiveTelemetry.tampered || effectiveTelemetry.isTampered) : false;
  const isBoxOpen       = effectiveTelemetry ? effectiveTelemetry.reedStatus === 'Box Open' : isTampered;
  const buzzerVal       = effectiveTelemetry?.buzzerStatus || (isTampered || isTempSpiked ? 'Beeping Alert' : 'Normal');
  const buzzerActive    = buzzerVal === 'Beeping Alert' || buzzerVal === 'TAMPER ALERT';
  const relayVal        = effectiveTelemetry?.relayStatus || 'Locked';
  const isUnlocked      = relayVal === 'Unlocked';

  const data = {
    id:                 transportData?.id || 'TRN-8901',
    origin:             transportData?.origin || 'CityCare Hospital',
    originAddress:      formatAddressString(transportData?.originAddress),
    destination:        transportData?.destination || 'Green Valley Hospital',
    destinationAddress: formatAddressString(transportData?.destinationAddress),
    eta:                transportData?.expectedArrival || '—',
    timeRemaining:      transportData?.eta || '—',
    startedAt:          transportData?.startedAt || '—',
    iotBoxId:           transportData?.iotBoxId || 'IOT-78231',
    organType:          (transportData?.organType || 'KIDNEY').toUpperCase(),
  };

  // Sensor tile helper
  const Tile = ({ icon, label, value, sub, valueColor = '#111827', accent = false, alert = false }) => (
    <div style={{
      padding: '10px 12px', borderRadius: 12,
      background: alert ? '#fef2f2' : accent ? '#f0fdf4' : '#f9fafb',
      border: `1px solid ${alert ? '#fecaca' : accent ? '#bbf7d0' : '#e5e7eb'}`,
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 4 }}>
        {icon}
        <span style={{ fontSize: 9, fontWeight: 700, color: '#9ca3af', letterSpacing: '0.08em', textTransform: 'uppercase' }}>{label}</span>
      </div>
      <div style={{ fontSize: 15, fontWeight: 800, color: valueColor, lineHeight: 1.1 }}>{value}</div>
      {sub && <div style={{ fontSize: 10, color: '#9ca3af', marginTop: 2 }}>{sub}</div>}
    </div>
  );

  return (
    <div style={{
      position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.55)', backdropFilter: 'blur(6px)',
      zIndex: 100, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px',
      fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    }}>
      <div style={{
        background: 'white', borderRadius: 20, boxShadow: '0 32px 80px rgba(0,0,0,0.22)',
        width: '100%', maxWidth: 1120, maxHeight: '92vh', display: 'flex', flexDirection: 'column',
        overflow: 'hidden',
      }}>

        {/* ── Header ── */}
        <div style={{
          padding: '18px 24px', borderBottom: '1px solid #f1f5f9',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexShrink: 0,
        }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div style={{
              width: 44, height: 44, borderRadius: 12, background: '#eff6ff',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            }}>
              <Activity size={22} color="#2563eb" />
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: '#0f172a', letterSpacing: '-0.02em' }}>
                  Live Transportation Tracking
                </h2>
                <span style={{
                  display: 'inline-flex', alignItems: 'center', gap: 5,
                  fontSize: 11, fontWeight: 700, color: '#16a34a',
                  background: '#f0fdf4', border: '1px solid #bbf7d0',
                  borderRadius: 20, padding: '2px 10px',
                }}>
                  <span style={{ width: 7, height: 7, borderRadius: '50%', background: '#22c55e', display: 'inline-block', animation: 'ping 1.5s infinite' }} />
                  LIVE
                </span>
              </div>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: '#94a3b8' }}>
                Transportation ID: <span style={{ color: '#22c55e', fontWeight: 700, fontFamily: 'monospace' }}>{data.id}</span>
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              width: 36, height: 36, borderRadius: 10, border: '1px solid #e2e8f0',
              background: 'white', cursor: 'pointer', display: 'flex', alignItems: 'center',
              justifyContent: 'center', color: '#94a3b8', transition: 'all 0.15s',
            }}
            onMouseEnter={e => { e.currentTarget.style.background = '#f8fafc'; e.currentTarget.style.color = '#374151'; }}
            onMouseLeave={e => { e.currentTarget.style.background = 'white'; e.currentTarget.style.color = '#94a3b8'; }}
          >
            <X size={16} />
          </button>
        </div>

        {/* ── Body: Left + Right ── */}
        <div style={{ display: 'flex', flex: 1, overflow: 'hidden', minHeight: 0 }}>

          {/* ── LEFT PANEL ── */}
          <div style={{
            width: 400, flexShrink: 0, padding: '20px 24px', overflowY: 'auto',
            borderRight: '1px solid #f1f5f9', display: 'flex', flexDirection: 'column', gap: 16,
          }}>

            {/* Route card */}
            <div style={{ padding: '16px 18px', background: '#fff', border: '1px solid #e5e7eb', borderRadius: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.05)' }}>
              {/* From */}
              <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', marginBottom: 10 }}>
                <div style={{ flexShrink: 0, marginTop: 2 }}><GreenPin /></div>
                <div>
                  <div style={{ fontSize: 10, color: '#9ca3af', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 2 }}>From</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', lineHeight: 1.2 }}>{data.origin}</div>
                  <div style={{ fontSize: 11, color: '#6b7280', marginTop: 3, lineHeight: 1.4 }}>{data.originAddress}</div>
                </div>
              </div>
              {/* Dashed connector */}
              <div style={{ marginLeft: 10, borderLeft: '2px dashed #d1d5db', height: 18, marginBottom: 10 }} />
              {/* To */}
              <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start' }}>
                <div style={{ flexShrink: 0, marginTop: 2 }}><RedPin /></div>
                <div>
                  <div style={{ fontSize: 10, color: '#9ca3af', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 2 }}>To</div>
                  <div style={{ fontSize: 15, fontWeight: 800, color: '#0f172a', lineHeight: 1.2 }}>{data.destination}</div>
                  <div style={{ fontSize: 11, color: '#6b7280', marginTop: 3, lineHeight: 1.4 }}>{data.destinationAddress}</div>
                </div>
              </div>
            </div>

            {/* ETA / Status bar */}
            <div style={{
              display: 'flex', alignItems: 'center', gap: 0,
              background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 14,
              overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.04)',
            }}>
              <div style={{ flex: 1, padding: '12px 16px', borderRight: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 10, color: '#9ca3af', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 3, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Clock size={11} color="#6b7280" /> ETA
                </div>
                <div style={{ fontSize: 16, fontWeight: 800, color: '#0f172a' }}>{data.eta}</div>
              </div>
              <div style={{ flex: 1, padding: '12px 16px', borderRight: '1px solid #e2e8f0' }}>
                <div style={{ fontSize: 10, color: '#9ca3af', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.07em', marginBottom: 3, display: 'flex', alignItems: 'center', gap: 5 }}>
                  <Timer size={11} color="#6b7280" /> Time Remaining
                </div>
                <div style={{ fontSize: 16, fontWeight: 800, color: '#0f172a' }}>{data.timeRemaining}</div>
              </div>
              <div style={{ padding: '12px 16px', display: 'flex', alignItems: 'center', gap: 6 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: isOffline ? '#ef4444' : '#22c55e', display: 'inline-block', animation: isOffline ? 'none' : 'ping 1.5s infinite' }} />
                <span style={{ fontSize: 12, fontWeight: 700, color: isOffline ? '#ef4444' : '#16a34a', whiteSpace: 'nowrap' }}>
                  {isOffline ? 'Offline' : 'On Route'}
                </span>
              </div>
            </div>

            {/* IoT Data */}
            <div style={{ padding: '14px 16px', background: '#fff', border: '1px solid #e5e7eb', borderRadius: 16, boxShadow: '0 1px 4px rgba(0,0,0,0.05)' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                  <Radio size={15} color="#2563eb" />
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#0f172a' }}>Live IoT Data</span>
                </div>
                <div style={{ fontSize: 10, color: '#94a3b8', fontFamily: 'monospace' }}>
                  ID: <strong style={{ color: '#374151' }}>{data.iotBoxId}</strong>
                  <RotateCw size={10} style={{ display: 'inline', marginLeft: 5, color: '#93c5fd' }} />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8, marginBottom: 8 }}>
                <Tile
                  icon={<Thermometer size={13} color={isTempSpiked ? '#ef4444' : '#f87171'} />}
                  label="TEMP"
                  value={displayTemp}
                  sub="2–8°C normal"
                  valueColor={isTempSpiked ? '#dc2626' : '#111827'}
                  alert={isTempSpiked}
                />
                <Tile
                  icon={<BatteryCharging size={13} color={isBatteryLow ? '#f59e0b' : '#22c55e'} />}
                  label="BATTERY"
                  value={displayBattery}
                  sub="8h left"
                  valueColor={isBatteryLow ? '#d97706' : '#16a34a'}
                  accent={!isBatteryLow}
                />
                <Tile
                  icon={<MapPin size={13} color="#3b82f6" />}
                  label="GPS"
                  value={hasValidGps ? `${effectiveTelemetry.lat.toFixed(2)}°N` : 'Searching'}
                  sub={effectiveTelemetry?.speedKmh ? `${effectiveTelemetry.speedKmh.toFixed(1)} km/h` : '0 km/h'}
                  valueColor="#1d4ed8"
                />
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
                <Tile
                  icon={<Lock size={13} color={isBoxOpen ? '#ef4444' : '#22c55e'} />}
                  label="REED MAGNETIC"
                  value={isBoxOpen ? '🔓 Box Open' : '🔒 Box Closed'}
                  sub={isBoxOpen ? '⚠ Tamper Active' : 'Magnet Sealed ✓'}
                  valueColor={isBoxOpen ? '#dc2626' : '#16a34a'}
                  alert={isBoxOpen}
                />
                <Tile
                  icon={<Bell size={13} color={buzzerActive ? '#f59e0b' : '#9ca3af'} />}
                  label="BUZZER"
                  value={buzzerActive ? '🔊 Alert' : '🔇 Normal'}
                  sub={buzzerActive ? 'Audio Warning' : 'Silent'}
                  valueColor={buzzerActive ? '#d97706' : '#374151'}
                  alert={buzzerActive}
                />
                <Tile
                  icon={<Lock size={13} color={isUnlocked ? '#f97316' : '#22c55e'} />}
                  label="RELAY"
                  value={isUnlocked ? '🔓 Unlocked' : '🔒 Locked'}
                  sub="Solenoid Hardware"
                  valueColor={isUnlocked ? '#ea580c' : '#16a34a'}
                  accent={!isUnlocked}
                />
              </div>

              {/* Alert banners */}
              {(isBoxOpen || isTampered || isTempSpiked) && (
                <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {isBoxOpen && (
                    <div style={{ padding: '8px 12px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, fontSize: 11, fontWeight: 700, color: '#dc2626', display: 'flex', alignItems: 'center', gap: 7 }}>
                      <AlertTriangle size={13} /> 🚨 Box OPEN — Tamper in progress!
                    </div>
                  )}
                  {isTempSpiked && (
                    <div style={{ padding: '8px 12px', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, fontSize: 11, fontWeight: 700, color: '#ea580c', display: 'flex', alignItems: 'center', gap: 7 }}>
                      <AlertTriangle size={13} /> ⚠️ Temperature breach: {displayTemp}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Footer */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10, color: '#94a3b8', paddingTop: 2 }}>
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <RotateCw size={10} color="#94a3b8" /> Last Updated: {lastUpdatedTime}
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                <RotateCw size={10} color="#60a5fa" className="animate-spin" /> Auto-refresh in {refreshCountdown}s
              </span>
            </div>
          </div>

          {/* ── RIGHT PANEL: Map ── */}
          <div style={{ flex: 1, position: 'relative', overflow: 'hidden' }}>
            <InteractiveLiveMap
              originName={data.origin}
              destinationName={data.destination}
              liveTelemetry={effectiveTelemetry}
              originHospitalData={transportData?.originHospital}
              destHospitalData={transportData?.destinationHospital}
              organType={data.organType}
              missionStartedAt={transportData?.startedAt}
            />
          </div>
        </div>

        {/* ── Footer ── */}
        <div style={{
          padding: '14px 24px', borderTop: '1px solid #f1f5f9',
          display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0,
          background: 'white',
        }}>
          <button
            type="button"
            onClick={async () => {
              try {
                const { reportEmergency } = await import('../../../services/api');
                await reportEmergency(data.id, 'Manual emergency reported from Tracking Dashboard.');
                alert('Emergency alert dispatched and notarized!');
              } catch {
                alert('Failed to dispatch emergency alert.');
              }
            }}
            style={{
              display: 'flex', alignItems: 'center', gap: 7,
              padding: '9px 18px', borderRadius: 10, border: '1px solid #fecaca',
              background: 'white', color: '#dc2626', fontWeight: 700, fontSize: 12,
              cursor: 'pointer', transition: 'background 0.15s',
            }}
            onMouseEnter={e => e.currentTarget.style.background = '#fef2f2'}
            onMouseLeave={e => e.currentTarget.style.background = 'white'}
          >
            <AlertTriangle size={14} /> Report Emergency
          </button>
          <button
            type="button"
            onClick={() => { if (onMarkAsDone) onMarkAsDone(data.id); }}
            style={{
              display: 'flex', alignItems: 'center', gap: 7,
              padding: '9px 22px', borderRadius: 10, border: 'none',
              background: '#2563eb', color: 'white', fontWeight: 700, fontSize: 12,
              cursor: 'pointer', transition: 'background 0.15s', boxShadow: '0 2px 10px rgba(37,99,235,0.35)',
            }}
            onMouseEnter={e => e.currentTarget.style.background = '#1d4ed8'}
            onMouseLeave={e => e.currentTarget.style.background = '#2563eb'}
          >
            <CheckCircle2 size={14} /> Mark as Arrived
          </button>
        </div>

      </div>
    </div>
  );
};

export default LiveTrackingModal;
