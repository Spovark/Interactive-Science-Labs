import { useId, useMemo, type ReactNode } from 'react'
import { clamp, formatTick, formatValue, linearScale, niceTicks, tracePath } from './chartUtils'
import { useElementWidth } from './labHooks'
import { ChartFrame, Legend, LegendItem, NumberField, Slider, Switch, Sym, TimeChart, type ChartMargin, type TimeSeries } from './LabShared'
import MathText from './MathText'
import { GRAVITY, TIME_LIMIT, type MotionFrame, type MotionRun } from './verticalCirclePhysics'
import { forceVectors } from './verticalCircleView'
import type { SceneKind, ThresholdRow } from './verticalCircleText'

export type CircleHelpTopic = 'ropeStage' | 'strength' | 'trackHeight' | 'trackBottom' | 'trackOutside' | 'trackHalf' | 'observer' | 'vectors' | 'energy' | 'resistance' | 'ropeForce' | 'trackForce' | 'outsideForce'
export type OpenHelp = (topic: CircleHelpTopic) => void
export type SpeedUnit = 'si' | 'ratio'
// The switch that shows the advanced settings is shared by the two scenes.
export type AdvancedProps = { advanced: boolean; onAdvancedChange: (advanced: boolean) => void }

export const COLOR_KINETIC = 'var(--circle-kinetic)'
export const COLOR_POTENTIAL = 'var(--circle-potential)'
export const COLOR_TOTAL = 'var(--circle-total)'
export const COLOR_FORCE = 'var(--circle-force)'
export const COLOR_WEIGHT = 'var(--circle-weight)'
export const COLOR_RESISTANCE = 'var(--circle-resistance)'
export const COLOR_BALL = 'var(--circle-ball)'
export const COLOR_LIMIT = 'var(--lab-muted)'

export const DEFAULT_PLAYBACK_RATE = 0.5

const RESISTANCE_RANGE = { min: 0, max: 3, step: 0.1 }
const DEGREES = 180 / Math.PI
const ENERGY_CHART_HEIGHT = 200
const ENERGY_SAMPLES_PER_SECOND = 80
const ENERGY_SAMPLES_MIN = 360
const ENERGY_SAMPLES_MAX = 3000
const FORCE_CHART_HEIGHT = 230
const FORCE_CHART_MARGIN: ChartMargin = { left: 52, right: 22, top: 12, bottom: 58 }
const VALUE_PADDING = 1.12
// The breaking strength is drawn when it is at most this many times the largest force on the chart.
const LIMIT_REACH = 1.5
const TRAIL_SAMPLES = 40
const ANGLE_AXES = {
  bottom: { domain: [-180, 180], ticks: [-180, -90, 0, 90, 180], names: new Map([[0, '最低點'], [180, '最高點'], [-180, '最高點']]) },
  top: { domain: [0, 90], ticks: [0, 30, 60, 90], names: new Map([[0, '最高點'], [90, '與圓心同高']]) },
}

type SpeedControlProps = {
  label: ReactNode
  speed: number
  // √(gR) in m/s.
  unitSpeed: number
  min: number
  max: number
  step: number
  unit: SpeedUnit
  onUnitChange: (unit: SpeedUnit) => void
  onChange: (speed: number) => void
}

// Speed in m/s, or as the k of v = √(k·gR), which compares directly with √(2gR) and √(5gR); the other form is always
// shown underneath. As k, the slider is linear in the kinetic energy.
export function SpeedControl({ label, speed, unitSpeed, min, max, step, unit, onUnitChange, onChange }: SpeedControlProps) {
  const id = useId()
  const inRatio = unit === 'ratio'
  const shown = (value: number) => (inRatio ? (value / unitSpeed) ** 2 : value)
  const fromShown = (value: number) => (inRatio ? Math.sqrt(Math.max(0, value)) * unitSpeed : value)
  // Speeds that stay under √(3gR), on the outside of the track, need a finer k.
  const fine = (max / unitSpeed) ** 2 < 3
  const shownStep = inRatio ? (fine ? 0.001 : 0.01) : step
  // As k the ends of the range are rounded inward to whole steps, so the slider only gives round values of k.
  const lowest = inRatio ? Math.ceil(shown(min) / shownStep - 1e-9) * shownStep : min
  const highest = inRatio ? Math.floor(shown(max) / shownStep + 1e-9) * shownStep : max
  const field = <NumberField key={unit} value={shown(speed)} min={lowest} max={highest} step={shownStep} digits={inRatio && fine ? 3 : 2} label={inRatio ? '輸入根號裡 g R 的倍數' : '輸入速率'} onChange={(value) => onChange(fromShown(value))} />
  return (
    <div className="lab-control">
      <div className="lab-control-head">
        <label htmlFor={id}>{label}</label>
        {inRatio
          ? <span className="lab-unit-input circle-root"><MathText tex="\surd" /><span className="circle-root-body">{field}<MathText tex="gR" /></span></span>
          : <span className="lab-unit-input">{field}m/s</span>}
      </div>
      <input id={id} type="range" min={lowest} max={highest} step={shownStep} value={shown(speed)} onChange={(event) => onChange(fromShown(Number(event.target.value)))} />
      <div className="circle-speed-foot">
        <span>{inRatio ? `= ${formatValue(speed, 2)} m/s` : <MathText tex={`= \\sqrt{${((speed / unitSpeed) ** 2).toFixed(2)}\\,gR}`} />}</span>
        <span className="circle-unit-switch" role="group" aria-label="速率的寫法">
          <button aria-pressed={!inRatio} onClick={() => onUnitChange('si')}>m/s</button>
          <button aria-pressed={inRatio} onClick={() => onUnitChange('ratio')} aria-label="根號裡 g R 的倍數"><MathText tex="\sqrt{gR}" /></button>
        </span>
      </div>
    </div>
  )
}

// Settings that stay hidden until the switch is on. Hiding them changes nothing about the motion, so the switch
// names the ones that are in effect while they are out of sight.
export function AdvancedSettings({ open, onChange, active, children }: { open: boolean; onChange: (open: boolean) => void; active: string[]; children: ReactNode }) {
  return (
    <>
      <Switch label="進階設定" hint={!open && active.length > 0 ? `已設定：${active.join('、')}` : undefined} checked={open} onChange={onChange} />
      {open && children}
    </>
  )
}

export function ResistanceSlider({ value, onChange, onHelp }: { value: number; onChange: (value: number) => void; onHelp: OpenHelp }) {
  return (
    <Slider
      label={<>阻力 <MathText tex="f" /></>}
      extra={<button className="lab-help-button lab-help-small" onClick={() => onHelp('resistance')} aria-label="開啟阻力說明">?</button>}
      {...RESISTANCE_RANGE}
      unit="N"
      value={value}
      onChange={onChange}
    />
  )
}

export function MotionThresholds({ title, rows, active }: { title: ReactNode; rows: ThresholdRow[]; active: string | null }) {
  return (
    <div className="lab-control">
      <span className="lab-field-label">{title}</span>
      <table className="circle-thresholds">
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className={row.id === active ? 'is-current' : undefined} aria-current={row.id === active ? 'true' : undefined}>
              <th scope="row">{row.label}</th>
              <td><MathText tex={row.condition} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

type FlightTrailProps = {
  run: MotionRun
  time: number
  // Where the ball is drawn for a frame, in SVG pixels.
  place: (frame: MotionFrame) => { x: number; y: number }
}

// The path the ball has flown since the rope went slack or the ball left the track.
// Seconds of motion over which the flash at the moment the ball leaves the circle fades out.
const LEAVE_FLASH_TIME = 0.6

// The readouts take three light lines at the top left and may cover the animation; the outcome sits at the top right.
// Across the full width only the outcome's height is kept clear, so the energy note goes just below it, beside the
// readouts. When the animation is too narrow for the note to fit beside them, it goes below the readouts instead.
const READOUT_WIDTH = 140
const READOUT_HEIGHT = 64
const OUTCOME_HEIGHT = 38
function readoutRoom(width: number) {
  return width - ENERGY_NOTE_WIDTH >= READOUT_WIDTH ? OUTCOME_HEIGHT : READOUT_HEIGHT
}

// The height at which all of the kinetic energy has become potential energy. When that is above or below what the
// animation shows, a note at that edge gives the height instead, so the line never just disappears.
export function EnergyLine({ y, width, height, level }: { y: number; width: number; height: number; level: number }) {
  const room = readoutRoom(width)
  const name = <>動能全轉位能之高度（<Sym>K</Sym> = 0, <Sym>U</Sym> = max）</>
  if (y > room && y < height) {
    return (
      <g>
        <line x1={0} x2={width} y1={y} y2={y} stroke={COLOR_TOTAL} strokeDasharray="6 5" strokeWidth={1.5} />
        <text x={width - 8} y={y - 6} textAnchor="end" fontSize="11" fill={COLOR_TOTAL}>{name}</text>
      </g>
    )
  }
  const above = y <= room
  return <text x={width - 8} y={above ? room + ENERGY_NOTE_DROP : height - 8} textAnchor="end" fontSize="11" fill={COLOR_TOTAL}>{above ? '↑' : '↓'} {name}在畫面{above ? '上' : '下'}方，<Sym>h</Sym> = {formatValue(level, 2)} m</text>
}

type Box = { left: number; right: number; top: number; bottom: number }

// Width in pixels of the name written at the right end of the energy line, and of the note that replaces it.
const ENERGY_LABEL_WIDTH = 224
const ENERGY_NOTE_WIDTH = 330
// Pixels from the readouts down to the baseline of that note.
const ENERGY_NOTE_DROP = 16
const LEAVE_LABEL_HEIGHT = 16
// Pixels between the samples that stand for an arrow or a line when looking for overlaps.
const SEGMENT_SAMPLE = 6

function overlap(a: Box, b: Box) {
  return Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))
}

// A line as a row of small boxes, so a slanted arrow does not block its whole bounding box.
function segmentBoxes(x1: number, y1: number, x2: number, y2: number, pad: number): Box[] {
  const count = Math.max(1, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / SEGMENT_SAMPLE))
  return Array.from({ length: count + 1 }, (_, index) => {
    const x = x1 + ((x2 - x1) * index) / count
    const y = y1 + ((y2 - y1) * index) / count
    return { left: x - pad, right: x + pad, top: y - pad, bottom: y + pad }
  })
}

// Centre of a label of the given size next to `anchor`: the first of eight places around it that lies inside the
// animation and covers none of the obstacles, or else the place that covers the least.
function placeLabel(anchor: { x: number; y: number }, width: number, height: number, bounds: { width: number; height: number }, obstacles: Box[]) {
  const side = width / 2 + 14
  const offsets = [[0, -20], [side, 0], [-side, 0], [0, 22], [side, -18], [-side, -18], [side, 18], [-side, 18]]
  let best = { x: anchor.x, y: anchor.y - 20 }
  let bestCost = Infinity
  for (const [dx, dy] of offsets) {
    const x = anchor.x + dx
    const y = anchor.y + dy
    const box = { left: x - width / 2, right: x + width / 2, top: y - height / 2, bottom: y + height / 2 }
    const inside = overlap(box, { left: 0, right: bounds.width, top: 0, bottom: bounds.height })
    // Any part outside the animation counts far more than covering something.
    const cost = obstacles.reduce((sum, obstacle) => sum + overlap(box, obstacle), 0) + 10 * (width * height - inside)
    if (cost < bestCost) {
      best = { x, y }
      bestCost = cost
    }
    if (cost === 0) break
  }
  return best
}

type LeaveFlashProps = FlightTrailProps & {
  label: string
  width: number
  height: number
  mass: number
  forceScale: number
  velocityScale: number
  // Which end of the h = 0 line carries its label.
  groundLabel: 'left' | 'right'
  // The fixed end of the rope or rod, with the rope drawn from it to the ball.
  pivot?: { x: number; y: number }
}

// Marks where the rope went slack or snapped, or the ball left the track: a ring that spreads and fades,
// and a label that stays while the ball flies. Driven by the motion's time, so it also works when scrubbing.
// The label is put where it covers neither the other labels nor the arrows drawn at that moment.
export function LeaveFlash({ run, time, place, label, width, height, mass, forceScale, velocityScale, groundLabel, pivot }: LeaveFlashProps) {
  if (run.outcome === 'launch' || run.leaveTime === null || time < run.leaveTime) return null
  const leaveFrame = run.frameAt(run.leaveTime)
  const point = place(leaveFrame)
  const progress = Math.min(1, (time - run.leaveTime) / LEAVE_FLASH_TIME)
  const levelY = (level: number) => place({ ...leaveFrame, x: 0, y: level }).y
  const energyY = levelY((leaveFrame.kinetic + leaveFrame.potential) / (mass * GRAVITY))
  const groundY = levelY(0)
  const forces = forceVectors(leaveFrame, mass)
  const arrow = (vector: { x: number; y: number }, scale: number) => segmentBoxes(point.x, point.y, point.x + vector.x * scale, point.y - vector.y * scale, 8)
  const obstacles: Box[] = [
    { left: 0, right: width, top: 0, bottom: readoutRoom(width) },
    { left: 0, right: READOUT_WIDTH, top: 0, bottom: READOUT_HEIGHT },
    { left: point.x - 12, right: point.x + 12, top: point.y - 12, bottom: point.y + 12 },
    ...(energyY > readoutRoom(width)
      ? [{ left: 0, right: width, top: energyY - 3, bottom: energyY + 3 }, { left: width - ENERGY_LABEL_WIDTH, right: width, top: energyY - 20, bottom: energyY + 3 }]
      : [{ left: width - ENERGY_NOTE_WIDTH, right: width, top: readoutRoom(width), bottom: readoutRoom(width) + ENERGY_NOTE_DROP + 6 }]),
    { left: 0, right: width, top: groundY - 3, bottom: groundY + 3 },
    groundLabel === 'left' ? { left: 0, right: 48, top: groundY - 20, bottom: groundY + 3 } : { left: width - 48, right: width, top: groundY - 20, bottom: groundY + 3 },
    ...arrow(forces.constraint, forceScale),
    ...arrow(forces.weight, forceScale),
    ...arrow({ x: leaveFrame.vx, y: leaveFrame.vy }, velocityScale),
    ...(pivot ? segmentBoxes(pivot.x, pivot.y, point.x, point.y, 6) : []),
  ]
  const centre = placeLabel(point, label.length * 12 + 6, LEAVE_LABEL_HEIGHT, { width, height }, obstacles)
  return (
    <g className="circle-leave-flash" pointerEvents="none">
      {progress < 1 && <circle cx={point.x} cy={point.y} r={10 + 26 * progress} fill="none" stroke={COLOR_FORCE} strokeWidth={4 * (1 - progress) + 1} strokeOpacity={1 - progress} />}
      {progress < 1 && <circle cx={point.x} cy={point.y} r={9} fill={COLOR_FORCE} fillOpacity={0.6 * (1 - progress)} />}
      <circle cx={point.x} cy={point.y} r={4} fill="none" stroke={COLOR_FORCE} strokeWidth={2} />
      <text x={centre.x} y={centre.y + 4} textAnchor="middle" fontSize="12" fontWeight={700} fill={COLOR_FORCE} stroke="var(--lab-surface)" strokeWidth={3} paintOrder="stroke">{label}</text>
    </g>
  )
}

export function FlightTrail({ run, time, place }: FlightTrailProps) {
  if (run.leaveTime === null || time <= run.leaveTime) return null
  const start = run.leaveTime
  const points = Array.from({ length: TRAIL_SAMPLES + 1 }, (_, index) => {
    const point = place(run.frameAt(start + ((time - start) * index) / TRAIL_SAMPLES))
    return `${point.x.toFixed(1)} ${point.y.toFixed(1)}`
  })
  return <path d={`M${points.join('L')}`} fill="none" stroke="var(--lab-muted)" strokeWidth={1.5} strokeDasharray="2 4" />
}

export function EnergyReadout({ frame, run }: { frame: MotionFrame; run: MotionRun }) {
  const total = run.initialEnergy
  const parts = [
    { key: 'kinetic', color: COLOR_KINETIC, value: frame.kinetic },
    { key: 'potential', color: COLOR_POTENTIAL, value: frame.potential },
    { key: 'lost', color: COLOR_RESISTANCE, value: frame.lost },
  ].filter((part) => total > 0 && part.value / total > 0.001)
  return (
    <div className="circle-readout-block">
      <div className="circle-energy-bar" role="presentation">{parts.map((part) => <i key={part.key} style={{ background: part.color, flexGrow: part.value / total }} />)}</div>
      <Legend>
        <LegendItem color={COLOR_TOTAL} kind="line">力學能 <MathText tex="E" /> <b>{formatValue(frame.kinetic + frame.potential)}</b></LegendItem>
        <LegendItem color={COLOR_KINETIC}>動能 <MathText tex="K" /> <b>{formatValue(frame.kinetic)}</b></LegendItem>
        <LegendItem color={COLOR_POTENTIAL}>重力位能 <MathText tex="U" /> <b>{formatValue(frame.potential)}</b></LegendItem>
        {run.resistance > 0 && <LegendItem color={COLOR_RESISTANCE}>減少的力學能 <b>{formatValue(frame.lost)}</b></LegendItem>}
      </Legend>
    </div>
  )
}

function paddedDomain(values: number[]): [number, number] {
  const low = Math.min(0, ...values) * VALUE_PADDING
  const high = Math.max(0, ...values) * VALUE_PADDING
  return high > low ? [low, high] : [-1, 1]
}

type EnergyChartProps = {
  run: MotionRun
  time: number
  onSeek: (time: number) => void
}

export function EnergyChart({ run, time, onSeek }: EnergyChartProps) {
  const series = useMemo<TimeSeries[]>(() => {
    const count = Math.round(clamp(run.duration * ENERGY_SAMPLES_PER_SECOND, ENERGY_SAMPLES_MIN, ENERGY_SAMPLES_MAX))
    const frames = Array.from({ length: count + 1 }, (_, index) => {
      const sampleTime = (run.duration * index) / count
      return { time: sampleTime, frame: run.frameAt(sampleTime) }
    })
    const line = (key: string, color: string, lineWidth: number, value: (frame: MotionFrame) => number): TimeSeries => ({
      key, color, width: lineWidth, points: frames.map((sample) => [sample.time, value(sample.frame)]),
    })
    return [
      line('kinetic', COLOR_KINETIC, 2, (frame) => frame.kinetic),
      line('potential', COLOR_POTENTIAL, 2, (frame) => frame.potential),
      line('total', COLOR_TOTAL, 3, (frame) => frame.kinetic + frame.potential),
    ]
  }, [run])
  const yMax = run.initialEnergy > 0 ? run.initialEnergy * VALUE_PADDING : 1
  const initialLine = (xFor: (value: number) => number, yFor: (value: number) => number) => run.resistance > 0 && (
    <g>
      <line x1={xFor(0)} x2={xFor(run.duration)} y1={yFor(run.initialEnergy)} y2={yFor(run.initialEnergy)} stroke={COLOR_RESISTANCE} strokeWidth={1.5} strokeDasharray="5 4" />
      <text x={xFor(run.duration) - 4} y={yFor(run.initialEnergy) - 5} textAnchor="end" fontSize="11" fill="var(--lab-muted)">初始力學能</text>
    </g>
  )
  return (
    <TimeChart
      ariaLabel="動能、重力位能與力學能隨時間的變化"
      xLabel={<>時間 <Sym>t</Sym>（s）</>}
      yLabel="能量（J）"
      xDomain={[0, run.duration]}
      yDomain={[0, yMax]}
      series={series}
      playhead={time}
      onSeek={onSeek}
      height={ENERGY_CHART_HEIGHT}
      background={initialLine}
    />
  )
}

type ForceChartProps = {
  run: MotionRun
  frame: MotionFrame
  // Angles from the lowest point (−180° to 180°) or from the highest point (0° to 90°).
  axis: 'bottom' | 'top'
  canPush: boolean
  ariaLabel: string
  yLabel: ReactNode
  negativeNote: string
  leaveLabel: string
  // Breaking strength of the rope, drawn as a dashed line.
  limit?: number
}

export function ForceChart({ run, frame, axis, canPush, ariaLabel, yLabel, negativeNote, leaveLabel, limit }: ForceChartProps) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>(340)
  // The longer name under the last tick of the top axis needs more room on the right.
  const margin = axis === 'top' ? { ...FORCE_CHART_MARGIN, right: 34 } : FORCE_CHART_MARGIN
  const height = FORCE_CHART_HEIGHT
  const right = width - margin.right
  const bottom = height - margin.bottom
  const { domain, ticks, names } = ANGLE_AXES[axis]
  const yDomain = useMemo(() => {
    const values = [...run.forceTrace.flat(), ...run.forceContinuation].map(([, value]) => value)
    // A breaking strength far above the curve would squash it, so it only joins the scale when it is close.
    const near = limit !== undefined && limit <= LIMIT_REACH * Math.max(0, ...values)
    return paddedDomain(near ? [...values, limit] : values)
  }, [run, limit])
  const showLimit = limit !== undefined && limit <= yDomain[1]
  const xFor = linearScale(domain[0], domain[1], margin.left, right)
  const yFor = linearScale(yDomain[0], yDomain[1], bottom, margin.top)
  const marker = frame.attached && frame.angle !== null ? { x: xFor(frame.angle * DEGREES), y: yFor(frame.force) } : null
  const showNegative = yDomain[0] < 0
  // A slack rope or a ball leaving the track drops the force to 0; a snapped rope breaks at the force it needed.
  const leaveForce = run.outcome === 'snap' ? run.forceContinuation[0]?.[1] ?? 0 : 0
  const tickLabel = (tick: number, x: number) => {
    const name = names.get(tick)
    return (
      <>
        {formatTick(tick)}°
        {name && <tspan x={x} dy={14}>{name}</tspan>}
      </>
    )
  }

  return (
    <div ref={containerRef} className="lab-chart-box">
      <svg width="100%" height={height} role="img" aria-label={ariaLabel}>
        {showNegative && !canPush && <rect x={margin.left} y={yFor(0)} width={Math.max(0, right - margin.left)} height={bottom - yFor(0)} fill="var(--lab-grid)" fillOpacity={0.7} />}
        <ChartFrame width={width} height={height} margin={margin} xFor={xFor} yFor={yFor} xTicks={ticks} yTicks={niceTicks(yDomain[0], yDomain[1], 5)} xLabel={<>角位置 <Sym>θ</Sym></>} yLabel={yLabel} xTickLabel={tickLabel} />
        {showNegative && <text x={(margin.left + right) / 2} y={bottom - 6} textAnchor="middle" fontSize="11" fill="var(--lab-muted)">{negativeNote}</text>}
        {showLimit && <line x1={margin.left} x2={right} y1={yFor(limit)} y2={yFor(limit)} stroke={COLOR_LIMIT} strokeWidth={1.5} strokeDasharray="6 4" />}
        {run.forceContinuation.length > 1 && <path d={tracePath(run.forceContinuation, xFor, yFor)} fill="none" stroke={COLOR_FORCE} strokeWidth={2} strokeDasharray="5 5" strokeOpacity={0.7} />}
        {run.forceTrace.map((stroke, index) => <path key={index} d={tracePath(stroke, xFor, yFor)} fill="none" stroke={COLOR_FORCE} strokeWidth={2.5} strokeLinejoin="round" />)}
        {run.leaveAngle !== null && (
          <g>
            <circle cx={xFor(run.leaveAngle * DEGREES)} cy={yFor(leaveForce)} r={5} fill="var(--lab-surface)" stroke={COLOR_FORCE} strokeWidth={2} />
            <text x={xFor(run.leaveAngle * DEGREES) + (axis === 'top' ? 8 : -8)} y={yFor(leaveForce) - 9} textAnchor={axis === 'top' ? 'start' : 'end'} fontSize="11" fill="var(--lab-text)">{leaveLabel}</text>
          </g>
        )}
        {marker && <circle cx={marker.x} cy={marker.y} r={6.5} fill={COLOR_FORCE} stroke="var(--lab-surface)" strokeWidth={2} />}
      </svg>
    </div>
  )
}

function AngleTex({ angle, fromTop }: { angle: number; fromTop?: boolean }) {
  return <><MathText tex={`\\theta = ${Math.round(angle * DEGREES)}^\\circ`} />{fromTop ? '（從最高點量起）' : ''}</>
}

// Explains how a run that does not repeat ends.
export function RunNote({ run, scene }: { run: MotionRun; scene: SceneKind }) {
  const fromTop = scene === 'outside'
  const conserved = run.resistance === 0 ? '，力學能仍然守恆' : ''
  const passes = run.resistance > 0 && run.topPasses > 0 ? `小球通過最高點 ${run.topPasses} 次後，` : ''
  let note: ReactNode = null
  if (run.outcome === 'snap') {
    const link = scene === 'rod' ? '輕桿' : '繩子'
    const force = scene === 'rod' ? '作用力' : '張力'
    const atBottom = run.leaveAngle !== null && Math.abs(run.leaveAngle) < 1e-6
    if (run.leaveTime === 0) {
      note = atBottom
        ? `小球一出發，需要的${force}就超過斷裂強度，${link}斷裂，小球改作平拋運動，模擬到小球離開畫面為止。`
        : `小球一出發，需要的${force}就超過斷裂強度，${link}斷裂，小球沿著切線方向飛出，改作拋體運動，模擬到小球離開畫面為止。`
    } else if (run.leaveAngle !== null) {
      note = <>{force}在 <AngleTex angle={run.leaveAngle} /> 時超過斷裂強度，{link}斷裂，小球沿著當時的切線方向飛出，改作拋體運動，模擬到小球離開畫面為止。</>
    }
  } else if (run.outcome === 'leave' && run.leaveAngle !== null) {
    if (scene === 'rope') {
      note = <>{passes}繩子在 <AngleTex angle={run.leaveAngle} /> 時鬆弛，小球改作拋體運動{conserved}。繩子再次拉緊時會猛然拉扯小球、損失力學能，模擬到這裡為止。</>
    } else if (fromTop) {
      note = run.leaveAngle > 1e-6
        ? <>小球在 <AngleTex angle={run.leaveAngle} fromTop />時離開軌道，改作拋體運動，模擬到落地為止。</>
        : <>小球一出發就離開軌道，改作拋體運動，模擬到落地為止。</>
    } else if (scene === 'half') {
      note = <>{passes || '小球'}在 <AngleTex angle={run.leaveAngle} /> 時離開軌道，改作拋體運動{conserved}，模擬到小球落地或撞回軌道為止。</>
    } else {
      note = <>{passes || '小球'}在 <AngleTex angle={run.leaveAngle} /> 時離開軌道，改作拋體運動{conserved}。小球撞回軌道時會損失力學能，模擬到這裡為止。</>
    }
  } else if (run.outcome === 'launch' && run.leaveTime !== null) {
    const top = run.frameAt(run.leaveTime).speed
    const landing = -run.frameAt(run.duration).x
    note = <>小球從最高點以 <MathText tex={`v_1 = ${formatValue(top, 2)}\\ \\text{m/s}`} /> 水平拋出，落在最低點左側 <MathText tex={`d = ${formatValue(landing, 2)}\\ \\text{m}`} /> 的地面上，模擬到落地為止。{run.resistance === 0 && <>最高點的速率至少要 <MathText tex="\sqrt{gR}" />，所以 <MathText tex="d" /> 至少是 <MathText tex="2R" />。</>}</>
  } else if (run.outcome === 'exit' && scene === 'half') {
    note = '小球沒有到達最高點，滑回最低點後沿地面往左離開。'
  } else if (run.outcome === 'rest') {
    const end = run.frameAt(run.duration)
    const flat = scene === 'half' || end.x > 0 ? '停在水平地面上' : '停在斜坡上'
    const place = end.angle !== null ? <>停在 <AngleTex angle={end.angle} fromTop={fromTop} /> 的位置</> : flat
    note = run.stuckAtStart
      ? '阻力不小於重力沿軌道方向的分力，小球不會移動。'
      : <>{passes || '小球'}{place}：重力沿軌道方向的分力不大於阻力，小球不再移動。</>
  } else if (run.outcome === 'limit') {
    note = `${passes ? `小球已通過最高點 ${run.topPasses} 次，` : '小球'}仍在運動，這裡只模擬前 ${TIME_LIMIT} 秒。`
  }
  return note ? <p className="circle-run-note">{note}</p> : null
}
