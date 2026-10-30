"use client";

import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import type { ReactNode } from "react";
import type { Contact, Member } from "@atlas/contracts";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { DetailField as Field, DetailTime as When } from "@/components/detail-parts";
import { EntityActions } from "@/components/entity-actions";
import { Badge } from "@/components/ui/badge";
import { setContactArchived } from "./actions";
import { ContactForm } from "./contact-form";
import { mailtoHref, telHref } from "./contact-row";

interface ContactDetailProps {
  orgId: string;
  contact: Contact;
  ownerName: string;
  members: Member[];
  currentUserId: string;
  canWrite: boolean;
  /** Set by the redirect after creating, e.g. "Contact created". */
  initialNotice: string;
  /** Server-rendered section below the fields (the contact's deals). */
  dealsSection?: ReactNode;
  /** Server-rendered section below the deals (the contact's tasks). */
  tasksSection?: ReactNode;
  /** The activity timeline (server-rendered, behind Suspense), below the tasks. */
  timelineSection?: ReactNode;
}

const LINK = "underline underline-offset-4";

/** The contact header and fields, with inline edit and archive/unarchive. */
export function ContactDetail({
  orgId,
  contact,
  ownerName,
  members,
  currentUserId,
  canWrite,
  initialNotice,
  dealsSection,
  tasksSection,
  timelineSection,
}: ContactDetailProps) {
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState(initialNotice);
  const [confirming, setConfirming] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const archived = contact.archivedAt !== null;
  const mailto = mailtoHref(contact.email);
  const tel = telHref(contact.phone);

  // The notice comes from the URL after a redirect; drop it from the address bar so a reload
  // does not repeat it.
  useEffect(() => {
    if (initialNotice !== "") window.history.replaceState(null, "", `/app/contacts/${contact.id}`);
  }, [initialNotice, contact.id]);

  function toggleArchive() {
    setActionError(undefined);
    startTransition(async () => {
      const result = await setContactArchived(orgId, contact.id, !archived, contact.version);
      setConfirming(false);
      if (result.ok) {
        setNotice(archived ? "Contact unarchived" : "Contact archived");
      } else {
        setNotice("");
        setActionError(result.formError ?? "Something went wrong. Please try again.");
      }
    });
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
      <Link
        href="/app/contacts"
        className="inline-flex min-h-10 w-fit items-center text-sm font-medium underline underline-offset-4"
      >
        Back to contacts
      </Link>

      <p
        role="status"
        className="rounded-lg border border-border bg-muted px-3 py-2 text-sm empty:hidden"
      >
        {notice}
      </p>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-2xl font-semibold tracking-tight [overflow-wrap:anywhere]">
            {contact.fullName}
          </h1>
          {archived ? <Badge variant="secondary">Archived</Badge> : null}
        </div>
        {canWrite && !editing ? (
          <EntityActions
            archived={archived}
            onEdit={() => {
              setNotice("");
              setActionError(undefined);
              setEditing(true);
            }}
            onArchive={() => {
              setActionError(undefined);
              setConfirming(true);
            }}
          />
        ) : null}
      </div>

      <div role="alert" className="text-sm text-destructive empty:hidden">
        {actionError}
      </div>

      {editing ? (
        <section aria-labelledby="edit-heading" className="rounded-xl border border-border p-4">
          <h2 id="edit-heading" className="mb-4 text-lg font-semibold">
            Edit contact
          </h2>
          <ContactForm
            mode="edit"
            orgId={orgId}
            contact={contact}
            members={members}
            currentUserId={currentUserId}
            announce={setNotice}
            onCancel={() => {
              setEditing(false);
            }}
            onDone={() => {
              setEditing(false);
              setNotice("Changes saved");
            }}
          />
        </section>
      ) : (
        <dl className="grid grid-cols-1 gap-4 rounded-xl border border-border p-4 sm:grid-cols-2">
          <Field label="Company">
            {contact.company === null ? (
              "None"
            ) : (
              <span className="flex flex-wrap items-center gap-2">
                <Link href={`/app/companies/${contact.company.id}`} className={LINK}>
                  {contact.company.name}
                </Link>
                {contact.company.archived ? <Badge variant="secondary">Archived</Badge> : null}
              </span>
            )}
          </Field>
          <Field label="Job title">{contact.jobTitle ?? "Not set"}</Field>
          <Field label="Email">
            {contact.email === null ? (
              "Not set"
            ) : mailto === null ? (
              contact.email
            ) : (
              <a href={mailto} className={LINK}>
                {contact.email}
              </a>
            )}
          </Field>
          <Field label="Phone">
            {contact.phone === null ? (
              "Not set"
            ) : tel === null ? (
              contact.phone
            ) : (
              <a href={tel} className={LINK}>
                {contact.phone}
              </a>
            )}
          </Field>
          <Field label="Owner">{ownerName}</Field>
          <Field label="Created">
            <When value={contact.createdAt} />
          </Field>
          <Field label="Last updated">
            <When value={contact.updatedAt} />
          </Field>
          <Field label="Notes" className="sm:col-span-2">
            <span className="whitespace-pre-wrap">{contact.notes ?? "Not set"}</span>
          </Field>
        </dl>
      )}

      {dealsSection}

      {tasksSection}

      {timelineSection}

      <ConfirmDialog
        open={confirming}
        onOpenChange={(open) => {
          if (!open && !pending) setConfirming(false);
        }}
        title={archived ? `Unarchive ${contact.fullName}?` : `Archive ${contact.fullName}?`}
        description={
          archived
            ? "It will appear in the active contacts list again."
            : "It will be hidden from the active contacts list. You can unarchive it later from the Archived filter."
        }
        confirmLabel={archived ? "Unarchive contact" : "Archive contact"}
        destructive={!archived}
        pending={pending}
        onConfirm={toggleArchive}
      />
    </main>
  );
}
