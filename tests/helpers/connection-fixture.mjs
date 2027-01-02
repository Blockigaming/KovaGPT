import { build } from "esbuild";
import path from "node:path";
import { statSync, readFileSync } from "node:fs";

// Isolated local fixtures: no provider, auth, database, or deployment calls.
const root = process.cwd();
const mocks = {
  "@tanstack/react-router": `
    import {useCallback,useSyncExternalStore} from "react";
    const subscribe = (notify) => {
      addEventListener("popstate",notify);
      return () => removeEventListener("popstate",notify);
    };
    export const useLocation = ({select}) => select({
      searchStr:useSyncExternalStore(subscribe,()=>window.location.search)
    });
    export const useNavigate = () => useCallback(({to,search,replace}={})=>{
      const url=new URL(to??location.pathname,location.href);
      if (search) url.search=new URLSearchParams(search).toString();
      history[replace?"replaceState":"pushState"]({}, "", url);
      dispatchEvent(new PopStateEvent("popstate"));
      return Promise.resolve();
    },[]);
    export const createFileRoute = () => (route) => route;
    export const Link = ({ to, ...props }) => <a href={to} {...props} />;
  `,
  "@tanstack/react-start": `export const useServerFn=fn=>fn;export const createClientOnlyFn=fn=>fn;`,
  "@/components/AppShell": `export const AppShell=({children})=>children;`,
  "@/components/WorkspacePageHeader": `export const WorkspacePageHeader=({title,titleId,description,actions})=><header className="kova-page-header"><h1 id={titleId}>{title}</h1><p>{description}</p>{actions}</header>;`,
  "@/components/auth/ClerkSafe": `export const useUser=()=>({isLoaded:true,isSignedIn:!!window.testOwner,user:window.testOwner?{id:window.testOwner,primaryEmailAddress:{emailAddress:"owner@example.test",verification:{status:"verified"}}}:null});export const SignInButton=({children})=>children;`,
  "@/components/WorkflowSkillsPanel": `export const WorkflowSkillsPanel=()=>null;`,
  "@/integrations/supabase/client": `export const getSupabaseClientConfigStatus=()=>({configured:false});export const supabase={auth:{resend:async()=>({error:null})}};`,
  "@/utils/plan.functions": `export const getMyPlanTier=async({data})=>({ownerId:data.ownerId,tier:window.testTier??'free'});`,

  "@/lib/auth-fetch": `export const authFetch=async(url,init)=>{if(url==="/api/integrations/accounts")return {ok:true,json:async()=>window.otherStatus};if(url==="/api/finances/manage"&&init?.method!=="POST")return {ok:true,json:async()=>({configured:false,planEligible:false,connections:[]})};window.operations.push([url.startsWith("/api/integrations/")?"provider-request":"github-auth",url,init]);if(url.endsWith("/disconnect")){window.otherStatus.accounts=[];return {ok:true,json:async()=>({providerRevoked:false})}}return {ok:false,json:async()=>({})}};export const fetchWithTimeoutAuthenticated=authFetch;`,
  "@/lib/connection-check.functions": `export const checkConnectionRead=async({data,headers})=>{if(headers?.["X-Kova-Owner"]!==window.testOwner)throw new Error("Owner binding is required");window.operations.push(["live-check",data]);return window.checkResult??{verified:true}}`,
  "@/lib/connected-accounts.functions": `
    export const searchConnectedAccount=async({data,headers})=>{
      if(headers?.["X-Kova-Owner"]!==window.testOwner) throw new Error("Owner binding is required");
      window.operations.push(["provider-read",data]);
      const error=window.readError;
      if(window.holdRead) {
        window.holdRead=false;
        await new Promise(resolve=>{window.releaseRead=resolve});
      }
      if(error) return {error};
      return {service:"Outlook",results:[{id:"result-1",title:"Actual fixture result",url:"https://outlook.live.com/mail/result-1",snippet:"Read result from the isolated fixture"}],limited:true};
    };
    export const refreshConnectedAccess=async()=>({ok:true});
  `,
  "@/lib/connector-write.functions": `
    export const getConnectorWriteAccess=async()=>({enabled:!!window.writeAccess});
    export const setConnectorWriteAccess=async({data})=>{window.operations.push(["write-access",data]);window.writeAccess=data.enabled;return {enabled:data.enabled}};
    export const createOneDriveFolder=async({data})=>{window.operations.push(["create-folder",data]);return {created:true}};
    export const createOutlookDraft=async({data})=>{window.operations.push(["create-draft",data]);return {created:true}};
    export const sendOutlookMessage=async({data})=>{window.operations.push(["send-outlook",data]);return {created:true}};
    export const createLinearIssue=async({data})=>{window.operations.push(["create-linear-issue",data]);return {created:true}};
    export const createOutlookEvent=async({data})=>{window.operations.push(["create-event",data]);return {created:true}};
    export const createGoogleDriveFolder=async({data})=>{window.operations.push(["drive-folder",data]);return {created:true}};
    export const runConnectorWriteAction=async({data,headers})=>{if(headers?.["X-Kova-Owner"]!==window.testOwner)throw new Error("Owner binding is required");window.operations.push(["reviewed-provider-write",data]);return {ok:true}};
    export const loadTanaProposalSchema=async()=>({schema:"{}"});
  `,
  "@/lib/connector-submissions.functions": `
    export const listPublishedConnectorSubmissions=async()=>[];
    export const listConnectorSubmissions=async()=>({own:window.submissions??[],queue:[],reviewer:false});
    export const checkConnectorSource=async({data})=>{window.operations.push(["validate-source",data]);return {label:"HTTPS URL saved for manual server review",reference:null}};
    export const saveConnectorSubmission=async({data})=>{
      const row={...data,revision:data.revision+1,status:"draft",review_note:null,updated_at:"2026-11-23"};
      window.submissions=[row]; return row;
    };
    export const submitConnectorForReview=async({data})=>{
      const row={...window.submissions[0],status:"submitted"}; window.submissions=[row];
      window.operations.push(["submit-for-review",data]); return row;
    };
    export const reviewConnectorSubmission=async()=>({saved:true});
  `,
  "@/lib/google-client": `export const getGoogleStatus=async()=>window.googleStatus;export const startGoogleConnect=async(...args)=>{window.operations.push(["google-connect",...args])};export const disconnectGoogleAccount=async(...args)=>{window.operations.push(["google-disconnect",...args]);window.googleStatus={connected:false,state:"disconnected",accounts:[],selectedConnectionId:null,selectionRevision:2}};export const selectGoogleAccount=async(...args)=>window.operations.push(["google-select",...args]);`,
  "@/lib/github.functions": `export const getGitHubManagement=async()=>window.githubData;export const refreshGitHubInstallations=async()=>window.operations.push(["github-refresh"]);export const updateGitHubRepositoryGrants=async(...args)=>window.operations.push(["github-grants",...args]);export const disconnectGitHub=async(...args)=>window.operations.push(["github-disconnect",...args]);`,
  "@/lib/scheduled-tasks.functions": `export const listScheduledTasks=async()=>[];export const listScheduledTaskConnections=async()=>({connections:[],grants:[]});`,
  sonner: `export const toast=Object.fromEntries(["success","error","warning","info","message"].map(kind=>[kind,(message)=>window.toasts.push([kind,message])]));`,
};
const result = await build({
  stdin: {
    contents: `import React from "react";import{createRoot}from"react-dom/client";import{Route}from"./src/routes/apps.tsx";const root=createRoot(document.getElementById("root"));window.renderPlugins=()=>root.render(React.createElement(Route.component));window.renderPlugins();`,
    resolveDir: root,
    loader: "tsx",
  },
  outfile: "plugins.js",
  bundle: true,
  write: false,
  platform: "browser",
  format: "iife",
  jsx: "automatic",
  loader: { ".svg": "dataurl", ".png": "dataurl" },
  external: ["/images/connector-tint-dither.png"],
  plugins: [
    {
      name: "spec400-plugins-offline-fixtures",
      setup(builder) {
        builder.onResolve({ filter: /^@\// }, (args) =>
          mocks[args.path]
            ? { path: args.path, namespace: "fixture" }
            : {
                path: ["", ".ts", ".tsx", ".mjs"]
                  .map((extension) => path.join(root, "src", args.path.slice(2)) + extension)
                  .find((candidate) => statSync(candidate, { throwIfNoEntry: false })?.isFile()),
              },
        );
        builder.onResolve({ filter: /^(@tanstack\/react-(router|start)|sonner)$/ }, (args) => ({
          path: args.path,
          namespace: "fixture",
        }));
        builder.onLoad({ filter: /.*/, namespace: "fixture" }, (args) => ({
          contents: mocks[args.path],
          resolveDir: root,
          loader: "tsx",
        }));
      },
    },
  ],
});
export const script = result.outputFiles.find((file) => file.path.endsWith(".js")).text;
const css = readFileSync("src/styles/spec400-plugins.css", "utf8");

// esbuild does not compile Tailwind utilities. Mirror dialog positioning in this isolated harness.
export const fixtureStyles = `:root { --background:#fff; --foreground:#222; --card:#fafafa; --muted:#eee; --muted-foreground:#666; --border:#ddd; --input:#aaa; --ring:#369; --text-success:#286137; --text-warning:#815300; }*{box-sizing:border-box}body{margin:0;padding:32px;font:15px/1.5 Arial;background:var(--background);color:var(--foreground)}button,input,select{font:inherit}h1,h2,h3,p{margin:0}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}.spec400-plugins{margin:auto}button{cursor:pointer}.spec400-plugin-detail{position:fixed;background:white;z-index:50;overflow-y:auto;translate:-50% -50%}.spec400-plugin-detail [data-kova-dialog-close]{position:absolute;right:12px;top:12px;width:44px;height:44px}.spec400-plugin-detail svg{width:20px;height:20px}[role="alertdialog"]{position:fixed;inset:20%;background:white;border:1px solid #888;padding:24px;z-index:100}.spec400-plugin-management button{margin:4px}${css}`;
