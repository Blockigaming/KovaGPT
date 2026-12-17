# Public typography review

All previously approved and new public pages must use readable native font spacing in desktop (1440), tablet (820), and phone (390) layouts, in light and dark themes. Inspect actual screenshots for tight or overlapping letters, word separation, broken wrapping, clipped lines, and font fallback. Keep the existing Kova DM Sans identity and approved content, and avoid arbitrary global tracking changes.

Homepage evidence waits explicitly for the lazy-loaded guest landing heading and the disappearance of the startup surface before measuring text or capturing screenshots.

The typography CI scope covers all 31 distinct routes representing Pages 001–032 (Pages 012 and 013 share Pricing). It captures full-page browser screenshots and records computed font family, weight, size, letter/word spacing, kerning, line height, font-face loading, and heading overflow. Every state recorded by the existing per-page inventory now also includes typography data. Add each subsequent page's canonical route to the typography scope before presenting it for approval. Continue to capture every interactive state in the corresponding page review.

The shared editorial heading style uses modest tracking (-0.015em) and normal kerning instead of the previous -0.035em. This affects pages using that shared style. Review fresh screenshots for any resulting line-wrap or layout changes; do not silently carry forward affected visual evidence. The automatic report identifies tight heading tracking or possible overflow as inspection candidates. A passing test is not a substitute for visual inspection or manual design approval, and it does not approve independently tracked destinations.

No merge or production deployment is authorized by this audit.
