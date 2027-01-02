const artwork = {
  models: [0, 0],
  research: [1, 0],
  create: [0, 1],
  work: [1, 1],
  voice: [0, 2],
  workspace: [1, 2],
  connections: [0, 3],
  api: [1, 3],
} as const;

// Each subject displays a distinct original watercolor from the local artwork atlas.
// The paintings are decorative, not product screenshots or generated-output claims.
export function OverviewArtwork({ subject }: { subject: keyof typeof artwork }) {
  const [column, row] = artwork[subject];
  return (
    <div className="overview-artwork" data-artwork={subject} aria-hidden="true">
      <img
        src="/images/overview/editorial-watercolors.avif"
        alt=""
        width={1536}
        height={1024}
        decoding="async"
        style={{ top: `-${row * 100}%`, transform: `translateX(-${25 + column * 50}%)` }}
      />
    </div>
  );
}
