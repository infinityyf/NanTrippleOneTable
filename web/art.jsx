import { useId } from 'preact/hooks'
const seq = (n) => Array.from({ length: n }, (_, i) => i)
function Stone({ x, y, white, g }) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse rx="25" ry="18" cx="3" cy="6" opacity=".28" />
      <ellipse rx="23" ry="18" cy="1" fill={white ? '#ac9d78' : '#111619'} />
      <ellipse rx="23" ry="18" cy="-4" fill={g(white ? 'ivory' : 'ink')} />
    </g>
  )
}
function Dice({
  x,
  y,
  angle = 0,
  size = 1,
  tint = '#fff8da',
  side = '#cebc96',
  face = '#e7d9b7',
  dot = '#153d36',
}) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${size})`}>
      <path
        d="M-64 -31L0 -65 64 -31 65 43 0 76 -64 42Z"
        fill={side}
        stroke={side}
        strokeWidth="8"
        strokeLinejoin="round"
      />
      <g transform="matrix(.65 .32 0 .76 -65 -32)">
        <rect width="100" height="100" rx="8" fill={face} />
        {[
          [22, 22],
          [78, 78],
          [22, 78],
          [78, 22],
          [50, 50],
        ].map(([cx, cy]) => (
          <circle cx={cx} cy={cy} r="9" fill={dot} />
        ))}
      </g>
      <g transform="matrix(.65 -.32 0 .76 0 0)">
        <rect width="100" height="100" rx="8" fill={side} />
        {[
          [24, 24],
          [76, 76],
        ].map(([cx, cy]) => (
          <circle cx={cx} cy={cy} r="10" fill={dot} />
        ))}
      </g>
      <g transform="matrix(.67 .33 -.67 .33 0 -66)">
        <rect width="100" height="100" rx="9" fill={tint} />
        <circle cx="50" cy="50" r="16" fill={dot} />
      </g>
    </g>
  )
}
function Card({ x, y, angle, suit, value, color, bg = '#fff8dc' }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`}>
      <rect
        x="-74"
        y="-105"
        width="150"
        height="214"
        rx="14"
        fill="#381905"
        opacity=".18"
        transform="translate(4 7)"
      />
      <rect x="-75" y="-107" width="150" height="214" rx="14" fill={bg} />
      <rect
        x="-67"
        y="-99"
        width="134"
        height="198"
        rx="9"
        fill="none"
        stroke={color}
        opacity=".46"
        strokeWidth="1.5"
      />
      {[0, 180].map((r) => (
        <g transform={`rotate(${r})`}>
          <text fill={color} x="-58" y="-63" fontSize="31" fontFamily="Arial" fontWeight="900">
            {value}
          </text>
          <text x="-57" y="-41" fontSize="22" fill={color}>
            {suit}
          </text>
        </g>
      ))}
      <text
        fill={color}
        fontFamily="Segoe UI Symbol, sans-serif"
        font-size="103"
        x="0"
        y="34"
        text-anchor="middle"
      >
        {suit}
      </text>
    </g>
  )
}
function Board({ g }) {
  const spots = [
    [1, 1, 1],
    [2, 1, 0],
    [4, 1, 1],
    [1, 2, 0],
    [2, 2, 1],
    [3, 2, 0],
    [4, 2, 0],
    [5, 2, 1],
    [2, 3, 0],
    [3, 3, 1],
    [4, 3, 1],
    [1, 4, 0],
    [3, 4, 0],
    [4, 4, 1],
    [5, 4, 0],
    [3, 5, 1],
  ]
  return (
    <g>
      <g transform="matrix(1 .29 -.66 .66 139 -9)">
        {[24, 14, 0].map((offset, i) => (
          <rect
            x={offset}
            y={offset}
            width="352"
            height="352"
            rx="15"
            fill={['#874526', '#b46d34', g('wood')][i]}
          />
        ))}
        {seq(7).map((n) => (
          <g stroke="#934c26" strokeWidth="1.4" opacity=".74">
            <line x1={20 + n * 52} x2={20 + n * 52} y1="20" y2="332" />
            <line x1="20" x2="332" y1={20 + n * 52} y2={20 + n * 52} />
          </g>
        ))}
      </g>
      {spots.map(([i, j, w]) => (
        <Stone x={145.8 + 52 * i - 34.32 * j} y={10 + 15.08 * i + 34.32 * j} white={w} g={g} />
      ))}
    </g>
  )
}
export function Art({ kind }) {
  const id = useId().replace(/:/g, '')
  const g = (k) => 'url(#' + id + k + ')'
  const large = kind === 'hero'
  return (
    <svg
      class="art"
      viewBox={large ? '0 0 610 340' : '0 0 380 184'}
      aria-hidden="true"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <radialGradient id={id + 'ink'} cx=".34" cy=".22" r=".8">
          <stop stop-color="#657174" />
          <stop offset=".5" stop-color="#253439" />
          <stop offset="1" stop-color="#0d171a" />
        </radialGradient>
        <radialGradient id={id + 'ivory'} cx=".4" cy=".2" r=".82">
          <stop stop-color="#fff" />
          <stop offset=".62" stop-color="#fff8db" />
          <stop offset="1" stop-color="#d3c9a4" />
        </radialGradient>
        <linearGradient id={id + 'wood'} x1="0" x2=".8" y2="1">
          <stop stop-color="#ffdf8c" />
          <stop offset="1" stop-color="#ec934b" />
        </linearGradient>
        <filter id={id + 'shadow'} x="-40%" y="-50%" width="180%" height="220%">
          <feDropShadow dx="5" dy="13" stdDeviation="9" flood-color="#14120a" flood-opacity=".28" />
        </filter>
      </defs>
      <g fill="none" stroke="#fffad4" opacity=".17">
        {seq(6).map((i) => (
          <circle cx={large ? 355 : 190} cy={large ? 164 : 145} r={(large ? 185 : 103) + i * 17} />
        ))}
      </g>
      {large ? (
        <g filter={g('shadow')}>
          <g transform="translate(102 117) scale(.72)">
            <Board g={g} />
          </g>
          <Card x={274} y={132} angle={-17} suit="♠" value="A" color="#123831" />
          <Card x={394} y={130} angle={13} suit="♦" value="6" color="#fff3cf" bg="#ed674a" />
          <Dice x={455} y={222} angle={14} size={1.07} dot="#17342c" />
          <Dice
            x={192}
            y={234}
            angle={-18}
            size={0.83}
            dot="#143d2b"
            tint="#eaffad"
            face="#c5f36e"
            side="#8bb944"
          />
          <Stone x={319} y={296} white={false} g={g} />
          <Stone x={366} y={292} white={true} g={g} />
        </g>
      ) : kind === 'stones' ? (
        <g transform="translate(27 -8) scale(.78)">
          <Board g={g} />
        </g>
      ) : kind === 'cards' ? (
        <g filter={g('shadow')} transform="translate(16 0) scale(.86)">
          <Card x={107} y={164} angle={-22} value="2" suit="♠" color="#233641" />
          <Card x={211} y={135} angle={-2} value="6" suit="♥" color="#e3503d" />
          <Card x={299} y={164} angle={19} value="4" suit="♣" color="#fff4d2" bg="#143e35" />
        </g>
      ) : (
        <g filter={g('shadow')}>
          <Dice x={102} y={95} angle={-17} size={0.78} />
          <Dice
            x={211}
            y={76}
            angle={10}
            size={0.99}
            tint="#374c49"
            face="#193b37"
            side="#102624"
            dot="#caff81"
          />
          <Dice x={283} y={130} angle={23} size={0.68} />
        </g>
      )}
    </svg>
  )
}
