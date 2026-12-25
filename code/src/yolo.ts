import * as ort from 'onnxruntime-web'

export type Command = 'backward' | 'forwardLeft' | 'forward' | 'forwardRight' | 'left' | 'right' | 'stop'
export type Prediction = {
  command: Command
  label: string
  score: number
  bbox: [number, number, number, number]
}
export type DetectionFrame = {
  width: number
  height: number
  predictions: Prediction[]
}
export type YoloModel = {
  detect: (source: HTMLVideoElement | HTMLImageElement, max?: number, confidence?: number) => Promise<DetectionFrame>
}

// weights.pt was trained with 7 classes, in this order:
// 0 = backward, 1 = forward-right, 2 = forward-left, 5 = forward.
// Classes 3, 4 and 6 ("start") are not rover gestures and map to stop.
const classNames = ['backward', 'forwardRight', 'forwardLeft', 'stop', 'stop', 'forward', 'stop'] as const
const classCommands: Command[] = ['backward', 'forwardRight', 'forwardLeft', 'stop', 'stop', 'forward', 'stop']
const size = 640
const pixel = new Float32Array(size * size * 3)
let canvas: HTMLCanvasElement | undefined
let context: CanvasRenderingContext2D | null | undefined
let modelPromise: Promise<YoloModel> | undefined

function frame(source: HTMLVideoElement | HTMLImageElement) {
  const width = 'videoWidth' in source ? source.videoWidth : source.naturalWidth
  const height = 'videoHeight' in source ? source.videoHeight : source.naturalHeight
  if (!width || !height) return undefined

  canvas ??= document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  context ??= canvas.getContext('2d', { willReadFrequently: true })
  if (!context) return undefined

  const scale = Math.min(size / width, size / height)
  const drawWidth = Math.round(width * scale)
  const drawHeight = Math.round(height * scale)
  const offsetX = Math.floor((size - drawWidth) / 2)
  const offsetY = Math.floor((size - drawHeight) / 2)
  context.fillStyle = 'rgb(114,114,114)'
  context.fillRect(0, 0, size, size)
  context.drawImage(source, offsetX, offsetY, drawWidth, drawHeight)

  const rgba = context.getImageData(0, 0, size, size).data
  const plane = size * size
  for (let i = 0, j = 0; i < plane; i++, j += 4) {
    pixel[i] = rgba[j] / 255
    pixel[plane + i] = rgba[j + 1] / 255
    pixel[2 * plane + i] = rgba[j + 2] / 255
  }
  return { width, height, scale, offsetX, offsetY }
}

export function loadYoloModel(): Promise<YoloModel> {
  modelPromise ??= (async () => {
    ort.env.logLevel = 'error'
    ort.env.wasm.numThreads = 1
    // Supply the binary directly so Vite does not rewrite ORT's dynamic import of the .mjs runtime.
    const wasm = await fetch(`${import.meta.env.BASE_URL}ort/ort-wasm-simd-threaded.jsep.wasm`)
    if (!wasm.ok) throw new Error(`Could not load YOLO runtime (${wasm.status})`)
    ort.env.wasm.wasmBinary = await wasm.arrayBuffer()
    const session = await ort.InferenceSession.create(`${import.meta.env.BASE_URL}models/weights.onnx`, {
      executionProviders: ['wasm'],
      graphOptimizationLevel: 'all',
    })
    const inputName = session.inputNames[0]

    return {
      detect: async (source: HTMLVideoElement | HTMLImageElement, max = 12, confidence = .5) => {
        const layout = frame(source)
        if (!layout) return { width: 0, height: 0, predictions: [] }
        const output = await session.run({ [inputName]: new ort.Tensor('float32', pixel, [1, 3, size, size]) })
        const data = Object.values(output)[0].data as Float32Array
        const found: Prediction[] = []
        for (let i = 0; i + 5 < data.length; i += 6) {
          const score = data[i + 4]
          if (score < confidence) continue
          const index = Math.round(data[i + 5])
          if (index < 0 || index >= classNames.length) continue
          const x1 = Math.max(0, Math.min(layout.width, (data[i] - layout.offsetX) / layout.scale))
          const y1 = Math.max(0, Math.min(layout.height, (data[i + 1] - layout.offsetY) / layout.scale))
          const x2 = Math.max(x1, Math.min(layout.width, (data[i + 2] - layout.offsetX) / layout.scale))
          const y2 = Math.max(y1, Math.min(layout.height, (data[i + 3] - layout.offsetY) / layout.scale))
          found.push({ command: classCommands[index], label: classNames[index], score, bbox: [x1, y1, x2, y2] })
        }
        return { width: layout.width, height: layout.height, predictions: found.sort((a, b) => b.score - a.score).slice(0, max) }
      },
    }
  })().catch((error) => {
    modelPromise = undefined
    throw error
  })
  return modelPromise
}
