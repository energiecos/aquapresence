/** Overhead view of the pool. Decorative, local and available offline. */
export function Pool() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 560 680"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 size-full"
    >
      <defs>
        <linearGradient id="depth" x1="0" x2="1" y1=".1" y2="1">
          <stop stopColor="#043956" />
          <stop offset=".48" stopColor="#007891" />
          <stop offset="1" stopColor="#14c7c7" />
        </linearGradient>
        <pattern id="tiles" width="31" height="31" patternUnits="userSpaceOnUse">
          <path d="M31 0H0V31" fill="none" stroke="#dcffff" strokeWidth="1" opacity=".19" />
        </pattern>
        <pattern id="water" width="230" height="230" patternUnits="userSpaceOnUse">
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <path
              key={i}
              d={`M-12 ${24 + 38 * i} q 18 -15 43 -2 t 46 2 t 60 0 t 38 1 t 46 0 t 44 2`}
              stroke="#bceff2"
              opacity=".16"
              fill="none"
              strokeWidth={(i % 3) + 1}
            />
          ))}
        </pattern>
        <filter id="ripple" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence
            type="fractalNoise"
            baseFrequency=".025 .039"
            numOctaves="2"
            result="noise"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="noise"
            scale="38"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <linearGradient id="fade" x2="0" y2="1">
          <stop stopColor="#042c49" stopOpacity=".84" />
          <stop offset=".58" stopColor="#042c49" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="560" height="680" fill="url(#depth)" />
      <g transform="rotate(32 280 340)">
        <rect x="-280" y="-180" width="1100" height="1100" fill="url(#tiles)" />
        {[-145, 45, 235, 425, 615].map((x) => (
          <g key={x}>
            <path d={`M${x + 95} 900V-160`} stroke="#063654" opacity=".34" strokeWidth="13" />
            <path d={`M${x + 6} 900V-160`} stroke="#023450" opacity=".3" strokeWidth="9" />
            <path
              d={`M${x} 900V-160`}
              stroke="#fdfcf2"
              opacity=".86"
              strokeWidth="8"
              strokeDasharray="9 1"
            />
            <path
              d={`M${x} 900V-160`}
              stroke={x === 235 ? "#f58a65" : "#074469"}
              strokeWidth="8.5"
              strokeDasharray="49 51"
            />
          </g>
        ))}
        <rect x="-190" y="-120" width="980" height="940" fill="url(#water)" filter="url(#ripple)" />
        {[
          [330, 381],
          [141, 597],
          [518, 491],
        ].map(([x, y], i) => (
          <g key={i} transform={`translate(${x} ${y}) scale(${i === 1 ? -1 : 1} 1)`}>
            <g fill="#eaffff">
              <path
                opacity=".23"
                d="M-22-20Q-34 40-57 167Q-9 112 0 159Q20 118 46 175L19-22Z"
                filter="url(#ripple)"
              />
              <path opacity=".4" d="M-18-9q-19 20-30 75q18-40 39-50M16-12q36 24 48 78Q31 3 19 22" />
              {Array.from({ length: 64 }, (_, n) => (
                <circle
                  key={n}
                  cx={Math.sin(n * 17) * (10 + n * 0.64)}
                  cy={n * 2.35 - 8}
                  r={(n % 4) + 0.6}
                  opacity={0.88 - n / 100}
                />
              ))}
            </g>
            <g transform="translate(6 10)" fill="#03435e" opacity=".44">
              <ellipse rx="18" ry="40" />
              <path d="M-17 1l8-70 2 62 37-21 7 19-17-2-7 11 1 98-30-10Z" />
            </g>
            <path
              fill={i === 2 ? "#ac634c" : "#ffc099"}
              d="M-16-16Q-15-58-4-79L-4-60L-7-11L8-10L39-32L31-58L42-40Q53-27 44-21L17 2L8 27L13 69L22 96L10 93L0 39L-10 89L-16 101L-21 92L-13 30Z"
            />
            <path fill="#072c50" d="M-17-14Q-19 0-12 30L-14 40L11 39L9 25L19-9L14-13Q0 24-11-15Z" />
            <ellipse cy="-19" rx="11" ry="14" fill={i === 0 ? "#ff7957" : "#fefff5"} />
            <path d="M-10-24Q0-18 10-24" stroke="#082a40" strokeWidth="3" fill="none" />
            <path
              d="M-15-56q-6-25 16-28M-30-19q-4 12 0 25M27 27l7 16"
              stroke="#c7ffff"
              strokeWidth="3"
              fill="none"
              strokeLinecap="round"
            />
          </g>
        ))}
      </g>
      <rect width="560" height="680" fill="url(#fade)" />
    </svg>
  );
}
