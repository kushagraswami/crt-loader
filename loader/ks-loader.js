/* KS-OS loader: ENGINE
   Flow: STANDBY (press ENTER to power on, site loads in the background)
         -> BOOT (career log types with sound, at least timing.minBootMs, follows real loading)
         -> READY (bar turns into "press ENTER to open") -> ENTER -> CRT power-off into the site.
   Why the press comes first: browsers block all sound until the visitor clicks, taps or presses
   a key. Pressing ENTER at the start is what lets the boot play with sound.

   Public API (window.KS.Loader):
     start(options)      show the loader. options: { auto, keepDot, onRetry }
     setProgress(0..1)   CONNECTION POINT: call this from the real site loader as files arrive
     done()              same as setProgress(1)
     error()             show "something did not load" with a retry button
     powerOn()           same as the visitor pressing ENTER on the standby screen
     enter()             same as the visitor pressing ENTER on the final prompt
   Events on window:
     ksloader:poweron    visitor pressed ENTER, boot started
     ksloader:ready      site loaded and boot finished; the final ENTER prompt is showing
     ksloader:enter      visitor pressed the final ENTER; power-off starts
     ksloader:retry      visitor pressed retry. Restart the failed loading, then call setProgress again
     ksloader:finished   the power-off dot has landed. detail: { x, y, keepDot }  (x, y in CSS px)
     ksloader:done       loader fully removed */
window.KS = window.KS || {};
(function () {
  var TH = function () { return KS.THEME; }, CT = function () { return KS.CONTENT; };

  var root, crt, glCanvas, renderer, srEl, enterBtn, retryBtn, muteBtn, beam, dotEl, backdrop;
  var opts = {}, state = "idle", progress = 0, loaded = false, startAt = 0, bootAt = 0, lastProgressAt = 0, lastSrStep = -1;
  var rows = [], cols = 1, logCols = 1, mode = "desktop", pendingError = false;
  var reducedQuery = window.matchMedia ? matchMedia("(prefers-reduced-motion: reduce)") : null, reducedOverride = null;
  var raf = 0, lastNow = 0, lastPaint = 0, dirty = true, budget = 0, holdUntil = 0, ffRate = 0, tickCount = 0;
  var barPhase = "bar", eraseCount = 0, launchTyped = 0, launchDoneAt = 0, hover = false, savedOverflow = null, timers = [];
  var L = { font: 14, charW: 8, rowH: 20, left: 0, top: 0, blockW: 0 }, rects = {};

  function reduced() { return reducedOverride !== null ? reducedOverride : !!(reducedQuery && reducedQuery.matches); }
  function now() { return performance.now(); }
  function later(fn, ms) { var id = setTimeout(fn, ms); timers.push(id); return id; }
  function emit(name, detail) { try { window.dispatchEvent(new CustomEvent(name, { detail: detail || {} })); } catch (e) {} }
  function pct() { return Math.round(progress * 100); }
  function rgba(hex, a) {
    var n = parseInt(hex.replace("#", ""), 16);
    return "rgba(" + (n >> 16 & 255) + "," + (n >> 8 & 255) + "," + (n & 255) + "," + a + ")";
  }
  function ignored(e) { return !!(e.target && e.target.closest && e.target.closest("[data-ks-ignore]")); }

  /* ---------- text markup -> segments ---------- */
  function pushPlain(segs, text, c) {
    if (!text) return;
    if (c !== "p") { segs.push({ t: text, c: c }); return; }
    var re = /(^|\s)(\.+)(?=\s|$)/g, last = 0, m;
    while ((m = re.exec(text))) {
      var s = m.index + m[1].length;
      if (s > last) segs.push({ t: text.slice(last, s), c: "p" });
      segs.push({ t: new Array(m[2].length + 1).join("·"), c: "d" });
      last = s + m[2].length;
    }
    if (last < text.length) segs.push({ t: text.slice(last), c: "p" });
  }
  function parse(line) {
    line = String(line).replace(/\$pct/g, String(pct()));
    var re = /\{([^}]*)\}|\*([^*]*)\*|~([^~]*)~|\[([^\]|]+)\|([^\]]+)\]/g, segs = [], last = 0, m;
    while ((m = re.exec(line))) {
      pushPlain(segs, line.slice(last, m.index), "p");
      if (m[1] !== undefined) segs.push({ t: m[1], c: "a" });
      else if (m[2] !== undefined) segs.push({ t: m[2], c: "h" });
      else if (m[3] !== undefined) segs.push({ t: m[3], c: "d" });
      else segs.push({ t: m[4], to: m[5], c: "p", settle: true, settleAt: 0 });
      last = re.lastIndex;
    }
    pushPlain(segs, line.slice(last), "p");
    return segs;
  }
  function segLen(segs) { var n = 0; for (var i = 0; i < segs.length; i++) n += segs[i].t.length; return n; }
  function launchText() { return CT().enter || CT().launch || "> press [ *ENTER* ]"; }
  function standbyLines() { var s = CT().standby; return Array.isArray(s) ? s : [s || "> press [ *ENTER* ] to power on"]; }

  /* ---------- rows ---------- */
  function barCells() { return mode === "phone" ? TH().bar.cellsPhone : TH().bar.cellsDesktop; }
  function barLen() { return barCells() + 7; } // "[" cells "]" " " "100%"

  /* when each log line may start, in ms after ENTER: spread over the minimum boot time */
  function powerOnMs() { var p = TH().timing.powerOn || {}; return reduced() ? 0 : 20 + (p.lineMs || 0) + (p.openMs || 0); }
  function schedule(i, n) {
    var tm = TH().timing, open = powerOnMs();
    var span = Math.max(0, (tm.minBootMs || 0) - (tm.launchLeadMs || 0) - open);
    return n > 1 ? open + span * i / (n - 1) : open;
  }

  function build(keepProgress) {
    var lay = TH().layout;
    mode = (root ? root.clientWidth : innerWidth) < lay.phoneBreakpoint ? "phone" : "desktop";
    var src = CT()[mode], n = src.length, old = rows;
    rows = src.map(function (line, i) {
      var segs = parse(line);
      return { kind: "log", segs: segs, len: segLen(segs), typed: 0, at: schedule(i, n),
        threshold: n === 1 ? 0 : (i === n - 1 ? 1 : (i / (n - 1)) * 0.9) };
    });
    rows.push({ kind: "status", segs: [], len: 0, typed: 0, text: "" });
    rows.push({ kind: "bar" });
    if (keepProgress && old.length) {
      var oldLogs = old.filter(function (r) { return r.kind === "log"; }), allDone = oldLogs.every(function (r) { return r.typed >= r.len; });
      var doneCount = oldLogs.filter(function (r) { return r.typed >= r.len; }).length;
      rows.forEach(function (r, i) {
        if (r.kind !== "log") return;
        if (allDone || i < doneCount) { r.typed = r.len; r.segs.forEach(function (s) { if (s.settle) s.settleAt = 1; }); }
      });
      var st = old[old.length - 2]; if (st && st.text) setStatus(st.text, true);
    }
    var vis = [barLen(), segLen(parse(launchText()))];
    rows.forEach(function (r) { if (r.kind === "log") vis.push(r.len); });
    logCols = Math.max.apply(null, vis);
    var all = [logCols, segLen(parse(statusText("slow"))) + 2, segLen(parse(statusText("error")))];
    standbyLines().forEach(function (l) { all.push(segLen(parse(l)) + 2); });
    cols = Math.max.apply(null, all);
    layout();
  }

  /* phones use the short slow and error lines when they exist */
  function statusText(kind) {
    var c = CT(), phoneK = kind === "slow" ? "phoneSlow" : "phoneError";
    return mode === "phone" && c[phoneK] ? c[phoneK] : c[kind === "slow" ? "slow" : "error"];
  }
  function setStatus(kind, full) {
    var r = rows[rows.length - 2];
    if (!kind) { r.text = ""; r.segs = []; r.len = 0; r.typed = 0; dirty = true; return; }
    r.segs = parse(statusText(kind));
    r.len = segLen(r.segs);
    if (r.text !== kind) r.typed = (full || reduced()) ? r.len : 0;
    else r.typed = r.len;
    r.text = kind; dirty = true;
  }

  /* ---------- layout ---------- */
  function fontStr() { var f = TH().font; return f.weight + " " + L.font.toFixed(2) + "px " + f.family; }
  function layout() {
    if (!renderer) return;
    var W = renderer.text.width, H = renderer.text.height, th = TH(), lay = th.layout, ctx = renderer.ctx;
    var grid = Math.max(lay.gridRows, rows.length);
    L.rowH = H * lay.blockHeight / grid;
    var fill = mode === "phone" && lay.phoneWidthFill ? lay.phoneWidthFill : lay.widthFill;
    L.font = Math.max(5, Math.min(L.rowH * 0.8, W * fill / (Math.max(cols, 1) * 0.62))) * th.font.scale;
    ctx.font = fontStr();
    L.charW = ctx.measureText("M").width || L.font * 0.6;
    L.blockW = logCols * L.charW;
    L.left = Math.floor((W - L.blockW) / 2 + W * lay.offsetXPct);
    var margin = W * (1 - fill) / 2, fullW = cols * L.charW;
    if (L.left + fullW > W - margin) L.left = Math.floor(Math.max(margin, W - margin - fullW));
    L.top = lay.verticalCenter ? Math.floor((H - rows.length * L.rowH) / 2) : H * lay.topPct;
    dirty = true;
  }

  /* ---------- painting (same two-pass glow method as ThreeUI) ---------- */
  function ink(ctx, c, glow) {
    var k = TH().ink[c] || TH().ink.p;
    ctx.fillStyle = k.fill;
    ctx.shadowColor = glow ? rgba(k.glow, k.glowAlpha) : "transparent";
    ctx.shadowBlur = glow ? L.font * TH().glowBlur : 0;
  }
  function drawStr(ctx, s, c, x, y) {
    if (!s) return;
    ink(ctx, c, true); ctx.fillText(s, x, y);
    ink(ctx, c, false); ctx.fillText(s, x, y);
  }
  function box(ctx, x, y, w, color, glowColor, alpha) {
    ctx.globalAlpha = alpha == null ? 1 : alpha;
    ctx.fillStyle = color; ctx.shadowColor = glowColor || "transparent"; ctx.shadowBlur = glowColor ? L.font * 0.42 : 0;
    ctx.fillRect(x, y + L.font * 0.06, w, L.font * 0.96);
    ctx.shadowBlur = 0; ctx.fillRect(x, y + L.font * 0.06, w, L.font * 0.96);
    ctx.globalAlpha = 1;
  }
  /* draws a row's segments up to "limit" characters, returns end x */
  function drawSegs(ctx, segs, limit, x, y, t, ctaRow) {
    var used = 0;
    for (var i = 0; i < segs.length && used < limit; i++) {
      var s = segs[i], txt = s.t, c = s.c;
      if (s.settle && s.settleAt && t >= s.settleAt) {
        txt = s.to;
        if (t - s.settleAt < TH().timing.settleFlashMs) { // the changed letters dim for a moment
          var out = "", keep = "";
          for (var j = 0; j < txt.length; j++) { if (txt[j] !== s.t[j]) { out += txt[j]; keep += " "; } else { out += " "; keep += txt[j]; } }
          var vis = Math.min(txt.length, limit - used);
          drawStr(ctx, keep.slice(0, vis), c, x, y); drawStr(ctx, out.slice(0, vis), "d", x, y);
          x += L.charW * vis; used += s.t.length; continue;
        }
      }
      var n = Math.min(txt.length, limit - used), part = txt.slice(0, n);
      if (ctaRow && c === "h" && hover && (state === "standby" || state === "ready")) { // terminal-style inverse highlight on hover or focus
        box(ctx, x - L.charW * 0.2, y, L.charW * (n + 0.4), TH().ink.h.fill, rgba(TH().ink.h.glow, 0.9));
        ctx.fillStyle = TH().screenBg; ctx.shadowBlur = 0; ctx.fillText(part, x, y);
      } else drawStr(ctx, part, c, x, y);
      if (c === "a" && /retry/.test(part)) rects.retry = { x: x, y: y, w: L.charW * n };
      x += L.charW * n; used += s.t.length;
    }
    return x;
  }
  function drawBar(ctx, x, y, maxChars) {
    var cells = barCells(), p = pct(), filled = Math.round(progress * cells), k = TH().ink, i = 0, drawn = 0;
    if (drawn++ < maxChars) drawStr(ctx, "[", "p", x, y);
    x += L.charW;
    for (i = 0; i < cells && drawn < maxChars; i++, drawn++) {
      if (i < filled) box(ctx, x + L.charW * 0.12, y, L.charW * 0.76, k.p.fill, rgba(k.p.glow, k.p.glowAlpha * 0.5));
      else box(ctx, x + L.charW * 0.12, y, L.charW * 0.76, k.d.fill, null, 0.2);
      x += L.charW;
    }
    if (drawn++ < maxChars) drawStr(ctx, "]", "p", x, y);
    x += L.charW * 2; drawn++;
    var label = ("   " + p).slice(-3) + "%";
    var rem = Math.max(0, maxChars - drawn);
    drawStr(ctx, label.slice(0, rem), "a", x, y);
    return x + L.charW * Math.min(rem, 4);
  }

  /* where a row starts. align "block": every line starts at the same left edge, block centred.
     align "lines": each line is centred on its own. */
  function rowLen(row) {
    if (row.kind === "bar") return barPhase === "launch" ? segLen(parse(launchText())) : barLen();
    if (row.kind === "status" && !row.len) return logCols;
    return row.len;
  }
  function rowX(row) {
    if (TH().layout.align !== "lines") return L.left;
    return Math.floor(L.left + (L.blockW - rowLen(row) * L.charW) / 2);
  }

  function clear(ctx) {
    var W = renderer.text.width, H = renderer.text.height;
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
    ctx.fillStyle = TH().screenBg; ctx.fillRect(0, 0, W, H);
    ctx.textAlign = "left"; ctx.textBaseline = "top"; ctx.font = fontStr();
  }
  function cursorAt(ctx, t, x, y) {
    var th = TH(), on = reduced() || Math.floor((t - startAt) / th.timing.cursorBlinkMs) % 2 === 0;
    if (on && state !== "exiting") box(ctx, x, y, Math.max(L.charW * 0.92, 4), th.cursor, rgba(th.ink.p.glow, th.ink.p.glowAlpha));
  }

  /* STANDBY: only the power-on prompt, centred */
  function paintStandby(t) {
    var ctx = renderer.ctx, lines = standbyLines().map(parse), W = renderer.text.width, H = renderer.text.height;
    clear(ctx); rects = {};
    var y = Math.floor((H - lines.length * L.rowH) / 2), endX = 0, endY = y;
    var widest = Math.max.apply(null, lines.map(segLen)), left = Math.floor((W - widest * L.charW) / 2);
    lines.forEach(function (segs) {
      var isCta = segs.some(function (s) { return s.c === "h"; });
      var x = TH().layout.align === "lines" ? Math.floor((W - segLen(segs) * L.charW) / 2) : left;
      var end = drawSegs(ctx, segs, 1e9, x, y, t, isCta);
      if (isCta) rects.ctaRow = { x: x, y: y, w: L.charW * segLen(segs) };
      endX = end; endY = y; y += L.rowH;
    });
    cursorAt(ctx, t, endX + L.charW, endY);
    renderer.upload();
    placeButtons();
  }

  function paint(t) {
    if (state === "standby") return paintStandby(t);
    var ctx = renderer.ctx;
    clear(ctx); rects = {};
    var y = L.top, x, curX = L.left, curY = L.top;
    for (var r = 0; r < rows.length; r++) {
      var row = rows[r];
      x = rowX(row);
      if (row.kind === "log" || row.kind === "status") {
        if (row.typed > 0) {
          x = drawSegs(ctx, row.segs, row.typed, x, y, t, false);
          if (row.kind === "log" || state === "error" || row.typed < row.len) { curX = x; curY = y; }
        }
      } else if (row.kind === "bar") {
        if (barPhase === "launch") {
          var segs = parse(launchText());
          x = drawSegs(ctx, segs, launchTyped, x, y, t, true);
          if (state === "ready") rects.ctaRow = { x: rowX(row), y: y, w: L.charW * segLen(segs) };
          curX = x + (launchTyped >= segLen(segs) ? L.charW : 0); curY = y;
        } else {
          var maxC = barPhase === "erasing" ? Math.max(0, barLen() - Math.floor(eraseCount)) : barLen();
          drawBar(ctx, x, y, maxC);
          if (barPhase === "erasing") { curX = rowX(row) + L.charW * maxC; curY = y; }
        }
      }
      y += L.rowH;
    }
    // while waiting for the next line, the cursor sits at the start of that line, like a real terminal
    if (state === "boot" && barPhase === "bar") {
      var lr = -1; for (var i = 0; i < rows.length; i++) if (rows[i].kind === "log" && rows[i].typed > 0) lr = i;
      var nxt = lr + 1;
      if (lr < 0) { curX = rowX(rows[0]); curY = L.top; }
      else if (rows[lr].typed >= rows[lr].len && nxt < rows.length && rows[nxt].kind !== "bar" && !(rows[nxt].kind === "status" && rows[nxt].typed > 0)) { curX = rowX(rows[nxt]); curY = L.top + nxt * L.rowH; }
    }
    cursorAt(ctx, t, curX, curY);
    renderer.upload();
    placeButtons();
  }

  /* ---------- HTML buttons over the painted text ---------- */
  function placeOver(btn, x, y, w) {
    var a = renderer.toScreen(x, y - L.font * 0.1), b = renderer.toScreen(x + w, y + L.font * 1.1);
    var cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2, bw = Math.max(44, b.x - a.x), bh = Math.max(44, b.y - a.y);
    btn.style.left = (cx - bw / 2) + "px"; btn.style.top = (cy - bh / 2) + "px";
    btn.style.width = bw + "px"; btn.style.height = bh + "px";
  }
  function placeButtons() {
    enterBtn.hidden = !((state === "standby" || state === "ready") && rects.ctaRow);
    if (!enterBtn.hidden) {
      placeOver(enterBtn, rects.ctaRow.x, rects.ctaRow.y, rects.ctaRow.w);
      enterBtn.setAttribute("aria-label", state === "ready" ? CT().a11y.openButton : CT().a11y.enterButton);
    }
    retryBtn.hidden = !(state === "error" && rects.retry);
    if (!retryBtn.hidden) placeOver(retryBtn, rects.retry.x, rects.retry.y, rects.retry.w);
  }

  /* ---------- typing ---------- */
  function untyped() { var n = 0; rows.forEach(function (r) { if (r.kind === "log") n += r.len - r.typed; }); return n; }
  function segAt(row, idx) { var n = 0; for (var i = 0; i < row.segs.length; i++) { n += row.segs[i].t.length; if (idx <= n) return { seg: row.segs[i], end: n }; } return null; }
  /* a line may type once the site has loaded enough AND its moment in the 12 s boot has come */
  function eligible(row, t) { return row.threshold <= progress && t - bootAt >= row.at; }

  function type(t, dt) {
    var tm = TH().timing, rm = reduced();
    if (rm) {
      rows.forEach(function (r) {
        if (r.kind === "log" && r.typed < r.len && eligible(r, t)) {
          r.typed = r.len; r.segs.forEach(function (s) { if (s.settle) s.settleAt = t - 1000; }); dirty = true;
        }
      });
    } else {
      var cps = tm.charsPerSecond;
      // only when loading ran past the boot time: finish any waiting lines quickly
      if (loaded && t - bootAt > tm.minBootMs - tm.launchLeadMs) { if (!ffRate) ffRate = Math.max(cps, untyped() / (tm.fastForwardMaxMs / 1000)); cps = ffRate; }
      if (t >= holdUntil) {
        budget = Math.min(budget + cps * dt / 1000, 400);
        while (budget >= 1) {
          var row = null;
          for (var i = 0; i < rows.length; i++) if (rows[i].kind === "log" && rows[i].typed < rows[i].len) { row = rows[i]; break; }
          if (!row || !eligible(row, t)) { budget = 0; break; }
          row.typed++; budget--; dirty = true;
          if (++tickCount % Math.max(1, TH().sound.events.tick.every || 1) === 0) KS.Sound.play("tick");
          var at = segAt(row, row.typed);
          if (at && at.end === row.typed) {
            if (at.seg.c === "a") KS.Sound.play("status");
            if (at.seg.settle && !at.seg.settleAt) { holdUntil = t + tm.settleHoldMs; at.seg.settleAt = holdUntil; budget = 0; break; }
          }
        }
      }
    }
    // status row (slow / error) types too
    var st = rows[rows.length - 2];
    if (st.typed < st.len) { st.typed = Math.min(st.len, st.typed + (rm ? st.len : Math.max(1, tm.charsPerSecond * dt / 1000))); st.typed = Math.ceil(st.typed); dirty = true; }
    // keep repainting while a settle flash is showing
    rows.forEach(function (r) { (r.segs || []).forEach(function (s) { if (s.settle && s.settleAt && t < s.settleAt + tm.settleFlashMs + 60) dirty = true; }); });
  }

  function slowCheck(t) {
    if (state !== "boot" || loaded) return;
    var st = rows[rows.length - 2];
    if (st.text !== "slow" && t - Math.max(lastProgressAt, bootAt) > TH().timing.slowAfterMs) setStatus("slow");
  }

  /* everything loaded and typed: the bar erases into the final ENTER prompt, which waits for the visitor */
  function launchCheck(t, dt) {
    var tm = TH().timing;
    if (state !== "boot" || !loaded || untyped() > 0 || t < holdUntil) return;
    if (rows[rows.length - 2].text === "slow") setStatus(null);
    var len = segLen(parse(launchText()));
    if (barPhase === "bar") { barPhase = reduced() ? "launch" : "erasing"; eraseCount = 0; launchTyped = reduced() ? len : 0; }
    if (barPhase === "erasing") {
      eraseCount += tm.barToEnterCps * dt / 1000; dirty = true;
      if (eraseCount >= barLen()) { barPhase = "launch"; launchTyped = 0; }
      return;
    }
    if (launchTyped < len) { launchTyped = Math.min(len, launchTyped + Math.max(1, tm.charsPerSecond * dt / 1000)); dirty = true; return; }
    if (!launchDoneAt) {
      launchDoneAt = t; state = "ready"; dirty = true;
      srEl.textContent = CT().a11y.ready;
      KS.Sound.play("ready");
      emit("ksloader:ready");
    }
  }

  /* ---------- main loop ---------- */
  function frame(t) {
    raf = 0;
    if (state === "idle" || state === "done") return;
    var dt = lastNow ? Math.min(100, t - lastNow) : 16; lastNow = t;
    if (state === "boot" || state === "ready" || state === "error") type(t, dt);
    slowCheck(t);
    launchCheck(t, dt);
    var blinkPhase = Math.floor((t - startAt) / TH().timing.cursorBlinkMs);
    if (blinkPhase !== frame.bp) { frame.bp = blinkPhase; dirty = true; }
    if (dirty && (t - lastPaint >= TH().timing.repaintMs || state !== "boot")) { paint(t); lastPaint = t; dirty = false; }
    // standby or an error can last minutes: draw at about 30 fps to save battery
    var idle = state === "standby" || state === "ready" || state === "error";
    if (!idle || t - frame.lastDraw >= 32 || !frame.lastDraw) { renderer.render(t, reduced() ? 0 : TH().crt.motion); frame.lastDraw = t; }
    if (state !== "done") raf = requestAnimationFrame(frame);
  }

  /* ---------- power on (the visitor's ENTER) ---------- */
  function powerOn() {
    if (state !== "standby") return;
    var t = now(), p = TH().timing.powerOn || {};
    state = "boot"; bootAt = t; startAt = t; hover = false; dirty = true; enterBtn.hidden = true;
    budget = 0; holdUntil = 0; ffRate = 0; barPhase = "bar"; launchDoneAt = 0;
    build(false);
    // this runs inside the key press or tap, which is what lets the browser start sound and music
    if ((TH().music || {}).startOn === "first") KS.Music.play();
    KS.Sound.unlock().then(function () {
      if (state === "idle" || state === "done") return;
      KS.Sound.play("enter"); KS.Sound.play("powerOn"); KS.Sound.startHum();
    });
    srEl.textContent = CT().a11y.loading.replace("$pct", String(Math.floor(progress * 10) * 10));
    emit("ksloader:poweron");
    if (!reduced()) {
      // classic CRT turn-on: a dot stretches into a line, the line opens into the picture
      crt.style.transition = "none"; crt.style.transform = "scale(0.003, 0.003)"; crt.style.filter = "brightness(3)";
      void crt.offsetWidth;
      later(function () {
        crt.style.transition = "transform " + p.lineMs + "ms cubic-bezier(.2,.6,.3,1)"; crt.style.transform = "scale(1, 0.004)";
      }, 20);
      later(function () {
        crt.style.transition = "transform " + p.openMs + "ms cubic-bezier(.2,.7,.2,1), filter " + (p.openMs + 220) + "ms ease-out";
        crt.style.transform = "scale(1, 1)"; crt.style.filter = "brightness(1)";
      }, 20 + p.lineMs);
      later(function () { crt.style.transition = ""; crt.style.transform = ""; crt.style.filter = ""; }, 20 + p.lineMs + p.openMs + 260);
    }
    if (pendingError) later(function () { pendingError = false; api.error(); }, powerOnMs() + 300);
  }

  /* ---------- final ENTER: power-off into the site ---------- */
  function enter() {
    if (state !== "ready") return;
    KS.Sound.unlock().then(function () { KS.Sound.play("enter"); });
    if ((TH().music || {}).startOn !== "first") KS.Music.play(); // the song starts as the site opens
    emit("ksloader:enter");
    exit();
  }
  /* one handler for both prompts: standby powers on, the final prompt opens the site */
  function press() { if (state === "standby") powerOn(); else if (state === "ready") enter(); }

  function exit() {
    if (state !== "ready") return;
    state = "exiting"; enterBtn.hidden = true; retryBtn.hidden = true;
    // the song can keep playing in the site: then the sound button stays, so visitors can always stop it
    if (KS.Music.isPlaying() && (TH().music || {}).continueIntoSite) { muteBtn.classList.add("ks-mute-float"); document.body.appendChild(muteBtn); }
    else muteBtn.hidden = true;
    var cx = root.clientWidth / 2, cy = root.clientHeight / 2, ex = exitTimes();
    KS.Loader.dot = { x: cx, y: cy };
    if (reduced()) {
      KS.Sound.stopHum(ex.reducedFadeMs);
      if (!(TH().music || {}).continueIntoSite) KS.Music.fadeOut(ex.reducedFadeMs);
      root.style.transition = "opacity " + ex.reducedFadeMs + "ms linear"; root.style.opacity = "0";
      finished(cx, cy);
      later(teardown, ex.reducedFadeMs);
      return;
    }
    // every step is timed from the start of the exit, so small browser delays never add up
    var tSquash = ex.pressMs, tShrink = tSquash + ex.squashMs, tDot = tShrink + ex.shrinkMs;
    var tFade = tDot + ex.dotHoldMs, tEnd = tFade + ex.dotFadeMs;
    later(function () {
      KS.Sound.play("powerOff"); KS.Sound.stopHum(ex.squashMs + ex.shrinkMs);
      if (!(TH().music || {}).continueIntoSite) KS.Music.fadeOut((TH().music || {}).fadeOutMs || ex.squashMs + ex.shrinkMs);
      crt.style.transition = "transform " + ex.squashMs + "ms cubic-bezier(.55,0,1,.45), filter " + ex.squashMs + "ms linear";
      crt.style.transform = "scale(1, 0.004)"; crt.style.filter = "brightness(3)";
      beam.style.transition = "opacity " + ex.squashMs + "ms ease-in"; beam.style.opacity = "1";
    }, tSquash);
    later(function () {
      crt.style.visibility = "hidden";
      var s = TH().dot.size / Math.max(1, root.clientWidth);
      beam.style.transition = "transform " + ex.shrinkMs + "ms cubic-bezier(.6,0,.9,.4)";
      beam.style.transform = "scale(" + s + ", 1.6)";
    }, tShrink);
    later(function () {
      beam.style.opacity = "0"; dotEl.style.opacity = "1";
      backdrop.style.transition = "opacity " + ex.bgFadeMs + "ms ease-out"; backdrop.style.opacity = "0";
      finished(cx, cy);
    }, tDot);
    if (opts.keepDot) { later(teardownKeepDot, tDot + ex.bgFadeMs); return; }
    later(function () { dotEl.style.transition = "opacity " + ex.dotFadeMs + "ms ease-out"; dotEl.style.opacity = "0"; }, tFade);
    later(teardown, tEnd);
  }
  /* The exit steps are stretched or squeezed so the whole power-off takes exactly
     timing.exit.totalMs. The step values only set the proportions between steps. */
  function exitTimes() {
    var e = TH().timing.exit, out = {};
    var raw = (e.pressMs || 0) + e.squashMs + e.shrinkMs + Math.max(e.bgFadeMs, e.dotHoldMs + e.dotFadeMs);
    var k = e.totalMs && raw ? e.totalMs / raw : 1;
    ["pressMs", "squashMs", "shrinkMs", "dotHoldMs", "bgFadeMs", "dotFadeMs"].forEach(function (n) { out[n] = Math.round((e[n] || 0) * k); });
    out.reducedFadeMs = e.reducedFadeMs;
    return out;
  }
  function finished(x, y) {
    restoreScroll();
    root.style.pointerEvents = "none";
    emit("ksloader:finished", { x: x, y: y, keepDot: !!opts.keepDot });
  }
  function teardownKeepDot() { state = "done"; crt.style.display = "none"; emit("ksloader:done", { keptDot: true }); }
  function teardown() {
    state = "done"; cancelAnimationFrame(raf); raf = 0;
    root.classList.add("ks-done");
    if (renderer) renderer.dispose(); renderer = null;
    emit("ksloader:done");
  }

  function restoreScroll() {
    if (savedOverflow === null) return;
    document.documentElement.style.overflow = savedOverflow; savedOverflow = null;
  }

  /* ---------- setup ---------- */
  function cssVars() {
    var th = TH(), s = root.style;
    s.setProperty("--ks-page-bg", th.pageBg); s.setProperty("--ks-ink", th.ink.p.fill);
    s.setProperty("--ks-dim", th.ink.d.fill); s.setProperty("--ks-dim-glow", rgba(th.ink.d.glow, th.ink.d.glowAlpha));
    s.setProperty("--ks-dot", th.dot.color); s.setProperty("--ks-dot-glow", th.dot.glow); s.setProperty("--ks-dot-size", th.dot.size + "px");
  }
  function el(tag, cls, parent) { var e = document.createElement(tag); if (cls) e.className = cls; (parent || root).appendChild(e); return e; }

  function makeDom() {
    root = document.getElementById("ks-loader");
    if (!root) { root = document.createElement("div"); root.id = "ks-loader"; document.body.insertBefore(root, document.body.firstChild); }
    root.className = "ks-loader"; root.innerHTML = ""; root.removeAttribute("style");
    root.setAttribute("aria-label", "KS-OS boot screen");
    backdrop = el("div", "ks-backdrop");
    crt = el("div", "ks-crt");
    glCanvas = el("canvas", "", crt); glCanvas.setAttribute("aria-hidden", "true");
    beam = el("div", "ks-beam"); dotEl = el("div", "ks-dot");
    enterBtn = el("button", "ks-hit ks-enter"); enterBtn.type = "button"; enterBtn.hidden = true;
    enterBtn.setAttribute("aria-label", CT().a11y.enterButton); enterBtn.setAttribute("data-ks-ignore", "");
    retryBtn = el("button", "ks-hit ks-retry"); retryBtn.type = "button"; retryBtn.hidden = true;
    retryBtn.setAttribute("aria-label", CT().a11y.retryButton); retryBtn.setAttribute("data-ks-ignore", "");
    muteBtn = el("button", "ks-mute"); muteBtn.type = "button"; muteBtn.setAttribute("data-ks-ignore", "");
    srEl = el("div", "ks-sr"); srEl.setAttribute("role", "status"); srEl.setAttribute("aria-live", "polite");
    cssVars(); muteLabel();

    enterBtn.addEventListener("click", press);
    enterBtn.addEventListener("pointerenter", function () { hover = true; dirty = true; });
    enterBtn.addEventListener("pointerleave", function () { hover = false; dirty = true; });
    enterBtn.addEventListener("focus", function () { hover = true; dirty = true; });
    enterBtn.addEventListener("blur", function () { hover = false; dirty = true; });
    retryBtn.addEventListener("click", retry);
    muteBtn.addEventListener("click", function () {
      KS.Sound.setMuted(!KS.Sound.isMuted()); muteLabel();
      KS.Sound.unlock().then(function () { if (!KS.Sound.isMuted() && (state === "boot" || state === "ready" || state === "error")) KS.Sound.startHum(); });
    });
    /* On both prompts, a tap or click anywhere works too. iOS only treats touchend (not pointerdown)
       as the gesture that may start sound, so touches are handled there. */
    root.addEventListener("touchend", function (e) {
      if ((state !== "standby" && state !== "ready") || ignored(e)) return;
      if (e.cancelable) e.preventDefault(); // stops the extra click that follows a tap
      press();
    }, { passive: false });
    root.addEventListener("click", function (e) { if (!ignored(e)) press(); });
  }

  function muteLabel() {
    var m = KS.Sound.isMuted();
    muteBtn.textContent = m ? CT().a11y.soundOff : CT().a11y.soundOn;
    muteBtn.setAttribute("aria-pressed", m ? "false" : "true");
  }

  function onKey(e) {
    var tg = e.target, tn = tg && tg.tagName;
    if (tn === "INPUT" || tn === "TEXTAREA" || tn === "SELECT" || (tg && tg.isContentEditable)) return;
    if (tg && tg.closest && tg.closest("[data-ks-ignore]") && tg !== enterBtn) return;
    if (e.key === "Enter" && (state === "standby" || state === "ready")) { e.preventDefault(); press(); }
  }
  function onGesture() {
    if (!isActive()) return;
    KS.Sound.unlock().then(function () { if (state === "boot" || state === "ready" || state === "error") KS.Sound.startHum(); });
  }
  /* stop the hum when the visitor switches tabs or locks the phone, resume when they return */
  function onVisibility() {
    if (document.hidden) KS.Sound.suspend();
    else if (isActive()) KS.Sound.resume();
  }
  function onResize() {
    if (!renderer || !isActive()) return;
    renderer.resize();
    var newMode = root.clientWidth < TH().layout.phoneBreakpoint ? "phone" : "desktop";
    if (newMode !== mode) build(true); else layout();
    dirty = true;
  }
  var ro = null;

  function retry() {
    if (state !== "error") return;
    state = "boot"; setStatus(null); lastProgressAt = now(); retryBtn.hidden = true;
    emit("ksloader:retry");
    if (typeof opts.onRetry === "function") opts.onRetry();
  }

  function isActive() { return state === "standby" || state === "boot" || state === "ready" || state === "error" || state === "exiting"; }

  function autoProgress() {
    // Default connection when nothing else calls setProgress: page parsed = 30%, everything loaded = 100%.
    var creep = setInterval(function () { if (!loaded && progress < 0.85) api.setProgress(progress + 0.02); }, 200);
    timers.push(creep);
    function onLoad() { clearInterval(creep); api.setProgress(1); }
    if (document.readyState === "complete") onLoad();
    else { if (document.readyState !== "loading") api.setProgress(0.3); else document.addEventListener("DOMContentLoaded", function () { api.setProgress(0.3); }); window.addEventListener("load", onLoad); }
  }

  var api = {
    start: function (options) {
      api.destroy(true);
      opts = options || {};
      state = "standby"; progress = 0; loaded = false; startAt = now(); bootAt = 0; lastProgressAt = startAt; lastSrStep = -1;
      budget = 0; holdUntil = 0; ffRate = 0; tickCount = 0; barPhase = "bar"; eraseCount = 0; launchTyped = 0; launchDoneAt = 0;
      hover = false; pendingError = false; lastNow = 0; lastPaint = 0; dirty = true;
      makeDom();
      KS.Music.reset(); KS.Music.prepare(); // the song starts downloading while the standby screen waits
      try { renderer = KS.createCrtRenderer(crt, glCanvas, TH); }
      catch (e) { glCanvas.remove(); crt.classList.add("ks-fallback"); renderer = KS.createFlatRenderer(crt, TH); }
      renderer.resize();
      build(false);
      if (savedOverflow === null) { savedOverflow = document.documentElement.style.overflow; document.documentElement.style.overflow = "hidden"; }
      srEl.textContent = CT().a11y.standby;
      window.addEventListener("keydown", onKey);
      ["pointerdown", "touchend", "click", "keydown"].forEach(function (n) { window.addEventListener(n, onGesture, true); });
      document.addEventListener("visibilitychange", onVisibility);
      if (window.ResizeObserver) { ro = new ResizeObserver(onResize); ro.observe(root); } else window.addEventListener("resize", onResize);
      if (opts.auto) autoProgress();
      raf = requestAnimationFrame(frame);
      return api;
    },
    /* CONNECTION POINT. Call with a number from 0 to 1 as the real site loads.
       Loading starts on page open, while the standby screen waits for ENTER. */
    setProgress: function (p) {
      if (state !== "standby" && state !== "boot" && state !== "error") return;
      p = Math.max(0, Math.min(1, +p || 0));
      if (p <= progress && p < 1) return;
      if (p > progress) { progress = p; lastProgressAt = now(); dirty = true; }
      var st = rows[rows.length - 2]; if (st && st.text === "slow") { setStatus("slow", true); }
      var step = Math.floor(progress * 10);
      if (step !== lastSrStep && state === "boot") { lastSrStep = step; srEl.textContent = CT().a11y.loading.replace("$pct", String(step * 10)); }
      if (progress >= 1 && !loaded) { loaded = true; if (rows[rows.length - 2].text === "slow") setStatus(null); }
    },
    done: function () { api.setProgress(1); },
    error: function () {
      if (state === "standby") { pendingError = true; return; } // shown once the screen is on
      if (state !== "boot") return;
      state = "error"; setStatus("error");
      srEl.textContent = CT().a11y.error;
      KS.Sound.play("error");
    },
    powerOn: powerOn,
    enter: enter,
    isActive: isActive,
    state: function () { return state; },
    progress: function () { return progress; },
    dot: null,
    /* re-read THEME and CONTENT (used by the tweak panel) */
    refresh: function () {
      if (!renderer || !isActive()) return;
      cssVars(); muteLabel(); renderer.resize(); renderer.applyStyle(); build(true);
      if (launchDoneAt) { barPhase = "launch"; launchTyped = 999; }
      dirty = true;
    },
    setReducedMotion: function (v) { reducedOverride = v; dirty = true; },
    isReducedMotion: reduced,
    destroy: function () {
      timers.forEach(function (id) { clearTimeout(id); clearInterval(id); }); timers = [];
      if (raf) cancelAnimationFrame(raf); raf = 0;
      window.removeEventListener("keydown", onKey);
      ["pointerdown", "touchend", "click", "keydown"].forEach(function (n) { window.removeEventListener(n, onGesture, true); });
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("resize", onResize);
      if (ro) { ro.disconnect(); ro = null; }
      if (renderer) { renderer.dispose(); renderer = null; }
      KS.Sound.stopHum(80);
      KS.Music.stop();
      var floated = document.querySelector(".ks-mute-float"); if (floated) floated.remove();
      restoreScroll();
      if (root) { root.classList.add("ks-done"); }
      state = "idle";
    }
  };
  KS.Loader = api;
})();
