export function ExpandViewIcon({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="1em"
      height="1em"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d={
          collapsed
            ? "m20 4-6 6m0-4v4h4M4 20l6-6m-4 0h4v4"
            : "M14 4h6v6M20 4l-6 6M10 20H4v-6M4 20l6-6"
        }
      />
    </svg>
  );
}
