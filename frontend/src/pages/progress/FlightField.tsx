import { useId } from 'react'

const routes = [
  'M-60 980 C310 812 495 143 714 322 S945 585 1190 193',
  'M220 1030 C530 670 670 307 822 465 S1100 700 1350 250',
  'M370 1020 C620 650 690 570 850 700 S1140 870 1470 390',
]

export function FlightField() {
  const marker = useId()
  return <svg className="flight-field" viewBox="0 0 1500 1000" preserveAspectRatio="none" fill="none" aria-hidden="true">
    <defs>
      <marker id={marker} viewBox="0 0 10 10" refX="8" refY="5" markerWidth="4" markerHeight="4" orient="auto">
        <path d="M0 0 10 5 0 10 2 5Z" fill="currentColor" />
      </marker>
    </defs>
    {routes.map((d, index) => <g key={d} stroke="currentColor">
      {[-24, 24].map(offset => <path key={offset} d={d} transform={'translate(0 ' + offset + ')'} opacity=".55" strokeWidth="1.5" />)}
      <path d={d} strokeWidth="10" markerEnd={'url(#' + marker + ')'} />
      <path className="flight-trace" d={d} strokeWidth="14" strokeLinecap="round" pathLength="1"
        style={{ animationDelay: index * .42 + 's' }} />
    </g>)}
    {routes.map((d, index) => <g className="flight-tip" key={d} fill="currentColor">
      <path d="M22 0 -18 -19 -10 0 -18 19Z">
        <animateMotion path={d} rotate="auto" begin={index * .42 + 's'} dur="3.5s" fill="freeze" />
      </path>
    </g>)}
  </svg>
}
