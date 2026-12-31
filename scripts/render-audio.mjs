// Deterministic, original instrumental score for Doce.
// Run with: node scripts/render-audio.mjs
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const output = resolve(here, '../public/audio')
mkdirSync(output, { recursive: true })

const SR = 32_000
const TAU = Math.PI * 2
let randomState = 0x6d2b79f5
const random = () => {
  randomState = (randomState + 0x6d2b79f5) | 0
  let value = Math.imul(randomState ^ (randomState >>> 15), 1 | randomState)
  value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
  return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
}

const midi = (note) => 440 * 2 ** ((note - 69) / 12)
const clamp = (value, min, max) => Math.min(max, Math.max(min, value))

function makeStereo(seconds) {
  const length = Math.ceil(seconds * SR)
  return { left: new Float32Array(length), right: new Float32Array(length), length }
}

function addSample(target, index, sample, pan = 0, wrap = true) {
  if (!wrap && (index < 0 || index >= target.length)) return
  const wrapped = wrap ? ((index % target.length) + target.length) % target.length : index
  const angle = (clamp(pan, -1, 1) + 1) * Math.PI * 0.25
  target.left[wrapped] += sample * Math.cos(angle)
  target.right[wrapped] += sample * Math.sin(angle)
}

const pluckCache = new Map()

function pluckedString(note, seconds = 2.8) {
  const cacheKey = `${note}:${seconds}`
  if (pluckCache.has(cacheKey)) return pluckCache.get(cacheKey)
  const frequency = midi(note)
  const total = Math.floor(seconds * SR)
  const delayLength = Math.max(2, Math.round(SR / frequency))
  const delay = new Float32Array(delayLength)
  let noiseState = 0
  for (let i = 0; i < delayLength; i += 1) {
    const noise = random() * 2 - 1
    noiseState = noiseState * 0.66 + noise * 0.34
    delay[i] = noiseState
  }

  const result = new Float32Array(total)
  let pointer = 0
  let previous = 0
  for (let i = 0; i < total; i += 1) {
    const next = (pointer + 1) % delayLength
    const raw = delay[pointer]
    const averaged = (raw + delay[next] + previous) / 3
    delay[pointer] = averaged * 0.9972
    previous = raw
    pointer = next
    const attack = 1 - Math.exp(-i / 34)
    const body =
      Math.sin((i / SR) * TAU * frequency) * 0.24 +
      Math.sin((i / SR) * TAU * frequency * 2) * 0.07
    result[i] = Math.tanh((raw * 0.9 + body) * attack) * Math.exp(-i / SR / 1.75)
  }
  pluckCache.set(cacheKey, result)
  return result
}

function addPluck(target, startSeconds, note, amplitude, pan, wrap = true) {
  const samples = pluckedString(note)
  const start = Math.floor(startSeconds * SR)
  for (let i = 0; i < samples.length; i += 1) {
    addSample(target, start + i, samples[i] * amplitude, pan, wrap)
  }
}

function addFeltPiano(target, startSeconds, note, amplitude, pan = 0, wrap = true, length = 3.8) {
  const frequency = midi(note)
  const start = Math.floor(startSeconds * SR)
  const total = Math.floor(length * SR)
  const partials = [
    [1, 1, 1.4],
    [2, 0.34, 2.1],
    [3, 0.15, 2.8],
    [4, 0.07, 3.6],
    [5, 0.035, 4.5],
  ]
  for (let i = 0; i < total; i += 1) {
    const t = i / SR
    const envelope = (1 - Math.exp(-t * 115)) * Math.exp(-t * 1.15)
    let sample = 0
    for (const [ratio, gain, decay] of partials) {
      sample +=
        Math.sin(t * TAU * frequency * ratio * (1 + ratio * 0.00035)) *
        gain *
        Math.exp(-t * decay)
    }
    const hammer = (random() * 2 - 1) * Math.exp(-t * 180) * 0.18
    addSample(target, start + i, (sample + hammer) * envelope * amplitude, pan, wrap)
  }
}

function addPad(target, startSeconds, notes, seconds, amplitude, wrap = true) {
  const start = Math.floor(startSeconds * SR)
  const total = Math.floor(seconds * SR)
  for (const [voice, note] of notes.entries()) {
    const frequency = midi(note)
    for (let i = 0; i < total; i += 1) {
      const t = i / SR
      const edge = Math.min(1, t / 0.9, (seconds - t) / 1.25)
      const envelope = Math.sin(clamp(edge, 0, 1) * Math.PI * 0.5) ** 2
      const vibrato = Math.sin(t * 0.43 + voice) * 0.0015
      const sample =
        (Math.sin(t * TAU * frequency * (1 + vibrato)) * 0.7 +
          Math.sin(t * TAU * frequency * 2.001) * 0.14 +
          Math.sin(t * TAU * frequency * 0.5) * 0.18) *
        envelope *
        amplitude
      addSample(target, start + i, sample, (voice - 1.5) * 0.27, wrap)
    }
  }
}

function circularSpace(target, gains = [0.21, 0.14, 0.1, 0.065]) {
  const left = new Float32Array(target.length)
  const right = new Float32Array(target.length)
  const delays = [0.109, 0.173, 0.263, 0.347]
  for (let i = 0; i < target.length; i += 1) {
    let wetL = 0
    let wetR = 0
    for (let tap = 0; tap < delays.length; tap += 1) {
      const offset = Math.round(delays[tap] * SR)
      const index = (i - offset + target.length) % target.length
      wetL += target.right[index] * gains[tap]
      wetR += target.left[((i - offset * 1.07 + target.length) % target.length) | 0] * gains[tap]
    }
    left[i] = target.left[i] + wetL
    right[i] = target.right[i] + wetR
  }
  target.left = left
  target.right = right
}

function master(target, peak = 0.82) {
  let maximum = 0
  let energy = 0
  for (let i = 0; i < target.length; i += 1) {
    maximum = Math.max(maximum, Math.abs(target.left[i]), Math.abs(target.right[i]))
    energy += target.left[i] ** 2 + target.right[i] ** 2
  }
  const scale = maximum > 0 ? peak / maximum : 1
  const rms = Math.sqrt(energy / (target.length * 2)) * scale
  const makeUp = rms > 0 ? clamp(0.115 / rms, 0.75, 1.8) : 1
  const finalScale = scale * makeUp
  for (let i = 0; i < target.length; i += 1) {
    target.left[i] = clamp(target.left[i] * finalScale, -0.97, 0.97)
    target.right[i] = clamp(target.right[i] * finalScale, -0.97, 0.97)
  }
}

function writeWav(path, target) {
  const dataLength = target.length * 4
  const buffer = Buffer.alloc(44 + dataLength)
  buffer.write('RIFF', 0)
  buffer.writeUInt32LE(36 + dataLength, 4)
  buffer.write('WAVEfmt ', 8)
  buffer.writeUInt32LE(16, 16)
  buffer.writeUInt16LE(1, 20)
  buffer.writeUInt16LE(2, 22)
  buffer.writeUInt32LE(SR, 24)
  buffer.writeUInt32LE(SR * 4, 28)
  buffer.writeUInt16LE(4, 32)
  buffer.writeUInt16LE(16, 34)
  buffer.write('data', 36)
  buffer.writeUInt32LE(dataLength, 40)
  for (let i = 0, offset = 44; i < target.length; i += 1, offset += 4) {
    buffer.writeInt16LE(Math.round(clamp(target.left[i], -1, 1) * 32767), offset)
    buffer.writeInt16LE(Math.round(clamp(target.right[i], -1, 1) * 32767), offset + 2)
  }
  writeFileSync(path, buffer)
}

// NOCHE: 75 BPM, 6/8, 40 bars, seamless at 96 seconds.
const barSeconds = 2.4
const chords = [
  { root: 50, notes: [50, 57, 62, 66, 69, 66] },
  { root: 47, notes: [47, 54, 59, 62, 66, 62] },
  { root: 43, notes: [43, 50, 55, 59, 62, 59] },
  { root: 45, notes: [45, 52, 57, 61, 64, 61] },
  { root: 42, notes: [42, 49, 54, 57, 61, 57] },
  { root: 47, notes: [47, 54, 59, 62, 66, 62] },
  { root: 40, notes: [40, 47, 52, 55, 59, 55] },
  { root: 45, notes: [45, 52, 57, 62, 64, 57] },
]
const melody = [
  [[0, 74], [3, 73], [4, 69]],
  [[0, 71], [2, 74], [4, 78]],
  [[0, 74], [3, 71], [5, 69]],
  [[0, 69], [2, 73], [4, 76]],
  [[0, 73], [3, 69], [5, 66]],
  [[0, 71], [2, 74], [4, 71]],
  [[0, 67], [3, 71], [5, 74]],
  [[0, 69], [3, 73], [5, 76]],
]

const loop = makeStereo(96)
for (let bar = 0; bar < 40; bar += 1) {
  const chord = chords[bar % chords.length]
  const start = bar * barSeconds
  for (let step = 0; step < 6; step += 1) {
    const note = chord.notes[step]
    addPluck(loop, start + step * 0.4, note, step === 0 ? 0.19 : 0.125, (step - 2.5) * 0.13)
    if ((bar + step) % 3 === 0) {
      addPluck(loop, start + step * 0.4 + 0.012, note + 12, 0.05, 0.25 - step * 0.07)
    }
  }
  addPad(loop, start - 0.25, [chord.root - 12, chord.root, chord.root + 7], 3.1, 0.017)
  const phrase = melody[bar % melody.length]
  for (const [beat, note] of phrase) {
    addFeltPiano(loop, start + beat * 0.4 + 0.025, note, 0.12, (beat - 2.5) * 0.16)
  }
}
circularSpace(loop)
master(loop, 0.8)
const loopWav = resolve(output, 'noche-loop.wav')
writeWav(loopWav, loop)

// MEDIANOCHE: starts at T−14s. The final D-major chord lands exactly at T.
const coda = makeStereo(22)
const codaChords = [
  { start: 0, notes: [43, 50, 55, 59, 62, 67] },
  { start: 4.8, notes: [45, 52, 57, 61, 64, 69] },
  { start: 9.6, notes: [47, 54, 59, 62, 66, 71] },
]
for (const [sectionIndex, section] of codaChords.entries()) {
  for (let step = 0; step < 12; step += 1) {
    const note = section.notes[step % section.notes.length]
    addPluck(
      coda,
      section.start + step * 0.4,
      note + (step > 5 && sectionIndex > 0 ? 12 : 0),
      0.12 + sectionIndex * 0.015,
      Math.sin(step * 1.7) * 0.42,
      false,
    )
  }
  addPad(coda, section.start - 0.2, section.notes.slice(0, 4), 5.3, 0.019 + sectionIndex * 0.003, false)
}
for (const [time, note] of [[0.4, 74], [2, 76], [4.8, 78], [7.2, 81], [9.6, 83], [11.2, 85]]) {
  addFeltPiano(coda, time, note, 0.13, 0.12, false)
}

const finalAt = 14
for (const note of [38, 50, 57, 62, 66, 69, 74, 81]) {
  addFeltPiano(coda, finalAt, note, note < 50 ? 0.15 : 0.09, (note % 7 - 3) * 0.12, false, 8)
}
for (const [step, note] of [62, 69, 74, 78, 81, 86].entries()) {
  addPluck(coda, finalAt + step * 0.018, note, 0.13, (step - 2.5) * 0.13, false)
}
addPad(coda, finalAt - 0.1, [38, 45, 50, 57, 62], 8.2, 0.028, false)
circularSpace(coda)
for (let i = 0; i < coda.length; i += 1) {
  const t = i / SR
  const fade = t < 0.08 ? t / 0.08 : t > 20.2 ? Math.max(0, (22 - t) / 1.8) : 1
  coda.left[i] *= fade
  coda.right[i] *= fade
}
master(coda, 0.86)
const codaWav = resolve(output, 'medianoche-coda.wav')
writeWav(codaWav, coda)

console.log(JSON.stringify({ loopWav, codaWav, loopSeconds: 96, codaSeconds: 22, finalAt }))
