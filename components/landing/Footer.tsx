import Link from "next/link";

export function Footer() {
  return (
    <footer className="border-t border-line bg-surface">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 px-5 py-10 sm:flex-row sm:items-center sm:justify-between sm:px-8">
        <div className="flex items-center gap-2.5 font-display text-base font-semibold text-text">
          <span className="logo-mark" aria-hidden="true" />
          Flowmetrics
        </div>
        <p className="text-sm text-muted">
          &copy; {new Date().getFullYear()} Flowmetrics. Operational Intelligence Platform.
        </p>
        <div className="flex gap-6 text-sm text-muted">
          <Link href="#features" className="transition-colors hover:text-link">
            Features
          </Link>
          <Link href="#pricing" className="transition-colors hover:text-link">
            Pricing
          </Link>
          <Link href="#blog" className="transition-colors hover:text-link">
            Blog
          </Link>
          <Link href="/admin/login" className="transition-colors hover:text-link">
            Admin
          </Link>
        </div>
      </div>
    </footer>
  );
}
