import { useEffect, useRef } from "react";
import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";

type Frame = {
  ctx: CanvasRenderingContext2D;
  w: number;
  h: number;
  t: number;
  dark: boolean;
  x: number;
  y: number;
};
const { PI, sin, cos, min, max, abs } = Math;
const tau = 2 * PI;
const fract = (i: number) => i - Math.floor(i);
const rand = (i: number) => fract(sin(i * 91.112 + 67.23) * 15483.331);

function disc(c: Frame["ctx"], x: number, y: number, r: number, color: string) {
  c.beginPath();
  c.arc(x, y, r, 0, tau);
  c.fillStyle = color;
  c.fill();
}
function line(c: Frame["ctx"], x: number, y: number, xx: number, yy: number) {
  c.beginPath();
  c.moveTo(x, y);
  c.lineTo(xx, yy);
  c.stroke();
}
function wash(c: Frame["ctx"], x: number, y: number, r: number, color: string) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, color.slice(0, 7) + "00");
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}

// Each illustration occupies its own coordinate system. All motion is derived
// from a single time + scroll sample so the scene can be scrubbed in reverse.
function signals({ ctx: c, w, h, t, x, y, dark }: Frame) {
  const px = w * (w < h ? 0.5 : 0.72) + x * w * 0.04,
    py = h * (w < h ? 0.285 : 0.49) + y * h * 0.05;
  const u = min(w, h * 1.3);
  c.fillStyle = dark ? "#020812" : "#021821";
  c.fillRect(0, 0, w, h);
  wash(c, px, py, u * 0.81, dark ? "#1446738a" : "#0264668f");
  wash(c, px + u * 0.24, py - u * 0.12, u * 0.47, "#ff614631");
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < 410; i++) {
    const m = rand(i),
      a = i * 0.036 + t * 0.39,
      b = m * tau + t * 0.15;
    const cyan = i % 7 > 1;
    const cx = px + u * (0.021 * sin(a) + 0.022 * cos(b * 4)),
      cy = py + u * (0.12 * sin(b) + 0.06 * cos(a * 2));
    const sx = -u * 0.1,
      sy = py + u * (0.33 + 0.57 * cos(b + 0.8) + 0.04 * sin(i));
    const ex = w + u * 0.1,
      ey = py + u * (-0.14 + 0.64 * sin(b - 0.5) + 0.12 * cos(a));
    const a1 = px - u * 0.18,
      a2 = py + u * (0.33 * sin(b + 1.6) + 0.13 * cos(a));
    const a3 = px + u * 0.07,
      a4 = py + u * (0.35 * cos(b) + 0.18 * sin(a));
    c.globalAlpha = 0.12 + 0.12 * m;
    c.lineWidth = (i % 31 === 0 ? 1.8 : 0.44) + 0.28 * rand(i + 5);
    c.strokeStyle = cyan ? "#4effed" : "#ff936a";
    c.beginPath();
    c.moveTo(sx, sy);
    c.quadraticCurveTo(a1, a2, cx, cy);
    if (i % 4 !== 0) c.quadraticCurveTo(a3, a4, ex, ey);
    c.stroke();
    const f = fract(t * (0.04 + 0.04 * m) + rand(i + 9)),
      r = 1 - f;
    const outgoing = i % 3 === 1;
    const dx = outgoing
      ? r * r * cx + 2 * f * r * a3 + f * f * ex
      : r * r * sx + 2 * f * r * a1 + f * f * cx;
    const dy = outgoing
      ? r * r * cy + 2 * f * r * a4 + f * f * ey
      : r * r * sy + 2 * f * r * a2 + f * f * cy;
    c.globalAlpha = 0.53 + 0.4 * sin(i + t);
    disc(c, dx, dy, 0.45 + rand(i + 3) ** 6 * 2.4, cyan ? "#cbffff" : "#ffd4ac");
    if (i % 11 === 0) wash(c, dx, dy, 10, cyan ? "#46eaff80" : "#ff684e9c");
  }
}

function clock({ ctx: c, w, h, t, x, y, dark }: Frame) {
  const r = min(w * 0.45, h * 0.66);
  c.translate(w * 0.5 + x * 8, h * (w < h ? 0.32 : 0.5) + y * 8);
  c.rotate(-0.45 + t * 0.038);
  const ink = dark ? "#ebe5d9" : "#282625",
    hot = dark ? "#ff5930" : "#db3210";
  for (let j = 0; j < 5; j++) {
    c.rotate(0.07 * sin(t + j) + j * 0.23);
    const radius = r * (1.08 - j * 0.086);
    c.lineWidth = j === 1 ? 6 : 1;
    c.strokeStyle = j === 1 ? hot : ink;
    c.globalAlpha = j === 1 ? 0.95 : 0.28;
    c.beginPath();
    c.arc(0, 0, radius, 0, tau * (j === 1 ? 0.5833 : 0.97));
    c.stroke();
  }
  c.globalAlpha = 0.92;
  for (let i = 0; i < 240; i++) {
    const a = (i * tau) / 240;
    c.save();
    c.rotate(a);
    c.lineWidth = i % 4 === 0 ? 1.7 : 0.7;
    c.strokeStyle = i % 20 === 0 ? hot : ink;
    line(c, 0, -r, 0, -r * (i % 20 === 0 ? 0.86 : i % 4 === 0 ? 0.911 : 0.965));
    if (i % 20 === 0) {
      c.font = "500 " + max(10, r * 0.035) + "px monospace";
      c.fillStyle = ink;
      c.textAlign = "center";
      c.fillText(String(i / 4).padStart(2, "0"), 0, -r * 1.12);
    }
    c.restore();
  }
  c.rotate(t * 0.27);
  c.strokeStyle = hot;
  c.lineWidth = 3;
  line(c, 0, -r * 1.05, 0, -r * 0.47);
  disc(c, 0, -r * 0.47, 5, hot);
}

function roads({ ctx: c, w, h, t, x, y, dark }: Frame) {
  const vx = w * (w < h ? 0.55 : 0.76) + w * 0.06 * x,
    vy = h * (w < h ? 0.34 : 0.47) + h * 0.08 * y;
  c.fillStyle = dark ? "#0b0814" : "#240e21";
  c.fillRect(0, 0, w, h);
  wash(c, vx, vy, w * 0.7, "#ef411287");
  wash(c, vx, vy, w * 0.25, "#ff932dba");
  c.translate(vx, vy);
  c.rotate(-0.14 + 0.08 * sin(t * 0.27));
  const r = Math.hypot(w, h);
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < 390; i++) {
    c.save();
    c.rotate(
      (i % 2 ? 0 : PI) +
        0.49 * (rand(i) - 0.5) +
        0.63 * (rand(i + 1) - 0.5) +
        0.1 * sin(t * 0.5 + i),
    );
    const z = fract(t * (0.08 + rand(2 * i) * 0.23) + rand(i + 20));
    const d = z * z * r * 0.9;
    c.globalAlpha = 0.1 + 0.76 * rand(i + 132);
    c.lineWidth = 0.4 + z * z * (1 + 13 * rand(i + 42) ** 4);
    c.strokeStyle = ["#f43d0c", "#b32813", "#ff8d39", "#c66efa", "#ffcc78"][i % 5];
    line(c, d * 0.47, 0, d * (0.58 + 0.7 * rand(i + 63)), 0);
    c.restore();
  }
  c.globalAlpha = 1;
  wash(c, 0, 0, r * 0.075, "#ffe58aff");
}

function paper({ ctx: c, w, h, t, dark, x, y }: Frame) {
  const u = min(w * 0.36, h * 0.55);
  const ink = dark ? "#91aaff" : "#163ee0",
    bg = dark ? "#101b52" : "#f8f8eb";
  c.translate(w * (w < h ? 0.5 : 0.72) + x * 10, h * (w < h ? 0.306 : 0.51) + y * 10);
  c.transform(1, -0.33, 0.45, 0.64, 0, 0);
  c.rotate(0.15 * sin(t * 0.5));
  for (let i = 0; i <= 28; i++) {
    c.save();
    c.translate(0, u * (0.25 - i * 0.018));
    c.rotate((-i * 0.022 - 0.4) * (0.7 + 0.35 * sin(t * 0.53)));
    c.fillStyle = i % 4 === 0 ? ink : bg;
    c.strokeStyle = ink;
    c.lineWidth = 1.45;
    c.fillRect(-u * 0.52, -u * 0.68, u * 1.04, u * 1.36);
    c.strokeRect(-u * 0.52, -u * 0.68, u * 1.04, u * 1.36);
    if (i === 28) {
      c.fillStyle = bg;
      c.strokeStyle = bg;
      c.font = "bold " + u * 0.115 + "px Arial";
      c.fillText("EDITION", -0.435 * u, -0.48 * u);
      line(c, -u * 0.43, -u * 0.43, u * 0.43, -u * 0.43);
      for (let k = 0; k < 20; k++) {
        c.beginPath();
        c.arc(0, -0.085 * u, u * (0.03 + k * 0.012), 0.54 * k, 0.54 * k + 5.8);
        c.stroke();
      }
      for (let k = 0; k < 14; k++) {
        for (let a = 0; a < 3; a++) {
          const sx = u * (-0.43 + a * 0.299);
          c.fillRect(sx, (0.26 + k * 0.025) * u, u * (k === 13 ? 0.13 : 0.258), u * 0.0055);
        }
      }
    }
    c.restore();
  }
}
function petals({ ctx: c, w, h, t, dark, x, y }: Frame) {
  const r = min(w * 0.39, h * 0.52);
  c.translate(w * (w < h ? 0.5 : 0.5) + x * 19, h * (w < h ? 0.265 : 0.51) + y * 18);
  c.globalCompositeOperation = dark ? "lighter" : "multiply";
  for (let j = 0; j < 2; j++) {
    c.save();
    c.translate(r * (j ? 0.46 : -0.46), r * (0.16 * sin(t * 0.38 + j * 3)));
    c.rotate(j * 2.2 + t * (j ? 0.14 : -0.11));
    c.strokeStyle = j ? (dark ? "#ff399b" : "#ff3e6d") : dark ? "#8861ff" : "#6441ff";
    for (let i = 0; i < 185; i++) {
      const a = (tau * i) / 185;
      c.beginPath();
      c.ellipse(
        0,
        0,
        r * (0.93 + 0.19 * cos(3 * a + t * 0.32)),
        r * (0.27 + 0.12 * sin(a * 5 + t * 0.39)),
        a,
        0,
        tau,
      );
      c.globalAlpha = 0.18 + 0.14 * cos(2 * a);
      c.lineWidth = 0.8 + 0.55 * sin(a * 4);
      c.stroke();
    }
    c.restore();
  }
}
function letters({ ctx: c, w, h, t, dark, x, y }: Frame) {
  const u = min(w * 0.85, h * 0.9);
  const ink = dark ? "#ece4c9" : "#302319",
    red = dark ? "#ff896e" : "#b42c16";
  c.translate(w * (w < h ? 0.52 : 0.72) + x * 15, h * (w < h ? 0.28 : 0.48) + y * 20);
  c.rotate(-0.16);
  c.textAlign = "center";
  c.textBaseline = "middle";
  for (let i = 0; i < 128; i++) {
    const m = rand(i + 55),
      a = rand(i) * tau + t * (0.06 + 0.035 * m);
    const d = (0.19 + 0.39 * m) * u;
    c.save();
    c.translate(d * cos(a), d * sin(a) * 0.89);
    c.rotate(a + 1.7 + sin(t * 0.42 + i) * 0.43);
    c.globalAlpha = 0.21 + 0.72 * rand(i + 15);
    c.fillStyle = i % 6 ? ink : red;
    c.font = (i % 2 ? "italic " : "") + (0.017 + 0.067 * rand(i + 8) ** 3) * u + "px Georgia,serif";
    c.fillText("abcdefghijklmno,;?!rstuvwxyz¶*§"[i % 31], 0, 0);
    c.restore();
  }
  c.fillStyle = ink;
  c.font = "italic " + u * 0.45 + "px Georgia,serif";
  c.fillText("&", 0, 0);
  c.strokeStyle = red;
  c.lineWidth = u * 0.005;
  c.beginPath();
  c.ellipse(0, 0, u * 0.218, u * 0.17, -0.35, -0.6, 5.9);
  c.stroke();
  c.beginPath();
  c.moveTo(0.16 * u, 0.16 * u);
  c.quadraticCurveTo(0.34 * u, 0.18 * u, 0.41 * u, 0.34 * u);
  c.stroke();
}

function lanes({ ctx: c, w, h, t, x, y, dark }: Frame) {
  const u = min(w, h * 1.1);
  c.fillStyle = dark ? "#071354" : "#183ced";
  c.fillRect(0, 0, w, h);
  c.translate(w * (w < h ? 0.5 : 0.73) + x * 12, h * (w < h ? 0.31 : 0.49) + y * 12);
  c.rotate(0.62 + 0.13 * sin(t * 0.37));
  c.scale(1, 0.8);
  for (let j = 0; j <= 10; j++) {
    const r = (0.16 + 0.038 * j) * u;
    c.strokeStyle = j === 4 ? "#ecff51" : "#c2ebff";
    c.lineWidth = j === 4 ? 3 : 1;
    c.beginPath();
    c.moveTo(-r, 2 * h);
    c.arc(0, 0, r, PI, 2 * PI);
    c.lineTo(r, 2 * h);
    c.stroke();
    if (j === 10) break;
    c.save();
    c.rotate(-0.43 + 0.8 * rand(j) + t * 0.355 + j * 0.21);
    const f = PI * (1 + 0.5 * (1 + sin(t * 0.67 + j * 0.83)));
    c.rotate(f);
    const rr = r + u * 0.019;
    for (let m = 0; m < 35; m++) {
      c.globalAlpha = 1 - m / 35;
      disc(c, rr, 0, u * 0.012 * (1 - m / 35), j % 4 ? "#fff" : "#eeff46");
      c.rotate(-0.014);
    }
    c.restore();
  }
}
function dinner({ ctx: c, w, h, t, x, y, dark }: Frame) {
  const u = min(w * 0.47, h * 0.49);
  c.translate(w * (w < h ? 0.51 : 0.73) + x * 8, h * (w < h ? 0.302 : 0.51) + y * 8);
  c.rotate(0.12 + 0.036 * sin(t * 0.61));
  const ink = dark ? "#ffc285" : "#994021";
  for (let j = 0; j < 6; j++) {
    c.save();
    c.rotate((j * tau) / 6 + t * 0.055);
    c.translate(u * 0.73, 0);
    c.rotate(-0.22);
    c.shadowColor = "#471b0c50";
    c.shadowBlur = u * 0.024;
    c.shadowOffsetY = u * 0.012;
    disc(c, 0, 0, u * 0.302, "#fffae9");
    c.shadowColor = "transparent";
    for (const r of [0.28, 0.258, 0.202]) {
      c.strokeStyle = r === 0.202 ? "#e7ddbc" : "#27615e";
      c.lineWidth = u * 0.004;
      c.beginPath();
      c.arc(0, 0, r * u, 0, tau);
      c.stroke();
    }
    c.fillStyle = "#ce492b";
    for (let k = 0; k < 24; k++) {
      c.rotate(tau / 24);
      c.fillRect(-u * 0.005, u * 0.266, u * 0.01, u * 0.008);
    }
    c.rotate(0.82);
    c.strokeStyle = "#366153";
    c.lineWidth = 2;
    line(c, -u * 0.09, u * 0.11, u * 0.1, -u * 0.09);
    for (let k = 0; k < 6; k++) {
      const a = (k - 3) * u * 0.026;
      c.fillStyle = k % 2 ? "#648453" : "#35634b";
      c.beginPath();
      c.ellipse(
        a + (k % 2 ? 0.028 : -0.028) * u,
        -a,
        u * 0.038,
        u * 0.015,
        k % 2 ? 0 : 1.6,
        0,
        tau,
      );
      c.fill();
    }
    c.restore();
  }
  disc(c, 0, 0, u * 0.285, ink);
  disc(c, 0, 0, u * 0.27, "#fff5c8");
  for (let i = 0; i < 5; i++) {
    c.rotate(tau / 5);
    c.fillStyle = i % 2 ? "#f6b732" : "#f1cd26";
    c.beginPath();
    c.ellipse(0, u * 0.147, u * 0.077, u * 0.095, 0.65, 0, tau);
    c.fill();
  }
}

const illustrations: Record<ConsumerModelId, (frame: Frame) => void> = {
  "kova-xenon-6.2": signals,
  "kova-xenon-6.1": clock,
  "kova-xenon-5": roads,
  "kova-xenon-4.6": paper,
  "kova-neon-4.6": petals,
  "kova-neon-4.5": letters,
  "kova-argon-4.6": lanes,
  "kova-argon-4.5": dinner,
};

export function SceneArt({ id, offset = 0 }: { id: ConsumerModelId; offset?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const el = ref.current;
    const c = el?.getContext("2d");
    if (!c || !el) return;
    const parent = el.parentElement!;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let visible = false,
      raf = 0,
      stamp = 0,
      elapsed = 0,
      px = 0,
      py = 0,
      dx = 0,
      dy = 0;
    function ask() {
      if (visible && !document.hidden && !raf) raf = requestAnimationFrame(paint);
    }
    const paint = (now: number) => {
      raf = 0;
      if (!visible || document.hidden) return;
      const still = reduced.matches;
      if (!still && now - stamp < 1000 / 30 - 1) {
        ask();
        return;
      }
      const { top } = el.getBoundingClientRect();
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h) return;
      const scale = min(window.devicePixelRatio || 1, 2, 1920 / max(w, h));
      const width = Math.round(w * scale),
        height = Math.round(h * scale);
      if (el.width !== width || el.height !== height) {
        el.width = width;
        el.height = height;
      }
      if (!still) {
        elapsed += min(now - stamp, 50) / 1000;
        px += (dx - px) * 0.09;
        py += (dy - py) * 0.09;
      }
      stamp = now;
      const travel = still ? 0 : ((innerHeight - h) * 0.5 - top) / innerHeight;
      const t = offset + (still ? 0 : elapsed + travel * 4);
      c.save();
      c.setTransform(scale, 0, 0, scale, 0, 0);
      c.clearRect(0, 0, w, h);
      illustrations[id]({
        ctx: c,
        w,
        h,
        t,
        dark: document.documentElement.classList.contains("dark"),
        x: still ? 0 : px,
        y: still ? 0 : py,
      });
      c.restore();
      if (!still) ask();
    };
    const point = (e: PointerEvent) => {
      const r = parent.getBoundingClientRect();
      dx = (e.clientX - r.left) / r.width - 0.5;
      dy = (e.clientY - r.top) / r.height - 0.5;
    };
    const reset = () => {
      dx = dy = 0;
    };
    const view = new IntersectionObserver(
      (entries) => {
        visible = entries[0].isIntersecting;
        ask();
      },
      { rootMargin: "60px" },
    );
    view.observe(el);
    const size = new ResizeObserver(ask);
    size.observe(el);
    const theme = new MutationObserver(ask);
    theme.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    parent.addEventListener("pointermove", point);
    parent.addEventListener("pointerleave", reset);
    document.addEventListener("visibilitychange", ask);
    reduced.addEventListener("change", ask);
    return () => {
      view.disconnect();
      size.disconnect();
      theme.disconnect();
      cancelAnimationFrame(raf);
      parent.removeEventListener("pointermove", point);
      parent.removeEventListener("pointerleave", reset);
      document.removeEventListener("visibilitychange", ask);
      reduced.removeEventListener("change", ask);
    };
  }, [id, offset]);
  return <canvas ref={ref} aria-hidden="true" className="film-art" />;
}
