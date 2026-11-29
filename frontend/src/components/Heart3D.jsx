import React, { useEffect, useRef, useState } from 'react';
import '@google/model-viewer';

if (typeof window !== 'undefined' && typeof customElements !== 'undefined') {
  const ModelViewerCtor = customElements.get('model-viewer');
  if (ModelViewerCtor) {
    ModelViewerCtor.dracoDecoderLocation = '/draco/';
  }
}

const Heart3D = ({
  mousePosRef,
  mousePos,
  modelUrl,
  className,
  auraClassName,
  onLoadProgress,
  onReady,
}) => {
  const modelRef = useRef(null);
  const [isLoaded, setIsLoaded] = useState(false);
  const readyFiredRef = useRef(false);
  const callbacksRef = useRef({ onLoadProgress, onReady });
  const currentPosRef = useRef({ x: 0, y: 0 });
  const orbitRafRef = useRef(null);

  useEffect(() => {
    callbacksRef.current = { onLoadProgress, onReady };
  }, [onLoadProgress, onReady]);

  useEffect(() => {
    const viewer = modelRef.current;
    if (!viewer) return;

    readyFiredRef.current = false;
    let raf1 = 0;
    let raf2 = 0;

    const markReady = () => {
      if (readyFiredRef.current) return;
      readyFiredRef.current = true;
      // Wait two frames so the first WebGL draw has committed cleanly before sliding.
      raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setIsLoaded(true);
          callbacksRef.current.onLoadProgress?.(1);
          callbacksRef.current.onReady?.();
        });
      });
    };

    const handleProgress = (e) => {
      const p = Number(e?.detail?.totalProgress);
      if (Number.isFinite(p)) {
        callbacksRef.current.onLoadProgress?.(Math.min(1, Math.max(0, p)));
      }
    };

    viewer.addEventListener('progress', handleProgress);
    viewer.addEventListener('load', markReady);

    if (viewer.loaded || viewer.modelIsVisible) {
      markReady();
    }

    return () => {
      viewer.removeEventListener('progress', handleProgress);
      viewer.removeEventListener('load', markReady);
      if (raf1) cancelAnimationFrame(raf1);
      if (raf2) cancelAnimationFrame(raf2);
    };
  }, [modelUrl]);

  useEffect(() => {
    const startOrbitLoop = () => {
      if (orbitRafRef.current) return;

      const step = () => {
        const target = mousePosRef?.current || mousePos || { x: 0, y: 0 };
        const cur = currentPosRef.current;
        const dx = target.x - cur.x;
        const dy = target.y - cur.y;

        cur.x += dx * 0.1;
        cur.y += dy * 0.1;

        if (modelRef.current) {
          const theta = cur.x * -42;
          const phi = 90 + cur.y * -18;
          modelRef.current.cameraOrbit = `${theta.toFixed(2)}deg ${phi.toFixed(2)}deg 105%`;
        }

        if (Math.abs(dx) > 0.001 || Math.abs(dy) > 0.001) {
          orbitRafRef.current = requestAnimationFrame(step);
        } else {
          orbitRafRef.current = null;
        }
      };

      orbitRafRef.current = requestAnimationFrame(step);
    };

    const handlePointerMove = () => {
      startOrbitLoop();
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    if (mousePos) {
      startOrbitLoop();
    }

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      if (orbitRafRef.current) {
        cancelAnimationFrame(orbitRafRef.current);
        orbitRafRef.current = null;
      }
    };
  }, [mousePosRef, mousePos]);

  return (
    <div style={{ width: '100%', height: '100%', position: 'relative' }}>
      {auraClassName && (
        <div
          className={auraClassName}
          style={{
            opacity: isLoaded ? undefined : 0.35,
            transition: 'opacity 0.6s ease',
          }}
        />
      )}
      <div
        style={{
          width: '100%',
          height: '100%',
          position: 'relative',
          zIndex: 5,
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          opacity: isLoaded ? 1 : 0,
          transform: isLoaded
            ? 'translate3d(0, 0, 0) scale(1)'
            : 'translate3d(0, 10px, 0) scale(0.88)',
          transition:
            'opacity 0.55s cubic-bezier(0.22, 1, 0.36, 1), transform 0.6s cubic-bezier(0.22, 1, 0.36, 1)',
          willChange: 'transform, opacity',
        }}
      >
        <div
          className={isLoaded ? className : undefined}
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            justifyContent: 'center',
            alignItems: 'center',
            willChange: 'transform',
          }}
        >
          <model-viewer
            ref={modelRef}
            src={modelUrl || '/heart3d.glb'}
            alt="Jeevan Setu 3D Holographic Heart"
            shadow-intensity="0"
            environment-image="neutral"
            exposure="1"
            loading="eager"
            interaction-prompt="none"
            style={{
              width: '100%',
              height: '100%',
              backgroundColor: 'transparent',
              '--progress-bar-color': 'transparent',
              '--progress-bar-height': '0px',
              pointerEvents: 'none',
            }}
          />
        </div>
      </div>
    </div>
  );
};

export default Heart3D;
