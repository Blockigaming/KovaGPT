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

// Academy uses an additional pair of softly folded ribbons. The archive's
// approved art is unchanged unless the caller opts in to this treatment.
const FLOW_FORMS = [
  [
    "M-85 288C82 340 148 118 300 99S510 257 723 54L723 110C513 309 411 147 303 152S110 402-85 335Z",
    "M-70 370C84 439 166 264 270 248S450 308 710 180L710 207C453 345 371 275 274 281S91 463-70 398Z",
  ],
  [
    "M-70 40C124 191 168 28 300 78S433 345 717 232L717 290C451 413 357 191 281 139S104 230-70 95Z",
    "M-80 107C108 282 169 151 255 185S393 378 718 318L718 343C399 409 348 240 253 209S95 305-80 132Z",
  ],
  [
    "M-74 333C43 149 157 55 324 66S512 240 428 291C360 332 301 282 328 240C344 215 376 214 398 233C363 177 294 220 290 271C286 358 417 380 478 313C598 179 475-8 319 6S57 82-74 254Z",
    "M-65 421C86 270 151 235 221 255S331 399 510 350S633 233 713 226L713 251C643 262 631 335 515 380S303 402 218 285 66 340-65 447Z",
  ],
  [
    "M-85 252C55 41 210 140 317 238S519 351 717 88L717 147C524 408 406 355 293 285S93 111-85 316Z",
    "M-75 192C44 35 177 57 303 154S493 301 718 20L718 44C493 327 406 260 290 177S57 57-75 220Z",
  ],
];

type EditorialCoverArtProps = { articleId: number; flowing?: boolean };

export function EditorialCoverArt({ articleId, flowing = false }: EditorialCoverArtProps) {
  const id = useId();
  const pattern = (articleId - 1) % FORMS.length;
  const angle = ((articleId * 17) % 51) - 25;
  const shift = ((articleId * 29) % 53) - 26;
  const paths = FORMS[pattern];
  const glass = id + "-glass";
  const shade = id + "-shade";
  const glow = id + "-glow";
  const silk = id + "-silk";
  const flowPaths = FLOW_FORMS[(articleId + Math.floor(articleId / 8)) % FLOW_FORMS.length];
  const transform = `translate(${320 + shift} 210) rotate(${angle}) scale(1.2) translate(-320 -210)`;
  return (
    <svg
      className="editorial-cover-art"
      data-cover-art={articleId}
      data-cover-pattern={pattern}
      data-cover-flow={flowing ? "true" : undefined}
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
        {flowing ? (
          <linearGradient id={silk} x1="0.08" y1="0" x2="0.92" y2="1">
            <stop stopColor="white" stopOpacity="0.62" />
            <stop offset="0.36" stopColor="white" stopOpacity="0.19" />
            <stop offset="0.72" stopColor="#30244d" stopOpacity="0.17" />
            <stop offset="1" stopColor="white" stopOpacity="0.48" />
          </linearGradient>
        ) : null}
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
        {flowing ? (
          <g opacity="0.86">
            <path
              d={flowPaths[1]}
              fill={`url(#${shade})`}
              stroke="white"
              strokeOpacity="0.3"
              strokeWidth="1"
            />
            <path
              d={flowPaths[0]}
              fill={`url(#${silk})`}
              stroke="white"
              strokeOpacity="0.52"
              strokeWidth="1.5"
            />
          </g>
        ) : null}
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
