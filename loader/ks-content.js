/* KS-OS loader: CONTENT
   All words on the loader live here. Edit freely.

   How to style a line:
     {word}       amber (status, results)
     *words*      near white (emphasis)
     ~words~      dim green (secondary)
     .....        a run of dots between spaces becomes dim leader dots
     [bots|dots]  types the first word, holds, then settles into the second. Use once.
     $pct         replaced by the live loading percentage
   Styles cannot be nested: close one before opening the next, e.g. *READY*~ 2018~
   Everything else is mint green.
   The last line of each log only appears once the site has fully loaded. */
window.KS = window.KS || {};
KS.CONTENT = {
  version: "8.0",

  desktop: [
    "*KUSHAGRA SWAMI / AI PRODUCT DESIGN HEAD*",
    "> mount pop_by_razorpay ..... {fin-tech}",
    "> load nift_faculty ......... {teaching AI design}",
    "> compile influx ............ {co-founder}",
    "> mount coindcx ............. {web3}",
    "> mount coinswitch .......... {web3}",
    "> mount medcords ............ {health-tech}",
    "> mount jaipur_rugs ......... {brand}",
    "> spawn ai_design_pod ....... {6/6 online}",
    "> link claude figma n8n nano_banana flora ... {OK}",
    "> memory check .............. 8 YEARS {OK}",
    "> connecting [bots|dots] ........... {OK}",
    "*READY. KS-OS 8.32*~   2018 to 2026~"
  ],

  /* phone log. Same as desktop for now; shorten lines here if they feel small on phones */
  phone: [
    "*KUSHAGRA SWAMI / AI PRODUCT DESIGN HEAD*",
    "> mount pop_by_razorpay ..... {fin-tech}",
    "> load nift_faculty ......... {teaching AI design}",
    "> compile influx ............ {co-founder}",
    "> mount coindcx ............. {web3}",
    "> mount coinswitch .......... {web3}",
    "> mount medcords ............ {health-tech}",
    "> mount jaipur_rugs ......... {brand}",
    "> spawn ai_design_pod ....... {6/6 online}",
    "> link claude figma n8n nano_banana flora ... {OK}",
    "> memory check .............. 8 YEARS {OK}",
    "> connecting [bots|dots] ........... {OK}",
    "*READY. KS-OS 8.32*~   2018 to 2026~"
  ],

  /* standby screen: shown on page open while the site loads. ENTER powers the screen on */
  standby: [
    "~KUSHAGRA SWAMI~",
    "~AI PRODUCT DESIGN HEAD~",
    "> press [ *ENTER* ] to power on"
  ],

  /* the bar turns into this prompt at the end. ENTER here powers the screen off into the site */
  enter: "> press [ *ENTER* ] to open portfolio",
  slow: "> slow connection. still loading {$pct%}",
  error: "> something did not load. {[ retry ]}",
  /* short versions for phones, used when the screen is under 600 px wide */
  phoneSlow: "> slow network {$pct%}",
  phoneError: "> load failed {[ retry ]}",

  a11y: {
    loading: "Loading Kushagra Swami's portfolio, $pct percent",
    standby: "Kushagra Swami's portfolio. Press Enter to power on.",
    ready: "Loaded. Press Enter to open the portfolio.",
    error: "Something did not load. Use the retry button.",
    enterButton: "Power on Kushagra Swami's portfolio",
    openButton: "Open Kushagra Swami's portfolio",
    retryButton: "Retry loading",
    soundOn: "sound on",
    soundOff: "sound off"
  }
};
