// 악보 가져오기: PDF/사진 올리기, 붙여넣기, 부분 자르기, AI 변환.

window.Importer = (() => {
  const $ = (id) => document.getElementById(id);
  let pages = []; // [{canvas, crop:{x,y,w,h}|null, on:boolean}]
  let onDone = null;
  let cropMode = false;

  function init(done) {
    onDone = done;
    const input = $("file");
    input.addEventListener("change", () => input.files.length && addFiles([...input.files]).then(() => (input.value = "")));
    const cam = $("camera");
    cam.addEventListener("change", () => cam.files.length && addFiles([...cam.files]).then(() => (cam.value = "")));
    const drop = $("drop");
    drop.addEventListener("dragover", (e) => {
      e.preventDefault();
      drop.classList.add("over");
    });
    drop.addEventListener("dragleave", () => drop.classList.remove("over"));
    drop.addEventListener("drop", (e) => {
      e.preventDefault();
      drop.classList.remove("over");
      addFiles([...e.dataTransfer.files]);
    });
    // 화면 캡처를 바로 붙여넣기 (Ctrl+V / Cmd+V)
    document.addEventListener("paste", (e) => {
      if ($("import").hidden) return;
      const files = [...e.clipboardData.items].filter((i) => i.type.startsWith("image/")).map((i) => i.getAsFile());
      if (files.length) {
        e.preventDefault();
        addFiles(files);
      }
    });
    $("convert").addEventListener("click", run);
    $("cropmode").addEventListener("click", () => {
      cropMode = !cropMode;
      $("cropmode").setAttribute("aria-pressed", String(cropMode));
      $("pages").classList.toggle("cropping", cropMode);
    });
    $("clearpages").addEventListener("click", () => {
      pages = [];
      renderPages();
    });
    $("savekey").addEventListener("click", () => {
      const k = $("apikey").value.trim();
      Convert.setKey(k);
      $("apikey").value = "";
      syncKey();
    });
    $("forgetkey").addEventListener("click", () => {
      Convert.setKey("");
      syncKey();
    });
    syncKey();
    OneDrive.init(addFiles);
    GDrive.init(addFiles);
  }

  async function syncKey() {
    const has = !!Convert.getKey();
    // Claude 안이면 확인이 끝날 때까지 키 칸을 숨겨둬요
    if (window.claude && !has) {
      $("keybox").hidden = true;
      $("claudenote").hidden = false;
      $("claudenote").textContent = "Claude 계정을 확인하는 중…";
    }
    $("keyset").hidden = !has;
    $("keyform").hidden = has;
    const m = await Convert.method();
    const inClaude = m.kind === "claude" || (has && !!(await Convert.claudeAvailable()));
    // Claude 안에서 열면 로그인한 Claude 계정으로 변환하므로 API 키 칸을 숨겨요
    $("keybox").hidden = inClaude && !has;
    $("claudenote").hidden = !inClaude || has;
    $("claudenote").textContent = "Claude 계정으로 변환해요. API 키는 필요 없고, 처음 한 번 허락을 물어봐요.";
    $("openclaude").hidden = inClaude || has;
  }

  function status(text, bad) {
    const el = $("istatus");
    el.textContent = text;
    el.classList.toggle("bad", !!bad);
  }

  async function addFiles(files) {
    for (const f of files) {
      try {
        if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) await addPdf(f);
        else if (f.type.startsWith("image/")) await addImage(f);
        else status(`${f.name}: PDF나 사진 파일만 올릴 수 있어요.`, true);
      } catch (e) {
        status(`${f.name}을(를) 열지 못했어요: ${e.message}`, true);
      }
    }
    renderPages();
  }

  async function addPdf(file) {
    if (!window.pdfjsLib) throw new Error("PDF 도구를 불러오지 못했어요");
    status("PDF를 여는 중…");
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    for (let i = 1; i <= pdf.numPages; i++) {
      status(`PDF ${i}/${pdf.numPages}쪽 그리는 중…`);
      const page = await pdf.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      const vp = page.getViewport({ scale: Math.min(3, 1800 / v1.width) });
      const c = document.createElement("canvas");
      c.width = vp.width;
      c.height = vp.height;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp }).promise;
      pages.push({ canvas: c, crop: null, on: true, name: `${file.name} ${i}쪽` });
    }
    status("");
  }

  async function addImage(file) {
    const img = await createImageBitmap(file);
    const scale = Math.min(1, 2000 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale);
    c.height = Math.round(img.height * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    pages.push({ canvas: c, crop: null, on: true, name: file.name && !/^image\.(jpe?g|png)$/i.test(file.name) ? file.name : `사진 ${pages.length + 1}` });
  }

  function renderPages() {
    const box = $("pages");
    box.innerHTML = "";
    $("pagebar").hidden = !pages.length;
    $("convert").disabled = !pages.some((p) => p.on);
    pages.forEach((p, idx) => {
      const card = document.createElement("figure");
      card.className = "page" + (p.on ? "" : " off");
      const head = document.createElement("figcaption");
      const lab = document.createElement("label");
      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.checked = p.on;
      cb.addEventListener("change", () => {
        p.on = cb.checked;
        card.classList.toggle("off", !p.on);
        $("convert").disabled = !pages.some((q) => q.on);
      });
      const name = document.createElement("span");
      name.textContent = p.name;
      lab.append(cb, name);
      const reset = document.createElement("button");
      reset.className = "ghost sm";
      reset.textContent = "자르기 취소";
      reset.hidden = !p.crop;
      reset.addEventListener("click", () => {
        p.crop = null;
        renderPages();
      });
      head.append(lab, reset);

      const wrap = document.createElement("div");
      wrap.className = "pagewrap";
      const shown = p.canvas;
      shown.className = "pagecanvas";
      const box2 = document.createElement("div");
      box2.className = "cropbox";
      wrap.append(shown, box2);
      const drawCrop = () => {
        box2.hidden = !p.crop;
        if (!p.crop) return;
        const k = 100 / p.canvas.width;
        const kh = 100 / p.canvas.height;
        box2.style.cssText = `left:${p.crop.x * k}%;top:${p.crop.y * kh}%;width:${p.crop.w * k}%;height:${p.crop.h * kh}%`;
      };
      drawCrop();
      // 드래그로 자를 부분 고르기
      let start = null;
      const pt = (e) => {
        const r = shown.getBoundingClientRect();
        return {
          x: Math.max(0, Math.min(p.canvas.width, ((e.clientX - r.left) / r.width) * p.canvas.width)),
          y: Math.max(0, Math.min(p.canvas.height, ((e.clientY - r.top) / r.height) * p.canvas.height)),
        };
      };
      wrap.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "touch" && !cropMode) return; // 폰: '부분 자르기'를 켰을 때만 (아니면 스크롤)
        wrap.setPointerCapture(e.pointerId);
        start = pt(e);
      });
      wrap.addEventListener("pointermove", (e) => {
        if (!start) return;
        const q = pt(e);
        p.crop = { x: Math.min(start.x, q.x), y: Math.min(start.y, q.y), w: Math.abs(q.x - start.x), h: Math.abs(q.y - start.y) };
        drawCrop();
      });
      wrap.addEventListener("pointerup", () => {
        start = null;
        if (p.crop && (p.crop.w < 30 || p.crop.h < 20)) p.crop = null;
        renderPagesSoon();
      });
      card.append(head, wrap);
      box.appendChild(card);
      void idx;
    });
  }
  let t = 0;
  const renderPagesSoon = () => {
    clearTimeout(t);
    t = setTimeout(renderPages, 0);
  };

  function pageBlob(p) {
    let src = p.canvas;
    if (p.crop) {
      src = document.createElement("canvas");
      src.width = Math.round(p.crop.w);
      src.height = Math.round(p.crop.h);
      src.getContext("2d").drawImage(p.canvas, p.crop.x, p.crop.y, p.crop.w, p.crop.h, 0, 0, src.width, src.height);
    }
    return new Promise((ok) => src.toBlob(ok, "image/jpeg", 0.88));
  }

  let busy = false;
  async function run() {
    if (busy) return;
    const chosen = pages.filter((p) => p.on);
    if (!chosen.length) return;
    busy = true;
    $("convert").disabled = true;
    try {
      const blobs = await Promise.all(chosen.map(pageBlob));
      const hints = { title: $("ititle").value.trim(), bpm: parseInt($("ibpm").value, 10) || 0 };
      const song = await Convert.convert(blobs, hints, (i, n) =>
        status(i < n ? `AI가 악보를 읽는 중… ${i + 1}/${n} (한 장에 1분 정도 걸려요)` : "정리하는 중…")
      );
      if (!song.bars.length) throw new Error("악보에서 마디를 찾지 못했어요. 악보 부분만 잘라서 다시 해 보세요.");
      status("");
      onDone(song);
    } catch (e) {
      if (e.message === "NEED_KEY") {
        status("먼저 아래에 Anthropic API 키를 넣어 주세요.", true);
        $("apikey").focus();
      } else if (e.status === 401 || /authentication|invalid x-api-key/i.test(e.message)) {
        status("API 키가 맞지 않아요. 키를 다시 확인해 주세요.", true);
      } else if (e.status === 429) {
        status("요청이 너무 많아요. 잠시 뒤에 다시 해 주세요.", true);
      } else {
        status(`변환하지 못했어요: ${e.message}`, true);
      }
    } finally {
      busy = false;
      $("convert").disabled = !pages.some((p) => p.on);
    }
  }

  return { init, addFiles };
})();
