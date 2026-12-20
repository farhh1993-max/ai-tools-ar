'use strict';
const http = require('http');
const fs = require('fs');
const os = require('os');
const { spawnSync } = require('child_process');
const path = require('path');
const { URL } = require('url');

const PORT = process.env.PORT || 10000;
const ROOT = __dirname;
const GEMINI_KEY = process.env.GEMINI_API_KEY || '';
const GROQ_KEY = process.env.GROQ_API_KEY || '';
const HF_TOKEN = process.env.HF_TOKEN || '';
const HF_SPACE = process.env.HF_SPACE || 'upsampler-wan-2-2-14b-text-to-video';
const HF_FN = process.env.HF_FN || 'generate_video';
let FFMPEG = 'ffmpeg';
try { FFMPEG = require('ffmpeg-static') || 'ffmpeg'; } catch (e) { /* system ffmpeg */ }
const GEMINI_MODEL = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';

/* ---------- limits ---------- */
const PER_MIN = Number(process.env.RL_PER_MIN || 6);
const PER_HOUR = Number(process.env.RL_PER_HOUR || 40);
const GLOBAL_DAY = Number(process.env.RL_GLOBAL_DAY || 600);

const hits = new Map();           // ip -> {min:[ts], hour:[ts]}
let globalDay = { day: dayKey(), n: 0 };
function dayKey() { return new Date().toISOString().slice(0, 10); }

function allow(ip) {
  const now = Date.now();
  if (globalDay.day !== dayKey()) globalDay = { day: dayKey(), n: 0 };
  if (globalDay.n >= GLOBAL_DAY) return { ok: false, msg: 'خلص الحد اليومي للتطبيق. جرّب بكرة.' };
  let rec = hits.get(ip);
  if (!rec) { rec = { min: [], hour: [] }; hits.set(ip, rec); }
  rec.min = rec.min.filter(t => now - t < 60000);
  rec.hour = rec.hour.filter(t => now - t < 3600000);
  if (rec.min.length >= PER_MIN) return { ok: false, msg: 'بسرعة كده! استنى دقيقة وجرّب تاني.' };
  if (rec.hour.length >= PER_HOUR) return { ok: false, msg: 'وصلت لحد الاستخدام في الساعة. جرّب بعد شوية.' };
  rec.min.push(now); rec.hour.push(now); globalDay.n++;
  return { ok: true };
}

/* ---------- helpers ---------- */
const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8', '.png': 'image/png',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.apk': 'application/vnd.android.package-archive',
  '.txt': 'text/plain; charset=utf-8', '.md': 'text/plain; charset=utf-8'
};

function send(res, code, body, type) {
  const data = typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body);
  res.writeHead(code, {
    'Content-Type': type || 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
    'Cache-Control': 'no-store'
  });
  res.end(data);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => {
      size += c.length;
      if (size > (limit || 200000)) { reject(new Error('too_large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); }
      catch (e) { reject(new Error('bad_json')); }
    });
    req.on('error', reject);
  });
}

function readRaw(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = []; let size = 0;
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too_large')); req.destroy(); return; } chunks.push(c); });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
  });
}

function ipOf(req) {
  const f = (req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  return f || req.socket.remoteAddress || 'unknown';
}

/* ---------- prompts ---------- */
const SYS = {
  chat: 'أنت مساعد مصري ودود وبسيط. رد بالعربي الفصيح المبسط أو بالعامية المصرية حسب سؤال المستخدم، وردودك قصيرة ومفيدة.',
  translate: 'أنت مترجم محترف. ترجم النص اللي هيجي لك ترجمة دقيقة وطبيعية، واكتب الترجمة بس من غير أي شرح أو تعليق.',
  summarize: 'أنت تلخّص النصوص. لخّص النص في نقاط قصيرة بالعربي، أهم ٥ نقاط على الأكثر، من غير مقدمات.',
  code: 'أنت مبرمج خبير. اكتب الكود المطلوب كامل وجاهز للتشغيل، واشرح باختصار بالعربي بعد الكود. حط الكود بين ```.',
  image: 'You turn a user description (often Arabic) into ONE short English text-to-image prompt. Rules: put the main subject first, keep only the details the user actually said, never add new objects, places or moods, never change who or what is in the scene, at most 15 words, no quotes, no explanation. Output the prompt only.'
};

/* ---------- المزوّد الأساسي: Groq (مجاني، من غير كارت) ---------- */
const GROQ_MODELS = ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant', 'openai/gpt-oss-20b', 'qwen/qwen3-32b'];

async function groqText(system, user, json) {
  if (!GROQ_KEY) return '';
  for (const model of GROQ_MODELS) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25000);
    try {
      const body = {
        model,
        messages: [{ role: 'system', content: system }, { role: 'user', content: String(user).slice(0, 6000) }],
        temperature: 0.7,
        max_tokens: 1200
      };
      if (json) body.response_format = { type: 'json_object' };
      const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + GROQ_KEY },
        body: JSON.stringify(body),
        signal: ctrl.signal
      });
      const j = await r.json().catch(() => ({}));
      const text = r.ok && j.choices && j.choices[0] && j.choices[0].message
        ? String(j.choices[0].message.content || '').trim() : '';
      if (text) return text;
    } catch (e) {
      /* جرّب الموديل اللي بعده */
    } finally { clearTimeout(timer); }
  }
  return '';
}

async function groq(task, messages) {
  const sys = SYS[task] || SYS.chat;
  const last = messages.length ? String(messages[messages.length - 1].text || '') : '';
  const before = messages.slice(0, -1)
    .map(m => (m.role === 'assistant' ? 'المساعد: ' : 'المستخدم: ') + m.text).join('\n');
  const user = before ? before + '\nالمستخدم: ' + last : last;
  const text = await groqText(sys, user, false);
  if (text) return { text, model: 'groq' };
  return { error: 'حصلت مشكلة عند المزوّد. جرّب تاني.' };
}

/* الموزّع: Groq الأول، ولو وقع نروح لـ Gemini، ولو الاتنين وقعوا نرجّع الخطأ */
async function llm(task, messages) {
  const g = await groq(task, messages);
  if (!g.error) return g;
  const m = await gemini(task, messages);
  if (!m.error) return m;
  return { error: m.error || g.error };
}

async function gemini(task, messages) {
  if (!GEMINI_KEY) return { error: 'مفيش مفتاح مضبوط على السيرفر.' };
  const sys = SYS[task] || SYS.chat;
  const contents = messages.map(m => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] }));
  const body = {
    systemInstruction: { parts: [{ text: sys }] },
    contents,
    generationConfig: { temperature: task === 'code' ? 0.3 : 0.8, maxOutputTokens: task === 'summarize' ? 900 : 1400 }
  };
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY },
      body: JSON.stringify(body),
      signal: ctrl.signal
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) {
      const m = (j && j.error && j.error.message) || ('HTTP ' + r.status);
      return { error: /quota|rate/i.test(m) ? 'الحد المجاني خلص دلوقتي. جرّب بعد شوية.' : ('حصلت مشكلة عند المزوّد: ' + m.slice(0, 120)) };
    }
    const cand = j.candidates && j.candidates[0];
    const text = cand && cand.content && cand.content.parts ? cand.content.parts.map(p => p.text || '').join('') : '';
    if (!text) return { error: 'مفيش رد من الموديل. جرّب صياغة تانية.' };
    return { text };
  } catch (e) {
    return { error: e.name === 'AbortError' ? 'الموديل اتأخر في الرد. جرّب تاني.' : 'مشكلة في الاتصال بالمزوّد.' };
  } finally { clearTimeout(timer); }
}

/* ---------- video jobs ---------- */
const jobs = new Map();   // id -> {state, buf, error, ts}
const MAX_JOBS = 12;

function newJob() {
  const id = Math.random().toString(36).slice(2) + Date.now().toString(36);
  jobs.set(id, { state: 'working', ts: Date.now() });
  if (jobs.size > MAX_JOBS) {
    const oldest = [...jobs.entries()].sort((a, b) => a[1].ts - b[1].ts)[0];
    if (oldest) jobs.delete(oldest[0]);
  }
  return id;
}

let HF_ANON = false;   // لو مفتاح HF اترفض أو رصيده خلص، بنكمّل كزائر (السبيس بيسمح بحد مجاني للزوار)

async function hfCall(path, body, anon) {
  const useAnon = anon === undefined ? HF_ANON : anon;
  const headers = {};
  if (body) headers['Content-Type'] = 'application/json';
  if (!useAnon && HF_TOKEN) headers.Authorization = 'Bearer ' + HF_TOKEN;
  const r = await fetch(`https://${HF_SPACE}.hf.space/gradio_api/call/${HF_FN}${path}`, {
    method: body ? 'POST' : 'GET',
    headers,
    body: body ? JSON.stringify(body) : undefined
  });
  return r.text();
}

/* يشغّل الطلب كامل (إرسال + متابعة + تنزيل): الأول بالمفتاح، ولو فشل يعيده كزائر */
async function hfGenerate(data) {
  const modes = HF_ANON || !HF_TOKEN ? [true] : [false, true];
  let last = 'timeout';
  for (const anon of modes) {
    let eid = '';
    try {
      const sub = await hfCall('', { data }, anon);
      eid = (JSON.parse(sub) || {}).event_id || '';
    } catch (e) { eid = ''; }
    if (!eid) { last = 'refused'; continue; }
    const deadline = Date.now() + 300000;
    while (Date.now() < deadline) {
      await new Promise(r => setTimeout(r, 5000));
      const txt = await hfCall('/' + eid, undefined, anon);
      if (/event: error/.test(txt)) { last = 'error'; break; }
      const m = txt.match(/"url"\s*:\s*"([^"]+\.mp4)"/);
      if (m) {
        const fileUrl = m[1].replace(/\\u0026/g, '&').replace(/\\/g, '');
        const res = await fetch(fileUrl, anon ? {} : { headers: { Authorization: 'Bearer ' + HF_TOKEN } });
        if (!res.ok) { last = 'download ' + res.status; break; }
        if (anon) HF_ANON = true;
        return Buffer.from(await res.arrayBuffer());
      }
    }
  }
  if (last === 'error') throw new Error('خلص رصيد الفيديو المجاني النهاردة. بيترجع تاني بعد يوم.');
  if (last === 'refused') throw new Error('المزوّد رفض الطلب.');
  if (last.indexOf('download') === 0) throw new Error('مش قادر أجيب الفيديو.');
  throw new Error('التوليد خد وقت أطول من المتوقع. جرّب تاني.');
}

async function makeVideo(jobId, prompt) {
  const job = jobs.get(jobId);
  try {
    if (!HF_TOKEN) throw new Error('مفتاح Hugging Face مش مضبوط.');
    let p = prompt;
    // الوصف بالعربي: نترجمه للإنجليزي الأول عشان الموديل يفهمه أحسن
    if (/[\u0600-\u06FF]/.test(prompt) && (GROQ_KEY || GEMINI_KEY)) {
      const tr = await llm('translate', [{ role: 'user', text: 'Translate to English for a video model: ' + prompt }]);
      if (tr && tr.text) p = tr.text.replace(/^["']|["']$/g, '').trim();
    }
    const data = [p, '16:9 (832x480)', 4, NEG_PROMPT, 3.5, 1, 1, 42, true];
    const buf = await hfGenerate(data);
    if (buf.length > 20 * 1024 * 1024) throw new Error('الفيديو كبير أوي.');
    job.buf = buf; job.state = 'done'; job.ts = Date.now();
  } catch (e) {
    job.state = 'error'; job.error = (e && e.message) || 'حصلت مشكلة.'; job.ts = Date.now();
  }
}


/* ---------- مشاهد الفيديو الطويل ---------- */
async function planScenes(idea, n) {
  const SHOTS = ['wide establishing shot', 'medium shot, the subject in motion', 'close-up detail', 'wide shot, golden hour light', 'medium shot, different angle', 'final wide shot at dusk'];
  const fallback = () => Array.from({ length: n }, (_, i) => idea + ', ' + SHOTS[i % SHOTS.length] + ', cinematic');
  const instruction = 'You write prompts for a text-to-video model. Return ONLY a JSON array of ' + n + ' short English scene prompts that together tell the user idea as one continuous short film. Each prompt under 20 words, cinematic, no numbering, no text overlays.';
  const parse = (txt) => {
    try {
      const s = String(txt || '').replace(/```json|```/g, '').trim();
      const arr = JSON.parse(s);
      if (Array.isArray(arr) && arr.length) return arr.slice(0, n).map(String);
    } catch (e) {}
    return null;
  };
  if (GROQ_KEY) {
    const got = parse(await groqText(instruction, idea, true));
    if (got) return got;
  }
  if (!GEMINI_KEY) return fallback();
  try {
    const body = {
      systemInstruction: { parts: [{ text: 'You write prompts for a text-to-video model. Return ONLY a JSON array of ' + n + ' short English scene prompts that together tell the user idea as one continuous short film. Each prompt under 20 words, cinematic, no numbering, no text overlays.' }] },
      contents: [{ role: 'user', parts: [{ text: idea }] }],
      generationConfig: { temperature: 0.7, responseMimeType: 'application/json', maxOutputTokens: 900 }
    };
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 15000);
    const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': GEMINI_KEY }, body: JSON.stringify(body), signal: ctrl.signal
    });
    clearTimeout(t);
    const j = await r.json();
    const txt = j.candidates && j.candidates[0] && j.candidates[0].content.parts.map(p => p.text || '').join('');
    const arr = JSON.parse(txt);
    if (Array.isArray(arr) && arr.length) return arr.slice(0, n).map(String);
  } catch (e) {}
  return fallback();
}

const NEG_PROMPT = '色调艳丽, 过曝, 静态, 细节模糊不清, 字幕, 风格, 作品, 画作, 画面, 静止, 整体发灰, 最差质量, 低质量, 模糊';

async function renderScene(prompt) {
  const data = [prompt, '16:9 (832x480)', 4, NEG_PROMPT, 3.5, 1, 1, 42, true];
  return hfGenerate(data);
}

function stitch(buffers) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adawat-'));
  const files = [];
  buffers.forEach((b, i) => {
    const f = path.join(dir, 'p' + String(i).padStart(3, '0') + '.mp4');
    fs.writeFileSync(f, b);
    files.push(f);
  });
  const list = path.join(dir, 'list.txt');
  fs.writeFileSync(list, files.map(f => "file '" + f + "'").join('\n'));
  const out = path.join(dir, 'out.mp4');
  let r = spawnSync(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', out], { timeout: 120000 });
  if (r.status !== 0 || !fs.existsSync(out)) {
    r = spawnSync(FFMPEG, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-an', out], { timeout: 240000 });
  }
  if (!fs.existsSync(out)) throw new Error('مش قادر ألزق المشاهد.');
  const buf = fs.readFileSync(out);
  try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  return buf;
}

async function makeLongVideo(jobId, idea, n) {
  const job = jobs.get(jobId);
  try {
    if (!HF_TOKEN) throw new Error('مفتاح Hugging Face مش مضبوط.');
    let english = idea;
    if (/[\u0600-\u06FF]/.test(idea) && (GROQ_KEY || GEMINI_KEY)) {
      const tr = await llm('translate', [{ role: 'user', text: 'Translate to English, keep it short: ' + idea }]);
      if (tr && tr.text) english = tr.text.trim();
    }
    const fallback = Array.from({ length: n }, (_, i) => english + ', shot ' + (i + 1) + ', cinematic');
    const prompts = (await Promise.race([
      planScenes(english, n),
      new Promise(r => setTimeout(() => r(null), 22000))
    ])) || fallback;
    job.scenes = prompts.map((p, i) => ({ n: i + 1, prompt: p, state: 'waiting' }));
    job.total = job.scenes.length;
    job.state = 'working';
    const bufs = [];
    const missing = [];
    for (let i = 0; i < job.scenes.length; i++) {
      const sc = job.scenes[i];
      sc.state = 'working'; job.current = sc.n;
      let ok = false;
      for (let attempt = 0; attempt < 2 && !ok; attempt++) {
        try {
          bufs.push(await renderScene(sc.prompt));
          sc.state = 'done';
          ok = true;
        } catch (e) {
          sc.lastError = String((e && e.message) || e).slice(0, 80);
          if (attempt === 0) await new Promise(r => setTimeout(r, 4000));
        }
      }
      if (!ok) { sc.state = 'failed'; missing.push(sc.n); }
      job.done = bufs.length;
      job.ts = Date.now();
    }
    if (!bufs.length) throw new Error('مفيش مشهد اتولّد. جرّب تاني بعد شوية.');
    job.buf = stitch(bufs);
    job.missing = missing;
    job.state = 'done';
    job.ts = Date.now();
  } catch (e) {
    job.state = 'error'; job.error = (e && e.message) || 'حصلت مشكلة.'; job.ts = Date.now();
  }
}

/* ---------- قص وضغط الفيديو ---------- */
function ff(args, timeout) {
  return spawnSync(FFMPEG, args, { timeout: timeout || 180000 });
}

async function makeMedia(jobId, buf, opts) {
  const job = jobs.get(jobId);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adawat-m-'));
  const input = path.join(dir, 'in.mp4');
  const output = path.join(dir, 'out.mp4');
  try {
    fs.writeFileSync(input, buf);
    job.state = 'working';
    let args;
    if (opts.action === 'trim') {
      const start = Math.max(0, Number(opts.start) || 0);
      const end = Number(opts.end) || 0;
      args = ['-y', '-ss', String(start)];
      if (end > start) args = args.concat(['-to', String(end)]);
      args = args.concat(['-i', input, '-c', 'copy', output]);
      let r = ff(args);
      if (r.status !== 0 || !fs.existsSync(output)) {
        args = ['-y', '-ss', String(start)];
        if (end > start) args = args.concat(['-to', String(end)]);
        args = args.concat(['-i', input, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '26', '-c:a', 'aac', output]);
        r = ff(args);
      }
    } else {
      const h = Math.min(1080, Math.max(240, Number(opts.height) || 720));
      args = ['-y', '-i', input, '-vf', "scale='min(" + h + ",iw)':-2", '-c:v', 'libx264', '-preset', 'veryfast',
        '-crf', String(Math.min(34, Math.max(20, Number(opts.crf) || 28))), '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', output];
    }
    const r = ff(args);
    if (r.status !== 0 || !fs.existsSync(output)) throw new Error('مش قادر أعالج الفيديو ده. جرّب ملف أصغر أو صيغة mp4.');
    const out = fs.readFileSync(output);
    job.buf = out; job.state = 'done'; job.ts = Date.now();
    job.info = { size: out.length, original: buf.length };
  } catch (e) {
    job.state = 'error'; job.error = (e && e.message) || 'حصلت مشكلة.'; job.ts = Date.now();
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  }
}

/* ---------- تفريغ صوتي وترجمة (Groq Whisper) ---------- */
async function makeSubtitles(jobId, buf) {
  const job = jobs.get(jobId);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'adawat-s-'));
  const input = path.join(dir, 'in');
  const audio = path.join(dir, 'a.mp3');
  try {
    fs.writeFileSync(input, buf);
    job.state = 'working';
    const r = ff(['-y', '-i', input, '-vn', '-ac', '1', '-ar', '16000', '-b:a', '64k', audio]);
    if (r.status !== 0 || !fs.existsSync(audio)) throw new Error('مش قادر أطلع الصوت من الفيديو ده.');
    if (!GROQ_KEY) throw new Error('خدمة التفريغ مش مضبوطة على السيرفر.');
    const form = new FormData();
    form.append('file', new Blob([fs.readFileSync(audio)], { type: 'audio/mpeg' }), 'audio.mp3');
    form.append('model', process.env.GROQ_STT_MODEL || 'whisper-large-v3-turbo');
    form.append('response_format', 'verbose_json');
    const gr = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: 'Bearer ' + GROQ_KEY }, body: form
    });
    const gj = await gr.json().catch(() => ({}));
    if (!gr.ok) {
      const m = (gj && gj.error && gj.error.message) || ('HTTP ' + gr.status);
      throw new Error(/rate|quota/i.test(m) ? 'خدمة التفريغ مشغولة دلوقتي. جرّب بعد شوية.' : ('مشكلة عند مزوّد التفريغ: ' + String(m).slice(0, 100)));
    }
    const text = String(gj.text || '').trim();
    if (!text) throw new Error('مفيش كلام مسموع في الفيديو ده.');
    const segs = Array.isArray(gj.segments) ? gj.segments : [];
    const srt = segs.length ? segs.map((s, i) =>
      (i + 1) + '\n' + srtTime(s.start) + ' --> ' + srtTime(s.end) + '\n' + String(s.text || '').trim() + '\n'
    ).join('\n') : '1\n00:00:00,000 --> 00:00:05,000\n' + text + '\n';
    job.buf = Buffer.from(srt, 'utf8');
    job.state = 'done';
    job.ts = Date.now();
    job.info = { text, srt: true, chars: text.length, segments: segs.length };
  } catch (e) {
    job.state = 'error'; job.error = (e && e.message) || 'حصلت مشكلة.'; job.ts = Date.now();
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) {}
  }
}

function srtTime(sec) {
  const s = Math.max(0, Number(sec) || 0);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = Math.floor(s % 60), ms = Math.round((s - Math.floor(s)) * 1000);
  const p = (n, w) => String(n).padStart(w, '0');
  return p(h, 2) + ':' + p(m, 2) + ':' + p(ss, 2) + ',' + p(ms, 3);
}

/* ---------- static ---------- */
function serveStatic(req, res, pathname) {
  let rel = decodeURIComponent(pathname);
  if (rel === '/' ) rel = '/index.html';
  const file = path.join(ROOT, rel);
  if (!file.startsWith(ROOT)) { send(res, 403, { error: 'forbidden' }); return; }
  if (/^\/(server\.js|package(-lock)?\.json|\.git)/.test(rel)) { send(res, 404, { error: 'not found' }); return; }
  fs.readFile(file, (err, data) => {
    if (err) { send(res, 404, 'Not found', 'text/plain; charset=utf-8'); return; }
    const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'public, max-age=60' });
    res.end(data);
  });
}

/* ---------- router ---------- */
const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const p = u.pathname;

  if (req.method === 'OPTIONS') { send(res, 204, ''); return; }

  if (p === '/api/health') { send(res, 200, { ok: true, v: 'api-8', text: GROQ_KEY ? 'groq' : 'gemini', gemini: !!GEMINI_KEY, groq: !!GROQ_KEY, hf: !!HF_TOKEN, space: HF_SPACE, model: GEMINI_MODEL }); return; }

  if (p.startsWith('/api/')) {
    const gate = allow(ipOf(req));
    if (!gate.ok) { send(res, 429, { error: gate.msg }); return; }

    if (p === '/api/ai' && req.method === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { send(res, 400, { error: 'طلب غير صالح' }); return; }
      const task = String(body.task || 'chat');
      const msgs = Array.isArray(body.messages) ? body.messages.slice(-12) : [];
      const clean = msgs
        .filter(m => m && typeof m.text === 'string' && m.text.trim())
        .map(m => ({ role: m.role === 'assistant' ? 'assistant' : 'user', text: String(m.text).slice(0, 6000) }));
      if (!clean.length) { send(res, 400, { error: 'اكتب حاجة الأول' }); return; }
      const out = await llm(['chat', 'translate', 'summarize', 'code'].includes(task) ? task : 'chat', clean);
      send(res, out.error ? 502 : 200, out);
      return;
    }

    if (p === '/api/image' && req.method === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { send(res, 400, { error: 'طلب غير صالح' }); return; }
      const prompt = String(body.prompt || '').slice(0, 500).trim();
      if (!prompt) { send(res, 400, { error: 'اكتب وصف الصورة' }); return; }
      // الوصف بالعربي: نترجمه لإنجليزي الأول، لأن موديل الصور مش بيفهم العربي
      let english = prompt;
      if (/[\u0600-\u06FF]/.test(prompt)) {
        const tr = await llm('image', [{ role: 'user', text: prompt }]);
        if (tr && tr.text) {
          const cleaned = String(tr.text).replace(/\n+/g, ' ').replace(/^["'«»\s]+|[ "'«»\s]+$/g, '').trim();
          if (cleaned.length > 3) english = cleaned.slice(0, 400);
        }
      }
      const seed = Math.floor(Math.random() * 1000000);
      const url = 'https://image.pollinations.ai/prompt/' + encodeURIComponent(english) +
        '?width=768&height=768&nologo=true&seed=' + seed + '&model=flux';
      send(res, 200, { url, prompt, english });
      return;
    }

    if (p === '/api/subtitles' && req.method === 'POST') {
      let buf;
      try { buf = await readRaw(req, 60 * 1024 * 1024); } catch (e) { send(res, 413, { error: 'الملف كبير أوي (الحد ٦٠ ميجا).' }); return; }
      if (!buf || buf.length < 1000) { send(res, 400, { error: 'مفيش ملف.' }); return; }
      const id = newJob();
      makeSubtitles(id, buf);
      send(res, 200, { id });
      return;
    }

    if (p === '/api/media' && req.method === 'POST') {
      let buf;
      try { buf = await readRaw(req, 60 * 1024 * 1024); } catch (e) { send(res, 413, { error: 'الملف كبير أوي (الحد ٦٠ ميجا).' }); return; }
      if (!buf || buf.length < 1000) { send(res, 400, { error: 'مفيش ملف.' }); return; }
      const action = u.searchParams.get('action') === 'trim' ? 'trim' : 'compress';
      const opts = { action, start: u.searchParams.get('start'), end: u.searchParams.get('end'),
        height: u.searchParams.get('height'), crf: u.searchParams.get('crf') };
      const id = newJob();
      makeMedia(id, buf, opts);
      send(res, 200, { id, action });
      return;
    }

    if (p === '/api/video' && req.method === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { send(res, 400, { error: 'طلب غير صالح' }); return; }
      const prompt = String(body.prompt || '').slice(0, 400).trim();
      if (!prompt) { send(res, 400, { error: 'اكتب وصف الفيديو' }); return; }
      const id = newJob();
      makeVideo(id, prompt);
      send(res, 200, { id, note: 'بيتولّد، ممكن ياخد دقيقة' });
      return;
    }

    if (p === '/api/plan' && req.method === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { send(res, 400, { error: 'طلب غير صالح' }); return; }
      const idea = String(body.idea || body.prompt || '').slice(0, 500).trim();
      let n = parseInt(body.scenes, 10) || 6;
      if (!idea) { send(res, 400, { error: 'اكتب فكرة الفيديو' }); return; }
      if (n < 2) n = 2;
      if (n > 10) n = 10;
      let english = idea;
      if (/[\u0600-\u06FF]/.test(idea) && (GROQ_KEY || GEMINI_KEY)) {
        const tr = await llm('translate', [{ role: 'user', text: 'Translate to English, keep it short: ' + idea }]);
        if (tr && tr.text) english = tr.text.replace(/^["']|["']$/g, '').trim();
      }
      const planned = await Promise.race([
        planScenes(english, n),
        new Promise(r => setTimeout(() => r(null), 22000))
      ]);
      const prompts = (Array.isArray(planned) && planned.length ? planned : Array.from({ length: n }, (_, i) => english + ', shot ' + (i + 1) + ', cinematic')).slice(0, n);
      send(res, 200, { prompts, english });
      return;
    }

    if (p === '/api/stitch' && req.method === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { send(res, 400, { error: 'طلب غير صالح' }); return; }
      const allow = 'https://' + HF_SPACE + '.hf.space/';
      const urls = (Array.isArray(body.urls) ? body.urls : [])
        .map(u => String(u))
        .filter(u => u.indexOf(allow) === 0)
        .slice(0, 10);
      if (urls.length < 2) { send(res, 400, { error: 'محتاج مشهدين على الأقل.' }); return; }
      const id = newJob();
      const job = jobs.get(id);
      job.kind = 'long'; job.state = 'working'; job.total = urls.length; job.done = 0; job.ts = Date.now();
      (async () => {
        const bufs = [];
        for (const u of urls) {
          try {
            const r = await fetch(u);
            if (r.ok) {
              const b = Buffer.from(await r.arrayBuffer());
              if (b.length > 20 * 1024 * 1024) throw new Error('big');
              bufs.push(b);
            }
          } catch (e) {}
          job.done = bufs.length; job.ts = Date.now();
        }
        if (!bufs.length) { job.state = 'error'; job.error = 'مش قادر أجيب المشاهد من الخدمة.'; return; }
        try {
          job.buf = stitch(bufs);
          job.state = 'done';
        } catch (e) {
          job.state = 'error'; job.error = 'مش قادر ألزق المشاهد.';
        }
        job.ts = Date.now();
      })();
      send(res, 200, { id, scenes: urls.length });
      return;
    }

    if (p === '/api/longvideo' && req.method === 'POST') {
      let body;
      try { body = await readBody(req); } catch (e) { send(res, 400, { error: 'طلب غير صالح' }); return; }
      const idea = String(body.idea || body.prompt || '').slice(0, 500).trim();
      let n = parseInt(body.scenes, 10) || 6;
      if (!idea) { send(res, 400, { error: 'اكتب فكرة الفيديو' }); return; }
      if (n > 10) { send(res, 400, { error: 'الحد الأقصى ١٠ مشاهد. قلّل العدد وجرّب.' }); return; }
      if (n < 2) n = 2;
      const id = newJob();
      const job = jobs.get(id);
      job.kind = 'long'; job.state = 'planning'; job.total = n; job.done = 0; job.scenes = [];
      makeLongVideo(id, idea, n);
      send(res, 200, { id, scenes: n });
      return;
    }

    if (p === '/api/video/status' && req.method === 'GET') {
      const id = u.searchParams.get('id') || '';
      const job = jobs.get(id);
      if (!job) { send(res, 404, { state: 'gone', error: 'الطلب مش موجود. جرّب تولّد من جديد.' }); return; }
      send(res, 200, job.state === 'done'
        ? { state: 'done', url: '/api/video/file?id=' + encodeURIComponent(id), scenes: job.scenes || [], missing: job.missing || [], info: job.info || null }
        : { state: job.state, error: job.error, scenes: job.scenes || [], total: job.total || 1, done: job.done || 0, current: job.current || 0, missing: job.missing || [] });
      return;
    }

    if (p === '/api/video/file' && req.method === 'GET') {
      const id = u.searchParams.get('id') || '';
      const job = jobs.get(id);
      if (!job || job.state !== 'done' || !job.buf) { send(res, 404, { error: 'not found' }); return; }
      const isSrt = job.info && job.info.srt;
      res.writeHead(200, {
        'Content-Type': isSrt ? 'text/plain; charset=utf-8' : 'video/mp4',
        'Content-Length': job.buf.length,
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=3600',
        'Content-Disposition': isSrt ? 'attachment; filename="adawat.srt"' : 'inline; filename="adawat-video.mp4"'
      });
      res.end(job.buf);
      return;
    }

    send(res, 404, { error: 'not found' });
    return;
  }

  if (req.method === 'GET' || req.method === 'HEAD') { serveStatic(req, res, p); return; }
  send(res, 405, { error: 'method not allowed' });
});

server.listen(PORT, () => console.log('adawat api on ' + PORT));
