interface BlackCrabProps {
  className?: string;
  inverted?: boolean;
}

/**
 * Articulated monochrome crab SVG silhouette.
 * Animates carapace bob, blinking stalked eyes, snapping pincer claws,
 * and alternating 6-leg walking gait via CSS keyframes.
 */
export function BlackCrab({ className = "w-44", inverted = false }: BlackCrabProps) {
  const body = inverted ? "#fafafa" : "#0a0a0a";
  const detail = inverted ? "#0a0a0a" : "#ffffff";
  const shadow = inverted ? "rgba(255,255,255,0.16)" : "rgba(10,10,10,0.14)";

  return (
    <svg
      viewBox="0 0 240 140"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      {/* Ground contact shadow */}
      <ellipse cx="120" cy="126" rx="68" ry="6" fill={shadow} />

      <g className="cf-crab-body">
        {/* Left walking legs (3 articulated legs alternating gait) */}
        <g style={{ transformOrigin: "74px 92px" }} className="cf-leg-a">
          <path
            d="M78 88 L46 80 L24 98 L16 116"
            stroke={body}
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="46" cy="80" r="2.2" fill={detail} opacity="0.55" />
        </g>
        <g style={{ transformOrigin: "78px 98px" }} className="cf-leg-b">
          <path
            d="M80 96 L48 96 L28 112 L22 126"
            stroke={body}
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
        <g style={{ transformOrigin: "84px 104px" }} className="cf-leg-a">
          <path
            d="M86 102 L58 108 L44 122 L38 130"
            stroke={body}
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Right walking legs (3 articulated legs alternating gait) */}
        <g style={{ transformOrigin: "166px 92px" }} className="cf-leg-b">
          <path
            d="M162 88 L194 80 L216 98 L224 116"
            stroke={body}
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="194" cy="80" r="2.2" fill={detail} opacity="0.55" />
        </g>
        <g style={{ transformOrigin: "162px 98px" }} className="cf-leg-a">
          <path
            d="M160 96 L192 96 L212 112 L218 126"
            stroke={body}
            strokeWidth="6.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>
        <g style={{ transformOrigin: "156px 104px" }} className="cf-leg-b">
          <path
            d="M154 102 L182 108 L196 122 L202 130"
            stroke={body}
            strokeWidth="6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </g>

        {/* Left articulated pincer arm & snapping claw */}
        <g className="cf-crab-claw-l">
          <path
            d="M78 82 L54 66 L52 44"
            stroke={body}
            strokeWidth="10"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M52 46 C36 42, 26 28, 34 14 C39 24, 48 28, 54 28 C58 20, 62 12, 68 10 C76 22, 74 40, 56 48 Z"
            fill={body}
          />
          <path
            d="M42 26 C46 31, 52 33, 58 30"
            stroke={detail}
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity="0.45"
          />
        </g>

        {/* Right articulated pincer arm & snapping claw */}
        <g className="cf-crab-claw-r">
          <path
            d="M162 82 L186 66 L188 44"
            stroke={body}
            strokeWidth="10"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M188 46 C204 42, 214 28, 206 14 C201 24, 192 28, 186 28 C182 20, 178 12, 172 10 C164 22, 166 40, 184 48 Z"
            fill={body}
          />
          <path
            d="M198 26 C194 31, 188 33, 182 30"
            stroke={detail}
            strokeWidth="1.6"
            strokeLinecap="round"
            opacity="0.45"
          />
        </g>

        {/* Eye stalks */}
        <path d="M104 64 L99 48" stroke={body} strokeWidth="5.5" strokeLinecap="round" />
        <path d="M136 64 L141 48" stroke={body} strokeWidth="5.5" strokeLinecap="round" />
        <g className="cf-eye">
          <circle cx="98" cy="45" r="5.5" fill={body} />
          <circle cx="98" cy="44.5" r="2.1" fill={detail} />
          <circle cx="142" cy="45" r="5.5" fill={body} />
          <circle cx="142" cy="44.5" r="2.1" fill={detail} />
        </g>

        {/* Main carapace shell with crisp etched monochrome ridges */}
        <path
          d="M72 86 C72 64, 92 54, 120 54 C148 54, 168 64, 168 86 C168 106, 148 114, 120 114 C92 114, 72 106, 72 86 Z"
          fill={body}
        />
        {/* Side carapace spines */}
        <path d="M74 78 L64 74 L73 86 Z" fill={body} />
        <path d="M166 78 L176 74 L167 86 Z" fill={body} />

        {/* Subtle geometric shell highlights */}
        <path
          d="M92 70 C102 62, 138 62, 148 70"
          stroke={detail}
          strokeWidth="1.8"
          strokeLinecap="round"
          opacity="0.32"
        />
        <path
          d="M88 86 C98 92, 142 92, 152 86"
          stroke={detail}
          strokeWidth="1.4"
          strokeLinecap="round"
          opacity="0.22"
        />
        <path
          d="M110 100 C115 103, 125 103, 130 100"
          stroke={detail}
          strokeWidth="1.5"
          strokeLinecap="round"
          opacity="0.35"
        />
      </g>
    </svg>
  );
}
