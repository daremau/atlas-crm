import Link from "next/link";

export default function CompanyNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-start justify-center gap-3 px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Company not found</h1>
      <p className="text-muted-foreground">
        This company doesn&apos;t exist, or you don&apos;t have access to it.
      </p>
      <Link href="/app/companies" className="text-sm font-medium underline underline-offset-4">
        Back to companies
      </Link>
    </main>
  );
}
