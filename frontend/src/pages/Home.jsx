import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Link } from 'react-router-dom';
import {
  ChevronDown, HeartPulse, Building2, User, ShieldCheck,
  Sun, Moon, ArrowRight
} from 'lucide-react';
import Button from '../components/Button';
import Heart3D from '../components/Heart3D';
import EcosystemSegment from '../components/EcosystemSegment';
import LifeSavedSegment from '../components/LifeSavedSegment';
import HomeFooter from '../components/HomeFooter';
import styles from './Home.module.css';

const MIN_LOADER_SHOWCASE_MS = 480;
const HOLD_AT_100_MS = 220;
const HEART_GLIDE_MS = 1150;
const HEART_LOAD_SAFETY_MS = 4800;

const Home = () => {
  // Entry choreography: 'loading' (center halo) -> 'gliding' (center -> sideline) -> 'settled' (hero interactive + scroll sections)
  const [entryPhase, setEntryPhase] = useState('loading');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [theme, setTheme] = useState('dark');

  const containerRef = useRef(null);
  const dropdownRef = useRef(null);
  const heartWrapperRef = useRef(null);
  const progressFillRef = useRef(null);
  const progressTextRef = useRef(null);
  const mousePosRef = useRef({ x: 0, y: 0 });
  const modelProgressRef = useRef(0);
  const heartReadyRef = useRef(false);
  const isSnappingRef = useRef(false);

  const isHeroRevealed = entryPhase !== 'loading';
  const isSettled = entryPhase === 'settled';

  const handleHeartProgress = useCallback((fraction) => {
    if (fraction > modelProgressRef.current) {
      modelProgressRef.current = fraction;
    }
  }, []);

  const handleHeartReady = useCallback(() => {
    heartReadyRef.current = true;
    modelProgressRef.current = 1;
  }, []);

  // Dropdown close + zero-re-render pointer parallax ref tracking
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);

    const handlePointerMove = (e) => {
      mousePosRef.current.x = (e.clientX / window.innerWidth - 0.5) * 2;
      mousePosRef.current.y = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener('pointermove', handlePointerMove, { passive: true });

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('pointermove', handlePointerMove);
    };
  }, []);

  // Real-synced 60fps loader & center-to-sideline choreography
  useEffect(() => {
    let cancelled = false;
    let rafId = 0;
    let glideTimer = null;
    let settleTimer = null;
    let displayed = 0;
    let reachedFullAt = null;
    const startTime = performance.now();

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const tick = (now) => {
      if (cancelled) return;
      const elapsed = now - startTime;
      const ready = heartReadyRef.current || elapsed >= HEART_LOAD_SAFETY_MS;

      let target;
      if (ready && (elapsed >= MIN_LOADER_SHOWCASE_MS || prefersReducedMotion)) {
        target = 100;
      } else {
        // Blend actual <model-viewer> progress with a smooth floor so UI never stalls while WASM initializes
        const floor = Math.min(84, (elapsed / 950) * 84);
        const real = 14 + modelProgressRef.current * 78;
        target = Math.min(93, Math.max(floor, real));
      }

      const ease = target === 100 ? 0.24 : 0.14;
      displayed += (target - displayed) * ease;
      if (target === 100 && displayed > 99.4) {
        displayed = 100;
      }

      if (progressFillRef.current) {
        progressFillRef.current.style.transform = `scaleX(${Math.max(0.02, displayed / 100)})`;
      }
      if (progressTextRef.current) {
        progressTextRef.current.textContent = `${Math.round(displayed)}%`;
      }

      if (displayed >= 100) {
        if (reachedFullAt === null) reachedFullAt = now;
        const holdElapsed = now - reachedFullAt;
        if (holdElapsed >= (prefersReducedMotion ? 0 : HOLD_AT_100_MS)) {
          setEntryPhase('gliding');
          settleTimer = setTimeout(() => {
            if (!cancelled) setEntryPhase('settled');
          }, prefersReducedMotion ? 50 : HEART_GLIDE_MS);
          return;
        }
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      if (glideTimer) clearTimeout(glideTimer);
      if (settleTimer) clearTimeout(settleTimer);
    };
  }, []);

  // Scroll-driven heart transition: Hero sideline -> Ecosystem dock (direct GPU transform via rAF, 0 React re-renders)
  useEffect(() => {
    if (!isSettled) return;
    const container = containerRef.current;
    const heartEl = heartWrapperRef.current;
    if (!container || !heartEl) return;

    let scrollRaf = 0;

    const updateHeartForScroll = () => {
      scrollRaf = 0;
      const scrollY = container.scrollTop;

      if (scrollY <= 1) {
        heartEl.style.transition = '';
        heartEl.style.transform = '';
        heartEl.style.opacity = '';
        return;
      }

      const vh = window.innerHeight;
      const vw = window.innerWidth;
      const ecoSection = document.getElementById('ecosystem-segment');
      const ecoTop = ecoSection ? ecoSection.offsetTop : vh;
      const p1 = Math.min(1, Math.max(0, scrollY / ecoTop));
      const scale = 1 - 0.72 * p1;

      let targetOffsetX = 0;
      let targetOffsetY = 0;
      const stageCenter = document.getElementById('network-stage-center');
      if (stageCenter && ecoSection) {
        const stageRect = stageCenter.getBoundingClientRect();
        targetOffsetX = stageRect.left + stageRect.width / 2 - vw / 2;
        targetOffsetY = stageRect.top + stageRect.height / 2 - vh / 2;
      }

      const tx = vw * 0.25 * (1 - p1) + p1 * targetOffsetX;
      const ty = p1 * (ecoTop - scrollY + targetOffsetY);

      heartEl.style.transition = 'none';
      heartEl.style.transform = `translate3d(calc(-50% + ${tx.toFixed(2)}px), calc(-50% + ${ty.toFixed(2)}px), 0) scale(${scale.toFixed(4)})`;
      heartEl.style.opacity = '1';
    };

    const handleScroll = () => {
      if (!scrollRaf) {
        scrollRaf = requestAnimationFrame(updateHeartForScroll);
      }
    };

    container.addEventListener('scroll', handleScroll, { passive: true });
    return () => {
      container.removeEventListener('scroll', handleScroll);
      if (scrollRaf) cancelAnimationFrame(scrollRaf);
    };
  }, [isSettled]);

  // JS-based smooth scroll snapping between segments
  useEffect(() => {
    if (!isSettled) return;
    const container = containerRef.current;
    if (!container) return;

    const easeInOutCubic = (t) =>
      t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    const smoothScrollTo = (targetY, duration = 900) => {
      const startY = container.scrollTop;
      const distance = targetY - startY;
      const startTime = performance.now();

      const step = (currentTime) => {
        const elapsed = currentTime - startTime;
        const p = Math.min(elapsed / duration, 1);
        container.scrollTop = startY + distance * easeInOutCubic(p);
        if (p < 1) requestAnimationFrame(step);
        else isSnappingRef.current = false;
      };

      isSnappingRef.current = true;
      requestAnimationFrame(step);
    };

    const getSnapPoints = () => {
      const points = [0];
      const eco = document.getElementById('ecosystem-segment');
      if (eco) points.push(eco.offsetTop);
      const lifeSaved = document.getElementById('life-saved-segment');
      if (lifeSaved) points.push(lifeSaved.offsetTop);
      return points;
    };

    let wheelAccumulator = 0;
    let wheelTimeout = null;

    const handleWheel = (e) => {
      if (isSnappingRef.current) {
        e.preventDefault();
        return;
      }

      const snapPoints = getSnapPoints();
      if (snapPoints.length === 0) return;
      const ecoPoint = snapPoints[1] || 0;
      const lastSnapPoint = snapPoints[snapPoints.length - 1];
      const currentY = container.scrollTop;

      if (e.deltaY < 0 && currentY <= ecoPoint + 200) {
        e.preventDefault();
        smoothScrollTo(0, 800);
        return;
      }

      if (currentY >= lastSnapPoint - 10 && e.deltaY > 0) {
        return;
      }

      e.preventDefault();
      wheelAccumulator += e.deltaY;

      clearTimeout(wheelTimeout);
      wheelTimeout = setTimeout(() => {
        const curY = container.scrollTop;
        const points = getSnapPoints();
        const direction = wheelAccumulator > 0 ? 1 : -1;
        wheelAccumulator = 0;

        let target = null;
        if (direction > 0) {
          target = points.find((p) => p > curY + 50);
        } else {
          target = [...points].reverse().find((p) => p < curY - 50);
        }

        if (target !== undefined && target !== null) {
          smoothScrollTo(target, 800);
        }
      }, 25);
    };

    container.addEventListener('wheel', handleWheel, { passive: false });
    return () => {
      container.removeEventListener('wheel', handleWheel);
      clearTimeout(wheelTimeout);
    };
  }, [isSettled]);

  return (
    <div className={styles.container} data-theme={theme} ref={containerRef}>
      {/* ─── AMBIENT BACKGROUND WITH DYNAMIC GLOWING ORBS ─── */}
      <div className={styles.ambientBackground}>
        <div className={styles.orbPrimary} />
        <div className={styles.orbSecondary} />
        <div className={styles.orbTertiary} />
      </div>

      {/* ─── PURE APPLE HEALTHCARE LOADER UI (removed after heart glide settles) ─── */}
      {!isSettled && (
        <div className={`${styles.loaderUI} ${isHeroRevealed ? styles.fadeOut : ''}`}>
          <div className={styles.medicalStatusBadge}>
            <div className={styles.pulseDot} />
            <span>ORGAN TRANSPORTS NETWORK &bull; LIVE LOGISTICS TELEMETRY</span>
          </div>

          <div className={styles.medicalHalo} />

          <div className={styles.loaderBottomGroup}>
            <div className={styles.brandContainer}>
              <div className={styles.loaderLogoWrap}>
                <img
                  src="/White and Blue Modern Health Care Presentation.png"
                  alt="Jeevan Setu"
                  className={styles.loaderLogoImg}
                />
              </div>
              <div className={styles.loaderBrandWords}>
                <span className={styles.brandText}>Jeevan</span>
                <span className={styles.brandDot} />
                <span className={`${styles.brandText} ${styles.brandAccent}`}>Setu</span>
              </div>
            </div>
            <div className={styles.loaderSubtitle}>THE FUTURE OF ORGAN TRANSPLANTATION</div>

            <div className={styles.progressBarContainer}>
              <div
                ref={progressFillRef}
                className={styles.progressBarFill}
                style={{ transform: 'scaleX(0.02)' }}
              />
            </div>
            <div ref={progressTextRef} className={styles.progressText}>0%</div>
            <div className={styles.loadingText}>INITIALIZING TRANSPORTS NETWORK...</div>
          </div>
        </div>
      )}

      {/* ─── PRE-MOUNTED HERO SHELL (reveals via pure GPU CSS without mid-glide DOM construction stall) ─── */}
      <nav className={`${styles.navbar} ${isHeroRevealed ? styles.navbarVisible : ''}`}>
        <div className={styles.navLogoSection}>
          <div
            className={styles.navLogoIcon}
            style={{
              width: 67,
              height: 67,
              borderRadius: 16,
              overflow: 'hidden',
              flexShrink: 0,
              border: theme === 'dark'
                ? '2px solid rgba(255,255,255,0.9)'
                : '2px solid rgba(20,184,166,0.5)',
              background: theme === 'dark'
                ? '#ffffff'
                : 'rgba(20,184,166,0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: theme === 'dark'
                ? '0 0 0 3px rgba(255,255,255,0.2), 0 0 22px rgba(255,255,255,0.55), 0 0 48px rgba(255,255,255,0.18)'
                : '0 0 28px rgba(20,184,166,0.4), inset 0 0 12px rgba(20,184,166,0.1)',
              transition: 'all 0.35s ease',
            }}
          >
            <img
              src="/White and Blue Modern Health Care Presentation.png"
              alt="Jeevan Setu"
              style={{
                width: 65,
                height: 65,
                objectFit: 'contain',
                filter: theme === 'dark'
                  ? 'drop-shadow(0 0 4px rgba(20,184,166,0.6))'
                  : 'none',
                transition: 'filter 0.35s ease',
              }}
            />
          </div>
          <div className={styles.navLogoTextGroup}>
            <div className={styles.navBrandText} style={{ fontSize: '1.25rem', fontWeight: 900 }}>
              Jeevan<span className={styles.accentText}> Setu</span>
            </div>
            <div className={styles.navSubtitle}>Smart Organ Transit Network</div>
          </div>
        </div>

        <div className={styles.navCenterLinks}>
          <a
            href="#home"
            className={`${styles.navLink} ${styles.navLinkActive}`}
            onClick={(e) => {
              e.preventDefault();
              if (containerRef.current) containerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
            }}
          >
            Home
          </a>
          <a
            href="#ecosystem-segment"
            className={styles.navLink}
            onClick={(e) => {
              e.preventDefault();
              const eco = document.getElementById('ecosystem-segment');
              if (eco) eco.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            Ecosystem
          </a>
          <a
            href="#life-saved-segment"
            className={styles.navLink}
            onClick={(e) => {
              e.preventDefault();
              const lifeSaved = document.getElementById('life-saved-segment');
              if (lifeSaved) lifeSaved.scrollIntoView({ behavior: 'smooth' });
            }}
          >
            Life Saved
          </a>
        </div>

        <div className={styles.navRight}>
          <button
            className={styles.themeToggleBtn}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>

          <div className={styles.loginDropdownContainer} ref={dropdownRef}>
            <Button
              variant="primary"
              size="md"
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
            >
              Log in as <ChevronDown size={16} style={{ marginLeft: '4px' }} />
            </Button>
            {isDropdownOpen && (
              <div className={styles.dropdownMenu}>
                <Link to="/login?role=donor" className={styles.dropdownItem} onClick={() => setIsDropdownOpen(false)}>
                  <HeartPulse size={16} className={styles.dropdownIcon} /> Donor Login
                </Link>
                <Link to="/login?role=hospital" className={styles.dropdownItem} onClick={() => setIsDropdownOpen(false)}>
                  <Building2 size={16} className={styles.dropdownIcon} /> Hospital Login
                </Link>
                <Link to="/login?role=receiver" className={styles.dropdownItem} onClick={() => setIsDropdownOpen(false)}>
                  <User size={16} className={styles.dropdownIcon} /> Receiver Login
                </Link>
                <Link to="/login?role=admin" className={styles.dropdownItem} onClick={() => setIsDropdownOpen(false)}>
                  <ShieldCheck size={16} className={styles.dropdownIcon} /> Admin Login
                </Link>
              </div>
            )}
          </div>
        </div>
      </nav>

      <div className={`${styles.heroUI} ${styles.sectionHero} ${isHeroRevealed ? styles.heroVisible : styles.heroHidden}`}>
        <main className={styles.mainContent}>
          <div className={`${styles.textContent} ${isHeroRevealed ? styles.textContentVisible : ''}`}>
            <h1 className={styles.headline}>
              Every donation deserves <br />
              <span className={styles.highlightText}>absolute trust.</span>
            </h1>
            <p className={styles.paragraph}>
              Jeevan Setu is a blockchain-powered organ transit ecosystem.
              We bring total transparency, impenetrable cold-chain security, and AI-driven
              matching to the gift of life.
            </p>

            <div className={styles.featureGrid}>
              <Link to="/login?role=hospital" className={`${styles.portalCard} ${styles.cardGreen}`} data-theme={theme}>
                <div className={styles.portalLeft}>
                  <div className={styles.portalIconRing}>
                    <Building2 size={24} strokeWidth={2} />
                  </div>
                  <div className={styles.portalTextGroup}>
                    <div className={styles.portalTitle}>Enter as Hospital</div>
                    <div className={styles.portalSub}>Authorized medical center</div>
                  </div>
                </div>
                <div className={styles.portalArrowOuter}>
                  <div className={styles.portalArrowInner}>
                    <ArrowRight size={18} strokeWidth={2.5} />
                  </div>
                </div>
              </Link>

              <Link to="/login?role=admin" className={`${styles.portalCard} ${styles.cardAmber}`} data-theme={theme}>
                <div className={styles.portalLeft}>
                  <div className={styles.portalIconRing}>
                    <ShieldCheck size={24} strokeWidth={2} />
                  </div>
                  <div className={styles.portalTextGroup}>
                    <div className={styles.portalTitle}>Enter as Admin</div>
                    <div className={styles.portalSub}>System administration &amp; governance</div>
                  </div>
                </div>
                <div className={styles.portalArrowOuter}>
                  <div className={styles.portalArrowInner}>
                    <ArrowRight size={18} strokeWidth={2.5} />
                  </div>
                </div>
              </Link>
            </div>

            <div className={styles.ctaGroup}>
              <Link to="/login?role=network" style={{ textDecoration: 'none' }}>
                <Button variant="primary" size="lg" className={styles.btnExplore}>
                  Enter Network Portal
                </Button>
              </Link>
            </div>
          </div>
        </main>
      </div>

      {/* ─── SINGLE CONTINUOUS 3D HEART INSTANCE (pure GPU translate3d + scale) ─── */}
      <div
        ref={heartWrapperRef}
        className={`${styles.heartWrapper} ${isHeroRevealed ? styles.heartShiftRight : styles.heartLoading}`}
      >
        <Heart3D
          mousePosRef={mousePosRef}
          modelUrl={theme === 'light' ? '/heart3d_draco.glb' : '/heart3d_night_draco.glb'}
          className={theme === 'light' ? styles.heart3DBeatingDay : styles.heart3DBeating}
          auraClassName={theme === 'light' ? styles.heartAuraDay : styles.heartAura}
          onLoadProgress={handleHeartProgress}
          onReady={handleHeartReady}
        />
      </div>

      {/* ─── BELOW-THE-FOLD SEGMENTS (mounted after entry glide finishes so 0 layout work happens mid-flight) ─── */}
      {isSettled && (
        <>
          <div className={styles.sectionDivider} />
          <EcosystemSegment id="ecosystem-segment" theme={theme} />
          <div className={styles.sectionDivider} />
          <LifeSavedSegment theme={theme} />
          <div className={styles.sectionDivider} />
          <HomeFooter theme={theme} />
        </>
      )}
    </div>
  );
};

export default Home;
