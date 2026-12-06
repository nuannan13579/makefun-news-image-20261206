[![make.fun · news-image-20261206](https://make.fun/badge/news-image-20261206.svg)](https://make.fun/bounty/news-image-20261206?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261206)
[![rank](https://make.fun/badge/news-image-20261206/nuannan13579/makefun-news-image-20261206/rank.svg)](https://make.fun/bounty/news-image-20261206/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261206)
[![reward](https://make.fun/badge/news-image-20261206/nuannan13579/makefun-news-image-20261206/reward.svg)](https://make.fun/bounty/news-image-20261206?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261206)

# make.fun news-image-20261206 — Sunday, 6 December 2026

One image summing up the world's news of Sunday 6 December 2026:
five tankers ablaze in the Strait of Hormuz, a U.S. F-16 down in the
strait with its pilot rescued, the attack on the Reko Diq mine in
Pakistan (8 hostages killed), the first U.S. military execution since
1961 at Fort Hood, missiles intercepted over Riyadh as Saudi-led
strikes hit Sana'a, and a highway tunnel fire in eastern China that
killed 26 people. Every story was verified against wire reports before
drawing.

## Files

- `main.ts` — Node 22 entrypoint (standard library only): draws the
  1024×1024 poster entirely in code — a hand-written 5×7 bitmap font,
  filled-shape scenes, and a from-scratch PNG encoder — and writes it
  to the output directory. No network, no external assets, no font
  files; both runs write byte-identical output.

## Local check

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
mkdir -p out2 && MAKEFUN_OUTPUT_DIR=out2 node main.ts
sha256sum out/entry.png out2/entry.png
```
