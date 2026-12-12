import type { Metadata } from "next";
import { ContactLink, LegalPage } from "@/components/marketing/legal-page";
import { getMetaDataDeletion } from "@/lib/meta-data-deletion";

export const metadata: Metadata = {
  title: "Data deletion",
  alternates: { canonical: "/data-deletion" },
  description: "Check the status of a data deletion request, or ask for your data to be deleted.",
};
export const dynamic = "force-dynamic";

export default async function DataDeletionPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  const { code } = await searchParams;
  const request = code ? await getMetaDataDeletion(code).catch(() => null) : null;
  const status = code
    ? request
      ? <p className="rounded-lg border p-4 text-foreground">
          Request <strong>{request.code}</strong> was completed on {new Date(request.completedAt).toUTCString()}.{" "}
          {request.connectionsRemoved
            ? `${request.connectionsRemoved} connected ${request.connectionsRemoved === 1 ? "account was" : "accounts were"} disconnected and the access erased.`
            : "Auvryx held no connected accounts for you."}
        </p>
      : <p className="rounded-lg border p-4 text-foreground">We could not find that confirmation code. Check it was copied in full, or email <ContactLink />.</p>
    : null;
  return (
    <LegalPage
      eyebrow="Legal"
      title="Data deletion"
      intro="How to remove the information Auvryx holds about you."
      sections={[
        ...(status ? [{ heading: "Your request", body: status }] : []),
        {
          heading: "If you connected Facebook or Instagram",
          body: <>
            <p>Disconnect the account in Growth Studio, or remove Auvryx under Settings, then Apps and websites, in Facebook. Either way the access token is erased straight away and messages stop being answered.</p>
            <p>If you request deletion through Facebook, you will get a confirmation code. Open this page from the link Facebook gives you to see its status.</p>
          </>,
        },
        {
          heading: "Anything else",
          body: <p>To delete a client account, or if you messaged a business that uses Auvryx and want your conversation removed, email <ContactLink /> with the business name and the phone number or account you used. We reply within 30 days.</p>,
        },
      ]}
    />
  );
}
