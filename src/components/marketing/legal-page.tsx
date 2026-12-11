import { PageHero } from "@/components/marketing/page-hero";

/** Contact for privacy and legal questions; the same address as the footer. */
export const LEGAL_CONTACT_EMAIL = "meeknesskaboti@gmail.com";
/** Change when the policy changes; shown at the top of both documents. */
export const LEGAL_UPDATED = "11 December 2026";

export function LegalPage({ eyebrow, title, intro, sections }: {
  eyebrow: string;
  title: string;
  intro: React.ReactNode;
  sections: { heading: string; body: React.ReactNode }[];
}) {
  return (
    <>
      <PageHero eyebrow={eyebrow} title={title}>{intro}</PageHero>
      <section className="mx-auto max-w-3xl px-6 py-16">
        <p className="text-sm text-muted-foreground">Last updated {LEGAL_UPDATED}</p>
        <div className="mt-8 space-y-10">
          {sections.map((section) => (
            <div key={section.heading}>
              <h2 className="text-xl font-semibold">{section.heading}</h2>
              <div className="mt-3 space-y-3 text-sm leading-relaxed text-muted-foreground [&_li]:ml-5 [&_li]:list-disc [&_ul]:space-y-1.5">
                {section.body}
              </div>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

export function ContactLink() {
  return <a className="font-medium text-foreground underline" href={`mailto:${LEGAL_CONTACT_EMAIL}`}>{LEGAL_CONTACT_EMAIL}</a>;
}
