export interface SceneState {
  phase: 'waiting' | 'armed' | 'live' | 'complete'
  activeIndex: number | null
  progress: number
  practice: boolean
}

const VERTEX = `
attribute vec2 aPosition;
void main() {
  gl_Position = vec4(aPosition, 0.0, 1.0);
}
`

const FRAGMENT = `
precision highp float;

uniform vec2 uResolution;
uniform vec2 uCenter;
uniform vec2 uOrbit;
uniform float uTime;
uniform float uActive;
uniform float uFinal;
uniform float uProgress;
uniform float uPractice;

const float PI = 3.14159265359;
const float TAU = 6.28318530718;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y
  );
}

void main() {
  vec2 uv = gl_FragCoord.xy / uResolution.xy;
  float aspect = uResolution.x / uResolution.y;
  vec2 p = uv;
  p.x *= aspect;

  vec3 color = mix(vec3(0.012, 0.016, 0.035), vec3(0.025, 0.055, 0.14), uv.y);
  color += vec3(0.015, 0.025, 0.07) * exp(-length((p - vec2(uCenter.x, -0.2)) * vec2(0.55, 1.3)) * 3.0);

  // A warm horizon glow, moving from cava gold to ember at midnight.
  vec2 horizonPoint = vec2((p.x - (aspect - uOrbit.x * 0.65)) * 0.48, p.y + 0.26);
  float horizon = exp(-length(horizonPoint) * 3.2);
  color += mix(vec3(0.16, 0.1, 0.05), vec3(0.34, 0.15, 0.055), uFinal) * horizon;

  // Soft drifting light ribbons.
  float ribbon = sin(p.x * 2.3 + p.y * 4.2 + uTime * 0.13) * 0.5 + 0.5;
  ribbon *= sin(p.y * 4.6 - uTime * 0.07 + 1.1) * 0.5 + 0.5;
  color += vec3(0.025, 0.05, 0.18) * pow(ribbon, 5.0) * 0.55;

  // Fine stars and film-like dust.
  vec2 starCell = floor(p * 190.0);
  float star = step(0.9965, hash(starCell));
  star *= 0.35 + 0.65 * sin(uTime * 1.1 + hash(starCell + 4.0) * TAU) * 0.5 + 0.5;
  color += vec3(0.66, 0.74, 1.0) * star * 0.32;
  color += (noise(p * 130.0 + uTime * 0.08) - 0.5) * 0.012;

  // Twelve liquid-glass grapes, arranged as a slow three-dimensional constellation.
  vec3 orbs = vec3(0.0);
  float beat = 0.5 + 0.5 * sin(uTime * 4.8);
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float angle = fi * TAU / 12.0 + uTime * 0.027;
    float depth = sin(angle * 1.4 + fi * 0.73);
    float drift = sin(uTime * 0.4 + fi * 1.37);
    vec2 pos = uCenter;
    pos.x += cos(angle) * uOrbit.x * (0.88 + depth * 0.08);
    pos.y += sin(angle * 1.13 + 0.45) * uOrbit.y * (0.88 + drift * 0.06);
    pos += vec2(sin(uTime * 0.19 + fi), cos(uTime * 0.16 + fi * 2.1)) * 0.018;

    float isActive = step(abs(fi - uActive), 0.35);
    float isDone = step(fi + 0.4, uProgress * 12.0);
    float radius = mix(0.069, 0.054, depth * 0.5 + 0.5);
    radius += isActive * (0.055 + beat * 0.012);
    radius *= 1.0 - isDone * (1.0 - isActive) * 0.43;

    vec2 q = p - pos;
    float distanceToOrb = length(q);
    float glow = exp(-max(distanceToOrb - radius, 0.0) * 15.0);
    vec3 cool = mix(vec3(0.12, 0.19, 0.55), vec3(0.48, 0.63, 1.0), glow);
    vec3 warm = mix(vec3(0.62, 0.27, 0.08), vec3(1.0, 0.82, 0.43), glow);
    vec3 orbColor = mix(cool, warm, isActive);
    orbColor = mix(orbColor, vec3(0.75, 0.64, 0.42), uFinal * 0.45);

    float halo = exp(-distanceToOrb * mix(7.0, 4.8, isActive)) * mix(0.14, 0.62, isActive);
    orbs += orbColor * halo;

    float body = smoothstep(radius + 0.005, radius - 0.006, distanceToOrb);
    if (body > 0.001) {
      vec2 normal = q / max(distanceToOrb, 0.001);
      float rim = pow(1.0 - clamp(length(q) / radius, 0.0, 1.0), 1.7);
      float topLight = exp(-length(q - vec2(-radius * 0.33, radius * 0.38)) * 17.0);
      float inner = exp(-length(q - vec2(radius * 0.27, -radius * 0.25)) * 8.0);
      vec3 glass = orbColor * (0.16 + rim * 0.64);
      glass += vec3(0.8, 0.88, 1.0) * topLight * mix(0.65, 1.25, isActive);
      glass += mix(vec3(0.16, 0.27, 0.8), vec3(0.95, 0.52, 0.2), isActive) * inner * 0.22;
      glass += orbColor * pow(max(0.0, dot(normal, normalize(vec2(-0.5, 0.8)))), 14.0) * 0.56;
      orbs = mix(orbs, glass * (0.72 + glow * 0.35), body * 0.88);
    }
  }
  color += orbs;

  // Midnight: a gold caustic flares through the constellation.
  float finalFlare = exp(-length(p - uCenter) * 3.0) * uFinal;
  float rays = pow(max(0.0, sin(atan(p.y - uCenter.y, p.x - uCenter.x) * 12.0 + uTime * 0.25)), 16.0);
  rays *= exp(-length(p - uCenter) * 3.6) * uFinal;
  color += vec3(1.0, 0.66, 0.27) * finalFlare * (0.16 + 0.08 * sin(uTime * 1.5));
  color += vec3(1.0, 0.75, 0.38) * rays * 0.16;

  // Practice has a cooler, quieter tint; midnight adds a gentle warm lift.
  color = mix(color, color * vec3(0.8, 0.92, 1.22), uPractice * 0.32);
  color += vec3(0.06, 0.025, 0.01) * uFinal;

  float vignette = smoothstep(1.34, 0.25, length((uv - 0.5) * vec2(1.08, 1.0)));
  color *= 0.64 + vignette * 0.42;
  color = pow(max(color, 0.0), vec3(0.92));

  gl_FragColor = vec4(color, 1.0);
}
`

interface Uniforms {
  resolution: WebGLUniformLocation | null
  center: WebGLUniformLocation | null
  orbit: WebGLUniformLocation | null
  time: WebGLUniformLocation | null
  active: WebGLUniformLocation | null
  final: WebGLUniformLocation | null
  progress: WebGLUniformLocation | null
  practice: WebGLUniformLocation | null
}

export class MidnightScene {
  private readonly gl: WebGLRenderingContext | null
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  private state: SceneState = {
    phase: 'waiting',
    activeIndex: null,
    progress: 0,
    practice: false,
  }
  private uniforms: Uniforms | null = null
  private raf = 0
  private startedAt = performance.now()
  private lastFrame = 0
  private destroyed = false

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: true,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    })
    if (!this.gl) {
      document.documentElement.classList.add('no-webgl')
      return
    }

    if (!this.initialise()) {
      document.documentElement.classList.add('no-webgl')
      return
    }
    document.documentElement.classList.add('webgl-ready')
    document.documentElement.classList.remove('is-loading')
    window.addEventListener('resize', this.resize)
    document.addEventListener('visibilitychange', this.visibilityChanged)
    canvas.addEventListener('webglcontextlost', this.contextLost)
    canvas.addEventListener('webglcontextrestored', this.contextRestored)
    this.resize()
    this.loop(performance.now())
  }

  setState(next: SceneState): void {
    this.state = next
    if (this.reducedMotion || document.hidden) this.draw(performance.now())
  }

  destroy(): void {
    this.destroyed = true
    cancelAnimationFrame(this.raf)
    window.removeEventListener('resize', this.resize)
    document.removeEventListener('visibilitychange', this.visibilityChanged)
  }

  private initialise(): boolean {
    const gl = this.gl
    if (!gl) return false
    const vertex = this.compile(gl.VERTEX_SHADER, VERTEX)
    const fragment = this.compile(gl.FRAGMENT_SHADER, FRAGMENT)
    if (!vertex || !fragment) return false
    const program = gl.createProgram()
    if (!program) return false
    gl.attachShader(program, vertex)
    gl.attachShader(program, fragment)
    gl.linkProgram(program)
    gl.deleteShader(vertex)
    gl.deleteShader(fragment)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false

    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW,
    )
    const position = gl.getAttribLocation(program, 'aPosition')
    gl.enableVertexAttribArray(position)
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0)
    gl.useProgram(program)

    this.uniforms = {
      resolution: gl.getUniformLocation(program, 'uResolution'),
      center: gl.getUniformLocation(program, 'uCenter'),
      orbit: gl.getUniformLocation(program, 'uOrbit'),
      time: gl.getUniformLocation(program, 'uTime'),
      active: gl.getUniformLocation(program, 'uActive'),
      final: gl.getUniformLocation(program, 'uFinal'),
      progress: gl.getUniformLocation(program, 'uProgress'),
      practice: gl.getUniformLocation(program, 'uPractice'),
    }
    return true
  }

  private compile(type: number, source: string): WebGLShader | null {
    const gl = this.gl
    if (!gl) return null
    const shader = gl.createShader(type)
    if (!shader) return null
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      gl.deleteShader(shader)
      return null
    }
    return shader
  }

  private readonly resize = (): void => {
    const gl = this.gl
    if (!gl) return
    const mobile = window.innerWidth <= 700
    const ratio = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2)
    const width = Math.max(1, Math.floor(window.innerWidth * ratio))
    const height = Math.max(1, Math.floor(window.innerHeight * ratio))
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
    }
    gl.viewport(0, 0, width, height)
    this.draw(performance.now())
  }

  private readonly visibilityChanged = (): void => {
    if (document.hidden) {
      cancelAnimationFrame(this.raf)
    } else {
      this.lastFrame = 0
      this.loop(performance.now())
    }
  }

  private readonly contextLost = (event: Event): void => {
    event.preventDefault()
    cancelAnimationFrame(this.raf)
  }

  private readonly contextRestored = (): void => {
    if (this.initialise()) {
      this.resize()
      this.loop(performance.now())
    }
  }

  private loop = (now: number): void => {
    if (this.destroyed || document.hidden) return
    const active = this.state.phase === 'live'
    const final = this.state.phase === 'complete'
    const frameInterval = this.reducedMotion ? 2_000 : active || final ? 0 : 34
    if (!this.reducedMotion && (!frameInterval || now - this.lastFrame >= frameInterval)) {
      this.lastFrame = now
      this.draw(now)
    } else if (this.reducedMotion && now - this.lastFrame >= frameInterval) {
      this.lastFrame = now
      this.draw(now)
    }
    this.raf = requestAnimationFrame(this.loop)
  }

  private draw(now: number): void {
    const gl = this.gl
    const u = this.uniforms
    if (!gl || !u) return
    const width = this.canvas.width
    const height = this.canvas.height
    const aspect = width / height
    const mobile = window.innerWidth <= 700
    const time = this.reducedMotion ? 8 : (now - this.startedAt) / 1_000
    const center: [number, number] = mobile
      ? [0, 0.37]
      : [aspect * 0.47, 0.15]
    const orbit: [number, number] = mobile
      ? [aspect * 0.4, 0.4]
      : [Math.min(0.48, aspect * 0.3), 0.38]
    const active =
      this.state.phase === 'live' && this.state.activeIndex !== null
        ? this.state.activeIndex
        : -1
    gl.uniform2f(u.resolution, width, height)
    gl.uniform2f(u.center, center[0], center[1])
    gl.uniform2f(u.orbit, orbit[0], orbit[1])
    gl.uniform1f(u.time, time + (this.state.phase === 'complete' ? 1.8 : 0))
    gl.uniform1f(u.active, active)
    gl.uniform1f(u.final, this.state.phase === 'complete' ? 1 : 0)
    gl.uniform1f(u.progress, this.state.progress)
    gl.uniform1f(u.practice, this.state.practice ? 1 : 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
