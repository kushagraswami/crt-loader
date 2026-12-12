/* KS-OS loader: SOUND
   Every sound is generated in code (Web Audio). No audio files, nothing downloaded.
   Browsers only allow sound after the visitor clicks, taps or presses a key, so
   KS.Sound.unlock() is called from the first gesture. Before that, play() does nothing. */
window.KS = window.KS || {};
(function () {
  var ac = null, master = null, humNodes = null, noiseBuf = null, muted = false;
  try { muted = localStorage.getItem("ks-sound") === "off"; } catch (e) {}

  function cfg() { return KS.THEME.sound; }
  function ev(name) { return cfg().events[name] || { variant: "off", volume: 0 }; }

  function noise() {
    if (noiseBuf) return noiseBuf;
    noiseBuf = ac.createBuffer(1, ac.sampleRate * 0.5, ac.sampleRate);
    var d = noiseBuf.getChannelData(0);
    for (var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noiseBuf;
  }

  /* small building blocks */
  function env(g, t, a, peak, dec) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
  }
  function tone(type, f0, f1, t, a, dec, vol, out) {
    var o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + a + dec);
    env(g, t, a, vol, dec); o.connect(g); g.connect(out || master);
    o.start(t); o.stop(t + a + dec + 0.05);
  }
  function burst(filterType, freq, q, t, dur, vol, freqEnd) {
    var s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
    s.buffer = noise(); f.type = filterType; f.frequency.setValueAtTime(freq, t); f.Q.value = q || 1;
    if (freqEnd) f.frequency.exponentialRampToValueAtTime(freqEnd, t + dur);
    env(g, t, 0.001, vol, dur); s.connect(f); f.connect(g); g.connect(master);
    s.start(t, Math.random() * 0.3); s.stop(t + dur + 0.05);
  }

  /* VARIANTS: each event has a few flavours, chosen in the theme or the tweak panel */
  var V = {
    tick: {
      soft: function (t, v) { burst("bandpass", 2400 + Math.random() * 900, 2.5, t, 0.012, v * 0.5); },
      relay: function (t, v) { burst("highpass", 4200, 0.8, t, 0.006, v * 0.45); tone("sine", 160, 90, t, 0.001, 0.02, v * 0.25); },
      teletype: function (t, v) { tone("square", 1700 + Math.random() * 200, 0, t, 0.001, 0.008, v * 0.08); },
      off: null
    },
    status: {
      blip: function (t, v) { tone("sine", 1320, 0, t, 0.003, 0.045, v * 0.22); },
      double: function (t, v) { tone("sine", 1180, 0, t, 0.003, 0.03, v * 0.2); tone("sine", 1570, 0, t + 0.05, 0.003, 0.035, v * 0.2); },
      off: null
    },
    ready: {
      chime: function (t, v) { tone("sine", 880, 0, t, 0.005, 0.5, v * 0.25); tone("sine", 1320, 0, t + 0.07, 0.005, 0.6, v * 0.2); },
      beep: function (t, v) { tone("square", 1000, 0, t, 0.002, 0.12, v * 0.07); },
      off: null
    },
    enter: {
      key: function (t, v) { burst("bandpass", 1800, 1.2, t, 0.03, v * 0.6); tone("sine", 140, 60, t, 0.002, 0.07, v * 0.6); },
      "switch": function (t, v) { burst("highpass", 3000, 0.7, t, 0.012, v * 0.7); burst("highpass", 2400, 0.7, t + 0.045, 0.01, v * 0.4); },
      off: null
    },
    powerOff: {
      thunk: function (t, v) {
        tone("sine", 180, 32, t, 0.004, 0.42, v * 0.75);
        burst("lowpass", 900, 0.7, t, 0.22, v * 0.35, 120);
        tone("sine", 9000, 2500, t, 0.002, 0.3, v * 0.035);
      },
      collapse: function (t, v) {
        tone("sine", 7800, 300, t, 0.002, 0.34, v * 0.07);
        tone("triangle", 220, 40, t + 0.12, 0.003, 0.4, v * 0.6);
        burst("bandpass", 2600, 1, t, 0.18, v * 0.2, 500);
      },
      zap: function (t, v) { burst("bandpass", 5000, 1.4, t, 0.3, v * 0.55, 300); tone("sawtooth", 90, 40, t, 0.002, 0.25, v * 0.12); },
      /* big CRT degauss: a wobbling low "bwoom" that rings out */
      degauss: function (t, v) {
        var g = ac.createGain(), lfo = ac.createOscillator(), depth = ac.createGain();
        lfo.frequency.setValueAtTime(14, t); lfo.frequency.exponentialRampToValueAtTime(4, t + 0.9);
        depth.gain.value = 0.5; lfo.connect(depth); depth.connect(g.gain);
        env(g, t, 0.01, v * 0.55, 0.95); g.connect(master);
        [55, 110, 165].forEach(function (f, i) { var o = ac.createOscillator(); o.frequency.setValueAtTime(f, t); o.frequency.exponentialRampToValueAtTime(f * 0.8, t + 1); var og = ac.createGain(); og.gain.value = [1, 0.45, 0.2][i]; o.connect(og); og.connect(g); o.start(t); o.stop(t + 1.1); });
        lfo.start(t); lfo.stop(t + 1.1);
        burst("lowpass", 400, 0.7, t, 0.12, v * 0.3);
      },
      /* glass tube pop: sharp crack, then a falling squeal */
      tubePop: function (t, v) { burst("highpass", 1400, 0.6, t, 0.025, v * 0.9); tone("sine", 2600, 500, t + 0.01, 0.002, 0.11, v * 0.22); tone("sine", 90, 45, t, 0.002, 0.12, v * 0.45); },
      /* power relay clicks off, then the high whine dies away */
      relayWhine: function (t, v) {
        burst("highpass", 3200, 0.8, t, 0.007, v * 0.8); burst("highpass", 2600, 0.8, t + 0.035, 0.006, v * 0.45);
        tone("sine", 15200, 13800, t + 0.02, 0.003, 0.75, v * 0.05); burst("lowpass", 1200, 0.5, t + 0.02, 0.4, v * 0.08, 200);
      },
      /* static crackle fading out, like the picture breaking up */
      "static": function (t, v) {
        burst("bandpass", 3500, 0.5, t, 0.5, v * 0.4, 900);
        for (var i = 0; i < 9; i++) burst("highpass", 2000 + Math.random() * 3000, 1, t + Math.random() * 0.45, 0.006, v * (0.3 + Math.random() * 0.4));
      },
      /* flyback transformer whine sliding down, soft and electric */
      flyback: function (t, v) { tone("sine", 11500, 3200, t, 0.004, 0.75, v * 0.08); tone("triangle", 7200, 1800, t + 0.03, 0.004, 0.7, v * 0.06); tone("sine", 120, 50, t, 0.003, 0.25, v * 0.3); },
      /* the mains hum winds down like a motor */
      spinDown: function (t, v) {
        var g = ac.createGain(); env(g, t, 0.02, v * 0.5, 0.95); g.connect(master);
        [[50, 1], [100, 0.5], [150, 0.25]].forEach(function (p) { var o = ac.createOscillator(), og = ac.createGain(); o.type = "sawtooth"; o.frequency.setValueAtTime(p[0], t); o.frequency.exponentialRampToValueAtTime(p[0] * 0.25, t + 1); og.gain.value = p[1] * 0.35; o.connect(og); og.connect(g); o.start(t); o.stop(t + 1.05); });
      },
      /* retro console: falling square-wave notes */
      eightBit: function (t, v) { [988, 784, 659, 523, 392, 262].forEach(function (f, i) { tone("square", f, 0, t + i * 0.045, 0.002, 0.05, v * 0.07); }); },
      /* deep cinematic boom. Felt more than heard; quiet on phone speakers */
      boom: function (t, v) { tone("sine", 75, 26, t, 0.006, 0.9, v * 0.9); burst("lowpass", 260, 0.7, t, 0.35, v * 0.4, 60); },
      /* just a clean switch click */
      click: function (t, v) { burst("highpass", 3600, 0.8, t, 0.006, v * 0.8); },
      off: null
    },
    error: {
      buzz: function (t, v) { tone("sawtooth", 110, 0, t, 0.004, 0.26, v * 0.14); tone("sawtooth", 116, 0, t, 0.004, 0.26, v * 0.1); },
      off: null
    },
    powerOn: {
      /* the big CRT "bwoom" as the tube warms up */
      degauss: function (t, v) { V.powerOff.degauss(t, v); },
      /* high whine rising as the picture opens, with a soft thump */
      warmUp: function (t, v) { tone("sine", 3200, 15200, t, 0.01, 0.5, v * 0.05); tone("sine", 60, 120, t, 0.004, 0.3, v * 0.5); burst("lowpass", 600, 0.7, t, 0.1, v * 0.25); },
      /* relay clicks on, then a static crackle as the screen lights */
      relayOn: function (t, v) { burst("highpass", 3200, 0.8, t, 0.007, v * 0.8); burst("bandpass", 3000, 0.6, t + 0.08, 0.25, v * 0.25, 6000); tone("sine", 80, 140, t + 0.06, 0.004, 0.2, v * 0.35); },
      /* retro console: rising square-wave notes */
      eightBitUp: function (t, v) { [262, 392, 523, 659, 784, 988].forEach(function (f, i) { tone("square", f, 0, t + i * 0.045, 0.002, 0.05, v * 0.07); }); },
      click: function (t, v) { V.powerOff.click(t, v); },
      off: null
    },
    hum: { mains50: true, "mains50+whine": true, off: null }
  };

  function volFor(name) { return muted ? 0 : (ev(name).volume || 0) * cfg().master; }

  KS.Sound = {
    variants: function (name) { return Object.keys(V[name] || {}); },
    isUnlocked: function () { return !!ac && ac.state === "running"; },
    isMuted: function () { return muted; },
    /* Call from inside a click, tap or key press. Returns a promise that resolves once sound
       can actually play (resuming can take a moment, especially on iPhones). */
    unlock: function () {
      try {
        if (!ac) {
          var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return Promise.resolve();
          ac = new AC(); master = ac.createGain(); master.gain.value = 1; master.connect(ac.destination);
        }
        // older iPhones only unlock when something is played inside the gesture: play one silent sample
        var b = ac.createBuffer(1, 1, 22050), src = ac.createBufferSource(); src.buffer = b; src.connect(ac.destination); src.start(0);
        if (ac.state !== "running") { var r = ac.resume(); return r && r.then ? r.catch(function () {}) : Promise.resolve(); }
      } catch (e) {}
      return Promise.resolve();
    },
    setMuted: function (m) {
      muted = !!m;
      try { localStorage.setItem("ks-sound", muted ? "off" : "on"); } catch (e) {}
      if (humNodes) humNodes.g.gain.setTargetAtTime(muted ? 0.0001 : humLevel(), ac.currentTime, 0.05);
      if (KS.Music) KS.Music.setMuted(muted);
    },
    play: function (name) {
      if (!ac || ac.state !== "running" || muted) return;
      var fn = (V[name] || {})[ev(name).variant];
      if (typeof fn !== "function") return;
      try { fn(ac.currentTime + 0.005, volFor(name)); } catch (e) {}
    },
    /* force: play even before the loader is active, used by the tweak panel test buttons */
    test: function (name) { this.unlock(); var self = this; setTimeout(function () { name === "hum" ? self.humPulse() : self.play(name); }, 30); },
    startHum: function () {
      if (!ac || ac.state !== "running" || humNodes) return;
      var variant = ev("hum").variant; if (!V.hum[variant]) return;
      var g = ac.createGain(); g.gain.value = 0.0001; g.connect(master);
      var oscs = [[50, 1], [100, 0.5], [150, 0.22]].map(function (p) {
        var o = ac.createOscillator(), og = ac.createGain(); o.frequency.value = p[0]; og.gain.value = p[1];
        o.connect(og); og.connect(g); o.start(); return o;
      });
      if (variant === "mains50+whine") {
        var w = ac.createOscillator(), wg = ac.createGain(); w.frequency.value = 15600; wg.gain.value = 0.05;
        w.connect(wg); wg.connect(g); w.start(); oscs.push(w);
      }
      humNodes = { g: g, oscs: oscs };
      g.gain.setTargetAtTime(muted ? 0.0001 : humLevel(), ac.currentTime, 0.25);
    },
    stopHum: function (ms) {
      if (!humNodes) return;
      var h = humNodes, t = ac.currentTime; humNodes = null;
      h.g.gain.cancelScheduledValues(t); h.g.gain.setTargetAtTime(0.0001, t, (ms || 300) / 4000);
      h.oscs.forEach(function (o) { try { o.stop(t + (ms || 300) / 1000 + 0.2); } catch (e) {} });
    },
    suspend: function () { try { if (ac && ac.state === "running") ac.suspend(); } catch (e) {} },
    resume: function () { try { if (ac && ac.state === "suspended") ac.resume(); } catch (e) {} },
    refreshHum: function () { if (humNodes) { this.stopHum(80); var s = this; setTimeout(function () { s.startHum(); }, 120); } },
    humPulse: function () { this.startHum(); var s = this; setTimeout(function () { if (!KS.Loader || !KS.Loader.isActive()) s.stopHum(400); }, 1500); }
  };
  /* MUSIC: one song file (THEME.music.src), streamed by the browser, started by the first ENTER.
     Uses a plain audio element so it also works when index.html is opened straight from a folder.
     Note: iPhones ignore volume changes on audio elements, so there the song plays at full volume
     and fades become instant; mute still works everywhere. */
  var song = null, fadeTimer = 0;
  function mcfg() { return KS.THEME.music || {}; }
  function fadeTo(target, ms, then) {
    clearInterval(fadeTimer);
    if (!song) return;
    var from = song.volume, t0 = Date.now(), dur = Math.max(1, ms || 0);
    fadeTimer = setInterval(function () {
      var k = Math.min(1, (Date.now() - t0) / dur);
      try { song.volume = Math.max(0, Math.min(1, from + (target - from) * k)); } catch (e) {}
      if (k >= 1) { clearInterval(fadeTimer); if (then) then(); }
    }, 30);
  }
  KS.Music = {
    /* start downloading early (called when the standby screen shows) */
    prepare: function () {
      var m = mcfg();
      if (!m.src || song) return;
      try {
        song = new Audio(); song.preload = "auto"; song.src = m.src; song.loop = !!m.loop;
        song.setAttribute("playsinline", ""); song.muted = muted; song.volume = 0;
        song.addEventListener("error", function () { song = null; }); // a missing file simply means no music
      } catch (e) { song = null; }
    },
    /* must be called inside the click, tap or key press, which is what lets the browser play it */
    play: function () {
      var m = mcfg(); if (!m.src) return;
      this.prepare(); if (!song) return;
      try { song.currentTime = m.startAt || 0; } catch (e) {}
      song.volume = 0; song.muted = muted;
      var p = song.play(); if (p && p.catch) p.catch(function () {});
      fadeTo(Math.max(0, Math.min(1, (m.volume == null ? 0.7 : m.volume) * cfg().master)), m.fadeInMs || 0);
    },
    fadeOut: function (ms) { if (!song) return; var s = song; fadeTo(0, ms, function () { try { s.pause(); } catch (e) {} }); },
    stop: function () { clearInterval(fadeTimer); if (song) { try { song.pause(); } catch (e) {} } },
    setVolume: function () { if (song && !song.paused) fadeTo(Math.max(0, Math.min(1, (mcfg().volume || 0) * cfg().master)), 150); },
    setMuted: function (m) { if (song) song.muted = !!m; },
    isPlaying: function () { return !!song && !song.paused; },
    reset: function () { this.stop(); song = null; }
  };

  function humLevel() { return Math.max(0.0001, (ev("hum").volume || 0) * cfg().master * 0.06); }
})();
