/* أدوات شغالة جوه التطبيق */
(function () {
  'use strict';
  var API = 'https://adawat-api.onrender.com';

  var TOOLS = [
    { id: 'chat', task: 'chat', icon: '💬', name: 'محادثة', desc: 'اسأل أي حاجة، والرد بالعربي', ph: 'اكتب سؤالك…' },
    { id: 'image', icon: '🎨', name: 'توليد صور', desc: 'اوصف الصورة بالعربي', ph: 'مثال: قطة بتشرب قهوة في شارع مصري', image: true },
    { id: 'translate', task: 'translate', icon: '🌐', name: 'ترجمة', desc: 'عربي ↔ إنجليزي', ph: 'حط النص هنا…', translate: true },
    { id: 'summarize', task: 'summarize', icon: '📄', name: 'تلخيص', desc: 'نص طويل → أهم النقاط', ph: 'الصق النص الطويل هنا…' },
    { id: 'code', task: 'code', icon: '💻', name: 'كتابة كود', desc: 'اطلب كود بأي لغة', ph: 'مثال: دالة بايثون ترتب قائمة أسماء عربية', code: true },
    { id: 'video', icon: '🎬', name: 'توليد فيديو', desc: 'وصف بالعربي → مقطع ٣ ثواني', ph: 'مثال: عصفور بيطير فوق النيل وقت الغروب', video: true },
    { id: 'edit', icon: '✂️', name: 'قص وضغط فيديو', desc: 'من موبايلك، من غير ما يطلع منه', edit: true },
    { id: 'subs', icon: '💬', name: 'تفريغ وترجمة', desc: 'كلام الفيديو → نص وملف ترجمة', subs: true }
  ];

  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (m) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m];
    });
  }

  var overlay = null, log = null, input = null, sendBtn = null, state = { tool: null, dir: 'ar2en', busy: false, mode: 'short' };

  function build() {
    var host = document.querySelector('main');
    if (!host) return;
    var strip = el('section', 'ai-strip');
    strip.appendChild(el('h2', 'ai-title', 'أدوات شغالة جوه التطبيق'));
    strip.appendChild(el('p', 'ai-sub', 'مش لينكات: بتشتغل هنا على طول.'));
    var row = el('div', 'ai-cards');
    TOOLS.forEach(function (t) {
      var b = el('button', 'ai-card');
      b.type = 'button';
      b.setAttribute('data-tool', t.id);
      b.innerHTML = '<span class="ai-ico">' + t.icon + '</span><span class="ai-name">' + esc(t.name) +
        '</span><span class="ai-desc">' + esc(t.desc) + '</span>';
      b.addEventListener('click', function () { open(t.id); });
      row.appendChild(b);
    });
    strip.appendChild(row);
    host.insertBefore(strip, host.firstChild);
  }

  function open(id) {
    var t = null;
    TOOLS.forEach(function (x) { if (x.id === id) t = x; });
    if (!t) return;
    state.tool = t;
    state.dir = 'ar2en';
    state.mode = 'short';

    overlay = el('div', 'ai-overlay');
    var head = el('div', 'ai-head');
    var back = el('button', 'icon-btn', '×');
    back.setAttribute('aria-label', 'إغلاق');
    back.addEventListener('click', close);
    head.appendChild(el('div', 'ai-head-title', t.icon + ' ' + t.name));
    head.appendChild(back);

    log = el('div', 'ai-log');
    if (t.translate) {
      var seg = el('div', 'ai-seg');
      var a = el('button', 'ai-seg-btn on', 'عربي → إنجليزي');
      var b = el('button', 'ai-seg-btn', 'إنجليزي → عربي');
      a.addEventListener('click', function () { state.dir = 'ar2en'; a.classList.add('on'); b.classList.remove('on'); });
      b.addEventListener('click', function () { state.dir = 'en2ar'; b.classList.add('on'); a.classList.remove('on'); });
      seg.appendChild(a); seg.appendChild(b);
      log.appendChild(seg);
    }

    if (t.video) {
      var seg2 = el('div', 'ai-seg');
      var s1 = el('button', 'ai-seg-btn on', 'قصير (~٤ ثواني)');
      var s2 = el('button', 'ai-seg-btn', 'طويل (٦ مشاهد)');
      var s3 = el('button', 'ai-seg-btn', 'طويل (٣ مشاهد)');
      s1.addEventListener('click', function () { state.mode = 'short'; s1.classList.add('on'); s2.classList.remove('on'); s3.classList.remove('on'); });
      s2.addEventListener('click', function () { state.mode = 'long'; state.scenes = 6; s2.classList.add('on'); s1.classList.remove('on'); s3.classList.remove('on'); });
      s3.addEventListener('click', function () { state.mode = 'long'; state.scenes = 3; s3.classList.add('on'); s1.classList.remove('on'); s2.classList.remove('on'); });
      seg2.appendChild(s1); seg2.appendChild(s2); seg2.appendChild(s3);
      log.appendChild(seg2);
      log.appendChild(el('div', 'ai-warn', 'الفيديو الطويل ٦ مشاهد وبياخد من رصيدك المجاني انت (مش رصيد مشترك). لو الرصيد خلص، بيترجع تاني بعد يوم.'));
    }

    if (t.subs) {
      buildSubs(log);
      document.body.appendChild(overlay);
      document.body.style.overflow = 'hidden';
      return;
    }

    if (t.edit) {
      buildEdit(log);
      document.body.appendChild(overlay);
      document.body.style.overflow = 'hidden';
      return;
    }

    var foot = el('div', 'ai-foot');
    input = el('textarea', 'ai-input');
    input.rows = 1;
    input.placeholder = t.ph;
    input.addEventListener('input', function () {
      input.style.height = 'auto';
      input.style.height = Math.min(120, input.scrollHeight) + 'px';
    });
    input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); }
    });
    sendBtn = el('button', 'ai-send', 'إرسال');
    sendBtn.type = 'button';
    sendBtn.addEventListener('click', send);
    foot.appendChild(input); foot.appendChild(sendBtn);

    overlay.appendChild(head);
    overlay.appendChild(log);
    overlay.appendChild(foot);
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    setTimeout(function () { input.focus(); }, 120);
  }

  function buildEdit(log) {
    var wrap = el('div', 'ai-edit');
    wrap.appendChild(el('p', 'ai-hint', 'اختار فيديو من موبايلك. الملف بيتعالج على السيرفر وبيرجع لك، ومش بيتخزن عندنا.'));
    var pick = el('input', 'ai-file');
    pick.type = 'file';
    pick.accept = 'video/*';
    wrap.appendChild(pick);
    var info = el('div', 'ai-hint', '');
    var preview = document.createElement('video');
    preview.className = 'ai-video';
    preview.controls = true;
    preview.playsInline = true;
    preview.style.display = 'none';
    wrap.appendChild(info);
    wrap.appendChild(preview);

    var row = el('div', 'ai-row');
    var from = el('input', 'ai-num'); from.type = 'number'; from.min = '0'; from.step = '1'; from.placeholder = 'من (ث)';
    var to = el('input', 'ai-num'); to.type = 'number'; to.min = '0'; to.step = '1'; to.placeholder = 'إلى (ث)';
    row.appendChild(from); row.appendChild(to);
    wrap.appendChild(row);

    var row2 = el('div', 'ai-row');
    var q = el('select', 'ai-num');
    [['720', 'جودة 720p'], ['480', 'جودة 480p (أصغر)'], ['1080', 'جودة 1080p']].forEach(function (o) {
      var op = document.createElement('option'); op.value = o[0]; op.textContent = o[1]; q.appendChild(op);
    });
    row2.appendChild(q);
    wrap.appendChild(row2);

    var btns = el('div', 'ai-row');
    var bComp = el('button', 'ai-send', 'اضغط');
    var bTrim = el('button', 'ai-send', 'اقصص');
    bComp.type = 'button'; bTrim.type = 'button';
    btns.appendChild(bComp); btns.appendChild(bTrim);
    wrap.appendChild(btns);

    var out = el('div', 'ai-edit-out');
    wrap.appendChild(out);
    log.appendChild(wrap);

    var file = null;
    pick.addEventListener('change', function () {
      file = pick.files && pick.files[0];
      if (!file) return;
      info.textContent = 'الملف: ' + file.name + ' — ' + (file.size / 1048576).toFixed(1) + ' ميجا';
      preview.src = URL.createObjectURL(file);
      preview.style.display = 'block';
      preview.onloadedmetadata = function () {
        info.textContent += ' — المدة: ' + Math.round(preview.duration) + 'ث';
        to.placeholder = 'إلى (ث) — أقصى ' + Math.round(preview.duration);
      };
    });

    function run(action) {
      if (!file) { out.textContent = 'اختار فيديو الأول.'; return; }
      bComp.disabled = true; bTrim.disabled = true;
      out.textContent = 'بيتعالج… ممكن ياخد شوية على حسب حجم الفيديو.';
      var qs = 'action=' + action + '&start=' + (from.value || 0) + '&end=' + (to.value || 0) + '&height=' + q.value;
      fetch(API + '/api/media?' + qs, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j.error) { out.textContent = j.error; throw new Error('stop'); }
          var tries = 0;
          return new Promise(function (resolve, reject) {
            var timer = setInterval(function () {
              tries++;
              fetch(API + '/api/video/status?id=' + encodeURIComponent(j.id)).then(function (r) { return r.json(); }).then(function (st) {
                if (st.state === 'done') { clearInterval(timer); resolve(st); }
                else if (st.state === 'error') { clearInterval(timer); reject(new Error(st.error || 'فشل')); }
                else if (tries > 60) { clearInterval(timer); reject(new Error('خد وقت أطول من المتوقع.')); }
                else { out.textContent = 'بيتعالج… (' + Math.round(tries * 3) + 'ث)'; }
              }).catch(function () {});
            }, 3000);
          });
        }).then(function (st) {
          var url = API + st.url;
          out.innerHTML = '';
          var v = document.createElement('video');
          v.className = 'ai-video'; v.controls = true; v.playsInline = true; v.src = url;
          out.appendChild(v);
          var sz = st.info ? (' — ' + (st.info.size / 1048576).toFixed(1) + ' ميجا بدل ' + (st.info.original / 1048576).toFixed(1)) : '';
          out.appendChild(el('div', 'ai-hint', 'خلص' + sz));
          var dl = el('a', 'ai-dl', 'تحميل');
          dl.href = url; dl.setAttribute('download', 'adawat-edited.mp4'); dl.target = '_blank';
          out.appendChild(dl);
        }).catch(function (e) {
          if (e && e.message !== 'stop') out.textContent = e.message || 'حصلت مشكلة.';
        }).then(function () { bComp.disabled = false; bTrim.disabled = false; });
    }
    bComp.addEventListener('click', function () { run('compress'); });
    bTrim.addEventListener('click', function () { run('trim'); });
  }

  function buildSubs(log) {
    var wrap = el('div', 'ai-edit');
    wrap.appendChild(el('p', 'ai-hint', 'اختار فيديو فيه كلام. السيرفر بيطلع الصوت ويفرّغه لنص، وبيرجع لك النص وملف ترجمة .srt. الفيديو نفسه مش بيتخزن عندنا.'));
    var pick = el('input', 'ai-file'); pick.type = 'file'; pick.accept = 'video/*,audio/*';
    wrap.appendChild(pick);
    var go = el('button', 'ai-send', 'فرّغ الكلام');
    go.type = 'button'; go.disabled = true;
    wrap.appendChild(go);
    var out = el('div', 'ai-edit-out');
    wrap.appendChild(out);
    log.appendChild(wrap);
    var file = null;
    pick.addEventListener('change', function () {
      file = pick.files && pick.files[0];
      go.disabled = !file;
      if (file) out.textContent = 'الملف: ' + file.name + ' — ' + (file.size / 1048576).toFixed(1) + ' ميجا';
    });
    go.addEventListener('click', function () {
      if (!file) return;
      go.disabled = true;
      out.textContent = 'بيفرّغ… ممكن ياخد دقيقة على حسب طول الفيديو.';
      fetch(API + '/api/subtitles', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file })
        .then(function (r) { return r.json(); })
        .then(function (j) {
          if (j.error) { out.textContent = j.error; throw new Error('stop'); }
          var tries = 0;
          return new Promise(function (resolve, reject) {
            var timer = setInterval(function () {
              tries++;
              fetch(API + '/api/video/status?id=' + encodeURIComponent(j.id)).then(function (r) { return r.json(); }).then(function (st) {
                if (st.state === 'done') { clearInterval(timer); resolve(st); }
                else if (st.state === 'error') { clearInterval(timer); reject(new Error(st.error || 'فشل')); }
                else if (tries > 80) { clearInterval(timer); reject(new Error('خد وقت أطول من المتوقع.')); }
                else { out.textContent = 'بيفرّغ… (' + Math.round(tries * 3) + 'ث)'; }
              }).catch(function () {});
            }, 3000);
          });
        }).then(function (st) {
          out.innerHTML = '';
          var txt = el('div', 'ai-transcript', (st.info && st.info.text) || '');
          out.appendChild(txt);
          var cp = el('button', 'ai-copy', 'نسخ النص');
          cp.type = 'button';
          cp.addEventListener('click', function () {
            if (navigator.clipboard) navigator.clipboard.writeText(txt.textContent);
            cp.textContent = 'اتنسخ ✓';
          });
          out.appendChild(cp);
          var dl = el('a', 'ai-dl', 'تحميل ملف الترجمة .srt');
          dl.href = API + st.url; dl.setAttribute('download', 'adawat.srt'); dl.target = '_blank';
          out.appendChild(dl);
        }).catch(function (e) {
          if (e && e.message !== 'stop') out.textContent = e.message || 'حصلت مشكلة.';
        }).then(function () { go.disabled = false; });
    });
  }

  function close() {
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
    document.body.style.overflow = '';
  }

  function bubble(kind, text) {
    var b = el('div', 'ai-msg ' + kind);
    if (kind === 'code') {
      var pre = el('pre', 'ai-code');
      pre.textContent = text;
      b.appendChild(pre);
      var cp = el('button', 'ai-copy', 'نسخ الكود');
      cp.type = 'button';
      cp.addEventListener('click', function () {
        var done = function () { cp.textContent = 'اتنسخ ✓'; setTimeout(function () { cp.textContent = 'نسخ الكود'; }, 1600); };
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, done);
        else {
          var ta = document.createElement('textarea'); ta.value = text; document.body.appendChild(ta); ta.select();
          try { document.execCommand('copy'); } catch (e) {} document.body.removeChild(ta); done();
        }
      });
      b.appendChild(cp);
    } else {
      b.textContent = text;
    }
    log.appendChild(b);
    log.scrollTop = log.scrollHeight;
    return b;
  }

  function history() {
    var out = [];
    Array.prototype.forEach.call(log.querySelectorAll('.ai-msg'), function (m) {
      if (m.classList.contains('user')) out.push({ role: 'user', text: m.getAttribute('data-text') || m.textContent });
      else if (m.classList.contains('bot')) out.push({ role: 'assistant', text: m.getAttribute('data-text') || m.textContent });
    });
    return out;
  }

  /* ---------- توليد الفيديو مباشرة من المتصفح (رصيد كل مستخدم لوحده) ---------- */
  var HF = 'https://upsampler-wan-2-2-14b-text-to-video.hf.space';
  var HF_FN = 'generate_video';
  var HF_NEG = '色调艳丽, 过曝, 静态, 细节模糊不清, 字幕, 风格, 作品, 画作, 画面, 静止, 整体发灰, 最差质量, 低质量, 模糊';

  function hfSubmit(prompt) {
    return fetch(HF + '/gradio_api/call/' + HF_FN, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ data: [prompt, '16:9 (832x480)', 4, HF_NEG, 3.5, 1, 1, 42, true] })
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (!j || !j.event_id) throw new Error('الخدمة رفضت الطلب.');
      return j.event_id;
    });
  }

  function hfWait(eid) {
    return fetch(HF + '/gradio_api/call/' + HF_FN + '/' + eid, { headers: { Accept: 'text/event-stream' } })
      .then(function (r) {
        if (!r.body || !r.body.getReader) throw new Error('مش قادر أتابع التوليد.');
        var reader = r.body.getReader();
        var dec = new TextDecoder();
        var buf = '';
        return new Promise(function (resolve, reject) {
          function pump() {
            reader.read().then(function (res) {
              if (res.done) { reject(new Error('الخدمة قفلت الاتصال.')); return; }
              buf += dec.decode(res.value, { stream: true });
              if (/event:\s*error/.test(buf)) { reject(new Error('الرصيد المجاني للفيديو خلص. بيترجع تاني بعد يوم.')); return; }
              var m = buf.match(/"url"\s*:\s*"([^"]+\.mp4)"/);
              if (m) {
                resolve(m[1].replace(/\\u0026/g, '&').replace(/\\/g, ''));
                return;
              }
              pump();
            }).catch(reject);
          }
          pump();
        });
      });
  }

  function hfVideo(prompt, onTick) {
    var started = Date.now();
    var timer = setInterval(function () { if (onTick) onTick(Math.round((Date.now() - started) / 1000)); }, 3000);
    return hfSubmit(prompt)
      .then(function (eid) { return hfWait(eid); })
      .then(function (u) { clearInterval(timer); return u; }, function (e) { clearInterval(timer); throw e; });
  }

  function showVideo(holder, url, name) {
    var v = document.createElement('video');
    v.className = 'ai-video';
    v.controls = true; v.playsInline = true; v.preload = 'metadata';
    v.src = url;
    holder.appendChild(v);
    var dl = el('a', 'ai-dl', 'تحميل الفيديو');
    dl.href = url; dl.setAttribute('download', name || 'adawat-video.mp4'); dl.target = '_blank';
    holder.appendChild(dl);
  }

  function send() {
    if (state.busy || !state.tool) return;
    var text = (input.value || '').trim();
    if (!text) return;
    var t = state.tool;
    input.value = '';
    input.style.height = 'auto';
    var userMsg = bubble('user', text);
    userMsg.setAttribute('data-text', text);

    if (t.video && state.mode === 'long') {
      state.busy = true;
      sendBtn.disabled = true;
      var lh = bubble('bot', 'بجهّز المشاهد…');
      var box = el('div', 'ai-scenes');
      lh.appendChild(box);
      var urls = [];
      var missing = [];
      var setHead = function (txt) { if (lh.firstChild && lh.firstChild.nodeType === 3) lh.firstChild.nodeValue = txt; };
      fetch(API + '/api/plan', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idea: text, scenes: state.scenes || 6 })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (!j || !j.prompts || !j.prompts.length) throw new Error('مش قادر أجهّز المشاهد.');
        var prompts = j.prompts;
        box.innerHTML = prompts.map(function (p, i) {
          return '<div class="ai-scene waiting" data-i="' + i + '"><b>· المشهد ' + (i + 1) + '</b><span>' + p + '</span></div>';
        }).join('');
        var chain = Promise.resolve();
        prompts.forEach(function (p, i) {
          chain = chain.then(function () {
            var row = box.querySelector('[data-i="' + i + '"]');
            var setRow = function (cls, mark) { if (row) { row.className = 'ai-scene ' + cls; row.querySelector('b').textContent = mark + ' المشهد ' + (i + 1); } };
            setRow('working', '⏳');
            setHead('بيتولّد: المشهد ' + (i + 1) + ' من ' + prompts.length);
            return hfVideo(p, function (s) {
              setHead('بيتولّد: المشهد ' + (i + 1) + ' من ' + prompts.length + ' (' + s + 'ث)');
            }).then(function (u) {
              urls.push(u);
              setRow('done', '✓');
            }, function () {
              missing.push(i + 1);
              setRow('failed', '✕');
            });
          });
        });
        return chain;
      }).then(function () {
        if (urls.length < 2) throw new Error('مشهد واحد بس اللي اتولّد.');
        setHead('بلزق المشاهد في فيديو واحد…');
        return fetch(API + '/api/stitch', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ urls: urls })
        }).then(function (r) { return r.json(); }).then(function (j) {
          if (!j || !j.id) throw new Error('مش قادر ألزق المشاهد.');
          var tries = 0;
          return new Promise(function (resolve, reject) {
            var timer = setInterval(function () {
              tries++;
              fetch(API + '/api/video/status?id=' + encodeURIComponent(j.id)).then(function (r) { return r.json(); }).then(function (st) {
                if (st.state === 'done') { clearInterval(timer); resolve(st); }
                else if (st.state === 'error') { clearInterval(timer); reject(new Error(st.error || 'فشل اللزق')); }
                else if (tries > 40) { clearInterval(timer); reject(new Error('اللزق خد وقت أطول من المتوقع.')); }
              }).catch(function () {});
            }, 3000);
          });
        });
      }).then(function (st) {
        setHead(missing.length ? ('خلص، بس مشاهد ناقصة: ' + missing.join(', ')) : ('خلص الفيديو ✓ (' + urls.length + ' مشاهد)'));
        showVideo(lh, API + st.url, 'adawat-long.mp4');
      }).catch(function (e) {
        setHead('بجرّب عن طريق السيرفر…');
        return fetch(API + '/api/longvideo', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ idea: text, scenes: state.scenes || 6 })
        }).then(function (r) { return r.json(); }).then(function (j) {
          if (!j || j.error) throw new Error((j && j.error) || 'حصلت مشكلة.');
          var tries = 0;
          return new Promise(function (resolve, reject) {
            var timer = setInterval(function () {
              tries++;
              fetch(API + '/api/video/status?id=' + encodeURIComponent(j.id)).then(function (r) { return r.json(); }).then(function (st) {
                (st.scenes || []).forEach(function (sc) {
                  var row = box.querySelector('[data-i="' + (sc.n - 1) + '"]');
                  if (!row) return;
                  var mark = sc.state === 'done' ? '✓' : (sc.state === 'failed' ? '✕' : (sc.state === 'working' ? '⏳' : '·'));
                  row.className = 'ai-scene ' + sc.state;
                  row.querySelector('b').textContent = mark + ' المشهد ' + sc.n;
                });
                if (st.state === 'done') { clearInterval(timer); resolve(st); }
                else if (st.state === 'error') { clearInterval(timer); reject(new Error(st.error || 'فشل التوليد')); }
                else if (tries > 200) { clearInterval(timer); reject(new Error('خد وقت أطول من المتوقع. جرّب تاني.')); }
              }).catch(function () {});
            }, 5000);
          });
        }).then(function (st) {
          setHead('خلص الفيديو ✓');
          showVideo(lh, API + st.url, 'adawat-long.mp4');
        });
      }).catch(function (e) {
        setHead((e && e.message) || 'حصلت مشكلة.');
      }).then(function () { state.busy = false; sendBtn.disabled = false; });
      return;
    }

    if (t.video) {
      state.busy = true;
      sendBtn.disabled = true;
      var vh = bubble('bot', 'بيتولّد… ممكن ياخد دقيقة');
      var setVh = function (txt) { if (vh.firstChild && vh.firstChild.nodeType === 3) vh.firstChild.nodeValue = txt; };
      hfVideo(text, function (s) { setVh('بيتولّد… استنى شوية (' + s + 'ث)'); }).then(function (url) {
        vh.textContent = '';
        showVideo(vh, url, 'adawat-video.mp4');
      }).catch(function () {
        setVh('بنجرّب طريقة تانية…');
        return fetch(API + '/api/video', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ prompt: text })
        }).then(function (r) { return r.json(); }).then(function (j) {
          if (!j || j.error) throw new Error((j && j.error) || 'حصلت مشكلة.');
          var tries = 0;
          return new Promise(function (resolve, reject) {
            var timer = setInterval(function () {
              tries++;
              fetch(API + '/api/video/status?id=' + encodeURIComponent(j.id)).then(function (r) { return r.json(); }).then(function (st) {
                if (st.state === 'done') { clearInterval(timer); resolve(API + st.url); }
                else if (st.state === 'error') { clearInterval(timer); reject(new Error(st.error || 'فشل التوليد')); }
                else if (tries > 75) { clearInterval(timer); reject(new Error('خد وقت أطول من المتوقع. جرّب تاني.')); }
                else setVh('بيتولّد… استنى شوية (' + Math.round(tries * 4) + 'ث)');
              }).catch(function () {});
            }, 4000);
          });
        }).then(function (url) { vh.textContent = ''; showVideo(vh, url, 'adawat-video.mp4'); });
      }).catch(function (e) {
        vh.textContent = (e && e.message) || 'حصلت مشكلة.';
      }).then(function () { state.busy = false; sendBtn.disabled = false; });
      return;
    }

    if (t.image) {
      state.busy = true;
      sendBtn.disabled = true;
      var holder = bubble('bot', 'بجهّز الصورة… ممكن تاخد ثانية');
      fetch(API + '/api/image', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: text })
      }).then(function (r) { return r.json(); }).then(function (j) {
        if (j.error) { holder.textContent = j.error; return; }
        holder.textContent = '';
        var img = new Image();
        img.className = 'ai-img';
        img.alt = text;
        var dl = el('a', 'ai-dl', 'تحميل الصورة');
        dl.href = j.url; dl.target = '_blank'; dl.rel = 'noopener';
        img.onload = function () { log.scrollTop = log.scrollHeight; };
        img.onerror = function () {
          holder.textContent = '';
          holder.appendChild(el('div', 'ai-warn', 'خدمة الصور مزنوقة دلوقتي (بتسمح بصورة واحدة كل ٤٥ ثانية). استنى نص دقيقة وجرّب تاني.'));
          var again = el('button', 'ai-dl', 'جرّب تاني');
          again.type = 'button';
          again.addEventListener('click', function () {
            again.disabled = true;
            again.textContent = 'بنجرّب…';
            fetch(API + '/api/image', {
              method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ prompt: text })
            }).then(function (r) { return r.json(); }).then(function (jj) {
              if (!jj || !jj.url) return;
              img.src = jj.url;
              dl.href = jj.url;
              holder.textContent = '';
              holder.appendChild(img);
              holder.appendChild(dl);
            }).catch(function () {}).then(function () { again.disabled = false; again.textContent = 'جرّب تاني'; });
          });
          holder.appendChild(again);
        };
        img.src = j.url;
        holder.appendChild(img);
        holder.appendChild(dl);
      }).catch(function () { holder.textContent = 'مشكلة في الاتصال.'; })
        .then(function () { state.busy = false; sendBtn.disabled = false; });
      return;
    }

    var payload = text;
    if (t.translate) payload = state.dir === 'ar2en' ? ('ترجم للانجليزي: ' + text) : ('ترجم للعربي: ' + text);

    var msgs = history();
    if (msgs.length) msgs[msgs.length - 1] = { role: 'user', text: payload };

    state.busy = true;
    sendBtn.disabled = true;
    var thinking = bubble('bot thinking', 'بيفكر…');
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 60000) : null;

    fetch(API + '/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ task: t.task || 'chat', messages: msgs }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (r) { return r.json(); }).then(function (j) {
      if (timer) clearTimeout(timer);
      if (thinking.parentNode) thinking.parentNode.removeChild(thinking);
      if (j.error) { bubble('bot err', j.error); return; }
      if (t.code) {
        var m = String(j.text || '').match(/```[a-zA-Z0-9+#-]*\n?([\s\S]*?)```/);
        var code = m ? m[1].trim() : String(j.text || '');
        var rest = m ? String(j.text).replace(m[0], '').trim() : '';
        if (code) bubble('code', code);
        if (rest) bubble('bot', rest);
      } else {
        bubble('bot', j.text);
      }
    }).catch(function (e) {
      if (timer) clearTimeout(timer);
      if (thinking.parentNode) thinking.parentNode.removeChild(thinking);
      bubble('bot err', e && e.name === 'AbortError' ? 'الرد اتأخر. جرّب تاني.' : 'مشكلة في الاتصال بالسيرفر.');
    }).then(function () { state.busy = false; sendBtn.disabled = false; });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', build);
  else build();
})();
