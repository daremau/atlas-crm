import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-6 px-4 py-16 text-center">
      <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">Atlas CRM</h1>
      <p className="max-w-md text-lg text-muted-foreground">
        A multi-tenant CRM for small sales teams: contacts, companies, deals and tasks in one place.
      </p>
      <div className="flex flex-wrap items-center justify-center gap-3">
        <Link href="/sign-in" className={cn(buttonVariants({ size: "lg" }), "h-11 px-5 text-base")}>
          Sign in
        </Link>
        <Link
          href="/sign-up"
          className={cn(buttonVariants({ size: "lg", variant: "outline" }), "h-11 px-5 text-base")}
        >
          Create account
        </Link>
      </div>
    </main>
  );
}
