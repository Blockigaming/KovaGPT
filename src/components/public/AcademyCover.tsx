import { EditorialCoverArt } from "./EditorialCoverArt";
import "./academy-articles.css";

// Match the approved What's new art direction using the same original vector
// compositions and layered gradient palette. Slugs keep each cover stable
// across the landing, the reader, and any future reordering of the guides.
const PALETTES = [
  "radial-gradient(ellipse at 9% 5%, #f1f9ea 0%, transparent 64%), radial-gradient(ellipse at 76% 94%, #e3f5c1 0%, transparent 68%), linear-gradient(170deg, #d2f7fa 0%, #b4b5f0 100%)",
  "radial-gradient(ellipse at 20% 95%, #f8d39b 0%, transparent 64%), radial-gradient(ellipse at 90% 12%, #9897da 0%, transparent 66%), linear-gradient(160deg, #b3b9eb, #efbed3 58%, #f5b38b)",
  "radial-gradient(ellipse at 14% 6%, #d7e5fb 0%, transparent 64%), radial-gradient(ellipse at 84% 98%, #709cdb 0%, transparent 68%), linear-gradient(155deg, #c8ecfa 0%, #83c8f0 100%)",
  "radial-gradient(ellipse at 2% 10%, #d7f5ca 0%, transparent 64%), radial-gradient(ellipse at 92% 92%, #4bcf8e 0%, transparent 68%), linear-gradient(210deg, #8de6c5 0%, #3bc2d9 100%)",
  "radial-gradient(ellipse at 14% 83%, #d5dff7 0%, transparent 64%), radial-gradient(ellipse at 97% 8%, #f4ccaf 0%, transparent 68%), linear-gradient(110deg, #e7bde5 0%, #ada7f7 100%)",
  "radial-gradient(ellipse at 12% 12%, #f3cef8 0%, transparent 64%), radial-gradient(ellipse at 96% 95%, #515acb 0%, transparent 68%), linear-gradient(290deg, #c3baf5 0%, #8272ed 100%)",
  "radial-gradient(ellipse at 6% 70%, #f7edc6 0%, transparent 64%), radial-gradient(ellipse at 91% 6%, #d3c0ef 0%, transparent 68%), linear-gradient(225deg, #f7db92 0%, #f6ab93 100%)",
  "radial-gradient(ellipse at 10% 10%, #cae6fb 0%, transparent 64%), radial-gradient(ellipse at 92% 98%, #8f80dc 0%, transparent 68%), linear-gradient(260deg, #8ac4e6 0%, #6699e8 100%)",
  "radial-gradient(ellipse at 1% 55%, #fbf6e9 0%, transparent 64%), radial-gradient(ellipse at 66% 101%, #d4a7cb 0%, transparent 68%), linear-gradient(260deg, #f9ecd8 0%, #f0b4a1 100%)",
  "radial-gradient(ellipse at -4% 43%, #b4dfc5 0%, transparent 64%), radial-gradient(ellipse at 104% 24%, #499e9d 0%, transparent 68%), linear-gradient(125deg, #d5e8c1 0%, #7ebd9b 100%)",
  "radial-gradient(ellipse at 4% 66%, #ebd6f1 0%, transparent 64%), radial-gradient(ellipse at 89% 5%, #697bcf 0%, transparent 68%), linear-gradient(125deg, #c9c6ed 0%, #949be3 100%)",
  "radial-gradient(ellipse at 11% 95%, #f5ead5 0%, transparent 64%), radial-gradient(ellipse at 122% 37%, #b897b9 0%, transparent 68%), linear-gradient(125deg, #eddcb6 0%, #e1b976 100%)",
  "radial-gradient(ellipse at 4% 92%, #c0e3e4 0%, transparent 64%), radial-gradient(ellipse at 65% 16%, #527e9c 0%, transparent 68%), linear-gradient(155deg, #b3dbe4 0%, #5d9fbd 100%)",
  "radial-gradient(ellipse at -16% 93%, #f3e8ee 0%, transparent 64%), radial-gradient(ellipse at 62% 113%, #be9bd7 0%, transparent 68%), linear-gradient(170deg, #f6d9dc 0%, #e8aacd 100%)",
];

export function AcademyCover({ slug }: { slug: string }) {
  let seed = 0;
  for (const character of slug) seed = (Math.imul(seed, 31) + character.charCodeAt(0)) >>> 0;
  const articleId = (seed % 100000) + 101;
  return (
    <div
      className="academy-cover"
      data-academy-cover={slug}
      aria-hidden="true"
      style={{ background: PALETTES[seed % PALETTES.length] }}
    >
      <EditorialCoverArt articleId={articleId} flowing />
    </div>
  );
}
