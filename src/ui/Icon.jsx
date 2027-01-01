import React from "react";
const paths = {
  orbit: (
    <>
      <circle cx="12" cy="12" r="3" />
      <ellipse cx="12" cy="12" rx="10" ry="5" transform="rotate(-35 12 12)" />
    </>
  ),
  play: <path d="m8 5 11 7-11 7Z" />,
  pause: (
    <>
      <path d="M8 5v14M16 5v14" />
    </>
  ),
  home: (
    <>
      <circle cx="12" cy="12" r="6" />
      <path d="M12 2v4m0 12v4M2 12h4m12 0h4" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  close: <path d="m6 6 12 12M6 18 18 6" />,
  chevron: <path d="m9 5 7 7-7 7" />,
  back: <path d="m15 5-7 7 7 7" />,
  undo: (
    <>
      <path d="m7 4-4 4 4 4M3 8h10a7 7 0 1 1-5 12" />
    </>
  ),
  sound: (
    <>
      <path d="m11 4-6 5H2v6h3l6 5ZM15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14" />
    </>
  ),
  mute: (
    <>
      <path d="m11 4-6 5H2v6h3l6 5ZM16 9l6 6m0-6-6 6" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h16M4 12h16M4 18h16" />
      <circle cx="9" cy="6" r="2" />
      <circle cx="15" cy="12" r="2" />
      <circle cx="8" cy="18" r="2" />
    </>
  ),
  god: (
    <>
      <path d="m12 2 3 7 7 3-7 3-3 7-3-7-7-3 7-3Z" />
    </>
  ),
  story: (
    <>
      <path d="M4 4h16v16H4ZM4 8h16M8 4v4m8-4v4" />
      <path d="m10 11 5 3-5 3Z" />
    </>
  ),
  branch: (
    <>
      <circle cx="6" cy="5" r="2" />
      <circle cx="18" cy="5" r="2" />
      <circle cx="6" cy="19" r="2" />
      <path d="M6 7v10m0-5c8 0 12-1 12-5" />
    </>
  ),
  physics: (
    <>
      <path d="M2 16h4l4-11 4 15 4-9h4" />
    </>
  ),
  voyager: (
    <>
      <path d="M5 9a8 8 0 0 0 10 10Z" />
      <path d="m10 14 4-4m-6 7-3 4m9-1 2 1" />
      <circle cx="15" cy="9" r="1" />
      <path d="M15 4a5 5 0 0 1 5 5m-5-8a8 8 0 0 1 8 8" />
    </>
  ),
  nebula: (
    <>
      <path d="M7 18a4 4 0 0 1-.6-8A6 6 0 0 1 18 9.5a4.3 4.3 0 0 1-.8 8.5Z" />
      <path d="M10 13.500h.01M14 12h.01M13.500 15.500h.01M3 4v2M2 5h2m17-2v2m-1-1h2" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
    </>
  ),
  upload: (
    <>
      <path d="M12 16V4m-5 5 5-5 5 5M4 17v4h16v-4" />
    </>
  ),
  trash: (
    <>
      <path d="M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 10v7m0-11v1" />
    </>
  ),
  star: (
    <path d="m12 2 2.5 6.5 7 .5-5.5 4.5 1.8 7-5.8-4-5.8 4 1.8-7L2.5 9l7-.5Z" />
  ),
  bolt: <path d="M13 2 4 14h7l-1 8 10-13h-7Z" />,
};
export default function Icon({
  name = "orbit",
  size = 18,
  title,
  "aria-label": ariaLabel,
  ...props
}) {
  const labelled = Boolean(ariaLabel || title);

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
      strokeLinecap="round"
      strokeLinejoin="round"
      focusable="false"
      aria-hidden={labelled ? undefined : "true"}
      aria-label={ariaLabel || undefined}
      role={labelled ? "img" : undefined}
      {...props}
    >
      {title ? <title>{title}</title> : null}
      {paths[name] || paths.orbit}
    </svg>
  );
}
