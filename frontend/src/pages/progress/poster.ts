import type { Translate } from '../../i18n/catalog'

export interface PosterStats {
  username: string
  streak: number
  period: string
  duration: string
  tasks: number
}

async function asset(file: string) {
  const image = new Image()
  image.src = '/brand/v4/' + file
  await image.decode()
  return image
}

export type PosterTheme = 'light' | 'dark'

export async function makePoster(stats: PosterStats, t: Translate, mode: PosterTheme) {
  const dark = mode === 'dark'
  const [logo, qr, star] = await Promise.all([
    asset(dark ? 'wordmark-reverse.svg' : 'wordmark.svg'), asset('repository-qr.png'), asset('study-star.svg'),
    document.fonts.load('600 110px Oswald', 'Учусь Trajectory 123'),
    document.fonts.load('600 48px "Golos Text"', 'Наставник Learn 123'),
  ])
  const canvas = document.createElement('canvas')
  canvas.width = 1080
  canvas.height = 1350
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  const theme = getComputedStyle(document.documentElement)
  const color = (token: string) => theme.getPropertyValue('--' + token).trim()
  const base = color(dark ? 'space-dark' : 'space-light')
  const ink = color(dark ? 'space-night-ink' : 'space-day-ink')
  const accent = color(dark ? 'space-gold' : 'space-wine')
  const blue = color(dark ? 'space-dusk' : 'space-dawn')
  const orange = color(dark ? 'space-amber' : 'space-sun')
  const panel = color(dark ? 'space-panel' : 'space-white')
  const text = (value: string, x: number, y: number, size: number, width: number, fill = ink, display = false) => {
    ctx.fillStyle = fill
    ctx.font = '600 ' + size + 'px ' + (display ? 'Oswald' : '"Golos Text"') + ', sans-serif'
    ctx.fillText(value, x, y, width)
  }
  ctx.fillStyle = base
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(logo, 66, 65, 350, 66)
  ctx.textAlign = 'right'
  text('@' + stats.username, 1010, 112, 36, 535)
  ctx.textAlign = 'left'
  const glow = ctx.createRadialGradient(738, 553, 0, 738, 553, 420)
  glow.addColorStop(0, blue)
  glow.addColorStop(1, base)
  ctx.globalAlpha = .23
  ctx.fillStyle = glow
  ctx.fillRect(0, 142, 1080, 810)
  ctx.fillStyle = blue
  ctx.fillRect(68, 173, 944, 2)
  ctx.strokeStyle = blue
  for (let i = 0; i < 10; i++) {
    ctx.stroke(new Path2D('M0 ' + (815 + i * 18) + ' Q535 310 1090 ' + (325 - 15 * i)))
  }
  ctx.globalAlpha = 1
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = i === 0 ? orange : blue
    ctx.lineWidth = i === 0 ? 2 : 1
    ctx.setLineDash(i === 2 ? [4, 10] : [])
    ctx.beginPath()
    ctx.ellipse(738, 553, 230 + i * 66, 86 + i * 27, -.29, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.setLineDash([])
  ctx.save()
  ctx.translate(738, 553)
  ctx.rotate(-Math.PI / 6)
  ctx.drawImage(star, -181, -181, 362, 362)
  ctx.restore()
  ctx.strokeStyle = blue
  ctx.stroke(new Path2D('M770 309L833 248 892 279 965 230'))
  for (const [x,y] of [[770,309],[833,248],[892,279],[965,230],[498,540],[914,568],[614,713]]) {
    ctx.fillStyle = y > 400 ? orange : blue
    ctx.beginPath()
    ctx.arc(x, y, 4, 0, 2 * Math.PI)
    ctx.fill()
  }
  for (const [x,y] of [[489,398],[987,351],[885,733],[570,792],[390,494]]) {
    ctx.save()
    ctx.translate(x,y)
    ctx.fillStyle = orange
    ctx.fill(new Path2D('M0-16Q1 0 12 0Q1 0 0 16Q-1 0-12 0Q-1 0 0-16'))
    ctx.restore()
  }
  const route = new Path2D('M-42 826 C485 842 436 496 672 592 S947 530 1014 442')
  const line = ctx.createLinearGradient(0, 0, 1014, 0)
  line.addColorStop(0, ink)
  line.addColorStop(1, accent)
  ctx.lineWidth = 19
  ctx.strokeStyle = base
  ctx.stroke(route)
  ctx.lineWidth = 8
  ctx.strokeStyle = line
  ctx.stroke(route)
  ctx.fillStyle = accent
  ctx.fill(new Path2D('M1034 416L984 447L1012 445L1017 469Z'))
  text(t('dashboard.share.intro'), 66, 285, 82, 660, accent, true)
  text(t('dashboard.share.mentor'), 69, 364, 52, 620)
  if (stats.streak > 0) {
    text(String(stats.streak), 57, 606, 235, 400, accent, true)
    text(t('dashboard.share.days', { count: stats.streak }), 70, 680, 51, 355)
  } else {
    text(t('dashboard.share.start'), 66, 570, 68, 408, accent, true)
  }
  ctx.fillStyle = panel
  ctx.beginPath()
  ctx.roundRect(44, 843, 992, 254, 34)
  ctx.fill()
  text(stats.period, 85, 900, 33, 915)
  text(stats.duration, 83, 1000, 84, 450, accent, true)
  text(String(stats.tasks), 585, 1000, 84, 390, accent, true)
  text(t('dashboard.share.time'), 86, 1060, 31, 455)
  text(t('dashboard.report.done'), 585, 1060, 31, 405)
  text(t('dashboard.share.join'), 64, 1253, 73, 700, accent, true)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(qr, 840, 1126, 195, 195)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('PNG unavailable')), 'image/png',
  ))
}
