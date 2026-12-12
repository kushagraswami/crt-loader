/*!
 * CRT renderer, ported from ThreeUI CrtBackground (terminal variant).
 * Source: @designcodeio/threeui 1.2.0, src/shaders/crt (crtRenderer, crtShaders, crtScreens)
 * MIT License, Copyright (c) 2026 Meng To. See THIRD_PARTY_NOTICES.md.
 *
 * Changes from the original: plain JavaScript instead of React; terminal variant only;
 * the hardcoded boot log and its timer were removed. The KS-OS loader paints the text
 * layer itself (paintText), so lines can follow real loading progress.
 * The shaders are unchanged.
 */
window.KS = window.KS || {};
(function () {
  var VERT = "attribute vec2 aPos;\nvoid main(){ gl_Position = vec4(aPos,0.0,1.0); }";
  var FRAG = [
    "precision highp float;",
    "uniform sampler2D uTex;uniform vec2 uRes;uniform float uTime;uniform float uMotion;uniform vec2 uCurve;",
    "uniform float uScan;uniform float uScanDepth;uniform float uTriad;uniform float uGrille;uniform float uChroma;",
    "uniform float uBar;uniform float uFlicker;uniform float uGrain;uniform float uNoise;uniform float uVignette;",
    "uniform float uMono;uniform float uGain;uniform float uHalo;uniform vec3 uSheen;uniform vec3 uRoom;",
    "float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }",
    "vec2 curve(vec2 uv){ uv = uv*2.0-1.0; vec2 o = uv.yx*uv.yx; uv += uv * o * uCurve; uv = uv*0.5+0.5; return uv; }",
    "void main(){",
    "  vec2 fuv = gl_FragCoord.xy / uRes; vec2 uv = curve(fuv); float t = uTime; float band = 0.0;",
    "  if (uNoise > 0.001){",
    "    float row = floor(uv.y * 190.0); float gate = step(0.905, hash(vec2(row, floor(t*15.0))));",
    "    uv.x += (hash(vec2(row*1.7, floor(t*15.0)+7.0)) - 0.5) * 0.052 * gate * uNoise;",
    "    float pos = fract(uv.y * 0.8 - t * 0.17); band = smoothstep(0.075, 0.0, pos);",
    "    uv.x += band * (hash(vec2(floor(uv.y*260.0), floor(t*26.0))) - 0.5) * 0.030 * uNoise;",
    "    float head = smoothstep(0.030, 0.0, uv.y);",
    "    uv.x += head * (hash(vec2(floor(uv.y*520.0), floor(t*22.0))) - 0.32) * 0.075 * uNoise; band = max(band, head);",
    "  }",
    "  vec2 inb = step(vec2(0.0), uv) * step(uv, vec2(1.0)); float inside = inb.x*inb.y;",
    "  vec2 ed = min(uv, 1.0-uv); inside *= smoothstep(0.0,0.020, min(ed.x,ed.y));",
    "  vec2 dir = uv-0.5; float d2 = dot(dir,dir); vec2 ao = dir * (0.0010 + 0.0075*d2) * uChroma; vec3 col;",
    "  col.r = texture2D(uTex, uv + ao).r; col.g = texture2D(uTex, uv).g; col.b = texture2D(uTex, uv - ao).b;",
    "  if (uHalo > 0.001){ float s = 0.0038;",
    "    vec3 wide = texture2D(uTex, uv + vec2( s, 0.0)).rgb + texture2D(uTex, uv + vec2(-s, 0.0)).rgb",
    "      + texture2D(uTex, uv + vec2(0.0,  s)).rgb + texture2D(uTex, uv + vec2(0.0, -s)).rgb",
    "      + texture2D(uTex, uv + vec2( s,  s)*0.72).rgb + texture2D(uTex, uv + vec2(-s, -s)*0.72).rgb;",
    "    col += wide * (uHalo / 6.0); }",
    "  float sl = sin(uv.y*3.14159265*uScan + t*4.0*uMotion); col *= mix(1.0 - uScanDepth, 1.0, sl*sl);",
    "  float gx = gl_FragCoord.x * (6.2831853/max(uTriad, 1.0));",
    "  vec3 grille = (1.0-uGrille) + uGrille*cos(gx + vec3(0.0,2.094,4.188));",
    "  col *= mix(vec3(1.0), grille, step(0.001, uGrille)); col *= uGain;",
    "  float bar = fract(uv.y*0.5 - t*0.07*uMotion); bar = smoothstep(0.0,0.05,bar)*smoothstep(0.18,0.05,bar);",
    "  col += bar*uBar*uMotion;",
    "  float sheen = smoothstep(0.55,0.0, distance(uv, vec2(0.50,0.15))); col += sheen*0.030*uSheen;",
    "  float vig = smoothstep(0.98,0.30, length((uv-0.5)*vec2(1.05,1.0))); col *= mix(1.0-uVignette, 1.0, vig);",
    "  col *= 1.0 - uFlicker*uMotion*sin(t*8.0);",
    "  if (uNoise > 0.001){ float st = hash(fuv*uRes*0.5 + vec2(floor(t*24.0), floor(t*24.0)*1.7));",
    "    col += (st-0.5)*0.135*uNoise; col += band*0.085*uNoise; }",
    "  col += (hash(fuv + fract(t*0.37)) - 0.5)*uGrain;",
    "  float luma = dot(col, vec3(0.2126,0.7152,0.0722)); col = mix(col, vec3(luma), uMono);",
    "  float spill = smoothstep(0.85,0.18, length(fuv-0.5))*0.05; vec3 room = uRoom + uSheen*spill*0.42;",
    "  col = mix(room, col, inside); col = max(col, uRoom*0.34); gl_FragColor = vec4(col,1.0);",
    "}"
  ].join("\n");

  var MAX_W = 1920, MIN_W = 640, MAX_PX = 2.4e6; // ThreeUI backing-resolution limits

  function compile(gl, type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || "CRT shader failed");
    return s;
  }

  /* host: element that sizes the screen. canvas: the WebGL canvas.
     getTheme(): returns KS.THEME. Throws if WebGL is missing, so the caller can fall back. */
  KS.createCrtRenderer = function (host, canvas, getTheme) {
    var gl = canvas.getContext("webgl", { antialias: false, alpha: false, depth: false, premultipliedAlpha: false });
    if (!gl) throw new Error("CRT requires WebGL");
    var text = document.createElement("canvas"), ctx = text.getContext("2d");
    var vs = compile(gl, gl.VERTEX_SHADER, VERT), fs = compile(gl, gl.FRAGMENT_SHADER, FRAG);
    var prog = gl.createProgram();
    gl.attachShader(prog, vs); gl.attachShader(prog, fs); gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) || "CRT link failed");
    gl.useProgram(prog);
    var buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    var aPos = gl.getAttribLocation(prog, "aPos");
    gl.enableVertexAttribArray(aPos); gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);
    var U = {};
    ["uTex", "uRes", "uTime", "uMotion", "uCurve", "uScan", "uScanDepth", "uTriad", "uGrille", "uChroma", "uBar",
      "uFlicker", "uGrain", "uNoise", "uVignette", "uMono", "uGain", "uHalo", "uSheen", "uRoom"].forEach(function (n) {
      U[n] = gl.getUniformLocation(prog, n);
    });
    var tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.uniform1i(U.uTex, 0);

    var cssW = 1, cssH = 1, t0 = performance.now();

    function applyStyle() {
      var c = getTheme().crt;
      gl.useProgram(prog);
      gl.uniform2f(U.uCurve, c.curveX, c.curveY);
      gl.uniform1f(U.uScanDepth, c.scanDepth); gl.uniform1f(U.uGrille, c.grille); gl.uniform1f(U.uChroma, c.chroma);
      gl.uniform1f(U.uBar, c.bar); gl.uniform1f(U.uFlicker, c.flicker); gl.uniform1f(U.uGrain, c.grain);
      gl.uniform1f(U.uNoise, 0); gl.uniform1f(U.uVignette, c.vignette); gl.uniform1f(U.uMono, 0);
      gl.uniform1f(U.uGain, c.gain); gl.uniform1f(U.uHalo, c.halo);
      gl.uniform3f(U.uSheen, c.sheen[0], c.sheen[1], c.sheen[2]);
      gl.uniform3f(U.uRoom, c.room[0], c.room[1], c.room[2]);
      gl.uniform1f(U.uScan, Math.max(120, Math.min(cssH * c.scanDensity, 900)));
      gl.uniform1f(U.uTriad, Math.max(2, c.triadCss * canvas.width / cssW));
    }

    /* returns true when the text layer changed size and needs a full repaint */
    function resize() {
      // clientWidth ignores CSS transforms, so the power-on and power-off scaling never shrinks the canvas
      cssW = Math.max(1, host.clientWidth); cssH = Math.max(1, host.clientHeight);
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      var w = Math.max(MIN_W, Math.round(Math.min(cssW * dpr, MAX_W)));
      var h = Math.max(1, Math.round(w * cssH / cssW));
      if (w * h > MAX_PX) { var k = Math.sqrt(MAX_PX / (w * h)); w = Math.round(w * k); h = Math.round(h * k); }
      var changed = false;
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      if (text.width !== w || text.height !== h) { text.width = w; text.height = h; changed = true; }
      gl.useProgram(prog); gl.viewport(0, 0, w, h); gl.uniform2f(U.uRes, w, h);
      applyStyle();
      return changed;
    }

    function upload() {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, text);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    }

    function render(now, motion) {
      var c = getTheme().crt;
      gl.useProgram(prog);
      gl.uniform1f(U.uTime, (now - t0) * 1e-3 * c.speed);
      gl.uniform1f(U.uMotion, motion);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    /* Map a point on the flat text layer (pixels) to the curved screen (CSS px).
       Inverts the shader's curve() so HTML buttons sit exactly on the bent text. */
    function toScreen(tx, ty) {
      var c = getTheme().crt;
      var ux = tx / text.width, uy = 1 - ty / text.height, fx = ux, fy = uy;
      for (var i = 0; i < 8; i++) {
        var x = fx * 2 - 1, y = fy * 2 - 1;
        var cx = (x + x * y * y * c.curveX) * 0.5 + 0.5, cy = (y + y * x * x * c.curveY) * 0.5 + 0.5;
        fx -= cx - ux; fy -= cy - uy;
      }
      return { x: fx * cssW, y: (1 - fy) * cssH };
    }

    function dispose() {
      gl.deleteBuffer(buf); gl.deleteTexture(tex); gl.deleteProgram(prog); gl.deleteShader(vs); gl.deleteShader(fs);
    }

    return { text: text, ctx: ctx, resize: resize, applyStyle: applyStyle, upload: upload, render: render, toScreen: toScreen, dispose: dispose };
  };

  /* CSS-only fallback when WebGL is missing: show the flat text layer with CSS scanlines. */
  KS.createFlatRenderer = function (host, getTheme) {
    var text = document.createElement("canvas"), ctx = text.getContext("2d");
    text.className = "ks-flat";
    host.appendChild(text);
    var cssW = 1, cssH = 1;
    return {
      text: text, ctx: ctx, flat: true,
      resize: function () {
        cssW = Math.max(1, host.clientWidth); cssH = Math.max(1, host.clientHeight);
        var dpr = Math.min(window.devicePixelRatio || 1, 2);
        var w = Math.round(cssW * dpr), h = Math.round(cssH * dpr);
        if (text.width !== w || text.height !== h) { text.width = w; text.height = h; return true; }
        return false;
      },
      applyStyle: function () {}, upload: function () {}, render: function () {},
      toScreen: function (tx, ty) { return { x: tx / text.width * cssW, y: ty / text.height * cssH }; },
      dispose: function () {}
    };
  };
})();
