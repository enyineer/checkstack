---
"@checkstack/voice-frontend": minor
"@checkstack/voice-common": minor
---

Call-flow editor: connections are easy to read. They run at right angles around the cards (never through one), every connection has its own lane, and loops and repeats ("Press 9 to repeat", "Other key asks again") go around the outside, dashed. Each card has one input at the top left, apart from the output rows, and hovering or clicking a connection highlights it and its two ends. **Tidy up** (replaces "Auto layout", with **Undo tidy up**) arranges the cards left to right in layers, with the children of a card in the order of its outputs and room for the lanes; new flows start tidy. `autoLayout` in voice-common now takes optional measured card `heights`, and `NODE_CARD_WIDTH` and related layout constants are exported. The edge router is a pure module (`edge-routing.ts`) that can move to a shared package.
