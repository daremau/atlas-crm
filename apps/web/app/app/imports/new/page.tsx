import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { can } from "@atlas/contracts";
import { ImportUploadForm } from "@/features/imports/upload-form";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getCurrentMembership, getOrganizationContext } from "@/features/organizations/api";
import { ApiError } from "@/lib/api/errors";

export const metadata: Metadata = { title: "New import · Atlas CRM" };

export default async function NewImportPage() {
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");

  let membership: Awaited<ReturnType<typeof getCurrentMembership>>;
  try {
    membership = await getCurrentMembership();
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel
        error={error}
        message="We could not load this page. Please try again."
        retryHref="/app/imports/new"
      />
    );
  }

  if (membership === null || !can(membership.capabilities, "imports.write")) {
    return (
      <main className="mx-auto flex w-full max-w-xl flex-1 flex-col gap-3 px-4 py-8">
        <h1 className="text-2xl font-semibold tracking-tight">You can&apos;t start imports</h1>
        <p className="text-muted-foreground">
          Your role in {current.name} can view imports but not start them.
        </p>
        <Link href="/app/imports" className="text-sm font-medium underline underline-offset-4">
          Back to imports
        </Link>
      </main>
    );
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-2xl flex-1 flex-col gap-4 px-4 py-8">
      <div>
        <Link
          href="/app/imports"
          className="inline-flex min-h-10 items-center text-sm font-medium underline underline-offset-4"
        >
          Back to imports
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight">New import</h1>
        <p className="text-muted-foreground">
          Upload a contacts CSV. The file is validated before it is stored, then a worker imports it
          in batches; you can follow the progress on the next page.
        </p>
      </div>
      <ImportUploadForm orgId={current.id} />
    </main>
  );
}
