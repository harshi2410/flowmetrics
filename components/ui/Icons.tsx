export type IconName =
  | "overview"
  | "projects"
  | "tasks"
  | "sprints"
  | "workload"
  | "teams"
  | "tickets"
  | "queues"
  | "sla"
  | "knowledge"
  | "agents"
  | "runs"
  | "approvals"
  | "evaluations"
  | "observability"
  | "workflows"
  | "members"
  | "roles"
  | "audit"
  | "settings"
  | "blog"
  | "pricing"
  | "studio"
  | "external"
  | "logout"
  | "menu"
  | "close"
  | "collapse"
  | "expand"
  | "refresh"
  | "plus"
  | "search"
  | "alert"
  | "check"
  | "clock"
  | "activity"
  | "database"
  | "plug"
  | "chevronRight"
  | "chevronDown"
  | "shield"
  | "inbox";

interface IconProps {
  name: IconName;
  className?: string;
}

export function Icon({ name, className = "h-[17px] w-[17px] shrink-0" }: IconProps) {
  const props = {
    className,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.75",
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (name) {
    case "overview":
      return (
        <svg {...props}>
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
      );
    case "projects":
      return (
        <svg {...props}>
          <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
        </svg>
      );
    case "tasks":
      return (
        <svg {...props}>
          <rect x="3" y="4" width="5" height="16" rx="1.2" />
          <rect x="10" y="4" width="5" height="11" rx="1.2" />
          <rect x="17" y="4" width="4" height="7" rx="1.2" />
        </svg>
      );
    case "sprints":
      return (
        <svg {...props}>
          <path d="M4 17l6-6 4 4 6-8" />
          <path d="M15 7h5v5" />
        </svg>
      );
    case "workload":
      return (
        <svg {...props}>
          <path d="M4 19V11M10 19V5M16 19v-6M22 19H2" />
        </svg>
      );
    case "teams":
    case "members":
      return (
        <svg {...props}>
          <circle cx="9" cy="8" r="3.5" />
          <path d="M2.5 20c.6-3.5 3.2-5 6.5-5s5.9 1.5 6.5 5" />
          <path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 15c2 .5 3 2 3.5 5" />
        </svg>
      );
    case "tickets":
      return (
        <svg {...props}>
          <path d="M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v2a2 2 0 0 0 0 4v2a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-2a2 2 0 0 0 0-4z" />
        </svg>
      );
    case "queues":
      return (
        <svg {...props}>
          <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
        </svg>
      );
    case "sla":
    case "clock":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
      );
    case "knowledge":
      return (
        <svg {...props}>
          <path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z" />
          <path d="M4 19V5" />
        </svg>
      );
    case "agents":
      return (
        <svg {...props}>
          <rect x="4" y="8" width="16" height="11" rx="3" />
          <path d="M12 8V4M9 13h.01M15 13h.01M10 16h4" />
        </svg>
      );
    case "runs":
    case "activity":
      return (
        <svg {...props}>
          <path d="M3 12h4l3-7 4 14 3-7h4" />
        </svg>
      );
    case "approvals":
      return (
        <svg {...props}>
          <path d="M9 12l2 2 4-4" />
          <circle cx="12" cy="12" r="9" />
        </svg>
      );
    case "evaluations":
    case "studio":
      return (
        <svg {...props}>
          <path d="M12 3l2.1 5.9L20 11l-5.9 2.1L12 19l-2.1-5.9L4 11l5.9-2.1z" />
        </svg>
      );
    case "observability":
      return (
        <svg {...props}>
          <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6z" />
          <circle cx="12" cy="12" r="2.8" />
        </svg>
      );
    case "workflows":
      return (
        <svg {...props}>
          <circle cx="6" cy="6" r="2.5" />
          <circle cx="18" cy="18" r="2.5" />
          <path d="M8.5 6H14a3 3 0 0 1 3 3v6.5" />
        </svg>
      );
    case "roles":
    case "shield":
      return (
        <svg {...props}>
          <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />
        </svg>
      );
    case "audit":
      return (
        <svg {...props}>
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5M9 13h6M9 17h4" />
        </svg>
      );
    case "settings":
      return (
        <svg {...props}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.85 1 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
    case "blog":
      return (
        <svg {...props}>
          <path d="M4 20l1-4L17 4l3 3L8 19zM14 7l3 3" />
        </svg>
      );
    case "pricing":
      return (
        <svg {...props}>
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <path d="M2 10h20" />
        </svg>
      );
    case "external":
      return (
        <svg {...props}>
          <path d="M14 3h7v7M10 14L21 3M21 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5" />
        </svg>
      );
    case "logout":
      return (
        <svg {...props}>
          <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />
        </svg>
      );
    case "menu":
      return (
        <svg {...props}>
          <path d="M4 7h16M4 12h16M4 17h16" />
        </svg>
      );
    case "close":
      return (
        <svg {...props}>
          <path d="M6 6l12 12M18 6L6 18" />
        </svg>
      );
    case "collapse":
      return (
        <svg {...props}>
          <path d="M11 17l-5-5 5-5M18 17l-5-5 5-5" />
        </svg>
      );
    case "expand":
      return (
        <svg {...props}>
          <path d="M13 17l5-5-5-5M6 17l5-5-5-5" />
        </svg>
      );
    case "refresh":
      return (
        <svg {...props}>
          <path d="M20 12a8 8 0 1 1-2.34-5.66L20 9" />
          <path d="M20 4v5h-5" />
        </svg>
      );
    case "plus":
      return (
        <svg {...props}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      );
    case "search":
      return (
        <svg {...props}>
          <circle cx="11" cy="11" r="7" />
          <path d="M20 20l-3.5-3.5" />
        </svg>
      );
    case "alert":
      return (
        <svg {...props}>
          <path d="M12 9v4M12 17h.01" />
          <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
        </svg>
      );
    case "check":
      return (
        <svg {...props}>
          <path d="M5 12l5 5L20 7" />
        </svg>
      );
    case "database":
      return (
        <svg {...props}>
          <ellipse cx="12" cy="5" rx="8" ry="3" />
          <path d="M4 5v6c0 1.66 3.58 3 8 3s8-1.34 8-3V5" />
          <path d="M4 11v6c0 1.66 3.58 3 8 3s8-1.34 8-3v-6" />
        </svg>
      );
    case "plug":
      return (
        <svg {...props}>
          <path d="M9 2v6M15 2v6M7 8h10v3a5 5 0 0 1-10 0zM12 16v6" />
        </svg>
      );
    case "chevronRight":
      return (
        <svg {...props}>
          <path d="M9 6l6 6-6 6" />
        </svg>
      );
    case "chevronDown":
      return (
        <svg {...props}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      );
    case "inbox":
      return (
        <svg {...props}>
          <path d="M4 13l3-8h10l3 8v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z" />
          <path d="M4 13h4l2 2h4l2-2h4" />
        </svg>
      );
  }
}
