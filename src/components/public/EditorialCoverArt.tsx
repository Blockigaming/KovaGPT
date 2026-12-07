import { useId } from "react";

// Original vector compositions, layered over the existing editorial palette.
// Each article keeps a stable composition across the archive and reader.
const FORMS = [
  [
    "M-80 330C54 138 152 12 331 49S560 229 714 92L710 212C555 346 413 141 276 160S98 350-80 466Z",
    "M-40 438C112 303 202 253 369 285S571 349 690 224L690 450H-40Z",
    "M108-45C228 80 348 96 466 22L638-48H108Z",
  ],
  [
    "M-78 81C64-20 182-12 302 118S500 333 721 137L720 265C494 456 347 270 247 193S49 92-78 209Z",
    "M-40 313C90 219 177 213 290 325S550 468 670 352L670 463H-40Z",
    "M390-30C473 78 576 90 666 40V-30Z",
  ],
  [
    "M-76 149C107-75 480-82 598 142S387 480 180 380 15 194 126 104C284-14 506 61 505 207S259 376 199 244 356 120 397 197C409 225 377 249 348 234C432 319 581 143 403 69S65 195 176 348-85 372-76 149Z",
    "M326-70C490 8 625 119 674 286L636 427C511 329 556 121 326-70Z",
    "M-43 373C84 296 184 333 265 461H-43Z",
  ],
  [
    "M-44 109L280-43 486 84 333 266 68 218-44 338Z",
    "M68 218L333 266 486 84 699 204 542 446 244 470Z",
    "M-35 350L207 219 369 430H-35Z",
  ],
  [
    "M-55 47L221-46 398 124 238 284-55 222Z",
    "M238 284L398 124 653 18 709 296 469 473Z",
    "M-55 295L238 284 469 473H-55Z",
  ],
  [
    "M-54 145C113-23 243-55 373 58C478 151 445 269 695 308L695 446C449 425 353 258 290 171S85 108-54 288Z",
    "M40-55C161 51 229 89 316 71S468-9 519-55Z",
    "M-55 352C90 287 143 311 238 438H-55Z",
  ],
  [
    "M-65 259C31 44 164-70 361-22S651 175 691 408L557 457C538 218 420 67 270 92S53 279-65 438Z",
    "M-25 416C116 216 186 165 299 177S499 293 514 451H390C367 344 298 252 229 264S100 350 77 441Z",
    "M518-57C602 21 651 99 694 187V-57Z",
  ],
  [
    "M-63 93C56 197 153 214 274 112S494-9 703 67L703 199C503 101 416 119 302 222S75 326-63 222Z",
    "M-60 353C79 210 176 272 296 323S528 392 697 240L697 420H-60Z",
    "M120-50C255 52 337 36 462-50Z",
  ],
];

export function EditorialCoverArt({ articleId }: { articleId: number }) {
  const id = useId();
  const pattern = (articleId - 1) % FORMS.length;
  const angle = ((articleId * 17) % 51) - 25;
  const shift = ((articleId * 29) % 53) - 26;
  const paths = FORMS[pattern];
  const glass = id + "-glass";
  const shade = id + "-shade";
  const glow = id + "-glow";
  const transform = `translate(${320 + shift} 210) rotate(${angle}) scale(1.2) translate(-320 -210)`;
  return (
    <svg
      className="editorial-cover-art"
      data-cover-art={articleId}
      data-cover-pattern={pattern}
      viewBox="0 0 640 420"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={glass} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="white" stopOpacity="0.58" />
          <stop offset="0.43" stopColor="white" stopOpacity="0.12" />
          <stop offset="1" stopColor="#251b4e" stopOpacity="0.22" />
        </linearGradient>
        <linearGradient id={shade} x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="#242044" stopOpacity="0.23" />
          <stop offset="0.56" stopColor="white" stopOpacity="0.09" />
          <stop offset="1" stopColor="white" stopOpacity="0.48" />
        </linearGradient>
        <radialGradient id={glow}>
          <stop stopColor="white" stopOpacity="0.38" />
          <stop offset="1" stopColor="white" stopOpacity="0" />
        </radialGradient>
      </defs>
      <g transform={transform}>
        <ellipse cx="154" cy="105" rx="208" ry="134" fill={`url(#${glow})`} />
        {paths.map((path, index) => (
          <path
            key={path}
            d={path}
            fill={`url(#${index === 1 ? shade : glass})`}
            stroke="white"
            strokeOpacity={index === 0 ? 0.42 : 0.25}
            strokeWidth="1.4"
          />
        ))}
        <g fill="none" stroke="white" strokeOpacity="0.2" strokeWidth="1">
          {[1, 2, 3, 4, 5].map((line) => (
            <path key={line} d={paths[0]} transform={`translate(${line * 5} ${line * 8})`} />
          ))}
        </g>
        <ellipse
          cx={470 + shift}
          cy="125"
          rx="113"
          ry="54"
          transform="rotate(-32 470 125)"
          fill={`url(#${glow})`}
          opacity="0.58"
        />
      </g>
    </svg>
  );
}
