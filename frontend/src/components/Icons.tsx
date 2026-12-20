import React from 'react';

interface IconProps {
  size?: number;
  className?: string;
}

const baseProps = (size: number, className?: string) => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true as const,
  className,
});

export function IconHome({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5.5 9.5V20h13V9.5" />
    </svg>
  );
}

export function IconMessage({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M21 12a8.5 8.5 0 0 1-12.5 7.5L3 21l1.5-5.5A8.5 8.5 0 1 1 21 12Z" />
    </svg>
  );
}

export function IconBook({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v16.5H6.5A2.5 2.5 0 0 0 4 21V5.5Z" />
      <path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20" />
    </svg>
  );
}

export function IconClock({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3.5 2" />
    </svg>
  );
}

export function IconUsers({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="3.5" />
      <path d="M22 21v-2a4 4 0 0 0-3-3.85" />
      <path d="M16 3.2a3.5 3.5 0 0 1 0 6.6" />
    </svg>
  );
}

export function IconLayers({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Z" />
      <path d="m3 12 9 4.5 9-4.5" />
      <path d="m3 16.5 9 4.5 9-4.5" />
    </svg>
  );
}

export function IconBuilding({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="4" y="3" width="16" height="18" rx="1.5" />
      <path d="M9 7h1m4 0h1M9 11h1m4 0h1M9 15h1m4 0h1M10 21v-3h4v3" />
    </svg>
  );
}

export function IconPlus({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 5v14M5 12h14" />
    </svg>
  );
}

export function IconMoreHorizontal({ size = 16, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="19" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function IconChevronDown({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

export function IconArrowUpRight({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M7 17 17 7M8 7h9v9" />
    </svg>
  );
}

export function IconCopy({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </svg>
  );
}

export function IconCheck({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M5 12.5 9.5 17 19 7.5" />
    </svg>
  );
}

export function IconSliders({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="9" cy="6" r="2" fill="var(--color-surface, #fff)" />
      <circle cx="15" cy="12" r="2" fill="var(--color-surface, #fff)" />
      <circle cx="11" cy="18" r="2" fill="var(--color-surface, #fff)" />
    </svg>
  );
}

export function IconFile({ size = 15, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8l-5-5Z" />
      <path d="M14 3v5h5" />
    </svg>
  );
}

export function IconGlobe({ size = 15, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="12" cy="12" r="9" />
      <path d="M3.6 9h16.8M3.6 15h16.8" />
      <path d="M12 3a13 13 0 0 1 0 18 13 13 0 0 1 0-18Z" />
    </svg>
  );
}

export function IconGitBranch({ size = 15, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <circle cx="6" cy="6" r="2.5" />
      <circle cx="18" cy="8" r="2.5" />
      <circle cx="6" cy="18" r="2.5" />
      <path d="M6 8.5v7M18 10.5c0 4-3 5.5-9.5 5.5" />
    </svg>
  );
}

export function IconBookmark({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M6 4.5A1.5 1.5 0 0 1 7.5 3h9A1.5 1.5 0 0 1 18 4.5V21l-6-4-6 4V4.5Z" />
    </svg>
  );
}

export function IconSparkles({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="m12 3 1.7 4.8L18.5 9.5l-4.8 1.7L12 16l-1.7-4.8L5.5 9.5l4.8-1.7L12 3Z" />
      <path d="m18.5 15 .8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8.8-2.2Z" />
    </svg>
  );
}

export function IconNetwork({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="9.5" width="5" height="5" rx="1" />
      <rect x="16" y="4" width="5" height="4.5" rx="1" />
      <rect x="16" y="15.5" width="5" height="4.5" rx="1" />
      <path d="M8 12h4M12 12V6.25h4M12 12v5.75h4" />
    </svg>
  );
}

export function IconFileText({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M14 3H6.5A1.5 1.5 0 0 0 5 4.5v15A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5V8l-5-5Z" />
      <path d="M14 3v5h5M8.5 13h7M8.5 17h5" />
    </svg>
  );
}

export function IconPanelLeft({ size = 15, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M9 4v16" />
    </svg>
  );
}

export function IconPanelRight({ size = 15, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M15 4v16" />
    </svg>
  );
}

export function IconChevronRight({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="m9 6 6 6-6 6" />
    </svg>
  );
}

export function IconDownload({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 4v11m0 0-4-4m4 4 4-4" />
      <path d="M5 19h14" />
    </svg>
  );
}

export function IconUpload({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M12 15V4m0 0-4 4m4-4 4 4" />
      <path d="M5 19h14" />
    </svg>
  );
}

export function IconRefresh({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M20 11a8 8 0 0 0-14.5-4.6L4 8" />
      <path d="M4 4v4h4" />
      <path d="M4 13a8 8 0 0 0 14.5 4.6L20 16" />
      <path d="M20 20v-4h-4" />
    </svg>
  );
}

export function IconMaximize({ size = 14, className }: IconProps): React.ReactElement {
  return (
    <svg {...baseProps(size, className)}>
      <path d="M15 4h5v5M9 20H4v-5M20 4l-6 6M4 20l6-6" />
    </svg>
  );
}
