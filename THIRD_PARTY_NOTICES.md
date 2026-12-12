# Third-party notices

## OpenAI Apps SDK UI

The interface reference work uses design tokens and adapts SVG icon geometry from
[OpenAI Apps SDK UI](https://github.com/openai/apps-sdk-ui), pinned to commit
`0f00143c7a639906f1621fe58e1b6be7b5bea46d`.

Upstream source locations include `src/styles/variables-primitive.css`,
`src/styles/variables-semantic.css`, `src/styles/variables-components.css`,
component styles under `src/components`, and SVG components under
`src/components/Icon/svg`. Adapting these assets does not imply affiliation with
or endorsement by OpenAI. Product-specific captures and implementation choices
are documented separately in `DESIGN.md`.

The upstream license follows verbatim:

> Copyright 2025 OpenAI
>
> Permission is hereby granted, free of charge, to any person obtaining a copy of
> this software and associated documentation files (the “Software”), to deal in
> the Software without restriction, including without limitation the rights to
> use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of
> the Software, and to permit persons to whom the Software is furnished to do so,
> subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## Response map land outlines

The offline response map reprojects Natural Earth 1:110m land geometry from
[world-atlas 2.0.2](https://github.com/topojson/world-atlas/tree/v2.0.2)
into a bundled SVG. Natural Earth geographic data is public domain.

## Sign in with Apple artwork

`public/brand/apple-sign-in-logo-black.svg` uses Apple's supplied
`Logo - SIWA - Left-aligned - Black - Medium.svg`, downloaded on December 11, 2026
from [Apple Design Resources](https://developer.apple.com/design/resources/):
[Logo-Sign-in-with-Apple.dmg](https://devimages-cdn.apple.com/design/resources/download/Logo-Sign-in-with-Apple.dmg).
The artwork, colors, view box, and intrinsic padding are preserved; repository
formatting may normalize XML whitespace.

The downloaded archive's SHA-256 is
`99fba5c8a294a86653294b3766d7ce21dde47cc75a77367659c45ea168699af6`.
The Apple logo is used only to identify the Sign in with Apple option, following
Apple's [Sign in with Apple design guidelines](https://developer.apple.com/design/human-interface-guidelines/sign-in-with-apple).
Apple retains rights in its artwork and trademarks; their use does not imply
affiliation with or endorsement of KovaGPT.
