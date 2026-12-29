import { useEffect, useRef } from "react";
import type { ConsumerModelId } from "@/lib/consumer-model-selection.mjs";
import { shots } from "./Photographs";

import { posters } from "./OpeningPosters";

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
function opening(canvas: HTMLCanvasElement, index: number) {
  const context = canvas.getContext("webgl", {
    alpha: false,
    antialias: false,
    depth: false,
    preserveDrawingBuffer: false,
  });
  if (!context) return null;
  const gl = context;
  const p = gl.createProgram()!;
  function add(kind: number, source: string) {
    const shader = gl.createShader(kind)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return false;
    gl.attachShader(p, shader);
    gl.deleteShader(shader);
    return true;
  }
  add(gl.VERTEX_SHADER, "attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}");
  add(
    gl.FRAGMENT_SHADER,
    "#define SHOT " +
      index +
      "\n" +
      `precision highp float;
uniform vec2 res;
uniform float time;
#define PI 3.14159265
float hash(vec2 p){
 vec3 p3=fract(p.xyx*.1031);
 p3+=dot(p3,p3.yzx+33.33);
 return fract((p3.x+p3.y)*p3.z);
}
float n(vec2 p){
 vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
 return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
}
float fb(vec2 p){
 float a=.53,v=0.;
 for(int i=0;i<5;i++){v+=n(p)*a;p=mat2(1.67,1.21,-1.21,1.67)*p+3.7;a*=.49;}
 return v;
}
mat2 rot(float a){return mat2(cos(a),sin(a),-sin(a),cos(a));}
void main(){
 float t=time;
 vec2 q=(gl_FragCoord.xy-.5*res)/res.y;
 vec2 uv=gl_FragCoord.xy/res-.5;
 vec3 col=vec3(0);
 float ax=min(1.,max(0.,res.x/res.y-.62));
 vec2 p=q-vec2(.25*ax,.14-.12*ax);
#if SHOT==0
 // A solar limb comes into view behind the night side of a planet.
 p=rot(-.31+.07*sin(.25*t))*p;
 vec2 v=p+vec2(.05,1.09);
 float d=length(v)-1.08;
 float r=.052+.12*sin(t*.59-.65);
 vec2 light=p-vec2(-.05+.14*sin(t*.32),r);
 float l=length(light);
 float star=hash(floor((q+.001*t)*410.));
 col=vec3(.007,.014,.03)+step(.998,star)*pow(star,390.)*.6;
 col+=vec3(.09,.43,1.)*exp(-abs(d)*18.)*(.3+exp(-abs(p.x)*3.));
 col+=vec3(1.,.49,.17)*(.023/(l+.005)+.42*exp(-abs(light.y)*230.-abs(light.x)*4.));
 col+=vec3(1.2,1.2,1.)*(1.-smoothstep(.037,.039,l));
 if(d<0.){
  vec2 map=vec2(atan(v.x,v.y)*6.+.044*t,sqrt(-d)*4.);
  float cloud=fb(map*6.+fb(map*4.));
  vec3 world=vec3(.01,.04,.1)+smoothstep(.41,.72,cloud)*vec3(.4,.64,.9);
  world*=.09+exp(d*12.)*(.28+.85*exp(-l*6.));
  world+=vec3(1.,.44,.12)*smoothstep(.66,.85,fb(map*47.))*smoothstep(.55,.71,fb(map*3.));
  col=world+vec3(.19,.62,1.)*exp(d*112.)+vec3(1.,.7,.4)*exp(d*42.-l*10.)*3.;
 }
#elif SHOT==1
 // Depth-separated ridge silhouettes drift through low cloud.
 p.y-=.06;
 col=mix(vec3(1.,.78,.61),vec3(.22,.52,.72),smoothstep(-.06,.37,p.y));
 col+=vec3(.24,.21,.19)*fb(p*vec2(4.,24.)+t*.03);
 col+=vec3(.95,.69,.3)*exp(-10.*length(p-vec2(.04,.15)));
 for(int i=0;i<8;i++){
  float k=float(i);
  float x=p.x*2.+k*10.+t*(.009+.004*k*k);
  float h=.22-.063*k-.27*abs(sin(x*1.6+2.*k))+.31*(fb(vec2(x*3.,k))-.5);
  float mist=fb(vec2(x*.78-t*.07,14.*p.y));
  if(p.y<h)col=mix(vec3(.36,.59,.68),vec3(.006,.055,.09),k/7.)*(1.+.13*n(vec2(x*90.,p.y*13.)))+.16*exp(-35.*(h-p.y))*mist;
  col+=vec3(.7,.87,1.)*(.06+.4*mist)*exp(-abs(p.y+.10+.046*k-.11*mist)*19.)*(1.-k*.11);
 }
#elif SHOT==2
 // Camera banks through a bank of sodium strip lights.
 p=rot(.24*sin(t*.71))*p;
 float rad=length(p)+.0001;
 float z=.26/rad;
 float a=atan(p.y,p.x)/PI;
 float band=fract(z-t*1.8);
 float cell=abs(fract(a*20.)-.5);
 col=vec3(.035,.012,.022)+vec3(.29,.021,.011)*n(vec2(a*110.,z-t*2.));
 float lane=hash(vec2(floor(a*20.),floor(z-t*1.8)));
 float streak=exp(-cell*17.)*smoothstep(.0,.17,band)*(1.-smoothstep(.68,1.,band));
 col+=mix(vec3(2.6,.11,.02),vec3(2.8,1.63,.81),step(.79,lane))*streak*lane*3.;
 col+=vec3(.63,.09,.03)*exp(-band*28.)*.48;
 col*=smoothstep(.0,.37,rad);
 col+=vec3(1.,.13,.025)*exp(-rad*19.)*(1.1+sin(t*2.));
#elif SHOT==3
 // An aluminium impeller turns under two narrow studio lights.
 p=rot(.15*t)*p;
 float r=length(p), a=atan(p.y,p.x), blades=30.;
 float u=fract(a/6.283185*blades+pow(r,.8)*5.5);
 float angle=a-.15*t+u*1.87+r*4.;
 float s=pow(abs(cos(angle)),9.)+.3*pow(abs(cos(angle*2.+.1)),17.);
 col=vec3(.07,.086,.11)+s*vec3(.79,.86,.94);
 col*=smoothstep(0.,.72,u)*.98+.08;
 col+=vec3(1.,.63,.23)*pow(u,38.)*(.45+.5*cos(a-.15*t));
 col*=smoothstep(.054,.15,r)*(1.-smoothstep(.42,.65,r));
 col+=vec3(.79,.59,.32)*exp(-650.*abs(r-.073));
#elif SHOT==4
 // Interference between two travelling waves on a luminous textile.
 p=rot(-.27)*p;
 for(int i=0;i<32;i++){
  float k=float(i)/32.;
  float y=.16*sin(p.x*5.+k*3.+t*1.34)+.083*sin(8.*p.x-1.2*t+k*2.)+.32*(k-.5);
  float d=abs(p.y-y);
  col+=mix(vec3(.32,.008,.075),vec3(.56,.095,.037),k)*(.0017/(d+.0014)+.033*exp(-9.*d));
 }
 col+=pow(col.r,2.)*vec3(.16,.067,.09);
#elif SHOT==5
 // Underwater sun shafts with moving caustics.
 float depth=.62-p.y;
 float ray=(p.x-.12)/max(.08,depth);
 float top=fb(vec2(p.x*6.,p.y*29.)+vec2(t*.36,t*.12));
 float rays=pow(fb(vec2(ray*7.+.23*t,t*.21)),3.);
 col=vec3(.01,.43,.53)*exp(-depth*2.2)+vec3(.21,1.,.87)*rays*exp(-depth*1.4);
 col+=vec3(.5,.95,.92)*exp(-abs(p.y-.47+.25*top)*10.)*top;
 col+=vec3(.47,.96,.99)*exp(-length(p-vec2(.11,.44))*4.);
 vec2 s=q*67.+vec2(t*.29,-t*1.18);
 col+=smoothstep(.91,1.,hash(floor(s)))*exp(-length(fract(s)-.5)*17.)*.8;
#elif SHOT==6
 // Tracking shot along the curve of a running track.
 p=rot(-.42+.08*sin(t*.59))*p;
 vec2 a=p+vec2(.33,.85);
 float r=length(a)*10.;
 float x=atan(a.x,a.y)*8.-t*3.2;
 float grain=n(vec2(x,r)*94.);
 col=vec3(.84,.19,.08)*(.44+.4*grain+.16*fract(r));
 col=mix(col,vec3(1.,.92,.83),1.-smoothstep(.013,.031,abs(fract(r)-.5)));
 col+=vec3(1.,.72,.17)*step(.92,fract(x*.35))*step(.78,fract(r));
 col*=.26+.86*smoothstep(.16,.45,abs(sin(.7*x+r*.22)));
#else
 // A saffron sun sets into a rippling copper sea.
 float y=p.y+.076;
 float h=.11+.062*cos(.58*t);
 vec2 v=vec2(p.x,y-h);
 float d=length(v);
 col=mix(vec3(1.,.37,.105),vec3(.26,.04,.07),smoothstep(.0,.6,y));
 col+=vec3(.9,.6,.25)*exp(-d*5.)+vec3(.6,.92,.86)*(1.-smoothstep(.103,.105,d));
 if(y<0.){
  float z=1./(.17-y);
  float w=fb(vec2(p.x*z*6.+.36*t,z*22.+t*1.45));
  float k=exp(-abs(p.x+.5*(w-.5))*(9.+z));
  col=vec3(.22,.038,.05)+vec3(.93,.29,.09)*w*z*.19+vec3(2.,1.,.42)*k*smoothstep(.29,.62,w);
 }
#endif
 col*=1.-.69*dot(uv,uv);
 col+=.045*(hash(gl_FragCoord.xy+floor(time*18.))-.5);
 gl_FragColor=vec4(col,1.);
}
`,
  );
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
  gl.useProgram(p);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const pos = gl.getAttribLocation(p, "a");
  gl.enableVertexAttribArray(pos);
  gl.vertexAttribPointer(pos, 2, gl.FLOAT, false, 0, 0);
  const res = gl.getUniformLocation(p, "res"),
    time = gl.getUniformLocation(p, "time");
  return (t: number) => {
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform2f(res, canvas.width, canvas.height);
    gl.uniform1f(time, t);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
}
function startFilm(el: HTMLCanvasElement, id: ConsumerModelId) {
  const parent = el.parentElement!;
  const article = el.closest("article");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)");
  let pixelBudget = 1050000;
  let draw: ReturnType<typeof opening> = null;
  let frame = 0,
    last = 0,
    clock = 0.45,
    visible = false,
    failed = false;
  const stop = () => {
    cancelAnimationFrame(frame);
    frame = 0;
    last = 0;
  };
  function paint(now: number) {
    frame = 0;
    if (last && now - last < 32) {
      frame = requestAnimationFrame(paint);
      return;
    }
    if (!draw) draw = opening(el, Object.keys(posters).indexOf(id));
    if (!draw) {
      failed = true;
      el.hidden = true;
      return;
    }
    const w = el.clientWidth,
      h = el.clientHeight;
    if (!w || !h) return;
    if (last && now - last > 85) pixelBudget = Math.max(135000, pixelBudget * 0.57);
    const density = Math.min(devicePixelRatio || 1, 1.5, Math.sqrt(pixelBudget / (w * h)));
    const width = Math.round(w * density),
      height = Math.round(h * density);
    if (el.width !== width || el.height !== height) {
      el.width = width;
      el.height = height;
    }
    if (last) clock += Math.min(180, now - last) / 1000;
    draw(clock);
    last = now;
    frame = requestAnimationFrame(paint);
  }
  function sync() {
    stop();
    el.hidden = failed || reduced.matches;
    if (!el.hidden && visible && !document.hidden && !article?.hasAttribute("data-still"))
      frame = requestAnimationFrame(paint);
  }
  const io = new IntersectionObserver((entries) => {
    visible = entries[entries.length - 1].isIntersecting;
    parent.toggleAttribute("data-visible", visible);
    sync();
  });
  io.observe(parent);
  const observer = new MutationObserver(sync);
  if (article) observer.observe(article, { attributeFilter: ["data-still"] });
  const lost = () => {
    failed = true;
    sync();
  };
  el.addEventListener("webglcontextlost", lost);
  reduced.addEventListener("change", sync);
  document.addEventListener("visibilitychange", sync);
  return () => {
    stop();
    observer.disconnect();
    io.disconnect();
    el.removeEventListener("webglcontextlost", lost);
    reduced.removeEventListener("change", sync);
    document.removeEventListener("visibilitychange", sync);
    if (draw) el.getContext("webgl")?.getExtension("WEBGL_lose_context")?.loseContext();
  };
}

export function SceneArt({ id, shot }: { id: ConsumerModelId; shot: Shot }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (shot === 0 && ref.current) return startFilm(ref.current, id);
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
    const article = host.closest("article");
    const paused = () => article?.hasAttribute("data-still");
    function schedule() {
      if (visible && !document.hidden && !raf && (!paused() || !last))
        raf = requestAnimationFrame(paint);
    }
    const paint = (now: number) => {
      raf = 0;
      if (!visible || document.hidden || (paused() && last)) return;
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
        t += min(60, now - last) / 1000;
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
      if (!still) schedule();
    };
    const point = (e: PointerEvent) => {
      const box = host.getBoundingClientRect();
      dx = (e.clientX - box.left) / box.width - 0.5;
      dy = (e.clientY - box.top) / box.height - 0.5;
    };
    const reset = () => {
      dx = dy = 0;
    };
    // Release the drawing surface on exit. Tablet WebKit shares a small canvas budget across stories.
    const release = () => {
      visible = false;
      last = 0;
      cancelAnimationFrame(raf);
      raf = 0;
      el.width = el.height = 1;
    };
    const view = new IntersectionObserver((entries) => {
      visible = entries[entries.length - 1].isIntersecting;
      el.parentElement?.toggleAttribute("data-visible", visible);
      if (!visible) return release();
      schedule();
    });
    const motion = new MutationObserver(schedule);
    if (article) motion.observe(article, { attributeFilter: ["data-still"] });
    view.observe(el);
    const size = new ResizeObserver(schedule);
    size.observe(el);
    media.addEventListener("change", schedule);
    document.addEventListener("visibilitychange", schedule);
    host.addEventListener("pointermove", point);
    host.addEventListener("pointerleave", reset);
    return () => {
      motion.disconnect();
      view.disconnect();
      size.disconnect();
      release();
      host.removeEventListener("pointermove", point);
      host.removeEventListener("pointerleave", reset);
      document.removeEventListener("visibilitychange", schedule);
      media.removeEventListener("change", schedule);
    };
  }, [id, shot]);
  return (
    <div className="cinema-plate" aria-hidden="true">
      <img
        src={shot === 0 ? posters[id] : shots[id][shot]}
        alt=""
        loading={shot ? "lazy" : "eager"}
        decoding="async"
      />
      {shot !== 0 && (
        <span
          className="film-cut"
          style={{ backgroundImage: 'url("' + shots[id][shot === 1 ? 2 : 1] + '")' }}
        />
      )}
      <canvas className="film-art" ref={ref} />
    </div>
  );
}
