// Vercel 版：claude.ai の「データ保存・ログイン・ファイル保存」を Supabase で置き換える部品。
// アプリ本体（nyukin-kanri.html）は claude.use("db") などを呼ぶだけなので、ここで同じ形の道具を用意する。
// ※ 下の公開キーはブラウザに置く前提のキーです。データはログイン＋登録済みの人だけが読めるよう、
//    データベース側のルール（RLS）で守っています。
(() => {
  const SUPABASE_URL = "https://uyknmkevmxcfwpfrhmwu.supabase.co";
  const SUPABASE_KEY = "sb_publishable_unVzvqjr7gS7vjf7lCpEng_g-fyezDx";
  const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: "implicit" },
  });

  const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  let session = null, role = null;

  // ---------- ログイン画面 ----------
  const gate = document.createElement("div");
  gate.id = "nkGate";
  gate.innerHTML = `<style>
    #nkGate{position:fixed;inset:0;z-index:1000;display:grid;place-items:center;background:var(--bg);padding:16px}
    #nkGate .box{width:min(400px,100%);background:var(--surface);border:1px solid var(--line);border-top:4px solid var(--accent);border-radius:12px;padding:24px;display:grid;gap:14px}
    #nkGate h1{margin:0;font-size:20px}
    #nkGate input{width:100%;padding:10px 12px;border:1px solid var(--line);border-radius:8px;font:inherit;background:var(--surface);color:var(--ink)}
    #nkGate button{padding:10px 14px;border:0;border-radius:8px;background:var(--accent);color:var(--accent-ink);font:inherit;font-weight:700;cursor:pointer}
    #nkGate button.sub{background:var(--sunk);color:var(--ink)}
    #nkGate .msg{font-size:13px;color:var(--muted)}
    #nkGate .err{font-size:13px;color:var(--bad)}
  </style><div class="box" id="nkBox"><p class="msg">読み込んでいます…</p></div>`;
  const mountGate = () => document.body.appendChild(gate);
  if (document.body) mountGate(); else document.addEventListener("DOMContentLoaded", mountGate);
  const box = () => gate.querySelector("#nkBox");
  const $g = (id) => gate.querySelector("#" + id);

  function showLogin(note){
    box().innerHTML = `<h1>入金管理 ログイン</h1>
      <p class="msg">登録されたメールアドレスを入れてください。ログイン用のリンクをメールで送ります。</p>
      <input type="email" id="nkEmail" placeholder="name@example.com" autocomplete="email">
      <button id="nkSend">ログインリンクを送る</button>
      <div id="nkNote" class="${note && note.err ? "err" : "msg"}">${esc(note ? note.text : "")}</div>`;
    const send = async () => {
      const email = $g("nkEmail").value.trim().toLowerCase();
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { setNote("メールアドレスの形が正しくありません", true); return; }
      $g("nkSend").disabled = true;
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
      $g("nkSend").disabled = false;
      if (error) setNote("送れませんでした：" + (error.message || "時間をおいてもう一度お試しください"), true);
      else setNote("メールを送りました。届いたメールのリンクを押すとログインできます（このページは閉じて大丈夫です）。");
    };
    $g("nkSend").onclick = send;
    $g("nkEmail").onkeydown = e => { if (e.key === "Enter") send(); };
  }
  function setNote(text, err){ const n = $g("nkNote"); if (n){ n.textContent = text; n.className = err ? "err" : "msg"; } }
  function showNotMember(email){
    box().innerHTML = `<h1>入金管理</h1>
      <p class="err">${esc(email)} は、まだ使う人として登録されていません。</p>
      <p class="msg">管理者に「設定 → 使う人」から追加してもらってください。</p>
      <button class="sub" id="nkOut">別のメールでログインする</button>`;
    $g("nkOut").onclick = async () => { await sb.auth.signOut(); showLogin(); };
  }

  // ログインして、使う人として登録済みと確認できたら resolve する
  const ready = new Promise(resolve => {
    let done = false;
    const wantLogin = new URLSearchParams(location.search).has("login");
    const isOpen = async () => { try { const { data } = await sb.rpc("open_access"); return data === true; } catch (e) { return false; } };
    const openUp = () => { role = "open"; done = true; gate.remove(); resolve(); };
    const check = async (s) => {
      if (done) return;
      session = s;
      if (!s) { if (!wantLogin && await isOpen()) { if (!done) openUp(); return; } showLogin(); return; }
      const { data, error } = await sb.rpc("join_app");
      if (error) { showLogin({ text: "確認できませんでした。もう一度ログインしてください。", err: true }); return; }
      if (!data) { if (await isOpen()) { openUp(); return; } showNotMember(s.user.email); return; }
      role = data; done = true;
      if (location.hash.includes("access_token")) history.replaceState(null, "", location.pathname);
      gate.remove();
      resolve();
    };
    sb.auth.getSession().then(({ data }) => check(data.session));
    sb.auth.onAuthStateChange((ev, s) => { if (ev === "SIGNED_IN" || ev === "INITIAL_SESSION") check(s); if (ev === "SIGNED_OUT") location.reload(); });
  });

  // ---------- データ（claude.ai の db と同じ形） ----------
  const newId = () => (crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2)).replace(/-/g, "").slice(0, 20);
  const fail = (error) => { if (error) throw error; };
  function docRef(collection, id){
    return {
      id,
      async get(){ const { data, error } = await sb.from("docs").select("data").eq("collection", collection).eq("id", id).maybeSingle(); fail(error); return { id, exists: !!data, data: () => data ? data.data : undefined }; },
      async set(obj){ const { error } = await sb.from("docs").upsert({ collection, id, data: obj }); fail(error); },
      async update(patch){ const { error } = await sb.rpc("merge_doc", { p_collection: collection, p_id: id, p_patch: patch }); fail(error); },
      async delete(){ const { error } = await sb.from("docs").delete().eq("collection", collection).eq("id", id); fail(error); },
    };
  }
  const listeners = {}; // collection -> Set of {cb, err}
  const cache = {};     // collection -> Map(id -> data)
  let channel = null;
  const emit = (collection) => {
    const m = cache[collection]; if (!m) return;
    const docs = [...m.entries()].map(([id, d]) => ({ id, data: () => d }));
    const snap = { docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false } };
    (listeners[collection] || new Set()).forEach(l => { try { l.cb(snap); } catch (e) { console.error(e); } });
  };
  async function load(collection){
    const { data, error } = await sb.from("docs").select("id,data").eq("collection", collection).limit(10000);
    if (error) { (listeners[collection] || new Set()).forEach(l => l.err && l.err(error)); return; }
    cache[collection] = new Map(data.map(r => [r.id, r.data]));
    emit(collection);
  }
  function ensureChannel(){
    if (channel) return;
    channel = sb.channel("docs-all")
      .on("postgres_changes", { event: "*", schema: "public", table: "docs" }, (p) => {
        const row = p.eventType === "DELETE" ? p.old : p.new;
        const c = row && row.collection; if (!c || !cache[c]) return;
        if (p.eventType === "DELETE") cache[c].delete(row.id); else cache[c].set(row.id, row.data);
        emit(c);
      })
      .subscribe((status) => { if (status === "SUBSCRIBED") Object.keys(listeners).forEach(load); });
    document.addEventListener("visibilitychange", () => { if (!document.hidden) Object.keys(listeners).forEach(load); });
  }
  const db = {
    doc(path){ const [c, id] = String(path).split("/"); return docRef(c, id); },
    collection(name){
      return {
        doc(id){ return docRef(name, id || newId()); },
        async add(obj){ const ref = docRef(name, newId()); await ref.set(obj); return ref; },
        onSnapshot(cb, err){
          (listeners[name] ||= new Set()).add({ cb, err });
          ensureChannel(); load(name);
          return () => {};
        },
      };
    },
  };

  // ---------- 使う人・ログイン中の人 ----------
  const user = {
    async id(){ return session && session.user.id; },
    async can(what){ return what === "data.write" ? (role === "admin" || role === "member" || role === "open") : true; },
    async profiles(ids){
      const { data } = await sb.from("profiles").select("id,name,email").in("id", ids);
      const out = {}; (data || []).forEach(p => out[p.id] = { name: p.name || p.email }); return out;
    },
  };
  // 設定画面から使う：アカウントと「使う人」の管理
  window.nkAccount = {
    email: () => session && session.user.email,
    role: () => role,
    signOut: () => sb.auth.signOut(),
    loginUrl: () => location.origin + location.pathname + "?login",
    async openAccess(){ const { data } = await sb.from("app_settings").select("value").eq("key", "open_access").maybeSingle(); return !!(data && data.value === true); },
    async setOpenAccess(on){ const { error } = await sb.from("app_settings").update({ value: !!on }).eq("key", "open_access"); fail(error); },
    async listUsers(){ const { data, error } = await sb.from("allowed_users").select("email,name,role").order("added_at"); fail(error); return data; },
    async addUser(email, name, r){ const { error } = await sb.from("allowed_users").upsert({ email: String(email).trim().toLowerCase(), name: name || null, role: r || "member" }); fail(error); },
    async removeUser(email){ const { error } = await sb.from("allowed_users").delete().eq("email", email); fail(error); },
  };

  // ---------- ファイル保存（CSV） ----------
  const downloads = {
    async save({ filename, data }){
      const blob = data instanceof Blob ? data : new Blob([data], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = filename;
      document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    },
  };

  // ---------- ファイル置き場（契約書のひな形など） ----------
  // Supabase Storage の非公開の置き場「templates」に保存する。読み書きできる人はデータと同じルール。
  const BUCKET = "templates";
  const assets = {
    raw: true, // claude.ai 版と違い、Word などもそのまま保存できる
    async upload(blob, opts){
      const name = (blob && blob.name) || "";
      const ext = (name.match(/\.[A-Za-z0-9]{1,6}$/) || [""])[0].toLowerCase();
      const path = newId() + ext;
      const { error } = await sb.storage.from(BUCKET).upload(path, blob, { contentType: (opts && opts.type) || blob.type || "application/octet-stream", upsert: false });
      fail(error);
      return { id: path, url: "", sizeBytes: blob.size, contentType: (opts && opts.type) || blob.type };
    },
    async read(id){ const { data, error } = await sb.storage.from(BUCKET).download(id); fail(error); return data; },
    async delete(id){ const { error } = await sb.storage.from(BUCKET).remove([id]); fail(error); return { deleted: true }; },
  };

  const caps = { db, user, downloads, assets };
  window.claude = { use: async (name) => { await ready; return caps[name] || null; } };
})();
