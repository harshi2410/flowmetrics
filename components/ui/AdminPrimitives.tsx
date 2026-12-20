"use client";

import { useEffect, type ReactNode } from "react";
import { Icon, type IconName } from "./Icons";
import { Button } from "./Button";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <header className="flex flex-col gap-3 border-b border-line pb-5 sm:flex-row sm:items-end sm:justify-between">
      <div className="min-w-0 space-y-1">
        {eyebrow && (
          <p className="text-[11px] font-semibold uppercase tracking-[0.1em] text-link">
            {eyebrow}
          </p>
        )}
        <h1 className="font-display text-2xl font-semibold tracking-tight text-text">
          {title}
        </h1>
        {description && (
          <p className="max-w-2xl text-sm text-muted">{description}</p>
        )}
      </div>
      {actions && (
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {actions}
        </div>
      )}
    </header>
  );
}

export function Card({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-xl border border-line bg-surface shadow-xs ${className}`}
    >
      {children}
    </div>
  );
}

export type BadgeTone = "default" | "success" | "warning" | "danger" | "muted";

export function Badge({
  children,
  tone = "default",
  className = "",
}: {
  children: ReactNode;
  tone?: BadgeTone;
  className?: string;
}) {
  const toneClass =
    tone === "success"
      ? "s"
      : tone === "warning"
        ? "w"
        : tone === "danger"
          ? "d"
          : tone === "muted"
            ? "m"
            : "";
  return <span className={`tag ${toneClass} ${className}`}>{children}</span>;
}

export function StatusDot({
  tone = "muted",
  label,
}: {
  tone?: BadgeTone;
  label?: string;
}) {
  const color =
    tone === "success"
      ? "bg-success"
      : tone === "warning"
        ? "bg-warning"
        : tone === "danger"
          ? "bg-danger"
          : tone === "default"
            ? "bg-signal"
            : "bg-muted";
  return (
    <span className="inline-flex items-center gap-1.5 text-xs text-muted">
      <span className={`h-2 w-2 rounded-full ${color}`} aria-hidden="true" />
      {label && <span>{label}</span>}
    </span>
  );
}

export function StatCard({
  label,
  value,
  hint,
  tone = "default",
  icon,
}: {
  label: string;
  value: string | number;
  hint?: string;
  tone?: "default" | "warning" | "danger" | "success";
  icon?: IconName;
}) {
  const hintColor =
    tone === "danger"
      ? "text-danger"
      : tone === "warning"
        ? "text-warning"
        : tone === "success"
          ? "text-success"
          : "text-muted";

  return (
    <div className="rounded-xl border border-line bg-surface p-4 shadow-xs transition-colors hover:border-line-strong">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted">{label}</span>
        {icon && (
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-lg border border-line bg-surface-subtle text-link">
            <Icon name={icon} className="h-3.5 w-3.5" />
          </span>
        )}
      </div>
      <div className="mt-2 font-mono text-2xl font-semibold tracking-tight text-text">
        {value}
      </div>
      {hint && <p className={`mt-1 text-xs ${hintColor}`}>{hint}</p>}
    </div>
  );
}

export function EmptyState({
  icon = "inbox",
  title,
  description,
  actionLabel,
  onAction,
  actionHref,
}: {
  icon?: IconName;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  actionHref?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-line bg-surface-subtle px-6 py-10 text-center">
      <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface text-link shadow-xs">
        <Icon name={icon} className="h-5 w-5" />
      </span>
      <h3 className="mt-3 text-sm font-semibold text-text">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-muted">{description}</p>
      {actionLabel && actionHref && (
        <Button href={actionHref} size="sm" variant="secondary" className="mt-4">
          {actionLabel}
        </Button>
      )}
      {actionLabel && onAction && !actionHref && (
        <Button onClick={onAction} size="sm" variant="secondary" className="mt-4">
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

export function ErrorState({
  title = "Unable to load data",
  description,
  onRetry,
}: {
  title?: string;
  description: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center rounded-xl border border-danger/25 bg-danger/5 px-6 py-8 text-center"
    >
      <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-danger/12 text-danger">
        <Icon name="alert" className="h-4 w-4" />
      </span>
      <h3 className="mt-2.5 text-sm font-semibold text-text">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-muted">{description}</p>
      {onRetry && (
        <Button onClick={onRetry} size="sm" variant="secondary" className="mt-4">
          <Icon name="refresh" className="h-3.5 w-3.5" />
          Retry
        </Button>
      )}
    </div>
  );
}

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="fm-skeleton h-12 w-full" />
      ))}
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <Card className="overflow-hidden p-4">
      <div className="space-y-3" aria-busy="true" aria-label="Loading table">
        <div className="fm-skeleton h-8 w-full" />
        {Array.from({ length: rows }).map((_, i) => (
          <div key={i} className="fm-skeleton h-10 w-full opacity-80" />
        ))}
      </div>
    </Card>
  );
}

export function Modal({
  open,
  title,
  description,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  description?: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-plum-deep/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="fm-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-lg rounded-2xl border border-line bg-surface shadow-md">
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
          <div>
            <h2 id="fm-modal-title" className="text-sm font-semibold text-text">
              {title}
            </h2>
            {description && (
              <p className="mt-0.5 text-xs text-muted">{description}</p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close dialog"
            className="rounded-lg p-1 text-muted hover:bg-surface-subtle hover:text-text cursor-pointer"
          >
            <Icon name="close" className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}
