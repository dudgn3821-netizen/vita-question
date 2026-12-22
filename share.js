// 💬 표현 나눔 탭: 학생이 표현·뜻·예문을 올리고, AI 검토를 통과한 표현을 함께 봅니다.
// 저장과 AI 검토는 선생님 구글 시트의 Apps Script(앱/vita-share-backend/Code.gs)가 맡습니다.
(function(){
  const API = ((window.VITA_SHARE || {}).api || "").trim();
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c]));
  const store = {
    get(k){ try { return localStorage.getItem(k); } catch(e){ return null; } },
    set(k,v){ try { localStorage.setItem(k,v); } catch(e){} },
    del(k){ try { localStorage.removeItem(k); } catch(e){} }
  };
  const K = { code: "vita-share-code", name: "vita-share-name", mine: "vita-share-mine", tab: "vita-tab" };

  // 내가 올린 표현의 수정키 { id: key }
  const mine = () => { try { return JSON.parse(store.get(K.mine) || "{}"); } catch(e){ return {}; } };
  const saveMine = (m) => store.set(K.mine, JSON.stringify(m));
  // 내가 쓴 댓글의 수정키 { id: key }
  const rmine = () => { try { return JSON.parse(store.get("vita-share-rmine") || "{}"); } catch(e){ return {}; } };
  const saveRmine = (m) => store.set("vita-share-rmine", JSON.stringify(m));
  let replyEditing = null;   // 고치고 있는 댓글 id

  let names = [], items = [], filter = "all", editing = null, busy = false, loaded = false, timer = null;
  const panel = $("tabS");

  // ---------- 탭 전환 ----------
  // q = 발화량 질문, s = 표현 나눔, t = 1분 말하기 (speak.js)
  function showTab(which){
    ["q", "s", "t"].forEach(k => {
      const on = k === which;
      $("tab" + k.toUpperCase()).hidden = !on;
      $("tabBtn" + k.toUpperCase()).setAttribute("aria-selected", String(on));
    });
    store.set(K.tab, which);
    if (which === "s" && !loaded) start();
    if (which === "t" && window.VITA_SPEAK) window.VITA_SPEAK.open();
  }
  $("tabBtnQ").addEventListener("click", () => showTab("q"));
  $("tabBtnS").addEventListener("click", () => showTab("s"));
  $("tabBtnT").addEventListener("click", () => showTab("t"));

  // ---------- 서버 ----------
  async function api(method, params){
    if (method === "GET") {
      const q = new URLSearchParams(params).toString();
      const r = await fetch(API + "?" + q, { method: "GET" });
      return check(await r.json());
    }
    // text/plain 으로 보내야 구글 서버가 바로 받습니다
    const r = await fetch(API, { method: "POST", body: JSON.stringify(params) });
    return check(await r.json());
  }
  function check(d){ if (!d || !d.ok) throw new Error((d && d.error) || "연결에 문제가 있어요"); return d; }

  // ---------- 화면 ----------
  function note(html){ panel.innerHTML = `<div class="card"><div class="sh-note">${html}</div></div>`; }

  function start(){
    if (!API) { note("표현 나눔은 준비 중이에요.<br>선생님이 곧 열어 드릴게요."); return; }
    const code = store.get(K.code);
    if (!code) { renderCode(); return; }
    loaded = true;
    note("불러오는 중…");
    api("GET", { action: "init", code })
      .then(d => { names = d.names || []; renderMain(); return loadList(); })
      .catch(err => {
        loaded = false;
        if (/수업 코드/.test(err.message)) { store.del(K.code); renderCode(err.message); }
        else {
          note(esc(err.message) + `<br><br><button type="button" class="sh-btn ghost" id="shRetry">다시 시도</button>`);
          $("shRetry").addEventListener("click", start);
        }
      });
  }

  function renderCode(msg){
    panel.innerHTML = `
      <div class="card sh-form">
        <label for="shCode">수업 코드</label>
        <input id="shCode" autocomplete="off" autocapitalize="off" placeholder="선생님께 받은 코드">
        <p class="hint">${msg ? esc(msg) : "처음 한 번만 넣으면 돼요."}</p>
        <button type="button" class="sh-btn" id="shCodeGo">들어가기</button>
      </div>`;
    const go = () => { const v = $("shCode").value.trim(); if (!v) return; store.set(K.code, v); start(); };
    $("shCodeGo").addEventListener("click", go);
    $("shCode").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
  }

  function renderMain(){
    const nm = store.get(K.name) || "";
    panel.innerHTML = `
      <div class="card sh-form" id="shForm">
        <label for="shName">내 이름</label>
        <select id="shName">
          <option value="">이름을 골라 주세요</option>
          ${names.map(n => `<option${n === nm ? " selected" : ""}>${esc(n)}</option>`).join("")}
        </select>
        <label for="shExpr">영어 표현</label>
        <input id="shExpr" maxlength="120" autocapitalize="off" placeholder="예) be used to ~ing">
        <label for="shMean">뜻</label>
        <input id="shMean" maxlength="120" placeholder="예) ~하는 데 익숙하다">
        <label for="shEx">예문</label>
        <textarea id="shEx" maxlength="400" autocapitalize="sentences" placeholder="예) I'm used to waking up early."></textarea>
        <p class="hint" id="shFormHint">올리면 AI가 바로 검토해요. 올린 뒤 10분 동안은 고치거나 지울 수 있어요.</p>
        <button type="button" class="sh-btn" id="shSend">올리기</button>
        <button type="button" class="sh-btn ghost" id="shCancel" hidden>수정 취소</button>
      </div>
      <div class="sh-filter" id="shFilter" role="group" aria-label="보기"></div>
      <div class="sh-head"><h2 id="shCount">표현 목록</h2><button type="button" id="shReload">↻ 새로고침</button></div>
      <div id="shList"><div class="sh-note">불러오는 중…</div></div>`;
    $("shName").addEventListener("change", e => { store.set(K.name, e.target.value); renderList(); });
    $("shList").addEventListener("input", e => {
      if (e.target.classList.contains("sh-rin")) drafts[e.target.closest(".sh-item").dataset.id] = e.target.value;
    });
    $("shList").addEventListener("keydown", e => {
      if (e.key === "Enter" && e.target.classList.contains("sh-rin") && !e.isComposing) {
        e.preventDefault(); onReply(e.target.closest(".sh-rform").querySelector("[data-ract=add]"));
      }
    });
    $("shSend").addEventListener("click", send);
    $("shCancel").addEventListener("click", () => setEditing(null));
    $("shReload").addEventListener("click", () => loadList());
    $("shList").addEventListener("click", onListClick);
    $("shFilter").addEventListener("click", e => {
      const b = e.target.closest("button"); if (!b) return;
      filter = b.dataset.f; renderFilter(); renderList();
    });
    renderFilter();
  }

  function renderFilter(){
    const opts = [["all", "전체"], ["me", "내 표현"]].concat(names.map(n => ["n:" + n, n]));
    $("shFilter").innerHTML = opts.map(([f, t]) => `<button type="button" data-f="${esc(f)}" aria-pressed="${f === filter}">${esc(t)}</button>`).join("");
  }

  async function loadList(){
    const m = mine();
    try {
      const d = await api("GET", { action: "list", code: store.get(K.code), mine: Object.values(m).join(","), rmine: Object.values(rmine()).join(",") });
      items = d.items || [];
      // 시트에서 지워진 내 표현은 목록에서도 정리
      const ids = new Set(items.filter(i => i.mine).map(i => i.id));
      Object.keys(m).forEach(id => { if (!ids.has(id)) delete m[id]; });
      saveMine(m);
      renderList();
    } catch(err) {
      $("shList").innerHTML = `<div class="sh-note">${esc(err.message)}</div>`;
    }
  }

  function badge(s){
    const cls = s === "승인" ? "ok" : s === "보류" ? "hold" : "wait";
    return `<span class="badge ${cls}">${esc(s)}</span>`;
  }
  function fmtDate(t){ const d = new Date(t); return `${d.getMonth() + 1}/${d.getDate()}`; }
  const sayable = (s) => !/[가-힣~]/.test(s);

  function renderList(){
    let list = items;
    if (filter === "me") list = items.filter(i => i.mine);
    else if (filter.startsWith("n:")) list = items.filter(i => i.name === filter.slice(2));
    $("shCount").textContent = `표현 목록 ${list.length}개`;
    const now = Date.now();
    $("shList").innerHTML = list.length ? list.map(i => {
      const canEdit = i.mine && now < i.editUntil;
      const left = canEdit ? Math.ceil((i.editUntil - now) / 60000) : 0;
      const showFix = i.mine && i.fix && (i.fix.expr !== i.expr || i.fix.meaning !== i.meaning || i.fix.example !== i.example) && (i.fix.expr || i.fix.example);
      return `<article class="sh-item" data-id="${esc(i.id)}">
        <div class="ex">${esc(i.expr)}${sayable(i.expr) ? ` <button type="button" class="sh-say" data-say="${esc(i.expr)}" aria-label="듣기">🔈</button>` : ""}</div>
        <div class="mn">${esc(i.meaning)}</div>
        <div class="eg">${esc(i.example)} <button type="button" class="sh-say" data-say="${esc(i.example)}" aria-label="예문 듣기">🔈</button></div>
        <div class="meta"><span>${esc(i.name)} · ${fmtDate(i.created)}</span>${i.mine ? badge(i.status) : ""}</div>
        ${i.mine && (i.comment || i.status !== "승인") ? `<div class="sh-ai">${
          i.status === "검토 중" ? "AI 검토를 기다리고 있어요. 잠시 뒤 새로고침해 보세요." : esc(i.comment || "")
        }${showFix ? `<div class="fix">${i.fix.expr !== i.expr ? `<div><b>표현</b> ${esc(i.fix.expr)}</div>` : ""}${i.fix.meaning !== i.meaning ? `<div><b>뜻</b> ${esc(i.fix.meaning)}</div>` : ""}${i.fix.example !== i.example ? `<div><b>예문</b> ${esc(i.fix.example)}</div>` : ""}</div>` : ""}</div>` : ""}
        ${canEdit ? `<div class="sh-mine"><button type="button" data-act="edit">✏️ 고치기 (${left}분 남음)</button><button type="button" data-act="del">🗑 지우기</button></div>` : ""}
        ${renderReplies(i)}
      </article>`;
    }).join("") : `<div class="sh-note">${filter === "all" ? "아직 올라온 표현이 없어요.<br>첫 표현을 올려 보세요!" : "여기에 해당하는 표현이 없어요."}</div>`;
    // 다시 그리기 전에 쓰던 댓글 글자를 되살림
    Object.keys(drafts).forEach(id => { const el = $("shList").querySelector(`.sh-item[data-id="${CSS.escape(id)}"] .sh-rin`); if (el) el.value = drafts[id]; });
    clearTimeout(timer);
    if (items.some(i => i.mine && Date.now() < i.editUntil)) timer = setTimeout(renderList, 30000);
  }

  // ---------- 댓글 예문 ----------
  const drafts = {};   // 표현 id → 쓰고 있던 댓글
  function renderReplies(i){
    if (i.status !== "승인") return "";
    const me = $("shName") ? $("shName").value : "";
    const rs = i.replies || [];
    const list = rs.map(r => {
      if (r.mine && replyEditing === r.id) {
        return `<div class="sh-reply editing" data-rid="${esc(r.id)}">
          <textarea class="sh-redit" maxlength="400">${esc(r.text)}</textarea>
          <div class="sh-ract"><button type="button" data-ract="save">저장</button><button type="button" data-ract="cancel">취소</button></div>
        </div>`;
      }
      return `<div class="sh-reply" data-rid="${esc(r.id)}">
        <span class="who">${esc(r.name)}</span> ${esc(r.text)} <button type="button" class="sh-say" data-say="${esc(r.text)}" aria-label="댓글 듣기">🔈</button>
        ${r.mine ? `<span class="sh-rmine"><button type="button" data-ract="edit">고치기</button><button type="button" data-ract="del">지우기</button></span>` : ""}
      </div>`;
    }).join("");
    let form = "";
    if (!i.mine && me !== i.name) {
      form = `<div class="sh-rform"><input class="sh-rin" maxlength="400" autocapitalize="sentences" placeholder="이 표현으로 내 예문 쓰기"><button type="button" data-ract="add">등록</button></div>`;
    } else {
      form = `<div class="sh-rhint">내가 올린 표현이에요. 친구들이 예문 댓글을 달 수 있어요</div>`;
    }
    return `<div class="sh-replies"><div class="sh-rtitle">💬 예문 댓글 ${rs.length}</div>${list}${form}</div>`;
  }

  async function onReply(b){
    const art = b.closest(".sh-item"), it = items.find(x => x.id === art.dataset.id); if (!it || busy) return;
    const act = b.dataset.ract, row = b.closest(".sh-reply"), rid = row && row.dataset.rid;
    const code = store.get(K.code), keys = rmine();
    try {
      if (act === "add") {
        const input = art.querySelector(".sh-rin"), text = input.value.trim();
        if (!text) return toast("예문을 적어 주세요");
        if (!$("shName").value) { $("shName").focus(); $("shName").scrollIntoView({block:"center"}); return toast("위에서 내 이름을 먼저 골라 주세요"); }
        busy = true; b.disabled = true;
        const d = await api("POST", { action: "reply", code, itemId: it.id, name: $("shName").value, text });
        keys[d.reply.id] = d.key; saveRmine(keys);
        delete drafts[it.id];
        (it.replies = it.replies || []).push(d.reply);
        toast("예문을 달았어요");
      } else if (act === "edit") { replyEditing = rid; }
      else if (act === "cancel") { replyEditing = null; }
      else if (act === "save") {
        const text = row.querySelector(".sh-redit").value.trim();
        if (!text) return toast("예문을 적어 주세요");
        busy = true;
        await api("POST", { action: "replyEdit", code, id: rid, key: keys[rid], text });
        it.replies.find(r => r.id === rid).text = text.replace(/\s+/g, " ");
        replyEditing = null; toast("고쳤어요");
      } else if (act === "del") {
        if (!confirm("이 예문을 지울까요?")) return;
        busy = true;
        await api("POST", { action: "replyDelete", code, id: rid, key: keys[rid] });
        delete keys[rid]; saveRmine(keys);
        it.replies = it.replies.filter(r => r.id !== rid);
        toast("지웠어요");
      }
    } catch(err) { toast(err.message); }
    finally { busy = false; b.disabled = false; }
    renderList();
  }

  function onListClick(e){
    const say = e.target.closest("[data-say]");
    if (say) { speak(say.dataset.say); return; }
    const rb = e.target.closest("[data-ract]");
    if (rb) { onReply(rb); return; }
    const b = e.target.closest("[data-act]"); if (!b) return;
    const id = b.closest(".sh-item").dataset.id;
    const it = items.find(x => x.id === id); if (!it) return;
    if (b.dataset.act === "edit") setEditing(it);
    else if (confirm("이 표현을 지울까요?")) remove(it);
  }

  function setEditing(it){
    editing = it;
    $("shExpr").value = it ? it.expr : ""; $("shMean").value = it ? it.meaning : ""; $("shEx").value = it ? it.example : "";
    $("shSend").textContent = it ? "고쳐서 다시 올리기" : "올리기";
    $("shCancel").hidden = !it;
    if (it) { $("shName").value = it.name; $("shForm").scrollIntoView({ behavior: "smooth", block: "start" }); }
  }

  async function send(){
    if (busy) return;
    const name = $("shName").value, expr = $("shExpr").value.trim(), meaning = $("shMean").value.trim(), example = $("shEx").value.trim();
    if (!name) return toast("이름을 골라 주세요");
    if (!expr || !meaning || !example) return toast("표현, 뜻, 예문을 모두 적어 주세요");
    busy = true; const btn = $("shSend"); btn.disabled = true; btn.textContent = "AI가 검토하고 있어요… (10초쯤)";
    try {
      const code = store.get(K.code);
      if (editing) {
        const d = await api("POST", { action: "edit", code, id: editing.id, key: mine()[editing.id], expr, meaning, example });
        toast(d.item.status === "승인" ? "고친 표현이 승인됐어요" : "고친 표현을 다시 검토했어요");
      } else {
        const d = await api("POST", { action: "add", code, name, expr, meaning, example });
        const m = mine(); m[d.item.id] = d.key; saveMine(m);
        toast(d.item.status === "승인" ? "승인됐어요! 모두에게 보여요" : d.item.status === "보류" ? "보류됐어요. AI 의견을 확인해 주세요" : "올렸어요. 검토가 조금 늦어지고 있어요");
      }
      setEditing(null);
      filter = "me"; renderFilter();
      await loadList();
    } catch(err) {
      toast(err.message);
    } finally {
      busy = false; btn.disabled = false; btn.textContent = editing ? "고쳐서 다시 올리기" : "올리기";
    }
  }

  async function remove(it){
    try {
      await api("POST", { action: "delete", code: store.get(K.code), id: it.id, key: mine()[it.id] });
      const m = mine(); delete m[it.id]; saveMine(m);
      if (editing && editing.id === it.id) setEditing(null);
      toast("지웠어요");
      await loadList();
    } catch(err) { toast(err.message); }
  }

  // ---------- 듣기 / 알림 ----------
  function speak(text){
    if (!("speechSynthesis" in window)) return toast("이 브라우저는 읽어 주기를 지원하지 않아요");
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text); u.lang = "en-US"; u.rate = 0.95;
    const v = speechSynthesis.getVoices().find(v => /^en[-_]US/i.test(v.lang)); if (v) u.voice = v;
    speechSynthesis.speak(u);
  }
  let tt; function toast(msg){ const el = $("toast"); el.textContent = msg; el.classList.add("show"); clearTimeout(tt); tt = setTimeout(() => el.classList.remove("show"), 2600); }

  if (location.hash === "#share") showTab("s");
  else if (location.hash === "#speak") showTab("t");
  else if (store.get(K.tab) === "s" || store.get(K.tab) === "t") showTab(store.get(K.tab));
})();
