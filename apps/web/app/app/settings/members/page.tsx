import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ApiErrorPanel } from "@/features/organizations/api-error-panel";
import { getOrganizationContext } from "@/features/organizations/api";
import { listMembers } from "@/features/members/api";
import { MembersList } from "@/features/members/members-list";
import { roleLabel } from "@/features/organizations/roles";
import { ApiError } from "@/lib/api/errors";
import { createClient } from "@/lib/supabase/server";

export const metadata: Metadata = { title: "Members · Atlas CRM" };

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { cursor: rawCursor } = await searchParams;
  const cursor = typeof rawCursor === "string" && rawCursor !== "" ? rawCursor : undefined;

  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const currentUserId = data?.claims.sub;
  if (currentUserId === undefined) redirect("/sign-in");

  let page: Awaited<ReturnType<typeof listMembers>>;
  const { current } = await getOrganizationContext();
  if (current === null) redirect("/onboarding");
  try {
    page = await listMembers(current.id, cursor);
  } catch (error) {
    if (!(error instanceof ApiError)) throw error;
    if (error.status === 401) redirect("/sign-in");
    return (
      <ApiErrorPanel error={error} message="We could not load the members. Please try again." />
    );
  }

  return (
    <main className="mx-auto flex w-full min-w-0 max-w-3xl flex-1 flex-col gap-4 px-4 py-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Members</h1>
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          People in {current.name}. You are {roleLabel(current.role).toLowerCase()}.
        </p>
      </div>
      <MembersList
        orgId={current.id}
        members={page.items}
        currentUserId={currentUserId}
        callerRole={current.role}
      />
      <nav aria-label="Pagination" className="flex flex-wrap gap-4 text-sm font-medium">
        {cursor !== undefined ? (
          <Link
            href="/app/settings/members"
            className="inline-flex min-h-10 items-center underline underline-offset-4"
          >
            First page
          </Link>
        ) : null}
        {page.nextCursor !== null ? (
          <Link
            href={`/app/settings/members?cursor=${encodeURIComponent(page.nextCursor)}`}
            className="inline-flex min-h-10 items-center underline underline-offset-4"
          >
            Next page
          </Link>
        ) : null}
      </nav>
    </main>
  );
}
