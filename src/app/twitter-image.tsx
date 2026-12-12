import { ImageResponse } from "next/og";

/** The preview picture when an Auvryx link is shared (WhatsApp, LinkedIn, X, Facebook). */
export const alt = "Auvryx: the AI receptionist that answers every call, chat and message";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center",
          padding: "80px", background: "linear-gradient(135deg, #0a0a0a 0%, #1b2233 60%, #26344f 100%)", color: "#ffffff",
        }}
      >
        <div style={{ fontSize: 92, letterSpacing: 22, fontWeight: 600 }}>AUVRYX</div>
        <div style={{ marginTop: 28, fontSize: 46, lineHeight: 1.2, maxWidth: 980, color: "#e8ecf4" }}>
          The AI receptionist that answers every call, chat and message, 24/7.
        </div>
        <div style={{ marginTop: 36, fontSize: 28, color: "#9fb0cc" }}>
          Calls · WhatsApp · Website chat · SMS · Bookings · Business AI
        </div>
      </div>
    ),
    size,
  );
}
