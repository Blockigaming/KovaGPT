import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { BarChart3, FlaskConical, Heart, History, Play, Plus, Search, Trash2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { AppShell } from "@/components/AppShell";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import { restoreDialogFocus } from "@/lib/dialog-return-focus";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { WorkspacePageHeader } from "@/components/WorkspacePageHeader";
import { useUser } from "@/components/auth/ClerkSafe";
import { listProjects, type ProjectSummary } from "@/lib/projects.functions";
import { listContextPacks, type ContextPack } from "@/lib/workspace.functions";
import {
  deletePromptTemplate,
  evaluatePrompt,
  listPromptHistory,
  listPromptTemplates,
  savePromptTemplate,
  updatePromptTemplate,
  type PromptTemplate,
  type PromptEvaluation,
  type PromptVersion,
} from "@/lib/professional.functions";
import { toast } from "sonner";
import {
  browserStoragePrincipal,
  isPrincipalBrowserStorageClearedEvent,
  PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT,
  principalScopedStorageKey,
  safeBrowserStorage,
  writePrincipalHandoff,
} from "@/lib/principal-browser-storage.mjs";
import { loadPrincipalStoredRecord, WORKSPACE_DEFAULTS_KEY_BASE } from "@/lib/settings-storage";
export const Route = createFileRoute("/prompt-studio")({
  component: PromptStudio,
  head: () => ({
    meta: [{ title: "KovaGPT Prompts" }, { name: "robots", content: "noindex" }],
  }),
});
const variables = (body: string) => [
  ...new Set([...body.matchAll(/{{\s*([\w -]{1,60})\s*}}/g)].map((match) => match[1].trim())),
];
const PROMPT_DRAFT_KEY_BASE = "kova-prompt-studio-draft";
const NO_ASSOCIATION = "__no_association__";
function PromptStudio() {
  const { isLoaded, isSignedIn, user } = useUser();
  const userKey = user?.id ?? null;
  const principal = isLoaded ? browserStoragePrincipal(userKey) : null;
  const draftKey = isLoaded ? principalScopedStorageKey(PROMPT_DRAFT_KEY_BASE, userKey) : null;
  const principalRef = useRef(principal);
  principalRef.current = principal;
  const generationRef = useRef(0);
  const dialogTriggerRef = useRef<HTMLButtonElement | null>(null);
  const inspectionRequestRef = useRef(0);
  const creatingRef = useRef(false);
  const deletingRef = useRef(false);
  const [deleting, setDeleting] = useState(false);
  const savedListHeadingRef = useRef<HTMLHeadingElement | null>(null);
  const completedDeleteRef = useRef<{
    principal: string;
    generation: number;
    url: string;
  } | null>(null);
  const deleteTriggerRef = useRef<{
    element: HTMLButtonElement;
    principal: string;
    generation: number;
    url: string;
  } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{
    item: PromptTemplate;
    principal: string;
    generation: number;
    url: string;
  } | null>(null);
  const restoreDeleteFocus = useCallback((closingDialog?: EventTarget | null) => {
    const trigger = deleteTriggerRef.current;
    if (
      !trigger ||
      trigger.principal !== principalRef.current ||
      trigger.generation !== generationRef.current ||
      trigger.url !== window.location.href
    )
      return;
    const active = document.activeElement;
    const heading = savedListHeadingRef.current;
    const focusRemainsInClosingDialog =
      closingDialog instanceof HTMLElement &&
      closingDialog.matches('[role="alertdialog"]') &&
      closingDialog.contains(active);
    if (
      active &&
      active !== document.body &&
      active !== trigger.element &&
      active !== heading &&
      !focusRemainsInClosingDialog
    )
      return;
    const target =
      trigger.element.isConnected && !trigger.element.disabled ? trigger.element : heading;
    restoreDialogFocus(target, trigger.url);
  }, []);

  const testingRequestRef = useRef(0);
  const launchingRef = useRef<number | null>(null);
  useEffect(
    () => () => {
      generationRef.current += 1;
      inspectionRequestRef.current += 1;
    },
    [],
  );
  const [dataPrincipal, setDataPrincipal] = useState<string | null>(null);
  const [dataGeneration, setDataGeneration] = useState(0);
  const dataReady =
    principal !== null && dataPrincipal === principal && dataGeneration === generationRef.current;
  const navigate = useNavigate();
  const list = useServerFn(listPromptTemplates),
    save = useServerFn(savePromptTemplate),
    update = useServerFn(updatePromptTemplate),
    remove = useServerFn(deletePromptTemplate),
    getProjects = useServerFn(listProjects),
    getPacks = useServerFn(listContextPacks);
  const getHistory = useServerFn(listPromptHistory),
    evaluate = useServerFn(evaluatePrompt);
  const [items, setItems] = useState<PromptTemplate[]>([]),
    [projects, setProjects] = useState<ProjectSummary[]>([]),
    [packs, setPacks] = useState<ContextPack[]>([]),
    [loading, setLoading] = useState(true),
    [error, setError] = useState<string | null>(null),
    [query, setQuery] = useState(""),
    [favorites, setFavorites] = useState(false),
    [folderFilter, setFolderFilter] = useState("all"),
    [name, setName] = useState(""),
    [category, setCategory] = useState("General"),
    [folder, setFolder] = useState("Unfiled"),
    [body, setBody] = useState(""),
    [projectId, setProjectId] = useState(""),
    [packId, setPackId] = useState(""),
    [creating, setCreating] = useState(false),
    [testing, setTesting] = useState<PromptTemplate | null>(null),
    [launching, setLaunching] = useState(false),
    [values, setValues] = useState<Record<string, string>>({}),
    [inspecting, setInspecting] = useState<PromptTemplate | null>(null),
    [versions, setVersions] = useState<PromptVersion[]>([]),
    [evaluations, setEvaluations] = useState<PromptEvaluation[]>([]),
    [historyLoading, setHistoryLoading] = useState(false),
    [editBody, setEditBody] = useState(""),
    [rating, setRating] = useState(5),
    [notes, setNotes] = useState("");
  const editBodyRef = useRef(editBody);
  editBodyRef.current = editBody;
  const draftRef = useRef({ name, category, folder, body, projectId, packId });
  draftRef.current = { name, category, folder, body, projectId, packId };
  useEffect(() => {
    creatingRef.current = false;
    deletingRef.current = false;
    setDeleting(false);
    completedDeleteRef.current = null;
    setDeleteTarget(null);
    setCreating(false);
    const generation = generationRef.current + 1;
    generationRef.current = generation;
    setDataPrincipal(null);
    setDataGeneration(generation);
    setItems([]);
    setProjects([]);
    setPacks([]);
    setLoading(true);
    setError(null);
    setQuery("");
    setFavorites(false);
    setFolderFilter("all");
    setName("");
    setCategory("General");
    setFolder("Unfiled");
    setBody("");
    setProjectId("");
    setPackId("");
    setTesting(null);
    setLaunching(false);
    setValues({});
    setInspecting(null);
    setVersions([]);
    setEvaluations([]);
    setHistoryLoading(false);
    setEditBody("");
    if (!principal || !draftKey) return;

    const defaults = loadPrincipalStoredRecord(WORKSPACE_DEFAULTS_KEY_BASE, userKey, {
      migrateLegacyGuest: userKey === null,
    });
    if (typeof defaults?.prompt === "string") setCategory(defaults.prompt);
    try {
      const saved = JSON.parse(safeBrowserStorage("localStorage")?.getItem(draftKey) ?? "null") as {
        name?: string;
        folder?: string;
        category?: string;
        body?: string;
        projectId?: string;
        packId?: string;
      } | null;
      if (saved) {
        setName(saved.name ?? "");
        setFolder(saved.folder ?? "Unfiled");
        setCategory(saved.category ?? "General");
        setBody(saved.body ?? "");
        setProjectId(saved.projectId ?? "");
        setPackId(saved.packId ?? "");
      }
    } catch {
      safeBrowserStorage("localStorage")?.removeItem(draftKey);
    }
    if (generationRef.current !== generation || principalRef.current !== principal) return;
    setDataPrincipal(principal);
    setDataGeneration(generation);

    if (!isSignedIn) {
      setLoading(false);
      return;
    }
    Promise.all([list({}), getProjects({}), getPacks({})])
      .then(([prompts, p, context]) => {
        if (generationRef.current !== generation || principalRef.current !== principal) return;
        setItems(prompts);
        setProjects(p);
        setPacks(context);
      })
      .catch((e) => {
        if (generationRef.current !== generation || principalRef.current !== principal) return;
        setError(e instanceof Error ? e.message : "Prompt Studio could not be loaded");
      })
      .finally(() => {
        if (generationRef.current === generation && principalRef.current === principal) {
          setLoading(false);
        }
      });
  }, [draftKey, getPacks, getProjects, isSignedIn, list, principal, userKey]);

  useEffect(() => {
    if (!isLoaded || !principal) return;
    const reset = (event: Event) => {
      if (!isPrincipalBrowserStorageClearedEvent(event, userKey)) return;
      const generation = generationRef.current + 1;
      generationRef.current = generation;
      setDataPrincipal(principal);
      setDataGeneration(generation);
      setItems([]);
      setProjects([]);
      setPacks([]);
      setLoading(false);
      setError(null);
      setQuery("");
      setFavorites(false);
      setFolderFilter("all");
      setName("");
      setCategory("General");
      setFolder("Unfiled");
      setBody("");
      setProjectId("");
      setPackId("");
      creatingRef.current = false;
      deletingRef.current = false;
      setDeleting(false);
      completedDeleteRef.current = null;
      setDeleteTarget(null);
      setCreating(false);
      setTesting(null);
      setLaunching(false);
      setValues({});
      setInspecting(null);
      setVersions([]);
      setEvaluations([]);
      setHistoryLoading(false);
      setEditBody("");
    };
    window.addEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
    return () => window.removeEventListener(PRINCIPAL_BROWSER_STORAGE_CLEARED_EVENT, reset);
  }, [isLoaded, principal, userKey]);

  useEffect(() => {
    if (!dataReady || !draftKey) return;
    const generation = generationRef.current;
    const handle = window.setTimeout(() => {
      if (generation !== generationRef.current || principalRef.current !== principal) return;
      const storage = safeBrowserStorage("localStorage");
      if (name || body)
        storage?.setItem(
          draftKey,
          JSON.stringify({ name, folder, category, body, projectId, packId }),
        );
      else storage?.removeItem(draftKey);
    }, 250);
    return () => window.clearTimeout(handle);
  }, [body, category, dataReady, draftKey, folder, name, packId, principal, projectId]);
  const visible = useMemo(
    () =>
      items
        .filter(
          (item) =>
            (!favorites || item.favorite) &&
            (folderFilter === "all" || item.folder === folderFilter) &&
            `${item.name} ${item.category} ${item.body}`
              .toLowerCase()
              .includes(query.toLowerCase()),
        )
        .sort(
          (a, b) =>
            Number(b.favorite) - Number(a.favorite) ||
            Date.parse(b.last_used_at ?? b.updated_at) - Date.parse(a.last_used_at ?? a.updated_at),
        ),
    [items, favorites, folderFilter, query],
  );
  useLayoutEffect(() => {
    const completed = completedDeleteRef.current;
    if (!completed) return;
    completedDeleteRef.current = null;
    if (
      completed.principal === principalRef.current &&
      completed.generation === generationRef.current &&
      completed.url === window.location.href &&
      !deleteTriggerRef.current?.element.isConnected
    )
      restoreDeleteFocus();
  }, [items, restoreDeleteFocus]);
  const confirmDelete = async () => {
    if (
      !deleteTarget ||
      !dataReady ||
      !isSignedIn ||
      deletingRef.current ||
      deleteTarget.generation !== generationRef.current ||
      deleteTarget.principal !== principalRef.current
    )
      return;
    const { item, principal: deletePrincipal, generation, url } = deleteTarget;
    const isCurrent = () =>
      generation === generationRef.current && principalRef.current === deletePrincipal;
    deletingRef.current = true;
    setDeleting(true);
    setDeleteTarget(null);
    try {
      await remove({ data: { id: item.id } });
      if (!isCurrent()) return;
      completedDeleteRef.current = { principal: deletePrincipal, generation, url };
      setItems((all) => all.filter((value) => value.id !== item.id));
    } catch (reason) {
      if (!isCurrent()) return;
      toast.error(reason instanceof Error ? reason.message : "Prompt could not be deleted");
    } finally {
      if (isCurrent()) {
        deletingRef.current = false;
        setDeleting(false);
      }
    }
  };
  const create = async () => {
    if (
      creatingRef.current ||
      !dataReady ||
      dataGeneration !== generationRef.current ||
      !name.trim() ||
      !body.trim()
    )
      return;
    const generation = generationRef.current;
    const submittedDraft = draftRef.current;
    creatingRef.current = true;
    setCreating(true);
    try {
      const item = await save({
        data: {
          name,
          category,
          body,
          variables: variables(body),
          project_id: projectId || null,
          context_pack_id: packId || null,
          favorite: false,
          folder,
        },
      });
      if (generation !== generationRef.current || principalRef.current !== principal) return;
      setItems((all) => [item, ...all]);
      if (JSON.stringify(draftRef.current) === JSON.stringify(submittedDraft)) {
        setName("");
        setBody("");
        safeBrowserStorage("localStorage")?.removeItem(draftKey!);
      }
      toast.success("Prompt saved");
    } catch (e) {
      if (generation === generationRef.current && principalRef.current === principal) {
        toast.error(e instanceof Error ? e.message : "Prompt could not be saved");
      }
    } finally {
      if (generation === generationRef.current && principalRef.current === principal) {
        creatingRef.current = false;
        setCreating(false);
      }
    }
  };
  const launch = async (item: PromptTemplate) => {
    if (!dataReady || dataGeneration !== generationRef.current) return;
    const generation = generationRef.current;
    const request = testingRequestRef.current;
    if (launchingRef.current === request) return;
    launchingRef.current = request;
    setLaunching(true);
    let prompt = item.body;
    for (const variable of item.variables)
      prompt = prompt.replaceAll(
        new RegExp(`{{\\s*${variable.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*}}`, "g"),
        values[variable] ?? "",
      );
    try {
      await update({
        data: { id: item.id, last_used_at: new Date().toISOString(), increment_use: true },
      });
    } catch {
      if (
        request === testingRequestRef.current &&
        generation === generationRef.current &&
        principalRef.current === principal
      ) {
        toast.warning("Prompt prepared, but usage analytics could not be updated.");
      }
    }
    if (
      request !== testingRequestRef.current ||
      generation !== generationRef.current ||
      principalRef.current !== principal
    )
      return;
    launchingRef.current = null;
    setLaunching(false);
    const pack = packs.find((value) => value.id === item.context_pack_id);
    const handoff = writePrincipalHandoff(
      safeBrowserStorage("sessionStorage"),
      "kova-prompt-launch",
      isLoaded ? userKey : undefined,
      { prompt, pack },
    );
    if (!handoff.ok) {
      toast.error("Prompt could not be prepared. Reload and try again.");
      return;
    }
    navigate({ to: "/" });
  };
  return (
    <AppShell utilitiesInHeader>
      <main
        id="main-content"
        tabIndex={-1}
        data-ui-reference="claude.project.instructions"
        className={"kova-tool-page " + "mx-auto w-full max-w-6xl px-4 py-7 sm:px-6"}
      >
        <WorkspacePageHeader
          icon={FlaskConical}
          title="Prompt Studio"
          titleId="prompt-studio-title"
          description="Build reusable prompts with variables, Projects, and Context Packs, then test them in chat."
        />
        {!isSignedIn && !loading ? (
          <div className="mt-6 rounded-2xl border p-8 text-center">
            Sign in to save reusable prompts.
          </div>
        ) : loading || !dataReady ? (
          <div className="mt-6 h-48 animate-pulse rounded-2xl bg-muted" />
        ) : error ? (
          <div role="alert" className="mt-6 rounded-xl border border-destructive/40 p-4">
            <p>{error}</p>
            <Button
              variant="outline"
              onClick={() => location.reload()}
              className="mt-3   border  text-sm hover:bg-accent"
            >
              Retry
            </Button>
          </div>
        ) : (
          <>
            <section
              className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4"
              aria-label="Prompt analytics"
            >
              {[
                ["Prompts", items.length],
                ["Folders", new Set(items.map((item) => item.folder)).size],
                ["Total launches", items.reduce((sum, item) => sum + item.use_count, 0)],
                ["Evaluated", items.filter((item) => item.use_count > 0).length],
              ].map(([label, value]) => (
                <div key={String(label)} className="rounded-2xl border bg-card/40 p-4">
                  <div className="text-xs text-muted-foreground">{label}</div>
                  <div className="mt-1 text-2xl font-semibold">{value}</div>
                </div>
              ))}
            </section>
            <div className="mt-6 grid gap-6 lg:grid-cols-[.85fr_1.15fr]">
              <section className={"kova-tool-panel " + "rounded-2xl border p-4"}>
                <h2 className="font-semibold">New prompt</h2>
                <div className="mt-3 grid gap-3">
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    className="  border bg-background "
                    placeholder="Prompt name"
                    aria-label="Prompt name"
                  />
                  <div className="grid grid-cols-2 gap-3">
                    <label className="grid min-w-0 gap-1.5 text-xs text-muted-foreground">
                      Folder
                      <Input
                        value={folder}
                        onChange={(e) => setFolder(e.target.value)}
                        className="  border bg-background "
                        placeholder="Folder"
                        aria-label="Prompt folder"
                      />
                    </label>
                    <label className="grid min-w-0 gap-1.5 text-xs text-muted-foreground">
                      Category
                      <Input
                        value={category}
                        onChange={(e) => setCategory(e.target.value)}
                        className="  border bg-background "
                        placeholder="Category"
                        aria-label="Prompt category"
                      />
                    </label>
                  </div>
                  <Textarea
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    className="min-h-40  border bg-background "
                    placeholder="Draft a brief for {{audience}} about {{topic}}"
                    aria-label="Prompt template"
                  />
                  <div className="text-xs text-muted-foreground">
                    Variables found:{" "}
                    {variables(body).join(", ") || "None. Use {{variable}} syntax."}
                  </div>
                  <Select
                    value={projectId || NO_ASSOCIATION}
                    onValueChange={(value) => setProjectId(value === NO_ASSOCIATION ? "" : value)}
                  >
                    <SelectTrigger aria-label="Associate Project" className=" ">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_ASSOCIATION}>No Project</SelectItem>
                      {projects.map((project) => (
                        <SelectItem key={project.id} value={project.id}>
                          {project.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select
                    value={packId || NO_ASSOCIATION}
                    onValueChange={(value) => setPackId(value === NO_ASSOCIATION ? "" : value)}
                  >
                    <SelectTrigger aria-label="Attach Context Pack" className=" ">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NO_ASSOCIATION}>No Context Pack</SelectItem>
                      {packs.map((pack) => (
                        <SelectItem key={pack.id} value={pack.id}>
                          {pack.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="default"
                    disabled={creating || !name.trim() || !body.trim()}
                    onClick={create}
                    className="inline-flex  items-center justify-center gap-2  bg-foreground  text-background disabled:opacity-50"
                  >
                    <Plus className="h-4 w-4" />
                    {creating ? "Saving…" : "Save prompt"}
                  </Button>
                </div>
              </section>
              <section>
                <h2 ref={savedListHeadingRef} tabIndex={-1} className="mb-3 font-semibold">
                  Saved prompts
                </h2>
                {deleting ? (
                  <p role="status" className="mb-2 text-sm text-muted-foreground">
                    Deleting prompt…
                  </p>
                ) : null}
                <div className="flex flex-wrap gap-2 sm:flex-nowrap">
                  <label className="relative min-w-0 flex-1 basis-full sm:basis-auto">
                    <span className="sr-only">Search prompts</span>
                    <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      className=" w-full  border bg-background pl-9"
                      placeholder="Search prompts"
                    />
                  </label>
                  <Select value={folderFilter} onValueChange={setFolderFilter}>
                    <SelectTrigger aria-label="Filter prompt folder" className="w-40 shrink-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All folders</SelectItem>
                      {[...new Set(items.map((item) => item.folder))].sort().map((value) => (
                        <SelectItem key={value} value={value}>
                          {value}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Button
                    variant="ghost"
                    aria-pressed={favorites}
                    onClick={() => setFavorites((v) => !v)}
                    className={`  border  ${favorites ? "bg-foreground text-background" : ""}`}
                  >
                    <Heart className="h-4 w-4" />
                    <span className="sr-only">Favorites only</span>
                  </Button>
                </div>
                {visible.length === 0 ? (
                  <div className="mt-3 rounded-2xl border p-10 text-center text-sm text-muted-foreground">
                    <p>
                      {items.length === 0
                        ? "No saved prompts yet. Create a reusable prompt to begin."
                        : "No prompts match your search or filters."}
                    </p>
                    {query || favorites || folderFilter !== "all" ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setQuery("");
                          setFavorites(false);
                          setFolderFilter("all");
                        }}
                        className="mt-3   border  text-sm text-foreground hover:bg-accent"
                      >
                        Clear filters
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  <ul className="mt-3 space-y-3">
                    {visible.map((item) => (
                      <li key={item.id} className="rounded-2xl border bg-card/40 p-4">
                        <div className="flex items-start gap-3">
                          <div className="min-w-0 flex-1">
                            <h3 className="font-medium">{item.name}</h3>
                            <p className="text-xs text-muted-foreground">
                              {item.folder} · {item.category} · {item.use_count} launches
                              {item.last_used_at
                                ? ` · Used ${new Date(item.last_used_at).toLocaleDateString()}`
                                : ""}
                            </p>
                            <p className="mt-2 line-clamp-3 whitespace-pre-wrap text-sm">
                              {item.body}
                            </p>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`${item.favorite ? "Unfavorite" : "Favorite"} ${item.name}`}
                            onClick={async () => {
                              const generation = generationRef.current;
                              try {
                                await update({ data: { id: item.id, favorite: !item.favorite } });
                                if (
                                  generation !== generationRef.current ||
                                  principalRef.current !== principal
                                )
                                  return;
                                setItems((all) =>
                                  all.map((value) =>
                                    value.id === item.id
                                      ? { ...value, favorite: !value.favorite }
                                      : value,
                                  ),
                                );
                              } catch (reason) {
                                if (
                                  generation !== generationRef.current ||
                                  principalRef.current !== principal
                                )
                                  return;
                                toast.error(
                                  reason instanceof Error
                                    ? reason.message
                                    : "Favorite could not be updated",
                                );
                              }
                            }}
                            className="grid   place-items-center  hover:bg-accent"
                          >
                            <Heart className={`h-4 w-4 ${item.favorite ? "fill-current" : ""}`} />
                          </Button>
                          <Button
                            variant="ghost"
                            size="icon"
                            aria-label={`Delete ${item.name}`}
                            disabled={deleting}
                            aria-busy={deleting || undefined}
                            onClick={(event) => {
                              if (!dataReady || !isSignedIn || !principal || deletingRef.current)
                                return;
                              deleteTriggerRef.current = {
                                element: event.currentTarget,
                                principal,
                                generation: generationRef.current,
                                url: window.location.href,
                              };
                              setDeleteTarget({
                                item,
                                principal,
                                generation: generationRef.current,
                                url: window.location.href,
                              });
                            }}
                            className="grid   place-items-center  text-destructive hover:bg-destructive/10 disabled:cursor-wait disabled:opacity-50"
                          >
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        </div>
                        <Button
                          variant="default"
                          onClick={(event) => {
                            dialogTriggerRef.current = event.currentTarget;
                            testingRequestRef.current += 1;
                            setLaunching(false);
                            setTesting(item);
                            setValues({});
                          }}
                          className="mt-3 inline-flex  items-center gap-2  bg-foreground  text-sm text-background"
                        >
                          <Play className="h-4 w-4" />
                          Test in chat
                        </Button>
                        <Button
                          variant="outline"
                          onClick={async (event) => {
                            dialogTriggerRef.current = event.currentTarget;
                            const request = ++inspectionRequestRef.current;
                            const generation = generationRef.current;
                            setVersions([]);
                            setEvaluations([]);
                            setNotes("");
                            setInspecting(item);
                            setEditBody(item.body);
                            setHistoryLoading(true);
                            try {
                              const history = await getHistory({ data: { prompt_id: item.id } });
                              if (
                                request !== inspectionRequestRef.current ||
                                generation !== generationRef.current ||
                                principalRef.current !== principal
                              )
                                return;
                              setVersions(history.versions);
                              setEvaluations(history.evaluations);
                            } catch (reason) {
                              if (
                                request !== inspectionRequestRef.current ||
                                generation !== generationRef.current ||
                                principalRef.current !== principal
                              )
                                return;
                              toast.error(
                                reason instanceof Error
                                  ? reason.message
                                  : "History could not be loaded",
                              );
                            } finally {
                              if (
                                request === inspectionRequestRef.current &&
                                generation === generationRef.current &&
                                principalRef.current === principal
                              ) {
                                setHistoryLoading(false);
                              }
                            }
                          }}
                          className="mt-3 ml-2 inline-flex  items-center gap-2  border  text-sm hover:bg-accent"
                        >
                          <History className="h-4 w-4" /> Versions & evaluation
                        </Button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
        {testing && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) {
                testingRequestRef.current += 1;
                setTesting(null);
              }
            }}
          >
            <DialogContent
              className="sm:max-w-lg"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                dialogTriggerRef.current?.focus();
              }}
            >
              <DialogTitle className="pr-10">Test {testing.name}</DialogTitle>
              <DialogDescription>Fill in any variables, then launch a new chat.</DialogDescription>
              {testing.variables.length ? (
                <div className="mt-4 space-y-3">
                  {testing.variables.map((variable) => (
                    <label key={variable} className="block text-sm font-medium">
                      {variable}
                      <Input
                        value={values[variable] ?? ""}
                        onChange={(e) =>
                          setValues((all) => ({ ...all, [variable]: e.target.value }))
                        }
                        className="mt-1  w-full  border bg-background "
                      />
                    </label>
                  ))}
                </div>
              ) : (
                <p className="mt-2 text-sm text-muted-foreground">This prompt has no variables.</p>
              )}
              <div className="mt-5 flex justify-end gap-2">
                <Button
                  variant="ghost"
                  onClick={() => {
                    testingRequestRef.current += 1;
                    setTesting(null);
                  }}
                  className="   hover:bg-accent"
                >
                  Cancel
                </Button>
                <Button
                  variant="default"
                  disabled={launching}
                  onClick={() => launch(testing)}
                  className="  bg-foreground  text-background"
                >
                  {launching ? "Preparing…" : "Launch new chat"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
        )}
        {inspecting ? (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) {
                inspectionRequestRef.current += 1;
                setInspecting(null);
              }
            }}
          >
            <DialogContent
              className="sm:max-w-3xl"
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                dialogTriggerRef.current?.focus();
              }}
            >
              <div className="flex items-start justify-between gap-3 pr-10">
                <div>
                  <DialogTitle>{inspecting.name}</DialogTitle>
                  <DialogDescription className="text-xs">
                    Edit with automatic revision capture and evaluate actual prompt use.
                  </DialogDescription>
                </div>
                <Button
                  variant="ghost"
                  onClick={() => {
                    inspectionRequestRef.current += 1;
                    setInspecting(null);
                  }}
                  className="   hover:bg-accent"
                >
                  Close
                </Button>
              </div>
              {historyLoading ? (
                <div
                  role="status"
                  aria-label="Loading prompt history"
                  className="mt-4 h-32 animate-pulse rounded-xl bg-muted"
                />
              ) : (
                <div className="mt-5 grid gap-5 md:grid-cols-2">
                  <section>
                    <h3 className="text-sm font-semibold">Current prompt</h3>
                    <Textarea
                      aria-label="Current prompt"
                      value={editBody}
                      onChange={(e) => setEditBody(e.target.value)}
                      className="mt-2 min-h-56 w-full  border bg-background "
                    />
                    <Button
                      variant="default"
                      disabled={!editBody.trim() || editBody === inspecting.body}
                      onClick={async () => {
                        const generation = generationRef.current;
                        const request = inspectionRequestRef.current;
                        try {
                          await update({
                            data: {
                              id: inspecting.id,
                              body: editBody,
                              variables: variables(editBody),
                            },
                          });
                          if (
                            generation !== generationRef.current ||
                            principalRef.current !== principal
                          )
                            return;
                          setItems((all) =>
                            all.map((item) =>
                              item.id === inspecting.id
                                ? {
                                    ...item,
                                    body: editBody,
                                    variables: variables(editBody),
                                    updated_at: new Date().toISOString(),
                                  }
                                : item,
                            ),
                          );
                          toast.success("Prompt revision saved");
                          if (request === inspectionRequestRef.current) {
                            if (editBodyRef.current === editBody) setInspecting(null);
                            else
                              setInspecting((current) =>
                                current ? { ...current, body: editBody } : current,
                              );
                          }
                        } catch (reason) {
                          if (
                            generation !== generationRef.current ||
                            principalRef.current !== principal
                          )
                            return;
                          toast.error(
                            reason instanceof Error
                              ? reason.message
                              : "Revision could not be saved",
                          );
                        }
                      }}
                      className="mt-2   bg-foreground  text-sm text-background disabled:opacity-50"
                    >
                      Save revision
                    </Button>
                    <h3 className="mt-5 text-sm font-semibold">Previous versions</h3>
                    {versions.length ? (
                      <ul className="mt-2 space-y-2">
                        {versions.map((version) => (
                          <li key={version.id} className="rounded-xl border p-3">
                            <div className="text-xs font-medium">
                              Version {version.version} ·{" "}
                              {new Date(version.created_at).toLocaleString()}
                            </div>
                            <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs text-muted-foreground">
                              {version.body}
                            </p>
                            <Button
                              variant="link"
                              onClick={() => setEditBody(version.body)}
                              className="mt-2 text-xs font-medium hover:underline"
                            >
                              Restore into editor
                            </Button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">
                        No earlier revisions yet.
                      </p>
                    )}
                  </section>
                  <section>
                    <h3 className="text-sm font-semibold">Evaluate this prompt</h3>
                    <div className="mt-2 flex gap-1" role="radiogroup" aria-label="Prompt rating">
                      {[1, 2, 3, 4, 5].map((value) => (
                        <Button
                          variant="ghost"
                          key={value}
                          role="radio"
                          aria-checked={rating === value}
                          onClick={() => setRating(value)}
                          className={`grid   place-items-center  border ${rating === value ? "bg-foreground text-background" : ""}`}
                        >
                          {value}
                        </Button>
                      ))}
                    </div>
                    <Textarea
                      aria-label="Evaluation notes"
                      value={notes}
                      onChange={(e) => setNotes(e.target.value)}
                      maxLength={2000}
                      placeholder="What worked? What should change?"
                      className="mt-2 min-h-24 w-full  border bg-background "
                    />
                    <Button
                      variant="outline"
                      onClick={async () => {
                        const generation = generationRef.current;
                        const request = inspectionRequestRef.current;
                        try {
                          const result = await evaluate({
                            data: { prompt_id: inspecting.id, rating, notes },
                          });
                          if (
                            request !== inspectionRequestRef.current ||
                            generation !== generationRef.current ||
                            principalRef.current !== principal
                          )
                            return;
                          setEvaluations((all) => [result, ...all]);
                          setNotes((current) => (current === notes ? "" : current));
                          toast.success("Evaluation saved");
                        } catch (reason) {
                          if (
                            request !== inspectionRequestRef.current ||
                            generation !== generationRef.current ||
                            principalRef.current !== principal
                          )
                            return;
                          toast.error(
                            reason instanceof Error
                              ? reason.message
                              : "Evaluation could not be saved",
                          );
                        }
                      }}
                      className="mt-2 inline-flex  items-center gap-2  border  text-sm"
                    >
                      <BarChart3 className="h-4 w-4" />
                      Save evaluation
                    </Button>
                    <h3 className="mt-5 text-sm font-semibold">Evaluation history</h3>
                    {evaluations.length ? (
                      <ul className="mt-2 space-y-2">
                        {evaluations.map((evaluation) => (
                          <li key={evaluation.id} className="rounded-xl border p-3 text-sm">
                            <div className="font-medium">{evaluation.rating}/5</div>
                            <p className="mt-1 whitespace-pre-wrap text-xs text-muted-foreground">
                              {evaluation.notes || "No notes"}
                            </p>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="mt-2 text-sm text-muted-foreground">No evaluations yet.</p>
                    )}
                  </section>
                </div>
              )}
            </DialogContent>
          </Dialog>
        ) : null}
        <ConfirmActionDialog
          open={!!deleteTarget && dataReady && deleteTarget.principal === principal}
          onOpenChange={(open) => {
            if (!open) setDeleteTarget(null);
          }}
          title="Delete prompt?"
          description={`Delete “${deleteTarget?.item.name ?? "this prompt"}”? This cannot be undone.`}
          confirmLabel="Delete prompt"
          destructive
          disabled={deleting}
          onConfirm={() => void confirmDelete()}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            restoreDeleteFocus(event.target);
          }}
        />
      </main>
    </AppShell>
  );
}
