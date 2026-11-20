import Link from "next/link";
import { ThemeToggle } from "@/components/theme";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export default function Home() {
  return (
    <main className="relative flex flex-1 flex-col items-center justify-center gap-6 px-4 pt-20 pb-16 text-center">
      <ThemeToggle className="absolute end-4 top-4 size-11 sm:end-6" />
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
