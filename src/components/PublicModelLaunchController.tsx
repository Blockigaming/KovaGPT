import { useEffect } from "react";
import { toast } from "sonner";
import { canSendChatHistory } from "@/lib/chat-history-bridge";
import { publicModelLaunchAllowed, type PublicModelLaunch } from "@/lib/public-model-launch.mjs";
import type { Tier } from "@/lib/modes";

export type PublicModelLaunchState = {
  principal: string;
  value: PublicModelLaunch;
  createdAt: number;
  phase: "prepare" | "armed";
  revision?: number;
  preserveDraft?: boolean;
};

type LaunchProps = {
  launch: PublicModelLaunchState;
  principal: string | null;
  owner: string | null;
  plan: Tier | null | undefined;
  streaming: boolean;
  inFlight: { current: boolean };
  occupied: boolean;
  hasConversation: boolean;
  selected: boolean;
  draft: { current: { text: string; attachments: readonly unknown[] } };
  revision: { current: number };
  pendingDraft: { current: unknown };
  dispatched: { current: number | null };
  historyReady: boolean;
  setLaunch: (value: PublicModelLaunchState | null) => void;
  setInput: (value: string) => void;
  reset: () => void;
  select: (value: PublicModelLaunch) => void;
  dispatch: (prompt: string, tool: "web_search" | null, preserveDraft?: boolean) => void;
};

// Mounted only for an explicit public composer Send. The home route retains
// ownership of cancellation, the timeout, and the actual authenticated sender.
export function advancePublicModelLaunch(props: LaunchProps) {
  const { launch, principal, owner, plan, setLaunch, setInput } = props;
  if (Date.now() - launch.createdAt >= 30_000) return;
  if (principal === null) return;
  if (!owner || launch.principal !== principal) {
    setLaunch(null);
    return;
  }
  if (plan === undefined) return;
  if (props.streaming || props.inFlight.current) {
    setLaunch(null);
    toast.error("Your model prompt was not sent because another response is active.");
    return;
  }
  const { prompt, tool } = launch.value;
  const { text, attachments } = props.draft.current;
  if (plan === null || !publicModelLaunchAllowed(launch.value, plan)) {
    setLaunch(null);
    // Never append to a previous conversation or replace an unrelated draft.
    if (!props.hasConversation && !text.trim() && !attachments.length) setInput(prompt);
    toast.error(
      "This configuration is not available on your current plan. Your prompt was not sent.",
      {
        action: {
          label: "Copy prompt",
          onClick: () => {
            void navigator.clipboard
              .writeText(prompt)
              .catch(() => toast.error("Could not copy the prompt."));
          },
        },
      },
    );
    return;
  }
  if (launch.phase === "prepare") {
    if (props.occupied) {
      props.reset();
      return;
    }
    if (props.pendingDraft.current) return;
    const preserveDraft = Boolean((text.trim() && text !== prompt) || attachments.length);
    if (!preserveDraft) setInput(prompt);
    props.select(launch.value);
    setLaunch({ ...launch, phase: "armed", revision: props.revision.current, preserveDraft });
    return;
  }
  if (props.occupied || !props.selected || props.revision.current !== launch.revision) {
    setLaunch(null);
    toast.error("The model prompt was not sent because your chat selection changed.");
    return;
  }
  if (!props.historyReady || !canSendChatHistory(owner)) return;
  if (props.dispatched.current === launch.createdAt) return;
  props.dispatched.current = launch.createdAt;
  setLaunch(null);
  props.dispatch(prompt, tool ?? null, launch.preserveDraft);
}

export default function PublicModelLaunchController(props: LaunchProps) {
  useEffect(() => advancePublicModelLaunch(props), [props]);
  return null;
}
