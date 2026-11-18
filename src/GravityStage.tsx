import type { ReactNode } from 'react'
import { clamp, snap } from './chartUtils'
import { scientificTex } from './gravityFormat'
import { pointerDrag, useElementWidth } from './labHooks'
import { Legend, LegendItem, Sym, VectorArrow } from './LabShared'
import MathText from './MathText'
import { COLOR_FORCE, COLOR_ONE, COLOR_TWO, type Shares } from './GravityCharts'
import { ANGLE_RANGE, SPEED_FACTOR_RANGE, type OrbitFrame, type OrbitInput, type OrbitRun, type OrbitScales } from './gravityPhysics'

export type StageDisplay = { velocity: boolean; force: boolean }

const DEGREES = 180 / Math.PI
const STAGE_ASPECT = 0.68
const STAGE_MIN_HEIGHT = 280
const STAGE_MAX_HEIGHT = 430
// Room kept around the orbits for the bodies, their arrows and their labels; the top also holds the readouts.
const STAGE_PADDING = 44
const STAGE_TOP = 66
// On a narrow screen the kind of orbit goes above the three lines of readouts.
const STAGE_TOP_NARROW = 98
const NARROW_WIDTH = 480
// Metres from the centre of mass to the nearer edge of the animation. The scale is fixed: no setting changes it, so
// a larger starting separation is drawn larger and an orbit that reaches farther than this runs off the animation.
const VIEW_RADIUS = 9e8
// Pixels of arrow per m/s, the same whatever the settings, so a faster body always has a longer arrow.
const VELOCITY_SCALE = 0.03
const FORCE_LENGTH = 50
// The longest force arrow as a fraction of the separation at that moment, so the two arrows never cross.
const FORCE_REACH = 0.42

// Larger bodies are drawn larger, but only by the order of magnitude of the mass.
function bodyRadius(mass: number, lightest: number) {
  return 5 + 0.9 * Math.log10(mass / lightest)
}

function Subscript({ children }: { children: string }) {
  return <tspan fontSize="9" dy="3">{children}</tspan>
}

type GravityStageProps = {
  chip: ReactNode
  run: OrbitRun
  frame: OrbitFrame
  masses: { one: number; two: number }
  // The lightest mass the sliders allow, which is drawn smallest.
  lightest: number
  shares: Shares
  scales: OrbitScales
  display: StageDisplay
  // At the start and paused, the launch can be changed by dragging the tip of a velocity arrow.
  editable: boolean
  onLaunchChange: (change: Partial<OrbitInput>) => void
}

export function GravityStage({ chip, run, frame, masses, lightest, shares, scales, display, editable, onLaunchChange }: GravityStageProps) {
  const [stageRef, width] = useElementWidth<HTMLDivElement>(560)
  const height = clamp(width * STAGE_ASPECT, STAGE_MIN_HEIGHT, STAGE_MAX_HEIGHT)
  const stageTop = width < NARROW_WIDTH ? STAGE_TOP_NARROW : STAGE_TOP
  // Pixels per starting separation.
  const scale = (Math.min(width / 2 - STAGE_PADDING, (height - stageTop - STAGE_PADDING) / 2) / VIEW_RADIUS) * scales.length
  const middleY = (stageTop + height - STAGE_PADDING) / 2
  // Pixels per unit of speed of the motion.
  const velocityScale = VELOCITY_SCALE * scales.speed
  const forceScale = Math.min(FORCE_LENGTH, FORCE_REACH * scale * run.nearest ** 3)
  const toX = (x: number) => width / 2 + x * scale
  const toY = (y: number) => middleY - y * scale

  const one = { x: toX(-shares.one * frame.x), y: toY(-shares.one * frame.y), radius: bodyRadius(masses.one, lightest) }
  const two = { x: toX(shares.two * frame.x), y: toY(shares.two * frame.y), radius: bodyRadius(masses.two, lightest) }
  // Screen direction from body 1 to body 2.
  const gap = Math.hypot(two.x - one.x, two.y - one.y) || 1
  const toward = { x: (two.x - one.x) / gap, y: (two.y - one.y) / gap }
  const force = forceScale / frame.distance ** 2
  // Screen velocity of body 2; body 1 moves the opposite way.
  const velocity = { x: frame.vx * velocityScale, y: -frame.vy * velocityScale }
  const orbit = (share: number) => `M${run.path.map(([x, y]) => `${toX(share * x).toFixed(1)} ${toY(share * y).toFixed(1)}`).join('L')}`

  // The tip of the arrow of the lighter body, which is the longer one, can be dragged; nothing is drawn on it.
  const handleOnTwo = masses.two <= masses.one
  const handleBody = handleOnTwo ? two : one
  const handleShare = handleOnTwo ? shares.two : shares.one
  const handleSign = handleOnTwo ? 1 : -1
  const reach = handleBody.radius + frame.speed * handleShare * velocityScale
  const handle = { x: handleBody.x + ((handleSign * frame.vx) / frame.speed) * reach, y: handleBody.y - ((handleSign * frame.vy) / frame.speed) * reach }
  const launchFrom = (x: number, y: number) => {
    const dx = (x - handleBody.x) * handleSign
    const dy = (y - handleBody.y) * handleSign
    const speed = Math.max(0, Math.hypot(dx, dy) - handleBody.radius) / (handleShare * velocityScale)
    const direction = Math.atan2(-dy, dx) * DEGREES
    // Below the line joining the bodies, the nearest allowed direction is the end of the range on that side.
    const angle = clamp(Math.round(direction < -90 ? 180 : Math.max(0, direction)), ANGLE_RANGE.min, ANGLE_RANGE.max)
    onLaunchChange({ speedFactor: clamp(snap(speed ** 2, SPEED_FACTOR_RANGE.step), SPEED_FACTOR_RANGE.min, SPEED_FACTOR_RANGE.max), angle: angle / DEGREES })
  }
  const drag = pointerDrag(launchFrom)
  return (
    <>
      <div className="lab-stage" ref={stageRef}>
        <div className="lab-stage-top gravity-stage-top">
          <span className="gravity-readout-group">
            <span>兩個星體的距離 <MathText tex="r" /> = <b><MathText tex={scientificTex(frame.distance * scales.length, 'm')} /></b></span>
            <span>速率 <MathText tex="v_1" /> = <b><MathText tex={scientificTex(shares.one * frame.speed * scales.speed, 'm/s')} /></b></span>
            <span>速率 <MathText tex="v_2" /> = <b><MathText tex={scientificTex(shares.two * frame.speed * scales.speed, 'm/s')} /></b></span>
          </span>
          <span className="lab-chip lab-stage-chip">{chip}</span>
        </div>
        <svg width="100%" height={height} role="img" aria-label="兩個星體受到彼此的萬有引力，各自繞著質心運動">
          <path d={orbit(-shares.one)} fill="none" stroke={COLOR_ONE} strokeWidth={1.5} strokeOpacity={0.55} />
          <path d={orbit(shares.two)} fill="none" stroke={COLOR_TWO} strokeWidth={1.5} strokeOpacity={0.55} />
          <line x1={one.x} y1={one.y} x2={two.x} y2={two.y} stroke="var(--lab-axis)" strokeDasharray="3 4" />
          {display.force && (
            <g>
              <VectorArrow x={one.x} y={one.y} dx={toward.x * force} dy={toward.y * force} color={COLOR_FORCE} width={2.8} gap={one.radius} />
              <VectorArrow x={two.x} y={two.y} dx={-toward.x * force} dy={-toward.y * force} color={COLOR_FORCE} width={2.8} gap={two.radius} />
            </g>
          )}
          <circle cx={one.x} cy={one.y} r={one.radius} fill={COLOR_ONE} />
          <circle cx={two.x} cy={two.y} r={two.radius} fill={COLOR_TWO} />
          <text x={one.x - toward.x * (one.radius + 13)} y={one.y - toward.y * (one.radius + 13) + 4} textAnchor="middle" fill={COLOR_ONE}><Sym>m</Sym><Subscript>1</Subscript></text>
          <text x={two.x + toward.x * (two.radius + 13)} y={two.y + toward.y * (two.radius + 13) + 4} textAnchor="middle" fill={COLOR_TWO}><Sym>m</Sym><Subscript>2</Subscript></text>
          <g>
            <path d={`M${toX(0) - 4} ${toY(0) - 4}l8 8m0 -8l-8 8`} fill="none" stroke="var(--lab-surface)" strokeWidth={4} strokeLinecap="round" />
            <path d={`M${toX(0) - 4} ${toY(0) - 4}l8 8m0 -8l-8 8`} fill="none" stroke="var(--lab-text)" strokeWidth={1.8} strokeLinecap="round" />
          </g>
          {display.velocity && (
            <g>
              <VectorArrow x={one.x} y={one.y} dx={-velocity.x * shares.one} dy={-velocity.y * shares.one} color="var(--lab-text)" width={1.4} open gap={one.radius} label={<><Sym>v</Sym><Subscript>1</Subscript></>} />
              <VectorArrow x={two.x} y={two.y} dx={velocity.x * shares.two} dy={velocity.y * shares.two} color="var(--lab-text)" width={1.4} open gap={two.radius} label={<><Sym>v</Sym><Subscript>2</Subscript></>} />
            </g>
          )}
          {editable && (
            <g className="lab-grab" {...drag}>
              <circle cx={handle.x} cy={handle.y} r={20} fill="transparent" />
            </g>
          )}
        </svg>
      </div>
      <Legend>
        <LegendItem color={COLOR_ONE} kind="dot">星體 1</LegendItem>
        <LegendItem color={COLOR_TWO} kind="dot">星體 2</LegendItem>
        <span className="lab-legend-item"><span className="gravity-centre-key" aria-hidden="true">✕</span>質心</span>
        {display.velocity && <LegendItem color="var(--lab-text)" kind="open-arrow" width={1.4}>速度</LegendItem>}
        {display.force && <LegendItem color={COLOR_FORCE} kind="arrow" width={2.8}>萬有引力 <b><MathText tex={scientificTex(scales.energy / scales.length / frame.distance ** 2, 'N')} /></b></LegendItem>}
      </Legend>
    </>
  )
}
