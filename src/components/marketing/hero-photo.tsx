import Image from "next/image";

/** A ribbon of closely spaced paths, drawn in the same coordinate space as the portrait. */
export function VoiceRibbon() {
  return (
    <svg
      aria-hidden="true"
      className="av-ribbon"
      viewBox="0 0 900 240"
      preserveAspectRatio="none"
      fill="none"
    >
      <defs>
        <linearGradient id="voice-ink">
          <stop stopColor="#215bff" stopOpacity="0" />
          <stop offset=".17" stopColor="#1553ff" />
          <stop offset=".55" stopColor="#517eff" />
          <stop offset="1" stopColor="#124fff" />
        </linearGradient>
      </defs>
      <g stroke="url(#voice-ink)" strokeWidth="1.35">
        {Array.from({ length: 36 }, (_, i) => {
          const t = i / 35;
          return (
            <path
              key={i}
              d={`M-5 145 C130 ${155 - 110 * t} 168 ${186 + 66 * t} 281 137 S423 ${25 + 220 * t} 501 ${118 + 11 * t} S640 ${209 - 286 * t} 745 85 S860 ${172 + 98 * t} 940 ${105 - 82 * t}`}
            />
          );
        })}
      </g>
    </svg>
  );
}

export function HeroPhoto() {
  return (
    <div className="av-art" aria-hidden="true">
      <Image
        src="/auvryx-voice.webp"
        alt=""
        width={1254}
        height={1254}
        priority
        unoptimized
      />
      <VoiceRibbon />
    </div>
  );
}
