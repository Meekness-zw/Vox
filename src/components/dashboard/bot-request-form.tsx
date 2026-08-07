"use client";

import { useActionState, useState } from "react";
import { Loader2, Send } from "lucide-react";
import { submitBotRequest } from "@/app/(dashboard)/dashboard/request-bot/actions";
import { Button } from "@/components/ui/button";
import { Input, Label, Textarea } from "@/components/ui/input";
import { BusinessScheduleFields } from "@/components/dashboard/business-schedule-fields";

/**
 * Onboarding brief for a new bot. The questions are deliberately narrow: a
 * single "tell us about your business" box produces prose the bot cannot
 * answer customers from, so each field asks for one concrete fact and shows a
 * worked example of a good answer.
 */
export function BotRequestForm() {
  const [state, action, pending] = useActionState(submitBotRequest, {});
  return (
    <form action={action} className="space-y-8">
      <Section
        title="1. The business"
        blurb="This teaches the bot who it is speaking for."
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name" name="businessName" max={120}
            placeholder="Moyo Auto Care" />
          <Field label="Industry" name="industry" max={120}
            placeholder="Motor vehicle repairs" />
        </div>
        <Area label="In one sentence, what does your business do?" name="oneLiner" rows={2} max={300}
          help="Keep it to one sentence. The bot uses this to introduce you."
          example="We service and repair petrol and diesel vehicles for private owners in Harare."
          placeholder="We…" />
        <Area label="Who are your customers?" name="customers" rows={2} max={500}
          help="Be specific about who you serve. It changes how the bot speaks and what it offers."
          example="Private car owners, small fleet operators, and taxi drivers in and around Harare."
          placeholder="Our customers are…" />
        <Area label="Where do you operate?" name="location" rows={2} max={500}
          help="Physical address customers can visit, plus the areas you cover. Customers ask this constantly."
          example="Workshop at 42 Samora Machel Ave, Harare. We collect and deliver within Harare CBD, Avondale, and Borrowdale."
          placeholder="Our address is… We serve…" />
        <Area label="Why do customers choose you over competitors?" name="differentiator" rows={2} max={700} optional
          help="The bot uses this to answer 'why should I use you?' without inventing claims."
          example="Same-day service on most repairs, 6-month warranty on parts and labour, and free collection in the CBD."
          placeholder="Customers choose us because…" />
      </Section>

      <Section
        title="2. What you sell"
        blurb="Without prices and a way to buy, the bot can describe your work but never close a sale."
      >
        <Area label="Your services with prices" name="services" rows={7} max={12_000}
          help="One service per line with a price or range. Say if a price is an estimate, and note anything that changes it."
          example={"Full service (small car) — from $80, takes about 3 hours\nBrake pad replacement — $45 per axle, parts extra\nEngine diagnostics — $25, waived if you book the repair with us\nClutch replacement — $250–$400 depending on model"}
          placeholder="Service — price — conditions (one per line)" />
        <Area label="How can customers pay?" name="payments" rows={2} max={600}
          help="List every method you accept. This is one of the most common questions and the bot must never guess."
          example="EcoCash, USD cash, bank transfer (ZB Bank), and swipe. 50% deposit on repairs over $200."
          placeholder="We accept…" />
        <Area label="How do customers receive the work or goods?" name="fulfilment" rows={2} max={800} optional
          help="Collection, delivery, turnaround times, and any charges."
          example="Collection from the workshop, or free delivery within Harare CBD. Most repairs are same-day; parts orders take 2–3 days."
          placeholder="Customers collect / we deliver…" />
        <Area label="How does someone book or place an order?" name="booking" rows={3} max={1_000}
          help="The exact steps. This is the path the bot will walk every customer down, so spell it out."
          example="Send us the car make, model, year, and the problem. We confirm a slot and a price estimate, then you drop the car off. No deposit needed for bookings under $200."
          placeholder="Step 1… Step 2…" />
      </Section>

      <Section
        title="3. What customers actually ask"
        blurb="The single most useful section. These become the bot's ready answers."
      >
        <Area label="The questions customers ask most, with your answers" name="faqs" rows={8} max={4_000}
          help="Aim for five or more. Write the question, then your real answer on the next line."
          example={"Q: Do you work on Toyota Hiace?\nA: Yes, we service all Toyota models including Hiace and Quantum.\n\nQ: Can I wait while it is done?\nA: Yes, we have a waiting area with wifi. Most services take 2–3 hours.\n\nQ: Do you give a warranty?\nA: Yes, 6 months on parts and labour."}
          placeholder={"Q: …\nA: …"} />
        <Area label="Refunds, warranties, and cancellations" name="policies" rows={3} max={1_500} optional
          help="State the rule plainly. Without it the bot has to refuse these questions."
          example="6-month warranty on parts and labour. No refunds on completed work, but we re-do faulty repairs free. Cancel a booking any time before we start."
          placeholder="Our policy is…" />
        <Area label="What must the bot never say or promise?" name="neverSay" rows={3} max={1_000} optional
          help="Your guardrails. Anything here becomes a hard rule the bot will not break."
          example="Never quote a final price for engine or gearbox work before inspection. Never promise same-day completion for gearbox jobs. Never give a competitor's price."
          placeholder="Never…" />
      </Section>

      <Section title="4. Opening hours" blurb="The bot answers 'are you open?' from this and books only inside these hours.">
        <BusinessScheduleFields />
      </Section>

      <Section title="5. Contact numbers" blurb="Used for routing calls and messages, and for handing over to a person.">
        <div className="grid gap-4 sm:grid-cols-2">
          <PhoneField name="companyPhone" label="Public company number" />
          <PhoneField name="transferPhone" label="Number to transfer customers to" />
          <PhoneField name="whatsappPhone" label="WhatsApp business number" />
        </div>
      </Section>

      <Section title="6. How the bot should behave" blurb="Tone, language, and when a human takes over.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Languages" name="languages" max={200}
            placeholder="English and Shona" />
          <Field label="Personality" name="tone" max={1_000}
            placeholder="Warm, patient, straight-talking" />
        </div>
        <Area label="When should the bot hand over to a person?" name="escalation" rows={3} max={2_000}
          help="Name the situations. Anything you list here stops the AI and alerts your team."
          example="Hand over for complaints, accident damage, insurance claims, or any quote above $500. Also hand over whenever the customer asks for a person."
          placeholder="Hand over when…" />
        <fieldset>
          <legend className="text-sm font-medium">Where should the bot work?</legend>
          <div className="mt-2 flex flex-wrap gap-4 text-sm">
            {["WhatsApp", "Website chat", "Phone calls", "SMS"].map((channel) => (
              <label key={channel} className="flex items-center gap-2">
                <input type="checkbox" name="channels" value={channel} defaultChecked={channel === "WhatsApp"} />
                {channel}
              </label>
            ))}
          </div>
        </fieldset>
      </Section>

      {state.error && <p className="text-sm text-danger">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
        Send to Vox for review
      </Button>
    </form>
  );
}

function Section({ title, blurb, children }: {
  title: string; blurb: string; children: React.ReactNode;
}) {
  return (
    <fieldset className="space-y-4 rounded-xl border p-4 sm:p-5">
      <legend className="px-1 text-sm font-semibold">{title}</legend>
      <p className="-mt-1 text-sm text-muted-foreground">{blurb}</p>
      {children}
    </fieldset>
  );
}

const codes = [["ZW","+263"],["ZA","+27"],["BW","+267"],["ZM","+260"],["MZ","+258"],["GB","+44"],["US/CA","+1"]];
function PhoneField({ name, label }: { name: string; label: string }) {
  const [code, setCode] = useState("+263");
  const [number, setNumber] = useState("");
  return <div className="space-y-1.5"><Label>{label}</Label><div className="flex gap-2">
    <select value={code} onChange={e => setCode(e.target.value)} className="rounded-md border bg-background px-2 text-sm">{codes.map(([country,c]) => <option key={country} value={c}>{country} {c}</option>)}</select>
    <Input value={number} onChange={e => setNumber(e.target.value.replace(/\D/g,""))} inputMode="tel" placeholder="771234567" required />
    <input type="hidden" name={name} value={`${code}${number}`} />
  </div></div>;
}

function Field({ label, name, placeholder, max }: {
  label: string; name: string; placeholder: string; max: number;
}) {
  return <div className="space-y-1.5">
    <Label htmlFor={name}>{label}</Label>
    <Input id={name} name={name} placeholder={placeholder} maxLength={max} required />
  </div>;
}

function Area({ label, name, placeholder, help, example, rows = 4, max, optional }: {
  label: string; name: string; placeholder: string; help?: string; example?: string;
  rows?: number; max: number; optional?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={name}>
        {label}
        {optional && <span className="ml-2 text-xs font-normal text-muted-foreground">Optional</span>}
      </Label>
      {help && <p className="text-xs text-muted-foreground">{help}</p>}
      <Textarea id={name} name={name} placeholder={placeholder} rows={rows} maxLength={max} required={!optional} />
      {example && (
        <details className="text-xs text-muted-foreground">
          <summary className="cursor-pointer select-none hover:text-foreground">See a good example</summary>
          <pre className="mt-1 whitespace-pre-wrap rounded-md bg-muted p-2 font-sans">{example}</pre>
        </details>
      )}
    </div>
  );
}
