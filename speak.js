// 🎤 1분 말하기 (시험판): 🎲 발화량 질문 카드 바로 아래에서, 뽑은 질문에 뽑힌 패턴·표현으로 대답합니다.
// 선생님 Apps Script에 OpenAI 키가 있으면(init의 stt: true): 녹음 파일을 보내서 서버가 OpenAI gpt-transcribe로 글자로 바꾸고 Claude가 분석.
// 키가 없으면: 폰 브라우저 음성 인식으로 바꾼 글자만 보냄. 어느 쪽이든 녹음은 저장하지 않습니다.
(function(){
  const API = ((window.VITA_SHARE || {}).api || "").trim();
  const LIMIT = 60;                                  // 말하기 시간(초)
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
  const store = {
    get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
    set(k,v){ try { localStorage.setItem(k,v); } catch(e){} },
    del(k){ try { localStorage.removeItem(k); } catch(e){} }
  };
  const K = { code: "vita-share-code", name: "vita-share-name" };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const box = () => $("spBox");

  let ctx = null, ctxKey = "", names = null;
  let rec = null, recording = false, finalText = "", interim = "", secs = 0, tick = null;
  let serverStt = false, media = null, stream = null, chunks = [], audioB64 = "", audioMime = "";
  const canRecord = () => serverStt ? !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder) : !!SR;

  async function api(method, params){
    let r;
    if (method === "GET") r = await fetch(API + "?" + new URLSearchParams(params).toString());
    else r = await fetch(API, { method: "POST", body: JSON.stringify(params) });
    const d = await r.json();
    if (!d || !d.ok) throw new Error((d && d.error) || "연결에 문제가 있어요");
    return d;
  }

  // 질문 카드가 다시 그려질 때마다 불림. 질문·패턴·표현이 바뀌었을 때만 처음 상태로 돌아감
  function attach(c){
    const key = c ? [c.level, c.q.en, c.pats.map(p => p.en).join("|"), c.exps.map(e => e.en).join("|")].join("#") : "";
    if (key === ctxKey && box().innerHTML) return;
    stopSilently();
    ctx = c; ctxKey = key;
    if (!c || !API) { box().innerHTML = ""; return; }
    renderStart();
  }

  // ---------- 0. 시작 버튼 ----------
  function renderStart(){
    box().innerHTML = `<button type="button" class="sp-start" id="spStart">🎤 이 질문에 1분 동안 대답하기<small>말하면 AI가 시제·패턴·고칠 문장을 분석해 줘요</small></button>`;
    $("spStart").addEventListener("click", prepare);
  }

  function prepare(){
    const code = store.get(K.code);
    if (!code) { renderCode(); return; }
    if (names) { renderRec(); return; }
    box().innerHTML = `<div class="card"><div class="sh-note">불러오는 중…</div></div>`;
    api("GET", { action: "init", code }).then(d => { names = d.names || []; serverStt = !!d.stt; renderRec(); })
      .catch(err => {
        if (/수업 코드/.test(err.message)) { store.del(K.code); renderCode(err.message); }
        else { box().innerHTML = `<div class="card"><div class="sh-note">${esc(err.message)}<br><br><button type="button" class="sh-btn ghost" id="spRetry">다시 시도</button></div></div>`; $("spRetry").addEventListener("click", prepare); }
      });
  }

  function renderCode(msg){
    box().innerHTML = `
      <div class="card sh-form">
        <label for="spCode">수업 코드</label>
        <input id="spCode" autocomplete="off" autocapitalize="off" placeholder="선생님께 받은 코드">
        <p class="hint">${msg ? esc(msg) : "표현 나눔과 같은 코드예요. 처음 한 번만 넣으면 돼요."}</p>
        <button type="button" class="sh-btn" id="spCodeGo">들어가기</button>
      </div>`;
    const go = () => { const v = $("spCode").value.trim(); if (!v) return; store.set(K.code, v); prepare(); };
    $("spCodeGo").addEventListener("click", go);
    $("spCode").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  }

  // ---------- 1. 녹음 ----------
  function renderRec(){
    const nm = store.get(K.name) || "";
    box().innerHTML = `
      <div class="card sh-form">
        <label for="spName">내 이름</label>
        <select id="spName">
          <option value="">이름을 골라 주세요</option>
          ${names.map(n => `<option${n === nm ? " selected" : ""}>${esc(n)}</option>`).join("")}
        </select>
        <div class="sp-rec" style="margin-top:14px">
          <div class="sp-timer" id="spTimer">1:00</div>
          <button type="button" class="sp-mic" id="spMic" aria-label="녹음 시작">🎤</button>
          <div class="sp-live" id="spLive">${canRecord() ? `위 질문에 <b>필수 패턴</b>을 넣어서 대답해 보세요.<br>목표 ${esc(ctx.time)} · 틀려도 멈추지 말고 계속!` : "이 브라우저는 음성 인식이 안 돼요.<br>크롬(안드로이드) 또는 사파리로 열거나,<br>아래 버튼을 눌러 키보드의 🎤 음성 입력으로 말해 보세요."}</div>
        </div>
        ${canRecord() ? "" : `<button type="button" class="sh-btn ghost" id="spManual">키보드 음성 입력으로 하기</button>`}
        <button type="button" class="sh-btn ghost" id="spClose" style="padding:10px">닫기</button>
      </div>`;
    $("spName").addEventListener("change", e => store.set(K.name, e.target.value));
    $("spMic").addEventListener("click", () => recording ? stopRec() : startRec());
    $("spClose").addEventListener("click", () => { stopSilently(); renderStart(); });
    if (!canRecord()) $("spManual").addEventListener("click", () => { if (!checkName()) return; finalText = ""; secs = 0; renderReview(); });
  }

  function checkName(){ if (!$("spName").value) { toast("먼저 이름을 골라 주세요"); return false; } return true; }
  function fmt(s){ const r = Math.max(0, LIMIT - s); return Math.floor(r / 60) + ":" + String(r % 60).padStart(2, "0"); }

  function startTimerUI(){
    $("spMic").classList.add("live"); $("spMic").textContent = "■"; $("spMic").setAttribute("aria-label", "녹음 멈추기");
    $("spTimer").classList.add("live"); $("spLive").textContent = serverStt ? "듣고 있어요… 다 말하면 ■ 를 눌러 주세요" : "듣고 있어요…";
    tick = setInterval(() => { secs++; const t = $("spTimer"); if (t) t.textContent = fmt(secs); if (secs >= LIMIT) stopRec(); }, 1000);
  }

  // OpenAI 방식: 폰에서 녹음만 하고, 멈추면 파일을 서버로 보냄
  async function startMedia(){
    try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
    catch(err) { recording = false; toast("마이크 사용을 허용해 주세요"); return; }
    const types = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    const type = types.find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || "";
    try { media = new MediaRecorder(stream, Object.assign({ audioBitsPerSecond: 32000 }, type ? { mimeType: type } : {})); }
    catch(err) { media = new MediaRecorder(stream); }
    chunks = [];
    media.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    media.onstop = () => {
      const mime = (media && media.mimeType) || type || "audio/webm";
      const blob = new Blob(chunks, { type: mime });
      releaseMic(); media = null;
      if (blob.size < 2000) { toast("말이 거의 안 들렸어요. 다시 해 봐요"); renderRec(); return; }
      const fr = new FileReader();
      fr.onload = () => { audioB64 = String(fr.result).split(",")[1] || ""; audioMime = mime; analyze(); };
      fr.readAsDataURL(blob);
    };
    media.start(1000);
    startTimerUI();
  }
  function releaseMic(){ if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; } }

  function startRec(){
    if (!checkName()) return;
    finalText = ""; interim = ""; secs = 0; recording = true; audioB64 = ""; audioMime = "";
    if (serverStt) { startMedia(); return; }
    rec = new SR(); rec.lang = "en-US"; rec.continuous = true; rec.interimResults = true;
    rec.onresult = (e) => {
      interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) finalText += (finalText ? " " : "") + t.trim(); else interim += t;
      }
      const live = $("spLive"); if (live) live.textContent = (finalText + " " + interim).trim().split(" ").slice(-14).join(" ") || "듣고 있어요…";
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { stopSilently(); toast("마이크 사용을 허용해 주세요"); renderRec(); }
    };
    rec.onend = () => { if (recording) { try { rec.start(); } catch(err){} } };   // 폰에서 말이 잠깐 끊기면 저절로 멈춰서 다시 켬
    try { rec.start(); } catch(err) { recording = false; toast("음성 인식을 시작하지 못했어요"); return; }
    startTimerUI();
  }

  function stopSilently(){
    recording = false; clearInterval(tick); tick = null;
    if (rec) { rec.onend = null; rec.onresult = null; try { rec.stop(); } catch(e){} rec = null; }
    if (media) { media.onstop = null; try { media.stop(); } catch(e){} media = null; }
    releaseMic();
  }

  function stopRec(){
    if (!recording) return;
    recording = false; clearInterval(tick); tick = null;
    if (media) { box().innerHTML = `<div class="card"><div class="sh-note">🎧 녹음을 보내는 중이에요…</div></div>`; try { media.stop(); } catch(e){} return; }
    if (rec) { rec.onend = null; try { rec.stop(); } catch(e){} }
    setTimeout(() => { if (rec) rec.onresult = null; rec = null; finalText = (finalText + " " + interim).trim(); interim = ""; analyze(finalText); }, 700);   // 마지막 말이 글자로 바뀔 시간
  }

  // ---------- 2. (음성 인식이 안 되는 폰만) 키보드 음성 입력으로 적기 ----------
  function renderReview(){
    box().innerHTML = `
      <div class="card sh-form">
        <label for="spText">내가 말한 내용</label>
        <textarea id="spText" style="min-height:160px" autocapitalize="off" spellcheck="false" placeholder="여기를 누르고 키보드의 🎤 버튼으로 영어로 말해 보세요"></textarea>
        <p class="hint">타자로 쓰지 말고 키보드의 🎤 음성 입력으로 말해 주세요.</p>
        <button type="button" class="sh-btn" id="spGo">분석하기</button>
        <button type="button" class="sh-btn ghost" id="spAgain">다시 말하기</button>
      </div>`;
    $("spGo").addEventListener("click", () => analyze($("spText").value));
    $("spAgain").addEventListener("click", renderRec);
  }

  async function analyze(raw){
    const text = String(raw || "").trim();
    if (!audioB64 && text.split(/\s+/).filter(w => /[a-z]/i.test(w)).length < 5) {
      if (SR) { toast("말이 거의 안 들렸어요. 폰에 조금 더 가까이 대고 다시 해 봐요"); renderRec(); } else toast("영어 문장이 너무 짧아요");
      return;
    }
    finalText = text;
    box().innerHTML = `<div class="card"><div class="sh-note">🤖 ${audioB64 ? "말한 내용을 글자로 바꾸고 AI가 분석하는 중이에요… (15~30초)" : "AI가 분석하는 중이에요… (10~20초)"}</div></div>`;
    try {
      const d = await api("POST", { action: "speak", code: store.get(K.code), name: store.get(K.name) || "",
        level: ctx.level, question: ctx.q.en, seconds: secs || LIMIT,
        transcript: audioB64 ? "" : text, audio: audioB64 || undefined, mime: audioB64 ? audioMime : undefined,
        patterns: ctx.pats.map(p => p.en), expressions: ctx.exps.map(e => e.en) });
      if (d.transcript) finalText = d.transcript;
      renderResult(d);
    } catch(err) {
      box().innerHTML = `<div class="card"><div class="sh-note">${esc(err.message)}<br><br><button type="button" class="sh-btn" id="spRetryA">다시 분석하기</button><button type="button" class="sh-btn ghost" id="spAgain2">다시 말하기</button></div></div>`;
      $("spRetryA").addEventListener("click", () => analyze(finalText));
      $("spAgain2").addEventListener("click", renderRec);
    }
  }

  // ---------- 3. 결과 ----------
  function renderResult(d){
    const r = d.result || {};
    const list = (a) => (a || []).filter(Boolean);
    box().innerHTML = `
      <div class="card">
        <div class="sp-stats">
          <div><b>${d.seconds}초</b>말한 시간</div>
          <div><b>${d.words}</b>단어</div>
          <div><b>${d.wpm}</b>분당 단어</div>
        </div>
        <div class="sp-sec">
          <h3>총평</h3><p>${esc(r.summary)}</p>
          ${list(r.targets).length ? `<h3>필수 패턴·표현 썼나요?</h3>${list(r.targets).map(t => `<div class="sp-tg"><span class="m ${t.used ? "y" : "n"}">${t.used ? "✔" : "–"}</span><span><b lang="en">${esc(t.item)}</b>${t.note ? ` · ${esc(t.note)}` : ""}</span></div>`).join("")}` : ""}
          ${list(r.good).length ? `<h3>잘한 점</h3><ul>${list(r.good).map(g => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
          ${r.tense ? `<h3>시제</h3><p>${esc(r.tense)}</p>` : ""}
          <h3>이어 말하기</h3><p>${list(r.connectors).length ? "쓴 연결어: <b lang=\"en\">" + list(r.connectors).map(esc).join(", ") + "</b>" : "and, so, because 같은 연결어를 써서 문장을 이어 보세요."}</p>
          ${list(r.fixes).length ? `<h3>고쳐 볼 문장</h3>${list(r.fixes).map(f => `<div class="sp-fix" lang="en"><div class="x">${esc(f.said)}</div><div class="o">→ ${esc(f.better)}</div><div class="w" lang="ko">${esc(f.why)}</div></div>`).join("")}` : ""}
          ${r.better_answer ? `<h3>이렇게 말해 보면 더 좋아요</h3><div class="sp-ans" lang="en">${esc(r.better_answer)}</div>` : ""}
          ${r.next_tip ? `<h3>다음에 해 볼 것</h3><p>${esc(r.next_tip)}</p>` : ""}
        </div>
        <details style="margin-top:14px;font-size:14px;color:var(--sub)"><summary>AI가 알아들은 내 말 보기</summary><p lang="en" style="margin-top:6px;line-height:1.6">${esc(finalText)}</p></details>
        <p class="hint" style="font-size:12px;color:var(--sub);margin-top:10px">오늘 남은 분석: ${d.left}번 · AI 분석이라 틀릴 수 있어요. 헷갈리면 수업 때 선생님께 물어보세요.</p>
        <button type="button" class="sh-btn" id="spNext">같은 질문 다시 말하기</button>
      </div>`;
    $("spNext").addEventListener("click", renderRec);
  }

  let tt; function toast(msg){ const el = $("toast"); el.textContent = msg; el.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => el.classList.remove("show"), 2600); }

  // 표현 나눔 탭으로 가면 녹음 중지
  document.addEventListener("click", (e) => { if (recording && e.target.id === "tabBtnS") { stopSilently(); renderRec(); } });

  window.VITA_SPEAK = { attach };
})();
