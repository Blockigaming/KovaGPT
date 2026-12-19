import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { GalleryBlock, ResponsePicture } from "@/lib/interactive-ui.mjs";

export function Picture({
  image,
  className = "max-h-80 w-full rounded-lg object-contain",
}: {
  image: ResponsePicture;
  className?: string;
}) {
  const [failedSource, setFailedSource] = useState<string>();
  return failedSource === image.src ? (
    <span className="block text-sm text-muted-foreground">{image.alt} · Image unavailable</span>
  ) : (
    <img
      className={className}
      src={image.src}
      alt={image.alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailedSource(image.src)}
    />
  );
}

function Comparison({ images }: { images: ResponsePicture[] }) {
  const [split, setSplit] = useState(50);
  return (
    <>
      <div className="relative aspect-[4/3] max-h-[420px] overflow-hidden rounded-lg">
        <Picture image={images[1]} className="absolute inset-0 size-full object-cover" />
        <div className="absolute inset-0" style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}>
          <Picture image={images[0]} className="absolute inset-0 size-full object-cover" />
        </div>
        <span
          aria-hidden="true"
          className="pointer-events-none absolute inset-y-0 w-0.5 bg-white shadow-sm"
          style={{ left: `${split}%` }}
        />
      </div>
      <label className="grid min-h-11 gap-1 text-sm">
        Image comparison
        <input
          type="range"
          className="min-h-8 w-full accent-current"
          min={0}
          max={100}
          value={split}
          aria-valuetext={`${split}% ${images[0].alt}, ${100 - split}% ${images[1].alt}`}
          onChange={(event) => setSplit(Number(event.currentTarget.value))}
        />
      </label>
    </>
  );
}

export function ResponseGallery({ block }: { block: GalleryBlock }) {
  const id = useId();
  const [index, setIndex] = useState(0);
  const carousel = block.mode === "carousel";
  const pictures = carousel ? [block.images[index]] : block.images;
  return (
    <section className="my-4 grid min-w-0 gap-3" aria-labelledby={id}>
      <h3 id={id} className="font-semibold">
        {block.title}
      </h3>
      {block.mode === "comparison" ? (
        <Comparison images={block.images} />
      ) : (
        <div className={carousel ? "min-w-0" : "grid min-w-0 grid-cols-2 gap-3"}>
          {pictures.map((image, position) => (
            <figure key={`${position}:${image.src}`} className="min-w-0">
              <Picture image={image} />
              {image.caption && (
                <figcaption className="text-sm text-muted-foreground">{image.caption}</figcaption>
              )}
            </figure>
          ))}
        </div>
      )}
      {carousel && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Button
            type="button"
            variant="ghost"
            disabled={index === 0}
            onClick={() => setIndex(index - 1)}
          >
            Previous image
          </Button>
          <span role="status" className="text-sm">
            {index + 1} of {block.images.length}
          </span>
          <Button
            type="button"
            variant="ghost"
            disabled={index + 1 >= block.images.length}
            onClick={() => setIndex(index + 1)}
          >
            Next image
          </Button>
        </div>
      )}
    </section>
  );
}
