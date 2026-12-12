/* KS-OS loader: THEME
   Every colour, size, timing and sound setting lives here. Change a value, save, reload.
   Values marked "ref" are taken from the ThreeUI CRT terminal reference. */
window.KS = window.KS || {};
KS.THEME = {
  /* Text inks. fill = letter colour, glow = halo colour, glowAlpha = halo strength */
  ink: {
    p: { fill: "#8df0b4", glow: "#1cec84", glowAlpha: 0.96 }, // primary mint (ref)
    d: { fill: "#4f9a76", glow: "#1cec84", glowAlpha: 0.4 }, // dim green: leaders, secondary (ref)
    a: { fill: "#ffba5e", glow: "#ff9634", glowAlpha: 0.7 }, // amber: status words (ref)
    h: { fill: "#eafff3", glow: "#78ffbe", glowAlpha: 0.95 }  // near white: emphasis (ref)
  },
  cursor: "#bdf8d2",            // block cursor (ref)
  screenBg: "#03100a",          // text layer background (ref)
  pageBg: "#020805",            // behind the curved glass, edges of the room
  glowBlur: 0.45,               // text halo size, as a share of font size (ref)

  font: {
    family: 'ui-monospace, "SF Mono", "JetBrains Mono", Menlo, Consolas, monospace',
    weight: 600,
    scale: 1                    // 1 = auto size from screen. 1.1 = 10% bigger
  },

  layout: {
    gridRows: 19,               // type is sized as if the screen held this many rows (ref)
    blockHeight: 0.74,          // share of screen height the row grid uses (ref)
    widthFill: 0.88,            // max share of screen width a line may use (ref)
    phoneWidthFill: 0.94,       // phones get a little more width so long lines stay readable
    align: "block",             // "block": lines share one left edge, block centred. "lines": every line centred
    verticalCenter: true,       // centre the log vertically
    topPct: 0.135,              // used only when verticalCenter is false (ref)
    offsetXPct: 0,              // nudge the block left (-) or right (+), share of width
    phoneBreakpoint: 600        // below this width (CSS px) the phone log is used
  },

  /* CRT glass. These feed the ThreeUI shader directly (terminal variant values) */
  crt: {
    curveX: 0.115, curveY: 0.165,
    scanDensity: 0.44, scanDepth: 0.3,
    triadCss: 3.2, grille: 0.34,
    chroma: 1, bar: 0.045, flicker: 0.028,
    grain: 0.052, vignette: 0.58,
    gain: 1.34, halo: 0.1,
    sheen: [0.55, 1, 0.78],
    room: [0.012, 0.03, 0.022],
    motion: 1.25, speed: 1
  },

  bar: { cellsDesktop: 24, cellsPhone: 14 },

  timing: {
    charsPerSecond: 260,        // typing speed. Reference types about one line per 70 ms
    cursorBlinkMs: 420,         // half cycle (ref). 420 ms = 1.2 blinks per second
    settleHoldMs: 250,          // "bots" holds before the b settles into d
    settleFlashMs: 90,          // the changed letter dims for this long while settling
    fastForwardMaxMs: 800,      // if loading ran past the boot time, waiting lines finish within this
    minBootMs: 6000,            // from the first ENTER to the end of the log: the career plays for about this long
    launchLeadMs: 1200,         // the last log line lands this long before minBootMs, then the ENTER prompt types in
    powerOn: { lineMs: 140, openMs: 260 }, // CRT turn-on: dot to line, then line opens into the picture
    slowAfterMs: 6000,          // no progress for this long shows the slow line
    barToEnterCps: 420,         // speed the bar erases itself before the ENTER prompt types in
    repaintMs: 42,              // text layer refresh while typing (ref)
    /* Final ENTER press to dot gone always takes totalMs. The step values below are proportions
       (press 40 + squash 170 + shrink 170 + dot 220 + dot fade 300), stretched to fit totalMs.
       At 1200: squash starts 53 ms, dot lands 507 ms, site fully visible about 930 ms, dot gone 1200 ms. */
    exit: { totalMs: 1200, pressMs: 40, squashMs: 170, shrinkMs: 170, dotHoldMs: 220, bgFadeMs: 320, dotFadeMs: 300, reducedFadeMs: 200 }
  },

  dot: { size: 7, color: "#eafff3", glow: "#78ffbe" },

  /* Music: starts on the ENTER chosen in startOn. The file is NOT part of the loader size budget; it streams.
     The current song is a commercial track: fine for private design work, needs a licence before launch. */
  music: {
    src: "media/jump.mp3",      // path to the song. Set to "" for no music
    startOn: "final",           // "final": starts with the final ENTER, as the site opens. "first": starts at power-on
    volume: 0.7,                // 0 to 1
    startAt: 0,                 // seconds into the song to start from
    fadeInMs: 600,
    fadeOutMs: 1200,            // used when the song stops at the final ENTER
    loop: false,
    continueIntoSite: true      // true: keeps playing in the site, sound button stays. false: fades out with the power-off
  },

  sound: {
    master: 1,
    events: {
      hum:      { variant: "mains50+whine", volume: 0.52 },
      tick:     { variant: "soft",    volume: 0.3, every: 2 },
      status:   { variant: "blip",    volume: 0.25 },
      ready:    { variant: "chime",   volume: 0.45 },  // final ENTER prompt appears
      enter:    { variant: "key",     volume: 0.7 },   // either ENTER press
      powerOn:  { variant: "warmUp",  volume: 0.6 },
      powerOff: { variant: "flyback", volume: 0.5 },
      error:    { variant: "buzz",    volume: 0.4 }
    }
  }
};
