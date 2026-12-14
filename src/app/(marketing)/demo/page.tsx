import type { Metadata } from "next";
import { AudioLines } from "lucide-react";
import { DemoExperience } from "@/components/chat/demo-experience";

export const metadata: Metadata = {
  title: "Live demo",
  alternates: { canonical: "/demo" },
  openGraph: { title: "Talk to an Auvryx AI agent", url: "/demo" },
  description:
    "Talk to a live Auvryx AI voice agent in your browser, or chat with it. It is trained on a sample dental practice knowledge base.",
};

export default function DemoPage() {
  return (
    <section className="av-demo">
      <div className="av-wrap">
        <div>
          <p className="av-label">
            <AudioLines aria-hidden="true" /> Live demo
          </p>
          <h1>
            Say <em>hello.</em>
          </h1>
          <p className="av-copy">
            Ask the AI receptionist at our sample dental clinic about prices,
            hours or booking a checkup.
          </p>
          <p className="av-copy">
            Allow microphone access to talk, or choose Chat to type.
          </p>
        </div>
        <div className="av-console">
          <DemoExperience />
        </div>
      </div>
    </section>
  );
}
