import { Brand } from "@/components/brand";
import { ThemeToggle } from "@/components/theme";

export default function AuthLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <main className="relative flex flex-1 items-center justify-center bg-[radial-gradient(ellipse_at_top,var(--accent),transparent_70%)] px-4 pt-20 pb-12">
      <ThemeToggle className="absolute end-4 top-4 size-11 sm:end-6" />
      <div className="flex w-full max-w-md flex-col items-center gap-6">
        <Brand />
        <div className="w-full [&_[data-slot=card]]:[--card-spacing:--spacing(6)]">{children}</div>
      </div>
    </main>
  );
}
