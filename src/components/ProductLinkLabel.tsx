import { useEffect, useState } from "react";
import { productPageUrl } from "@/lib/link-preview.mjs";

type Product = { url: string; title: string; thumbnail: string };
const loading = new Map<string, Promise<Product | null>>();

function resolveProduct(url: string) {
  const prior = loading.get(url);
  if (prior) return prior;
  const result = (async (): Promise<Product | null> => {
    try {
      const response = await fetch("/api/link-preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return null;
      const value: unknown = await response.json();
      if (!value || typeof value !== "object") return null;
      const { url: returned, title, thumbnail } = value as Record<string, unknown>;
      if (
        returned !== url ||
        typeof thumbnail !== "string" ||
        thumbnail.length > 524320 ||
        !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/u.test(thumbnail)
      )
        return null;
      return { url, title: typeof title === "string" ? title.slice(0, 120) : "", thumbnail };
    } catch {
      return null;
    }
  })();
  loading.set(url, result);
  void result.finally(() => loading.delete(url));
  return result;
}

// Keep the existing link or source-inspector button as the only tap target.
export function ProductLinkLabel({ href, children }: { href: string; children: string }) {
  const url = productPageUrl(href);
  const [product, setProduct] = useState<Product | null>(null);
  useEffect(() => {
    if (!url) return;
    let active = true;
    const timer = setTimeout(
      () =>
        void resolveProduct(url).then((item) => {
          if (active) setProduct(item);
        }),
      250,
    );
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [url]);
  if (!url || product?.url !== url) return <>{children}</>;
  const host = new URL(url).hostname.replace(/^www\./u, "");
  return (
    <span className="kova-product-link">
      <img src={product.thumbnail} alt="" width={52} height={52} onError={() => setProduct(null)} />
      <span>
        <span className="kova-product-label">
          {children === href && product.title ? product.title : children}
        </span>
        <small>{host}</small>
      </span>
    </span>
  );
}
