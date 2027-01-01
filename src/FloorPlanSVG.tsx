import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import './FloorPlanSVG.css';
import type { ImageBox } from './types';

interface FloorPlanSVGProps {
  children?: React.ReactNode;
  href?: string;
  image?: ImageBox;
  /** Controls shown over the top left corner of the plan. */
  overlay?: React.ReactNode;
}

type ViewBox = { x: number; y: number; w: number; h: number };

const PLAN_W = 1200;
const PLAN_H = 800;
const HOME: ViewBox = { x: -0.5, y: -0.5, w: PLAN_W, h: PLAN_H + 1 };
const MIN_W = PLAN_W / 20;    // 20x zoom in
const MAX_W = PLAN_W * 1.5;   // a little room to zoom out past the whole plan
const DRAG_THRESHOLD = 4;     // px of movement before a press becomes a pan instead of a click

/**
 * The floor plan image plus room overlays, with pan and zoom:
 * - pinch (trackpad or touch) or ctrl/cmd + wheel zooms around the pointer
 * - two-finger scroll / wheel pans
 * - dragging pans (a short press still clicks the room under it)
 * The view is kept when switching floors so the same area can be compared.
 */
function FloorPlanSVG({ children, href = 'assets/King_EnGeo_Floor1.png', image, overlay }: FloorPlanSVGProps) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [view, setView] = useState<ViewBox>(HOME);
  // native listeners read the latest view from here
  const viewRef = useRef(view);
  useLayoutEffect(() => { viewRef.current = view; }, [view]);

  const clampView = (v: ViewBox): ViewBox => {
    // keep at least half the visible width/height over the plan
    const x = Math.min(Math.max(v.x, -v.w / 2), PLAN_W - v.w / 2);
    const y = Math.min(Math.max(v.y, -v.h / 2), PLAN_H - v.h / 2);
    return { ...v, x, y };
  };

  /** Plan units per screen pixel (same on both axes with preserveAspectRatio meet). */
  const unitsPerPx = () => {
    const ctm = svgRef.current?.getScreenCTM();
    return ctm ? 1 / ctm.a : 1;
  };

  const toPlan = (clientX: number, clientY: number) => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return { x: 0, y: 0 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };

  const zoomAt = useCallback((clientX: number, clientY: number, factor: number) => {
    const v = viewRef.current;
    const w = Math.min(Math.max(v.w / factor, MIN_W), MAX_W);
    const k = w / v.w;
    if (k === 1) return;
    const p = toPlan(clientX, clientY);
    const next = clampView({ x: p.x - (p.x - v.x) * k, y: p.y - (p.y - v.y) * k, w, h: v.h * k });
    viewRef.current = next;
    setView(next);
  }, []);

  const panBy = useCallback((dxPx: number, dyPx: number) => {
    const v = viewRef.current;
    const u = unitsPerPx();
    const next = clampView({ ...v, x: v.x - dxPx * u, y: v.y - dyPx * u });
    viewRef.current = next;
    setView(next);
  }, []);

  // Wheel and Safari gesture events must be non-passive to stop the browser zooming the whole tab.
  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? svg.clientHeight : 1;
      if (e.ctrlKey || e.metaKey) {
        // trackpad pinch arrives as ctrl+wheel in Chrome, Edge and Firefox
        zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * scale * 0.01));
      } else {
        panBy(-e.deltaX * scale, -e.deltaY * scale);
      }
    };

    // Safari reports trackpad pinch as gesture events with a cumulative scale
    let lastScale = 1;
    type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };
    const onGestureStart = (e: Event) => { e.preventDefault(); lastScale = 1; };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as GestureEvent;
      zoomAt(g.clientX, g.clientY, g.scale / lastScale);
      lastScale = g.scale;
    };
    const onGestureEnd = (e: Event) => e.preventDefault();

    svg.addEventListener('wheel', onWheel, { passive: false });
    svg.addEventListener('gesturestart', onGestureStart);
    svg.addEventListener('gesturechange', onGestureChange);
    svg.addEventListener('gestureend', onGestureEnd);
    return () => {
      svg.removeEventListener('wheel', onWheel);
      svg.removeEventListener('gesturestart', onGestureStart);
      svg.removeEventListener('gesturechange', onGestureChange);
      svg.removeEventListener('gestureend', onGestureEnd);
    };
  }, [zoomAt, panBy]);

  // Drag to pan with mouse/pen/one finger; pinch with two fingers on touch screens.
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const pressStart = useRef<{ x: number; y: number } | null>(null);
  const pinchDist = useRef(0);
  const [panning, setPanning] = useState(false);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 1) {
      pressStart.current = { x: e.clientX, y: e.clientY };
      dragged.current = false;
    } else if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinchDist.current = Math.hypot(a.x - b.x, a.y - b.y);
      dragged.current = true;
    }
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    pointers.current.set(e.pointerId, cur);

    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDist.current > 0) zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, dist / pinchDist.current);
      pinchDist.current = dist;
      return;
    }

    const start = pressStart.current;
    if (!dragged.current && start && Math.hypot(cur.x - start.x, cur.y - start.y) > DRAG_THRESHOLD) {
      dragged.current = true;
      setPanning(true);
      // keep receiving moves even if the pointer leaves the panel
      svgRef.current?.setPointerCapture(e.pointerId);
    }
    if (dragged.current) panBy(cur.x - prev.x, cur.y - prev.y);
  };

  const onPointerUp = (e: React.PointerEvent<SVGSVGElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinchDist.current = 0;
    if (pointers.current.size === 0) setPanning(false);
  };

  // A drag shouldn't also select or paint the room it ended on.
  const onClickCapture = (e: React.MouseEvent) => {
    if (dragged.current) {
      e.stopPropagation();
      dragged.current = false;
    }
  };

  const zoomCenter = (factor: number) => {
    const r = svgRef.current?.getBoundingClientRect();
    if (r) zoomAt(r.left + r.width / 2, r.top + r.height / 2, factor);
  };

  const zoomPct = Math.round((HOME.w / view.w) * 100);

  return (
    <div className="floorplan-viewport">
      <svg
        ref={svgRef}
        className={panning ? 'panning' : undefined}
        xmlns="http://www.w3.org/2000/svg"
        preserveAspectRatio="xMidYMid meet"
        xmlnsXlink="http://www.w3.org/1999/xlink"
        version="1.1"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onClickCapture={onClickCapture}
      >
        <g>
          <image
            x={image?.x ?? -0.5}
            y={image?.y ?? -0.5}
            width={image?.width ?? PLAN_W}
            height={image?.height ?? PLAN_H}
            preserveAspectRatio="none"
            href={href}
          />
        </g>
        <g id="svg-spaces">
          {children}
        </g>
      </svg>
      {overlay}
      <div className="zoom-controls btn-group-vertical btn-group-sm" role="group" aria-label="Zoom">
        <button type="button" className="btn btn-light" onClick={() => zoomCenter(1.5)} aria-label="Zoom in">+</button>
        <button type="button" className="btn btn-light" onClick={() => zoomCenter(1 / 1.5)} aria-label="Zoom out">−</button>
        <button type="button" className="btn btn-light" onClick={() => setView(HOME)} title="Fit whole floor" aria-label="Reset zoom">{zoomPct}%</button>
      </div>
    </div>
  );
}

export default FloorPlanSVG;
