// 🎤 1분 말하기 탭 (시험판)
// 1) 폰 브라우저의 음성 인식으로 학생 말을 글자로 바꾸고 2) 학생이 잘못 들린 단어를 고친 뒤
// 3) 선생님 Apps Script(앱/vita-share-backend/Code.gs, action "speak")가 Claude로 분석합니다.
// 녹음 파일은 어디에도 저장하거나 보내지 않습니다. 글자만 보냅니다.
(function(){
  const API = ((window.VITA_SHARE || {}).api || "").trim();
  const D = window.VITA_DATA;
  const LIMIT = 60;                                  // 말하기 시간(초)
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
  const store = {
    get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
    set(k,v){ try { localStorage.setItem(k,v); } catch(e){} },
    del(k){ try { localStorage.removeItem(k); } catch(e){} }
  };
  const K = { code: "vita-share-code", name: "vita-share-name", level: "vita-level" };
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const panel = $("tabT");

  let names = null, question = null, opened = false;
  let rec = null, recording = false, finalText = "", interim = "", secs = 0, tick = null;

  const levelObj = () => D.levels.find(l => l.id === store.get(K.level)) || D.levels.find(l => l.id === "novice") || D.levels[0];
  function pickQuestion(){
    const qs = levelObj().questions || [];
    if (!qs.length) return null;
    let q; do { q = qs[Math.floor(Math.random() * qs.length)]; } while (qs.length > 1 && question && q.en === question.en);
    return q;
  }

  async function api(method, params){
    let r;
    if (method === "GET") r = await fetch(API + "?" + new URLSearchParams(params).toString());
    else r = await fetch(API, { method: "POST", body: JSON.stringify(params) });
    const d = await r.json();
    if (!d || !d.ok) throw new Error((d && d.error) || "연결에 문제가 있어요");
    return d;
  }

  function note(html){ panel.innerHTML = `<div class="card"><div class="sh-note">${html}</div></div>`; }

  // ---------- 시작 ----------
  function open(){
    if (opened && names) return;
    opened = true;
    if (!API) { note("1분 말하기는 준비 중이에요."); return; }
    const code = store.get(K.code);
    if (!code) { renderCode(); return; }
    note("불러오는 중…");
    api("GET", { action: "init", code }).then(d => { names = d.names || []; question = pickQuestion(); renderReady(); })
      .catch(err => {
        opened = false;
        if (/수업 코드/.test(err.message)) { store.del(K.code); renderCode(err.message); }
        else { note(esc(err.message) + `<br><br><button type="button" class="sh-btn ghost" id="spRetry">다시 시도</button>`); $("spRetry").addEventListener("click", open); }
      });
  }

  function renderCode(msg){
    panel.innerHTML = `
      <div class="card sh-form">
        <label for="spCode">수업 코드</label>
        <input id="spCode" autocomplete="off" autocapitalize="off" placeholder="선생님께 받은 코드">
        <p class="hint">${msg ? esc(msg) : "표현 나눔과 같은 코드예요. 처음 한 번만 넣으면 돼요."}</p>
        <button type="button" class="sh-btn" id="spCodeGo">들어가기</button>
      </div>`;
    const go = () => { const v = $("spCode").value.trim(); if (!v) return; store.set(K.code, v); opened = false; open(); };
    $("spCodeGo").addEventListener("click", go);
    $("spCode").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  }

  // ---------- 1. 질문 보고 녹음 ----------
  function renderReady(){
    const nm = store.get(K.name) || "";
    const lv = levelObj();
    panel.innerHTML = `
      <div class="card sh-form">
        <label for="spName">내 이름</label>
        <select id="spName">
          <option value="">이름을 골라 주세요</option>
          ${names.map(n => `<option${n === nm ? " selected" : ""}>${esc(n)}</option>`).join("")}
        </select>
        <label>오늘의 질문 · ${esc(lv.name)}</label>
        <div class="sp-q" lang="en">${question ? esc(question.en) : "자유 주제로 말해 보세요"}${question && question.ko ? `<small>${esc(question.ko)}</small>` : ""}</div>
        <button type="button" class="sh-btn ghost" id="spOther" style="margin-top:8px;padding:10px">다른 질문</button>
        <p class="hint">레벨은 🎲 발화량 질문 탭에서 고른 레벨을 따라가요.</p>
      </div>
      <div class="card">
        <div class="sp-rec">
          <div class="sp-timer" id="spTimer">1:00</div>
          <button type="button" class="sp-mic" id="spMic" aria-label="녹음 시작">🎤</button>
          <div class="sp-live" id="spLive">${SR ? "버튼을 누르고 1분 동안 영어로 말해 보세요.<br>멈추지 말고, 틀려도 계속!" : "이 브라우저는 음성 인식이 안 돼요.<br>크롬(안드로이드) 또는 사파리로 열거나,<br>아래 칸에서 키보드의 🎤 음성 입력으로 말해 보세요."}</div>
        </div>
        ${SR ? "" : `<button type="button" class="sh-btn ghost" id="spManual">직접 입력으로 하기</button>`}
      </div>`;
    $("spName").addEventListener("change", e => store.set(K.name, e.target.value));
    $("spOther").addEventListener("click", () => { question = pickQuestion(); renderReady(); });
    $("spMic").addEventListener("click", () => recording ? stopRec() : startRec());
    if (!SR) $("spManual").addEventListener("click", () => { finalText = ""; secs = LIMIT; renderReview(); });
  }

  function fmt(s){ const r = Math.max(0, LIMIT - s); return Math.floor(r / 60) + ":" + String(r % 60).padStart(2, "0"); }

  function startRec(){
    if (!$("spName").value) { toast("먼저 이름을 골라 주세요"); return; }
    finalText = ""; interim = ""; secs = 0; recording = true;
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
      if (e.error === "not-allowed" || e.error === "service-not-allowed") { recording = false; cleanup(); toast("마이크 사용을 허용해 주세요"); renderReady(); }
    };
    rec.onend = () => { if (recording) { try { rec.start(); } catch(err){} } };   // 폰에서 말이 잠깐 끊기면 저절로 멈춰서 다시 켬
    try { rec.start(); } catch(err) { recording = false; toast("음성 인식을 시작하지 못했어요"); return; }
    $("spMic").classList.add("live"); $("spMic").textContent = "■"; $("spMic").setAttribute("aria-label", "녹음 멈추기");
    $("spTimer").classList.add("live"); $("spLive").textContent = "듣고 있어요…";
    tick = setInterval(() => { secs++; const t = $("spTimer"); if (t) t.textContent = fmt(secs); if (secs >= LIMIT) stopRec(); }, 1000);
  }

  function cleanup(){ clearInterval(tick); tick = null; if (rec) { rec.onend = null; try { rec.stop(); } catch(e){} } }

  function stopRec(){
    if (!recording) return;
    recording = false; cleanup();
    setTimeout(() => { finalText = (finalText + " " + interim).trim(); interim = ""; renderReview(); }, 600);   // 마지막 말이 글자로 바뀔 시간
  }

  // ---------- 2. 글자 확인 ----------
  function renderReview(){
    panel.innerHTML = `
      <div class="card sh-form">
        <label for="spText">내가 말한 내용 (${secs}초)</label>
        <textarea id="spText" style="min-height:170px" autocapitalize="off" spellcheck="false" placeholder="여기에 말한 내용이 나와요">${esc(finalText)}</textarea>
        <p class="hint">기계가 <b>잘못 알아들은 단어만</b> 고쳐 주세요. 내가 실제로 틀리게 말한 건 그대로 두세요. 그래야 정확하게 분석해요.</p>
        <button type="button" class="sh-btn" id="spGo">분석하기</button>
        <button type="button" class="sh-btn ghost" id="spAgain">다시 말하기</button>
      </div>`;
    $("spGo").addEventListener("click", analyze);
    $("spAgain").addEventListener("click", renderReady);
  }

  async function analyze(){
    const text = $("spText").value.trim();
    if (text.split(/\s+/).filter(w => /[a-z]/i.test(w)).length < 5) { toast("영어 문장이 너무 짧아요"); return; }
    finalText = text;
    const btn = $("spGo"); btn.disabled = true; btn.textContent = "AI가 분석하는 중… (20초쯤)";
    try {
      const d = await api("POST", { action: "speak", code: store.get(K.code), name: store.get(K.name) || "",
        level: levelObj().name, question: question ? question.en : "", seconds: secs || LIMIT, transcript: text });
      renderResult(d);
    } catch(err) { toast(err.message); btn.disabled = false; btn.textContent = "분석하기"; }
  }

  // ---------- 3. 결과 ----------
  function renderResult(d){
    const r = d.result || {};
    const list = (a) => (a || []).filter(Boolean);
    panel.innerHTML = `
      <div class="card">
        <div class="sp-stats">
          <div><b>${d.seconds}초</b>말한 시간</div>
          <div><b>${d.words}</b>단어</div>
          <div><b>${d.wpm}</b>분당 단어</div>
        </div>
        <div class="sp-sec">
          <h3>총평</h3><p>${esc(r.summary)}</p>
          ${list(r.good).length ? `<h3>잘한 점</h3><ul>${list(r.good).map(g => `<li>${esc(g)}</li>`).join("")}</ul>` : ""}
          ${r.tense ? `<h3>시제</h3><p>${esc(r.tense)}</p>` : ""}
          <h3>이어 말하기</h3><p>${list(r.connectors).length ? "쓴 연결어: <b lang=\"en\">" + list(r.connectors).map(esc).join(", ") + "</b>" : "and, so, because 같은 연결어를 써서 문장을 이어 보세요."}</p>
          ${list(r.fixes).length ? `<h3>고쳐 볼 문장</h3>${list(r.fixes).map(f => `<div class="sp-fix" lang="en"><div class="x">${esc(f.said)}</div><div class="o">→ ${esc(f.better)}</div><div class="w" lang="ko">${esc(f.why)}</div></div>`).join("")}` : ""}
          ${r.better_answer ? `<h3>이렇게 말해 보면 더 좋아요</h3><div class="sp-ans" lang="en">${esc(r.better_answer)}</div>` : ""}
          ${r.next_tip ? `<h3>다음 1분 말하기 팁</h3><p>${esc(r.next_tip)}</p>` : ""}
        </div>
        <p class="hint" style="font-size:12px;color:var(--sub);margin-top:14px">오늘 남은 분석: ${d.left}번 · AI 분석이라 틀릴 수 있어요. 헷갈리면 수업 때 선생님께 물어보세요.</p>
        <button type="button" class="sh-btn" id="spNext">같은 질문 다시 말하기</button>
        <button type="button" class="sh-btn ghost" id="spNew">다른 질문으로</button>
      </div>`;
    $("spNext").addEventListener("click", renderReady);
    $("spNew").addEventListener("click", () => { question = pickQuestion(); renderReady(); });
  }

  let tt; function toast(msg){ const el = $("toast"); el.textContent = msg; el.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => el.classList.remove("show"), 2600); }

  // 다른 탭으로 가면 녹음 중지
  document.addEventListener("click", (e) => { if (recording && e.target.closest(".tabs button") && e.target.id !== "tabBtnT") { recording = false; cleanup(); } });

  window.VITA_SPEAK = { open };
})();
