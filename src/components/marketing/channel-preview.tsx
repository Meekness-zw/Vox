"use client";

import { useState } from "react";
import {
  Phone,
  MessagesSquare,
  MessageCircle,
  MessageSquareText,
  CalendarCheck,
  Clock,
  CircleCheck,
  UserRound,
} from "lucide-react";

const channels = [
  {
    name: "Phone",
    icon: Phone,
    customer: "Could I book a consultation for Friday morning?",
    reply: "I have 9 or 11 on Friday. Which works better for you?",
    follow: "Nine would be great, thanks.",
    result: "Consultation booked",
    detail: "Friday, 9:00 am",
    mark: CalendarCheck,
  },
  {
    name: "WhatsApp",
    icon: MessageCircle,
    customer: "Mhoroi, munovhura nguvai mangwana?",
    reply: "Mhoroi! Mangwana tinovhura na8 mangwanani.",
    follow: "Ndatenda!",
    result: "Opening hours shared",
    detail: "Answered in Shona",
    mark: Clock,
  },
  {
    name: "Web chat",
    icon: MessagesSquare,
    customer: "Can someone help me with a payment?",
    reply:
      "Of course. I’ll pass you over to our billing team. Is this about a recent visit?",
    follow: "Yes, I came in last week.",
    result: "Sent to the billing team",
    detail: "Conversation history included",
    mark: UserRound,
  },
  {
    name: "SMS",
    icon: MessageSquareText,
    customer: "Where should I park for my appointment?",
    reply:
      "There’s free parking behind our office. Take the first left after the main entrance.",
    follow: "Perfect, see you soon.",
    result: "Directions shared",
    detail: "Answered from the company’s FAQs",
    mark: CircleCheck,
  },
];

export function ChannelPreview() {
  const [selected, setSelected] = useState(0);
  const c = channels[selected];
  return (
    <div className="av-preview">
      <div
        className="av-selector"
        role="group"
        aria-label="Choose an example conversation"
      >
        {channels.map(({ name, icon: Icon }, i) => (
          <button
            type="button"
            key={name}
            aria-pressed={i === selected}
            onClick={() => setSelected(i)}
          >
            <Icon />
            {name}
          </button>
        ))}
      </div>
      <div className="av-thread" aria-live="polite" aria-atomic="true">
        <div key={c.name}>
          <p>{c.customer}</p>
          <p>{c.reply}</p>
          <p>{c.follow}</p>
          <div className="av-receipt">
            <c.mark />
            <div>
              <strong>{c.result}</strong>
              <span>{c.detail}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
