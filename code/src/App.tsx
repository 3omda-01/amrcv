import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { loadYoloModel } from './yolo'
import type { Command, DetectionFrame } from './yolo'
import { getEsp32Url, sendCommand, setEsp32Url, subscribeLinkStatus } from './robotLink'
import type { LinkStatus } from './robotLink'

const paths = {
  logo: 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5m-9 5v10m-5-12V6l9 5v4',
  camera: 'M3 6h13v12H3z M16 10l5-3v10l-5-3',
  cube: 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5m-9 5v10',
  expand: 'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',
  reset: 'M4 11a8 8 0 1 1 2 6M4 5v6h6',
  backward: 'M12 5v14m-6-6 6 6 6-6',
  forwardLeft: 'M7 17 17 7m-9 0h9v9',
  forward: 'M12 19V5m-6 6 6-6 6 6',
  forwardRight: 'M17 17 7 7m9 0H7v9',
  left: 'M19 12H5m6-6-6 6 6 6',
  right: 'M5 12h14m-6-6 6 6-6 6',
  stop: 'M6 6h12v12H6z',
  command: 'm4 6 5 6-5 6m8 0h8',
  activity: 'M2 12h5l3-7 4 14 3-7h5',
  chevron: 'm9 18 6-6-6-6',
  scan: 'M3 8V3h5m8 0h5v5m0 8v5h-5m-8 0H3v-5M3 12h18',
}
type IconName = keyof typeof paths
function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg aria-hidden="true" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

const commands = {
  backward: { label: 'Move backward', short: 'Backward', key: '↓' },
  forwardLeft: { label: 'Forward left', short: 'Fwd left', key: 'Q' },
  forward: { label: 'Move forward', short: 'Forward', key: '↑' },
  forwardRight: { label: 'Forward right', short: 'Fwd right', key: 'E' },
  left: { label: 'Turn left', short: 'Left', key: '←' },
  right: { label: 'Turn right', short: 'Right', key: '→' },
  stop: { label: 'Stop', short: 'Stop', key: 'Space' },
} as const satisfies Record<Command, { label: string; short: string; key: string }>
const commandOrder: Command[] = ['backward', 'forwardLeft', 'forward', 'forwardRight', 'left', 'right', 'stop']
type Source = 'Demo' | 'AI model' | 'Manual' | 'System'
type Event = { id: number; command: Command; source: Source; time: Date }

type V = [number, number, number]
type Face = { points: V[]; fill: string; stroke?: string }
const faces: Face[] = []

function box(x: number, y: number, z: number, w: number, h: number, d: number, colors: string[], bevel = .07) {
  const a = x - w / 2, b = x + w / 2, c = z - d / 2, e = z + d / 2
  const rim: [number, number][] = [[a+bevel,c],[b-bevel,c],[b,c+bevel],[b,e-bevel],[b-bevel,e],[a+bevel,e],[a,e-bevel],[a,c+bevel]]
  const top = rim.map(([px,pz]): V => [px,y+h,pz])
  const bottom = rim.map(([px,pz]): V => [px,y,pz])
  faces.push({ points: top, fill: colors[0] }, { points: [...bottom].reverse(), fill: colors[2] })
  rim.forEach((_, i) => {
    const n = (i+1)%rim.length
    faces.push({ points: [bottom[i], bottom[n], top[n], top[i]], fill: i === 4 ? colors[1] : i === 2 || i === 6 ? colors[2] : colors[3] ?? colors[2] })
  })
}

function cylinder(x: number, y: number, z: number, width: number, r: number, palette: string[], steps = 24) {
  const ring = (side: number) => Array.from({ length: steps }, (_, i): V => [x + side * width / 2, y + Math.cos(i/steps * 2*Math.PI)*r, z + Math.sin(i/steps * 2*Math.PI)*r])
  const a = ring(-1), b = ring(1)
  faces.push({ points: a, fill: palette[0] }, { points: [...b].reverse(), fill: palette[0] })
  a.forEach((_, i) => {
    const n = (i+1)%steps
    faces.push({ points: [b[i], b[n], a[n], a[i]], fill: palette[1 + i % (palette.length-1)] })
  })
}

const driveAxle = -.30
for (const x of [-1.19, 1.19]) {
  const s = Math.sign(x)
  cylinder(x,.52,driveAxle,.37,.52,['#272e2f','#232a2b','#3b4747','#313b3c'])
  cylinder(x+s*.19,.52,driveAxle,.025,.375,['#829093','#4e5e60'])
  cylinder(x+s*.21,.52,driveAxle,.025,.29,['#bfce78','#788943'])
  cylinder(x+s*.23,.52,driveAxle,.026,.15,['#3d4e49','#283431'])
  cylinder(x+s*.25,.52,driveAxle,.026,.075,['#aab9b8','#607574'])
  box(x*.67,.31,driveAxle,.48,.23,.47,['#778889','#526263','#455353'],.055)
}

// Low, exposed electronics deck and a narrow nose that leaves the caster visible.
box(0,.44,-.24,1.94,.13,2.35,['#d7e989','#93a748','#9eae55','#b9cc6b'],.24)
box(0,.43,1.03,.65,.125,1.06,['#d7e989','#93a748','#a2b454'],.095)
box(0,.57,-.69,1.02,.25,.86,['#414f51','#2b3839','#354244'],.09)
for (const x of [-.29,.29]) box(x,.817,-.69,.11,.024,.85,['#7c8b85','#53615e','#53615e'],.015)
box(0,.575,.29,1.18,.085,.86,['#5b927a','#365b4b','#426b59'],.08)
box(0,.657,.29,.50,.095,.39,['#344345','#1f2c2d','#2b3738'],.045)
for (const x of [-.43,.43]) {
  box(x,.657,.25,.11,.055,.47,['#b3c1b8','#687971','#697b73'],.018)
  box(x,.576,-1.18,.10,.055,.10,['#b8c5b8','#657870','#64766d'],.018)
}
box(0,.552,1.04,.86,.11,.23,['#394d45','#253631','#2d413a'],.035)
for (const x of [-.28,0,.28]) box(x,.557,1.16,.105,.061,.025,['#e0ffa0','#e0ffa0','#8fab59'],.01)

const casterPivot = 1.48
box(0,.315,casterPivot,.39,.13,.32,['#afbeb9','#607773','#758984'],.06)
const casterFaceStart = faces.length
box(0,.265,casterPivot-.075,.35,.08,.27,['#94a7a3','#627b78','#718986'],.045)
for (const x of [-.146,.146]) box(x,.151,casterPivot-.11,.065,.168,.19,['#aabdb7','#738c87','#819791'],.028)
cylinder(0,.19,casterPivot-.13,.22,.19,['#394544','#253230','#495754'],20)
cylinder(0,.19,casterPivot-.13,.37,.069,['#becac5','#748884'],16)

function RobotScene({ motion, reset }: { motion: { command: Command; id: number }; reset: number }) {
  const [pose, setPose] = useState({ yaw: -.13, x: 0, z: 0, caster: -.38 })
  const poseRef = useRef(pose)
  useEffect(() => {
    const start = poseRef.current
    const turn = motion.command === 'left' ? Math.PI/2 : motion.command === 'right' ? -Math.PI/2 : motion.command === 'forwardLeft' ? Math.PI/4 : motion.command === 'forwardRight' ? -Math.PI/4 : 0
    const distance = motion.command === 'forward' || motion.command === 'forwardLeft' || motion.command === 'forwardRight' ? .66 : motion.command === 'backward' ? -.66 : 0
    const target = { yaw: start.yaw + turn, x: Math.max(-1.65,Math.min(1.65,start.x+Math.sin(start.yaw)*distance)), z: Math.max(-1.65,Math.min(1.65,start.z+Math.cos(start.yaw)*distance)), caster: Math.sign(turn)*1.36 }
    const from = performance.now()
    let frame = 0
    function tick(now: number) {
      const t = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : Math.min(1,(now-from)/570)
      const f = 1 - (1-t)**3
      poseRef.current = { yaw: start.yaw + (target.yaw-start.yaw)*f, x: start.x + (target.x-start.x)*f, z: start.z + (target.z-start.z)*f, caster: start.caster + (target.caster-start.caster)*f }
      setPose(poseRef.current)
      if (t < 1) frame = requestAnimationFrame(tick)
    }
    if (motion.id > 0 && motion.command !== 'stop') frame = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(frame)
  }, [motion, reset])

  function project([x,y,z]: V) {
    const u = x*.83-z*.56
    const w = x*.56+z*.83
    const depth = w*.91+y*.41
    const scale = 57 * 10.9 / (10.9-depth)
    return [300+u*scale, 164+(w*.41-y*.91)*scale, depth]
  }
  function move([x,y,z]: V): V {
    const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw)
    return [x*c+z*s+pose.x,y,z*c-x*s+pose.z]
  }
  function points(vertices: V[]) {
    return vertices.map((v) => project(v).slice(0,2).join(',')).join(' ')
  }
  const casterCos = Math.cos(pose.caster), casterSin = Math.sin(pose.caster)
  const mesh = faces.map((face, i) => ({ ...face, pts: face.points.map(([x,y,z]) => {
    if (i < casterFaceStart) return project(move([x,y,z]))
    const offset = z - casterPivot
    return project(move([x*casterCos+offset*casterSin, y, casterPivot+offset*casterCos-x*casterSin]))
  }) })).filter(({pts}) => {
    const [a,b,c] = pts
    return (b[0]-a[0])*(c[1]-a[1]) - (b[1]-a[1])*(c[0]-a[0]) > 0
  }).sort((a,b) => a.pts.reduce((sum,v) => sum+v[2],0)/a.pts.length-b.pts.reduce((sum,v) => sum+v[2],0)/b.pts.length)
  const grid = Array.from({length: 27}, (_, i) => (i-13)*.67)
  const shadow = project([pose.x,0,pose.z])
  return <svg aria-label="3D rover with two side drive wheels and one front swivel caster" role="img" className="absolute inset-0 h-full w-full" viewBox="0 0 600 296" preserveAspectRatio="xMidYMid slice">
    <defs>
      <radialGradient id="scene-bg"><stop stopColor="#2a3634" /><stop offset="1" stopColor="#111817" /></radialGradient>
      <radialGradient id="scene-shadow"><stop stopColor="#030606" stopOpacity=".95" /><stop offset="1" stopColor="#030606" stopOpacity="0" /></radialGradient>
      <linearGradient id="grid-fade" x2="0" x1="0" y2="1"><stop stopColor="#fff" stopOpacity="0" /><stop offset=".42" stopColor="#fff" stopOpacity=".5" /><stop offset="1" stopColor="#fff" /></linearGradient>
      <mask id="grid-mask"><rect width="600" height="296" fill="url(#grid-fade)" /></mask>
    </defs>
    <rect width="600" height="296" fill="url(#scene-bg)" />
    <g fill="none" stroke="#52645c" strokeWidth=".65" mask="url(#grid-mask)">
      {grid.filter((p) => p <= 5).map((p) => <g key={p}><polyline points={points([[p,0,-11],[p,0,5]])} /><polyline points={points([[-11,0,p],[5,0,p]])} /></g>)}
    </g>
    <ellipse cx={shadow[0]} cy={shadow[1]+14} rx="118" ry="55" fill="url(#scene-shadow)" />
    <polygon points={points([[-1.43,0,-1.63],[1.43,0,-1.63],[1.43,0,1.63],[-1.43,0,1.63]].map((v) => move(v as V)))} fill="#def894" fillOpacity=".04" stroke="#a1b572" strokeOpacity=".55" strokeDasharray="4 5" />
    <polygon points={points([[-.15,.025,1.78],[.15,.025,1.78],[.15,.025,2.11],[.32,.025,2.11],[0,.025,2.46],[-.32,.025,2.11],[-.15,.025,2.11]].map((v) => move(v as V)))} fill="#dafa80" />
    {mesh.map(({pts,fill,stroke}, i) => <polygon key={i} points={pts.map(([x,y])=>`${x},${y}`).join(' ')} fill={fill} stroke={stroke ?? fill} strokeWidth=".65" strokeLinejoin="round" />)}
  </svg>
}

const panel = 'min-w-0 overflow-hidden rounded-2xl border border-line bg-white shadow-[0_2px_4px_#1b271207]'
const iconButton = 'grid h-10 w-10 shrink-0 place-items-center rounded-lg border border-line text-muted transition-colors hover:bg-raised'
const badge = 'inline-flex items-center gap-2 rounded-md px-3 py-2 font-mono text-xs font-medium'
const keycap = 'inline-flex h-6 min-w-6 items-center justify-center rounded border border-line bg-raised px-1 font-mono text-xs text-ink'
function PanelHeader({ icon, title, description, children }: { icon: IconName; title: string; description: string; children?: ReactNode }) {
  return <div className="flex min-h-20 items-center justify-between gap-3 px-5 py-4">
    <div className="flex min-w-0 items-center gap-3">
      <div className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-raised text-ink"><Icon name={icon} /></div>
      <div><h2 className="text-base font-medium leading-tight">{title}</h2><p className="mt-1 text-sm leading-tight text-muted">{description}</p></div>
    </div>
    {children}
  </div>
}

const annotationColors: Record<Command, string> = {
  backward: '#c69bf2',
  forwardLeft: '#9fd9a0',
  forward: '#dbfa72',
  forwardRight: '#f3d37b',
  left: '#79bdf2',
  right: '#ffae70',
  stop: '#ff6b5b',
}
function AnnotationOverlay({ frame }: { frame: DetectionFrame }) {
  if (!frame.width || !frame.height || !frame.predictions.length) return null
  const stroke = Math.max(2, frame.width / 420)
  const fontSize = Math.max(14, Math.round(frame.width / 45))
  return <svg aria-hidden="true" className="pointer-events-none absolute inset-0 h-full w-full" viewBox={`0 0 ${frame.width} ${frame.height}`} preserveAspectRatio="xMidYMid slice">
    {frame.predictions.map(({ command, label, score, bbox }, i) => {
      const [x1, y1, x2, y2] = bbox
      const color = annotationColors[command]
      const text = `${label.toUpperCase()} ${Math.round(score * 100)}%`
      const padding = stroke
      const labelWidth = text.length * fontSize * .62 + padding * 2
      const labelHeight = fontSize + padding * 1.4
      const labelY = y1 - labelHeight >= 0 ? y1 - labelHeight : y1
      return <g key={i}>
        <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill={`${color}1f`} stroke={color} strokeWidth={stroke} />
        <rect x={x1} y={labelY} width={labelWidth} height={labelHeight} fill={color} />
        <text x={x1 + padding} y={labelY + fontSize} fill="#101710" fontSize={fontSize} fontFamily="monospace" fontWeight="700">{text}</text>
      </g>
    })}
  </svg>
}

export default function App() {
  const [events, setEvents] = useState<Event[]>(() => {
    const now = Date.now()
    return [
      { id: 0, command: 'forward', source: 'Demo', time: new Date(now) },
      { id: -1, command: 'right', source: 'Demo', time: new Date(now - 4000) },
      { id: -2, command: 'stop', source: 'Demo', time: new Date(now - 8000) },
    ]
  })
  const [motion, setMotion] = useState<{ command: Command; id: number }>({ command: 'forward', id: 0 })
  const [mode, setMode] = useState<'demo' | 'webcam'>('demo')
  const [modelState, setModelState] = useState<'idle' | 'loading' | 'active' | 'failed'>('idle')
  const [auto, setAuto] = useState(true)
  const [asking, setAsking] = useState(false)
  const [message, setMessage] = useState('')
  const [reading, setReading] = useState('')
  const [detections, setDetections] = useState<DetectionFrame | null>(null)
  const [reset, setReset] = useState(0)
  const [imgError, setImgError] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [linkStatus, setLinkStatus] = useState<LinkStatus>('idle')
  const [espUrl, setEspUrl] = useState(getEsp32Url)
  const [editingUrl, setEditingUrl] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const cameraDialog = useRef<HTMLDialogElement>(null)
  const stream = useRef<MediaStream | null>(null)
  const mounted = useRef(true)
  const current = useRef<Command>('forward')
  const currentSource = useRef<Source>('Demo')
  const seq = useRef(0)
  const initial = events[0]

  function issue(command: Command, source: Source) {
    const id = ++seq.current
    current.current = command
    currentSource.current = source
    sendCommand(command)
    setMotion({ command, id })
    setEvents((previous) => [{ id, command, source, time: new Date() }, ...previous].slice(0, 12))
  }
  function manual(command: Command) {
    setAuto(false)
    issue(command, 'Manual')
  }
  function commitUrl() {
    const trimmed = espUrl.trim()
    const normalized = (/^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`).replace(/\/+$/, '')
    setEspUrl(normalized)
    setEsp32Url(normalized)
    setEditingUrl(false)
  }

  useEffect(() => {
    mounted.current = true
    const unsubscribe = subscribeLinkStatus(setLinkStatus)
    const stopOnLeave = () => sendCommand('stop', true)
    window.addEventListener('pagehide', stopOnLeave)
    return () => {
      unsubscribe()
      window.removeEventListener('pagehide', stopOnLeave)
      sendCommand('stop', true)
      mounted.current = false
      stream.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if (event.repeat || event.metaKey || event.altKey || event.ctrlKey || event.shiftKey || expanded || (event.target instanceof HTMLElement && event.target.closest('button, input, textarea, select, a, [contenteditable]'))) return
      const command = ({ ArrowDown: 'backward', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'forward', q: 'forwardLeft', e: 'forwardRight', ' ': 'stop' } as Record<string,Command>)[event.key]
      if (command) { event.preventDefault(); manual(command) }
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [expanded])

  useEffect(() => {
    if (mode !== 'webcam') return
    let enabled = true
    let timer: ReturnType<typeof setTimeout>
    const camera = video.current
    if (camera) camera.srcObject = stream.current
    loadYoloModel().then((model) => {
      if (!enabled) return
      setModelState('active')
      let suggestion: Command | undefined
      let confirmations = 0
      async function scan() {
        try {
          if (camera && camera.readyState >= 2) {
            const frame = await model.detect(camera, 5, .5)
            if (!enabled) return
            setDetections(frame)
            const target = frame.predictions[0]
            // Trust the YOLO class directly; no detection stops the rover.
            const next: Command = target ? target.command : 'stop'
            setReading(target ? `YOLO · ${target.label} · ${Math.round(target.score*100)}%` : 'No command detected · stopping')
            if (next !== suggestion) { suggestion = next; confirmations = 1 } else { confirmations++ }
            if (auto && confirmations >= 2 && (next !== current.current || currentSource.current !== 'AI model')) issue(next, 'AI model')
          }
          if (enabled) timer = setTimeout(scan, 650)
        } catch {
          if (enabled) {
            setModelState('failed')
            setReading('')
            setDetections(null)
            setMessage('YOLO detection paused. Switch the webcam off and on to retry.')
            if (auto && current.current !== 'stop') issue('stop', 'System')
          }
        }
      }
      void scan()
    }).catch(() => {
      if (!enabled) return
      setModelState('failed')
      setDetections(null)
      setMessage('The YOLO model could not load. Manual controls are still available.')
    })
    return () => { enabled = false; clearTimeout(timer) }
  }, [mode, auto, expanded])

  useEffect(() => {
    if (expanded) cameraDialog.current?.showModal()
    else cameraDialog.current?.close()
  }, [expanded])

  async function toggleCamera() {
    setMessage('')
    if (mode === 'webcam') {
      stream.current?.getTracks().forEach((track) => track.stop())
      stream.current = null
      setMode('demo')
      setModelState('idle')
      setReading('')
      setDetections(null)
      if (auto) issue('forward', 'Demo')
      return
    }
    if (!navigator.mediaDevices?.getUserMedia) { setMessage('Webcam access is not available in this preview.'); return }
    setAsking(true)
    try {
      const media = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false })
      if (!mounted.current) { media.getTracks().forEach((track) => track.stop()); return }
      stream.current = media
      setAuto(true)
      setModelState('loading')
      setMode('webcam')
      issue('stop', 'System')
    } catch {
      if (mounted.current) setMessage('Camera unavailable. Check browser permissions or continue with the sample feed.')
    } finally {
      if (mounted.current) setAsking(false)
    }
  }

  function cameraView(modal = false) {
    return <div className={`relative isolate overflow-hidden bg-[#17201e] ${modal ? 'aspect-video w-full' : 'min-h-64 flex-1 xl:min-h-80'}`}>
      {mode === 'webcam' ? <video ref={video} autoPlay muted playsInline className="absolute h-full w-full object-cover" /> : imgError ?
        <div className="absolute inset-0 grid place-content-center text-sm text-white">Sample image unavailable</div> :
        <img src={`${import.meta.env.BASE_URL}warehouse.jpg`} alt="Sample camera view looking down a warehouse aisle" className="absolute inset-0 h-full w-full object-cover object-center" onError={() => setImgError(true)} />}
      <div className="pointer-events-none absolute inset-0 bg-linear-to-b from-[#060c0a70] via-transparent to-[#050907d0]" />
      {mode === 'webcam' && detections && <AnnotationOverlay frame={detections} />}
      <div className="absolute left-4 top-4 flex items-center gap-2 rounded-md bg-[#101715e8] px-3 py-2 font-mono text-xs font-medium text-white">
        <span className={`size-2 rounded-full ${mode === 'webcam' ? 'bg-acid' : 'bg-alert'}`} />{mode === 'demo' ? 'Sample feed' : 'Live feed'}
      </div>
      <div aria-hidden="true" className="pointer-events-none absolute left-1/2 top-1/2 size-22 -translate-x-1/2 -translate-y-1/2 text-white/70">
        <i className="absolute left-0 top-0 size-4 border-l border-t" /><i className="absolute right-0 top-0 size-4 border-r border-t" /><i className="absolute bottom-0 left-0 size-4 border-b border-l" /><i className="absolute bottom-0 right-0 size-4 border-b border-r" />
        <i className="absolute left-1/2 top-1/2 h-px w-3 -translate-x-1/2 bg-current" /><i className="absolute left-1/2 top-1/2 h-3 w-px -translate-y-1/2 bg-current" />
      </div>
      <div className="absolute inset-x-4 bottom-3 flex items-center justify-between gap-3 font-mono text-xs font-medium text-white">
        <span>Cam 01</span>{!modal && <button type="button" className="grid size-11 place-items-center rounded-lg bg-[#101715de] hover:bg-white/10" aria-label="Expand camera view" onClick={() => setExpanded(true)}><Icon name="expand" size={18} /></button>}
      </div>
    </div>
  }

  const aiLabel = mode === 'demo' ? 'Demo mode' : modelState === 'loading' ? 'YOLO loading' : modelState === 'active' ? 'YOLO online' : 'YOLO offline'
  return (
    <div className="min-h-screen">
      <header className="border-b border-line bg-white">
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-4 sm:px-8 lg:px-12">
          <div className="flex items-center gap-3">
            <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-ink text-white/90"><Icon name="logo" size={18} /></span>
            <span className="text-[18px] font-semibold">Rover<span className="text-muted">Lab</span></span>
            <span className="ml-2 hidden border-l border-line pl-5 text-sm font-medium text-subtle sm:inline">Control Station</span>
          </div>
          <div className="flex flex-wrap items-center justify-end gap-2">
            <div className={`${badge} shrink-0 border border-line bg-raised text-ink`} role="status"><span className={`size-2 rounded-full ${modelState === 'failed' ? 'bg-alert' : 'bg-signal'}`} />{aiLabel}</div>
            <div className={`${badge} shrink-0 border border-line bg-raised text-ink`} role="status" title={`ESP32 at ${espUrl}`}><span className={`size-2 rounded-full ${linkStatus === 'online' ? 'bg-signal' : linkStatus === 'offline' ? 'bg-alert' : 'bg-subtle'}`} />ESP32 {linkStatus}</div>
            {editingUrl ? (
              <form className="flex items-center gap-1" onSubmit={(event) => { event.preventDefault(); commitUrl() }}>
                <input type="url" value={espUrl} onChange={(event) => setEspUrl(event.target.value)} aria-label="ESP32 address" placeholder="http://192.168.1.50" autoFocus className="h-9 w-44 rounded-lg border border-line bg-white px-2 font-mono text-xs text-ink" />
                <button type="submit" className="h-9 rounded-lg border border-line px-2 text-xs font-medium text-ink hover:bg-raised">Save</button>
              </form>
            ) : (
              <button type="button" onClick={() => setEditingUrl(true)} className="h-9 shrink-0 rounded-lg border border-line px-2 font-mono text-xs text-muted hover:bg-raised" title="Change ESP32 address">{espUrl.replace(/^https?:\/\//, '')}</button>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1440px] px-4 pb-8 pt-8 sm:px-8 lg:px-12 lg:pt-12">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4 lg:mb-8">
          <div>
            <p className="mb-2 flex items-center gap-2 font-mono text-xs font-medium text-muted"><Icon name="scan" size={18} /> Vision control / 01</p>
            <h1 className="text-[clamp(2rem,5vw,3rem)] font-medium leading-[1.1] tracking-[-.02em]">Vision-guided rover control</h1>
            <p className="mt-3 text-sm font-medium text-muted sm:text-base">Monitor camera input, inspect AI commands, and steer a simulated rover</p>
          </div>
          <div className="flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 font-mono text-xs font-medium text-muted"><Icon name="cube" size={18} /> Sim + ESP32</div>
        </div>

        <div className="grid gap-4 lg:grid-cols-2 lg:gap-6">
          <section className={`${panel} flex flex-col`}>
            <PanelHeader icon="camera" title="Camera feed" description={mode === 'demo' ? 'Warehouse sample footage' : 'Local webcam input'}>
              <button type="button" onClick={toggleCamera} disabled={asking} className="min-h-10 shrink-0 rounded-lg border border-line px-3 text-sm font-medium text-ink transition-colors hover:bg-raised disabled:cursor-wait">{asking ? 'Connecting…' : mode === 'demo' ? 'Use webcam' : 'End webcam'}</button>
            </PanelHeader>
            {!expanded ? cameraView() : <div className="grid min-h-64 flex-1 place-content-center bg-[#17201e] text-sm text-white xl:min-h-80">Camera open in expanded view</div>}
            <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-5 py-3">
              <span className="flex items-center gap-2 text-sm font-medium text-muted"><span className={`size-2.5 rounded-full ${modelState === 'failed' ? 'bg-alert' : 'bg-signal'}`} />{mode === 'demo' ? 'Sample input' : modelState === 'active' ? 'YOLO26 detection' : aiLabel}</span>
              <span className="text-sm text-subtle">{mode === 'demo' ? 'No webcam access needed' : reading || 'On-device processing'}</span>
            </div>
            {message && <p role="status" className="border-t border-line px-4 py-2 text-sm text-alert">{message}</p>}
          </section>

          <section className={`${panel} flex flex-col`}>
            <PanelHeader icon="cube" title="Robot simulation" description="Interactive 3D rover">
              <button type="button" className={iconButton} onClick={() => { setAuto(false); issue('stop', 'Manual'); setReset((n) => n+1) }} aria-label="Reset robot position" title="Reset robot position"><Icon name="reset" size={18} /></button>
            </PanelHeader>
            <div className="relative isolate min-h-64 flex-1 overflow-hidden bg-[#16201e] xl:min-h-80">
              <RobotScene key={reset} motion={motion} reset={reset} />
              <div className="absolute left-4 top-4 flex items-center gap-2 rounded-md border border-white/15 bg-[#18221f] px-3 py-2 font-mono text-xs text-white/90"><span className="size-2 rounded-full bg-acid" /> Rover 01</div>
              <div className="absolute bottom-4 left-4 font-mono text-xs text-white/80">Perspective view</div>
              <svg aria-hidden="true" className="absolute bottom-3 right-4" width="48" height="47" viewBox="0 0 48 47" fill="none"><path d="M22 29V9" stroke="#a9cd91"/><path d="M22 29l17 9" stroke="#ed9c83"/><path d="M22 29l-15 9" stroke="#84b6e2"/><circle cx="22" cy="29" r="2" fill="#f3f7ee"/><text x="19" y="8" fill="#cde7b9" fontSize="12">Y</text><text x="39" y="44" fill="#ffbfa7" fontSize="12">X</text><text x="0" y="46" fill="#a3d5fa" fontSize="12">Z</text></svg>
            </div>
            <div className="flex min-h-12 flex-wrap items-center justify-between gap-2 px-5 py-3">
              <span className="flex items-center gap-2 text-sm font-medium text-muted"><span className="size-2.5 rounded-full bg-signal" />Simulator ready</span>
              <span className="text-sm text-subtle">Virtual rover</span>
            </div>
          </section>

          <section className={panel}>
            <PanelHeader icon="command" title="Command center" description="Direction and manual overrides">
              <button type="button" role="switch" aria-checked={auto} aria-label="Auto mode" onClick={() => { setAuto(!auto); if (!auto && mode === 'demo') issue('forward', 'Demo'); if (auto && current.current !== 'stop') issue('stop', 'Manual') }} className="flex min-h-10 items-center gap-2 rounded-lg px-2 text-sm font-medium text-ink transition-colors hover:bg-raised">
                Auto <span className={`relative h-5 w-9 rounded-full ${auto ? 'bg-acid/60' : 'bg-line'}`}><span className={`absolute top-0.5 size-4 rounded-full bg-ink transition-transform ${auto ? 'left-0.5 translate-x-4' : 'left-0.5'}`} /></span>
              </button>
            </PanelHeader>
            <div className="px-4 pb-5 sm:px-5">
              <div className="flex min-h-20 flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-raised px-3 py-3 sm:px-4" aria-live="polite">
                <div className="flex items-center gap-3"><div className="grid size-11 shrink-0 place-items-center rounded-lg bg-acid text-ink"><Icon name={initial.command} size={18} /></div><div><div className="font-mono text-xs font-medium text-muted">Current command</div><div className="text-lg font-medium leading-tight">{commands[initial.command].label}</div></div></div>
                <span className={`${badge} border border-line bg-surface text-muted`}>{initial.source}</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {commandOrder.map((command) => <button key={command} type="button" onClick={() => manual(command)} aria-pressed={initial.command === command} aria-keyshortcuts={commands[command].key} className={`flex min-h-12 items-center justify-center gap-2 rounded-lg border px-2 text-sm font-medium ${command === initial.command ? 'border-signal/30 bg-raised text-ink' : 'border-line text-ink transition-colors hover:bg-raised'}`}>
                  <Icon name={command} size={18} />{commands[command].short}
                </button>)}
              </div>
              <p className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted">
                <span>Keyboard</span>
                <span className="inline-flex items-center gap-1"><kbd className={keycap}>↓</kbd> back</span>
                <span className="inline-flex items-center gap-1"><kbd className={keycap}>Q</kbd> fwd left</span>
                <span className="inline-flex items-center gap-1"><kbd className={keycap}>↑</kbd> fwd</span>
                <span className="inline-flex items-center gap-1"><kbd className={keycap}>E</kbd> fwd right</span>
                <span className="inline-flex items-center gap-1"><kbd className={keycap}>←</kbd> left</span>
                <span className="inline-flex items-center gap-1"><kbd className={keycap}>→</kbd> right</span>
                <span className="inline-flex items-center gap-1"><kbd className={`${keycap} w-12`}>Space</kbd> stop</span>
              </p>
            </div>
          </section>

          <section className={panel}>
            <PanelHeader icon="activity" title="Activity log" description="Recent navigation commands">
              <span className="font-mono text-xs tabular-nums text-subtle">{events.length} commands</span>
            </PanelHeader>
            <div className="mx-5 mb-5 overflow-hidden rounded-lg border border-line sm:mx-5">
              <div className="grid grid-cols-[1.5fr_1fr_auto] gap-2 border-b border-line bg-paper px-3 py-2 text-sm font-medium text-muted"><span>Command</span><span>Source</span><span>Time</span></div>
              <ol className="max-h-36 min-h-24 overflow-y-auto" aria-label="Command history">
                {events.map((item) => <li key={item.id} className="grid min-h-10 grid-cols-[1.5fr_1fr_auto] items-center gap-2 border-b border-line px-3 py-2 text-sm last:border-0">
                  <span className="flex items-center gap-2 font-medium"><span className="hidden size-8 shrink-0 place-items-center rounded-md bg-raised text-muted min-[390px]:grid"><Icon name={item.command} size={18} /></span>{commands[item.command].label}</span>
                  <span className="text-muted">{item.source}</span><time dateTime={item.time.toISOString()} className="font-mono text-sm tabular-nums text-subtle">{item.time.toLocaleTimeString([], { hour12: false })}</time>
                </li>)}
              </ol>
            </div>
          </section>
        </div>
        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-4 text-sm text-muted">
          <span>AMRCV <span aria-hidden="true">/</span> Vision Control Station</span><span>Session data stays in this browser tab</span>
        </footer>
      </main>
      <dialog ref={cameraDialog} onClose={() => setExpanded(false)} className="fixed inset-0 m-auto w-[min(94vw,1050px)] max-w-none overflow-hidden rounded-2xl bg-white backdrop:bg-[#101713bd]" aria-label="Expanded camera view">
        <div className="flex items-center justify-between gap-3 p-4 pl-5"><h2 className="font-medium">Camera feed</h2><button type="button" className="min-h-10 rounded-lg border border-line px-4 text-sm font-medium transition-colors hover:bg-raised" onClick={() => setExpanded(false)}>Close</button></div>
        {expanded && cameraView(true)}
      </dialog>
    </div>
  )
}
