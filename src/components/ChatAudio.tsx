import { clips } from "@/lib/chat-audio-client";
import { useEffect, useState } from "react";
import { EffectLoop } from "./EffectLoop";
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
  return (
    <div className="my-3 max-w-md rounded-2xl bg-muted p-3" data-chat-audio={clip.kind}>
      {clip.kind === "music" ? (
        <audio controls className="w-full" aria-label="Instrumental" src={url} />
      ) : (
        <EffectLoop blob={clip.blob} url={url} />
      )}
      <a
        className="inline-block px-2 pt-2 text-sm underline"
        href={url}
        download={"Kova-" + clip.kind + ".mp3"}
      >
        Download audio
      </a>
    </div>
  );
}
