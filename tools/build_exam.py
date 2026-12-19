#!/usr/bin/env python3
"""Build exam-paper pages (assets/exam.js runtime) from tools/exams/<id>.js data files.

Each data file is a plain JS object literal assigned to EXAM (see the header of assets/exam.js),
with extra keys used only here: eyebrow, h1, intro. Usage:
    python3 tools/build_exam.py final-math-1 final-math-2 ...
writes lessons/<id>.html for each id. Original questions only: never paste exam papers or book text."""
import html, json, os, re, sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

SHELL = """<!DOCTYPE html>
<html lang="ar" dir="rtl" data-subject="{subject}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title} · مسار</title>
<link rel="stylesheet" href="../assets/fonts.css">
<link rel="stylesheet" href="../assets/site.css">
<link rel="stylesheet" href="../assets/lesson.css">
<link rel="stylesheet" href="../assets/exam.css">
<script>try{{var t=localStorage.getItem("masar.theme");if(t)document.documentElement.setAttribute("data-theme",t)}}catch(e){{}}</script>
</head>
<body style="--sc:{color}">
<div class="wrap">

<header class="top">
  <a class="brand" href="../index.html"><span class="dot"></span>→ لوحة التتبع</a>
  <nav class="nav" aria-label="معلومات الصفحة"><span class="chip">{chip}</span><span class="chip">{pages}</span></nav>
</header>

<section class="hero" aria-labelledby="t">
  <p class="eyebrow">{eyebrow}</p>
  <h1 id="t">{h1}</h1>
  <p>{intro}</p>
  <div class="xhead">{head}</div>
  <nav class="xmodels" aria-label="النماذج">{models}</nav>
  <div class="xbar">
    <div class="seg" id="xMode" role="group" aria-label="طريقة الحل">
      <button type="button" data-m="pen" aria-pressed="true">✍ الحل كامل بالقلم</button>
      <button type="button" data-m="answer" aria-pressed="false">الجواب النهائي فقط</button>
    </div>
    <button class="xbtn" type="button" id="xFinger" aria-pressed="false">الإصبع يمرّر الصفحة</button>
  </div>
  <div class="xbar">
    <button class="xbtn go" type="button" id="xGo">ابدأ المؤقّت</button>
    <b class="xclock" id="xClock">{minutes}:00</b>
    <button class="xbtn" type="button" id="xHand">سلّم الورقة</button>
  </div>
  <p class="note" id="xNote" aria-live="polite">{howto}</p>
</section>

<div id="paper"></div>

<section class="xres" id="xRes" hidden aria-labelledby="rT">
  <h2 id="rT">نتيجتك</h2>
  <div class="xscore">
    <div><b id="rGot">0</b>الدرجة</div>
    <div><b id="rPct">0%</b>النسبة</div>
    <div><b id="rTime">0:00</b>الوقت</div>
    <div><b id="rMode" style="font-size:1.05rem">.</b>طريقة الحل</div>
  </div>
  <p class="note">في وضع القلم الدرجة من سلّم التصحيح: علّم الخطوة اللي كتبتها صح بس، مثل ما يصحّح المعلم. الخطوة الناقصة تنقص درجتها حتى لو الجواب صح.</p>
  <div class="xmap" id="rMap"></div>
  <p style="margin-top:14px"><button class="xbtn" type="button" id="xAgain">ابدأ النموذج من جديد</button></p>
</section>

<footer class="sec muted" style="font-size:14px">{footer}</footer>
</div>
<script src="../assets/plan.js"></script>
<script src="../assets/data.js"></script>
<script src="../assets/lab.js"></script>
<script src="../assets/exam.js"></script>
<script>
var LESSON_ID=window.LESSON_ID="{id}";
window.EXAM={data};
Exam.init();
</script>
</body>
</html>
"""

def main():
    for eid in sys.argv[1:]:
        src = open(os.path.join(ROOT, "tools", "exams", eid + ".js"), encoding="utf-8").read()
        meta = json.loads(re.search(r"/\*META(.*?)META\*/", src, re.S).group(1))
        data = re.search(r"/\*DATA\*/(.*)/\*END\*/", src, re.S).group(1).strip()
        models = "".join(
            '<a href="{0}.html"{1}>{2}</a>'.format(m["id"], ' aria-current="page"' if m["id"] == eid else "", html.escape(m["title"]))
            for m in meta.get("models", []))
        head = "".join("<div><b>{0}</b>{1}</div>".format(html.escape(str(a)), html.escape(b)) for a, b in meta["head"])
        page = SHELL.format(id=eid, subject=meta.get("subject", "math"), color=meta.get("color", "#8a63f2"),
                            title=html.escape(meta["title"]), chip=html.escape(meta["chip"]), pages=html.escape(meta["pages"]),
                            eyebrow=html.escape(meta["eyebrow"]), h1=html.escape(meta["h1"]), intro=meta["intro"],
                            head=head, models=models, minutes=meta["minutes"], howto=meta["howto"],
                            footer=meta["footer"], data=data)
        open(os.path.join(ROOT, "lessons", eid + ".html"), "w", encoding="utf-8").write(page)
        print("built", eid)

if __name__ == "__main__":
    main()
