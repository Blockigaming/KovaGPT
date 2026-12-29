import { useEffect, useRef } from "react";
import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";
import { shots } from "./Photographs";
import { posters } from "./OpeningPosters";
import { startTitleMotion } from "./TitleMotion";

type Shot = 0 | 1 | 2;
type Frame = {
  c: CanvasRenderingContext2D;
  w: number;
  h: number;
  t: number;
  p: number;
  shot: Shot;
  x: number;
  y: number;
};
const { cos, sin, PI, min, max, pow } = Math;
const tau = PI * 2;
const wrap = (v: number) => v - Math.floor(v);
const seed = (i: number) => wrap(sin(i * 431.134 + 11.51) * 9453.3);

function glow(c: Frame["c"], x: number, y: number, r: number, color: string) {
  const grad = c.createRadialGradient(x, y, 0, x, y, r);
  grad.addColorStop(0, color);
  grad.addColorStop(1, "transparent");
  c.fillStyle = grad;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}

function orbit({ c, w, h, t, p, x, y, shot }: Frame) {
  const r = min(w, h);
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < 230; i++) {
    const z = seed(i + 250);
    const px = wrap(seed(i) + t * 0.0007 * (z + 0.05) + x * 0.016 * z) * w;
    const py = wrap(seed(i + 700) - t * 0.0002 + y * 0.02 * z) * h;
    if (!shot && py / h > 0.99 - (0.6 * px) / w) continue;
    c.globalAlpha = (0.45 + 0.29 * sin(t * 0.91 + i)) * (0.26 + z * 0.65);
    c.fillStyle = "#d0ebff";
    c.beginPath();
    c.arc(px, py, 0.3 + z * z * 0.97, 0, tau);
    c.fill();
  }
  if (shot === 1) {
    c.translate(w * 0.5, h * 0.45);
    const radius = r * 0.37;
    c.rotate(-0.42);
    // Orthographic projection of a shell of rotating orbital tracks.
    for (let j = 0; j < 7; j++) {
      c.rotate(0.16);
      const ry = 0.28 + 0.12 * j,
        angle = t * (0.31 + j * 0.037) + j * 1.7 + p * 4;
      c.strokeStyle = "#bce2ff";
      c.globalAlpha = 0.4;
      c.lineWidth = 0.75;
      c.beginPath();
      c.ellipse(0, 0, radius, radius * ry, 0, 0, tau);
      c.stroke();
      const px = radius * cos(angle),
        py = radius * ry * sin(angle);
      c.globalAlpha = 0.93;
      glow(c, px, py, 12, "#469bff");
      c.fillStyle = "white";
      c.beginPath();
      c.arc(px, py, 2.6 + sin(angle), 0, tau);
      c.fill();
    }
  } else {
    c.globalAlpha = 0.48;
    glow(
      c,
      w * (shot ? 0.41 : 0.85),
      h * (shot ? 0.83 : 0.22),
      r * (0.25 + sin(t * 0.46) * 0.065),
      shot ? "#fb805040" : "#ffad6752",
    );
  }
}
function ice({ c, w, h, t, p, x, shot }: Frame) {
  c.fillStyle = "white";
  for (let i = 0; i < 240; i++) {
    const z = seed(i + 254),
      v = 0.2 + z * z * 1.2;
    const px = w * wrap(seed(i) + 0.047 * v * t + 0.06 * x + 0.04 * sin(t * 0.9 + z * 5));
    const py = h * wrap(seed(i + 841) + 0.076 * v * t + p * 0.24 * z + 0.018 * sin(t * 1.4 + i));
    c.globalAlpha = 0.25 + z * 0.46;
    c.beginPath();
    c.arc(px, py, 0.36 + z * z * 1.8, 0, tau);
    c.fill();
  }
  if (shot === 1) {
    c.translate(w * 0.5, h * 0.45);
    const radius = min(w, h) * 0.365;
    c.rotate(PI * 0.8);
    for (let i = 0; i < 106; i++) {
      const a = (i * PI * 1.4) / 106;
      c.lineWidth = i % 5 ? 1 : 2.3;
      c.strokeStyle = i / 106 < 0.2 + 0.72 * p ? "#ff6733" : "#fff";
      c.globalAlpha = i / 106 < 0.2 + 0.72 * p ? 0.99 : 0.55;
      c.beginPath();
      c.moveTo(radius * cos(a), radius * sin(a));
      const l = radius - (i % 5 ? 8 : 22);
      c.lineTo(l * cos(a), l * sin(a));
      c.stroke();
    }
  }
}
function speed({ c, w, h, t, p, shot }: Frame) {
  c.globalCompositeOperation = "lighter";
  c.lineCap = "round";
  const x = w * (shot === 1 ? 0.5 : 0.25),
    y = h * (shot === 1 ? 0.44 : 0.62);
  if (shot === 2) {
    glow(c, w * 0.54, h * 0.68, w * 0.29, "#c700222c");
    return;
  }
  for (let i = 0; i < 155; i++) {
    const a = seed(i) * tau,
      v = wrap(seed(i + 400) + (0.26 + seed(200 + i) * 0.49) * t + p * 0.52);
    const k = v * v * 0.92 + 0.045,
      l = k * (1 + 0.25 * v);
    c.globalAlpha = Math.min(0.5, k * 0.66) * (0.4 + 0.6 * seed(i + 868));
    c.strokeStyle = i % 6 ? "#ff183d" : "#fff6ed";
    c.lineWidth = i % 9 ? 0.6 : 1.7;
    c.beginPath();
    c.moveTo(x + w * k * cos(a), y + h * k * sin(a));
    c.lineTo(x + w * l * cos(a), y + h * l * sin(a));
    c.stroke();
  }
}
function machine({ c, w, h, t, p, shot }: Frame) {
  if (shot != 1) {
    const q = wrap(t * 0.087 + p * 0.52);
    c.globalCompositeOperation = "screen";
    const beam = c.createLinearGradient(w * q - 100, 0, w * q + 58, 0);
    beam.addColorStop(0, "transparent");
    beam.addColorStop(0.7, "#fffbdf16");
    beam.addColorStop(1, "transparent");
    c.fillStyle = beam;
    c.fillRect(w * q - 100, 0, 158, h);
    return;
  }
  c.translate(w / 2, h * 0.45);
  const radius = min(w, h) * 0.38;
  for (let i = 0; i < 14; i++) {
    const k = wrap(i / 14 + t * 0.055 + p * 0.42);
    c.strokeStyle = i % 4 === 0 ? "#ffc02f" : "#fff";
    c.globalAlpha = Math.sin(k * PI) * 0.63;
    const l = radius * pow(k, 1.6);
    c.lineWidth = i % 4 === 0 ? 2 : 0.55;
    c.strokeRect(-l, -l * 0.8, l * 2, l * 1.6);
  }
}
function stage({ c, w, h, t, x, shot }: Frame) {
  c.globalCompositeOperation = "lighter";
  const px = w * (0.5 + x * 0.04),
    py = h * (shot === 2 ? 0.53 : 0.84);
  for (let side = -1; side <= 1; side += 2) {
    for (let i = 0; i < 4; i++) {
      const a = 0.33 + i * 0.17 + 0.24 * sin(t * 0.57 + i * 0.42);
      const tx = px + side * h * Math.tan(a);
      const grad = c.createLinearGradient(px, py, tx, 0);
      grad.addColorStop(0, "transparent");
      grad.addColorStop(1, "#fc4aba");
      c.fillStyle = grad;
      c.globalAlpha = shot ? 0.12 : 0.055;
      c.beginPath();
      c.moveTo(px, py);
      c.lineTo(tx, 0);
      c.lineTo(tx + side * w * 0.057, 0);
      c.fill();
    }
  }
  if (shot === 1) {
    c.strokeStyle = "#ffa7d7";
    c.lineWidth = 1.6;
    const s = min(w, h) * 0.31;
    for (let j = 0; j < 240; j++) {
      const a = (tau * j) / 240;
      const n =
        (0.5 + 0.29 * sin(a * 12 + 2.2 * t) + 0.18 * cos(a * 25 - t * 3)) *
        (0.1 + 0.9 * pow(sin(a * 6 + t), 2));
      const r = s * (1 + 0.29 * n);
      c.globalAlpha = 0.65 + 0.32 * n;
      c.beginPath();
      c.moveTo(w / 2 + s * cos(a), h * 0.45 + s * sin(a));
      c.lineTo(w / 2 + r * cos(a), h * 0.45 + r * sin(a));
      c.stroke();
    }
  } else {
    glow(c, px, h * 0.3, min(w, h) * 0.65, "#fe227036");
  }
}
function water({ c, w, h, t, p, x, y }: Frame) {
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < 11; i++) {
    const sx = w * (0.6 + seed(i) * 0.4 + sin(t * 0.34 + i) * 0.045);
    const grad = c.createLinearGradient(0, 0, 0, h * 0.8);
    grad.addColorStop(0, "#87faff");
    grad.addColorStop(1, "transparent");
    c.globalAlpha = 0.016 + 0.026 * seed(i);
    c.fillStyle = grad;
    c.beginPath();
    c.moveTo(sx, -2);
    c.lineTo(sx + 19, -2);
    c.lineTo(sx - h * 0.4, h);
    c.lineTo(sx - h * 0.65, h);
    c.fill();
  }
  for (let i = 0; i < 142; i++) {
    const z = seed(i + 410),
      r = 0.32 + pow(z, 6) * 3.4;
    const px = w * wrap(seed(i) + sin(t * 0.39 + i) * 0.015 + x * 0.06 * z);
    const py = h * wrap(seed(i + 701) - t * (0.008 + 0.042 * z * z) + y * 0.05 * z + p * 0.06);
    c.globalAlpha = 0.13 + 0.39 * seed(i + 19);
    c.fillStyle = "#ccffff";
    c.beginPath();
    c.arc(px, py, r, 0, tau);
    if (r > 1.86) {
      c.strokeStyle = "#77eaff";
      c.lineWidth = 0.8;
      c.stroke();
      c.fillRect(px - r * 0.55, py - r * 0.65, 1.3, 1.3);
    } else c.fill();
  }
}
function track({ c, w, h, t, p, shot }: Frame) {
  if (shot === 1) {
    c.strokeStyle = "#efff83";
    c.lineCap = "round";
    c.lineWidth = 3;
    for (let i = 0; i < 6; i++) {
      const a = i * 0.25 + t * 0.5 + p * 4;
      c.globalAlpha = 1 - i * 0.105;
      c.beginPath();
      c.arc(0.5 * w, h * 0.45, min(w, h) * (0.26 + 0.021 * i), a, a + tau * (0.38 + 0.27 * p));
      c.stroke();
    }
  } else {
    c.globalCompositeOperation = "screen";
    for (let i = 0; i < 40; i++) {
      const z = seed(i),
        y = h * (0.79 + 0.21 * z),
        x = w * (1.2 - wrap(seed(i + 380) + (0.23 + z * 0.4) * t + p * 0.57) * 1.55);
      c.globalAlpha = 0.05 + z * 0.18;
      c.strokeStyle = "#ffffcb";
      c.lineWidth = 0.6 + z;
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(x + w * 0.21, y + h * 0.01);
      c.stroke();
    }
  }
}
function citrus({ c, w, h, t, p, shot }: Frame) {
  if (shot === 1) {
    const r = min(w, h) * 0.354;
    c.translate(w / 2, h * 0.45);
    c.rotate(t * 0.1 + p * 2);
    for (let i = 0; i < 12; i++) {
      c.rotate(PI / 6);
      c.beginPath();
      c.arc(0, 0, r, 0.018, PI / 6 - 0.018);
      c.lineTo(r * 0.82 * cos(0.5), r * 0.82 * sin(0.5));
      c.arc(0, 0, r * 0.82, 0.5, 0.018, true);
      c.closePath();
      c.fillStyle = i < 6 ? "#fffade" : "#ff5720";
      c.globalAlpha = 0.74;
      c.fill();
    }
  } else {
    c.globalCompositeOperation = "lighter";
    for (let i = 0; i < 19; i++) {
      const alpha = Math.pow(Math.max(0, cos(i * 13.5 + t * 0.9)), 8);
      c.globalAlpha = 0.46 * alpha;
      glow(c, w * seed(i + 237), h * seed(i + 386), 4 + seed(i) * 12, "#ffdea4");
    }
  }
}
const camera: Record<ConsumerModelId, (frame: Frame) => void> = {
  "kova-xenon-6.2": orbit,
  "kova-xenon-6.1": ice,
  "kova-xenon-5": speed,
  "kova-xenon-4.6": machine,
  "kova-neon-4.6": stage,
  "kova-neon-4.5": water,
  "kova-argon-4.6": track,
  "kova-argon-4.5": citrus,
};
export function SceneArt({ id, shot }: { id: ConsumerModelId; shot: Shot }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (shot === 0) return ref.current ? startTitleMotion(ref.current, id) : undefined;
    const el = ref.current,
      c = el?.getContext("2d");
    if (!el || !c) return;
    const host = el.parentElement!.parentElement!;
    const maxDensity = matchMedia("(pointer: coarse)").matches ? 1.25 : 1.6;
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0,
      visible = false,
      last = 0,
      t = 0,
      x = 0,
      y = 0,
      dx = 0,
      dy = 0;
    function schedule() {
      if (visible && !document.hidden && !raf) raf = requestAnimationFrame(paint);
    }
    const paint = (now: number) => {
      raf = 0;
      if (!visible || document.hidden) return;
      const still = media.matches;
      if (!still && now - last < 32) {
        schedule();
        return;
      }
      const w = el.clientWidth,
        h = el.clientHeight;
      if (!w || !h) return;
      const scale = min(
        devicePixelRatio || 1,
        maxDensity,
        1800 / max(w, h),
        Math.sqrt(1_500_000 / (w * h)),
      );
      const width = Math.round(w * scale),
        height = Math.round(h * scale);
      if (el.width !== width || el.height !== height) {
        el.width = width;
        el.height = height;
      }
      if (!still) {
        t = min(4.9, t + min(60, now - last) / 1000);
        x += (dx - x) * 0.08;
        y += (dy - y) * 0.08;
      }
      last = now;
      const p = still
        ? 0.5
        : shot === 1
          ? Number(host.style.getPropertyValue("--film-roll") || ".5")
          : Number(host.style.getPropertyValue("--film-pass") || ".5");
      c.save();
      c.setTransform(scale, 0, 0, scale, 0, 0);
      c.clearRect(0, 0, w, h);
      camera[id]({ c, w, h, t, p, shot, x: still ? 0 : x, y: still ? 0 : y });
      c.restore();
      if (!still && t < 4.9) schedule();
    };
    const point = (e: PointerEvent) => {
      const box = host.getBoundingClientRect();
      dx = (e.clientX - box.left) / box.width - 0.5;
      dy = (e.clientY - box.top) / box.height - 0.5;
      if (!media.matches) schedule();
    };
    const reset = () => {
      dx = dy = 0;
      if (!media.matches) schedule();
    };
    // Release the drawing surface on exit. Tablet WebKit shares a small canvas budget across stories.
    const release = () => {
      visible = false;
      last = 0;
      if (t > 0) t = 4.9;
      cancelAnimationFrame(raf);
      raf = 0;
      el.width = el.height = 1;
    };
    const view = new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      if (visible) el.parentElement?.setAttribute("data-visible", "");
      if (!visible) return release();
      schedule();
    });
    view.observe(el);
    const size = new ResizeObserver(schedule);
    size.observe(el);
    media.addEventListener("change", schedule);
    document.addEventListener("visibilitychange", schedule);
    // Keep the scene responsive to the reader after the automatic movement settles.
    const followScroll = () => {
      if (!media.matches && t >= 4.9) schedule();
    };
    window.addEventListener("scroll", followScroll, { passive: true });
    host.addEventListener("pointermove", point);
    host.addEventListener("pointerleave", reset);
    return () => {
      view.disconnect();
      size.disconnect();
      release();
      window.removeEventListener("scroll", followScroll);
      host.removeEventListener("pointermove", point);
      host.removeEventListener("pointerleave", reset);
      document.removeEventListener("visibilitychange", schedule);
      media.removeEventListener("change", schedule);
    };
  }, [id, shot]);
  return (
    <div className="cinema-plate" aria-hidden="true">
      <img
        key={id}
        src={shot === 0 ? posters[id] : shots[id][shot]}
        alt=""
        loading={shot ? "lazy" : "eager"}
        decoding="async"
      />
      {shot === 1 && (
        <span className="film-insert" style={{ backgroundImage: 'url("' + shots[id][0] + '")' }} />
      )}
      {shot !== 0 && (
        <span
          className="film-cut"
          style={{ backgroundImage: 'url("' + shots[id][shot === 1 ? 2 : 1] + '")' }}
        />
      )}
      <canvas className={shot === 0 ? "title-motion" : "film-art"} ref={ref} />
    </div>
  );
}
