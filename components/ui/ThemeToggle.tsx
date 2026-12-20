"use client";

import { useEffect, useState } from "react";

export function ThemeToggle({ tone = "default" }: { tone?: "default" | "sidebar" }) {
  const [theme, setTheme] = useState<"dark" | "light">("light");

  useEffect(() => {
    const applySaved = () => {
      const saved = localStorage.getItem("theme");
      const next: "dark" | "light" =
        saved === "dark" || saved === "light" ? saved : "light";
      setTheme(next);
      document.documentElement.setAttribute("data-theme", next);
    };

    applySaved();
    window.addEventListener("theme-change", applySaved);
    window.addEventListener("storage", applySaved);

    return () => {
      window.removeEventListener("theme-change", applySaved);
      window.removeEventListener("storage", applySaved);
    };
  }, []);

  const toggleTheme = () => {
    const nextTheme = theme === "dark" ? "light" : "dark";
    setTheme(nextTheme);
    localStorage.setItem("theme", nextTheme);
    document.documentElement.setAttribute("data-theme", nextTheme);
    window.dispatchEvent(new Event("theme-change"));
  };

  const buttonClasses =
    tone === "sidebar"
      ? "inline-flex h-8 w-8 items-center justify-center rounded-lg border border-sidebar-border bg-sidebar-surface text-sidebar-accent transition-colors hover:border-sidebar-accent/60 hover:text-sidebar-text cursor-pointer"
      : "inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-link transition-colors hover:border-line-strong hover:text-text cursor-pointer";

  return (
    <button
      onClick={toggleTheme}
      type="button"
      aria-label={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
      className={buttonClasses}
      title={`Switch to ${theme === "dark" ? "light" : "dark"} theme`}
    >
      {theme === "dark" ? (
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="5" />
          <line x1="12" y1="1" x2="12" y2="3" />
          <line x1="12" y1="21" x2="12" y2="23" />
          <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
          <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
          <line x1="1" y1="12" x2="3" y2="12" />
          <line x1="21" y1="12" x2="23" y2="12" />
          <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
          <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
        </svg>
      ) : (
        <svg
          className="h-4 w-4"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  );
}
