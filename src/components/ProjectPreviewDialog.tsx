import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { useUser } from "@/components/auth/ClerkSafe";
import { TypedFilePreview } from "@/components/TypedFilePreview";
import "@/styles/project-preview.css";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { getProject, type ProjectDetail } from "@/lib/projects.functions";
import { listFiles, type ProjectFile } from "@/lib/project-workspace.functions";

type PreviewState = {
  scope: string;
  project?: ProjectDetail;
  files?: ProjectFile[];
  error?: string;
};

export function ProjectPreviewDialog({
  owner,
  projectId,
  isCurrent,
  onClose,
  onCloseAutoFocus,
  onShare,
  onUseInChat,
}: {
  owner: string;
  projectId: string;
  isCurrent: () => boolean;
  onClose: () => void;
  onCloseAutoFocus: (event: Event) => void;
  onShare?: () => void;
  onUseInChat?: () => void;
}) {
  const { isLoaded, isSignedIn, user } = useUser();
  const scope = JSON.stringify([owner, projectId, isLoaded, isSignedIn, user?.id]);
  const currentScope = useRef(scope);
  currentScope.current = scope;
  const currentRef = useRef(isCurrent);
  currentRef.current = isCurrent;
  const authorized = Boolean(isLoaded && isSignedIn && user?.id === owner);
  const get = useServerFn(getProject);
  const files = useServerFn(listFiles);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<PreviewState>({ scope });
  const visible = state.scope === scope && authorized ? state : { scope };

  useEffect(() => {
    if (!authorized || !currentRef.current()) return;
    const controller = new AbortController();
    const current = () =>
      !controller.signal.aborted && currentScope.current === scope && currentRef.current();
    setState({ scope });
    void (async () => {
      try {
        const project = await get({ data: { id: projectId }, signal: controller.signal });
        if (!current()) return;
        if (!project || project.id !== projectId || project.deletion_requested_at)
          throw new Error("unavailable");
        const rows = await files({
          data: { project_id: projectId, kind: "all" },
          signal: controller.signal,
        });
        if (!current()) return;
        if (!Array.isArray(rows) || rows.some((file) => file.project_id !== projectId))
          throw new Error("invalid_files");
        setState({ scope, project, files: rows });
      } catch {
        if (current())
          setState({
            scope,
            error:
              "This project could not be previewed. It may have changed, or your access may have ended.",
          });
      }
    })();
    return () => controller.abort();
  }, [scope, authorized, projectId, attempt, get, files]);

  if (!authorized || !isCurrent()) return null;
  const text = visible.project
    ? [
        visible.project.name,
        visible.project.description || "No description.",
        "Project instructions",
        visible.project.system_prompt || "No project instructions.",
        `Files (${visible.files?.length ?? 0})`,
        ...(visible.files?.length
          ? visible.files.map((file) => `${file.name} · ${file.mime_type || "File"}`)
          : ["No files in this project."]),
      ].join("\n\n")
    : null;
  return (
    <Dialog
      open
      attachmentPreview="library"
      onOpenChange={(open) => {
        if (!open && isCurrent()) onClose();
      }}
    >
      <DialogContent
        attachmentPreview="library"
        className="kova-library-text-viewer"
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <DialogTitle className="sr-only">{visible.project?.name || "Project preview"}</DialogTitle>
        <DialogDescription className="sr-only">
          Project instructions and the files available to your account.
        </DialogDescription>
        {visible.project && text ? (
          <>
            <TypedFilePreview
              scope={scope}
              source={{ name: visible.project.name, mimeType: "text/plain", text }}
              // The preview's own close sits in its header, so the dialog's
              // corner close no longer covers More options on a phone.
              onClose={() => {
                if (isCurrent()) onClose();
              }}
              onShare={
                visible.project.role === "owner" && !visible.project.archived_at
                  ? onShare
                  : undefined
              }
            />
            {onUseInChat && !visible.project.archived_at ? (
              <div className="flex justify-end gap-2 p-4">
                <Button
                  onClick={() => {
                    if (isCurrent()) onUseInChat();
                  }}
                >
                  Use in chat
                </Button>
              </div>
            ) : null}
          </>
        ) : (
          <div className="space-y-3 p-6">
            <p role={visible.error ? "alert" : "status"}>
              {visible.error || "Loading project preview…"}
            </p>
            {visible.error ? (
              <Button variant="outline" onClick={() => setAttempt((value) => value + 1)}>
                Try again
              </Button>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
