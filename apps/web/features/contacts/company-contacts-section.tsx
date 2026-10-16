import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { ApiError } from "@/lib/api/errors";
import { listCompanyContacts } from "./api";
import { mailtoHref } from "./contact-row";

/** How many contacts the company page lists before pointing at the full list. */
export const COMPANY_CONTACTS_LIMIT = 10;

const LINK = "underline underline-offset-4";

/**
 * The contacts of one company, on the company detail page. A failed fetch renders an inline
 * message inside this section only, so the rest of the page still shows.
 */
export async function CompanyContactsSection({
  orgId,
  companyId,
  canWrite,
}: {
  orgId: string;
  companyId: string;
  canWrite: boolean;
}) {
  let items: Awaited<ReturnType<typeof listCompanyContacts>>["items"] | null = null;
  let requestId: string | undefined;
  try {
    items = (await listCompanyContacts(orgId, companyId, COMPANY_CONTACTS_LIMIT)).items;
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    requestId = error.requestId;
  }

  const listHref = `/app/contacts?companyId=${encodeURIComponent(companyId)}`;
  const newHref = `/app/contacts/new?companyId=${encodeURIComponent(companyId)}`;

  return (
    <section aria-labelledby="company-contacts-heading" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="company-contacts-heading" className="text-lg font-semibold">
          Contacts
        </h2>
        <div className="flex flex-wrap items-center gap-3">
          {items !== null && items.length > 0 ? (
            <Link
              href={listHref}
              className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
            >
              View all
            </Link>
          ) : null}
          {canWrite ? (
            <Link href={newHref} className={buttonVariants({ variant: "outline", size: "lg" })}>
              Add contact
            </Link>
          ) : null}
        </div>
      </div>

      {items === null ? (
        <p role="alert" className="rounded-xl border border-border p-4 text-sm text-destructive">
          We could not load the contacts at this company. Reload the page to try again.
          {requestId === undefined ? "" : ` (Reference: ${requestId})`}
        </p>
      ) : items.length === 0 ? (
        <p className="rounded-xl border border-border p-4 text-sm text-muted-foreground">
          No contacts at this company yet.
        </p>
      ) : (
        <ul className="flex flex-col divide-y divide-border rounded-xl border border-border">
          {items.map((contact) => {
            const mailto = mailtoHref(contact.email);
            return (
              <li key={contact.id} className="flex flex-col gap-0.5 p-4 text-sm">
                <Link
                  href={`/app/contacts/${contact.id}`}
                  className="w-fit font-medium underline-offset-4 hover:underline [overflow-wrap:anywhere]"
                >
                  {contact.fullName}
                </Link>
                {contact.jobTitle === null ? null : (
                  <span className="text-muted-foreground [overflow-wrap:anywhere]">
                    {contact.jobTitle}
                  </span>
                )}
                {contact.email === null || mailto === null ? null : (
                  <a href={mailto} className={`${LINK} w-fit [overflow-wrap:anywhere]`}>
                    {contact.email}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
