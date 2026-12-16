import { useId } from 'react'

const constellations = [
  [[240,70],[277,48],[324,61],[347,38],[387,32]],
  [[754,46],[782,28],[820,35],[837,67],[814,86]],
  [[878,166],[925,153],[955,167],[980,140]],
]

function Planet({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return <g transform={`translate(${x} ${y}) rotate(-22) scale(${size})`} stroke="var(--sky-blue)" strokeWidth="1.4">
    <circle r="9" />
    <ellipse rx="18" ry="4" />
  </g>
}

function Stars() {
  return <>
    {constellations.map((points, i) => <g key={i} stroke="var(--sky-blue)" opacity=".8">
      <polyline points={points.map(p => p.join(',')).join(' ')} strokeOpacity=".65" />
      {points.map(([x,y], j) => <circle key={x} cx={x} cy={y} r={j % 3 ? 1.6 : 3}
        fill={j % 3 ? 'var(--sky-blue)' : 'var(--sky-base)'} />)}
    </g>)}
    {[[415,46],[716,28],[389,229],[354,119],[727,224],[531,233],[310,185]].map(([x,y], i) =>
      <path key={x} className="orbit-spark" transform={`translate(${x} ${y}) scale(${i % 2 ? .72 : 1})`}
        style={{ animationDelay: -i * .68 + 's' }} fill={i < 3 ? 'var(--sky-orange)' : 'var(--sky-blue)'}
        d="M0-10Q1 0 8 0Q1 0 0 10Q-1 0-8 0Q-1 0 0-10" />)}
    <Planet x={295} y={109} size={.6} />
    <Planet x={779} y={186} />
  </>
}

export function FlightField() {
  const id = useId()
  const route = 'M-220 715C115 510 315 38 563 156C631 189 866 133 940 84'
  return <svg className="flight-field" viewBox="0 0 1000 260" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id={id}>
        <stop stopColor="var(--ink)" />
        <stop offset=".48" stopColor="var(--ink)" />
        <stop offset="1" stopColor="var(--sky-heading)" />
      </linearGradient>
    </defs>
    <g stroke="var(--sky-blue)" strokeWidth=".8" opacity=".14">
      {Array.from({ length: 10 }, (_, i) =>
        <g key={i} transform={'translate(' + i * 10 + ' 0)'} strokeDasharray={i % 3 ? undefined : '2 6'}>
          <path d="M-245 850 Q103 90 438-40" />
          <path d="M-200 970C322 64 666 323 1130-42" />
        </g>)}
    </g>
    <Stars />
    <g transform="translate(610 130) rotate(-12)">
      <ellipse rx="249" ry="76" stroke="var(--sky-blue)" strokeDasharray="3 7" opacity=".58" />
      <ellipse rx="205" ry="61" stroke="var(--sky-blue)" opacity=".6" />
      <ellipse rx="150" ry="52" stroke="var(--sky-orange)" strokeWidth="1.3" />
      <circle r="98" stroke="var(--sky-blue)" strokeDasharray="1 5" opacity=".7" />
      {[[150,52],[205,61],[249,76]].map(([a,b], i) =>
        <g key={a} transform={`scale(${a} ${b})`}>
          <g className="orbit-spin" style={{ animationDelay: -i * 5 - 8 + 's' }}>
            <ellipse cx="1" rx={2.6/a} ry={2.6/b} fill="var(--sky-orange)" />
            <ellipse cx="-1" rx={2/a} ry={2/b} fill="var(--sky-blue)" />
          </g>
        </g>)}
    </g>
    <g transform="translate(610 130)">
      <image className="orbit-star" href="/brand/v4/study-star.svg" x="-96" y="-96" width="192" height="192" />
    </g>
    <path d={route} stroke="var(--sky-base)" strokeWidth="8" />
    <path d={route} stroke={'url(#' + id + ')'} strokeWidth="3.6" />
    <path fill="var(--sky-heading)" d="M955 74L920 79 937 87 939 104Z" />
    <path stroke="var(--sky-orange)" d="M122 341Q254 241 395 198" />
    <path fill="var(--sky-orange)" d="M405 194L386 193 393 199 392 206Z" />
    <path stroke="var(--sky-blue)" d="M728 204L865 160" />
    <path fill="var(--sky-blue)" d="M871 158L854 157 862 161 860 168Z" />
  </svg>
}

export function SkyFooter() {
  return <svg className="sky-footer" viewBox="0 0 1000 80" fill="none" aria-hidden="true">
    <Planet x={395} y={46} />
    <path stroke="var(--sky-blue)" opacity=".6" d="M630 36L686 54 746 24 786 38 820 20" />
    {[[630,36],[686,54],[746,24],[786,38],[820,20]].map(([x,y]) =>
      <circle key={x} cx={x} cy={y} r="2.5" fill="var(--sky-blue)" />)}
    <path fill="var(--sky-orange)" d="M920 25Q920 35 927 35Q920 35 920 45Q920 35 913 35Q920 35 920 25" />
  </svg>
}
