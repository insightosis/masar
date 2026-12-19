/* Exam paper runtime: a full mock paper with a pen pad (Apple Pencil) and a final-answer box per part.
   A page loads plan.js, data.js, lab.js, then this file, then sets window.EXAM and calls Exam.init().

   EXAM = { id, title, minutes, models: [{id, title}],
     sections: [{ title, lead, items: [item, ...] }] }
   item = { k:"tf",    u:1, l:"math-u1-1-1", t:"text", ok:true|false, marks:1, why:"" }
        | { k:"mcq",   u:1, l:"...", t:"text", opts:["a","b","c","d"], ok:2, marks:1, why:"" }
        | { k:"essay", u:1, l:"...", t:"stem (optional)", parts:[part, ...] }
   part = { t:"text", marks:2, ans:ANS|null, steps:[["step", marks], ...], why:"" }
   ANS  = { type:"num", v:5, tol:0.01 }            one number (accepts 3√2, 5/2, ln 4, 2π, ...)
        | { type:"set", v:[2,-3] }                  several numbers, any order (x = 2 أو x = −3)
        | { type:"pair", v:[3,-2] }                 ordered pair or vector <3 , −2> or (3 , −2)
        | { type:"choice", opts:["..",".."], ok:1 } pick one form (intervals, functions, words)
   Text uses `...` for maths: inside it {a|b} is a fraction, √[..] a root with a bar, ^(..) / ^n a power,
   _(..) / _n a subscript.
   Marking: true/false and choice items mark themselves. Each essay part gets its marks from the
   final answer (answer-only mode) or from the marking scheme ticked against the pen work (pen mode). */
(function () {
  "use strict";
  var E, ST, KEY, PADS = {}, sawPen = false, fingerDraws = false;
  function $(s, r) { return (r || document).querySelector(s); }
  function $$(s, r) { return [].slice.call((r || document).querySelectorAll(s)); }
  function esc(x) { return String(x).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function load(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function save(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } }
  function el(tag, cls, html) { var x = document.createElement(tag); if (cls) x.className = cls; if (html != null) x.innerHTML = html; return x; }

  /* ---------- maths text ---------- */
  function mathInner(s) {
    s = s.replace(/\{([^{}|]+)\|([^{}]+)\}/g, '<span class="frac"><span>$1</span><span>$2</span></span>');
    s = s.replace(/√\[([^\]]+)\]/g, '√<span class="rt">$1</span>');
    s = s.replace(/\^\(([^()]*)\)/g, "<sup>$1</sup>").replace(/\^(−?[0-9a-zA-Zπ]+)/g, "<sup>$1</sup>");
    s = s.replace(/_\(([^()]*)\)/g, "<sub>$1</sub>").replace(/_([0-9a-z]+)/g, "<sub>$1</sub>");
    return '<span class="m" dir="ltr">' + s + "</span>";
  }
  function fmt(s) { return String(s == null ? "" : s).replace(/`([^`]+)`/g, function (_, m) { return mathInner(m); }); }

  /* ---------- number reader: 3√2, 5/2, −1.5, 2π, ln 4, log(100), e^2, Arabic digits ---------- */
  function clean(s) {
    return String(s).replace(/[٠-٩]/g, function (d) { return "٠١٢٣٤٥٦٧٨٩".indexOf(d); })
      .replace(/[۰-۹]/g, function (d) { return "۰۱۲۳۴۵۶۷۸۹".indexOf(d); })
      .replace(/٫/g, ".").replace(/[\u2212\u2013\u2014]/g, "-").replace(/[×·]/g, "*").replace(/÷/g, "/")
      .replace(/\s+/g, "").toLowerCase();
  }
  function evalNum(src) {
    var s = clean(src), i = 0;
    function peek() { return s[i]; }
    function startsAtom() { var c = s[i]; return c != null && (/[0-9.(√πe]/.test(c) || s.substr(i, 2) === "ln" || s.substr(i, 3) === "log" || s.substr(i, 2) === "pi" || s.substr(i, 4) === "sqrt"); }
    function expr() { var v = term(); while (peek() === "+" || peek() === "-") { var o = s[i++]; var r = term(); v = o === "+" ? v + r : v - r; } return v; }
    function term() {
      var v = unary();
      for (;;) {
        if (peek() === "*") { i++; v *= unary(); }
        else if (peek() === "/") { i++; v /= unary(); }
        else if (startsAtom()) v *= power();
        else return v;
      }
    }
    function unary() { if (peek() === "-") { i++; return -unary(); } if (peek() === "+") { i++; return unary(); } return power(); }
    function power() { var b = atom(); if (peek() === "^") { i++; return Math.pow(b, unary()); } return b; }
    function atom() {
      var c = peek(), m;
      if (c === "(") { i++; var v = expr(); if (peek() !== ")") throw 0; i++; return v; }
      if (c === "√" || s.substr(i, 4) === "sqrt") { i += c === "√" ? 1 : 4; return Math.sqrt(power()); }
      if (c === "π") { i++; return Math.PI; }
      if (s.substr(i, 2) === "pi") { i += 2; return Math.PI; }
      if (s.substr(i, 2) === "ln") { i += 2; return Math.log(power()); }
      if (s.substr(i, 3) === "log") { i += 3; return Math.log10(power()); }
      if (c === "e") { i++; return Math.E; }
      m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
      if (m) { i += m[0].length; return parseFloat(m[0]); }
      throw 0;
    }
    try { if (!s) return NaN; var v = expr(); return i === s.length && isFinite(v) ? v : NaN; } catch (e) { return NaN; }
  }
  function near(a, b, tol) { return Math.abs(a - b) <= Math.max(tol == null ? 0.011 : tol, 0.003 * Math.abs(b)); }
  function listOf(s) {
    s = String(s).replace(/[{}<>⟨⟩\[\]]/g, " ").replace(/[a-zA-Z]\s*=/g, " ");
    return s.split(/[,،;؛]|\s+(?:أو|او|or|و)\s+/).map(function (x) { return x.replace(/^\s*\(|\)\s*$/g, "").trim(); }).filter(Boolean);
  }
  function judge(ans, given) {
    if (!ans) return null;
    if (given == null || given === "") return false;
    if (ans.type === "choice") return +given === ans.ok;
    if (ans.type === "num") { var g = String(given).replace(/^\s*[a-zA-Z]\s*=/, ""); return near(evalNum(g), ans.v, ans.tol); }
    var parts = listOf(given).map(evalNum);
    if (parts.some(isNaN) || parts.length !== ans.v.length) return false;
    if (ans.type === "pair") return ans.v.every(function (v, k) { return near(parts[k], v, ans.tol); });
    var left = parts.slice();
    return ans.v.every(function (v) { for (var k = 0; k < left.length; k++) if (near(left[k], v, ans.tol)) { left.splice(k, 1); return true; } return false; });
  }

  /* ---------- pen pad ---------- */
  var COLORS = ["--text", "--accent", "--bad"];
  function cssColor(name) {
    var p = el("span"); p.style.color = "var(" + name + ")"; p.style.display = "none"; document.body.appendChild(p);
    var c = getComputedStyle(p).color; p.remove(); return c;
  }
  function Pad(host, key) {
    var pk = "masar.pad.v1." + E.id + "." + key;
    var D = load(pk, null) || { w0: 0, h: 220, s: [] };
    var wrap = el("div", "pad"), tools = el("div", "tools"), cv = el("canvas");
    cv.setAttribute("aria-label", "مساحة الحل بالقلم");
    var tool = "pen", color = 0, hist = [], cur = null, ctx = cv.getContext("2d"), dpr = 1, W = 0, pal = [];
    var penDown = false, scrollY = null;
    function btn(label, title, fn, pressed) {
      var b = el("button", "", label); b.type = "button"; b.title = title; b.setAttribute("aria-label", title);
      if (pressed != null) b.setAttribute("aria-pressed", pressed ? "true" : "false");
      b.addEventListener("click", fn); tools.appendChild(b); return b;
    }
    var bPen = [], bEr;
    COLORS.forEach(function (c, k) {
      bPen.push(btn('<span class="sw" style="background:var(' + c + ')"></span>', ["قلم", "قلم ملوّن", "قلم أحمر للتصحيح"][k], function () { tool = "pen"; color = k; paint(); }, k === 0));
    });
    bEr = btn("ممحاة", "ممحاة: امسح خطاً كاملاً", function () { tool = "erase"; paint(); }, false);
    btn("تراجع", "تراجع عن آخر خطوة", function () { if (hist.length) { D.s = hist.pop(); redraw(); store(); } });
    btn("مسح الكل", "مسح كل ما في هذه المساحة", function () { if (D.s.length && confirm("أمسح كل الكتابة في هذه المساحة؟")) { hist.push(D.s.slice()); D.s = []; redraw(); store(); } });
    var g = btn("+ مساحة", "زيادة مساحة الكتابة", function () { D.h += 200; size(); store(); }); g.classList.add("grow");
    function paint() {
      bPen.forEach(function (b, k) { b.setAttribute("aria-pressed", tool === "pen" && color === k ? "true" : "false"); });
      bEr.setAttribute("aria-pressed", tool === "erase" ? "true" : "false");
    }
    wrap.appendChild(tools); wrap.appendChild(cv); host.appendChild(wrap);

    function size() {
      W = cv.clientWidth || host.clientWidth || 320; dpr = Math.min(window.devicePixelRatio || 1, 3);
      if (!D.w0) D.w0 = W;
      cv.style.height = D.h + "px"; cv.width = Math.round(W * dpr); cv.height = Math.round(D.h * dpr);
      redraw();
    }
    function k() { return W / (D.w0 || W); }
    function seg(st, a, b, c) {
      var sc = k(), P = st.p, w = (st.c === 2 ? 2.2 : 2.6) * sc;
      ctx.strokeStyle = pal[st.c] || pal[0]; ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.lineWidth = w * (0.55 + 0.9 * (P[b + 2] || 0.5));
      ctx.beginPath();
      if (a < 0) { ctx.moveTo(P[b] * sc, P[b + 1] * sc); ctx.lineTo(P[b] * sc + 0.01, P[b + 1] * sc); }
      else {
        var m1x = (P[a] + P[b]) / 2, m1y = (P[a + 1] + P[b + 1]) / 2;
        var m2x = c == null ? P[b] : (P[b] + P[c]) / 2, m2y = c == null ? P[b + 1] : (P[b + 1] + P[c + 1]) / 2;
        ctx.moveTo(m1x * sc, m1y * sc); ctx.quadraticCurveTo(P[b] * sc, P[b + 1] * sc, m2x * sc, m2y * sc);
      }
      ctx.stroke();
    }
    function drawStroke(st) {
      var n = st.p.length / 3;
      if (n === 1) { seg(st, -1, 0); return; }
      ctx.strokeStyle = pal[st.c] || pal[0];
      var sc = k(); ctx.beginPath(); ctx.lineCap = "round"; ctx.lineWidth = (st.c === 2 ? 2.2 : 2.6) * sc * (0.55 + 0.9 * (st.p[2] || 0.5));
      ctx.moveTo(st.p[0] * sc, st.p[1] * sc); ctx.lineTo((st.p[0] + st.p[3]) / 2 * sc, (st.p[1] + st.p[4]) / 2 * sc); ctx.stroke();
      for (var j = 1; j < n; j++) seg(st, (j - 1) * 3, j * 3, j + 1 < n ? (j + 1) * 3 : null);
    }
    function redraw() {
      pal = COLORS.map(cssColor);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, D.h);
      D.s.forEach(drawStroke);
    }
    var tSave = null;
    function store() { clearTimeout(tSave); tSave = setTimeout(function () { if (!save(pk, D)) note("ذاكرة المتصفح ممتلئة، فما انحفظت الكتابة الأخيرة. الحل باقٍ في الصفحة ما دامت مفتوحة."); }, 400); }
    function pos(e) { var r = cv.getBoundingClientRect(), sc = k(); return [Math.round((e.clientX - r.left) / sc * 10) / 10, Math.round((e.clientY - r.top) / sc * 10) / 10, Math.round((e.pressure || 0.5) * 100) / 100]; }
    function eraseAt(p) {
      var R = 14 / k(), before = D.s.length;
      var keep = D.s.filter(function (st) { for (var j = 0; j < st.p.length; j += 3) { var dx = st.p[j] - p[0], dy = st.p[j + 1] - p[1]; if (dx * dx + dy * dy < R * R) return false; } return true; });
      if (keep.length !== before) { D.s = keep; redraw(); }
    }
    cv.addEventListener("pointerdown", function (e) {
      if (E.locked) return;
      if (e.pointerType === "pen") { sawPen = true; penDown = true; }
      if (e.pointerType === "touch" && (penDown || !fingerDraws)) { scrollY = e.clientY; return; }
      if (!e.isPrimary && e.pointerType !== "pen") return;
      e.preventDefault(); try { cv.setPointerCapture(e.pointerId); } catch (x) {}
      hist.push(D.s.slice()); if (hist.length > 60) hist.shift();
      var p = pos(e);
      if (tool === "erase" || e.button === 5 || e.buttons === 32) { cur = { erase: true }; eraseAt(p); return; }
      cur = { c: color, p: p.slice() }; D.s.push(cur); seg(cur, -1, 0);
    });
    cv.addEventListener("pointermove", function (e) {
      if (scrollY != null && e.pointerType === "touch") { window.scrollBy(0, scrollY - e.clientY); scrollY = e.clientY; return; }
      if (!cur) return; e.preventDefault();
      var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e]; if (!evs.length) evs = [e];
      evs.forEach(function (ev) {
        var p = pos(ev);
        if (cur.erase) { eraseAt(p); return; }
        var P = cur.p, n = P.length;
        if (Math.abs(P[n - 3] - p[0]) + Math.abs(P[n - 2] - p[1]) < 0.8) return;
        P.push(p[0], p[1], p[2]); var m = P.length / 3;
        if (m >= 3) seg(cur, (m - 3) * 3, (m - 2) * 3, (m - 1) * 3);
        else { var sc = k(); ctx.beginPath(); ctx.moveTo(P[0] * sc, P[1] * sc); ctx.lineTo((P[0] + P[3]) / 2 * sc, (P[1] + P[4]) / 2 * sc); ctx.stroke(); }
      });
    });
    function end(e) {
      if (e.pointerType === "pen") penDown = false;
      if (e.pointerType === "touch") scrollY = null;
      if (!cur) return;
      var was = cur; cur = null;
      if (!was.erase && was.p.length > 6) redraw();
      store();
    }
    cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
    cv.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    paint();
    var api = { size: size, redraw: redraw, wrap: wrap, empty: function () { return !D.s.length; }, reset: function () { D = { w0: 0, h: 220, s: [] }; hist = []; try { localStorage.removeItem(pk); } catch (x) {} size(); } };
    requestAnimationFrame(size);
    return api;
  }

  /* ---------- paper ---------- */
  var ITEMS = []; /* flat list of markable units: {key, kind, marks, u, l, node, ...} */
  function note(t) { var n = $("#xNote"); if (n) n.textContent = t; }
  function keypad(input) {
    var row = el("div", "keys");
    ["√", "π", "^", "/", "(", ")", "−", ",", "ln", "log", "e"].forEach(function (k) {
      var b = el("button", "", k); b.type = "button"; b.setAttribute("aria-label", "أدخل " + k);
      b.addEventListener("click", function () {
        if (input.disabled) return;
        var t = k === "−" ? "-" : k === "ln" || k === "log" ? k + "(" : k;
        var a = input.selectionStart == null ? input.value.length : input.selectionStart, z = input.selectionEnd == null ? a : input.selectionEnd;
        input.value = input.value.slice(0, a) + t + input.value.slice(z); input.focus();
        try { input.setSelectionRange(a + t.length, a + t.length); } catch (x) {}
        input.dispatchEvent(new Event("input"));
      });
      row.appendChild(b);
    });
    return row;
  }
  var FMT = { num: "اكتب رقماً، مثل 2.5 أو 5/2 أو 3√2 أو ln(4)", set: "اكتب كل القيم وافصل بينها بفاصلة، مثل: 2, -3", pair: "اكتب المركّبتين بالترتيب وبينهما فاصلة، مثل: 3, -2" };
  function choiceRow(opts, key, onPick) {
    var row = el("div", "xopts");
    opts.forEach(function (o, k) {
      var b = el("button", "", '<span class="ol">' + "أبجد"[k] + ")</span>" + fmt(o)); b.type = "button"; b.dataset.k = k;
      b.setAttribute("aria-pressed", ST.ans[key] === k ? "true" : "false");
      b.addEventListener("click", function () { if (E.locked) return; ST.ans[key] = k; $$("button", row).forEach(function (x) { x.setAttribute("aria-pressed", x === b ? "true" : "false"); }); keep(); onPick && onPick(); });
      row.appendChild(b);
    });
    return row;
  }
  function render() {
    var host = $("#paper"); host.innerHTML = "";
    var qn = 0;
    E.sections.forEach(function (sec, si) {
      var S = el("section", "xsec"); S.innerHTML = "<h2>" + fmt(sec.title) + "</h2>" + (sec.lead ? '<p class="lead">' + fmt(sec.lead) + "</p>" : "");
      var list = el("div", "xlist"); S.appendChild(list); host.appendChild(S);
      sec.items.forEach(function (it, ii) {
        qn++;
        var key = "s" + si + "i" + ii, box = el("div", "xq"), un = it.u ? '<span class="un">الوحدة ' + it.u + "</span>" : "";
        var marks = it.k === "essay" ? it.parts.reduce(function (a, p) { return a + p.marks; }, 0) : (it.marks || 1);
        box.innerHTML = '<div class="top-row"><span class="qn">' + (it.n || qn) + "</span>" + '<span class="mk">' + marks + (marks === 1 ? " درجة" : marks === 2 ? " درجتان" : marks <= 10 ? " درجات" : " درجة") + "</span>" + un + "</div>" + (it.t ? '<div class="stem">' + fmt(it.t) + "</div>" : "");
        list.appendChild(box);
        if (it.k === "tf" || it.k === "mcq") {
          var opts = it.k === "tf" ? ["صحيحة", "خاطئة"] : it.opts, okIdx = it.k === "tf" ? (it.ok ? 0 : 1) : it.ok;
          var row = choiceRow(opts, key); box.appendChild(row);
          var sol = el("div", "sol"); sol.hidden = true; sol.innerHTML = '<p class="why">' + fmt(it.why || "") + "</p>"; box.appendChild(sol);
          ITEMS.push({ key: key, kind: it.k, marks: marks, u: it.u, l: it.l, row: row, ok: okIdx, sol: sol });
          return;
        }
        it.parts.forEach(function (p, pi) {
          var pk = key + "p" + pi, part = el("div", it.parts.length > 1 || p.t ? "xpart" : "");
          var lab = it.parts.length > 1 ? '<span class="pl">' + ["أ", "ب", "ج", "د", "هـ", "و"][pi] + ")</span>" : "";
          var pm = it.parts.length > 1 ? ' <span class="mk">' + p.marks + "</span>" : "";
          if (p.t || lab) part.appendChild(el("div", "stem", lab + (pm ? pm.trim() + " " : "") + fmt(p.t || "")));
          box.appendChild(part);
          var padHost = el("div"); part.appendChild(padHost);
          var rec = { key: pk, kind: "part", marks: p.marks, u: it.u, l: p.l || it.l, ans: p.ans, steps: p.steps || [], part: part, padHost: padHost };
          if (p.ans && p.ans.type === "choice") { rec.row = choiceRow(p.ans.opts, pk); part.appendChild(rec.row); }
          else if (p.ans) {
            var a = el("div", "xans"), id = "in_" + pk;
            a.innerHTML = '<label for="' + id + '">الجواب النهائي:</label>';
            var inp = el("input"); inp.id = id; inp.type = "text"; inp.autocomplete = "off"; inp.setAttribute("autocapitalize", "off"); inp.setAttribute("spellcheck", "false");
            inp.setAttribute("inputmode", p.ans.type === "num" ? "decimal" : "text"); inp.value = ST.ans[pk] || "";
            inp.addEventListener("input", function () { ST.ans[pk] = inp.value; keep(); });
            inp.addEventListener("focus", function () { a.classList.add("open"); });
            a.appendChild(inp); a.appendChild(el("span", "fmt", esc(FMT[p.ans.type] || ""))); a.appendChild(keypad(inp));
            part.appendChild(a); rec.input = inp;
          } else part.appendChild(el("p", "note", "هذا الجزء رسم أو شرح أو خطوات: حلّه بالقلم، وبعد التسليم صحّحه بنفسك على سلّم التصحيح."));
          var sol2 = el("div", "sol"); sol2.hidden = true; part.appendChild(sol2); rec.sol = sol2;
          ITEMS.push(rec);
        });
      });
    });
    pads();
  }
  function pads() {
    ITEMS.forEach(function (r) {
      if (r.kind !== "part") return;
      if (ST.mode === "pen" && !PADS[r.key]) PADS[r.key] = Pad(r.padHost, r.key);
      if (PADS[r.key]) { PADS[r.key].wrap.hidden = ST.mode !== "pen"; if (ST.mode === "pen") PADS[r.key].size(); }
    });
  }
  function keep() { save(KEY, ST); }

  /* ---------- clock ---------- */
  var tm = null;
  function mmss(s) { var m = Math.floor(s / 60), r = s % 60; return m + ":" + (r < 10 ? "0" : "") + r; }
  function showClock() {
    var left = E.minutes * 60 - ST.used, c = $("#xClock");
    c.textContent = (left < 0 ? "+" : "") + mmss(Math.abs(left)); c.classList.toggle("late", left < 0);
  }
  function clock(run) {
    var b = $("#xGo");
    if (!run) { clearInterval(tm); tm = null; b.textContent = ST.used ? "كمّل المؤقّت" : "ابدأ المؤقّت"; return; }
    b.textContent = "أوقف المؤقّت";
    tm = setInterval(function () { ST.used++; showClock(); if (ST.used % 10 === 0) keep(); if (ST.used === E.minutes * 60) note("انتهى الوقت. كمّل إذا تبي، والوقت الزائد يظهر بعلامة +، بس في الامتحان الحقيقي الورقة تنسحب."); }, 1000);
  }

  /* ---------- hand in and marking ---------- */
  function unanswered() {
    return ITEMS.filter(function (r) {
      if (r.kind !== "part") return ST.ans[r.key] == null;
      if (r.ans) return ST.ans[r.key] == null || ST.ans[r.key] === "";
      return ST.mode !== "pen" || !PADS[r.key] || PADS[r.key].empty();
    }).length;
  }
  function selfKey(r) { return r.key; }
  function mark(first) {
    E.locked = true; clock(false);
    $("#xGo").disabled = true; $("#xHand").disabled = true;
    $$("#paper input").forEach(function (i) { i.disabled = true; });
    $$("#paper .xopts button, #paper .keys button").forEach(function (b) { b.disabled = true; });
    ITEMS.forEach(function (r) {
      if (r.kind !== "part") {
        var got = ST.ans[r.key];
        $$("button", r.row).forEach(function (b) { var k = +b.dataset.k; if (k === r.ok) b.classList.add("right"); else if (k === got) b.classList.add("wrong"); });
        r.got = got === r.ok ? r.marks : 0; r.sol.hidden = false;
        return;
      }
      var auto = judge(r.ans, ST.ans[r.key]); r.auto = auto;
      if (r.row) $$("button", r.row).forEach(function (b) { var k = +b.dataset.k; if (k === r.ans.ok) b.classList.add("right"); else if (k === ST.ans[r.key]) b.classList.add("wrong"); });
      if (r.input) r.input.classList.add(auto ? "right" : "wrong");
      var selfMark = ST.mode === "pen" || !r.ans;
      if (first && selfMark && !ST.self[r.key]) ST.self[r.key] = r.steps.map(function () { return !!auto; });
      var html = "";
      if (r.ans) html += '<p class="fb ' + (auto ? "ok" : "no") + '">' + (auto ? "الجواب النهائي صحيح." : "الجواب النهائي " + (ST.ans[r.key] === "" || ST.ans[r.key] == null ? "فاضي." : "غير صحيح.")) + "</p>";
      html += "<h4>" + (selfMark ? "سلّم التصحيح: علّم الخطوات الموجودة في حلّك" : "الحل النموذجي") + "</h4><ol>";
      r.steps.forEach(function (s, k) {
        var m = '<span class="sm">' + s[1] + "</span>";
        html += selfMark ? '<li><label><input type="checkbox" data-r="' + r.key + '" data-k="' + k + '"' + (ST.self[r.key] && ST.self[r.key][k] ? " checked" : "") + "><span>" + fmt(s[0]) + " " + m + "</span></label></li>" : "<li>" + fmt(s[0]) + " " + m + "</li>";
      });
      html += "</ol>";
      r.sol.innerHTML = html; r.sol.hidden = false; r.self = selfMark;
    });
    $$('#paper .sol input[type=checkbox]').forEach(function (c) {
      c.addEventListener("change", function () { var a = ST.self[c.dataset.r] || []; a[+c.dataset.k] = c.checked; ST.self[c.dataset.r] = a; keep(); total(false); });
    });
    total(first);
  }
  function partMarks(r) {
    if (!r.self) return r.auto ? r.marks : 0;
    var a = ST.self[r.key] || [], g = 0; r.steps.forEach(function (s, k) { if (a[k]) g += s[1]; });
    return Math.min(g, r.marks);
  }
  function total(first) {
    var got = 0, all = 0, byU = {}, bySec = {};
    ITEMS.forEach(function (r) {
      var g = r.kind === "part" ? partMarks(r) : r.got; r.score = g; got += g; all += r.marks;
      var u = r.u || 0; byU[u] = byU[u] || { g: 0, t: 0, back: [] }; byU[u].g += g; byU[u].t += r.marks;
      if (g < r.marks && r.l && byU[u].back.indexOf(r.l) < 0) byU[u].back.push(r.l);
    });
    var res = $("#xRes"); res.hidden = false;
    var pct = all ? Math.round(100 * got / all) : 0;
    $("#rGot").textContent = (Math.round(got * 4) / 4) + " / " + all;
    $("#rPct").textContent = pct + "%";
    $("#rTime").textContent = mmss(ST.used);
    $("#rMode").textContent = ST.mode === "pen" ? "بالقلم + سلّم التصحيح" : "الجواب النهائي فقط";
    var S = (window.LAB && LAB.subjects && LAB.subjects[E.subject || "math"]) || { color: "#8a63f2", icon: "math" };
    function node(id) {
      var n = window.Lab && Lab.node(id, "../"); if (!n) return "";
      var st = 'style="--sc:' + S.color + '"', ic = Lab.icon(S.icon, 15);
      return n.url ? '<a class="node" ' + st + ' href="' + esc(n.url) + '">' + ic + esc(n.title) + "</a>" : '<span class="node soon" ' + st + ">" + ic + esc(n.title) + "</span>";
    }
    $("#rMap").innerHTML = Object.keys(byU).sort().map(function (u) {
      var x = byU[u], p = x.t ? Math.round(100 * x.g / x.t) : 0;
      return '<div class="row"><b>' + (+u ? "الوحدة " + u : "عام") + '</b><span class="bar" role="img" aria-label="' + p + '%"><i style="width:' + p + '%"></i></span><span class="n">' + (Math.round(x.g * 4) / 4) + " / " + x.t + "</span>" +
        (x.back.length ? '<div class="back"><span>ارجع إلى:</span>' + x.back.map(node).join("") + "</div>" : '<div class="back" style="color:var(--ok)">كاملة في هذه الوحدة.</div>') + "</div>";
    }).join("");
    if (first && window.Lab) {
      ITEMS.forEach(function (r) { Lab.check(r.key, r.score >= r.marks); });
      Lab.setQuiz(E.id, { score: Math.round(got * 4) / 4, total: all });
      if (Lab.markDone) Lab.markDone(E.id, { score: Math.round(got * 4) / 4, total: all });
    } else if (window.Lab) Lab.setQuiz(E.id, { score: Math.round(got * 4) / 4, total: all });
    if (first) res.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function setMode(m) {
    if (E.locked) return;
    ST.mode = m; keep();
    $$("#xMode button").forEach(function (b) { b.setAttribute("aria-pressed", b.dataset.m === m ? "true" : "false"); });
    $("#xFinger").hidden = m !== "pen";
    pads();
  }

  window.Exam = {
    fmt: fmt, judge: judge, evalNum: evalNum,
    init: function () {
      E = window.EXAM; KEY = "masar.exam.v1." + E.id;
      ST = load(KEY, null) || {}; ST.ans = ST.ans || {}; ST.self = ST.self || {}; ST.used = ST.used || 0; ST.mode = ST.mode || "pen";
      fingerDraws = !!load("masar.exam.finger", false);
      render(); showClock();
      $$("#xMode button").forEach(function (b) { b.addEventListener("click", function () { setMode(b.dataset.m); }); });
      setMode(ST.mode);
      var fb = $("#xFinger");
      function paintF() { fb.textContent = fingerDraws ? "الإصبع يكتب" : "الإصبع يمرّر الصفحة"; fb.setAttribute("aria-pressed", fingerDraws ? "true" : "false"); }
      paintF(); fb.addEventListener("click", function () { fingerDraws = !fingerDraws; save("masar.exam.finger", fingerDraws); paintF(); });
      $("#xGo").addEventListener("click", function () { clock(!tm); });
      $("#xHand").addEventListener("click", function () {
        var n = unanswered();
        if (n && !confirm("باقي " + n + " " + (n <= 10 ? "أسئلة" : "سؤالاً") + " بدون جواب. تسلّم الورقة الحين؟")) return;
        ST.sub = true; keep(); mark(true);
      });
      $("#xAgain").addEventListener("click", function () {
        if (!confirm("أبدأ النموذج من جديد؟ بتنمسح إجاباتك وكتابتك في هذا النموذج.")) return;
        try { localStorage.removeItem(KEY); Object.keys(PADS).forEach(function (k) { PADS[k].reset(); }); } catch (x) {}
        location.reload();
      });
      if (ST.sub) mark(false);
      var rt = null;
      window.addEventListener("resize", function () { clearTimeout(rt); rt = setTimeout(function () { Object.keys(PADS).forEach(function (k) { PADS[k].size(); }); }, 150); });
      window.addEventListener("masar-theme", function () { Object.keys(PADS).forEach(function (k) { PADS[k].redraw(); }); });
      window.addEventListener("pagehide", keep);
    }
  };
})();
