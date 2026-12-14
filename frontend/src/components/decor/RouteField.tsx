/** A route passes behind the content, with two independent, uncropped ends. */
function RoutePlot({ end = false }: { end?: boolean }) {
  return (
    <svg className={end ? 'route-plot route-end' : 'route-plot route-start'}
      viewBox="0 0 640 480" fill="none" focusable="false">
      <g transform="translate(288 235) rotate(-24)">
        <g className="route-contours" stroke="currentColor">
          {Array.from({ length: 8 }, (_, index) => (
            <ellipse key={index} rx={93 + index * 29} ry={41 + index * 18}
              opacity={.88 - index * .085} vectorEffect="non-scaling-stroke" />
          ))}
          <path d="M-352 0H376M0-226V206" strokeDasharray="2 7" />
        </g>
      </g>
      <path className="route-track" pathLength={1} stroke="currentColor" strokeWidth="1.35"
        d="M-10 409C66 371 107 321 172 306S236 304 288 235C346 158 370 126 444 136S586 177 814 40" />
      {[[172, 306], [288, 235], [444, 136]].map(([x, y], index) => (
        <g key={x} transform={'translate(' + x + ' ' + y + ')'} className="route-stop">
          {index === 1 ? <circle r="18" stroke="currentColor" strokeDasharray="2 4" /> : null}
          <circle r={index === 1 ? 10 : 7} stroke="currentColor" fill="var(--bg-base)" />
          <circle r={index === 1 ? 5 : 3.5} fill="var(--plot-point)" />
        </g>
      ))}
    </svg>
  )
}

export function RouteField() {
  return (
    <div aria-hidden="true" className="route-field">
      <RoutePlot />
      <RoutePlot end />
    </div>
  )
}
