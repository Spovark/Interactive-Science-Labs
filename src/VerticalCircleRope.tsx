import { useMemo, useState } from 'react'
import MathText from './MathText'
import { clamp, formatValue, snap } from './chartUtils'
import { pointerDrag, usePanelFit, usePlayback } from './labHooks'
import { ChartHeading, Legend, LegendItem, Segmented, Slider, Sym, TimelineBar } from './LabShared'
import { COLOR_BALL, COLOR_FORCE, COLOR_LIMIT, COLOR_POTENTIAL, DEFAULT_PLAYBACK_RATE, AdvancedSettings, EnergyChart, EnergyLine, EnergyReadout, FlightTrail, ForceChart, LeaveFlash, MotionThresholds, ResistanceSlider, RunNote, SpeedControl, type AdvancedProps, type OpenHelp, type SpeedUnit } from './VerticalCircleShared'
import { ForceDiagram, StageCard, StageToolbar, VectorLegend } from './VerticalCircleStage'
import { GRAVITY, solveRope, TRACK_RADIUS, type Link, type MotionFrame, type MotionRun, type RopeInput, type StrengthChange } from './verticalCirclePhysics'
import { activeThreshold, chipLabel, thresholdRows } from './verticalCircleText'
import { forceScaleFor, MAX_MASS, useStageCamera, useStageOptions, type StageOptions, type ViewBox } from './verticalCircleView'

const RADIUS_RANGE = { min: 0.5, max: 1.5, step: 0.1 }
const MASS_RANGE = { min: 0.5, max: MAX_MASS, step: 0.1 }
const STRENGTH_RANGE = { min: 10, max: 1000, step: 10 }
// One step past the largest strength, the slider stands for a rope that never snaps.
const UNBREAKABLE_POSITION = STRENGTH_RANGE.max + STRENGTH_RANGE.step
const SPEED_RANGE = { min: 1, max: 12, step: 0.1 }
const DEFAULT_SETTINGS: RopeInput = { link: 'rope', radius: TRACK_RADIUS, mass: 1, speed: 7.5, startAngle: 0, resistance: 0, strength: Infinity }
const LINK_OPTIONS: { value: Link; label: string }[] = [{ value: 'rope', label: '繩子' }, { value: 'rod', label: '輕桿' }]
// The space under h = 0 is the room for the weight arrow of the heaviest ball at the lowest point.
const VIEW: ViewBox = { left: -1.75, right: 1.75, top: 3.6, bottom: -1.1 }
const STAGE_MAX_HEIGHT = 400
const BALL_RADIUS = 9
// Metres of arrow per m/s, so the drag handle always moves the same distance per unit of speed.
const VELOCITY_LENGTH = 0.12
// The velocity arrow runs just outside the circle, clear of the forces along the tangent.
const VELOCITY_SHIFT = -5
const SLACK_SAG = 0.6
// Length of the piece of rope left hanging from the pivot after it snaps, as a fraction of the radius.
const SNAPPED_LENGTH = 0.3
const DEGREES = 180 / Math.PI
// Newtons by which the tension has to exceed the breaking strength to count as more than it.
const SNAP_MARGIN = 0.05

type StageProps = {
  run: MotionRun
  frame: MotionFrame
  time: number
  settings: RopeInput
  options: StageOptions
  editable: boolean
  chip: string
  onChange: (change: Partial<RopeInput>) => void
}

function RopeStage({ run, frame, time, settings, options, editable, chip, onChange }: StageProps) {
  const { link, radius, mass } = settings
  const { stageRef, width, height, scale, following, roomBelow, toX, toY, toWorld } = useStageCamera(VIEW, frame, options, STAGE_MAX_HEIGHT)
  const radiusPixels = radius * scale
  const pivotX = toX(0)
  const pivotY = toY(radius)
  const place = (state: MotionFrame) => ({ x: toX(state.x), y: toY(state.y) })
  const { x: ballX, y: ballY } = place(frame)
  const forceScale = forceScaleFor(roomBelow)
  const velocityScale = VELOCITY_LENGTH * scale
  const energyY = toY((frame.kinetic + frame.potential) / (mass * GRAVITY))
  const groundY = toY(0)
  const sag = Math.sqrt(Math.max(0, radiusPixels ** 2 - (ballX - pivotX) ** 2 - (ballY - pivotY) ** 2)) * SLACK_SAG
  const ropePath = `M${pivotX} ${pivotY}Q${(pivotX + ballX) / 2} ${(pivotY + ballY) / 2 + sag} ${ballX} ${ballY}`
  const snapped = run.outcome === 'snap' && !frame.attached
  // The handle sits on the tip of the velocity arrow, which starts at the edge of the ball and runs along the tangent.
  const angle = frame.angle ?? 0
  const tangentX = Math.cos(angle)
  const tangentY = -Math.sin(angle)
  const reach = BALL_RADIUS + frame.speed * velocityScale
  const handleX = ballX + frame.inwardX * VELOCITY_SHIFT + tangentX * reach
  const handleY = ballY - frame.inwardY * VELOCITY_SHIFT + tangentY * reach
  // The arrow shows the speed at the start; v₀ is the speed the ball then has at the lowest point.
  const speedFrom = (x: number, y: number) => {
    const startSpeed = Math.max(0, ((x - ballX) * tangentX + (y - ballY) * tangentY - BALL_RADIUS) / velocityScale)
    const speed = Math.sqrt(startSpeed ** 2 + 2 * GRAVITY * frame.y)
    return clamp(snap(speed, SPEED_RANGE.step), SPEED_RANGE.min, SPEED_RANGE.max)
  }
  const angleFrom = (x: number, y: number) => {
    const point = toWorld(x, y)
    return Math.round(Math.atan2(point.x, radius - point.y) * DEGREES) / DEGREES
  }

  return (
    <>
      <div className="lab-stage" ref={stageRef}>
        <div className="lab-stage-top">
          <span className="circle-readout-group">
            <span>速率 <MathText tex="v" /> = <b>{formatValue(frame.speed)}</b> m/s</span>
            <span>高度 <MathText tex="h" /> = <b>{formatValue(frame.y, 2)}</b> m</span>
            <span>{link === 'rope' ? '張力' : '桿的作用力'} <MathText tex={link === 'rope' ? 'T' : 'F'} /> = <b>{formatValue(frame.force)}</b> N</span>
          </span>
          <span className="lab-chip lab-stage-chip">{chip}</span>
        </div>
        <svg width="100%" height={height} role="img" aria-label={`小球繫在${link === 'rope' ? '繩子' : '輕桿'}的一端，在鉛直面上運動`}>
          <line x1={0} x2={width} y1={groundY} y2={groundY} stroke="var(--lab-axis)" strokeDasharray="4 4" />
          <text x={8} y={groundY - 6} fontSize="11" fill="var(--lab-muted)"><Sym>h</Sym> = 0</text>
          <EnergyLine y={energyY} width={width} height={height} level={(frame.kinetic + frame.potential) / (mass * GRAVITY)} />
          <circle cx={pivotX} cy={pivotY} r={radiusPixels} fill="none" stroke="var(--lab-axis)" strokeDasharray="3 5" strokeOpacity={0.8} />
          {frame.y > 0.02 && (
            <g>
              <line x1={ballX} x2={ballX} y1={ballY} y2={groundY} stroke={COLOR_POTENTIAL} strokeDasharray="3 3" strokeWidth={1.5} />
              <text x={ballX + (frame.x < 0 ? 7 : -7)} y={(ballY + groundY) / 2 + 4} textAnchor={frame.x < 0 ? 'start' : 'end'} fill={COLOR_POTENTIAL}><Sym>h</Sym></text>
            </g>
          )}
          {link === 'rope'
            ? snapped
              ? <line x1={pivotX} y1={pivotY} x2={pivotX} y2={pivotY + SNAPPED_LENGTH * radiusPixels} stroke="var(--circle-rope)" strokeWidth={1.8} />
              : <path d={ropePath} fill="none" stroke="var(--circle-rope)" strokeWidth={1.8} />
            : <line x1={pivotX} y1={pivotY} x2={snapped ? pivotX : ballX} y2={snapped ? pivotY + SNAPPED_LENGTH * radiusPixels : ballY} stroke="var(--circle-rod)" strokeWidth={5} strokeLinecap="round" />}
          <circle cx={pivotX} cy={pivotY} r={4.5} fill="var(--lab-surface)" stroke="var(--lab-text)" strokeWidth={2} />
          <FlightTrail run={run} time={time} place={place} />
          <LeaveFlash run={run} time={time} place={place} label={run.outcome !== 'snap' ? '繩子鬆弛' : link === 'rope' ? '繩子斷裂' : '輕桿斷裂'} width={width} height={height} mass={mass} forceScale={forceScale} velocityScale={velocityScale} groundLabel="left" pivot={{ x: pivotX, y: pivotY }} />
          <circle className="circle-ball" cx={ballX} cy={ballY} r={BALL_RADIUS} fill={COLOR_BALL} stroke={COLOR_BALL} />
          <ForceDiagram frame={frame} x={ballX} y={ballY} ballRadius={BALL_RADIUS} mass={mass} forceScale={forceScale} velocityScale={velocityScale} forceSymbol={link === 'rope' ? 'T' : 'F'} options={options} velocityShift={VELOCITY_SHIFT} headToTail />
          {editable && !following && (
            <g className="lab-grab" {...pointerDrag((x, y) => onChange({ startAngle: angleFrom(x, y) }))}>
              <circle cx={ballX} cy={ballY} r={BALL_RADIUS + 6} fill="none" stroke="var(--lab-text)" strokeDasharray="3 3" />
              <circle cx={ballX} cy={ballY} r={22} fill="transparent" />
            </g>
          )}
          {editable && !following && (
            <g className="lab-drag" {...pointerDrag((x, y) => onChange({ speed: speedFrom(x, y) }))}>
              <circle cx={handleX} cy={handleY} r={20} fill="transparent" />
              <circle cx={handleX} cy={handleY} r={7} fill="var(--lab-text)" stroke="var(--lab-surface)" strokeWidth={2} />
            </g>
          )}
        </svg>
      </div>
      <VectorLegend frame={frame} mass={mass} forceScale={forceScale} velocityScale={velocityScale} options={options} />
    </>
  )
}

// The breaking strength in force at `time`: the last change made at or before it, otherwise the setting.
function strengthAt(settings: RopeInput, changes: StrengthChange[], time: number) {
  let strength = settings.strength
  for (const change of changes) if (change.time <= time) strength = change.strength
  return strength
}

function ForceSummary({ run, settings, snapStrength }: { run: MotionRun; settings: RopeInput; snapStrength: number }) {
  const { mass, radius, speed } = settings
  const name = settings.link === 'rope' ? '張力' : '作用力'
  if (run.outcome === 'snap') {
    const needed = run.forceContinuation[0]?.[1] ?? 0
    // Lowered part way, the strength can already be below the tension; otherwise the tension rises to meet it.
    return needed > snapStrength + SNAP_MARGIN
      ? <p className="circle-force-values">需要的{name} <b>{formatValue(needed)}</b> N，超過斷裂強度 <b>{formatValue(snapStrength, 0)}</b> N</p>
      : <p className="circle-force-values">{name}增加到斷裂強度 <b>{formatValue(snapStrength, 0)}</b> N 時，{settings.link === 'rope' ? '繩子' : '輕桿'}斷裂</p>
  }
  if (run.resistance > 0) return <p className="circle-force-values">有阻力時力學能逐漸減少，小球每次經過同一個位置，{name}都比前一次小。</p>
  const bottom = (mass * speed ** 2) / radius + mass * GRAVITY
  if (run.outcome !== 'loop') return <p className="circle-force-values">最低點 <b>{formatValue(bottom)}</b> N</p>
  const top = bottom - 6 * mass * GRAVITY
  return <p className="circle-force-values">最低點 <b>{formatValue(bottom)}</b> N，最高點 <b>{formatValue(top)}</b> N，相差 <b>{formatValue(bottom - top)}</b> N，正好是 <MathText tex={`6mg = ${formatValue(6 * mass * GRAVITY)}\\ \\text{N}`} /></p>
}

function VerticalCircleRope({ active, onHelp, advanced, onAdvancedChange }: { active: boolean; onHelp: OpenHelp } & AdvancedProps) {
  const [settings, setSettings] = useState<RopeInput>(DEFAULT_SETTINGS)
  const [speedUnit, setSpeedUnit] = useState<SpeedUnit>('si')
  const panelRef = usePanelFit<HTMLElement>(active)
  const [rate, setRate] = useState(DEFAULT_PLAYBACK_RATE)
  const [options, changeOptions] = useStageOptions()
  // Breaking strengths set while the animation was paused part way, in time order.
  const [changes, setChanges] = useState<StrengthChange[]>([])
  const run = useMemo(() => solveRope(settings, changes), [settings, changes])
  const playback = usePlayback(run.duration, active, { looping: run.periodic, rate })
  const time = Math.min(playback.position, run.duration)
  const frame = run.frameAt(time)
  const editable = playback.position === 0 && !playback.playing
  const scene = settings.link
  const strength = strengthAt(settings, changes, time)
  const rows = useMemo(() => thresholdRows(scene, settings.radius, settings.mass, strength), [scene, settings.radius, settings.mass, strength])
  const isRope = settings.link === 'rope'

  const update = (change: Partial<RopeInput>) => {
    setSettings((current) => ({ ...current, ...change }))
    setChanges([])
    playback.seek(0)
  }
  // At the start this is the rope's strength; part way through, the motion carries on from where the ball is.
  const changeStrength = (next: number) => {
    if (time === 0) {
      update({ strength: next })
      return
    }
    setChanges((current) => [...current.filter((change) => change.time < time), { time, strength: next }])
  }
  // In multiples of √(gR) the multiple stays the same when the radius changes.
  const changeRadius = (radius: number) => {
    setSettings((current) => ({
      ...current,
      radius,
      speed: speedUnit === 'ratio' ? clamp(current.speed * Math.sqrt(radius / current.radius), SPEED_RANGE.min, SPEED_RANGE.max) : current.speed,
    }))
    setChanges([])
    playback.seek(0)
  }
  const reset = () => {
    setSettings(DEFAULT_SETTINGS)
    setChanges([])
    playback.rewind()
  }
  const seek = (next: number) => {
    playback.pause()
    playback.seek(next)
  }

  return (
    <>
      <aside className="lab-panel" ref={panelRef}>
        <h2>小球設定</h2>
        <Segmented label="連接方式" options={LINK_OPTIONS} value={settings.link} onChange={(link) => update({ link })} />
        <div className="circle-primary">
          <SpeedControl label={<>最低點的速率 <MathText tex="v_0" /></>} speed={settings.speed} unitSpeed={Math.sqrt(GRAVITY * settings.radius)} {...SPEED_RANGE} unit={speedUnit} onUnitChange={setSpeedUnit} onChange={(speed) => update({ speed })} />
          {settings.startAngle !== 0 && (
            <div className="circle-start-row">
              <span>出發位置 <MathText tex={`\\theta = ${Math.round((run.frameAt(0).angle ?? 0) * DEGREES)}^\\circ`} /></span>
              <button className="lab-secondary" onClick={() => update({ startAngle: 0 })}>回到最低點</button>
            </div>
          )}
        </div>
        <Slider label={<>半徑 <MathText tex="R" /></>} {...RADIUS_RANGE} unit="m" value={settings.radius} onChange={changeRadius} />
        <Slider label={<>質量 <MathText tex="m" /></>} {...MASS_RANGE} unit="kg" value={settings.mass} onChange={(mass) => update({ mass })} />
        <AdvancedSettings open={advanced} onChange={onAdvancedChange} active={[...(Number.isFinite(strength) ? ['斷裂強度'] : []), ...(settings.resistance > 0 ? ['阻力'] : [])]}>
          <Slider label={<>斷裂強度 <MathText tex={isRope ? 'T_{\\max}' : 'F_{\\max}'} /></>} extra={<button className="lab-help-button lab-help-small" onClick={() => onHelp('strength')} aria-label="開啟斷裂強度說明">?</button>} {...STRENGTH_RANGE} max={UNBREAKABLE_POSITION} unit="N" digits={0} value={Number.isFinite(strength) ? strength : UNBREAKABLE_POSITION} valueText={Number.isFinite(strength) ? undefined : '不會斷'} onChange={(position) => changeStrength(position > STRENGTH_RANGE.max ? Infinity : position)} />
          <ResistanceSlider value={settings.resistance} onChange={(resistance) => update({ resistance })} onHelp={onHelp} />
        </AdvancedSettings>
        <button className="lab-secondary" onClick={reset}>重設</button>
        <MotionThresholds title="運動情形（沒有阻力時）" rows={rows} active={activeThreshold(run, scene)} />
        <p className="lab-note">以地面為坐標系、在起點暫停時，可以拖曳速度箭頭的圓點改變 <MathText tex="v_0" />，或沿著圓周拖曳小球改變出發位置。把 <MathText tex="v_0" /> 慢慢調小，看繩子從哪裡開始鬆弛；再換成輕桿比較。開啟「進階設定」可以調整斷裂強度和阻力：斷裂強度的滑桿拉到最右邊是「不會斷」；動畫在中途暫停時調整斷裂強度，小球會從目前的位置繼續運動，可以看繩子或輕桿在哪裡斷、小球往哪個方向飛出。</p>
      </aside>
      <section className="lab-plots">
        <StageCard title="小球運動" help="ropeStage" onHelp={onHelp} options={options} onOptionsChange={changeOptions}>
          <RopeStage run={run} frame={frame} time={time} settings={settings} options={options} editable={editable} chip={chipLabel(run, scene)} onChange={update} />
          <TimelineBar position={time} time={time} length={run.duration} looping={run.periodic} playing={playback.playing} onToggle={playback.toggle} onRewind={playback.rewind} onSeek={seek} />
          <StageToolbar options={options} onOptionsChange={changeOptions} rate={rate} onRateChange={setRate} onHelp={onHelp} />
          <RunNote run={run} scene={scene} />
        </StageCard>
        <div className="lab-chart-pair">
          <div className="lab-chart">
            <ChartHeading title="力學能" help="energy" onHelp={onHelp}><span className="lab-caption">單位：J</span></ChartHeading>
            <EnergyReadout frame={frame} run={run} />
            <EnergyChart run={run} time={time} onSeek={seek} />
          </div>
          <div className="lab-chart">
            <ChartHeading title={isRope ? '張力' : '桿的作用力'} help="ropeForce" onHelp={onHelp}><span className="lab-caption">單位：N，指向圓心為正</span></ChartHeading>
            <Legend>
              <LegendItem color={COLOR_FORCE} kind="line">{isRope ? '張力' : '作用力'}</LegendItem>
              {run.forceContinuation.length > 1 && <LegendItem color={COLOR_FORCE} kind="dashed">{run.outcome !== 'snap' ? '需要繩子推（做不到）' : isRope ? '繩子沒斷時需要的張力' : '輕桿沒斷時需要的作用力'}</LegendItem>}
              {Number.isFinite(strength) && <LegendItem color={COLOR_LIMIT} kind="dashed">斷裂強度</LegendItem>}
              <LegendItem color={COLOR_FORCE} kind="dot">目前 <b>{frame.attached ? formatValue(frame.force) : '0.0'}</b></LegendItem>
            </Legend>
            <ForceChart run={run} frame={frame} axis="bottom" canPush={!isRope} ariaLabel={`${isRope ? '張力' : '桿的作用力'}與角位置的關係圖`} yLabel={isRope ? '張力（N）' : '作用力（N）'} negativeNote={isRope ? '繩子只能拉，張力不能小於 0' : '負值：桿把小球往外推'} leaveLabel={run.outcome === 'snap' ? '斷裂' : '鬆弛'} limit={Number.isFinite(strength) ? strength : undefined} />
            <ForceSummary run={run} settings={settings} snapStrength={strengthAt(settings, changes, run.leaveTime ?? 0)} />
          </div>
        </div>
      </section>
    </>
  )
}

export default VerticalCircleRope
