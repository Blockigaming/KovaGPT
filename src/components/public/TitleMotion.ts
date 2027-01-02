import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";

// Each scene is painted in its source photograph's coordinates. Seconds drive
// the physical motion independently of scroll position and refresh rate.
type Painter = (c: CanvasRenderingContext2D, photo: HTMLImageElement, t: number) => void;
function sample(i: number) {
  const n = Math.sin(i * 453.612 + 2.873) * 7974.17;
  return n - Math.floor(n);
}

function bloom(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  color: string,
  outer: string,
) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(0.32, outer);
  g.addColorStop(1, "transparent");
  c.fillStyle = g;
  c.fillRect(x - r, y - r, 2 * r, 2 * r);
}

function sunrise(c: CanvasRenderingContext2D, photo: HTMLImageElement, t: number) {
  const { sin, cos, PI } = Math;
  const phase = t * 0.56 - 0.83;
  const height = (sin(phase) + 1) / 2;
  const sunX = 885 + 36 * sin(phase - 0.75),
    sunY = 485 - 181 * height;
  c.drawImage(photo, 0, 0);
  // Shadow along the limb, fading as the sun comes clear of the atmosphere.
  c.fillStyle = "rgba(2,6,17," + 0.67 * (1 - height) ** 1.4 + ")";
  c.fillRect(0, 0, photo.naturalWidth, photo.naturalHeight);
  c.globalCompositeOperation = "lighter";
  for (let i = 0; i < 156; i++) {
    const x = (sample(i) * 1536 + t * (4 + sample(i + 24) * 0.8)) % 1536;
    const y = sample(i + 764) * 344;
    c.globalAlpha =
      (1 - height * 0.71) * (0.25 + 0.15 * cos(i + t * 1.8)) * Math.min(1, (344 - y) / 90);
    c.fillStyle = "#d7eaff";
    const size = sample(i + 628) * 1.6 + 0.7;
    c.fillRect(x, y, size, size);
  }
  // A short meteor crossing the upper atmosphere, with a fading ion trail.
  for (let i = 0; i < 2; i++) {
    const f = ((t + i * 3.65 + 0.38) % 7.3) / 1.72;
    if (f >= 1) continue;
    const x = (i ? 1420 : 436) - f * 752 * (i ? 1 : -1),
      y = 58 + 251 * f;
    const tailX = x + (i ? 139 : -139);
    const g = c.createLinearGradient(tailX, y - 46, x, y);
    g.addColorStop(0, "#a4cfff00");
    g.addColorStop(0.8, "#a6d4ff55");
    g.addColorStop(1, "#fffce7");
    c.globalAlpha = sin(PI * f);
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(tailX, y - 46);
    c.lineTo(x, y - 1.3);
    c.lineTo(x, y + 1.3);
    c.fill();
    bloom(c, x, y, 12, "#fffffaff", "#aadfff5c");
  }
  c.globalAlpha = 0.4 + 0.6 * height;
  bloom(c, sunX, 452, 280, "#ff872ccd", "#ff6b0d68");
  c.save();
  c.beginPath();
  c.moveTo(0, 0);
  c.lineTo(1536, 0);
  c.lineTo(1536, 480);
  c.quadraticCurveTo(775, 422, 0, 456);
  c.closePath();
  c.clip();
  bloom(c, sunX, sunY, 360, "#fffac7", "#ff792387");
  c.translate(sunX, sunY);
  // Diffraction around the photosphere and a moving anamorphic streak.
  for (let i = 0; i < 6; i++) {
    c.save();
    c.rotate((i * PI) / 6 + 0.2 * cos(phase));
    c.scale(i === 0 ? 1.6 : 0.58, 0.012);
    bloom(c, 0, 0, 360, "#fff9cfdd", "#ffa74a50");
    c.restore();
  }
  bloom(c, 0, 0, 128, "#fff", "#fff3b4e8");
  c.beginPath();
  c.arc(0, 0, 38, 0, 2 * PI);
  c.fillStyle = "#fffde9";
  c.fill();
  c.restore();
  // Reflections fall on a line through the optical centre.
  for (const k of [0.45, 1.24, 1.7, 2.4]) {
    c.globalAlpha = 0.62 * height;
    bloom(c, sunX + (768 - sunX) * k, sunY + (511 - sunY) * k, 40 * k, "#ffbd6830", "#ff6d1629");
  }
}

// Generate one seamless, multi-scale density field for the clouds & smoke.
// The texture is small and shared. All per-frame movement uses cached pixels.
let densityMap: HTMLCanvasElement | undefined;
function cloudTexture() {
  if (densityMap) return densityMap;
  const buffer = document.createElement("canvas");
  const w = (buffer.width = 512),
    h = (buffer.height = 128);
  const g = buffer.getContext("2d");
  if (!g) return buffer;
  const pixels = g.createImageData(w, h),
    data = pixels.data;
  const density = new Float32Array(w * h);
  const smooth = (x: number) => x * x * (3 - 2 * x);
  for (let size = 64; size >= 2; size /= 2) {
    const cols = w / size,
      rows = h / size;
    const field = Float32Array.from({ length: cols * (rows + 1) }, (_, i) => sample(i + size * 96));
    const weight = (size / 64) ** 0.71;
    for (let y = 0; y < h; y++) {
      const row = Math.floor(y / size) * cols,
        v = smooth((y % size) / size);
      for (let x = 0; x < w; x++) {
        const i = Math.floor(x / size),
          a = row + i,
          b = row + ((i + 1) % cols),
          u = smooth((x % size) / size);
        const top = field[a] * (1 - u) + field[b] * u,
          bottom = field[a + cols] * (1 - u) + field[b + cols] * u;
        density[y * w + x] += weight * ((1 - v) * top + v * bottom - 0.47);
      }
    }
  }
  for (let i = 0; i < density.length; i++) {
    const a = Math.sin((Math.PI * Math.floor(i / w)) / h);
    data[4 * i] = 227;
    data[4 * i + 1] = 234;
    data[4 * i + 2] = 240;
    data[4 * i + 3] = Math.min(1, Math.max(0, 0.5 + 1.02 * density[i])) * 255 * a * a;
  }
  g.putImageData(pixels, 0, 0);
  // Join tiles before resampling so translucent edges never double up.
  const strip = document.createElement("canvas");
  strip.width = 2 * w;
  strip.height = h;
  const ctx = strip.getContext("2d");
  if (!ctx) return buffer;
  ctx.drawImage(buffer, 0, 0);
  ctx.drawImage(buffer, w, 0);
  densityMap = strip;
  return strip;
}
function ridge(c: CanvasRenderingContext2D, photo: HTMLImageElement, t: number) {
  const cloud = cloudTexture();
  const mist = (speed: number, y: number, width: number, h: number, depth: number) => {
    const off = (((speed * t + width * 0.38) % width) + width) % width;
    c.globalAlpha = depth;
    c.drawImage(cloud, off - width, y, 2 * width, h);
  };
  // Winds shear in opposite directions above the summits and along the valley.
  c.drawImage(photo, 0, 0);
  mist(-46, -115, 1440, 425, 0.77);
  mist(-83, 120 + 23 * Math.sin(t * 0.49), 1140, 214, 0.52);
  mist(71, 255 + 38 * Math.cos(t * 0.67), 1030, 231, 0.75);
  mist(143, 302 + 33 * Math.sin(t * 0.88), 1250, 306, 0.78);
  mist(181, 435, 1670, 320, 0.37);
  // Spindrift carried above the rock face.
  c.lineCap = "round";
  c.strokeStyle = "#ffffff";
  for (let i = 0; i < 160; i++) {
    const wind = 1 + sample(i + 443) * 1.6;
    const x = ((sample(i) * 1080 + t * wind * 104) % 1080) - 28;
    const y = ((sample(i + 231) * 750 + t * wind * 21 + 21 * Math.sin(i + t * 2.4)) % 750) - 33;
    c.globalAlpha = (0.15 + 0.36 * sample(i + 715)) * Math.min(1, (x + 28) / 50, (1052 - x) / 50);
    c.lineWidth = 0.4 * wind;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + wind * 1.9, y + wind * 0.38 + Math.cos(i + t * 2.4));
    c.stroke();
  }
}

function arc(c: CanvasRenderingContext2D, photo: HTMLImageElement, t: number) {
  const { sin, cos, PI } = Math;
  const sx = photo.naturalWidth * 0.529,
    sy = photo.naturalHeight * 0.715;
  c.drawImage(photo, 0, 0);
  c.globalCompositeOperation = "lighter";
  c.translate(sx, sy);
  const strength = 0.7 + 0.16 * sin(t * 5.1) + 0.12 * sin(t * 8.4 + 1);
  c.globalAlpha = strength;
  bloom(c, 3, -23, 170, "#97eeff", "#0085ff9a");
  bloom(c, 0, 0, 70, "#ffffff", "#ffff99dd");
  c.save();
  c.scale(1, 0.039);
  bloom(c, 0, 0, 250, "#fff", "#95dcff73");
  c.restore();
  const smoke = cloudTexture();
  for (let i = 0; i < 7; i++) {
    const age = (t * 0.41 + i / 7) % 1;
    c.save();
    c.translate(age * 239 + Math.sin(age * 7 + t) * 33 * age, -age * 222);
    c.rotate(-0.93 + 0.5 * cos(i + t));
    c.globalAlpha = 0.076 * sin(age * PI);
    c.drawImage(smoke, -170 * age - 18, -88 * age - 18, 340 * age + 36, 180 * age + 36);
    c.restore();
  }
  // Ballistic metal fragments. Integrate the last 1/55s of each path as
  // a tapered shutter trail, then cool from white to amber on descent.
  for (let i = 0; i < 134; i++) {
    const life = 0.31 + sample(i + 131) * 0.62;
    const age = (t + sample(i + 452) * life) % life;
    const u = age / life;
    const a = -0.088 - sample(i + 83) ** 1.58 * 1.6;
    const velocity = 145 + sample(i + 613) * 680;
    const vx = cos(a) * velocity * (sample(i + 837) < 0.73 ? 1 : -1);
    const vy = sin(a) * velocity;
    const g = 405 + sample(i + 90) * 392;
    const x = vx * age,
      y = age * (vy + g * age);
    const before = Math.max(0, age - 0.022);
    const px = vx * before,
      py = before * (vy + g * before);
    c.globalAlpha = (1 - u ** 1.9) * (0.5 + 0.49 * sin(4 * t + i) ** 2);
    c.strokeStyle = u < 0.24 ? "#ffffd1" : u < 0.57 ? "#ffce83" : "#ff711d";
    c.lineWidth = 0.55 + sample(i + 14) * 1.6;
    c.beginPath();
    c.moveTo(px, py);
    c.lineTo(x, y);
    c.stroke();
    if (i % 3 === 0) bloom(c, x, y, 6, "#fffad3", "#ff882c43");
  }
}
// The camera tracks the car. Reconstruct the occluded track from the same
// picture once, then move the road, infield and fence at different speeds.
const carLayers = new WeakMap<
  HTMLImageElement,
  { body: HTMLCanvasElement; verge: HTMLCanvasElement; road: HTMLCanvasElement }
>();
function car(c: CanvasRenderingContext2D, photo: HTMLImageElement, t: number): void {
  if (!photo.complete || !photo.naturalWidth) return;
  let layers = carLayers.get(photo);
  if (!layers) {
    const surface = (width: number, height: number) => {
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      return canvas.getContext("2d");
    };
    const body = surface(1024, 576),
      verge = surface(2048, 310),
      road = surface(2048, 480);
    if (!body || !verge || !road) return;
    // Feather the silhouette using a mask, retaining the mirrors, rear wing and tyres.
    const outline = new Path2D(
      "M252 272 Q246 164 328 176 L344 178 L352 132 L260 131 L260 153 L226 152 L219 116 " +
        "L578 118 Q592 119 599 128 Q723 126 782 177 L833 222 L866 219 L864 210 Q836 222 839 199 " +
        "Q840 180 868 196 L873 219 Q947 210 969 283 L972 310 L960 361 L991 378 L982 395 " +
        "Q735 400 545 378 L291 346 Q259 338 252 272 Z " +
        "M381 133 L520 132 Q447 142 391 175 L374 177 Z",
    );
    body.save();
    body.translate(-1200, 0);
    body.shadowColor = "#000";
    body.shadowOffsetX = 1200;
    body.shadowBlur = 4;
    body.fill(outline, "evenodd");
    body.restore();
    body.globalCompositeOperation = "source-in";
    body.drawImage(photo, 0, 0);
    // Straighten the photographed stripes before tiling them in perspective.
    for (let i = 0; i < 1024; i++) {
      const x = 1021 - i * 0.57;
      verge.drawImage(photo, x, 0, 1, 91, i, 0, 1, 143);
      verge.drawImage(photo, 980 + i * 0.041, 107, 1, 196, i, 143, 1, 167);
      const v = i < 512 ? i / 512 : (1024 - i) / 512;
      const u = 10 + v * 202;
      road.drawImage(photo, u, 175 + 0.103 * u, 1, 168, i, 0, 1, 168);
      road.drawImage(photo, i, 359 + 0.074 * i, 1, 216, i, 168, 1, 215);
    }
    for (const ctx of [verge, road]) {
      ctx.translate(2048, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(ctx.canvas, 0, 0, 1024, ctx.canvas.height, 0, 0, 1024, ctx.canvas.height);
    }
    layers = { body: body.canvas, verge: verge.canvas, road: road.canvas };
    carLayers.set(photo, layers);
  }
  c.save();
  const band = (strip: HTMLCanvasElement, offset: number, top: number, slope: number) => {
    c.save();
    c.transform(1, slope, 0, 1, 0, top);
    const x = -Math.floor(offset % strip.width);
    c.drawImage(strip, x, 0);
    if (x + strip.width < 1024) c.drawImage(strip, x + strip.width, 0);
    c.restore();
  };
  c.fillStyle = "#06060a";
  c.fillRect(0, 0, 1024, 576);
  band(layers.verge, 362 * t, -38, 0.034);
  band(layers.road, 952 * t, 175, 0.103);
  // Road markings appear at the near edge before passing out of frame.
  c.save();
  c.transform(1, 0.103, -0.35, 1, 0, 175);
  const lane = c.createLinearGradient(0, 190, 0, 224);
  lane.addColorStop(0, "#ffffff00");
  lane.addColorStop(0.3, "#deebff34");
  lane.addColorStop(0.74, "#deebff31");
  lane.addColorStop(1, "#ffffff00");
  c.fillStyle = lane;
  for (let x = 1200 - ((t * 1280) % 1840); x > -720; x -= 1840) c.fillRect(x, 190, 684, 34);
  c.restore();
  // Shadows of the stands reach across the far barrier.
  const sx = 1730 - ((t * 548) % 2090);
  const shadow = c.createLinearGradient(sx - 510, 0, sx + 10, -180);
  shadow.addColorStop(0, "#24261500");
  shadow.addColorStop(0.21, "#292e1f7a");
  shadow.addColorStop(0.28, "#292e1f69");
  shadow.addColorStop(0.64, "#29321d8a");
  shadow.addColorStop(0.84, "#292e1f48");
  shadow.addColorStop(1, "#24261500");
  c.fillStyle = shadow;
  c.fillRect(0, 0, 1024, 312);
  const sway = 13 * Math.sin(t * 1.73) + 6 * Math.sin(t * 3.1);
  c.translate(sway, 0.094 * sway + 0.7 * Math.sin(t * 14.6) + 0.4 * Math.sin(t * 23.9));
  c.save();
  c.transform(1, 0.08, 0, 0.07, 607, 370);
  const shade = c.createRadialGradient(0, 0, 70, 0, 0, 405);
  shade.addColorStop(0, "#000");
  shade.addColorStop(0.75, "#000b");
  shade.addColorStop(1, "#0000");
  c.fillStyle = shade;
  c.fillRect(-410, -410, 820, 820);
  c.restore();
  c.drawImage(layers.body, 0, 0);
  // The tyres follow the speed of the road. The bright rim is only
  // visible above the rail, in the perspective of the front wheel.
  c.save();
  c.translate(527, 306);
  c.scale(20, 50);
  c.beginPath();
  c.rect(-1.2, -1.2, 2.4, 0.85);
  c.clip();
  c.rotate(t * 14.1);
  c.lineWidth = 0.06;
  c.strokeStyle = "#afc9df26";
  c.beginPath();
  c.arc(0, 0, 0.84, 0, 1.24);
  c.stroke();
  c.beginPath();
  c.arc(0, 0, 0.87, 3.14, 4.22);
  c.stroke();
  c.restore();
  // A reflection from a trackside light sweeps across the windscreen.
  const lx = 400 + ((t * 493) % 920);
  const glint = c.createLinearGradient(lx - 65, 0, lx + 65, 65);
  glint.addColorStop(0, "#fff0");
  glint.addColorStop(0.5, "#fff3");
  glint.addColorStop(1, "#fff0");
  c.fillStyle = glint;
  c.fill(new Path2D("M533 159 Q679 137 758 172 L823 219 L543 219Z"));
  c.restore();
  // A near rail crosses the lens, with elongated shadows from its supports.
  c.save();
  c.transform(1, 0.065, -0.16, 1, 0, 271);
  const wire = c.createLinearGradient(0, -14, 0, 20);
  wire.addColorStop(0, "#12233300");
  wire.addColorStop(0.32, "#31516b9e");
  wire.addColorStop(0.56, "#14232bee");
  wire.addColorStop(1, "#0c101700");
  c.fillStyle = wire;
  c.fillRect(0, -14, 1120, 34);
  const postX = 1350 - ((t * 1650) % 2400);
  const post = c.createLinearGradient(postX - 110, 0, postX + 110, 0);
  post.addColorStop(0, "#101b2600");
  post.addColorStop(0.3, "#101b262c");
  post.addColorStop(0.5, "#06111e51");
  post.addColorStop(0.7, "#101b262c");
  post.addColorStop(1, "#101b2600");
  c.fillStyle = post;
  c.fillRect(postX - 110, -350, 220, 720);
  c.restore();
}
// Camera travelling beside the humpback. The flippers articulate at the two
// shoulders. The water and suspended particles move in the opposite direction.
function sea(c: CanvasRenderingContext2D, photo: HTMLImageElement, t: number): void {
  const { sin, cos, PI } = Math;
  const stroke = t * 1.13;
  // Frame both the eye and the fin on portrait screens. Extend the water
  // column below them, with a consistent composition throughout the stroke.
  const width = c.canvas.width,
    height = c.canvas.height;
  const portrait = width / height < 0.94;
  const unit = width / 542;
  const waterDepth = portrait ? height / unit : 576;
  if (portrait) c.setTransform(unit, 0, 0, unit, 0, 0);
  const water = c.createLinearGradient(0, 0, 0, waterDepth);
  water.addColorStop(0, "#113350");
  water.addColorStop(0.2, "#375d87");
  water.addColorStop(0.5, "#224375");
  water.addColorStop(1, "#081b41");
  c.fillStyle = water;
  c.fillRect(0, 0, 768, waterDepth);

  // Light from the broken surface refracts in bands at different depths.
  c.save();
  c.globalCompositeOperation = "screen";
  for (let i = 0; i < 8; i++) {
    const x = 75 + i * 108 + sin(t * 0.56 + i) * 43;
    c.save();
    c.translate(x, 115);
    c.transform(1, 0, 0.23 + 0.06 * cos(i + t * 0.45), 1, 0, 0);
    c.scale(52 + 17 * cos(t + i), 415);
    const beam = c.createRadialGradient(0, 0, 0, 0, 0, 1);
    beam.addColorStop(0, "rgba(179,242,255,.17)");
    beam.addColorStop(0.69, "rgba(163,234,255,.026)");
    beam.addColorStop(1, "rgba(157,218,255,0)");
    c.fillStyle = beam;
    c.fillRect(-1, -1, 2, 2);
    c.restore();
  }
  c.restore();

  // Time-dependent surface refraction, sampled entirely from the water
  // above the animal. Adjacent bands overlap to prevent subpixel seams.
  const column = Math.max(0, (waterDepth - 576) * 0.25);
  c.save();
  c.scale(1, 1 + column / 126);
  for (let y = 0; y < 126; y += 3) {
    const shift = 12 * sin(y * 0.115 + t * 1.65) + 6 * sin(0.31 * y - t * 1.35);
    const row = y * 0.68 + 5 + 3.7 * cos(0.15 * y - t * 2);
    c.globalAlpha = Math.min(1, (126 - y) / 25);
    c.drawImage(photo, 0, row, 768, 2.5, -20 + shift, y, 808, 4);
  }
  c.restore();
  c.translate(0, column);
  c.globalAlpha = 1;
  c.save();
  const pitch = 0.038 * sin(stroke + 0.3);
  c.translate(358 - 28 * sin(0.64 * t), 206 + 14 * sin(stroke - 0.7) + 8 * sin(0.6 * t));
  c.rotate(pitch);
  c.translate(-360, -208);

  // Far pectoral fin, largely occluded by the abdomen.
  c.save();
  c.translate(378, 293);
  c.rotate(0.35 * sin(stroke - 0.4));
  c.scale(1, 0.94 + 0.12 * cos(stroke));
  c.translate(-378, -293);
  c.beginPath();
  c.moveTo(360, 285);
  c.lineTo(397, 285);
  c.bezierCurveTo(394, 312, 406, 342, 399, 350);
  c.bezierCurveTo(378, 357, 363, 318, 360, 285);
  c.clip();
  c.drawImage(photo, 352, 280, 58, 79, 352, 280, 58, 79);
  c.restore();

  // The photographed torso continues beyond the right edge.
  c.save();
  c.beginPath();
  c.moveTo(69, 139);
  c.bezierCurveTo(73, 132, 84, 130, 92, 131);
  c.lineTo(95, 125);
  c.quadraticCurveTo(110, 121, 144, 121);
  c.lineTo(155, 117);
  c.lineTo(166, 121);
  c.lineTo(188, 121);
  c.lineTo(193, 117);
  c.quadraticCurveTo(211, 123, 240, 114);
  c.quadraticCurveTo(284, 104, 320, 122);
  c.bezierCurveTo(419, 117, 555, 124, 605, 145);
  c.quadraticCurveTo(646, 160, 677, 155);
  c.lineTo(810, 136);
  c.lineTo(818, 206);
  c.bezierCurveTo(669, 274, 577, 300, 467, 302);
  c.bezierCurveTo(323, 303, 298, 275, 207, 243);
  c.lineTo(134, 219);
  c.quadraticCurveTo(101, 217, 88, 201);
  c.lineTo(82, 167);
  c.quadraticCurveTo(69, 151, 69, 139);
  c.clip();
  c.drawImage(photo, 0, 98, 768, 212, 0, 98, 768, 212);
  c.save();
  c.translate(1535, 0);
  c.scale(-1, 1);
  c.drawImage(photo, 706, 98, 62, 212, 706, 98, 62, 212);
  c.restore();
  // Shadow at the near shoulder hides the part revealed by each stroke.
  c.beginPath();
  c.moveTo(426, 267);
  c.lineTo(464, 269);
  c.lineTo(517, 319);
  c.lineTo(448, 322);
  c.closePath();
  c.fillStyle = "#081c33";
  c.fill();
  const glint = c.createLinearGradient(0, 112, 0, 254);
  glint.addColorStop(0, "rgba(164,232,255,.5)");
  glint.addColorStop(1, "rgba(75,181,249,0)");
  c.globalAlpha = 0.35 + 0.19 * cos(stroke);
  c.fillStyle = glint;
  c.fillRect(0, 93, 820, 170);
  c.restore();

  // Sweep and foreshorten the near fin around its shoulder joint.
  c.save();
  c.translate(448, 273);
  c.rotate(0.115 + 0.31 * sin(stroke - 0.25));
  c.scale(1, 0.88 + 0.12 * cos(stroke + 0.5));
  c.translate(-448, -273);
  c.beginPath();
  c.moveTo(430, 269);
  c.bezierCurveTo(443, 245, 473, 274, 495, 302);
  c.bezierCurveTo(546, 367, 574, 388, 601, 445);
  c.bezierCurveTo(636, 494, 664, 519, 685, 562);
  c.bezierCurveTo(666, 566, 632, 542, 622, 532);
  c.lineTo(603, 517);
  c.lineTo(604, 511);
  c.lineTo(581, 491);
  c.lineTo(580, 483);
  c.lineTo(561, 461);
  c.lineTo(562, 450);
  c.lineTo(541, 421);
  c.lineTo(518, 404);
  c.lineTo(517, 396);
  c.lineTo(508, 378);
  c.lineTo(488, 355);
  c.lineTo(461, 327);
  c.bezierCurveTo(457, 305, 441, 289, 430, 269);
  c.clip();
  c.drawImage(photo, 421, 250, 269, 316, 421, 250, 269, 316);
  c.restore();
  c.restore();

  // Drifting plankton and a few small trails of air.
  c.save();
  for (let i = 0; i < 190; i++) {
    const depth = 0.5 + 0.5 * sin(i * 7.74);
    const x = ((i * 193.77 + t * (19 + 38 * depth)) % 780) - 6;
    const y = 145 + ((i * 157.41) % (waterDepth - column - 140)) + sin(t + 3 * i) * 3;
    c.globalAlpha = 0.09 + 0.2 * depth;
    c.fillStyle = "#c5edff";
    c.beginPath();
    c.arc(x, y, 0.33 + 0.81 * depth, 0, PI * 2);
    c.fill();
  }
  for (let i = 0; i < 38; i++) {
    const age = (i * 0.717 + t * 0.32) % 1;
    const x = 161 + ((i * 177.48) % 524) + 27 * age + 4 * sin(i + t * 3);
    const y = 383 - age * 316 + 22 * sin(i);
    const r = 0.7 + 1.4 * (0.5 + 0.5 * cos(i * 1.47));
    c.globalAlpha = 0.47 * sin(age * PI);
    c.strokeStyle = "#bef5ff";
    c.lineWidth = 0.7;
    c.beginPath();
    c.arc(x, y, r, 3.4, 5.9);
    c.stroke();
  }
  c.restore();
}
// A soft cone of light scattered by the haze. Its bright ribs travel together
// as each fixture pivots, instead of redrawing the haze every frame.
const stageCones = new Map<string, HTMLCanvasElement>();
function stage(c: CanvasRenderingContext2D, photo: HTMLImageElement, t: number): void {
  if (!photo.complete || !photo.naturalWidth) return;
  function cone(tint: string) {
    const cached = stageCones.get(tint);
    if (cached) return cached;
    const canvas = document.createElement("canvas");
    canvas.width = 320;
    canvas.height = 614;
    const g = canvas.getContext("2d");
    if (!g) return;
    g.translate(160, 550);
    const fan = (width: number, strength: number, angle: number) => {
      g.save();
      g.rotate(angle);
      const fade = g.createLinearGradient(0, 0, 0, -550);
      fade.addColorStop(0, tint);
      fade.addColorStop(0.14, tint + "e0");
      fade.addColorStop(0.62, tint + "8c");
      fade.addColorStop(1, tint + "00");
      g.fillStyle = fade;
      g.globalAlpha = strength;
      g.beginPath();
      g.moveTo(-1, 0);
      g.lineTo(-width, -550);
      g.lineTo(width, -550);
      g.lineTo(1, 0);
      g.fill();
      g.restore();
    };
    for (let j = 0; j < 32; j++) fan(30 + 4 * j, 0.055, 0);
    for (let j = 0; j < 15; j++) fan(2 + j * 0.55, 0.1, 0);
    for (let j = 1; j < 12; j++) {
      const a = 0.18 * Math.sin(37 * j);
      for (let k = 0; k < 5; k++) fan(1 + 1.35 * k, 0.09, a);
    }
    const lens = g.createRadialGradient(0, 0, 0, 0, 0, 54);
    lens.addColorStop(0, "#fff");
    lens.addColorStop(0.18, tint + "e6");
    lens.addColorStop(1, tint + "00");
    g.fillStyle = lens;
    g.fillRect(-54, -54, 108, 108);
    stageCones.set(tint, canvas);
    return canvas;
  }
  c.save();
  c.drawImage(photo, 0, 0);
  c.globalCompositeOperation = "multiply";
  c.fillStyle = "#7d85ac";
  c.fillRect(0, 0, 1024, 683);
  // Overlay uses the luminance of the original photograph as its matte.
  // Black stays black even when a shaft crosses the singer or the crowd.
  c.globalCompositeOperation = "overlay";
  function beam(
    x: number,
    y: number,
    angle: number,
    tint: string,
    w: number,
    h: number,
    power: number,
  ) {
    const sprite = cone(tint);
    if (!sprite) return;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.globalAlpha = power;
    c.drawImage(sprite, -w * 0.5, -h, w, (h * 614) / 550);
    c.restore();
  }
  const ice = "#b2edff",
    gold = "#ffc47b",
    lavender = "#e5c5ff";
  const pan = 0.64 * Math.sin(0.92 * t + 0.4);
  const spread = 0.65 * Math.sin(1.25 * t - 0.9);
  for (const side of [-1, 1]) {
    const x = side < 0 ? 310 : 644;
    beam(x, 395, -side * 0.33 + pan, ice, 346, 590, 0.94);
    beam(x, 395, -side * 0.33 + pan, ice, 150, 520, 0.78);
    beam(side < 0 ? 442 : 508, 401, side * (0.32 + spread), gold, 200, 590, 0.93);
    beam(
      side < 0 ? 253 : 702,
      431,
      -side * (0.36 + 0.72 * Math.sin(t * 0.66)),
      lavender,
      238,
      440,
      0.8,
    );
    beam(side < 0 ? 124 : 862, 326, side * spread, ice, 134, 360, 0.78);
    beam(side < 0 ? 71 : 840, 217, -side * 0.51 + pan, gold, 159, 340, 0.85);
    beam(side < 0 ? 51 : 851, 96, side * pan, lavender, 116, 190, 0.72);
  }
  c.restore();
}
// A pace bike passes in front of the photograph. Rendering at a
// lower horizontal sampling rate gives the rider a directional shutter blur.
const paceLineSurfaces = new WeakMap<HTMLImageElement, [HTMLCanvasElement, HTMLCanvasElement]>();
function run(c: CanvasRenderingContext2D, photo: HTMLImageElement, t: number): void {
  // One rider crosses the frame and clears the title before the hold.
  const speed = 510;
  const x = 990 - speed * t;
  if (x < -550) return;
  let layers = paceLineSurfaces.get(photo);
  if (!layers) {
    layers = [document.createElement("canvas"), document.createElement("canvas")];
    for (const layer of layers) {
      layer.width = 256;
      layer.height = 164;
    }
    paceLineSurfaces.set(photo, layers);
  }
  const [surface, exposure] = layers;
  const context = surface.getContext("2d");
  const smear = exposure.getContext("2d");
  if (!context || !smear) return;
  const g = context;
  const angle = -t * 2 * Math.PI * 0.93;
  const frame = "#071721";
  const jersey = "#7dbea8";
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, surface.width, surface.height);
  g.scale(surface.width / 768, surface.height / 512);
  g.translate(x, -37);
  g.rotate(-0.07);
  g.lineCap = "round";
  g.lineJoin = "round";
  function line(color: string | CanvasGradient, width: number, ...xy: number[]) {
    g.beginPath();
    g.moveTo(xy[0], xy[1]);
    for (let i = 2; i < xy.length; i += 2) g.lineTo(xy[i], xy[i + 1]);
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  }
  for (const center of [-300, 227]) {
    g.beginPath();
    g.arc(center, 426, 184, 0, 2 * Math.PI);
    g.strokeStyle = frame;
    g.lineWidth = 17;
    g.stroke();
    g.save();
    g.translate(center, 426);
    g.rotate((-speed * t) / 184);
    for (let i = 0; i < 12; i++) {
      line("#121c2238", 4, -166, 0, 166, 0);
      g.rotate(Math.PI / 12);
    }
    g.restore();
  }
  const hip = 37 + 5 * Math.sin(angle * 2);
  function leg(phaseOffset: number) {
    const a = angle + phaseOffset;
    const ax = 85 * Math.cos(a) + 22,
      ay = 405 + 85 * Math.sin(a);
    // Solve the two-segment leg from hip to ankle at the rotating pedal.
    const dx = ax - 55,
      dy = ay - hip,
      distance = Math.hypot(dx, dy);
    const advance = (distance * distance + 227 * 227 - 239 * 239) / (2 * distance);
    const bend = Math.sqrt(Math.max(0, 227 * 227 - advance * advance));
    const kx = 55 + (advance * dx - bend * dy) / distance,
      ky = hip + (advance * dy + bend * dx) / distance;
    const shade = g.createLinearGradient(kx - 50, ky, kx + 66, ky);
    shade.addColorStop(0, phaseOffset ? "#60402e" : "#aa6746");
    shade.addColorStop(0.34, phaseOffset ? "#785332" : "#efb282");
    shade.addColorStop(1, phaseOffset ? "#34211d" : "#5d382b");
    line(frame, 15, 0, 435, ax - 22, ay + 30);
    line(shade, 47, kx, ky, ax, ay);
    line(shade, 64, kx, ky, kx + 0.39 * (ax - kx), ky + 0.39 * (ay - ky));
    line(shade, 82, 55, hip, kx, ky);
    line("#161f29", 119, 55, hip, 55 + 0.57 * (kx - 55), hip + 0.57 * (ky - hip));
    line("#142634", 35, ax + 26, ay + 23, ax - 67, ay + 27);
    line("#a4bdc5", 10, ax - 52, ay + 18, ax - 16, ay + 11);
  }
  leg(Math.PI);
  line(frame, 17, -300, 426, -218, 163, 51, 155, 227, 426, 0, 435, -218, 163);
  line(frame, 18, 0, 435, 67, 76);
  line(frame, 14, -218, 163, -236, 107, -338, 108, -341, 160);
  line("#1b2830", 6, -220, 164, 50, 152);
  line("#70422c", 53, -165, -129, -212, 17, -329, 114);
  g.save();
  g.beginPath();
  g.moveTo(-263, -94);
  g.lineTo(-40, -148);
  g.lineTo(115, 29);
  g.lineTo(72, 72);
  g.closePath();
  g.clip();
  g.fillStyle = jersey;
  g.fillRect(-270, -160, 420, 260);
  g.globalAlpha = 0.48;
  g.drawImage(photo, 344, 0, 295, 193, -263, -127, 394, 205);
  g.restore();
  leg(0);
  line("#aa6654", 61, -188, -122, -206, 19, -329, 106);
  line("#d6a890", 28, -222, 13, -313, 88);
  line("#161f28", 38, -339, 106, -317, 114);
  c.save();
  c.imageSmoothingEnabled = true;
  smear.clearRect(0, 0, 256, 164);
  smear.globalAlpha = 0.13;
  for (let sample = -7; sample <= 7; sample++) {
    smear.drawImage(surface, sample * 1.5, sample * 0.12);
  }
  c.drawImage(exposure, 0, 0, 768, 512);
  c.restore();
}
// Condensation follows separate meridians on the curved skins. Each moving
// drop picks up smaller beads and leaves a fine wet track in its wake.
function citrus(c: CanvasRenderingContext2D, photo: HTMLImageElement, t: number): void {
  const { sin, cos, PI, min, max, pow } = Math;
  const ease = (v: number) => {
    const u = min(1, max(0, v));
    return u * u * (3 - 2 * u);
  };
  const seed = (n: number) => {
    const v = sin(97.31 * n + 1.57) * 4837.3;
    return v - Math.floor(v);
  };
  const lens = c.createRadialGradient(0.03, 0.56, 0.06, 0, 0, 1.04);
  lens.addColorStop(0, "rgba(255,248,161,.74)");
  lens.addColorStop(0.27, "rgba(255,196,78,.19)");
  lens.addColorStop(0.73, "rgba(86,20,0,.13)");
  lens.addColorStop(0.89, "rgba(95,28,3,.31)");
  lens.addColorStop(1, "rgba(43,10,0,.64)");
  const reflection = c.createLinearGradient(0, -1, 0, 0.95);
  reflection.addColorStop(0, "rgba(255,254,240,.64)");
  reflection.addColorStop(0.14, "rgba(135,78,23,.2)");
  reflection.addColorStop(0.45, "rgba(70,22,0,.4)");
  reflection.addColorStop(0.9, "rgba(255,221,111,.18)");
  reflection.addColorStop(1, "rgba(255,249,168,.86)");
  const shadow = c.createRadialGradient(-0.05, 0.29, 0.62, -0.07, 0.32, 1.27);
  shadow.addColorStop(0, "rgba(78,18,3,.42)");
  shadow.addColorStop(1, "rgba(78,18,3,0)");
  const bead = (
    x: number,
    y: number,
    r: number,
    angle: number,
    stretch: number,
    opacity: number,
  ) => {
    if (r < 0.55 || opacity < 0.02) return;
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.scale(r, r * stretch);
    c.globalAlpha = opacity;
    c.fillStyle = shadow;
    c.fillRect(-1.45, -1, 2.9, 2.7);
    c.beginPath();
    c.moveTo(0.0, -1);
    c.bezierCurveTo(0.71, -0.98, 1.05, -0.31, 0.98, 0.28);
    c.bezierCurveTo(0.89, 1.14, -0.51, 1.34, -0.91, 0.53);
    c.bezierCurveTo(-1.19, -0.1, -0.71, -1, 0.0, -1);
    c.clip();
    if (r > 3.1) {
      // The bead acts as a convex lens on the colour and pores of the rind.
      c.save();
      c.globalAlpha = 0.7 * opacity;
      c.rotate(PI - angle);
      const span = 2.7 * r;
      c.drawImage(photo, x - span * 0.54, y - span * 0.55, span, span, -1.1, -1.13, 2.2, 2.26);
      c.restore();
    }
    c.fillStyle = lens;
    c.fillRect(-1, -1.1, 2, 2.2);
    c.fillStyle = reflection;
    c.fillRect(-1, -1.1, 2, 2.2);
    const glint = 0.5 + 0.5 * sin(t * 2.1 + y * 0.021 + x * 0.075);
    c.fillStyle = "rgba(255,254,242,.96)";
    c.beginPath();
    c.ellipse(0.25 + 0.05 * glint, -0.58, 0.18 + 0.07 * glint, 0.102, 0.48, 0, 2 * PI);
    c.fill();
    c.beginPath();
    c.ellipse(0.57, -0.33, 0.072, 0.054, 0.7, 0, 2 * PI);
    c.fill();
    c.strokeStyle = "rgba(255,254,197,.8)";
    c.lineWidth = 0.065;
    c.beginPath();
    c.arc(-0.01, 0.01, 0.83, 1.21, 2.29);
    c.stroke();
    c.restore();
  };
  c.save();
  // Fruit centre, radius, longitude, latitude interval, size, period, phase.
  const runs = [
    [451, 418, 318, 0.23, -0.64, 1.18, 19, 5.9, 0.36],
    [451, 418, 318, 0.75, -0.52, 1.16, 12, 4.4, 0.78],
    [451, 418, 318, -0.23, -0.54, 1.17, 11, 6.2, 0.63],
    [451, 418, 318, -0.74, -0.34, 1.12, 15, 4.5, 0.1],
    [451, 418, 318, 0.48, -0.58, 1.03, 8, 6.8, 0.03],
    [451, 418, 318, -0.5, -0.37, 1.0, 6, 8.2, 0.9],
    [687, -129, 296, -0.68, 0.53, 1.3, 13, 3.6, 0.41],
    [687, -129, 296, 0.37, 0.52, 1.24, 9, 4.7, 0.09],
    [-6, 74, 332, 0.45, -0.17, 1.1, 15, 4.1, 0.69],
    [-6, 74, 332, 0.95, -0.15, 0.86, 8, 5.2, 0.19],
    [1057, 267, 282, -0.86, -0.38, 0.81, 11, 4.8, 0.47],
    [1057, 267, 282, -0.47, -0.5, 0.78, 7, 5.3, 0.29],
  ];
  // Fine beads clinging to the rind outside the runoff channels.
  for (let i = 0; i < 51; i++) {
    const [cx, cy, r] = runs[i % runs.length];
    const a = 2 * PI * seed(i + 80);
    const d = r * (0.22 + 0.67 * seed(i * 3.14 + 34));
    const x = cx + d * cos(a),
      y = cy + d * sin(a);
    if (x < 4 || x > 1019 || y < 5 || y > 678) continue;
    if (cx === 451 && y < 246) continue;
    const s = 1.42 + 3.37 * seed(i + 2);
    bead(x, y, s * (0.89 + 0.11 * cos(t * 0.58 + i)), a, 0.92 + 0.31 * seed(i + 41), 0.78);
  }
  for (let i = 0; i < runs.length; i++) {
    const [cx, cy, r, lon, a, b, radius, period, offset] = runs[i];
    const phase = (t / period + offset) % 1;
    const progress =
      0.18 * phase +
      0.19 * ease((phase - 0.16) / 0.24) +
      0.27 * ease((phase - 0.38) / 0.19) +
      0.36 * ease((phase - 0.54) / 0.32);
    const pos = (v: number) => {
      const lat = a + (b - a) * v;
      const rough = sin(19 * v + cx) * 3.4 + sin(43 * v + i) * 1.01;
      return [
        cx + r * cos(lat) * sin(lon) + rough,
        cy + r * sin(lat),
        Math.atan(sin(lon) * Math.tan(lat)),
      ];
    };
    const [x, y, tilt] = pos(progress);
    const opacity = ease(phase * 9) * ease((1 - phase) * 8);
    const stretch = 1 + 0.21 * pow(sin(phase * 16), 2) + 0.12 * sin(phase * PI);
    let volume = 0.56 + 0.34 * ease(phase * 3);
    // Different drop sizes and spacing prevent parallel rows on the fruit.
    for (let j = 0; j < 5; j++) {
      const at = 0.12 + j * 0.16 + 0.1 * seed(i * 18 + j);
      const [bx, by, ba] = pos(at);
      const n = seed(i * 8.1 + j + 22);
      const merge = ease((progress - at + 0.06) / 0.065);
      const size = (0.18 + n * 0.36) * radius;
      volume += pow(size / radius, 3) * merge;
      const remaining = 1 - merge + merge * ease((phase - 0.88) / 0.12);
      bead(bx + 5 * sin(j + i), by, size * remaining, ba, 1 + 0.18 * n, 0.89);
    }
    if (progress > 0.03) {
      c.beginPath();
      for (let j = 0; j <= 14; j++) {
        const [u, v] = pos(max(0, progress - 0.18 + (j * 0.18) / 14));
        c.lineTo(u, v);
      }
      c.globalAlpha = opacity * 0.14;
      c.strokeStyle = "#712200";
      c.lineWidth = radius * 0.67;
      c.lineCap = "round";
      c.stroke();
      c.globalAlpha = opacity * 0.19;
      c.strokeStyle = "#ffec98";
      c.lineWidth = 1.3;
      c.stroke();
      c.globalAlpha = 1;
    }
    bead(x, y, radius * volume, tilt, stretch, opacity);
  }
  // The reflected key light shifts across the glossy skin.
  const sx = 501 + 175 * sin(0.81 * t);
  const light = c.createRadialGradient(sx, 321, 0, sx, 321, 196);
  light.addColorStop(0, "rgba(255,237,177,.20)");
  light.addColorStop(1, "rgba(255,235,151,0)");
  c.fillStyle = light;
  c.globalCompositeOperation = "screen";
  c.fillRect(sx - 196, 125, 392, 392);
  c.restore();
}
const painters: Record<ConsumerModelId, Painter> = {
  "kova-xenon-6.2": sunrise,
  "kova-xenon-6.1": ridge,
  "kova-xenon-5": car,
  "kova-xenon-4.6": arc,
  "kova-neon-4.6": stage,
  "kova-neon-4.5": sea,
  "kova-argon-4.6": run,
  "kova-argon-4.5": citrus,
};

export function startTitleMotion(canvas: HTMLCanvasElement, id: ConsumerModelId) {
  const image = canvas.parentElement?.querySelector("img");
  const context = canvas.getContext("2d");
  if (!image || !context) return;
  const photo = image,
    c = context,
    paint = painters[id];
  const still = matchMedia("(prefers-reduced-motion: reduce), (forced-colors: active)");
  let visible = false,
    frame = 0,
    started: number | undefined,
    finished = false,
    next = 0,
    dirty = true;
  let scale = 1,
    left = 0,
    top = 0;
  // One four-second take. Ease the last 1.6 seconds down to zero velocity.
  const duration = 4;
  const ease = 1.6;
  function render(elapsed: number) {
    const time = Math.min(elapsed, duration);
    const tail = Math.max(0, time - (duration - ease));
    const t = time - (tail * tail) / (2 * ease);
    if (dirty) {
      const w = canvas.clientWidth,
        h = canvas.clientHeight;
      if (!w || !h) return;
      const ratio = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(1400000 / (w * h)));
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      const focus = parseFloat(getComputedStyle(photo).objectPosition) / 100;
      scale = Math.max(canvas.width / photo.naturalWidth, canvas.height / photo.naturalHeight);
      left = (canvas.width - photo.naturalWidth * scale) * (Number.isFinite(focus) ? focus : 0.5);
      top = (canvas.height - photo.naturalHeight * scale) / 2;
      dirty = false;
    }
    c.clearRect(0, 0, canvas.width, canvas.height);
    c.save();
    c.setTransform(scale, 0, 0, scale, left, top);
    paint(c, photo, t);
    c.restore();
  }
  const interval = 1000 / 30;
  function tick(now: number) {
    frame = 0;
    started ??= now;
    const elapsed = (now - started) / 1000;
    if (elapsed >= duration) return settle();
    if (now >= next || dirty) {
      next = now + interval - ((now - next) % interval);
      render(elapsed);
    }
    frame = requestAnimationFrame(tick);
  }
  function stop() {
    cancelAnimationFrame(frame);
    frame = 0;
    canvas.width = canvas.height = 1;
    dirty = true;
  }
  function settle() {
    cancelAnimationFrame(frame);
    frame = 0;
    if (!finished || dirty) render(duration);
    finished = true;
    canvas.dataset.settled = "true";
  }
  function sync() {
    if (still.matches || !photo.complete || !photo.naturalWidth) {
      if (started !== undefined) finished = true;
      stop();
      return;
    }
    // Retain the single still while reading. Releasing it on scroll can
    // briefly expose the opening photo before the observer fires on return.
    if (!visible || document.hidden) {
      if (started !== undefined && !finished) settle();
      return;
    }
    if (finished) return settle();
    if (!frame) frame = requestAnimationFrame(tick);
  }
  const view = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    sync();
  });
  const resize = new ResizeObserver(() => {
    dirty = true;
    sync();
  });
  delete canvas.dataset.settled;
  stop();
  view.observe(canvas);
  resize.observe(canvas);
  photo.addEventListener("load", sync);
  still.addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync);
  return () => {
    view.disconnect();
    resize.disconnect();
    photo.removeEventListener("load", sync);
    still.removeEventListener("change", sync);
    document.removeEventListener("visibilitychange", sync);
    stop();
  };
}
