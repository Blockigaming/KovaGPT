import { useEffect, useRef, type ReactNode } from "react";
import { ContinueWorking, HomeChatFrame } from "@/components/HomeChatFrame";
import type { Conversation } from "@/lib/chat-store";
import { useHomeGreeting } from "@/lib/use-home-greeting";

export function HomeWelcome({
  home = true,
  owner,
  firstName,
  chatId,
  conversations,
  onSelect,
  children,
}: {
  home?: boolean;
  owner: string | null;
  firstName?: string | null;
  chatId: string | null;
  conversations: Conversation[];
  onSelect: (id: string) => void;
  children: ReactNode;
}) {
  const greeting = useHomeGreeting(owner, firstName, chatId);
  const homeScrollRef = useRef<HTMLElement>(null);
  const bottomRef = useRef<HTMLSpanElement>(null);
  const hasRecentWork = conversations.length > 0;

  useEffect(() => {
    if (!home || !owner || !hasRecentWork) return;
    const section = homeScrollRef.current;
    const bottom = bottomRef.current;
    if (!section || !bottom) return;
    const phoneLayout = window.matchMedia(
      "(width < 768px), (width < 1024px) and (height <= 500px) and (pointer: coarse)",
    );
    let following = true;
    let frame: number | null = null;
    const queueFollowLatest = () => {
      if (!following || phoneLayout.matches || frame !== null) return;
      frame = window.requestAnimationFrame(() => {
        frame = null;
        if (following && !phoneLayout.matches) section.scrollTop = section.scrollHeight;
      });
    };
    const stopFollowing = () => {
      following = false;
      if (frame !== null) window.cancelAnimationFrame(frame);
      frame = null;
    };
    queueFollowLatest();
    // The sentinel can stay visible inside the bottom padding while the
    // composer, history or viewport resizes. Track both boxes through hydration.
    const sizes = new ResizeObserver(queueFollowLatest);
    sizes.observe(section);
    if (bottom.parentElement) sizes.observe(bottom.parentElement);
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) queueFollowLatest();
      },
      { root: section },
    );
    observer.observe(bottom);
    for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) {
      section.addEventListener(event, stopFollowing, { passive: true });
    }
    return () => {
      stopFollowing();
      observer.disconnect();
      sizes.disconnect();
      for (const event of ["wheel", "touchstart", "pointerdown", "keydown"]) {
        section.removeEventListener(event, stopFollowing);
      }
    };
  }, [home, owner, chatId, hasRecentWork]);

  return (
    <HomeChatFrame
      home={home}
      scrollRef={homeScrollRef}
      bottomRef={home && owner && hasRecentWork ? bottomRef : undefined}
      headingId="chat-greeting"
      heading={greeting}
      recentWork={
        home && hasRecentWork ? (
          <ContinueWorking conversations={conversations} onSelect={onSelect} />
        ) : null
      }
    >
      {children}
    </HomeChatFrame>
  );
}

export default HomeWelcome;
