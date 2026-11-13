import Link from "next/link";

export default function ImportNotFound() {
  return (
    <main className="mx-auto flex w-full max-w-xl flex-1 flex-col items-start justify-center gap-3 px-4 py-16">
      <h1 className="text-2xl font-semibold tracking-tight">Import not found</h1>
      <p className="text-muted-foreground">
        This import doesn&apos;t exist, or you don&apos;t have access to it.
      </p>
      <Link href="/app/imports" className="text-sm font-medium underline underline-offset-4">
        Back to imports
      </Link>
    </main>
  );
}
