import { useId } from "react";

const artwork = {
  hero: { colors: ["#e9d4cc", "#b5cdd7", "#566b91"], paths: ["M-60 330Q160 30 460 150T960 80L960 540H-60Z", "M-80 470Q200 150 510 280T960 200L960 540H-80Z", "M-90 570Q300 300 550 385T980 300V600Z"] },
  models: { colors: ["#dddce9", "#a9bdcd", "#5f7199"], paths: ["M-50 170C180 -80 360 350 580 90S960 60 980 200V600H-50Z", "M-40 410C190 100 340 490 590 230S960 100 980 360V600H-40Z", "M-80 540C200 320 410 590 650 360S1000 400 1000 600Z"] },
  research: { colors: ["#e0e4c5", "#96b8ac", "#486a70"], paths: ["M-40 460L180 100Q200 65 230 120L425 350 630 25 930 440V600H-40Z", "M-30 500L300 235 480 440 700 175 950 470V600H-30Z", "M-50 540Q240 360 440 500T970 405V600Z"] },
  create: { colors: ["#f0ddd2", "#e2a5a8", "#8a759b"], paths: ["M120 540C20 310 120 65 430 100S850 20 900 220 680 490 480 370 290 580 120 540Z", "M-40 300Q180 100 385 300T960 260V600H-40Z", "M-50 510Q290 280 560 490T980 400V600Z"] },
  work: { colors: ["#ddd6c8", "#c5b3a1", "#6d8591"], paths: ["M-30 450L120 190 390 85 710 165 960 25V600H-30Z", "M-40 500L230 300 510 180 760 290 990 170V600H-40Z", "M-30 580L240 480 550 340 780 420 980 310V600H-30Z"] },
  voice: { colors: ["#ead8e1", "#b5acd6", "#767f9f"], paths: ["M-30 250C150 40 250 460 430 250S720 40 960 250V600H-30Z", "M-30 360C170 150 300 540 480 340S780 120 960 330V600H-30Z", "M-30 470C170 330 310 590 500 470S810 280 960 440V600H-30Z"] },
  workspace: { colors: ["#dbe7dc", "#a9c9bf", "#68868d"], paths: ["M-20 500L230 120 510 40 770 200 960 30V600H-20Z", "M-30 520L250 270 510 220 780 360 980 180V600H-30Z", "M-40 600L300 440 570 350 810 450 980 380V600Z"] },
  connections: { colors: ["#e8dfc9", "#c5c7a8", "#6c9992"], paths: ["M-40 440C80 75 280 20 450 250S760 520 950 80V600H-40Z", "M-40 510C180 240 260 120 470 350S780 570 960 220V600H-40Z", "M-40 600Q220 300 480 470T960 370V600Z"] },
  api: { colors: ["#d5dce8", "#a1abc7", "#526783"], paths: ["M-20 480L120 300 120 150 350 150 350 20 600 20 600 220 960 220V600H-20Z", "M-20 530L220 420 220 270 460 270 460 110 720 110 720 340 960 340V600H-20Z", "M-20 600L340 490 340 390 610 390 610 260 960 260V600Z"] },
} as const;

// Original, purely decorative editorial illustrations; never product-output claims.
export function OverviewArtwork({ subject }: { subject: keyof typeof artwork }) {
  const id = useId();
  const { colors, paths } = artwork[subject];
  return (
    <svg className="overview-artwork" viewBox="0 0 900 540" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id + "-ground"} x2="1" y2="1">
          <stop stopColor={colors[0]} />
          <stop offset="1" stopColor={colors[1]} />
        </linearGradient>
        <linearGradient id={id + "-form"} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor={colors[0]} />
          <stop offset="0.55" stopColor={colors[1]} />
          <stop offset="1" stopColor={colors[2]} />
        </linearGradient>
        <filter id={id + "-grain"}>
          <feTurbulence type="fractalNoise" baseFrequency="0.66" numOctaves="3" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
      </defs>
      <rect width="900" height="540" fill={"url(#" + id + "-ground)"} />
      {paths.map((path, index) => (
        <path key={path} d={path} fill={index === 2 ? colors[2] : "url(#" + id + "-form)"} opacity={index === 0 ? 0.76 : 0.88} />
      ))}
      <rect width="900" height="540" filter={"url(#" + id + "-grain)"} opacity="0.13" style={{ mixBlendMode: "soft-light" }} />
    </svg>
  );
}
