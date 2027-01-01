import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  Waves,
  SlidersHorizontal,
  Download,
  ChevronLeft,
  ChevronRight,
  Box,
  ChartSpline,
  TriangleAlert,
  CircleCheck,
  Play,
  Pause,
  RotateCcw,
  ChevronDown,
  X,
  RefreshCw,
  ArrowUpRight,
  ArrowRight,
  Activity,
} from "lucide-react";
import { createMugStudio, type StudioHandle, type StudioSizing } from "./render/studio";
import {
  DEFAULT_CONFIG,
  DEFAULT_RATE_HZ,
  DEFAULT_SCALE,
  DEFAULT_SEED,
  DEFAULT_SPREAD,
  DEFAULT_STEPS,
  DIAMETERS_MM,
  DURATION_S,
  FLUID_PRESETS,
  MODAL_GAMMA_11,
  MUG_PRESETS,
  harmonicAmplification,
  makeWalks,
  radialSloshProfile,
  runWidthSweep,
  solveWalkResponse,
  summarizeWalkCadences,
  type FluidId,
  type MugPhysics,
  type SimulationConfig,
  type SyntheticWalk,
  type WalkResponse,
  type WidthSweepRow,
} from "./physics/engine";

const fixed = (x: number, n = 1) => x.toFixed(n);
const pad = (n: number) => String(n).padStart(2, "0");
const times = <T,>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i));
const tickAt = (t: number) => Math.min(DEFAULT_STEPS, Math.max(0, Math.round(t * DEFAULT_RATE_HZ)));

interface ActiveMug extends WidthSweepRow, WalkResponse {}

const traceVec = (m: WalkResponse, t: number): [number, number] => {
  const k = tickAt(t);
  return [-(m.x?.[k] ?? 0), m.z?.[k] ?? 0];
};
const traceAmp = (m: WalkResponse, t: number) => Math.hypot(...traceVec(m, t));

const TABS = ["Simulation", "48 Widths", "Resonance", "120 Walks"] as const;

function WidthSelect({ width, onChange, label }: { width: number; onChange: (v: number) => void; label: string }) {
  return (
    <label className="select">
      {width} mm
      <ChevronDown size={15} />
      <select aria-label={label} value={width} onChange={(e) => onChange(Number(e.target.value))}>
        {DIAMETERS_MM.map((d) => (
          <option key={d} value={d}>
            {d} mm
          </option>
        ))}
      </select>
    </label>
  );
}

function RangeField({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
  unit,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min: number;
  max: number;
  step?: number;
  unit: string;
}) {
  return (
    <label className="field">
      <span>
        {label}
        <b>
          {value}
          {unit}
        </b>
      </span>
      <input
        type="range"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        min={min}
        max={max}
        step={step}
        style={{ "--progress": `${((value - min) * 100) / Math.max(1e-6, max - min)}%` } as React.CSSProperties}
      />
    </label>
  );
}

function SettingsDialog({
  cfg,
  onUpdate,
  onClose,
}: {
  cfg: SimulationConfig;
  onUpdate: (next: SimulationConfig) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState<SimulationConfig>(cfg);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  const setField =
    <K extends keyof SimulationConfig>(key: K) =>
    (value: SimulationConfig[K]) =>
      setDraft((v) => ({ ...v, [key]: value }));

  return (
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
    >
      <section>
        <div className="space">
          <h2>Simulation Controls</h2>
          <button type="button" aria-label="Close controls" onClick={onClose}>
            <X />
          </button>
        </div>
        <p>
          Configure liquid volume, rim clearance mode, gait cadence, hand excitation amplitude, and Mayer &amp;
          Krechetnikov capillary dispersion.
        </p>

        <div className="preset-row" role="group" aria-label="Geometry mode">
          <button
            type="button"
            className="pill mode-pill"
            aria-pressed={draft.geometryMode === "equal-gap"}
            onClick={() => setField("geometryMode")("equal-gap")}
          >
            Equal Rim Gap
          </button>
          <button
            type="button"
            className="pill mode-pill"
            aria-pressed={draft.geometryMode === "fixed-height"}
            onClick={() => setField("geometryMode")("fixed-height")}
          >
            Fixed Mug Height ({draft.fixedHeightMm} mm)
          </button>
        </div>

        {draft.geometryMode === "equal-gap" ? (
          <RangeField label="Rim gap (headspace)" unit=" mm" value={draft.gapMm} min={5} max={22} onChange={setField("gapMm")} />
        ) : (
          <RangeField
            label="Fixed inside height"
            unit=" mm"
            value={draft.fixedHeightMm}
            min={108}
            max={135}
            onChange={setField("fixedHeightMm")}
          />
        )}

        <RangeField label="Liquid volume" unit=" ml" value={draft.volumeMl} min={180} max={360} step={10} onChange={setField("volumeMl")} />
        <RangeField label="Walking step cadence" unit="%" value={draft.pacePct} min={75} max={125} step={5} onChange={setField("pacePct")} />
        <RangeField label="Hand excitation amplitude" unit="%" value={draft.strengthPct} min={40} max={160} step={5} onChange={setField("strengthPct")} />

        <label className="space" style={{ margin: "12px 0", cursor: "pointer" }}>
          <span>Include capillary surface-tension term (σ/ρ·k³)</span>
          <input
            type="checkbox"
            checked={draft.includeCapillary}
            onChange={(e) => setField("includeCapillary")(e.target.checked)}
          />
        </label>

        <div className="space" style={{ margin: "14px 0" }}>
          <div>
            <strong>120 paired walks</strong>
            <div style={{ color: "var(--muted)", fontSize: "0.82rem" }}>Seed {draft.seed}</div>
          </div>
          <button type="button" className="outline" onClick={() => setField("seed")(draft.seed + 1)}>
            <RefreshCw size={14} /> New seed
          </button>
        </div>

        <div className="space" style={{ marginTop: 18 }}>
          <button type="button" className="outline" onClick={() => setDraft(DEFAULT_CONFIG)}>
            <RotateCcw size={15} /> Reset defaults
          </button>
          <button
            type="button"
            className="primary"
            onClick={() => {
              onUpdate(draft);
              onClose();
            }}
          >
            Run 5,760 trials <ArrowRight size={15} />
          </button>
        </div>
      </section>
    </dialog>
  );
}

function Mug3D({
  m,
  fluidId,
  t,
  sizing,
  walk,
  strength,
  onFail,
}: {
  m: ActiveMug;
  fluidId: FluidId;
  t: number;
  sizing: StudioSizing;
  walk: SyntheticWalk;
  strength: number;
  onFail: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const studioRef = useRef<StudioHandle | null>(null);

  useLayoutEffect(() => {
    if (!canvasRef.current) return;
    const handle = createMugStudio(canvasRef.current, m, fluidId, onFail);
    studioRef.current = handle;
    return () => handle.dispose();
  }, [m.width, m.h, m.gap, m.insideHeightMm, fluidId]);

  useLayoutEffect(() => {
    const offset = -walk.hand[tickAt(t)] * DEFAULT_SCALE * Math.exp(DEFAULT_SPREAD * walk.intensity) * strength * 1000;
    const [vx, vz] = traceVec(m, t);
    studioRef.current?.draw(vx, vz, t, (age) => traceVec(m, t - age), sizing, offset);
  }, [m, t, sizing, walk, strength]);

  return (
    <div className="stage">
      <div className="floor" />
      <canvas aria-label={`${m.width} mm 3D ceramic mug. Drag to orbit and double click to reset.`} ref={canvasRef} />
    </div>
  );
}

function CrossSection({
  m,
  t,
  index,
  sizing,
  fluidId,
}: {
  m: ActiveMug;
  t: number;
  index: number;
  sizing: StudioSizing;
  fluidId: FluidId;
}) {
  // Continuous signed forward-travel axial slice (x-axis) — smoothly crosses zero with zero discontinuities,
  // while the rim status uses full 2D peak magnitude hypot(x, z).
  const [x, z] = traceVec(m, t);
  const peak2d = Math.hypot(x, z);
  const axialRise = x;
  const sc = Math.min(290 / (sizing.total + 9), 340 / Math.max(40, sizing.w - 30));
  const R = m.r * sc;
  const H = m.insideHeightMm * sc;
  const y = 330 - H;
  const cy = y + m.gap * sc;
  const cc = peak2d > m.gap || m.overflowsAtRest ? "#ff807c" : "#74f8c2";
  const gradId = `coffee-sec-${index}-${fluidId}`;
  const isWater = fluidId === "water";
  const isLatte = fluidId === "latte";

  const pts = times(85, (i) => {
    const u = i / 42 - 1;
    const prof = u >= 0 ? radialSloshProfile(u) : -radialSloshProfile(-u);
    return `${(300 + R * u).toFixed(1)},${(cy - sc * axialRise * prof).toFixed(1)}`;
  }).join(" L");

  const spillSide = axialRise >= 0 ? 1 : -1;
  const axialSpill = Math.max(0, Math.abs(axialRise) - m.gap);

  return (
    <div className="stage sectionView">
      <svg viewBox="40 0 520 420" role="img" aria-label={`Bessel J1 cross section. Axial wave ${fixed(axialRise)} mm, 2D peak ${fixed(peak2d)} mm`}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            {isWater ? (
              <>
                <stop stopColor="#9be2f7" />
                <stop offset="0.3" stopColor="#3585a8" />
                <stop offset="1" stopColor="#12384b" />
              </>
            ) : isLatte ? (
              <>
                <stop stopColor="#fbf4e8" />
                <stop offset="0.16" stopColor="#e5c8a2" />
                <stop offset="0.6" stopColor="#9b6a3f" />
                <stop offset="1" stopColor="#5a361a" />
              </>
            ) : (
              <>
                <stop stopColor="#f1af57" />
                <stop offset="0.18" stopColor="#b56021" />
                <stop offset="0.56" stopColor="#67290b" />
                <stop offset="1" stopColor="#2c1006" />
              </>
            )}
          </linearGradient>
          <linearGradient id={`${gradId}-wall`}>
            <stop stopColor="#a49c8f" />
            <stop offset="0.21" stopColor="#fbf4ed" />
            <stop offset="0.65" stopColor="#b9ac9d" />
            <stop offset="0.99" stopColor="#fff7eb" />
          </linearGradient>
        </defs>
        <path
          d={`M${300 - R - 7} ${y} V318 Q${300 - R - 7} 336 ${311 - R} 336 H${289 + R} Q${307 + R} 336 ${307 + R} 318 V${y}`}
          fill="#1a1a19"
          stroke={`url(#${gradId}-wall)`}
          strokeWidth="13"
          strokeLinecap="round"
        />
        <path
          d={`M${pts} L${300 + R} 323 Q${300 + R} 330 ${294 + R} 330 H${306 - R} Q${300 - R} 330 ${300 - R} 323 Z`}
          fill={`url(#${gradId})`}
        />
        <path d={`M${pts}`} fill="none" stroke={isWater ? "#d8f5ff" : "#ffd79a"} strokeWidth="3" />
        <path d={`M${272 - R} ${y} H${328 + R}`} stroke={cc} strokeDasharray="6 5" strokeWidth="1.6" />
        <path d={`M${300 - R} ${cy} H${300 + R}`} stroke="#fff" opacity="0.45" strokeDasharray="2 5" />
        <text x={286 - R} y={y - 10} fill={cc} textAnchor="end" fontSize="14">
          {m.overflowsAtRest ? "Overflows at rest" : `Rim (${fixed(m.gap, 1)} mm gap)`}
        </text>
        <path d={`M${300 - R} 356 v10 m0 -5 h${2 * R} m0 -5 v10`} stroke="#aaa" />
        <text x="300" y="395" fill="white" textAnchor="middle" fontSize="15">
          {m.width} mm · axial {axialRise >= 0 ? "+" : ""}{fixed(axialRise, 1)} mm · 2D crest {fixed(peak2d, 1)} mm
        </text>
        <circle cx={300 + spillSide * R} cy={cy - Math.abs(axialRise) * sc} r="4.8" fill={cc} />
        {axialSpill > 0 && (
          <g transform={`translate(${300 + spillSide * R} ${cy - Math.abs(axialRise) * sc}) scale(${spillSide} 1)`}>
            <path d="M0 0 Q20 -2 28 14" stroke={isWater ? "#7cd4f0" : "#e8a146"} strokeWidth="5.5" fill="none" strokeLinecap="round" />
            {times(5, (i) => (
              <circle key={i} cx={32 + i * 4} cy={20 + i * i * 2.8} r={3.2 - 0.35 * i} fill={isWater ? "#9be2f7" : "#f6b25e"} />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}

function useContainerWidth(ref: React.RefObject<SVGSVGElement | null>) {
  const [w, setW] = useState(560);
  useLayoutEffect(() => {
    if (!ref.current) return;
    const ro = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) setW(Math.round(entry.contentRect.width));
    });
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, [ref]);
  return w;
}

function WaveTrace({
  m,
  t,
  index,
  maxMm,
  onSeek,
}: {
  m: ActiveMug;
  t: number;
  index: number;
  maxMm: number;
  onSeek: (sec: number) => void;
}) {
  const ref = useRef<SVGSVGElement>(null);
  const w = useContainerWidth(ref);
  const tiny = w < 330;
  const height = 118;
  const L = tiny ? 30 : 48;
  const R = w - 12;
  const B = height - 22;
  const T = 8;
  const px = (s: number) => L + (s * (R - L)) / DURATION_S;
  const py = (h: number) => B - (Math.min(maxMm, h) * (B - T)) / maxMm;

  const points = useMemo(
    () => times(961, (j) => `${px(j / 120).toFixed(1)},${py(traceAmp(m, j / 120)).toFixed(1)}`).join(" "),
    [m, w, maxMm],
  );
  const level = traceAmp(m, t);
  const gradId = `rise-grad-${index}`;

  const jumpFromPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    onSeek(Math.max(0, Math.min(DURATION_S, (DURATION_S * (e.clientX - rect.x - L)) / Math.max(1, R - L))));
  };

  return (
    <div className="trace">
      <div className="trace-head">
        <span>
          Wave rise <strong>{fixed(level)} mm</strong>
          <span style={{ color: "var(--muted)", marginLeft: 8, fontSize: "0.8rem" }}>
            / {fixed(m.gap, 1)} mm rim
          </span>
        </span>
        <button
          type="button"
          className="jump"
          onClick={() => onSeek(m.first === null ? m.maxAt : Math.min(DURATION_S, m.first + 0.001))}
        >
          {m.first === null ? `Peak ${fixed(m.peak)} mm` : `First spill ${fixed(m.first, 2)} s`}
        </button>
      </div>
      <svg
        ref={ref}
        className="traceSvg"
        viewBox={`0 0 ${w} ${height}`}
        role="img"
        aria-label={`Wave rise over 8 seconds. Peak ${fixed(m.peak)} mm.`}
        onPointerDown={(e) => {
          ref.current?.setPointerCapture(e.pointerId);
          jumpFromPointer(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) jumpFromPointer(e);
        }}
      >
        <defs>
          <linearGradient id={gradId} x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="var(--tone)" stopOpacity="0.48" />
            <stop offset="1" stopColor="var(--tone)" stopOpacity="0.03" />
          </linearGradient>
        </defs>
        {times(5, (j) => {
          const v = (j * maxMm) / 4;
          return (
            <g key={j}>
              <line x1={L} x2={R} y1={py(v)} y2={py(v)} stroke="#2d3237" />
              <text x={L - 6} y={py(v) + 3.5} textAnchor="end">
                {Math.round(v)}
                {tiny ? "" : " mm"}
              </text>
            </g>
          );
        })}
        {times(tiny ? 5 : 9, (j) => {
          const v = tiny ? j * 2 : j;
          return (
            <g key={j}>
              <line x1={px(v)} x2={px(v)} y1={T} y2={B} stroke="#23272b" />
              <text x={px(v)} y={B + 15} textAnchor="middle">
                {v}s
              </text>
            </g>
          );
        })}
        <polygon points={`${L},${B} ${points} ${R},${B}`} fill={`url(#${gradId})`} />
        <line x1={L} x2={R} y1={py(m.gap)} y2={py(m.gap)} stroke="#ff827b" strokeDasharray="5 4" strokeWidth="1.5" />
        <polyline points={points} fill="none" stroke="var(--tone)" strokeWidth={tiny ? 1.5 : 2} strokeLinejoin="round" />
        <path d={`M${px(t)} ${T} V${B}`} stroke="white" strokeWidth="1.2" />
        <circle cx={px(t)} cy={py(level)} r="4" fill="white" />
      </svg>
    </div>
  );
}

function WidthSweepView({
  rows,
  pair,
  onSetWidth,
  onBack,
  cfg,
}: {
  rows: WidthSweepRow[];
  pair: [ActiveMug, ActiveMug];
  onSetWidth: (slot: 0 | 1, width: number) => void;
  onBack: () => void;
  cfg: SimulationConfig;
}) {
  const [selected, setSelected] = useState(pair[1].width);
  const ref = useRef<SVGSVGElement>(null);
  const W = useContainerWidth(ref);
  const mobile = W < 520;
  const best = rows.reduce((a, b) => (a.count <= b.count ? a : b));
  const picked = rows[selected - 60] ?? rows[0];
  const x = (d: number) => 38 + ((d - 60) * (W - 58)) / 47;
  const y = (n: number) => 246 - n * 1.84;

  const pickAtPointer = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const d = Math.round(((e.clientX - rect.x - 38) * 47) / Math.max(1, W - 58) + 60);
    setSelected(Math.min(107, Math.max(60, d)));
  };

  return (
    <article>
      <div className="space">
        <div>
          <h1>Spills across 48 cylindrical mug widths (60–107 mm)</h1>
          <p>
            Fewest spills at <strong>{best.width} mm</strong> ({best.count}/120 walks · {fixed(best.hz, 2)} Hz ·{" "}
            {fixed(best.gap, 1)} mm rim gap) using <strong>{FLUID_PRESETS[cfg.fluidId].name}</strong> (ζ ={" "}
            {FLUID_PRESETS[cfg.fluidId].zeta}).
          </p>
        </div>
        <button type="button" className="outline" onClick={onBack}>
          Compare 3D <ArrowUpRight size={15} />
        </button>
      </div>

      <div className="preset-row" aria-label="Real-world mug presets">
        {MUG_PRESETS.map((p) => (
          <button
            key={p.label}
            type="button"
            className="pill"
            aria-pressed={selected === p.diameterMm}
            onClick={() => setSelected(p.diameterMm)}
          >
            {`${p.label} (${p.diameterMm} mm)`}
          </button>
        ))}
      </div>

      <svg
        ref={ref}
        viewBox={`0 0 ${W} 280`}
        className="sweep"
        role="img"
        aria-label="Spill count out of 120 walks across diameters 60 to 107 mm"
        onPointerDown={(e) => {
          ref.current?.setPointerCapture(e.pointerId);
          pickAtPointer(e);
        }}
        onPointerMove={(e) => {
          if (e.buttons === 1) pickAtPointer(e);
        }}
      >
        <defs>
          <linearGradient id="sweep-area" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor="#98c8de" stopOpacity="0.26" />
            <stop offset="1" stopColor="#98c8de" stopOpacity="0.01" />
          </linearGradient>
        </defs>
        {[0, 30, 60, 90, 120].map((n) => (
          <g key={n}>
            <path d={`M38 ${y(n)} H${W - 20}`} stroke="#2f3439" />
            <text x="30" y={y(n) + 4} textAnchor="end">
              {n}
            </text>
          </g>
        ))}
        {(mobile ? [60, 72, 84, 96, 107] : [60, 65, 70, 75, 80, 85, 90, 95, 100, 107]).map((n) => (
          <text key={n} x={x(n)} y="268" textAnchor="middle">
            {n} mm
          </text>
        ))}
        <path d={`M38 246 L${rows.map((d) => `${x(d.width)} ${y(d.count)}`).join(" L")} V246 Z`} fill="url(#sweep-area)" />
        <polyline points={rows.map((d) => `${x(d.width)},${y(d.count)}`).join(" ")} fill="none" stroke="#c6dce6" strokeWidth="2.2" />
        {rows.map((r) => (
          <circle key={r.width} cx={x(r.width)} cy={y(r.count)} r={mobile ? 2 : 3.2} fill="#dbe6ea" />
        ))}
        {pair.map((m, i) => (
          <g key={i} className={`c${i}`}>
            <path stroke="var(--tone)" strokeDasharray="4 4" d={`M${x(m.width)} 246 V${y(m.count)}`} />
            <circle r="6" fill="var(--tone)" cx={x(m.width)} cy={y(m.count)} />
          </g>
        ))}
        <circle r="9" fill="none" stroke="white" strokeWidth="1.6" cx={x(selected)} cy={y(picked.count)} />
      </svg>

      <div className="inspector">
        <WidthSelect width={selected} onChange={setSelected} label="Inspect mug diameter" />
        <strong>{picked.count} / 120</strong>
        <span>{fixed(picked.spillPct, 1)}% spilled</span>
        <span>{fixed(picked.h, 1)} mm depth</span>
        <span>{fixed(picked.gap, 1)} mm gap</span>
        <span>f₁₁ = {fixed(picked.hz, 2)} Hz</span>
        <span>Bo = {fixed(picked.bondNumber, 0)}</span>
        <div className="push">
          <button type="button" className="outline c0" onClick={() => onSetWidth(0, selected)}>
            <span className="dot" /> Set left
          </button>
          <button type="button" className="outline c1" onClick={() => onSetWidth(1, selected)}>
            <span className="dot" /> Set right
          </button>
        </div>
      </div>
    </article>
  );
}

function ResonancePhysicsView({
  rows,
  walks,
  pair,
  cfg,
}: {
  rows: WidthSweepRow[];
  walks: SyntheticWalk[];
  pair: [ActiveMug, ActiveMug];
  cfg: SimulationConfig;
}) {
  const fluid = FLUID_PRESETS[cfg.fluidId];
  const cad = useMemo(() => summarizeWalkCadences(walks), [walks]);

  // Chart 1: Natural frequency f_11(D) vs actual ensemble 10th-90th percentile walking harmonic bands
  const W = 560;
  const H = 265;
  const pad = { l: 48, r: 18, t: 18, b: 36 };
  const fx = (d: number) => pad.l + ((d - 60) / 47) * (W - pad.l - pad.r);
  const fy = (hz: number) => H - pad.b - ((hz - 1.0) / 3.5) * (H - pad.t - pad.b);

  // Chart 2: Bode amplification |H(f)| around Mug A's f_11 across fluids (Water vs Coffee vs Crema vs Latte)
  const fNat = pair[0].hz;
  const bx = (freq: number) => pad.l + ((freq - 1.0) / 4.0) * (W - pad.l - pad.r);
  const by = (gain: number) => H - pad.b - (Math.min(18, gain) / 18) * (H - pad.t - pad.b);
  const bodeCurve = (zeta: number) =>
    times(161, (i) => {
      const f = 1.0 + (i / 160) * 4.0;
      const g = Math.min(18, harmonicAmplification(f, fNat, zeta));
      return `${bx(f).toFixed(1)},${by(g).toFixed(1)}`;
    }).join(" ");

  return (
    <article>
      <div className="space">
        <div>
          <h1>Fluid Resonance &amp; Foam Damping Physics</h1>
          <p>
            Why everyday mugs (70–95 mm) spill: their fundamental sloshing frequency{" "}
            <span className="mono">f₁₁</span> falls right inside the core 10th–90th percentile second harmonic of human
            walking cadence (
            <span className="mono">
              2·f_step = {fixed(cad.p10 * 2, 2)}–{fixed(cad.p90 * 2, 2)} Hz
            </span>
            ). Narrowing the mug to 60 mm lifts <span className="mono">f₁₁</span> to{" "}
            <span className="mono">{fixed(rows[0].hz, 2)} Hz</span>—above the core harmonic band—while foam raises
            damping <span className="mono">ζ</span> and flattens the resonant peak.
          </p>
        </div>
      </div>

      <div className="grid-2">
        <section className="panel-card">
          <h2>Natural Frequency f₁₁(D) vs. Walking Harmonic Bands (p10–p90)</h2>
          <p style={{ fontSize: "0.84rem" }}>
            Shaded coral band: core 2nd walking harmonic (2·f_step, {fixed(cad.p10 * 2, 2)}–{fixed(cad.p90 * 2, 2)} Hz).
            Shaded blue band: 1st stride fundamental ({fixed(cad.p10, 2)}–{fixed(cad.p90, 2)} Hz).
          </p>
          <svg viewBox={`0 0 ${W} ${H}`} className="sweep" role="img" aria-label="Natural frequency versus mug diameter and walking harmonics">
            {/* 1st harmonic core band (p10-p90) */}
            <rect
              x={pad.l}
              y={fy(Math.min(4.5, cad.p90))}
              width={W - pad.l - pad.r}
              height={Math.max(2, fy(Math.max(1.0, cad.p10)) - fy(Math.min(4.5, cad.p90)))}
              fill="#7ab8ff"
              fillOpacity="0.18"
            />
            {/* 2nd harmonic core band (p10-p90) */}
            <rect
              x={pad.l}
              y={fy(Math.min(4.5, cad.p90 * 2))}
              width={W - pad.l - pad.r}
              height={Math.max(2, fy(Math.max(1.0, cad.p10 * 2)) - fy(Math.min(4.5, cad.p90 * 2)))}
              fill="#ff807c"
              fillOpacity="0.20"
            />
            {[1.5, 2.0, 2.5, 3.0, 3.5, 4.0, 4.5].map((hz) => (
              <g key={hz}>
                <line x1={pad.l} x2={W - pad.r} y1={fy(hz)} y2={fy(hz)} stroke="#2d3237" />
                <text x={pad.l - 7} y={fy(hz) + 4} textAnchor="end" fontSize="12.5">
                  {hz.toFixed(1)}
                </text>
              </g>
            ))}
            {[60, 72, 84, 96, 107].map((d) => (
              <text key={d} x={fx(d)} y={H - 12} textAnchor="middle" fontSize="12.5">
                {d} mm
              </text>
            ))}
            <polyline
              points={rows.map((r) => `${fx(r.width).toFixed(1)},${fy(r.hz).toFixed(1)}`).join(" ")}
              fill="none"
              stroke="#e5eff4"
              strokeWidth="2.5"
            />
            {pair.map((m, i) => (
              <g key={i} className={`c${i}`}>
                <circle cx={fx(m.width)} cy={fy(m.hz)} r="6.5" fill="var(--tone)" stroke="#0d0e10" strokeWidth="1.5" />
                <text x={fx(m.width)} y={fy(m.hz) - 12} textAnchor="middle" fill="var(--tone)" fontWeight="700" fontSize="13">
                  {`${m.width}mm (${fixed(m.hz, 2)} Hz)`}
                </text>
              </g>
            ))}
            <text x={W - pad.r - 4} y={fy(Math.min(4.35, cad.p90 * 2 - 0.12))} textAnchor="end" fill="#ff9e9b" fontSize="12.5">
              2× stride core (p10–p90)
            </text>
            <text x={W - pad.r - 4} y={fy(Math.min(2.05, cad.p90 - 0.08))} textAnchor="end" fill="#9bcaff" fontSize="12.5">
              1× stride core
            </text>
          </svg>
        </section>

        <section className="panel-card">
          <h2>Bode Amplification |H(f)| — Foam Damping (Sauret et al., 2015)</h2>
          <p style={{ fontSize: "0.84rem" }}>
            Resonant gain around {pair[0].width} mm mug (f₁₁ = {fixed(fNat, 2)} Hz): Water peak ={" "}
            <strong>{fixed(1 / (2 * 0.028), 1)}×</strong> vs. Foam Latte peak ={" "}
            <strong>{fixed(1 / (2 * 0.18), 1)}×</strong>.
          </p>
          <svg viewBox={`0 0 ${W} ${H}`} className="sweep" role="img" aria-label="Bode resonant amplification curves across four fluid damping levels">
            {[0, 4, 8, 12, 16].map((g) => (
              <g key={g}>
                <line x1={pad.l} x2={W - pad.r} y1={by(g)} y2={by(g)} stroke="#2d3237" />
                <text x={pad.l - 7} y={by(g) + 4} textAnchor="end" fontSize="12.5">
                  {g}×
                </text>
              </g>
            ))}
            {[1, 2, 3, 4, 5].map((f) => (
              <text key={f} x={bx(f)} y={H - 12} textAnchor="middle" fontSize="12.5">
                {f} Hz
              </text>
            ))}
            <line x1={bx(fNat)} x2={bx(fNat)} y1={pad.t} y2={H - pad.b} stroke="#64707a" strokeDasharray="4 4" />
            <polyline points={bodeCurve(0.028)} fill="none" stroke="#7ab8ff" strokeWidth="1.9" />
            <polyline points={bodeCurve(0.055)} fill="none" stroke="#ff807c" strokeWidth="2.2" />
            <polyline points={bodeCurve(0.11)} fill="none" stroke="#f5b963" strokeWidth="2.0" />
            <polyline points={bodeCurve(0.18)} fill="none" stroke="#74f8c2" strokeWidth="2.4" />
          </svg>
          <div className="preset-row" style={{ fontSize: "0.82rem", gap: "12px", marginTop: "8px" }}>
            <span style={{ color: "#7ab8ff" }}>● Water (ζ=0.028)</span>
            <span style={{ color: "#ff807c" }}>● Coffee (ζ=0.055)</span>
            <span style={{ color: "#f5b963" }}>● Crema (ζ=0.11)</span>
            <span style={{ color: "#74f8c2" }}>● Latte Foam (ζ=0.18)</span>
          </div>
        </section>
      </div>

      <section className="panel-card" style={{ marginTop: 20 }}>
        <div className="space">
          <h2>Governing Fluid Mechanics Equations &amp; Active Mug Telemetry</h2>
          <span className="mono" style={{ color: "var(--green)", fontSize: "0.82rem" }}>
            <Activity size={14} style={{ verticalAlign: "middle", marginRight: 5 }} />
            Active fluid: {fluid.name} (ζ = {fluid.zeta}, σ = {fluid.sigma} N/m)
          </span>
        </div>
        <div className="eq-box">
          ω₁₁² = (g·k₁₁ + (σ/ρ)·k₁₁³) · tanh(k₁₁·h),   k₁₁ = ξ₁₁ / R,   ξ₁₁ = 1.8411837813406593 (J₁&apos;(ξ₁₁) = 0)
        </div>
        <div className="eq-box">
          y₁₁&apos;&apos; + 2ζω₁₁·y₁₁&apos; + ω₁₁²·y₁₁ = −Γ₁₁·ω₁₁²·(R/g)·a(t),   Γ₁₁ = 2/(ξ₁₁² − 1) = {MODAL_GAMMA_11.toFixed(4)},   y_wall = y₁₁ + (1−Γ₁₁)(−Ra/g)
        </div>

        <div className="kpi-grid">
          <div className="kpi-tile">
            <small>Left Mug ({pair[0].width} mm) Gravity vs. Capillary</small>
            <strong>
              {fixed(pair[0].hzGravityOnly, 3)} → {fixed(pair[0].hzWithCapillary, 3)} Hz
            </strong>
          </div>
          <div className="kpi-tile">
            <small>Right Mug ({pair[1].width} mm) Gravity vs. Capillary</small>
            <strong>
              {fixed(pair[1].hzGravityOnly, 3)} → {fixed(pair[1].hzWithCapillary, 3)} Hz
            </strong>
          </div>
          <div className="kpi-tile">
            <small>Bond Number Bo = ρgR²/σ</small>
            <strong>
              {fixed(pair[0].bondNumber, 0)} vs. {fixed(pair[1].bondNumber, 0)}
            </strong>
          </div>
          <div className="kpi-tile">
            <small>Analytical Verification Command</small>
            <strong className="mono" style={{ fontSize: "0.86rem", color: "var(--green)" }}>
              npm run verify:physics
            </strong>
          </div>
        </div>

        <p style={{ fontSize: "0.84rem", marginTop: 14 }}>
          References: H. C. Mayer &amp; R. Krechetnikov,{" "}
          <a href="https://doi.org/10.1103/PhysRevE.85.046117" target="_blank" rel="noopener noreferrer">
            <em>Walking with coffee: Why does it spill?</em>, Phys. Rev. E 85, 046117 (2012)
          </a>
          ; A. Sauret, F. Boulogne, J. Cappello, E. Dressaire &amp; H. A. Stone,{" "}
          <a href="https://doi.org/10.1063/1.4907048" target="_blank" rel="noopener noreferrer">
            <em>Damping of liquid sloshing by foams</em>, Physics of Fluids 27, 022103 (2015)
          </a>
          . The linear first-mode model captures spill onset; nonlinear wave breaking, wrist tilt, and post-spill mass
          loss are intentionally out of scope.
        </p>
      </section>
    </article>
  );
}

function WalksGridView({
  pair,
  walks,
  onSelectWalk,
}: {
  pair: [ActiveMug, ActiveMug];
  walks: SyntheticWalk[];
  onSelectWalk: (idx: number) => void;
}) {
  const [filter, setFilter] = useState(-1);
  const kinds = walks.map(
    (_w, i) => Number(pair[0].list[i].first !== null) + 2 * Number(pair[1].list[i].first !== null),
  );
  const labels = ["All walks", "Neither", `${pair[0].width} mm only`, `${pair[1].width} mm only`, "Both"];

  return (
    <article>
      <h1>Same 120 walking trajectories, paired side-by-side</h1>
      <p>
        Select any walk to jump directly to its first rim crossing (or peak wave crest if both mugs stayed clear).
      </p>
      <div className="filters">
        {labels.map((s, i) => (
          <button
            key={s}
            type="button"
            className={`k${i - 1}`}
            aria-pressed={filter === i - 1}
            onClick={() => setFilter(i - 1)}
          >
            {i > 0 && <span className="dot" />}
            {s} <b>{i ? kinds.filter((k) => k === i - 1).length : 120}</b>
          </button>
        ))}
      </div>
      <div className="trips">
        {walks.map((w, i) => {
          const k = kinds[i];
          if (filter !== -1 && filter !== k) return null;
          return (
            <button
              key={w.id}
              type="button"
              className={`k${k}`}
              aria-label={`Walk ${pad(i + 1)} — ${["neither mug spilled", `${pair[0].width} mm spilled`, `${pair[1].width} mm spilled`, "both mugs spilled"][k]}`}
              onClick={() => onSelectWalk(i)}
            >
              <span className="dot" />
              {pad(i + 1)}
            </button>
          );
        })}
      </div>
      {filter !== -1 && !kinds.includes(filter) && <p>No walks match this paired outcome under current settings.</p>}
    </article>
  );
}

function exportCsv(rows: WidthSweepRow[], walks: SyntheticWalk[], cfg: SimulationConfig) {
  const header =
    "diameter_mm,walk_id,volume_ml,rim_gap_mm,fluid,zeta,f11_Hz,spill,first_spill_s,unconstrained_peak_mm,spills_per_120,step_Hz,hand_pct,pace_pct,seed";
  const lines = [header];
  for (const r of rows) {
    r.list.forEach((p, i) => {
      lines.push(
        [
          r.width,
          i + 1,
          cfg.volumeMl,
          r.gap.toFixed(2),
          cfg.fluidId,
          r.zeta,
          r.hz.toFixed(4),
          Number(p.first !== null),
          p.first !== null ? p.first.toFixed(6) : "",
          p.peak.toFixed(5),
          r.count,
          walks[i].cadence.toFixed(5),
          cfg.strengthPct,
          cfg.pacePct,
          cfg.seed,
        ].join(","),
      );
    });
  }
  const blob = new Blob([lines.join("\n") + "\n"], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `slosh-lab-${cfg.fluidId}-${cfg.seed}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export default function App() {
  const [tab, setTab] = useState(0);
  const [renderMode, setRenderMode] = useState<0 | 1>(0); // 0 = 3D WebGL, 1 = 2D Bessel Section
  const [cfg, setCfg] = useState<SimulationConfig>(DEFAULT_CONFIG);
  const [walkIdx, setWalkIdx] = useState(0);
  const [widths, setWidths] = useState<[number, number]>([90, 70]);
  const [t, setT] = useState(3.986);
  const [speed, setSpeed] = useState(0.5);
  const [running, setRunning] = useState(false);
  const [restartNonce, setRestartNonce] = useState(0);
  const tRef = useRef(t);
  tRef.current = t;
  const [showSettings, setShowSettings] = useState(false);
  const [gpuAvailable, setGpuAvailable] = useState(true);

  const walks = useMemo(() => makeWalks(cfg.seed, undefined, cfg.pacePct / 100), [cfg.seed, cfg.pacePct]);
  const rows = useMemo(() => runWidthSweep(walks, cfg), [walks, cfg]);

  const pair = useMemo<[ActiveMug, ActiveMug]>(() => {
    const build = (w: number): ActiveMug => {
      const row = rows[w - 60] ?? rows[0];
      return { ...row, ...solveWalkResponse(row, walks[walkIdx], cfg.strengthPct / 100, true) };
    };
    return [build(widths[0]), build(widths[1])];
  }, [widths, walkIdx, rows, walks, cfg.strengthPct]);

  const sizing = useMemo<StudioSizing>(() => {
    const total = Math.max(...pair.map((d) => d.insideHeightMm + 5));
    const w = Math.max(...pair.map((d) => d.width + 41));
    const h = total * 0.96 + Math.max(...pair.map((d) => d.width + 6)) * 0.333;
    return { total, w, h };
  }, [pair]);

  const maxTraceMm = useMemo(
    () => Math.max(20, Math.ceil(Math.max(...pair.map((m) => Math.max(m.gap + 2, m.peak))) / 4) * 4),
    [pair],
  );

  const setSlotWidth = (slot: 0 | 1, width: number) => {
    setWidths((prev) => (slot === 0 ? [width, prev[1]] : [prev[0], width]));
  };

  const seek = (sec: number) => {
    setRunning(false);
    setT(Math.max(0, Math.min(DURATION_S, sec)));
  };

  const togglePlay = () => {
    if (t >= DURATION_S) setT(0);
    setRunning((r) => !r);
  };

  const selectWalk = (idx: number, focusCrest = false) => {
    const nextIdx = ((idx % 120) + 120) % 120;
    setWalkIdx(nextIdx);
    const pairStats = pair.map((m) => m.list[nextIdx]);
    const earliest = Math.min(...pairStats.map((r) => r.first ?? Infinity));
    if (focusCrest) {
      if (earliest !== Infinity) {
        seek(earliest + 0.015);
      } else {
        const biggest = pairStats[0].peak >= pairStats[1].peak ? pairStats[0] : pairStats[1];
        seek(biggest.maxAt);
      }
    } else {
      seek(0);
    }
    setTab(0);
  };

  const restartWalk = () => {
    tRef.current = 0;
    setT(0);
    setRunning(true);
    setRestartNonce((n) => n + 1);
  };

  useEffect(() => {
    if (!running) return;
    let raf = 0;
    const t0 = tRef.current;
    const start = performance.now();
    const step = (now: number) => {
      const next = Math.min(DURATION_S, t0 + ((now - start) * speed) / 1000);
      tRef.current = next;
      setT(next);
      if (next < DURATION_S) raf = requestAnimationFrame(step);
      else setRunning(false);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [running, speed, restartNonce]);

  useEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [tab]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (tab !== 0 || showSettings || target?.closest("input,select,button,dialog")) return;
      if (e.code === "Space") {
        e.preventDefault();
        togglePlay();
      } else if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
        e.preventDefault();
        seek(t + (e.key === "ArrowRight" ? 0.025 : -0.025));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const handleWebglFail = () => {
    setGpuAvailable(false);
    setRenderMode(1);
  };

  const diffSpills = pair[0].count - pair[1].count;

  return (
    <main>
      <header>
        <div className="brand">
          <Waves /> Slosh Lab
        </div>
        <nav aria-label="Slosh Lab views">
          {TABS.map((label, i) => (
            <button
              key={label}
              type="button"
              className={tab === i ? "selected" : ""}
              aria-pressed={tab === i}
              onClick={() => {
                setRunning(false);
                setTab(i);
              }}
            >
              {label}
            </button>
          ))}
        </nav>
        <div className="tools">
          <button type="button" aria-label="Controls" onClick={() => { setRunning(false); setShowSettings(true); }}>
            <SlidersHorizontal size={16} />
            <span>Controls</span>
          </button>
          <button type="button" aria-label="Export CSV" title="Export all 5,760 trials as CSV" onClick={() => exportCsv(rows, walks, cfg)}>
            <Download size={16} />
            <span>Export CSV</span>
          </button>
        </div>
      </header>

      <div className="context">
        <div className="trip">
          <button type="button" className="outline" aria-label="Previous walk" onClick={() => selectWalk(walkIdx - 1)}>
            <ChevronLeft size={16} />
          </button>
          <button type="button" className="outline" onClick={() => { setRunning(false); setTab(3); }}>
            Walk {pad(walkIdx + 1)} / 120 · {fixed(walks[walkIdx].cadence, 2)} Hz
          </button>
          <button type="button" className="outline" aria-label="Next walk" onClick={() => selectWalk(walkIdx + 1)}>
            <ChevronRight size={16} />
          </button>
        </div>

        {/* Live Fluid / Foam Damping Selector + Equal Gap vs Fixed Height Mode */}
        <div className="fluid-strip" role="group" aria-label="Fluid and geometry presets">
          {(Object.keys(FLUID_PRESETS) as FluidId[]).map((fid) => (
            <button
              key={fid}
              type="button"
              className="pill"
              aria-pressed={cfg.fluidId === fid}
              onClick={() => setCfg((c) => ({ ...c, fluidId: fid }))}
              title={FLUID_PRESETS[fid].note}
            >
              {FLUID_PRESETS[fid].shortName}
            </button>
          ))}
          <button
            type="button"
            className="pill mode-pill"
            aria-pressed={cfg.geometryMode === "fixed-height"}
            onClick={() =>
              setCfg((c) => ({
                ...c,
                geometryMode: c.geometryMode === "equal-gap" ? "fixed-height" : "equal-gap",
              }))
            }
            title="Toggle equal rim clearance vs. fixed 118 mm mug height (real-world headspace tradeoff)"
          >
            {cfg.geometryMode === "equal-gap" ? `Equal ${cfg.gapMm} mm Gap` : `Fixed ${cfg.fixedHeightMm} mm Height`}
          </button>
        </div>

        {tab === 0 && (
          <div className="views">
            <div>
              <button
                type="button"
                disabled={!gpuAvailable}
                aria-pressed={renderMode === 0}
                onClick={() => {
                  setRenderMode(0);
                  setTab(0);
                }}
              >
                <Box size={15} /> 3D
              </button>
              <button
                type="button"
                aria-pressed={renderMode === 1}
                onClick={() => {
                  setRenderMode(1);
                  setTab(0);
                }}
              >
                <ChartSpline size={15} /> Section
              </button>
            </div>
          </div>
        )}
      </div>

      {tab === 0 && (
        <>
          <div className="compare">
            {pair.map((m, i) => {
              const other = pair[1 - i];
              const name =
                m.width === other.width ? `Mug ${i ? "B" : "A"}` : m.width > other.width ? "Wide mug" : "Narrow mug";
              const spilledNow = m.first !== null && t >= m.first;
              const everSpilled = m.first !== null;
              return (
                <section className={`pane c${i}`} key={i}>
                  <div className="display">
                    <div className="caption">
                      <h2>
                        <span className="dot" />
                        {name}
                      </h2>
                      <div className="caption-row">
                        <WidthSelect width={m.width} label={`Diameter of ${name}`} onChange={(v) => setSlotWidth(i as 0 | 1, v)} />
                        <span className="freq-badge">
                          f₁₁ {fixed(m.hz, 2)} Hz · gap {fixed(m.gap, 1)} mm
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      className={`status ${spilledNow ? "hit" : ""}`}
                      onClick={() => seek(everSpilled ? (m.first as number) + 0.001 : m.maxAt)}
                      title={everSpilled ? `Jump to first rim crossing at ${fixed(m.first as number, 3)} s` : "Jump to peak rise"}
                    >
                      {spilledNow ? <TriangleAlert size={16} /> : <CircleCheck size={16} />}
                      {spilledNow ? "Spill" : "Clear"}
                    </button>
                    {renderMode === 0 ? (
                      <Mug3D
                        m={m}
                        fluidId={cfg.fluidId}
                        t={t}
                        sizing={sizing}
                        walk={walks[walkIdx]}
                        strength={cfg.strengthPct / 100}
                        onFail={handleWebglFail}
                      />
                    ) : (
                      <CrossSection m={m} t={t} index={i} sizing={sizing} fluidId={cfg.fluidId} />
                    )}
                  </div>
                  <WaveTrace m={m} t={t} index={i} maxMm={maxTraceMm} onSeek={seek} />
                </section>
              );
            })}
          </div>

          <div className="player">
            <button type="button" className="play" aria-label={running ? "Pause" : "Play"} onClick={togglePlay}>
              {running ? <Pause size={17} fill="currentColor" /> : <Play size={17} fill="currentColor" />}
            </button>
            <button
              type="button"
              className="outline"
              aria-label="Restart walk"
              onClick={restartWalk}
            >
              <RotateCcw size={16} />
            </button>
            <input
              type="range"
              aria-label="Time into 8-second walk"
              min={0}
              max={DURATION_S}
              step={0.005}
              value={t}
              onChange={(e) => seek(Number(e.target.value))}
              style={{ "--progress": `${(t / DURATION_S) * 100}%` } as React.CSSProperties}
            />
            <div className="time">
              {fixed(t, 2)} / 8.00 s
            </div>
            <label className="select" style={{ minWidth: 74 }}>
              {speed}×
              <ChevronDown size={14} />
              <select aria-label="Playback speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
                {[0.1, 0.25, 0.5, 1, 2].map((s) => (
                  <option key={s} value={s}>
                    {s}×
                  </option>
                ))}
              </select>
            </label>
          </div>
        </>
      )}

      {tab === 1 && <WidthSweepView rows={rows} pair={pair} onSetWidth={setSlotWidth} onBack={() => setTab(0)} cfg={cfg} />}
      {tab === 2 && <ResonancePhysicsView rows={rows} walks={walks} pair={pair} cfg={cfg} />}
      {tab === 3 && <WalksGridView pair={pair} walks={walks} onSelectWalk={(i) => selectWalk(i, true)} />}

      <footer>
        <div>
          <h3>Walks with a spill · {FLUID_PRESETS[cfg.fluidId].name}</h3>
          <div style={{ color: "var(--muted)", fontSize: "0.8rem", marginTop: 2 }}>
            {cfg.volumeMl} ml · ζ = {FLUID_PRESETS[cfg.fluidId].zeta} ·{" "}
            {cfg.geometryMode === "equal-gap" ? `${cfg.gapMm} mm equal gap` : `${cfg.fixedHeightMm} mm fixed height`}
          </div>
        </div>
        <div className="results">
          {pair.map((m, i) => (
            <div className={`result c${i}`} key={i} aria-label={`${m.width} mm mug: ${m.count} of 120 walks spilled`}>
              <b>
                {m.width}mm: {m.count}/120
              </b>
              <span>
                <em style={{ width: `${(m.count * 100) / 120}%` }} />
              </span>
            </div>
          ))}
        </div>
        <div className="difference">
          {diffSpills === 0
            ? "Equal spills"
            : `${Math.abs(diffSpills)} ${diffSpills > 0 ? "fewer" : "more"} ${Math.abs(diffSpills) === 1 ? "spill" : "spills"}`}
        </div>
      </footer>

      {showSettings && <SettingsDialog cfg={cfg} onUpdate={setCfg} onClose={() => setShowSettings(false)} />}
    </main>
  );
}
