import { useMemo } from 'react'
import { formatValue, linearScale, niceTicks, tracePath } from './chartUtils'
import { powerOfTen, scientificTex } from './gravityFormat'
import { useElementWidth } from './labHooks'
import { ChartFrame, Legend, LegendItem, Sym, TimeChart, type ChartMargin, type TimeSeries } from './LabShared'
import MathText from './MathText'
import { energyPower, VIEW_REACH, type OrbitFrame, type OrbitRun, type OrbitScales } from './gravityPhysics'

export const COLOR_ONE = 'var(--gravity-one)'
export const COLOR_TWO = 'var(--gravity-two)'
export const COLOR_POTENTIAL = 'var(--gravity-potential)'
export const COLOR_TOTAL = 'var(--gravity-total)'
export const COLOR_FORCE = 'var(--gravity-force)'

// Shares of the relative motion and of the kinetic energy that go to body 1 and to body 2.
export type Shares = { one: number; two: number }

const ENERGY_CHART_HEIGHT = 200
const VALUE_PADDING = 1.1
const POTENTIAL_CHART_HEIGHT = 250
const POTENTIAL_CHART_MARGIN: ChartMargin = { left: 48, right: 14, top: 14, bottom: 40 }
const POTENTIAL_SAMPLES = 160
// In units of the starting separation and of the starting potential energy: the potential chart always reaches at
// least this far down and this far out, and never farther out than the widest view of the animation.
const POTENTIAL_DEPTH = 1.5
const POTENTIAL_WIDTH = 2.5
const POTENTIAL_WIDTH_MAX = 26
// Room above zero, as a fraction of the depth, so the zero line never sits on the top edge.
const POTENTIAL_HEADROOM = 0.3
const KINETIC_BAR_WIDTH = 6

// A unit with its power of ten for an axis label, such as 10⁸ m.
function PowerUnit({ power, unit }: { power: number; unit: string }) {
  if (power === 0) return <>{unit}</>
  return <>10<tspan fontSize="9" dy="-5">{String(power).replace('-', '−')}</tspan><tspan dy="5"> {unit}</tspan></>
}

type EnergyProps = {
  run: OrbitRun
  frame: OrbitFrame
  shares: Shares
  scales: OrbitScales
}

// The energies at this moment, in joules, in the same order under both charts. The keys follow the marks of each
// chart: lines in the E-t chart, and bars for the kinetic energies in the E-r chart.
export function EnergyReadout({ frame, shares, scales, chart }: Omit<EnergyProps, 'run'> & { chart: 'time' | 'potential' }) {
  const value = (normalized: number) => <MathText tex={scientificTex(normalized * scales.energy, 'J')} />
  const kinetic = chart === 'time' ? 'line' : 'block'
  return (
    <Legend>
      <LegendItem color={COLOR_TOTAL} kind="line">力學能 <MathText tex="E" /> <b>{value(frame.kinetic + frame.potential)}</b></LegendItem>
      <LegendItem color={COLOR_POTENTIAL} kind="line">重力位能 <MathText tex="U" /> <b>{value(frame.potential)}</b></LegendItem>
      <LegendItem color={COLOR_ONE} kind={kinetic}>動能 <MathText tex="K_1" /> <b>{value(shares.one * frame.kinetic)}</b></LegendItem>
      <LegendItem color={COLOR_TWO} kind={kinetic}>動能 <MathText tex="K_2" /> <b>{value(shares.two * frame.kinetic)}</b></LegendItem>
    </Legend>
  )
}

type EnergyTimeChartProps = {
  run: OrbitRun
  shares: Shares
  scales: OrbitScales
  // In periods of a circular orbit at the starting separation, like the timeline.
  time: number
  onSeek: (time: number) => void
}

export function EnergyTimeChart({ run, shares, scales, time, onSeek }: EnergyTimeChartProps) {
  const timePower = powerOfTen(run.duration * scales.time)
  // Seconds and joules per unit of the motion, in the powers of ten written on the axes.
  const timeUnit = scales.time / 10 ** timePower
  const energyUnit = scales.energy / 10 ** energyPower(run, scales)
  const series = useMemo<TimeSeries[]>(() => {
    const line = (key: string, color: string, lineWidth: number, value: (sample: OrbitFrame) => number): TimeSeries => ({
      key, color, width: lineWidth, points: run.samples.map((sample) => [sample.time * timeUnit, value(sample) * energyUnit]),
    })
    return [
      line('potential', COLOR_POTENTIAL, 2, (sample) => sample.potential),
      line('one', COLOR_ONE, 2, (sample) => shares.one * sample.kinetic),
      line('two', COLOR_TWO, 2, (sample) => shares.two * sample.kinetic),
      line('total', COLOR_TOTAL, 3, (sample) => sample.kinetic + sample.potential),
    ]
  }, [run, shares.one, shares.two, timeUnit, energyUnit])
  const low = -1 / run.nearest
  const high = Math.max(run.energy - low, 0.1)
  return (
    <TimeChart
      ariaLabel="動能、重力位能與力學能隨時間的變化"
      xLabel={<>時間 <Sym>t</Sym>（<PowerUnit power={timePower} unit="s" />）</>}
      yLabel={<>能量（<PowerUnit power={energyPower(run, scales)} unit="J" />）</>}
      xDomain={[0, run.duration * timeUnit]}
      yDomain={[low * VALUE_PADDING * energyUnit, high * VALUE_PADDING * energyUnit]}
      series={series}
      playhead={time * timeUnit}
      onSeek={(seconds) => onSeek(seconds / timeUnit)}
      height={ENERGY_CHART_HEIGHT}
    />
  )
}

// The potential energy against the separation, with the mechanical energy as a level line. The gap between the two
// is the kinetic energy, so the bodies can only be where the curve lies under the line.
export function PotentialChart({ run, frame, shares, scales }: EnergyProps) {
  const [containerRef, width] = useElementWidth<HTMLDivElement>(340)
  const margin = POTENTIAL_CHART_MARGIN
  const height = POTENTIAL_CHART_HEIGHT
  const right = width - margin.right
  const bottom = height - margin.bottom
  // The separation where the kinetic energy would reach zero; the bodies cannot be farther apart than this.
  const limit = run.energy < 0 ? -1 / run.energy : Infinity
  const xMax = Number.isFinite(limit) ? Math.min(POTENTIAL_WIDTH_MAX, Math.max(POTENTIAL_WIDTH, limit * 1.3)) : VIEW_REACH
  const yMin = -Math.max(POTENTIAL_DEPTH, VALUE_PADDING / run.nearest)
  const yMax = Math.max(run.energy, 0) - POTENTIAL_HEADROOM * yMin
  const lengthPower = powerOfTen(xMax * scales.length)
  const lengthUnit = scales.length / 10 ** lengthPower
  const power = energyPower(run, scales)
  const energyUnit = scales.energy / 10 ** power
  // Scales take the units of the motion; only the ticks are in metres and joules.
  const xFor = linearScale(0, xMax, margin.left, right)
  const yFor = linearScale(yMin, yMax, bottom, margin.top)
  const curve = useMemo(() => {
    // Evenly spaced on a logarithmic scale, so the steep part near r = 0 gets enough points.
    const start = -1 / yMin
    const between = (from: number, to: number) => Array.from({ length: POTENTIAL_SAMPLES + 1 }, (_, index): [number, number] => {
      const distance = from * (to / from) ** (index / POTENTIAL_SAMPLES)
      return [distance, -1 / distance]
    })
    return { start, whole: between(start, xMax), visited: between(run.nearest, Math.min(run.farthest, xMax)) }
  }, [run, xMax, yMin])
  const energy = frame.kinetic + frame.potential
  const shown = frame.distance <= xMax
  const x = xFor(frame.distance)
  const split = frame.potential + shares.one * frame.kinetic
  const blocked = limit < xMax
  const zeroY = yFor(0)
  const well = `${tracePath(curve.whole, xFor, yFor)}L${xFor(xMax).toFixed(2)} ${zeroY.toFixed(2)}L${xFor(curve.start).toFixed(2)} ${zeroY.toFixed(2)}Z`
  // The value labels go on the side of the dot with more room.
  const labelSide = x > (margin.left + right) / 2 ? -1 : 1
  const value = (normalized: number) => formatValue(normalized * energyUnit, 2)

  return (
    <div ref={containerRef} className="lab-chart-box">
      <svg width="100%" height={height} role="img" aria-label="重力位能與兩個星體距離的關係圖">
        {blocked && <rect x={xFor(limit)} y={margin.top} width={Math.max(0, right - xFor(limit))} height={bottom - margin.top} fill="var(--lab-grid)" fillOpacity={0.8} />}
        <ChartFrame
          width={width}
          height={height}
          margin={margin}
          xFor={(tick) => xFor(tick / lengthUnit)}
          yFor={(tick) => yFor(tick / energyUnit)}
          xTicks={niceTicks(0, xMax * lengthUnit, width < 300 ? 3 : 5)}
          yTicks={niceTicks(yMin * energyUnit, yMax * energyUnit, 4)}
          xLabel={<>距離 <Sym>r</Sym>（<PowerUnit power={lengthPower} unit="m" />）</>}
          yLabel={<>能量（<PowerUnit power={power} unit="J" />）</>}
        />
        {blocked && right - xFor(limit) > 96 && <text x={(xFor(limit) + right) / 2} y={bottom - 8} textAnchor="middle" fontSize="11" fill="var(--lab-muted)">動能不能小於 0</text>}
        <path d={well} fill={COLOR_POTENTIAL} fillOpacity={0.12} />
        <line x1={margin.left} x2={right} y1={zeroY} y2={zeroY} stroke="var(--lab-text)" strokeWidth={1.5} />
        <text x={right - 4} y={zeroY - 5} textAnchor="end" fontSize="11" fill="var(--lab-text)">能量 = 0</text>
        <path d={tracePath(curve.whole, xFor, yFor)} fill="none" stroke={COLOR_POTENTIAL} strokeWidth={1.5} strokeOpacity={0.55} />
        <path d={tracePath(curve.visited, xFor, yFor)} fill="none" stroke={COLOR_POTENTIAL} strokeWidth={3.5} strokeLinecap="round" />
        <line x1={margin.left} x2={right} y1={yFor(energy)} y2={yFor(energy)} stroke={COLOR_TOTAL} strokeWidth={3} />
        {shown && (
          <g>
            <line x1={x} x2={x} y1={yFor(frame.potential)} y2={yFor(split)} stroke={COLOR_ONE} strokeWidth={KINETIC_BAR_WIDTH} />
            <line x1={x} x2={x} y1={yFor(split)} y2={yFor(energy)} stroke={COLOR_TWO} strokeWidth={KINETIC_BAR_WIDTH} />
            <circle cx={x} cy={yFor(frame.potential)} r={6} fill={COLOR_POTENTIAL} stroke="var(--lab-surface)" strokeWidth={2} />
            <g fontSize="11.5" fontWeight={650} stroke="var(--lab-surface)" strokeWidth={3} paintOrder="stroke" textAnchor={labelSide > 0 ? 'start' : 'end'}>
              <text x={x + labelSide * 11} y={Math.min(bottom - 4, yFor(frame.potential) + 14)} fill={COLOR_POTENTIAL}><Sym>U</Sym> = {value(frame.potential)}</text>
              <text x={x + labelSide * 11} y={yFor(energy) + (run.energy < 0 ? -7 : 15)} fill={COLOR_TOTAL}><Sym>E</Sym> = {value(energy)}</text>
            </g>
          </g>
        )}
      </svg>
    </div>
  )
}
