import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { organizationRequest, OrganizationRequestError } from "@/lib/organization-client";

export function EnterpriseWorkspaceImages({
  userId,
  organizationId,
}: {
  userId: string;
  organizationId: string;
}) {
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState("1:1");
  const [quality, setQuality] = useState("low");
  const [image, setImage] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const controller = useRef(new AbortController());
  const pending = useRef(false);
  useEffect(() => {
    const active = new AbortController();
    controller.current = active;
    pending.current = false;
    return () => active.abort();
  }, [userId, organizationId]);

  async function generate() {
    if (pending.current || !prompt.trim()) return;
    pending.current = true;
    const { signal } = controller.current;
    setBusy(true);
    setError("");
    setImage("");
    try {
      const requestId = crypto.randomUUID();
      const result = await organizationRequest<{ requestId: string; imageUrl: string }>(
        userId,
        "/api/enterprise/workspace-chat?operation=image",
        signal,
        { organizationId, requestId, prompt: prompt.trim(), aspectRatio, quality },
        145_000,
        12 * 1024 * 1024,
      );
      if (
        result.requestId !== requestId ||
        typeof result.imageUrl !== "string" ||
        !/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(result.imageUrl)
      )
        throw new Error("invalid_image");
      if (!signal.aborted) setImage(result.imageUrl);
    } catch (cause) {
      if (!signal.aborted)
        setError(
          cause instanceof OrganizationRequestError && cause.status === 429
            ? "Your workspace image or spending allowance has been reached."
            : cause instanceof OrganizationRequestError && cause.status === 403
              ? "Your workspace does not permit this image request."
              : "The image could not be confirmed. Check workspace usage before retrying.",
        );
    } finally {
      if (!signal.aborted) {
        pending.current = false;
        setBusy(false);
      }
    }
  }

  return (
    <section
      className="kova-tool-panel space-y-3 rounded-xl border p-4"
      aria-label="Enterprise images"
    >
      <h2 className="font-semibold">Workspace images</h2>
      <p className="text-sm text-muted-foreground">
        Generate an image using the organization's approved provider and negotiated allowance.
      </p>
      <form
        className="grid gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void generate();
        }}
      >
        <label className="grid gap-1 text-sm">
          Image description
          <textarea
            className="min-h-24 rounded-md border bg-background p-2"
            required
            maxLength={2000}
            value={prompt}
            disabled={busy}
            onChange={(event) => setPrompt(event.target.value)}
          />
        </label>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-sm">
            Shape
            <select
              className="rounded-md border bg-background p-2"
              value={aspectRatio}
              disabled={busy}
              onChange={(event) => setAspectRatio(event.target.value)}
            >
              <option value="1:1">Square</option>
              <option value="2:3">Portrait</option>
              <option value="3:2">Landscape</option>
            </select>
          </label>
          <label className="grid gap-1 text-sm">
            Quality
            <select
              className="rounded-md border bg-background p-2"
              value={quality}
              disabled={busy}
              onChange={(event) => setQuality(event.target.value)}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
            </select>
          </label>
        </div>
        <Button type="submit" disabled={busy || !prompt.trim()} className="justify-self-start">
          {busy ? "Generating…" : "Generate image"}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
      {image && (
        <div className="space-y-2">
          <img
            src={image}
            alt="Generated workspace image"
            className="max-h-96 max-w-full rounded-lg object-contain"
          />
          <Button asChild variant="outline">
            <a href={image} download="kova-workspace-image.png">
              Download PNG
            </a>
          </Button>
        </div>
      )}
    </section>
  );
}
