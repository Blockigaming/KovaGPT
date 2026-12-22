import { Suspense } from "react";
import { Link } from "@tanstack/react-router";
import type { Conversation } from "@/lib/chat-store";
import { ChatHistoryStatus, WorkSyncLoadNotice } from "@/components/SyncRuntimeLoader";
export function ChatWorkspaceControls({
  ownerId,
  active,
}: {
  ownerId: string | null;
  active: Conversation | null | undefined;
  temporary: boolean;
  objective?: string;
}) {
  return (
    <div
      data-chat-notice-scroller=""
      className="mx-auto flex max-h-[min(30dvh,16rem)] w-full max-w-3xl flex-wrap gap-2 overflow-y-auto overscroll-contain px-4"
    >
      <Suspense fallback={null}>
        {active?.kova && (
          <Link
            className="kova-button my-2 rounded border px-2 py-1 text-xs"
            to={"/kovas" as never}
            search={{ id: active.kova.id } as never}
          >
            Custom Kova · {active.mode} · view configuration
          </Link>
        )}
        {ownerId && <ChatHistoryStatus key={`history:${ownerId}`} />}
        {ownerId && <WorkSyncLoadNotice key={`work:${ownerId}`} />}
      </Suspense>
    </div>
  );
}
