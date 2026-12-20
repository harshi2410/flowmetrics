import Link from "next/link";
import type { ButtonHTMLAttributes } from "react";

type BaseProps = {
  variant?: "primary" | "secondary" | "ghost" | "danger";
  size?: "sm" | "md";
  className?: string;
  children: React.ReactNode;
};

type ButtonAsLink = BaseProps & {
  href: string;
};

type ButtonAsButton = BaseProps &
  ButtonHTMLAttributes<HTMLButtonElement> & {
    href?: undefined;
    loading?: boolean;
  };

const variantClasses: Record<NonNullable<BaseProps["variant"]>, string> = {
  primary:
    "bg-signal text-signal-text shadow-xs hover:bg-signal-hover active:scale-[0.99] disabled:opacity-50",
  secondary:
    "border border-line bg-surface text-text shadow-xs hover:border-line-strong hover:bg-surface-subtle disabled:opacity-50",
  ghost:
    "text-muted hover:bg-surface-subtle hover:text-text disabled:opacity-50",
  danger:
    "border border-danger/30 bg-danger/10 text-danger hover:bg-danger/16 disabled:opacity-50",
};

const sizeClasses: Record<NonNullable<BaseProps["size"]>, string> = {
  sm: "px-3 py-1.5 text-xs rounded-lg",
  md: "px-4 py-2 text-sm rounded-lg",
};

function classes(
  variant: BaseProps["variant"],
  size: BaseProps["size"],
  className?: string
) {
  return [
    "inline-flex items-center justify-center gap-2 font-medium transition-colors cursor-pointer disabled:cursor-not-allowed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-link whitespace-nowrap",
    variantClasses[variant ?? "primary"],
    sizeClasses[size ?? "md"],
    className ?? "",
  ].join(" ");
}

export function Button(props: ButtonAsLink | ButtonAsButton) {
  const { variant, size, className, children } = props;

  if ("href" in props && props.href) {
    return (
      <Link href={props.href} className={classes(variant, size, className)}>
        {children}
      </Link>
    );
  }

  const {
    variant: _variant,
    size: _size,
    className: _className,
    children: _children,
    href: _href,
    loading,
    disabled,
    type = "button",
    ...rest
  } = props as ButtonAsButton;

  void _variant;
  void _size;
  void _className;
  void _children;
  void _href;

  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={classes(variant, size, className)}
      {...rest}
    >
      {loading && (
        <span
          className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent"
          aria-hidden="true"
        />
      )}
      {children}
    </button>
  );
}
