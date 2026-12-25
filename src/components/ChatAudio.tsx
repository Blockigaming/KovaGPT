import { clips } from "@/lib/chat-audio-client";
import { useEffect, useState } from "react";
import { EffectLoop } from "./EffectLoop";
import "./ChatAudio.css";
export function ChatAudio({ owner, id }: { owner: string; id: string }) {
  const clip = clips.get(owner + ":" + id);
  const [url, setUrl] = useState("");
  useEffect(() => {
    if (!clip) return;
    const link = URL.createObjectURL(clip.blob);
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [clip]);
  if (!clip || !url) return null;
  return <EffectLoop key={url} blob={clip.blob} url={url} kind={clip.kind} />;
}
