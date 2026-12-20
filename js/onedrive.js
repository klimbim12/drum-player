// 원드라이브에서 악보 고르기 (Microsoft 로그인 + Microsoft Graph).
// js/config.js의 ONEDRIVE_CLIENT_ID가 있어야 동작해요. Claude 페이지 안에서는 로그인 창이 막혀서 숨겨요.

window.OneDrive = (() => {
  const $ = (id) => document.getElementById(id);
  const MSAL_URL = "https://cdn.jsdelivr.net/npm/@azure/msal-browser@4.30.0/lib/msal-browser.min.js";
  const SCOPES = ["Files.Read"];
  const GRAPH = "https://graph.microsoft.com/v1.0";
  const OK = /\.(pdf|png|jpe?g|webp|gif|heic)$/i;
  let app = null;
  let stack = []; // [{id, name}] 지금 보고 있는 폴더 경로
  let picked = new Map(); // id -> item

  const clientId = () => (window.APP_CONFIG && window.APP_CONFIG.ONEDRIVE_CLIENT_ID) || "";

  function init(addFiles) {
    const btn = $("odbtn");
    if (!clientId() || window.claude) return; // 설정이 없거나 Claude 안이면 버튼을 숨겨둬요
    btn.hidden = false;
    btn.addEventListener("click", open);
    $("odclose").addEventListener("click", close);
    $("odup").addEventListener("click", () => {
      if (stack.length > 1) {
        stack.pop();
        list();
      }
    });
    $("odsearchform").addEventListener("submit", (e) => {
      e.preventDefault();
      const q = $("odq").value.trim();
      if (q) search(q);
      else list();
    });
    $("odtake").addEventListener("click", async () => {
      const items = [...picked.values()];
      if (!items.length) return;
      msg(`${items.length}개 내려받는 중…`);
      try {
        const files = [];
        for (const it of items) files.push(await download(it));
        close();
        addFiles(files);
      } catch (e) {
        msg(`내려받지 못했어요: ${e.message}`, true);
      }
    });
  }

  function msg(t, bad) {
    const el = $("odmsg");
    el.textContent = t;
    el.classList.toggle("bad", !!bad);
  }

  function loadScript(src) {
    return new Promise((ok, no) => {
      if (window.msal) return ok();
      const s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = () => no(new Error("로그인 도구를 불러오지 못했어요"));
      document.head.appendChild(s);
    });
  }

  async function token() {
    if (!app) {
      await loadScript(MSAL_URL);
      app = new msal.PublicClientApplication({
        auth: {
          clientId: clientId(),
          authority: "https://login.microsoftonline.com/" + ((window.APP_CONFIG && window.APP_CONFIG.ONEDRIVE_TENANT) || "common"),
          redirectUri: location.origin + location.pathname,
        },
        cache: { cacheLocation: "localStorage" },
      });
      await app.initialize();
    }
    let account = app.getAllAccounts()[0];
    if (!account) account = (await app.loginPopup({ scopes: SCOPES, prompt: "select_account" })).account;
    try {
      return (await app.acquireTokenSilent({ scopes: SCOPES, account })).accessToken;
    } catch {
      return (await app.acquireTokenPopup({ scopes: SCOPES, account })).accessToken;
    }
  }

  async function graph(path) {
    const res = await fetch(GRAPH + path, { headers: { Authorization: "Bearer " + (await token()) } });
    if (!res.ok) throw new Error(`원드라이브 오류 (${res.status})`);
    return res.json();
  }

  async function open() {
    $("onedrive").hidden = false;
    picked = new Map();
    stack = [{ id: "root", name: "내 파일" }];
    msg("원드라이브에 로그인하는 중…");
    try {
      await token();
      await list();
    } catch (e) {
      msg(/popup|user_cancelled|interaction/i.test(e.message || e.errorCode) ? "로그인 창이 닫혔어요. 다시 눌러 주세요." : `로그인하지 못했어요: ${e.message}`, true);
    }
  }

  function close() {
    $("onedrive").hidden = true;
  }

  async function list() {
    const cur = stack[stack.length - 1];
    $("odpath").textContent = stack.map((s) => s.name).join(" / ");
    $("odup").disabled = stack.length < 2;
    msg("불러오는 중…");
    const path = cur.id === "root" ? "/me/drive/root/children" : `/me/drive/items/${encodeURIComponent(cur.id)}/children`;
    const data = await graph(`${path}?$top=500&$orderby=name`);
    render(data.value || []);
  }

  async function search(q) {
    $("odpath").textContent = `"${q}" 검색 결과`;
    msg("찾는 중…");
    const data = await graph(`/me/drive/root/search(q='${encodeURIComponent(q.replace(/'/g, "''"))}')?$top=200`);
    render((data.value || []).filter((i) => i.folder || OK.test(i.name)));
  }

  function render(items) {
    const ul = $("odlist");
    ul.innerHTML = "";
    const folders = items.filter((i) => i.folder);
    const files = items.filter((i) => i.file && OK.test(i.name));
    msg(folders.length + files.length ? "" : "여기에는 PDF나 사진이 없어요.");
    for (const f of folders) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.className = "odrow folder";
      b.textContent = f.name;
      b.addEventListener("click", () => {
        stack.push({ id: f.id, name: f.name });
        list().catch((e) => msg(e.message, true));
      });
      li.appendChild(b);
      ul.appendChild(li);
    }
    for (const f of files) {
      const li = document.createElement("li");
      const lab = document.createElement("label");
      lab.className = "odrow";
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = picked.has(f.id);
      cb.addEventListener("change", () => {
        cb.checked ? picked.set(f.id, f) : picked.delete(f.id);
        syncTake();
      });
      const name = document.createElement("span");
      name.textContent = f.name;
      lab.append(cb, name);
      li.appendChild(lab);
      ul.appendChild(li);
    }
    syncTake();
  }

  function syncTake() {
    const n = picked.size;
    $("odtake").disabled = !n;
    $("odtake").textContent = n ? `${n}개 가져오기` : "가져오기";
  }

  async function download(item) {
    let url = item["@microsoft.graph.downloadUrl"];
    if (!url) url = (await graph(`/me/drive/items/${encodeURIComponent(item.id)}`))["@microsoft.graph.downloadUrl"];
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${item.name} (${res.status})`);
    const blob = await res.blob();
    const type = /\.pdf$/i.test(item.name) ? "application/pdf" : blob.type || (item.file && item.file.mimeType) || "image/jpeg";
    return new File([blob], item.name, { type });
  }

  return { init };
})();
