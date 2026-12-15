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

export async function makePoster(stats: PosterStats, t: Translate) {
  const [logo, qr] = await Promise.all([
    asset('wordmark-reverse.svg'), asset('repository-qr.png'),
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
  const navy = color('brand-navy')
  const cream = color('brand-parchment')
  const wine = color('brand-burgundy')
  const text = (value: string, x: number, y: number, size: number, width: number, ink = cream, display = false) => {
    ctx.fillStyle = ink
    ctx.font = '600 ' + size + 'px ' + (display ? 'Oswald' : '"Golos Text"') + ', sans-serif'
    ctx.fillText(value, x, y, width)
  }
  ctx.fillStyle = navy
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(logo, 66, 65, 350, 66)
  ctx.textAlign = 'right'
  text('@' + stats.username, 1010, 112, 36, 535)
  ctx.textAlign = 'left'
  ctx.strokeStyle = cream
  ctx.globalAlpha = .26
  ctx.fillStyle = cream
  ctx.fillRect(68, 173, 944, 2)
  for (let radius = 72; radius <= 342; radius += 30) {
    ctx.beginPath()
    ctx.arc(878, 513, radius, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.globalAlpha = 1
  ctx.fillStyle = wine
  ctx.beginPath()
  ctx.arc(878, 513, 157, 0, Math.PI * 2)
  ctx.fill()
  ctx.strokeStyle = cream
  ctx.lineWidth = 19
  ctx.stroke()
  const curve = new Path2D('M-25 825 C430 786 526 883 730 519 S787 1000 1023 278')
  ctx.lineCap = 'round'
  ctx.lineWidth = 46
  ctx.strokeStyle = navy
  ctx.stroke(curve)
  ctx.lineWidth = 21
  ctx.strokeStyle = cream
  ctx.stroke(curve)
  ctx.fillStyle = cream
  ctx.fill(new Path2D('M1038 229 L975 296 L1022 283 L1050 321 Z'))
  text(t('dashboard.share.intro'), 66, 293, 85, 685, cream, true)
  text(t('dashboard.share.mentor'), 69, 377, 56, 613)
  if (stats.streak > 0) {
    text(String(stats.streak), 57, 644, 265, 530, cream, true)
    text(t('dashboard.share.days', { count: stats.streak }), 71, 728, 58, 510)
  } else {
    text(t('dashboard.share.start'), 66, 609, 91, 510, cream, true)
  }
  text(stats.period, 68, 910, 34, 948)
  text(stats.duration, 66, 1022, 88, 475, cream, true)
  text(String(stats.tasks), 600, 1022, 88, 390, cream, true)
  text(t('dashboard.share.time'), 69, 1082, 32, 479)
  text(t('dashboard.report.done'), 600, 1082, 32, 410)
  ctx.fillStyle = cream
  ctx.fillRect(0, 1130, 1080, 220)
  text(t('dashboard.share.join'), 64, 1267, 76, 745, wine, true)
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(qr, 840, 1142, 195, 195)
  return new Promise<Blob>((resolve, reject) => canvas.toBlob(
    blob => blob ? resolve(blob) : reject(new Error('PNG unavailable')), 'image/png',
  ))
}
