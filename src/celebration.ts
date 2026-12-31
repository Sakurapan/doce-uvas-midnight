interface Particle {
  x: number
  y: number
  vx: number
  vy: number
  gravity: number
  drag: number
  age: number
  life: number
  size: number
  color: string
  shape: 'dot' | 'seed' | 'star'
  spin: number
  rotation: number
}

const COLORS = ['#e16a47', '#f2bd69', '#9b527a', '#f5e7cc', '#b9344e', '#d98b4f']

export class Celebration {
  private readonly context: CanvasRenderingContext2D | null
  private particles: Particle[] = []
  private frame = 0
  private startedAt = 0
  private lastFrameAt = 0
  private width = 0
  private height = 0

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.context = canvas.getContext('2d')
    this.resize()
    window.addEventListener('resize', this.resize)
  }

  start(): void {
    if (!this.context) return
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return

    this.stop()
    this.resize()
    this.particles = []
    this.startedAt = performance.now()
    this.lastFrameAt = this.startedAt

    const centerX = this.width / 2
    const centerY = this.height * 0.47
    const radius = Math.min(this.width, this.height) * 0.22

    for (let burst = 0; burst < 12; burst += 1) {
      const angle = (burst / 12) * Math.PI * 2 - Math.PI / 2
      const originX = centerX + Math.cos(angle) * radius
      const originY = centerY + Math.sin(angle) * radius
      const count = window.innerWidth < 600 ? 10 : 15

      for (let index = 0; index < count; index += 1) {
        const velocity = 80 + Math.random() * 220
        const direction = angle + (Math.random() - 0.5) * 1.5
        const type = Math.random()
        this.particles.push({
          x: originX,
          y: originY,
          vx: Math.cos(direction) * velocity + (Math.random() - 0.5) * 70,
          vy: Math.sin(direction) * velocity - 85 - Math.random() * 100,
          gravity: 95 + Math.random() * 65,
          drag: 0.985 + Math.random() * 0.008,
          age: -Math.random() * 260,
          life: 2_300 + Math.random() * 2_300,
          size: 1.5 + Math.random() * 3.8,
          color: COLORS[Math.floor(Math.random() * COLORS.length)],
          shape: type > 0.78 ? 'seed' : type > 0.56 ? 'star' : 'dot',
          spin: (Math.random() - 0.5) * 0.008,
          rotation: Math.random() * Math.PI,
        })
      }
    }

    this.frame = requestAnimationFrame(this.draw)
  }

  stop(): void {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    if (this.context) this.context.clearRect(0, 0, this.width, this.height)
  }

  private readonly resize = (): void => {
    const ratio = Math.min(window.devicePixelRatio || 1, 2)
    this.width = window.innerWidth
    this.height = window.innerHeight
    this.canvas.width = Math.floor(this.width * ratio)
    this.canvas.height = Math.floor(this.height * ratio)
    this.canvas.style.width = `${this.width}px`
    this.canvas.style.height = `${this.height}px`
    this.context?.setTransform(ratio, 0, 0, ratio, 0, 0)
  }

  private readonly draw = (now: number): void => {
    const context = this.context
    if (!context) return
    const elapsed = now - this.startedAt
    const delta = Math.min(50, Math.max(1, now - this.lastFrameAt))
    this.lastFrameAt = now

    context.globalCompositeOperation = 'destination-out'
    context.fillStyle = 'rgba(0, 0, 0, 0.15)'
    context.fillRect(0, 0, this.width, this.height)
    context.globalCompositeOperation = 'lighter'

    let alive = 0
    for (const particle of this.particles) {
      particle.age += delta
      if (particle.age < 0 || particle.age > particle.life) {
        if (particle.age <= particle.life) alive += 1
        continue
      }
      alive += 1

      const seconds = delta / 1_000
      particle.vx *= Math.pow(particle.drag, delta)
      particle.vy = particle.vy * Math.pow(particle.drag, delta) + particle.gravity * seconds
      particle.x += particle.vx * seconds
      particle.y += particle.vy * seconds
      particle.rotation += particle.spin
      const opacity = Math.min(1, particle.age / 100) * (1 - particle.age / particle.life)

      context.save()
      context.globalAlpha = Math.max(0, opacity)
      context.fillStyle = particle.color
      context.strokeStyle = particle.color
      context.shadowColor = particle.color
      context.shadowBlur = 8
      context.translate(particle.x, particle.y)
      context.rotate(particle.rotation)

      if (particle.shape === 'seed') {
        context.beginPath()
        context.ellipse(0, 0, particle.size * 1.55, particle.size * 0.78, 0, 0, Math.PI * 2)
        context.fill()
      } else if (particle.shape === 'star') {
        context.lineWidth = 1
        context.beginPath()
        context.moveTo(-particle.size * 1.8, 0)
        context.lineTo(particle.size * 1.8, 0)
        context.moveTo(0, -particle.size * 1.8)
        context.lineTo(0, particle.size * 1.8)
        context.stroke()
      } else {
        context.beginPath()
        context.arc(0, 0, particle.size, 0, Math.PI * 2)
        context.fill()
      }
      context.restore()
    }

    if (alive > 0 && elapsed < 6_500) {
      this.frame = requestAnimationFrame(this.draw)
    } else {
      context.clearRect(0, 0, this.width, this.height)
      this.frame = 0
    }
  }
}
