import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import postcss from "postcss";
import { loadUiModule } from "../helpers/ui-state-harness.mjs";

const read = (path) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
let mobile = false;
let online = true;
let cleanup;
const notifications = [];

const { Toaster } = loadUiModule("src/components/ui/sonner.tsx", {
  react: {
    useEffect(effect) {
      cleanup = effect();
    },
  },
  "@/hooks/use-online": { useOnline: () => online },
  sonner: {
    Toaster: "Sonner",
    toast: {
      error(message, options) {
        notifications.push(message);
        return options.id;
      },
      dismiss(id) {
        notifications.push(id);
      },
    },
  },
  "@/hooks/use-mobile": { useLayout: () => ({ isDesktop: !mobile }) },
});
const styles = postcss.parse(read("src/styles/visual-tokens.css"));
const native = read("node_modules/sonner/dist/styles.css");

// Component/source inspection only: no DOM, browser or screenshots.
test("native toast color and radius variables resolve through the existing application tokens", () => {
  const toast = Toaster({});
  const expected = {
    "--normal-bg": "var(--popover)",
    "--normal-text": "var(--popover-foreground)",
    "--normal-border": "transparent",
    "--border-radius": "0.75rem",
  };
  for (const [key, value] of Object.entries(expected)) {
    assert.equal(toast.props.style[key], value);
    assert.ok(native.includes(`var(${key})`), `${key} must be consumed by native Sonner`);
  }
  for (const selector of [":root", ".dark"]) {
    const theme = styles.nodes.find((node) => node.type === "rule" && node.selector === selector);
    for (const token of ["--popover", "--popover-foreground", "--border"])
      assert.ok(
        theme.nodes.some((node) => node.prop === token),
        `${selector} defines ${token}`,
      );
  }
  assert.equal(toast.props.theme, undefined, "Does not introduce a second theme preference");
});

test("native close, hover and loading colors follow the application palette", () => {
  const { style, toastOptions } = Toaster({}).props;
  for (const key of ["--gray4", "--gray5"]) assert.equal(style[key], "var(--border)");
  assert.equal(style["--normal-border-hover"], "transparent");
  for (const key of ["--gray2", "--normal-bg-hover"]) assert.equal(style[key], "var(--accent)");
  assert.equal(style["--gray12"], "var(--popover-foreground)");
  assert.equal(style["--gray11"], "var(--muted-foreground)");
  assert.equal(
    toastOptions.classNames.description,
    "!text-popover-foreground group-[.toast]:!mt-[2px] group-[.toast]:!leading-5 [text-wrap:pretty]",
  );
  assert.match(native, /\[data-description\][\s\S]*?color: #3f3f3f/);
});

test("mobile toasts sit below the header while desktop keeps its corner", () => {
  mobile = true;
  try {
    const { props } = Toaster({});
    assert.equal(props.position, "top-center");
    assert.equal(
      props.mobileOffset.top,
      "calc(var(--kova-header, 56px) + var(--safe-top, 0px) + 24px + var(--kova-visible-top, 0px))",
    );
    assert.equal(props.offset.top, props.mobileOffset.top);
    assert.equal(props.mobileOffset.left, "max(24px, env(safe-area-inset-left))");
    assert.equal(props.mobileOffset.right, "max(24px, env(safe-area-inset-right))");
  } finally {
    mobile = false;
  }
  assert.equal(Toaster({}).props.position, "top-right");
});

test("caller styles merge without discarding palette bindings and normal toast behavior stays intact", () => {
  const { props } = Toaster({
    style: { margin: 12, "--normal-bg": "var(--card)" },
    duration: 2000,
  });
  assert.equal(props.style.margin, 12);
  assert.equal(props.style["--normal-bg"], "var(--card)");
  assert.equal(props.style["--normal-text"], "var(--popover-foreground)");
  assert.equal(props.duration, 2000);
  assert.equal(props.position, "top-right");
  assert.equal(props.closeButton, true);
  assert.equal(props.visibleToasts, 4);
});

test("offline connection toast is dismissed on reconnect", () => {
  online = false;
  try {
    Toaster({});
    assert.equal(notifications.at(-1), "No internet connection");
    cleanup();
    assert.equal(notifications.at(-1), "kova-no-internet");
  } finally {
    online = true;
  }
});
