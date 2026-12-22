import { createFileRoute, redirect } from "@tanstack/react-router";

// Old bookmarks should open chat without loading the retired workspace.
export const Route = createFileRoute("/images")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
