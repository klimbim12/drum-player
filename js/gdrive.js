// 구글 드라이브에서 악보 고르기 (Google Picker + Google 로그인).
// js/config.js의 GOOGLE_CLIENT_ID, GOOGLE_API_KEY, GOOGLE_APP_ID가 있어야 동작해요.
// 권한은 drive.file: 사용자가 고른 파일만 읽어요. Claude 페이지 안에서는 로그인 창이 막혀서 숨겨요.

window.GDrive = (() => {
  const $ = (id) => document.getElementById(id);
  const SCOPE = "https://www.googleapis.com/auth/drive.file";
  const cfg = () => window.APP_CONFIG || {};
  let tokenClient = null;
  let token = null;
  let ready = null;

  function init(addFiles) {
    const c = cfg();
    if (!c.GOOGLE_CLIENT_ID || !c.GOOGLE_API_KEY || !c.GOOGLE_APP_ID || window.claude) return;
    const btn = $("gdbtn");
    btn.hidden = false;
    btn.addEventListener("click", () => open(addFiles).catch((e) => status(`구글 드라이브를 열지 못했어요: ${e.message || e}`, true)));
  }

  function status(t, bad) {
    const el = $("istatus");
    el.textContent = t;
    el.classList.toggle("bad", !!bad);
  }

  function loadScript(src) {
    return new Promise((ok, no) => {
      const s = document.createElement("script");
      s.src = src;
      s.onload = ok;
      s.onerror = () => no(new Error("구글 도구를 불러오지 못했어요"));
      document.head.appendChild(s);
    });
  }

  function load() {
    if (!ready) {
      ready = Promise.all([
        loadScript("https://apis.google.com/js/api.js").then(() => new Promise((ok) => gapi.load("picker", ok))),
        loadScript("https://accounts.google.com/gsi/client"),
      ]);
    }
    return ready;
  }

  function getToken() {
    return new Promise((ok, no) => {
      if (!tokenClient) {
        tokenClient = google.accounts.oauth2.initTokenClient({ client_id: cfg().GOOGLE_CLIENT_ID, scope: SCOPE, callback: () => {} });
      }
      tokenClient.callback = (r) => (r.error ? no(new Error(r.error)) : ok((token = r.access_token)));
      tokenClient.error_callback = (e) => no(new Error(e.type === "popup_closed" ? "로그인 창이 닫혔어요" : e.message || e.type));
      tokenClient.requestAccessToken({ prompt: token ? "" : "select_account" });
    });
  }

  async function open(addFiles) {
    status("구글 드라이브를 여는 중…");
    await load();
    const t = await getToken();
    const view = new google.picker.DocsView(google.picker.ViewId.DOCS)
      .setMimeTypes("application/pdf,image/png,image/jpeg,image/webp,image/gif,image/heic")
      .setIncludeFolders(true)
      .setMode(google.picker.DocsViewMode.LIST);
    const picker = new google.picker.PickerBuilder()
      .addView(view)
      .enableFeature(google.picker.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(t)
      .setDeveloperKey(cfg().GOOGLE_API_KEY)
      .setAppId(cfg().GOOGLE_APP_ID)
      .setLocale("ko")
      .setCallback(async (data) => {
        if (data.action === google.picker.Action.CANCEL) return status("");
        if (data.action !== google.picker.Action.PICKED) return;
        const docs = data[google.picker.Response.DOCUMENTS] || [];
        try {
          const files = [];
          for (let i = 0; i < docs.length; i++) {
            status(`구글 드라이브에서 내려받는 중… ${i + 1}/${docs.length}`);
            files.push(await download(docs[i], t));
          }
          status("");
          addFiles(files);
        } catch (e) {
          status(`내려받지 못했어요: ${e.message}`, true);
        }
      })
      .build();
    status("");
    picker.setVisible(true);
  }

  async function download(doc, t) {
    const id = doc[google.picker.Document.ID];
    const name = doc[google.picker.Document.NAME] || "악보";
    const mime = doc[google.picker.Document.MIME_TYPE] || "";
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}?alt=media`, {
      headers: { Authorization: "Bearer " + t },
    });
    if (!res.ok) throw new Error(`${name} (${res.status})`);
    const blob = await res.blob();
    return new File([blob], name, { type: mime || blob.type });
  }

  return { init };
})();
