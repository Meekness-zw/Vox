import type { Metadata } from "next";
import { DemoExperience } from "@/components/chat/demo-experience";

export const metadata: Metadata = {
  title: "Try Auvryx AI",
  alternates: { canonical: "/demo" },
  openGraph: { title: "Meet your AI business assistant", url: "/demo" },
  description:
    "Ask Auvryx about delegated tasks, reporting, customer support and plans in a three-minute voice or text conversation.",
};
export default function DemoPage() {
  return <DemoExperience />;
}
