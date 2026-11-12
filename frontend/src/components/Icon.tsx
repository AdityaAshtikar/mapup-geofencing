import type { SVGProps } from "react";

export type IconName = "dashboard" | "geofences" | "vehicles" | "alerts" | "history" | "arrow";

const iconPaths: Record<IconName, string> = {
  dashboard: "M3 3h7v7H3zM14 3h7v4h-7zM14 10h7v11h-7zM3 14h7v7H3z",
  geofences: "M12 22s8-4.5 8-12a8 8 0 1 0-16 0c0 7.5 8 12 8 12Z M12 10a2.5 2.5 0 1 0 0 .01",
  vehicles: "M5 17h14l1-6-2-5H6l-2 5 1 6Zm0 0v2m14-2v2M4 11h16M7 17a1 1 0 1 0 0 .01M17 17a1 1 0 1 0 0 .01",
  alerts: "M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12h4",
  history: "M3 12a9 9 0 1 0 2.6-6.4L3 8m0-5v5h5m4-1v5l3 2",
  arrow: "M5 12h14m-6-6 6 6-6 6",
};

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return (
    <svg
      aria-hidden="true"
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="1.7"
      viewBox="0 0 24 24"
      {...props}
    >
      <path d={iconPaths[name]} />
    </svg>
  );
}
