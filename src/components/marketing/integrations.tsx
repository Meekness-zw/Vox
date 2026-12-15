import { Blocks, CodeXml, Webhook, Pause, Play } from "lucide-react";
import { marks } from "./brand-marks";

const custom = {
  "CRM webhooks": Webhook,
  "Custom sites": CodeXml,
  "Custom APIs": Blocks,
};
type Integration = keyof typeof marks | keyof typeof custom;

const groups: { label: string; items: Integration[] }[] = [
  {
    label: "Works with",
    items: [
      "Google Calendar",
      "WhatsApp",
      "Instagram",
      "Facebook",
      "Messenger",
      "CRM webhooks",
    ],
  },
  {
    label: "Web & apps",
    items: [
      "Shopify",
      "WordPress",
      "Wix",
      "Squarespace",
      "Custom sites",
      "Custom APIs",
    ],
  },
  {
    label: "Powered by",
    items: ["ElevenLabs", "OpenAI", "Twilio", "Supabase", "Stripe", "Resend"],
  },
];

function Mark({ name, copy }: { name: Integration; copy: boolean }) {
  if (
    name === "Custom sites" ||
    name === "CRM webhooks" ||
    name === "Custom APIs"
  ) {
    const Icon = custom[name];
    return <Icon aria-hidden="true" color="var(--av-blue)" strokeWidth={1.8} />;
  }
  const mark = marks[name];
  return (
    <svg
      aria-hidden="true"
      className={name === "Wix" ? "av-wordmark" : undefined}
      viewBox={name === "Wix" ? "0 6 24 12" : "0 0 24 24"}
      fill={mark.hex}
    >
      {!copy && name === "Instagram" && (
        <defs>
          <radialGradient id="av-instagram" cx=".22" cy="1" r="1.1">
            <stop stopColor="#ffdc80" />
            <stop offset=".28" stopColor="#fc8b22" />
            <stop offset=".58" stopColor="#ed176b" />
            <stop offset=".82" stopColor="#b729ad" />
            <stop offset="1" stopColor="#5955d7" />
          </radialGradient>
        </defs>
      )}
      {!copy && name === "Messenger" && (
        <defs>
          <linearGradient id="av-messenger" x1="0" y1="1" x2=".7" y2="0">
            <stop stopColor="#0099ff" />
            <stop offset=".55" stopColor="#7554ff" />
            <stop offset="1" stopColor="#ff5280" />
          </linearGradient>
        </defs>
      )}
      <path
        d={mark.path}
        fill={
          name === "Instagram"
            ? "url(#av-instagram)"
            : name === "Messenger"
              ? "url(#av-messenger)"
              : undefined
        }
      />
      {name === "Google Calendar" && (
        <>
          <path
            fill="#188038"
            d="M0 18.316h5.684V24H1.895A1.895 1.895 0 0 1 0 22.105Z"
          />
          <path fill="#34A853" d="M5.684 18.316h12.632V24H5.684Z" />
          <path fill="#FBBC04" d="M18.316 5.684H24v12.632h-5.684Z" />
          <path fill="#EA4335" d="M18.316 18.316H24L18.316 24Z" />
          <path
            fill="#1967D2"
            d="M18.316 0h3.789A1.895 1.895 0 0 1 24 1.895v3.789h-5.684Z"
          />
        </>
      )}
    </svg>
  );
}

export function Integrations() {
  return (
    <section className="av-integrations" aria-label="Integrations">
      <div className="av-wrap">
        {groups.map(({ label, items }, index) => (
          <div className="av-integration-row" key={label}>
            <div className="av-row-heading">
              <h2>{label}</h2>
              {index === 0 && (
                <label className="av-motion-control">
                  <input
                    type="checkbox"
                    className="sr-only"
                    aria-label="Pause all integration animations"
                  />
                  <Pause aria-hidden="true" />
                  <Play aria-hidden="true" />
                </label>
              )}
            </div>
            <div className="av-logo-track">
              {[false, true].map((copy) => (
                <ul key={String(copy)} aria-hidden={copy || undefined}>
                  {items.map((name) => (
                    <li key={name}>
                      <Mark name={name} copy={copy} />
                      {name === "Wix" ? (
                        <span className="sr-only">{name}</span>
                      ) : (
                        name
                      )}
                    </li>
                  ))}
                </ul>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
