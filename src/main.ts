// Invader Line - original-code fixed-shooter arcade homage.
// All geometry, gameplay and audio are generated here; no external assets.

const W = 960
const H = 640
const BEST_KEY = 'invaderline-best'
const COLS = 11
const ROWS = 5
const CELL = 6
const BUNKER_W = 17 * CELL
const BUNKER_H = 8 * CELL
const BUNKER_X = [92, 304, 516, 728]
const BUNKER_Y = 504
const PLAYER_Y = 586
const INVADER_DX = 58
const INVADER_DY = 34

type Mode = 'title' | 'playing' | 'paused' | 'over'
type Invader = { col: number; row: number; alive: boolean }
type Shot = { x: number; y: number; vx: number; vy: number; baseX: number; t: number; phase: number; friendly: boolean }
type Bunker = { x: number; y: number; hp: Uint8Array }
type Particle = { x: number; y: number; vx: number; vy: number; life: number; max: number; color: string; size: number }
type Star = { x: number; y: number; speed: number; size: number; alpha: number }

const SHAPES: string[][][] = [
  [
    ['....XXXX....', '..XXXXXXXX..', '.XXXXXXXXXX.', 'XX..XXXX..XX', 'XXXXXXXXXXXX', '..XX....XX..', '.XX.XXXX.XX.', 'XX........XX'],
    ['....XXXX....', '..XXXXXXXX..', '.XXXXXXXXXX.', 'XX..XXXX..XX', 'XXXXXXXXXXXX', '...X....X...', '.XX.XXXX.XX.', 'XX........XX'],
  ],
  [
    ['..XX....XX..', '...XX..XX...', '..XXXXXXXX..', '.XX.XXXX.XX.', 'XXXXXXXXXXXX', 'X.XXXXXXXX.X', 'X..X....X..X', '...XX..XX...'],
    ['..XX....XX..', '...XX..XX...', '..XXXXXXXX..', '.XX.XXXX.XX.', 'XXXXXXXXXXXX', 'X.XXXXXXXX.X', '..X......X..', '..XX....XX..'],
  ],
  [
    ['....XX......', '...XXXX.....', '..XXXXXX....', '.XX.XX.XX...', 'XXXXXXXXXXXX', 'XX.XXXX.XX..', 'X..X..X..X..', '...XX..XX...'],
    ['....XX......', '...XXXX.....', '..XXXXXX....', '.XX.XX.XX...', 'XXXXXXXXXXXX', 'XX.XXXX.XX..', 'X..X..X..X..', '..X......X..'],
  ],
]

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id)
  if (!node) throw new Error(`Missing element: ${id}`)
  return node as T
}

const canvas = el<HTMLCanvasElement>('game-canvas')
const maybeCtx = canvas.getContext('2d')
if (!maybeCtx) throw new Error('Canvas 2D unavailable')
const ctx: CanvasRenderingContext2D = maybeCtx
const hud = el<HTMLDivElement>('hud')
const hudScore = el<HTMLSpanElement>('hud-score')
const hudWave = el<HTMLSpanElement>('hud-wave')
const hudBest = el<HTMLSpanElement>('hud-best')
const hudLives = el<HTMLDivElement>('hud-lives')
const titleScreen = el<HTMLElement>('screen-title')
const howScreen = el<HTMLElement>('screen-how')
const overScreen = el<HTMLElement>('screen-over')
const pauseScreen = el<HTMLElement>('screen-pause')
const banner = el<HTMLDivElement>('banner')
const bannerTitle = el<HTMLHeadingElement>('banner-title')
const bannerSub = el<HTMLParagraphElement>('banner-sub')
const finalScore = el<HTMLSpanElement>('final-score')
const finalWave = el<HTMLSpanElement>('final-wave')
const finalBest = el<HTMLSpanElement>('final-best')
const touchFire = el<HTMLButtonElement>('touch-fire')
const touchHint = el<HTMLDivElement>('touch-hint')

class Synth {
  private context: AudioContext | null = null
  private master: GainNode | null = null
  private noise: AudioBuffer | null = null
  private bassStep = 0
  muted = false

  unlock(): void {
    if (!this.context) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return
      this.context = new Ctor()
      this.master = this.context.createGain()
      this.master.gain.value = this.muted ? 0 : 0.32
      this.master.connect(this.context.destination)
      const buffer = this.context.createBuffer(1, Math.floor(this.context.sampleRate * 0.5), this.context.sampleRate)
      const data = buffer.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
      this.noise = buffer
    }
    if (this.context.state === 'suspended') void this.context.resume()
  }

  setMuted(value: boolean): void {
    this.muted = value
    if (this.master && this.context) this.master.gain.setTargetAtTime(value ? 0 : 0.32, this.context.currentTime, 0.02)
  }

  private tone(from: number, to: number, duration: number, type: OscillatorType, volume: number): void {
    const ac = this.context
    if (!ac || !this.master || this.muted) return
    const osc = ac.createOscillator()
    const gain = ac.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(from, ac.currentTime)
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, to), ac.currentTime + duration)
    gain.gain.setValueAtTime(volume, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + duration)
    osc.connect(gain).connect(this.master)
    osc.start()
    osc.stop(ac.currentTime + duration + 0.01)
  }

  shoot(): void {
    this.tone(880, 180, 0.11, 'square', 0.1)
  }

  hit(): void {
    this.tone(180, 70, 0.09, 'triangle', 0.16)
  }

  explosion(big = false): void {
    const ac = this.context
    if (!ac || !this.master || !this.noise || this.muted) return
    const src = ac.createBufferSource()
    const filter = ac.createBiquadFilter()
    const gain = ac.createGain()
    src.buffer = this.noise
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(big ? 1400 : 2200, ac.currentTime)
    filter.frequency.exponentialRampToValueAtTime(120, ac.currentTime + (big ? 0.5 : 0.28))
    gain.gain.setValueAtTime(big ? 0.42 : 0.22, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + (big ? 0.5 : 0.28))
    src.connect(filter).connect(gain).connect(this.master)
    src.start()
    src.stop(ac.currentTime + (big ? 0.52 : 0.3))
  }

  bonus(): void {
    this.tone(520, 1040, 0.16, 'square', 0.11)
    window.setTimeout(() => this.tone(780, 1300, 0.14, 'square', 0.09), 90)
  }

  march(interval: number): void {
    const ac = this.context
    if (!ac || !this.master || this.muted) return
    const notes = [55, 65.41, 73.42, 82.41]
    const freq = notes[this.bassStep++ % notes.length]
    const dur = Math.min(0.16, Math.max(0.07, interval * 0.7))
    const osc = ac.createOscillator()
    const filter = ac.createBiquadFilter()
    const gain = ac.createGain()
    osc.type = 'sawtooth'
    osc.frequency.value = freq
    filter.type = 'lowpass'
    filter.frequency.value = 380
    gain.gain.setValueAtTime(0.16, ac.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur)
    osc.connect(filter).connect(gain).connect(this.master)
    osc.start()
    osc.stop(ac.currentTime + dur + 0.01)
  }
}

const synth = new Synth()

function loadBest(): number {
  try {
    return Number(localStorage.getItem(BEST_KEY)) || 0
  } catch {
    return 0
  }
}

function saveBest(value: number): void {
  try {
    localStorage.setItem(BEST_KEY, String(value))
  } catch {
    // Private browsing: score still works for this session.
  }
}

function makeBunkers(): Bunker[] {
  return BUNKER_X.map((x) => {
    const hp = new Uint8Array(17 * 8)
    for (let gy = 0; gy < 8; gy++) {
      for (let gx = 0; gx < 17; gx++) {
        const notch = gy === 7 && gx >= 7 && gx <= 9
        hp[gy * 17 + gx] = notch ? 0 : gy > 2 ? 2 : 1
      }
    }
    return { x, y: BUNKER_Y, hp }
  })
}

function makeInvaders(): Invader[] {
  const list: Invader[] = []
  for (let row = 0; row < ROWS; row++) {
    for (let col = 0; col < COLS; col++) list.push({ col, row, alive: true })
  }
  return list
}

const game = {
  mode: 'title' as Mode,
  score: 0,
  best: loadBest(),
  wave: 1,
  lives: 3,
  playerX: W / 2,
  moveLeft: false,
  moveRight: false,
  fireHeld: false,
  touchFiring: false,
  cooldown: 0,
  formationX: 0,
  formationY: 118,
  direction: 1,
  stepTimer: 0,
  marchFrame: 0,
  invaders: makeInvaders(),
  shots: [] as Shot[],
  bunkers: makeBunkers(),
  particles: [] as Particle[],
  stars: [] as Star[],
  saucerX: -100,
  saucerDir: 1,
  saucerTimer: 14,
  saucerValue: 100,
  bannerTimer: 0,
  time: 0,
  flash: 0,
}

for (let i = 0; i < 110; i++) {
  game.stars.push({
    x: Math.random() * W,
    y: Math.random() * H,
    speed: 6 + Math.random() * 28,
    size: Math.random() > 0.9 ? 2 : 1,
    alpha: 0.25 + Math.random() * 0.7,
  })
}

function totalAlive(): number {
  let n = 0
  for (const inv of game.invaders) if (inv.alive) n++
  return n
}

function stepInterval(): number {
  const killed = ROWS * COLS - totalAlive()
  return Math.max(0.085, 0.66 - killed * 0.012 - (game.wave - 1) * 0.045)
}

function invaderPos(inv: Invader): { x: number; y: number } {
  const topY = Math.max(76, 118 - (game.wave - 1) * 12)
  return {
    x: 145 + inv.col * INVADER_DX + game.formationX,
    y: topY + game.formationY - 118 + inv.row * INVADER_DY,
  }
}

function updateHud(): void {
  hudScore.textContent = String(game.score).padStart(6, '0')
  hudWave.textContent = String(game.wave)
  hudBest.textContent = String(game.best).padStart(6, '0')
  hudLives.textContent = game.lives > 0 ? '▲'.repeat(game.lives) : '—'
}

function showScreen(name: Mode | 'how'): void {
  titleScreen.classList.toggle('hidden', name !== 'title')
  howScreen.classList.toggle('hidden', name !== 'how')
  overScreen.classList.toggle('hidden', name !== 'over')
  pauseScreen.classList.toggle('hidden', name !== 'paused')
  hud.classList.toggle('hidden', name === 'title' || name === 'how')
  const inGame = name === 'playing' || name === 'paused'
  touchFire.classList.toggle('hidden', !inGame || !isCoarse)
  touchHint.classList.toggle('hidden', !inGame || !isCoarse)
}

const isCoarse = window.matchMedia('(pointer: coarse)').matches

function setBanner(title: string, sub: string, seconds: number): void {
  bannerTitle.textContent = title
  bannerSub.textContent = sub
  banner.classList.remove('hidden')
  game.bannerTimer = seconds
}

function addScore(points: number): void {
  game.score += points
  if (game.score > game.best) {
    game.best = game.score
    saveBest(game.best)
  }
  updateHud()
}

function spawnBurst(x: number, y: number, color: string, count: number, power = 1): void {
  for (let i = 0; i < count; i++) {
    const angle = Math.random() * Math.PI * 2
    const speed = (40 + Math.random() * 180) * power
    game.particles.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: 0.3 + Math.random() * 0.45,
      max: 0.75,
      color,
      size: 1.5 + Math.random() * 3,
    })
  }
}

function fire(): void {
  if (game.mode !== 'playing' || game.bannerTimer > 0 || game.cooldown > 0) return
  game.shots.push({
    x: game.playerX,
    y: PLAYER_Y - 22,
    vx: 0,
    vy: -640,
    baseX: game.playerX,
    t: 0,
    phase: 0,
    friendly: true,
  })
  game.cooldown = 0.2
  synth.shoot()
}

function startGame(): void {
  synth.unlock()
  game.score = 0
  game.wave = 1
  game.lives = 3
  game.playerX = W / 2
  game.formationX = 0
  game.formationY = 118
  game.direction = 1
  game.stepTimer = 0
  game.marchFrame = 0
  game.invaders = makeInvaders()
  game.shots = []
  game.bunkers = makeBunkers()
  game.particles = []
  game.saucerX = -100
  game.saucerTimer = 12 + Math.random() * 6
  game.cooldown = 0
  game.mode = 'playing'
  showScreen('playing')
  updateHud()
  setBanner('WAVE 1', 'HOLD THE LINE', 1.4)
}

function startWave(): void {
  game.wave++
  game.formationX = 0
  game.formationY = 118
  game.direction = game.wave % 2 === 0 ? -1 : 1
  game.stepTimer = 0
  game.invaders = makeInvaders()
  game.shots = game.shots.filter((s) => s.friendly)
  game.bunkers = makeBunkers()
  game.playerX = W / 2
  game.saucerTimer = 10 + Math.random() * 5
  updateHud()
  setBanner(`WAVE ${game.wave}`, 'LOWER AND FASTER', 1.5)
}

function gameOver(): void {
  game.mode = 'over'
  game.shots = []
  synth.explosion(true)
  finalScore.textContent = String(game.score)
  finalWave.textContent = String(game.wave)
  finalBest.textContent = String(game.best)
  showScreen('over')
}

function loseLife(): void {
  game.lives--
  game.shots = game.shots.filter((s) => s.friendly)
  spawnBurst(game.playerX, PLAYER_Y - 8, '#79f4c6', 34, 1.5)
  synth.explosion(true)
  game.flash = 0.22
  updateHud()
  if (game.lives <= 0) gameOver()
  else setBanner('CANNON LOST', `${game.lives} ${game.lives === 1 ? 'SHOT' : 'SHOTS'} LEFT`, 1.2)
}

function erode(bunker: Bunker, px: number, py: number, radius: number): boolean {
  const gx0 = Math.floor((px - bunker.x) / CELL)
  const gy0 = Math.floor((py - bunker.y) / CELL)
  let touched = false
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const gx = gx0 + dx
      const gy = gy0 + dy
      if (gx < 0 || gx >= 17 || gy < 0 || gy >= 8) continue
      const idx = gy * 17 + gx
      if (bunker.hp[idx] === 0) continue
      bunker.hp[idx] = Math.max(0, bunker.hp[idx] - (dx === 0 && dy === 0 ? 2 : 1))
      touched = true
    }
  }
  return touched
}

function hitBunkers(x: number, y: number, radius: number, color: string): boolean {
  for (const bunker of game.bunkers) {
    if (x < bunker.x - 4 || x > bunker.x + BUNKER_W + 4 || y < bunker.y - 4 || y > bunker.y + BUNKER_H + 4) continue
    if (erode(bunker, x, y, radius)) {
      spawnBurst(x, y, color, 7, 0.5)
      synth.hit()
      return true
    }
  }
  return false
}

function dropBomb(): void {
  const candidates = game.invaders.filter((inv) => inv.alive)
  if (candidates.length === 0) return
  const column = Math.floor(Math.random() * COLS)
  const columnInvaders = candidates.filter((inv) => inv.col === column)
  const source = columnInvaders.length > 0 ? columnInvaders[columnInvaders.length - 1] : candidates[Math.floor(Math.random() * candidates.length)]
  const pos = invaderPos(source)
  const speed = 150 + game.wave * 28 + (ROWS * COLS - totalAlive()) * 1.4
  game.shots.push({
    x: pos.x + 13,
    y: pos.y + 18,
    vx: 0,
    vy: speed,
    baseX: pos.x + 13,
    t: 0,
    phase: Math.random() * Math.PI * 2,
    friendly: false,
  })
}

function update(dt: number): void {
  game.time += dt
  for (const star of game.stars) {
    star.y += star.speed * dt
    if (star.y > H) {
      star.y = -2
      star.x = Math.random() * W
    }
  }
  for (let i = game.particles.length - 1; i >= 0; i--) {
    const p = game.particles[i]
    p.x += p.vx * dt
    p.y += p.vy * dt
    p.vy += 160 * dt
    p.life -= dt
    if (p.life <= 0) game.particles.splice(i, 1)
  }
  if (game.flash > 0) game.flash = Math.max(0, game.flash - dt)
  if (game.mode !== 'playing') return
  if (game.bannerTimer > 0) {
    game.bannerTimer -= dt
    if (game.bannerTimer <= 0) banner.classList.add('hidden')
    return
  }

  if (game.moveLeft) game.playerX -= 360 * dt
  if (game.moveRight) game.playerX += 360 * dt
  game.playerX = Math.max(32, Math.min(W - 32, game.playerX))
  game.cooldown = Math.max(0, game.cooldown - dt)
  if (game.fireHeld || game.touchFiring) fire()

  const alive = totalAlive()
  if (alive === 0) {
    startWave()
    return
  }

  game.stepTimer -= dt
  if (game.stepTimer <= 0) {
    const interval = stepInterval()
    game.stepTimer += interval
    game.formationX += game.direction * (12 + Math.min(8, game.wave))
    game.marchFrame ^= 1
    synth.march(interval)
    let minX = Infinity
    let maxX = -Infinity
    for (const inv of game.invaders) {
      if (!inv.alive) continue
      const x = invaderPos(inv).x
      minX = Math.min(minX, x)
      maxX = Math.max(maxX, x + 26)
    }
    if (maxX >= W - 28 && game.direction > 0) {
      game.direction = -1
      game.formationY += 16
    } else if (minX <= 28 && game.direction < 0) {
      game.direction = 1
      game.formationY += 16
    }
    if (Math.random() < 0.12 + game.wave * 0.012) dropBomb()
  }

  if (game.saucerX < -80 || game.saucerX > W + 80) {
    game.saucerTimer -= dt
    if (game.saucerTimer <= 0) {
      game.saucerDir = Math.random() < 0.5 ? 1 : -1
      game.saucerX = game.saucerDir > 0 ? -70 : W + 70
      game.saucerValue = [50, 100, 150, 300][Math.floor(Math.random() * 4)]
      game.saucerTimer = 13 + Math.random() * 9
    }
  } else {
    game.saucerX += game.saucerDir * (145 + game.wave * 9) * dt
  }

  for (let i = game.shots.length - 1; i >= 0; i--) {
    const shot = game.shots[i]
    shot.t += dt
    shot.y += shot.vy * dt
    if (!shot.friendly) {
      shot.x = shot.baseX + Math.sin(shot.t * 7 + shot.phase) * (12 + game.wave)
    }
    if (shot.y < -30 || shot.y > H + 30) {
      game.shots.splice(i, 1)
      continue
    }

    if (shot.friendly) {
      if (game.saucerX > -60 && game.saucerX < W + 60 && shot.y >= 83 && shot.y <= 112 && Math.abs(shot.x - game.saucerX) < 28) {
        addScore(game.saucerValue)
        setBanner(`+${game.saucerValue}`, 'RAIDER DOWN', 0.7)
        spawnBurst(game.saucerX, 96, '#ffc857', 18)
        synth.bonus()
        game.shots.splice(i, 1)
        game.saucerX = W + 100
        continue
      }
      let hit = false
      for (const inv of game.invaders) {
        if (!inv.alive) continue
        const pos = invaderPos(inv)
        if (shot.x >= pos.x - 2 && shot.x <= pos.x + 28 && shot.y >= pos.y - 2 && shot.y <= pos.y + 22) {
          inv.alive = false
          const points = inv.row === 0 ? 30 : inv.row <= 2 ? 20 : 10
          addScore(points)
          const color = inv.row === 0 ? '#79f4c6' : inv.row <= 2 ? '#5bd2ff' : '#ffc857'
          spawnBurst(pos.x + 13, pos.y + 10, color, 12)
          synth.explosion(false)
          hit = true
          break
        }
      }
      if (hit) {
        game.shots.splice(i, 1)
        continue
      }
    }

    if (hitBunkers(shot.x, shot.y, shot.friendly ? 1 : 2, shot.friendly ? '#79f4c6' : '#ff6488')) {
      game.shots.splice(i, 1)
      continue
    }

    if (!shot.friendly && shot.y >= PLAYER_Y - 20 && shot.y <= PLAYER_Y + 14 && Math.abs(shot.x - game.playerX) < 24) {
      game.shots.splice(i, 1)
      loseLife()
      return
    }
  }

  for (const inv of game.invaders) {
    if (!inv.alive) continue
    const pos = invaderPos(inv)
    if (pos.y + 22 >= PLAYER_Y - 12) {
      game.lives = 0
      updateHud()
      gameOver()
      return
    }
  }
}

function drawBackground(): void {
  const sky = ctx.createLinearGradient(0, 0, 0, H)
  sky.addColorStop(0, '#060b22')
  sky.addColorStop(0.55, '#0a1029')
  sky.addColorStop(1, '#030610')
  ctx.fillStyle = sky
  ctx.fillRect(0, 0, W, H)
  const glow = ctx.createRadialGradient(W / 2, 150, 20, W / 2, 150, 420)
  glow.addColorStop(0, 'rgba(45, 90, 130, 0.16)')
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, W, H)
  for (const star of game.stars) {
    ctx.globalAlpha = star.alpha * (0.65 + 0.35 * Math.sin(game.time * 2 + star.x))
    ctx.fillStyle = star.size > 1 ? '#c9e8ff' : '#8fa8c4'
    ctx.fillRect(star.x, star.y, star.size, star.size)
  }
  ctx.globalAlpha = 1
  ctx.strokeStyle = 'rgba(121, 244, 198, 0.08)'
  ctx.lineWidth = 1
  for (let x = 0; x < W; x += 48) {
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, H)
    ctx.stroke()
  }
}

function drawInvader(inv: Invader): void {
  const pos = invaderPos(inv)
  const type = inv.row === 0 ? 0 : inv.row <= 2 ? 1 : 2
  const shape = SHAPES[type][game.marchFrame]
  const color = inv.row === 0 ? '#79f4c6' : inv.row <= 2 ? '#5bd2ff' : '#ffc857'
  const px = 2.2
  ctx.save()
  ctx.shadowBlur = 9
  ctx.shadowColor = color
  ctx.fillStyle = color
  for (let row = 0; row < shape.length; row++) {
    for (let col = 0; col < shape[row].length; col++) {
      if (shape[row][col] !== 'X') continue
      ctx.fillRect(pos.x + col * px, pos.y + row * px, px - 0.25, px - 0.25)
    }
  }
  ctx.restore()
}

function drawInvaders(): void {
  for (const inv of game.invaders) if (inv.alive) drawInvader(inv)
}

function drawBunkers(): void {
  for (const bunker of game.bunkers) {
    for (let gy = 0; gy < 8; gy++) {
      for (let gx = 0; gx < 17; gx++) {
        const hp = bunker.hp[gy * 17 + gx]
        if (hp === 0) continue
        ctx.fillStyle = hp === 2 ? '#3ad99e' : '#1d8c70'
        ctx.fillRect(bunker.x + gx * CELL, bunker.y + gy * CELL, CELL - 0.5, CELL - 0.5)
      }
    }
  }
}

function drawPlayer(): void {
  if (game.mode === 'over') return
  const x = game.playerX
  const y = PLAYER_Y
  if (game.flash > 0 && Math.floor(game.flash * 30) % 2 === 0) return
  ctx.save()
  ctx.shadowBlur = 14
  ctx.shadowColor = '#79f4c6'
  ctx.fillStyle = '#79f4c6'
  ctx.fillRect(x - 3, y - 28, 6, 17)
  ctx.fillRect(x - 17, y - 13, 34, 11)
  ctx.fillRect(x - 24, y - 3, 48, 7)
  ctx.fillRect(x - 12, y + 4, 24, 4)
  ctx.fillStyle = '#c9ffe9'
  ctx.fillRect(x - 2, y - 24, 2, 12)
  ctx.restore()
}

function drawSaucer(): void {
  if (game.saucerX < -80 || game.saucerX > W + 80) return
  const x = game.saucerX
  ctx.save()
  ctx.shadowBlur = 16
  ctx.shadowColor = '#ffc857'
  ctx.fillStyle = '#ffc857'
  ctx.beginPath()
  ctx.ellipse(x, 98, 28, 7, 0, 0, Math.PI * 2)
  ctx.fill()
  ctx.fillRect(x - 12, 90, 24, 4)
  ctx.fillStyle = '#fff2c8'
  ctx.fillRect(x - 6, 86, 12, 4)
  ctx.fillStyle = '#ff9f5a'
  ctx.fillRect(x - 18, 100, 36, 3)
  ctx.restore()
}

function drawShots(): void {
  for (const shot of game.shots) {
    if (shot.friendly) {
      ctx.fillStyle = '#e9fff7'
      ctx.shadowBlur = 10
      ctx.shadowColor = '#79f4c6'
      ctx.fillRect(shot.x - 1.5, shot.y - 12, 3, 12)
    } else {
      const wobble = Math.sin(shot.t * 7 + shot.phase) > 0 ? 1 : -1
      ctx.fillStyle = '#ff6488'
      ctx.shadowBlur = 10
      ctx.shadowColor = '#ff6488'
      ctx.fillRect(shot.x - 2, shot.y - 4, 4, 8)
      ctx.fillRect(shot.x - 2 + wobble * 2, shot.y - 8, 4, 4)
    }
  }
  ctx.shadowBlur = 0
}

function drawParticles(): void {
  for (const p of game.particles) {
    ctx.globalAlpha = Math.max(0, p.life / p.max)
    ctx.fillStyle = p.color
    ctx.fillRect(p.x, p.y, p.size, p.size)
  }
  ctx.globalAlpha = 1
}

function drawGround(): void {
  const grad = ctx.createLinearGradient(0, 616, 0, H)
  grad.addColorStop(0, 'rgba(121, 244, 198, 0)')
  grad.addColorStop(1, 'rgba(121, 244, 198, 0.2)')
  ctx.fillStyle = grad
  ctx.fillRect(0, 616, W, 24)
  ctx.strokeStyle = 'rgba(121, 244, 198, 0.5)'
  ctx.lineWidth = 2
  ctx.beginPath()
  ctx.moveTo(0, H - 4)
  ctx.lineTo(W, H - 4)
  ctx.stroke()
}

function drawTitleAttract(): void {
  game.formationX = Math.sin(game.time * 0.35) * 60
  game.marchFrame = Math.floor(game.time * 2) % 2
  drawInvaders()
}

function render(): void {
  ctx.clearRect(0, 0, W, H)
  drawBackground()
  if (game.mode === 'title') drawTitleAttract()
  drawBunkers()
  if (game.mode !== 'title') {
    drawInvaders()
    drawSaucer()
    drawShots()
    drawPlayer()
  }
  drawParticles()
  drawGround()
  if (game.flash > 0) {
    ctx.fillStyle = `rgba(255, 100, 136, ${game.flash * 0.55})`
    ctx.fillRect(0, 0, W, H)
  }
}

function resize(): void {
  const rect = canvas.getBoundingClientRect()
  const dpr = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.max(1, Math.round(rect.width * dpr))
  canvas.height = Math.max(1, Math.round(rect.height * dpr))
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0)
}

window.addEventListener('resize', resize)
resize()
showScreen('title')
updateHud()

window.addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase()
  if ([' ', 'arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)) event.preventDefault()
  if (key === 'arrowleft' || key === 'a') game.moveLeft = true
  if (key === 'arrowright' || key === 'd') game.moveRight = true
  if (key === ' ') game.fireHeld = true
  if (key === 'p' && (game.mode === 'playing' || game.mode === 'paused')) togglePause()
  if (key === 'm') toggleMute()
  if (key === 'enter') {
    if (game.mode === 'title' && howScreen.classList.contains('hidden')) startGame()
    else if (game.mode === 'over') startGame()
    else if (game.mode === 'paused') togglePause()
  }
  if (key === 'escape' && !howScreen.classList.contains('hidden')) showScreen('title')
  if ([' ', 'arrowleft', 'arrowright'].includes(key)) synth.unlock()
})

window.addEventListener('keyup', (event) => {
  const key = event.key.toLowerCase()
  if (key === 'arrowleft' || key === 'a') game.moveLeft = false
  if (key === 'arrowright' || key === 'd') game.moveRight = false
  if (key === ' ') game.fireHeld = false
})

window.addEventListener('blur', () => {
  game.moveLeft = false
  game.moveRight = false
  game.fireHeld = false
  game.touchFiring = false
  if (game.mode === 'playing') togglePause()
})

function pointerToWorld(clientX: number): number {
  const rect = canvas.getBoundingClientRect()
  return ((clientX - rect.left) / rect.width) * W
}

canvas.addEventListener('pointerdown', (event) => {
  if (game.mode !== 'playing') return
  canvas.setPointerCapture(event.pointerId)
  game.playerX = pointerToWorld(event.clientX)
  fire()
  synth.unlock()
})

canvas.addEventListener('pointermove', (event) => {
  if (game.mode !== 'playing' || !canvas.hasPointerCapture(event.pointerId)) return
  game.playerX = pointerToWorld(event.clientX)
})

canvas.addEventListener('pointerup', (event) => {
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
})

touchFire.addEventListener('pointerdown', (event) => {
  event.preventDefault()
  game.touchFiring = true
  synth.unlock()
  fire()
})
for (const type of ['pointerup', 'pointercancel', 'pointerleave'] as const) {
  touchFire.addEventListener(type, () => {
    game.touchFiring = false
  })
}

function togglePause(): void {
  synth.unlock()
  if (game.mode === 'playing') {
    game.mode = 'paused'
    showScreen('paused')
  } else if (game.mode === 'paused') {
    game.mode = 'playing'
    showScreen('playing')
  }
}

function toggleMute(): void {
  synth.unlock()
  synth.setMuted(!synth.muted)
  el<HTMLButtonElement>('btn-mute').textContent = synth.muted ? '×' : '♪'
  el<HTMLButtonElement>('btn-mute').setAttribute('aria-pressed', String(synth.muted))
}

el<HTMLButtonElement>('btn-play').addEventListener('click', startGame)
el<HTMLButtonElement>('btn-restart').addEventListener('click', startGame)
el<HTMLButtonElement>('btn-title').addEventListener('click', () => {
  game.mode = 'title'
  game.formationX = 0
  banner.classList.add('hidden')
  showScreen('title')
})
el<HTMLButtonElement>('btn-how').addEventListener('click', () => showScreen('how'))
el<HTMLButtonElement>('btn-how-back').addEventListener('click', () => showScreen('title'))
el<HTMLButtonElement>('btn-resume').addEventListener('click', togglePause)
el<HTMLButtonElement>('btn-pause').addEventListener('click', togglePause)
el<HTMLButtonElement>('btn-mute').addEventListener('click', toggleMute)

let lastTime = performance.now()
function frame(now: number): void {
  const dt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000))
  lastTime = now
  update(dt)
  render()
  requestAnimationFrame(frame)
}
requestAnimationFrame(frame)
