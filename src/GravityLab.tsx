import { useId, useMemo, useState, type ReactNode } from 'react'
import { clamp } from './chartUtils'
import { EnergyReadout, EnergyTimeChart, PotentialChart } from './GravityCharts'
import { scientificTex, splitScientific } from './gravityFormat'
import { GravityStage, type StageDisplay } from './GravityStage'
import { ANGLE_RANGE, massShares, orbitScales, solveOrbit, SPEED_FACTOR_RANGE, VIEW_REACH, type OrbitInput, type OrbitKind, type OrbitRun, type OrbitScales } from './gravityPhysics'
import { usePanelFit, usePlayback } from './labHooks'
import { ChartHeading, HelpDialog, InfoHint, NumberField, Slider, Switch, TimelineBar } from './LabShared'
import MathText from './MathText'
import './LabPage.css'
import './GravityLab.css'

type HelpTopic = 'stage' | 'bodies' | 'speed' | 'orbit' | 'energy' | 'potential'
type Settings = { massOne: number; massTwo: number; separation: number; speedFactor: number; angleDegrees: number }
// Powers of ten a slider runs between, and the ones marked under it.
type PowerRange = { min: number; max: number; marks: number[] }

const DEFAULT_SETTINGS: Settings = { massOne: 5.97e24, massTwo: 7.4e22, separation: 4e8, speedFactor: 1, angleDegrees: 90 }
const MASS_RANGE: PowerRange = { min: 22, max: 26, marks: [22, 23, 24, 25, 26] }
// The starting separation in units of 10⁸ m. It stays within what the fixed scale of the animation can show.
const SEPARATION_UNIT = 1e8
const SEPARATION_RANGE = { min: 2, max: 8, step: 0.1 }
const POWER_STEP = 0.1
// Seconds of the motion shown in one second on screen at a playback speed of 1; it never changes with the settings.
const TIME_SCALE = 4e5
// Seconds on screen that the playback speed chosen for new masses or a new separation gives a circular orbit.
const SECONDS_PER_PERIOD = 6
// Playback speeds, in steps of 1, 2 and 5.
const RATES = [-3, -2, -1, 0, 1, 2].flatMap((power) => [1, 2, 5].map((lead) => Number(`${lead}e${power}`)))

// The playback speed at which a circular orbit of the given period takes closest to SECONDS_PER_PERIOD on screen.
function fittingRate(period: number) {
  const wanted = period / (SECONDS_PER_PERIOD * TIME_SCALE)
  return RATES.reduce((best, rate) => (Math.abs(Math.log(rate / wanted)) < Math.abs(Math.log(best / wanted)) ? rate : best))
}
const DEGREES = 180 / Math.PI

const KIND_OPTIONS: { value: OrbitKind; label: string }[] = [
  { value: 'circle', label: '圓' },
  { value: 'ellipse', label: '橢圓' },
  { value: 'parabola', label: '拋物線' },
  { value: 'hyperbola', label: '雙曲線' },
]
// The launch each button of the orbit choice sets; only the circle also needs a particular direction.
const KIND_PRESETS: Record<OrbitKind, Partial<Settings>> = {
  circle: { speedFactor: 1, angleDegrees: 90 },
  ellipse: { speedFactor: 1.5 },
  parabola: { speedFactor: 2 },
  hyperbola: { speedFactor: 3 },
}
// The sign of the mechanical energy that goes with each kind of orbit, shown next to its name.
const KIND_ENERGY: Record<OrbitKind, string> = { circle: 'E < 0', ellipse: 'E < 0', parabola: 'E = 0', hyperbola: 'E > 0' }
const KIND_CHIPS: Record<OrbitKind, string> = { circle: '圓軌道', ellipse: '橢圓軌道', parabola: '拋物線軌道', hyperbola: '雙曲線軌道' }
const CASE_ROWS: { kind: OrbitKind; label: string; energy: string; factor: string }[] = [
  { kind: 'ellipse', label: '橢圓', energy: 'E < 0', factor: 'k < 2' },
  { kind: 'parabola', label: '拋物線', energy: 'E = 0', factor: 'k = 2' },
  { kind: 'hyperbola', label: '雙曲線', energy: 'E > 0', factor: 'k > 2' },
]

const HELP_CONTENT: Record<HelpTopic, ReactNode[]> = {
  stage: [
    '兩個星體之間只有萬有引力，沒有其他外力，所以它們的質心作等速運動。這裡在質心靜止的坐標系觀察，畫面中央的 ✕ 就是質心。',
    <>質心一直在兩個星體的連線上。兩個星體到質心的距離 <MathText tex="r_1" />、<MathText tex="r_2" /> 和質量 <MathText tex="m_1" />、<MathText tex="m_2" /> 成反比：</>,
    <MathText tex="m_1 r_1 = m_2 r_2" display />,
    <>所以兩個星體各自繞著質心運動，軌道的形狀相同，大小和質量成反比。兩個星體的動量大小相等、方向相反，速率 <MathText tex="v_1" />、<MathText tex="v_2" /> 也和質量成反比：</>,
    <MathText tex="m_1 v_1 = m_2 v_2" display />,
    <><MathText tex="m_1" /> 遠大於 <MathText tex="m_2" /> 時，質心幾乎和星體 1 重合，星體 1 幾乎不動。課本裡把質量很大的星體當成固定不動，就是這種情形。</>,
    '實際的運動要好幾天甚至好幾年，所以動畫加快播放，把滑鼠移到播放速度旁的 i 上（手機上點一下），可以看到畫面上的 1 秒相當於多少秒；時間軸右邊的 t 是運動經過的時間，整段運動不到一年時以天為單位，否則以年為單位。畫面的比例固定：一開始的距離調大，畫面上的軌道也跟著變大，太大的軌道會超出畫面。',
  ],
  bodies: [
    '質量的滑桿以指數的方式調整：每往右移動一格，數值大約變成 1.26 倍，移動 10 格正好變成 10 倍。也可以在右上方直接輸入數值和 10 的次方。',
    <>作為對照：月球的質量約 <MathText tex="7.4\times10^{22}\ \text{kg}" />，地球約 <MathText tex="5.97\times10^{24}\ \text{kg}" />，地球到月球的距離約 <MathText tex="3.8\times10^{8}\ \text{m}" />。</>,
    '改變質量或距離時，初速率會跟著調整，讓軌道的形狀保持不變。',
  ],
  speed: [
    <><MathText tex="v_0" /> 是一開始星體 2 相對於星體 1 的速率。在質心靜止的坐標系裡，兩個星體的速度方向相反，所以 <MathText tex="v_0 = v_1 + v_2" />。</>,
    <>一開始，初速度和兩個星體的連線垂直。如果萬有引力正好提供兩個星體作圓周運動需要的向心力，軌道就是圓，這時：</>,
    <MathText tex="v_0 = \sqrt{\frac{G(m_1+m_2)}{r_0}}" display />,
    <><MathText tex="G = 6.674\times10^{-11}\ \text{N}\cdot\text{m}^{2}/\text{kg}^{2}" /> 是重力常數，<MathText tex="m_1" />、<MathText tex="m_2" /> 是兩個星體的質量，<MathText tex="r_0" /> 是一開始兩個星體的距離。<MathText tex="m_1" /> 遠大於 <MathText tex="m_2" /> 時，它就是課本裡的 <MathText tex="\sqrt{\frac{Gm_1}{r_0}}" />。</>,
    <>預設的軌道是圓，改變質量或距離時，<MathText tex="v_0" /> 會自動調整成新的圓軌道速率。開啟「進階設定」可以改變初速率和方向，得到其他形狀的軌道。</>,
  ],
  orbit: [
    <>只受萬有引力的兩個星體，軌道一定是圓錐曲線：圓、橢圓、拋物線或雙曲線。是哪一種，由力學能 <MathText tex="E" /> 的正負決定。</>,
    <>這裡把初速率寫成圓軌道速率的 <MathText tex="\sqrt{k}" /> 倍，滑桿調整的是 <MathText tex="k" />：</>,
    <MathText tex="v_0 = \sqrt{k\,\frac{G(m_1+m_2)}{r_0}}" display />,
    <>一開始兩個星體的動能合計是 <MathText tex="\frac{k}{2}\cdot\frac{Gm_1m_2}{r_0}" />，重力位能是 <MathText tex="-\frac{Gm_1m_2}{r_0}" />，所以力學能是：</>,
    <MathText tex="E = \left(\frac{k}{2} - 1\right)\frac{Gm_1m_2}{r_0}" display />,
    <><MathText tex="k < 2" /> 時 <MathText tex="E < 0" />，動能不夠讓兩個星體遠離到無限遠，它們會反覆靠近再遠離，軌道是橢圓。其中 <MathText tex="k = 1" /> 而且初速度和連線垂直時是圓；<MathText tex="k" /> 越接近 2，橢圓越扁長，週期也越長。</>,
    <><MathText tex="k = 2" /> 時 <MathText tex="E = 0" />，這時的 <MathText tex="v_0" /> 就是脫離速率 <MathText tex="\sqrt{\frac{2G(m_1+m_2)}{r_0}}" />。兩個星體正好能遠離到無限遠，到那裡時動能也降到 0，軌道是拋物線。</>,
    <><MathText tex="k > 2" /> 時 <MathText tex="E > 0" />，兩個星體遠離到無限遠時仍然有動能，軌道是雙曲線。拋物線和雙曲線的星體不會再回來，動畫只模擬到畫面的範圍為止。</>,
    <><MathText tex="\theta" /> 是初速度和兩個星體連線的夾角。改變 <MathText tex="\theta" /> 會改變軌道的形狀和方向，但不會改變力學能，所以軌道是橢圓、拋物線還是雙曲線，只由 <MathText tex="k" /> 決定。</>,
    '在起點暫停時，也可以拖曳速度箭頭尖端的圓點，同時改變初速率和方向。',
  ],
  energy: [
    <>兩個星體的動能分別是 <MathText tex="K_1 = \frac{1}{2}m_1v_1^{2}" /> 和 <MathText tex="K_2 = \frac{1}{2}m_2v_2^{2}" />。重力位能以兩個星體相距無限遠時為零點，所以是負值：</>,
    <MathText tex="U = -\frac{Gm_1m_2}{r}" display />,
    <><MathText tex="r" /> 是兩個星體的距離，<MathText tex="G" /> 是重力常數。只有萬有引力作功，所以力學能守恆：</>,
    <MathText tex="E = K_1 + K_2 + U" display />,
    '兩個星體靠近時，重力位能減少多少，兩個星體的動能合計就增加多少，所以力學能的線保持水平。圖下方列出時間軸目前這個時刻的各項能量。',
    <>兩個星體的動量大小相等，所以動能和質量成反比，<MathText tex="K_1 : K_2 = m_2 : m_1" />。<MathText tex="m_1" /> 遠大於 <MathText tex="m_2" /> 時，<MathText tex="K_1" /> 趨近 0，力學能就是課本裡的式子：</>,
    <MathText tex="E = \frac{1}{2}m_2v_2^{2} - \frac{Gm_1m_2}{r}" display />,
  ],
  potential: [
    <>藍色曲線是重力位能 <MathText tex="U = -\frac{Gm_1m_2}{r}" /> 隨距離 <MathText tex="r" /> 的變化。重力位能以相距無限遠時為 0，所以整條曲線都在「能量 = 0」的橫線下方：距離越近，位能越低；距離越遠，越接近 0。淡藍色的區域標出曲線低於 0 的部分。</>,
    <>紫色水平線是力學能 <MathText tex="E" />，曲線加粗的部分是這次運動經過的距離。水平線和曲線的差距就是兩個星體的動能合計，<MathText tex="K_1 + K_2 = E - U" />。動能不能小於 0，所以兩個星體的距離只能落在曲線低於水平線的範圍。</>,
    <><MathText tex="E < 0" /> 時，水平線在 0 的下方，和曲線相交在 <MathText tex="r = \frac{Gm_1m_2}{|E|}" />。兩個星體的距離不可能超過這個值，也就是圖上的灰色區域，只能反覆靠近再遠離，軌道是橢圓。</>,
    <><MathText tex="E \ge 0" /> 時，不論距離多遠，曲線都在水平線下方，兩個星體可以一直遠離。<MathText tex="E = 0" /> 時，動能在無限遠處正好降到 0，軌道是拋物線；<MathText tex="E > 0" /> 時，在無限遠處仍然有動能，軌道是雙曲線。</>,
  ],
}

type PowerControlProps = {
  label: ReactNode
  name: string
  unit: string
  value: number
  range: PowerRange
  onChange: (value: number) => void
}

// A quantity set on a logarithmic slider, or typed in as a number times a power of ten.
function PowerControl({ label, name, unit, value, range, onChange }: PowerControlProps) {
  const id = useId()
  const { mantissa, exponent } = splitScientific(value)
  const typed = (nextMantissa: number, nextExponent: number) => onChange(clamp(Number(`${nextMantissa}e${nextExponent}`), 10 ** range.min, 10 ** range.max))
  return (
    <div className="lab-control">
      <div className="lab-control-head">
        <label htmlFor={id}>{label}</label>
        <span className="lab-unit-input gravity-power-input">
          <NumberField value={mantissa} min={1} max={9.99} step={0.1} digits={2} label={`輸入${name}的數值`} className="gravity-mantissa" onChange={(next) => typed(next, exponent)} />
          <span className="gravity-times">× 10</span>
          <NumberField value={exponent} min={range.min} max={range.max} step={1} digits={0} integer label={`輸入${name}是 10 的幾次方`} className="gravity-exponent" onChange={(next) => typed(mantissa, next)} />
          {unit}
        </span>
      </div>
      <input id={id} type="range" min={range.min} max={range.max} step={POWER_STEP} value={Math.log10(value)} aria-valuetext={`${mantissa} 乘以 10 的 ${exponent} 次方 ${unit}`} onChange={(event) => onChange(Number((10 ** Number(event.target.value)).toPrecision(2)))} />
      <div className="gravity-log-scale" aria-hidden="true">
        {range.marks.map((power) => <span key={power}><MathText tex={`10^{${power}}`} /></span>)}
      </div>
    </div>
  )
}

function ratioText(massOne: number, massTwo: number) {
  const round = (value: number) => String(Number(value.toPrecision(3)))
  return massOne >= massTwo ? `${round(massOne / massTwo)} : 1` : `1 : ${round(massTwo / massOne)}`
}

function multipleTex(value: number, symbol: string) {
  return `${value.toFixed(value < 10 ? 2 : value < 100 ? 1 : 0)}\\,${symbol}`
}

const SECONDS_PER_DAY = 86400
const SECONDS_PER_YEAR = 365.25 * SECONDS_PER_DAY

// The time in days when the whole run is shorter than a year, otherwise in years. The unit and the number of decimals
// stay the same all through the run so the digits do not jump about.
function elapsedText(seconds: number, total: number) {
  const [unit, name] = total < SECONDS_PER_YEAR ? [SECONDS_PER_DAY, '天'] : [SECONDS_PER_YEAR, '年']
  const decimals = clamp(2 - Math.floor(Math.log10(total / unit)), 0, 6)
  return <><MathText tex="t" /> = {(seconds / unit).toFixed(decimals)} {name}</>
}

function Metric({ name, value, note }: { name: string; value: ReactNode; note?: ReactNode }) {
  return <div><span>{name}</span><b>{value}</b>{note && <small>{note}</small>}</div>
}

// The size of the orbit in numbers, then what kind of motion it is.
function RunSummary({ run, scales }: { run: OrbitRun; scales: OrbitScales }) {
  const open = run.period === null
  const stop = <>動畫只模擬到兩個星體相距 <MathText tex={`${VIEW_REACH}\\,r_0`} /> 為止。</>
  const notes: Record<OrbitKind, ReactNode> = {
    circle: '兩個星體的距離不變，各自繞著質心作等速率圓周運動，動能和重力位能都不變。',
    ellipse: <>力學能小於 0，兩個星體遠離後會再靠近。靠近時重力位能減少、動能增加，遠離時相反。</>,
    parabola: <>力學能正好是 0。兩個星體越離越遠，動能越來越接近 0，不會再靠近。{stop}</>,
    hyperbola: <>力學能大於 0。兩個星體相距很遠時，重力位能趨近 0，仍然留有動能 <MathText tex={scientificTex(run.energy * scales.energy, 'J')} />，不會再靠近。{stop}</>,
  }
  return (
    <>
      <div className="lab-metrics gravity-metrics">
        <Metric name="最近距離" value={<MathText tex={multipleTex(run.nearest, 'r_0')} />} note={<MathText tex={`= ${scientificTex(run.nearest * scales.length, 'm')}`} />} />
        <Metric name="最遠距離" value={open ? '無限遠' : <MathText tex={multipleTex(run.farthest, 'r_0')} />} note={open ? undefined : <MathText tex={`= ${scientificTex(run.farthest * scales.length, 'm')}`} />} />
        <Metric name="週期" value={run.period === null ? '不會回來' : <MathText tex={scientificTex(run.period * scales.time, 's')} />} />
      </div>
      <p className="gravity-run-note">{notes[run.kind]}</p>
    </>
  )
}

// The playback speed for the default settings, which the reset button also restores.
const DEFAULT_RATE = fittingRate(orbitScales(DEFAULT_SETTINGS.massOne, DEFAULT_SETTINGS.massTwo, DEFAULT_SETTINGS.separation).time)

function GravityLab() {
  const homePath = import.meta.env.BASE_URL
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [advanced, setAdvanced] = useState(false)
  const [rate, setRate] = useState(DEFAULT_RATE)
  const [display, setDisplay] = useState<StageDisplay>({ velocity: true, force: false })
  const [helpTopic, setHelpTopic] = useState<HelpTopic | null>(null)
  const panelRef = usePanelFit<HTMLElement>(true)
  const separationId = useId()
  const { massOne, massTwo, separation, speedFactor, angleDegrees } = settings
  const run = useMemo(() => solveOrbit({ speedFactor, angle: angleDegrees / DEGREES }), [speedFactor, angleDegrees])
  const shares = useMemo(() => massShares(massOne, massTwo), [massOne, massTwo])
  const scales = useMemo(() => orbitScales(massOne, massTwo, separation), [massOne, massTwo, separation])
  // Periods of a circular orbit at the starting separation played per second on screen.
  const pace = (rate * TIME_SCALE) / scales.time
  const playback = usePlayback(run.duration, true, { looping: run.periodic, rate: pace })
  const time = Math.min(playback.position, run.duration)
  const frame = run.frameAt(time)
  const editable = advanced && playback.position === 0 && !playback.playing
  const launchChanged = speedFactor !== DEFAULT_SETTINGS.speedFactor || angleDegrees !== DEFAULT_SETTINGS.angleDegrees

  // Changing the masses or the separation leaves the shape of the motion as it is, so the animation carries on.
  const changeScale = (change: Partial<Settings>) => {
    const next = { ...settings, ...change }
    setSettings(next)
    // The time scale is fixed, so a much shorter or longer period needs another playback speed to stay watchable.
    setRate(fittingRate(orbitScales(next.massOne, next.massTwo, next.separation).time))
  }
  const rateIndex = RATES.indexOf(rate)
  const changeLaunch = (change: Partial<Settings>) => {
    setSettings((current) => ({ ...current, ...change }))
    playback.seek(0)
  }
  const dragLaunch = (change: Partial<OrbitInput>) => changeLaunch({
    ...(change.speedFactor !== undefined && { speedFactor: change.speedFactor }),
    ...(change.angle !== undefined && { angleDegrees: Math.round(change.angle * DEGREES) }),
  })
  const reset = () => {
    setSettings(DEFAULT_SETTINGS)
    setRate(DEFAULT_RATE)
    playback.rewind()
  }
  const seek = (next: number) => {
    playback.pause()
    playback.seek(next)
  }
  const helpButton = (topic: HelpTopic, name: string) => <button className="lab-help-button lab-help-small" onClick={() => setHelpTopic(topic)} aria-label={`開啟${name}說明`}>?</button>
  

  return (
    <div className="lab-page gravity-page">
      <header className="lab-header">
        <a href={homePath} className="lab-home">← 返回實驗室首頁</a>
        <span>Spovark</span>
      </header>
      <main className="lab-main">
        <h1>萬有引力力學能守恆</h1>
        <p className="lab-intro">調整兩個星體的質量和距離，觀察它們在萬有引力作用下的軌道，以及動能和重力位能如何互相轉換。</p>
        <div className="lab-layout lab-scene">
          <aside className="lab-panel" ref={panelRef}>
            <h2 className="gravity-label-with-hint">星體設定{helpButton('bodies', '星體設定')}</h2>
            <PowerControl label={<>質量 <MathText tex="m_1" /></>} name="星體 1 的質量" unit="kg" value={massOne} range={MASS_RANGE} onChange={(mass) => changeScale({ massOne: mass })} />
            <PowerControl label={<>質量 <MathText tex="m_2" /></>} name="星體 2 的質量" unit="kg" value={massTwo} range={MASS_RANGE} onChange={(mass) => changeScale({ massTwo: mass })} />
            <p className="gravity-line"><span>質量比<InfoHint label="質量比的說明">兩個星體各自繞質心的軌道大小，只和質量比 <MathText tex="m_1 : m_2" /> 有關。</InfoHint></span><MathText tex={`m_1 : m_2 = ${ratioText(massOne, massTwo)}`} /></p>
            <div className="lab-control">
              <div className="lab-control-head">
                <label htmlFor={separationId}>一開始的距離 <MathText tex="r_0" /></label>
                <span className="lab-unit-input gravity-power-input"><NumberField value={separation / SEPARATION_UNIT} {...SEPARATION_RANGE} digits={1} label="輸入一開始的距離" className="gravity-mantissa" onChange={(next) => changeScale({ separation: next * SEPARATION_UNIT })} /><MathText tex="\times10^{8}\ \text{m}" /></span>
              </div>
              <input id={separationId} type="range" {...SEPARATION_RANGE} value={separation / SEPARATION_UNIT} onChange={(event) => changeScale({ separation: Number(event.target.value) * SEPARATION_UNIT })} />
            </div>
            <div className="gravity-derived">
              <p className="gravity-line"><span>初速率 <MathText tex="v_0" />{helpButton('speed', '初速率')}</span><MathText tex={scientificTex(Math.sqrt(speedFactor) * scales.speed, 'm/s')} /></p>
              <p className="gravity-line"><span>力學能 <MathText tex="E" /></span><MathText tex={scientificTex(run.energy * scales.energy, 'J')} /></p>
            </div>
            <Switch label="進階設定" hint={!advanced && launchChanged ? `已設定：${KIND_CHIPS[run.kind]}，k = ${speedFactor}、θ = ${angleDegrees}°` : undefined} checked={advanced} onChange={setAdvanced} />
            {advanced && (
              <div className="gravity-primary">
                <div className="lab-control">
                  <span className="lab-field-label gravity-field-label">軌道{helpButton('orbit', '軌道')}</span>
                  <div className="lab-segmented" role="group" aria-label="軌道" style={{ gridTemplateColumns: `repeat(${KIND_OPTIONS.length}, 1fr)` }}>
                    {KIND_OPTIONS.map((option) => <button key={option.value} aria-pressed={option.value === run.kind} onClick={() => changeLaunch(KIND_PRESETS[option.value])}>{option.label}</button>)}
                  </div>
                </div>
                <p className="gravity-line gravity-formula"><span>初速率</span><MathText tex="v_0 = \sqrt{k\,\dfrac{G(m_1+m_2)}{r_0}}" /></p>
                <Slider label={<MathText tex="k" />} {...SPEED_FACTOR_RANGE} digits={2} inputLabel="輸入 k" value={speedFactor} onChange={(next) => changeLaunch({ speedFactor: next })} />
                <Slider label={<>初速度和連線的夾角 <MathText tex="\theta" /></>} {...ANGLE_RANGE} value={angleDegrees} valueText={`${angleDegrees}°`} onChange={(next) => changeLaunch({ angleDegrees: next })} />
                <table className="gravity-cases">
                  <tbody>
                    {CASE_ROWS.map((row) => {
                      const current = row.kind === run.kind || (row.kind === 'ellipse' && run.kind === 'circle')
                      return (
                        <tr key={row.kind} className={current ? 'is-current' : undefined} aria-current={current ? 'true' : undefined}>
                          <th scope="row">{row.label}</th>
                          <td><MathText tex={row.energy} /></td>
                          <td><MathText tex={row.factor} /></td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
                <p className="gravity-cases-note"><MathText tex="k = 1" /> 而且 <MathText tex="\theta = 90^\circ" /> 時，橢圓成為圓。</p>
              </div>
            )}
            <button className="lab-secondary" onClick={reset}>重設</button>
            <p className="lab-note">把星體 1 的質量慢慢調大，觀察星體 1 的軌道、速率和動能 <MathText tex="K_1" /> 怎麼變化。開啟「進階設定」可以改變初速率和方向：把 <MathText tex="k" /> 從 1 慢慢調到 2 以上，看軌道怎麼從圓變成橢圓、拋物線和雙曲線；在起點暫停時，也可以拖曳速度箭頭尖端的圓點。</p>
          </aside>
          <section className="lab-plots">
            <div className="lab-chart lab-stage-card">
              <ChartHeading title="星體運動" help="stage" onHelp={setHelpTopic} />
              <GravityStage chip={<>{KIND_CHIPS[run.kind]}（<MathText tex={KIND_ENERGY[run.kind]} />）</>} run={run} frame={frame} masses={{ one: massOne, two: massTwo }} lightest={10 ** MASS_RANGE.min} shares={shares} scales={scales} display={display} editable={editable} onLaunchChange={dragLaunch} />
              <TimelineBar position={time} time={time} timeText={elapsedText(time * scales.time, run.duration * scales.time)} length={run.duration} looping={run.periodic} playing={playback.playing} onToggle={playback.toggle} onRewind={playback.rewind} onSeek={seek} />
              <div className="gravity-toolbar">
                <div className="gravity-toolbar-group">
                  <span className="gravity-toolbar-label gravity-label-with-hint">播放速度<InfoHint label="播放速度的說明">畫面上的 1 秒是 <MathText tex={scientificTex(pace * scales.time, 's', 1)} /></InfoHint></span>
                  <div className="gravity-rate" role="group" aria-label="播放速度">
                    <button className="lab-secondary lab-small-button" disabled={rateIndex <= 0} onClick={() => setRate(RATES[rateIndex - 1])} aria-label="放慢">−</button>
                    <b>{rate} 倍</b>
                    <button className="lab-secondary lab-small-button" disabled={rateIndex >= RATES.length - 1} onClick={() => setRate(RATES[rateIndex + 1])} aria-label="加快">＋</button>
                  </div>
                </div>
                <div className="gravity-toolbar-group">
                  <span className="gravity-toolbar-label">向量的顯示</span>
                  <label className="gravity-check"><input type="checkbox" checked={display.velocity} onChange={(event) => setDisplay((current) => ({ ...current, velocity: event.target.checked }))} />速度</label>
                  <label className="gravity-check"><input type="checkbox" checked={display.force} onChange={(event) => setDisplay((current) => ({ ...current, force: event.target.checked }))} />萬有引力</label>
                </div>
              </div>
              <RunSummary run={run} scales={scales} />
            </div>
            <div className="lab-chart-pair">
              <div className="lab-chart">
                <ChartHeading title="E-t 圖" help="energy" onHelp={setHelpTopic} />
                <EnergyTimeChart run={run} shares={shares} scales={scales} time={time} onSeek={seek} />
                <EnergyReadout frame={frame} shares={shares} scales={scales} chart="time" />
              </div>
              <div className="lab-chart">
                <ChartHeading title="E-r 圖" help="potential" onHelp={setHelpTopic} />
                <PotentialChart run={run} frame={frame} shares={shares} scales={scales} />
                <EnergyReadout frame={frame} shares={shares} scales={scales} chart="potential" />
              </div>
            </div>
          </section>
        </div>
      </main>
      {helpTopic && <HelpDialog paragraphs={HELP_CONTENT[helpTopic]} onClose={() => setHelpTopic(null)} />}
    </div>
  )
}

export default GravityLab
