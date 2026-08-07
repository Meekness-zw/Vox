/**
 * The onboarding brief a client fills in when requesting a bot.
 *
 * Each answer is a narrow, specific question rather than one free-text box, so
 * the bot ends up with facts it can actually answer customers from. The
 * answers are composed into the two stored profile fields (`description` and
 * `services`) under fixed headings, which the bot builder reads back as
 * knowledge — see the `/v1/build` prompt in the Python service.
 */
export type BotBriefAnswers = {
  oneLiner: string;
  customers: string;
  location: string;
  differentiator?: string;
  faqs: string;
  policies?: string;
  neverSay?: string;
  services: string;
  payments: string;
  fulfilment?: string;
  booking: string;
};

/** Answers that materially change whether the bot can serve a customer. */
export const REQUIRED_BRIEF_ANSWERS: Array<[keyof BotBriefAnswers, string]> = [
  ["oneLiner", "what the business does"],
  ["customers", "who your customers are"],
  ["location", "where you operate"],
  ["services", "your services and prices"],
  ["payments", "how customers can pay"],
  ["booking", "how someone books or orders"],
  ["faqs", "the questions customers ask most"],
];

export const MAX_DESCRIPTION = 10_000;
export const MAX_SERVICES = 20_000;

function compose(sections: Array<[string, string | undefined]>) {
  return sections
    .filter(([, body]) => Boolean(body?.trim()))
    .map(([heading, body]) => `${heading}\n${body!.trim()}`)
    .join("\n\n");
}

/**
 * Turns the structured answers into the two labelled documents stored on the
 * company profile. Empty optional answers are dropped rather than left as
 * bare headings, so the bot is never told a section exists but is blank.
 */
export function composeBotBrief(answers: BotBriefAnswers): {
  description: string;
  services: string;
} {
  return {
    description: compose([
      ["WHAT WE DO", answers.oneLiner],
      ["WHO WE SERVE", answers.customers],
      ["WHERE WE OPERATE", answers.location],
      ["WHY CUSTOMERS CHOOSE US", answers.differentiator],
      ["QUESTIONS CUSTOMERS ASK MOST", answers.faqs],
      ["REFUNDS, WARRANTIES AND CANCELLATIONS", answers.policies],
      ["THE BOT MUST NEVER", answers.neverSay],
    ]),
    services: compose([
      ["SERVICES AND PRICES", answers.services],
      ["HOW CUSTOMERS PAY", answers.payments],
      ["DELIVERY OR COLLECTION", answers.fulfilment],
      ["HOW TO BOOK OR ORDER", answers.booking],
    ]),
  };
}
