"use client";

import { Moon, Sun } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { THEME_COOKIE, type Theme } from "@/lib/theme";

const ThemeContext = createContext<{ theme: Theme; selectTheme: (theme: Theme) => void } | null>(
  null,
);

export function ThemeProvider({
  initialTheme,
  children,
}: {
  initialTheme: Theme;
  children: ReactNode;
}) {
  const [theme, setTheme] = useState(initialTheme);

  function selectTheme(nextTheme: Theme) {
    document.documentElement.dataset["theme"] = nextTheme;
    const secure = location.protocol === "https:" ? "; Secure" : "";
    document.cookie = `${THEME_COOKIE}=${nextTheme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`;
    setTheme(nextTheme);
  }

  return <ThemeContext.Provider value={{ theme, selectTheme }}>{children}</ThemeContext.Provider>;
}

export function ThemeToggle({ className }: { className?: string }) {
  const context = useContext(ThemeContext);
  if (context === null) throw new Error("ThemeToggle requires ThemeProvider");

  const nextTheme = context.theme === "light" ? "dark" : "light";
  const label = `Switch to ${nextTheme} mode`;
  const Icon = nextTheme === "dark" ? Moon : Sun;

  return (
    <Button
      type="button"
      variant="outline"
      size="icon-lg"
      aria-label={label}
      title={label}
      className={className}
      onClick={() => {
        context.selectTheme(nextTheme);
      }}
    >
      <Icon aria-hidden />
    </Button>
  );
}
