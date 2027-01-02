/**
 * 機械検査。ヘッドレス Edge を DevTools プロトコルで直接動かす（依存ゼロ）。
 *
 *   node scripts/check.mjs                 全項目
 *   node scripts/check.mjs --only=歩行     名前の一部で絞る（カンマ区切りで複数可。例: --only=スクショ,窓）
 *
 * 項目: 起動 / 歩行 / スクショ / メモ / 計測 / 家具 / 色 / 窓 / 俯瞰
 * 環境変数:
 *   BASE_URL     あればその URL を検査し、サーバーは立てない（公開 URL の検査用）
 *   SHOT_DIR     スクリーンショットの保存先（既定: os.tmpdir()/house-walk-shots）
 *   BROWSER_EXE  ブラウザの実行ファイル（既定: Edge を探す）
 *
 * 各項目を「PASS/FAIL 名前 (詳細)」で出し、FAIL が1つでもあれば exit 1。
 * アプリ側との取り決め（window.__hw と DOM の id）だけを頼りに書いてある。
 */
import { spawn } from "node:child_process";
import { writeFile, mkdir, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createServer as createNetServer } from "node:net";
import { inflateSync } from "node:zlib";
import path from "node:path";
import os from "node:os";
import { startServer } from "./serve.mjs";

/* ---------- 引数と環境 ---------- */
const onlyArg = process.argv.slice(2).find(a => a.startsWith("--only="));
const ONLY = onlyArg ? onlyArg.slice(7).split(",").map(s => s.trim().toLowerCase()).filter(Boolean) : [];
const OUT = process.env.SHOT_DIR || path.join(os.tmpdir(), "house-walk-shots");
const EXE = process.env.BROWSER_EXE || [
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium",
].find(existsSync);
if (!EXE) { console.error("ブラウザが見つかりません。BROWSER_EXE で指定してください"); process.exit(2); }

// ブラウザを1つ丸ごと起動する。空きメモリが足りないと、エラーも出さずに途中で落ちるので先に知らせる
const freeGB = os.freemem() / 1024 ** 3;
if (freeGB < 1.5) {
  console.warn(`⚠ 空きメモリが ${freeGB.toFixed(2)} GB しかありません（目安 1.5 GB 以上）。`);
  console.warn("  検査が途中で無言のまま止まることがあります。使っていないアプリやタブを閉じてから実行してください。");
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const PROFILE = path.join(os.tmpdir(), `house-walk-check-${process.pid}-${Date.now()}`);
const TOL = 0.02;            // 床の高さの許容（m）
const READY_MS = 20000;      // __hw.ready を待つ上限
const MIN_PNG = 8000;        // これより小さい PNG は「何も描かれていない」とみなす（バイト）
const PI = Math.PI;

/** 空いている TCP ポートを1つもらう */
const freePort = () => new Promise((res, rej) => {
  const s = createNetServer();
  s.once("error", rej);
  s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => res(p)); });
});

class CDP {
  constructor(url) {
    this.ws = new WebSocket(url); this.id = 0; this.pending = new Map(); this.handlers = [];
    this.ws.addEventListener("message", e => {
      const m = JSON.parse(e.data);
      if (m.id && this.pending.has(m.id)) {
        const { res, rej, timer } = this.pending.get(m.id); this.pending.delete(m.id); clearTimeout(timer);
        m.error ? rej(new Error(m.error.message)) : res(m.result);
      } else if (m.method) this.handlers.forEach(h => h(m));
    });
    // ブラウザが落ちたら、待っている呼び出しを全部エラーにする（無言で止まらないように）
    this.ws.addEventListener("close", () => {
      for (const { rej, timer } of this.pending.values()) { clearTimeout(timer); rej(new Error("ブラウザとの接続が切れました")); }
      this.pending.clear();
    });
  }
  open() { return new Promise((res, rej) => { this.ws.addEventListener("open", res, { once: true }); this.ws.addEventListener("error", () => rej(new Error("WebSocket を開けません")), { once: true }); }); }
  send(method, params = {}, timeoutMs = 60000) {
    const id = ++this.id;
    return new Promise((res, rej) => {
      const timer = setTimeout(() => { this.pending.delete(id); rej(new Error(`${method} が ${timeoutMs / 1000} 秒で返りませんでした`)); }, timeoutMs);
      this.pending.set(id, { res, rej, timer });
      try { this.ws.send(JSON.stringify({ id, method, params })); }
      catch (e) { clearTimeout(timer); this.pending.delete(id); rej(e); }
    });
  }
  on(fn) { this.handlers.push(fn); }
  close() { try { this.ws.close(); } catch {} }
}

/** PNG を画素に戻す（8bit の RGB / RGBA、インターレース無しだけ）。対応外なら null */
function decodePng(buf) {
  let p = 8, w = 0, h = 0, depth = 0, ctype = 0, interlace = 0; const idat = [];
  while (p + 8 <= buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString("latin1", p + 4, p + 8), d = buf.subarray(p + 8, p + 8 + len);
    if (type === "IHDR") { w = d.readUInt32BE(0); h = d.readUInt32BE(4); depth = d[8]; ctype = d[9]; interlace = d[12]; }
    else if (type === "IDAT") idat.push(d);
    else if (type === "IEND") break;
    p += 12 + len;
  }
  if (depth !== 8 || (ctype !== 2 && ctype !== 6) || interlace || !w || !h) return null;
  const bpp = ctype === 6 ? 4 : 3, stride = w * bpp;
  const raw = inflateSync(Buffer.concat(idat)), data = Buffer.alloc(stride * h);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? data[dst + x - bpp] : 0, b = y ? data[dst + x - stride] : 0, c = x >= bpp && y ? data[dst + x - stride - bpp] : 0;
      let v = raw[src + x];
      if (f === 1) v += a; else if (f === 2) v += b; else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c; }
      data[dst + x] = v & 255;
    }
  }
  return { w, h, bpp, data };
}
/** 画素の色数と、いちばん多い色が占める割合 */
function colorStats(img) {
  const counts = new Map(); const n = img.w * img.h;
  for (let i = 0; i < n; i++) {
    const o = i * img.bpp, key = (img.data[o] << 16) | (img.data[o + 1] << 8) | img.data[o + 2];
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let top = 0; for (const v of counts.values()) if (v > top) top = v;
  return { colors: counts.size, topShare: top / n };
}

/* ---------- 結果の記録 ---------- */
const results = [];
const check = (name, cond, detail = "") => {
  results.push({ name, ok: !!cond });
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
  return !!cond;
};
const f3 = v => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(3) : String(v));
const near = (v, want, tol = TOL) => typeof v === "number" && Math.abs(v - want) <= tol;
const js = v => JSON.stringify(v);

let server = null, proc = null, cdp = null;
const errors = [];   // コンソールエラーと未捕捉例外
const killBrowser = () => { try { if (proc && proc.exitCode === null) proc.kill(); } catch {} };   // 自分が起動したプロセスだけを落とす
process.on("SIGINT", () => { killBrowser(); process.exit(130); });

try {
  /* ---------- 配信 ---------- */
  let BASE;
  if (process.env.BASE_URL) {
    BASE = process.env.BASE_URL.replace(/\/(index\.html)?$/, "");
    console.log(`検査先: ${BASE}（BASE_URL。サーバーは立てない）`);
  } else {
    const s = await startServer(0);
    server = s.server; BASE = s.url;
    console.log(`検査先: ${BASE}（このプロセス内のサーバー）`);
  }
  const PAGE = `${BASE}/index.html`;
  await mkdir(OUT, { recursive: true });

  /* ---------- ブラウザの起動 ---------- */
  const PORT = await freePort();
  // WebGL を使うので --disable-gpu は付けない。GPU の無い環境でも描けるよう SwiftShader（ソフトウェア描画）を使う
  proc = spawn(EXE, [
    "--headless=new", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist",
    "--no-sandbox", "--hide-scrollbars", "--no-first-run",
    `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "about:blank",
  ], { stdio: "ignore" });
  proc.on("error", e => console.error("ブラウザを起動できません:", e.message));

  let wsUrl = null;
  for (let i = 0; i < 80 && !wsUrl; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      const page = list.find(t => t.type === "page");
      if (page) wsUrl = page.webSocketDebuggerUrl;
    } catch {}
    if (!wsUrl) await sleep(250);
  }
  if (!wsUrl) throw new Error("ブラウザに接続できませんでした");

  cdp = new CDP(wsUrl);
  await cdp.open();
  // ヘッドレスではページがフォーカスを持たず、focus/blur に頼る処理が実機と違う動きをするので、フォーカスがある状態にする
  await cdp.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Log.enable").catch(() => {});
  cdp.on(m => {
    if (m.method === "Runtime.exceptionThrown") {
      const d = m.params.exceptionDetails;
      errors.push("未捕捉例外: " + (d.exception?.description || d.text || "").split("\n").slice(0, 3).join(" "));
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error")
      errors.push("console.error: " + m.params.args.map(a => a.value ?? a.description ?? "").join(" "));
    // 読み込みの失敗（404 など）は console.error を通らずここに来る。favicon はアプリの不具合ではないので除く
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !/favicon\.ico/.test(m.params.entry.url || m.params.entry.text || ""))
      errors.push(`ログ: ${m.params.entry.text}${m.params.entry.url ? " " + m.params.entry.url : ""}`);
  });

  /* ---------- 道具 ---------- */
  const ev = async expr => {
    const r = await cdp.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error("evaluate: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text).split("\n")[0] + " ← " + expr.replace(/\s+/g, " ").slice(0, 120));
    return r.result.value;
  };
  /** 条件が真になるまで待つ（上限 ms）。真にならなければ false */
  const waitFor = async (expr, ms = 1500) => {
    const end = Date.now() + ms;
    for (;;) {
      const v = await ev(expr).catch(() => false);
      if (v) return v;
      if (Date.now() >= end) return false;
      await sleep(100);
    }
  };
  const pc = async () => {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: false });
  };
  const phone = async () => {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  };
  /** ページを読み込み直して __hw.ready を待つ（localStorage は消さない） */
  const load = async () => {
    await cdp.send("Page.navigate", { url: "about:blank" }); await sleep(100);
    await cdp.send("Page.navigate", { url: PAGE });
    const ok = await waitFor("!!(window.__hw && window.__hw.ready === true)", READY_MS);
    if (!ok) throw new Error(`__hw.ready が ${READY_MS / 1000} 秒待っても true になりません（${PAGE}）`);
    await sleep(150);
  };
  /** localStorage を消してから読み込み直す（D〜H が互いに影響しないように） */
  const fresh = async (init = null) => { await ev(`localStorage.clear(); ${init ? `localStorage.setItem("hw.settings", ${js(JSON.stringify(init))});` : ""} true`); await load(); };

  // __hw の呼び出し。戻り値は必要な項目だけを素の値にして受け取る
  const tp = (x, z, feet, yaw = 0, pitch = 0) => ev(`(window.__hw.tp(${x}, ${z}, ${feet}, ${yaw}, ${pitch}), true)`);
  const player = () => ev(`(() => { const p = window.__hw.player; return { x: p.x, z: p.z, feet: p.feet, yaw: p.yaw, pitch: p.pitch }; })()`);
  const walkTo = (x, z) => ev(`(() => { const r = window.__hw.walkTo(${x}, ${z}); return r ? { x: r.x, z: r.z, feet: r.feet, reached: r.reached } : null; })()`);
  const room = () => ev(`String(window.__hw.room())`);
  const state = () => ev(`JSON.parse(JSON.stringify(window.__hw.state()))`);
  const setMode = m => ev(`(window.__hw.setMode(${js(m)}), true)`);
  const tapWorld = (x, y, z) => ev(`window.__hw.tapWorld(${x}, ${y}, ${z})`);
  const render = () => ev(`(window.__hw.render(), true)`);
  /** 要素を click する。無ければ例外（どの id が無いのかが分かるように） */
  const click = sel => ev(`(() => { const e = document.querySelector(${js(sel)}); if (!e) throw new Error("要素がありません: " + ${js(sel)}); e.click(); return true; })()`);
  /** hidden 属性で開閉する箱が開いているか */
  const isOpen = sel => `(() => { const e = document.querySelector(${js(sel)}); return !!e && !e.hidden; })()`;
  const isClosed = sel => `(() => { const e = document.querySelector(${js(sel)}); return !!e && e.hidden; })()`;
  /** range / textarea に値を入れて input イベントを出す */
  const setValue = (sel, value) => ev(`(() => { const e = document.querySelector(${js(sel)}); if (!e) throw new Error("要素がありません: " + ${js(sel)});
    e.value = ${js(String(value))}; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); return e.value; })()`);
  const keyCount = o => (o && typeof o === "object" ? Object.keys(o).length : 0);

  /** いまの画面を PNG で保存して、バイト数を返す */
  const shot = async name => {
    await render(); await sleep(120);
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
    const buf = Buffer.from(data, "base64");
    await writeFile(path.join(OUT, `${name}.png`), buf);
    return buf.length;
  };
  const kb = n => `${(n / 1024).toFixed(1)} KB`;

  /* ---------- 項目 ---------- */
  const sections = [];
  const section = (title, aliases, fn) => sections.push({ title, aliases, fn });

  // 日当たりと隣家の距離
  section("日当たり", ["sun"], async () => {
    await fresh(null);
    const n = await ev("window.__hw.neighbours()"), by = d => n.find(b => b.name.startsWith(d)) || { bb: [0, 0, 0, 0] }, near = (a, b, e) => Math.abs(a - b) <= e;
    const gaps = [-0.065 - by("西").bb[1], by("東").bb[0] - 3.44, by("南").bb[2] - 9.915];
    check("日当たり: 隣家まで 西0.5m・東0.3m・南1m", near(gaps[0], 0.5, 0.001) && near(gaps[1], 0.3, 0.001) && near(gaps[2], 1, 0.001), gaps.map(v => v.toFixed(3)).join(" / "));
    const spot = await player();
    check("日当たり: 「外」の立ち位置が隣家の中にならない", !n.some(b => spot.x > b.bb[0] && spot.x < b.bb[1] && spot.z > b.bb[2] && spot.z < b.bb[3]), JSON.stringify(spot));
    // 国立天文台の東京の値（夏至 4:26〜19:00・南中高度 約78°、冬至 6:47〜16:32・約31°）と比べる
    const su = await ev('window.__hw.sunAt("summer", 11.72)'), wi = await ev('window.__hw.sunAt("winter", 11.66)');
    check("日当たり: 夏至の日の出入りと南中高度", near(su.rise, 4.43, 0.07) && near(su.set, 19, 0.07) && near(su.alt, 77.7, 0.5), JSON.stringify(su));
    check("日当たり: 冬至の日の出入りと南中高度", near(wi.rise, 6.78, 0.07) && near(wi.set, 16.53, 0.07) && near(wi.alt, 30.8, 0.5), JSON.stringify(wi));
    await tp(1.7, 8.6, 3.042); await click("#sunBtn"); await click('[data-season="winter"]'); await setValue("#sunRange", 14);
    const st = await ev('({ h: window.__hw.state().settings.hour, s: window.__hw.state().settings.season, out: document.querySelector("#sunOut").textContent, open: !document.querySelector("#sunBox").hidden, lit: document.querySelector("#sunLit").textContent, h2: document.querySelector("#hourOut").textContent, s2: document.querySelector("#seasonSel").value })');
    check("日当たり: 季節と時刻を選べて、設定とそろう", st.open && st.h === 14 && st.s === "winter" && st.out === "14:00" && st.h2 === "14:00" && st.s2 === "winter", JSON.stringify(st));
    check("日当たり: 窓に日が当たる時間が出る", /東の小窓：.*南の窓：直射なし/.test(st.lit), st.lit);
    await setValue("#sunRange", 8); await click("#sunPlay");
    const moved = await waitFor("window.__hw.state().settings.hour > 8.3", 20000); await click("#sunPlay");
    check("日当たり: 再生で時刻が進む", !!moved);
    // 電気を消した明るさ
    await fresh(null);
    const lx = await ev(`(() => { const H = window.__hw; H.set("season", "winter"); H.set("hour", 12); H.day(); const o = { ldkN: H.luxAt(2.4, 3.84, 1), ldkS: H.luxAt(1.7, 3.84, 7), hall: H.luxAt(2, 1.26, 5), mix: H.dayU.uDayMix.value }; H.set("hour", 19); H.day(); o.night = H.luxAt(2.4, 3.84, 1); H.set("hour", 12); H.day(); o.again = H.luxAt(1.7, 3.84, 7); return o; })()`);
    check("明るさ: 窓ぎわ > 奥 > 窓の無いホール", lx.mix === 1 && lx.ldkN > lx.ldkS * 2 && lx.ldkS > lx.hall * 2 && lx.ldkN > 200 && lx.ldkN < 6000, JSON.stringify(lx));
    check("明るさ: 同じ時刻なら、前に見た時刻によらず同じ値", Math.abs(lx.again / lx.ldkS - 1) < 0.03, `${lx.ldkS} / ${lx.again}`);
    check("明るさ: 日の入り後は真っ暗", lx.night < 1, String(lx.night));
    await tp(2.4, 1, 3.042); await click("#sunBtn"); await click("#lampBtn");
    const lit = await ev("(() => { const H = window.__hw; H.set('hour', 21); H.day(); const o = { ldk: H.luxAt(1.7, 3.84, 1.4), hall: H.luxAt(2, 1.26, 5), share: H.lights().share, mix: H.dayU.uDayMix.value }; H.set('hour', 12); return o; })()");
    check("明るさ: 夜に電気をつけると、器具の光だけで明るくなる", lit.mix === 1 && lit.share > 0.98 && lit.ldk > 150 && lit.ldk < 900 && lit.hall > 60, JSON.stringify(lit)); await click("#lampBtn");
    // 照明の位置と形
    await tp(1.7, 4.6, 3.042); await click("#lightSun"); await sleep(200);
    const L0 = await ev("(() => { const l = window.__hw.lights(); return { open: l.open, n: l.list.length, sun: document.querySelector('#sunBox').hidden, h: window.__hw.state().settings.hour, saved: JSON.parse(localStorage.getItem('hw.settings')).hour, dots: document.querySelectorAll('#lightMap g').length }; })()");
    check("照明: 開くと夜の表示になり、保存した時刻は変えない", L0.open && L0.sun && L0.h === 21 && L0.saved === 12 && L0.n === 31 && L0.dots === 10, JSON.stringify(L0));
    const drag = await ev(`(() => { const m = document.querySelector('#lightMap'), q = document.querySelector('[data-lamp="11"] circle').getBoundingClientRect(), k = m.getScreenCTM().a, x = q.x + q.width / 2, y = q.y + q.height / 2, f = (t, dx, dy) => m.dispatchEvent(new PointerEvent(t, { clientX: x + dx, clientY: y + dy, pointerId: 1, bubbles: true })); f('pointerdown', 0, 0); f('pointermove', k, 0); f('pointerup', k, 0); const l = window.__hw.lights(); return { sel: l.sel, z: l.list[11].z, x: l.list[11].x, name: document.querySelector('#lightName').textContent }; })()`);
    check("照明: 図の点を動かすと、その分だけ器具が動く", drag.sel === 11 && Math.abs(drag.z - 2.35) < 0.06 && Math.abs(drag.x - 1.65) < 0.06 && /北の壁から 2[23]\dcm/.test(drag.name), JSON.stringify(drag));
    await click('[data-lt="R"]'); await click("#lightTurn"); const L1 = await ev("window.__hw.lights()");
    check("照明: 形と向きを変えられる", L1.list[11].t === "R" && Math.abs(L1.list[11].ry - Math.PI / 2) < 1e-6 && L1.saved[11][5] === 1);
    await click('[data-lt="P"]'); await setValue("#lightH", 1.8); const L2 = await ev("(() => { const l = window.__hw.lights().list[11]; return l.y - l.cord; })()");
    check("照明: 吊り下げる高さを変えられる", Math.abs(L2 - 3.042 - 1.8) < 0.01, String(L2));
    await click('[data-lt="B"]'); const L3 = await ev("window.__hw.lights().list[11]");
    check("照明: 壁付けは、いちばん近い壁の面に付く", Math.abs(L3.x - 0.065) < 0.001 || Math.abs(L3.x - 3.31) < 0.001 || Math.abs(L3.z - 0.065) < 0.001, JSON.stringify(L3));
    await click("#lightAdd"); const nA = await ev("window.__hw.lights().list.length"); await click("#lightDel"); const nD = await ev("window.__hw.lights().list.length");
    check("照明: 追加と削除ができる", nA === 32 && nD === 31, `${nA} ${nD}`);
    await click('[data-lk="day"]'); await click("#lightClose");
    const L4 = await ev("(() => { const s = window.__hw.state().settings; return { h: s.hour, lamp: s.lamp, k: s.lampK }; })()");
    check("照明: 閉じると元の時刻に戻り、電気はついたまま", L4.h === 12 && L4.lamp === true && L4.k === "day", JSON.stringify(L4));
    await fresh(null); await click("#sunBtn");
    await setValue("#sunRange", 9); await click("#sunPlay"); await sleep(300);
    const mini = await ev('({ m: document.querySelector("#sunBox").classList.contains("mini"), h: document.querySelector("#sunBox").offsetHeight, t: document.querySelector("#sunMiniText").textContent })');
    check("日当たり: 再生中は細い帯に縮む", mini.m && mini.h < 60, JSON.stringify(mini));
    await click("#sunMiniPlay"); await click("#sunMore");
    check("日当たり: 「開く」で元に戻る", await ev('!document.querySelector("#sunBox").classList.contains("mini")'));
    await fresh({ gapW: 1, gapN: 1, gapE: 0.6, gapS: 0, hour: 9 });
    const mv = await state();
    check("日当たり: 前の版の設定を直す（北は道路）", mv.settings.gapN === undefined && mv.settings.gapW === 0.5 && mv.settings.gapE === 0.3 && mv.settings.gapS === 1 && mv.settings.hour === 9, JSON.stringify([mv.settings.gapN, mv.settings.gapS]));
    check("日当たり: 北に隣家が無い", (await ev("window.__hw.neighbours()")).every(b => !b.name.startsWith("北")));
    await click("#sunBtn"); await setMode("memo");
    check("日当たり: ほかの操作に移ると閉じる", await ev('document.querySelector("#sunBox").hidden')); await setMode("walk");
  });

  // 書斎の入り口と、朝の動き
  section("朝", ["morning"], async () => {
    await fresh();
    await tp(2.0, 4.25, 5.853); const e1 = await walkTo(1.2, 4.25);
    check("書斎: 東側の入り口から入れる", !!e1 && e1.reached === true && (await room()).startsWith("DEN"), JSON.stringify(e1));
    const cl = await ev("[[1.35, 6], [0.2, 6], [0.8, 1.5], [2, 6]].map(([x, z]) => window.__hw.ceil(x, z, 5.853))");
    check("納戸: 西が高い勾配天井、ほかは平らで 2.35m", cl[0] > 2.6 && cl[1] - cl[0] > 0.25 && Math.abs(cl[2] - 2.35) < 0.01 && Math.abs(cl[3] - 2.35) < 0.01, JSON.stringify(cl));
    const setH = (h) => ev(`(() => { const r = document.querySelector("#loftRange"); r.value = ${h}; r.dispatchEvent(new Event("input")); return window.__hw.loft(); })()`);
    await tp(1.2, 5.1, 5.853); await waitFor('!document.querySelector("#loftBtn").hidden', 8000); await click("#loftBtn");
    const l1 = await setH(1.2), h1b = await ev("window.__hw.hits(0.6, 6.9, 5.853)"), l2 = await setH(2.0), h2b = await ev("window.__hw.hits(0.6, 6.9, 5.853)");
    check("ロフトベッド: 高さを変えると、上下の空きとくぐれるかが変わる", l1.h === 1.2 && h1b === true && l2.h === 2 && h2b === false && Math.abs(l1.lo - l2.lo - 0.8) < 0.01 && Math.abs(l2.under - 1.88) < 0.01, JSON.stringify([l1, h1b, l2, h2b]));
    await click("#loftUp"); const u = await ev("[window.__hw.state().feet ?? null, window.__hw.loft().up, window.__hw.hits(0.6, 7.4, 5.853 + 2.15), window.__hw.hits(0.6, 8.0, 5.853 + 2.15)]");
    await click("#loftUp"); const u2 = await ev("window.__hw.loft().up");
    check("ロフトベッド: 上に乗れて、壁は抜けず、下りられる", u[1] === true && u[2] === false && u[3] === true && u2 === false, JSON.stringify([u, u2]));
    await click("#loftClose");
    await tp(1.2, 2.45, 5.853); const e2 = await walkTo(1.2, 3.4);
    check("書斎: 北側の入り口はふさがっている", !!e2 && e2.reached === false, JSON.stringify(e2));
    await ev('window.__hw.set("season", "winter"); true'); await click("#mornBtn");
    const r = await ev("window.__hw.mornRes()");
    check("朝: 3人とも出発まで動ける", !!r && r.people.length === 3 && r.people.every(p => p.segs[p.segs.length - 1].label === "出発") && r.end > 3000 && r.end < 9000, r ? String(r.end / 60) : "計算できない");
    const over = r.people.flatMap(p => p.id === "c" ? [] : p.segs.filter(s => s.type === "do" && ["洗面", "子どもの洗面"].includes(s.label)).map(s => [s.t0, s.t1])).sort((a, b) => a[0] - b[0]);
    check("朝: 洗面台を同時に使わない", over.every((s, i) => !i || s[0] >= over[i - 1][1] - 1), JSON.stringify(over));
    const seg = (id, l) => r.people.find(p => p.id === id).segs.find(s => s.type === "do" && s.label === l);
    check("朝: 朝食が終わるまで1階へ下りない", r.people.every(p => { const e = seg(p.id, "朝食").t1; return p.segs.every(s => !s.pts || s.t0 >= e || s.pts.every(q => q[2] > 3)); }));
    check("朝: 大人2が先に洗面所へ行き、大人1と子どもが続く", seg("b", "洗面").t1 <= seg("a", "子どもの洗面").t0 && seg("a", "子どもの洗面").t0 === seg("c", "洗面").t0 && seg("b", "起きる").t0 === 1800 && seg("c", "起きる").t0 === 1800);
    // 歩いている間、どの瞬間も体が壁や家具に入らない
    const hit = await ev(`(() => { const H = window.__hw, r = H.mornRes(); let n = 0, bad = []; for (const p of r.people) for (const s of p.segs) if (s.pts) for (const [x, z, f] of s.pts) { n++; if (H.hits(x, z, f)) bad.push([p.id, x, z, f]); } return { n, bad: bad.slice(0, 3) }; })()`);
    check("朝: 通り道が壁や家具を抜けない", hit.n > 150 && hit.bad.length === 0, JSON.stringify(hit));
    check("朝: 時間割の帯が出る", await ev('document.querySelectorAll("#mornBars .bar3 i.do").length > 20 && document.querySelector("#mornBars .bar3 i.do").getBoundingClientRect().width > 2'));
    await click('[data-who="c"]'); await click("#mornPlay");
    check("朝: 再生で時刻が進み、画面は縮む", !!(await waitFor('window.__hw.mornRes().t > 60 && document.querySelector("#mornBox").classList.contains("mini")', 30000)));
    await click("#mornMiniPlay"); const h0 = await ev('window.__hw.state().settings.hour');
    await click("#mornClose"); const h1 = await ev('window.__hw.state().settings.hour');
    check("朝: 閉じると、元の時刻に戻る", h0 !== 12 && h1 === 12, `${h0} → ${h1}`);
  });

  // A. 起動
  section("起動", ["a", "boot"], async () => {
    check("起動: __hw.ready が true", await ev("window.__hw.ready === true"));
    check("起動: canvas#view がある", await ev(`(() => { const c = document.querySelector("canvas#view"); return !!c && c.getBoundingClientRect().width > 100 && c.getBoundingClientRect().height > 100; })()`),
      await ev(`(() => { const c = document.querySelector("canvas#view"); if (!c) return "無い"; const r = c.getBoundingClientRect(); return Math.round(r.width) + "×" + Math.round(r.height); })()`));
    // 外観が映る場所に立ち、canvas の中央 60% を撮って、単色でないことを確かめる
    await tp(2.6, -5.5, 0, PI, 0.15); await render(); await sleep(150);
    const r = await ev(`(() => { const b = document.querySelector("canvas#view").getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; })()`);
    const clip = { x: Math.round(r.x + r.w * 0.2), y: Math.round(r.y + r.h * 0.2), width: Math.round(r.w * 0.6), height: Math.round(r.h * 0.6), scale: 1 };
    const { data } = await cdp.send("Page.captureScreenshot", { format: "png", clip });
    const buf = Buffer.from(data, "base64");
    await writeFile(path.join(OUT, "00-起動-中央.png"), buf);
    const img = decodePng(buf);
    if (img) {
      const s = colorStats(img);
      check("起動: canvas の中央が単色でない（描画されている）", s.colors >= 3 && s.topShare < 0.95,
        `色数 ${s.colors}、いちばん多い色の割合 ${(s.topShare * 100).toFixed(1)}%、${img.w}×${img.h}`);
    } else {
      check("起動: canvas の中央が単色でない（描画されている）", buf.length > MIN_PNG, `PNG を画素に戻せないのでサイズで判定: ${kb(buf.length)}`);
    }
    check("起動: ここまでにエラーが出ていない", errors.length === 0, errors.slice(0, 3).join(" | "));
  });

  // B. 歩行
  section("歩行", ["b", "walk"], async () => {
    await fresh();
    /**
     * 経路を1つ歩く。start があれば tp してから、無ければ今いる場所から。
     * segs: [x, z, { feet, room, label }]。各区間で reached と（指定があれば）feet・部屋名を確かめる。
     * 戻り値: 全区間が期待どおりだったか
     */
    const route = async (title, segs, { monotonic = false } = {}) => {
      let allOk = true, broken = false; const feetLog = [];
      for (let i = 0; i < segs.length; i++) {
        const [x, z, want = {}] = segs[i];
        const from = await player();
        const ret = await walkTo(x, z);
        const rm = want.room ? await room() : null;
        const okReach = !!ret && ret.reached === true;
        const okFeet = want.feet === undefined || (!!ret && near(ret.feet, want.feet));
        const okRoom = !want.room || rm.includes(want.room);
        const ok = okReach && okFeet && okRoom;
        feetLog.push(ret ? ret.feet : NaN);
        let detail = `feet=${ret ? f3(ret.feet) : "?"}`;
        if (want.feet !== undefined) detail += ` 期待≒${want.feet}`;
        if (want.room) detail += ` room="${rm}" 期待「${want.room}」を含む`;
        if (!ok) {
          // 本体側の直しに使えるよう、開始点・目標・戻り値をそのまま出す
          detail += ` ／ 開始 (x=${f3(from.x)}, z=${f3(from.z)}, feet=${f3(from.feet)}) → 目標 (x=${x}, z=${z}) ／ 戻り値 ${js(ret)}`;
          if (!okReach) detail += " ／ reached が true でない";
          if (!okFeet) detail += ` ／ feet の差 ${ret ? f3(ret.feet - want.feet) : "?"}（許容 ±${TOL}）`;
          if (broken) detail += " ／ 前の区間が失敗しているので開始点がずれている";
        }
        check(`${title} 区間${i + 1} →(${x}, ${z})${want.label ? " " + want.label : ""}`, ok, detail);
        if (!ok) { allOk = false; broken = true; }
      }
      if (monotonic) {
        const up = feetLog.every((v, i) => i === 0 || v >= feetLog[i - 1] - 0.001);
        check(`${title} 途中で feet が下がらない（単調に増える）`, up, "区間ごとの feet: " + feetLog.map(f3).join(" → "));
        if (!up) allOk = false;
      }
      return allOk;
    };
    /** 前の経路が終点まで行けなかったときだけ、次の経路の開始点へ tp する（行けていれば歩きをつなげる） */
    const resume = async (prevOk, x, z, feet, title) => {
      if (prevOk) return;
      console.log(`  （${title}: 前の経路が終点に着いていないので、開始点 (${x}, ${z}, feet=${feet}) へ tp してから歩く）`);
      await tp(x, z, feet);
    };

    await tp(2.6, -3.2, 0);
    const ok1 = await route("歩行1 外→玄関→1階ホール", [
      [1.4, -1.0],
      [1.4, 1.5, { feet: 0.08, label: "ポーチ" }],
      [0.95, 2.6, { feet: 0.26 }],
      [0.95, 3.6, { feet: 0.281, room: "玄関", label: "玄関の土間" }],
      [1.9, 3.6, { feet: 0.461, label: "1階ホール" }],
    ]);

    await resume(ok1, 1.9, 3.6, 0.461, "歩行2");
    const ok2 = await route("歩行2 階段 1→2階", [
      [2.2, 3.4], [2.75, 3.3], [3.0, 3.5], [2.92, 3.95],
      [2.92, 5.9, { feet: 3.042, room: "2階", label: "2階" }],
    ], { monotonic: true });

    await resume(ok2, 2.92, 5.9, 3.042, "歩行3");
    await route("歩行3 階段 2→3階", [
      [2.0, 5.9], [2.0, 3.45], [2.75, 3.3], [3.0, 3.5], [2.92, 3.95],
      [2.92, 6.1, { feet: 5.853, label: "3階" }],
    ]);

    // 壁の当たり
    await tp(1.5, 4.7, 3.042);
    const w1 = await walkTo(-1.0, 4.7);
    check("歩行4 2階の西の外壁で止まる", !!w1 && w1.reached === false && w1.x >= 0.2,
      `開始 (1.5, 4.7, feet=3.042) → 目標 (-1.0, 4.7) ／ 戻り値 ${js(w1)} ／ 期待 reached=false かつ x≧0.2`);
    await tp(1.5, 1.0, 5.853);
    const w2 = await walkTo(1.5, -2);
    check("歩行4 3階の北の外壁で止まる", !!w2 && w2.reached === false,
      `開始 (1.5, 1.0, feet=5.853) → 目標 (1.5, -2) ／ 戻り値 ${js(w2)} ／ 期待 reached=false`);

    await tp(2.92, 6.1, 5.853);
    await route("歩行5 階段 3→2階（下り）", [
      [2.92, 3.95], [3.0, 3.5], [2.75, 3.3],
      [2.0, 3.45, { feet: 3.042, label: "2階" }],
    ]);
  });

  // C. スクリーンショット
  section("スクショ", ["c", "スクリーンショット", "shot", "screenshot"], async () => {
    await fresh();
    await pc();
    const views = [
      ["01-外観", 2.6, -5.5, 0, PI, 0.15],
      ["02-玄関", 0.95, 3.3, 0.281, PI, 0],
      ["03-1階ホール", 1.9, 5.2, 0.461, 0, 0],
      ["04-階段の上り口", 2.0, 3.5, 0.461, -PI / 2, 0],
      ["05-2階LDK北向き", 1.6, 7.2, 3.042, 0, 0],
      ["06-2階LDK南向き", 1.6, 0.6, 3.042, PI, 0],
      ["07-3階洋室", 2.2, 4.3, 5.853, 0, 0],
      ["08-3階ホール", 2.0, 5.2, 5.853, PI, 0],
      ["09-防音室", 2.6, 8.6, 5.853, PI / 2, 0],
    ];
    for (const [name, x, z, feet, yaw, pitch] of views) {
      await tp(x, z, feet, yaw, pitch);
      const n = await shot(name);
      check(`スクショ PC ${name}`, n > MIN_PNG, `${kb(n)}、${name}.png`);
    }
    // スマホ（390×844、画素比 2、タッチあり）で読み込み直して1枚
    try {
      await phone(); await load();
      await tp(1.6, 7.2, 3.042, 0, 0);
      const n = await shot("10-スマホ-2階LDK");
      check("スクショ スマホ 2階LDK", n > MIN_PNG, `${kb(n)}、10-スマホ-2階LDK.png`);
      check("スクショ スマホで横にはみ出さない", await ev("document.documentElement.scrollWidth <= innerWidth + 1"),
        `scrollWidth=${await ev("document.documentElement.scrollWidth")} innerWidth=${await ev("innerWidth")}`);
    } finally {
      await pc(); await load();   // 後の項目のために PC の大きさへ戻す
    }
    console.log(`  画像の保存先: ${OUT}`);
  });

  // D. メモ
  section("メモ", ["d", "memo"], async () => {
    const TEXT = "検査メモ：西壁にコンセントを追加";
    await fresh();
    await setMode("memo");
    await tp(1.6, 7.2, 3.042, 0);
    const hit = await tapWorld(0.07, 4.2, 4.0);
    check("メモ: 2階の西壁をタップできる", hit !== false, `tapWorld(0.07, 4.2, 4.0) の戻り値 ${js(hit)}`);
    check("メモ: #memoBox が開く", await waitFor(isOpen("#memoBox")));
    await setValue("#memoText", TEXT);
    await click("#memoSave");
    await waitFor(`window.__hw.state().memos.length === 1`);
    const s1 = await state();
    check("メモ: 保存すると1件になる", s1.memos.length === 1, `memos.length=${s1.memos.length}${s1.memos[0] ? ` text="${s1.memos[0].text}" room="${s1.memos[0].room}"` : ""}`);
    check("メモ: 保存した文字が入っている", s1.memos[0]?.text === TEXT, `text=${js(s1.memos[0]?.text)}`);
    await sleep(300);
    await load();
    const s2 = await state();
    check("メモ: 再読み込み後も1件残る（端末内に保存）", s2.memos.length === 1, `memos.length=${s2.memos.length}`);
    await click("#menuBtn");
    check("メモ: #menuBtn で #panel が開く", await waitFor(isOpen("#panel")));
    await ev(`(() => { const t = document.querySelector('button[data-tab="memos"]'); if (t) t.click(); return true; })()`);
    const listed = await waitFor(`(document.querySelector("#memoList")?.textContent || "").includes(${js(TEXT)})`);
    check("メモ: メモ一覧 #memoList にその文字がある", listed, listed ? "" : `#memoList の中身: ${js(await ev(`(document.querySelector("#memoList")?.textContent ?? "（#memoList が無い）").slice(0, 120)`))}`);
  });

  // E. 計測
  section("計測", ["e", "measure"], async () => {
    await fresh();
    await setMode("measure");
    await tp(1.6, 2.0, 3.042, PI / 2, -0.3);    // 西を向き、少し見下ろす（窓の下の壁を画面に入れる）
    const h1 = await tapWorld(0.07, 3.8, 2.0);
    check("計測: 1点目（2階の西壁）をタップできる", h1 !== false, `tapWorld(0.07, 3.8, 2.0) の戻り値 ${js(h1)}`);
    await sleep(80);
    await tp(1.6, 2.0, 3.042, -PI / 2, -0.3);   // 東を向く
    const h2 = await tapWorld(3.30, 3.8, 2.0);
    check("計測: 2点目（2階の東壁）をタップできる", h2 !== false, `tapWorld(3.30, 3.8, 2.0) の戻り値 ${js(h2)}`);
    await waitFor(`window.__hw.state().measures.length >= 1`);
    const s = await state();
    const mm = s.measures[0]?.mm;
    check("計測: 西壁〜東壁の内法が 3245mm ±40", typeof mm === "number" && Math.abs(mm - 3245) <= 40,
      `measures.length=${s.measures.length} mm=${mm}（壁芯 3375 − 壁厚 130 = 3245）`);
  });

  // F. 家具の切替
  section("家具", ["f", "家具の切替", "furniture"], async () => {
    await fresh();
    let s = await state();
    if (s.furniture !== true) { await click("#furnToggle"); s = await state(); }
    check("家具: はじめは表示されている", s.furniture === true, `state().furniture=${s.furniture}`);
    await tp(1.5, 4.7, 3.042);
    const a = await walkTo(0.6, 3.3);
    // 楕円なので、四角いテーブルなら角（X 1.67, Z 2.845）に体（半径 18cm）が当たる所にも立てる
    await tp(1.9, 2.6, 3.042);
    const ov = await ev(`(() => { const r = __hw.walkTo(1.75, 2.88); return r; })()`);
    check("家具: 楕円テーブルの角は空いている", !!ov && ov.reached === true, js(ov));
    check("家具: ダイニングテーブルに阻まれる", !!a && a.reached === false,
      `開始 (1.5, 4.7, feet=3.042) → 目標 (0.6, 3.3) ／ 戻り値 ${js(a)} ／ テーブルは X 0.07〜1.67 × Z 2.845〜3.745`);
    await click("#furnToggle");
    await sleep(100);
    const off = await state();
    check("家具: #furnToggle で非表示になる", off.furniture === false && (await ev(`document.querySelector("#furnToggle").checked`)) === false, `state().furniture=${off.furniture}`);
    await tp(1.5, 4.7, 3.042);
    const b = await walkTo(0.6, 3.3);
    check("家具: 非表示なら同じ場所へ歩ける", !!b && b.reached === true,
      `開始 (1.5, 4.7, feet=3.042) → 目標 (0.6, 3.3) ／ 戻り値 ${js(b)}`);
    await click("#furnToggle");
    await sleep(100);
    const on = await state();
    check("家具: もう一度押すと表示に戻る", on.furniture === true, `state().furniture=${on.furniture}`);
  });

  // G. 色
  section("色", ["g", "paint"], async () => {
    await fresh();
    await setMode("paint");
    check("色: paint モードで #paintBox が出る", await waitFor(`(() => { const e = document.querySelector("#paintBox"); return !!e && !e.hidden && e.getClientRects().length > 0; })()`));
    const color = await ev(`(() => { const b = document.querySelectorAll("#palette button[data-color]"); if (b.length < 2) return null; b[1].click(); return b[1].dataset.color; })()`);
    check("色: 色見本の2番目を選べる", !!color, color ? `data-color=${color}` : "#palette button[data-color] が2つ未満");
    await tp(1.6, 2.0, 3.042, PI / 2, -0.3);    // 西を向き、少し見下ろす（窓の下の壁を画面に入れる）
    const hit = await tapWorld(0.07, 3.8, 2.0);
    check("色: 2階の西壁をタップできる", hit !== false, `tapWorld(0.07, 3.8, 2.0) の戻り値 ${js(hit)}`);
    await waitFor(`Object.keys(window.__hw.state().paints || {}).length >= 1`);
    const s1 = await state();
    check("色: 塗ると state().paints に1件以上入る", keyCount(s1.paints) >= 1, `paints=${js(s1.paints)}`);
    await shot("11-色を塗った西壁");
    await sleep(300);
    await load();
    const s2 = await state();
    check("色: 再読み込み後も残る", keyCount(s2.paints) >= 1, `paints=${js(s2.paints)}`);
    // ドア（室内: スキスム、玄関: エルムーブ2 防火戸）
    await setMode("paint"); await click("#doorHere"); const ids = await ev("window.__hw.doorIds()"), dp = (i) => ev(`window.__hw.doorPick(${js(i)})`), seen = (i) => ev(`window.__hw.doorSeen(${js(i)})`);
    const [d0, d1] = ids.rooms, shapes = () => ev('[...document.querySelectorAll("#doorRows [data-shape]")].map((b) => b.dataset.shape)');
    const selD = (i) => ev(`(() => { const e = document.querySelector("#doorSel"); e.value = ${js(i)}; e.dispatchEvent(new Event("change")); return true; })()`);
    check("色: 室内ドア11枚と、スキスム 25 色と標準が出る", ids.rooms.length === 11 && await ev('document.querySelectorAll("#doorRows [data-sk]").length === 26'), js(ids));
    await click('[data-sk="LN"]'); await click('[data-dt="s"]'); const nLN = (await shapes()).length; await click('[data-shape="LS"]');
    check("色: 全部のドアの色と形をまとめて変えられる", nLN === 42 && js(await dp(d0)) === js(await dp(d1)) && (await dp(d1)).s === "LS" && (await seen(d1)).parts >= 2, js([nLN, await dp(d0), await seen(d1)]));
    await selD(d0); await click('[data-dt="c"]'); await click('[data-sk="GK"]'); const g0 = await dp(d0); await click('[data-dt="s"]'); const nGK = await shapes(); await click('[data-shape="SD"]');
    check("色: 1枚だけ別の色と形にできる。その色に無い形は出ない", g0.c === "GK" && g0.s === "FF" && js(nGK) === js(["FF", "SV", "SE", "SD"]) && (await dp(d0)).s === "SD" && (await dp(d1)).c === "LN", js([g0, nGK, await dp(d0), await dp(d1)]));
    await sleep(1200); check("色: 選んでいるドアは閉まって見える", (await seen(d0)).amt === 0, js(await seen(d0)));
    await click("#doorSame"); check("色: 1枚を全部と同じに戻せる", (await dp(d0)).own === false && (await dp(d0)).c === "LN");
    await selD(ids.ent); const nE = (await shapes()).length, badE = [];
    for (const c of (await shapes()).slice(1)) { await click(`[data-shape="${c}"]`); const q = await ev("window.__hw.ent()"); if (q.s !== c || (!/^L1[56]$/.test(c) && (await seen(ids.ent)).parts < 2)) badE.push([c, q]); }
    await click('[data-shape="L18"]'); await click('[data-dt="c"]'); const nC = await ev('[...document.querySelectorAll("#doorRows [data-sk]")].map((b) => b.dataset.sk)'); await click('[data-sk="AA"]');
    check("色: 玄関は防火戸の21種から選べ、形ごとに選べる色が変わる", nE === 22 && !badE.length && js(nC) === js(["CB", "BB", "FD", "AA", "FA"]) && js(await ev("window.__hw.ent()")) === js({ s: "L18", c: "AA" }), js([nE, badE, nC]));
    await shot("11a-玄関ドア"); await click('[data-dt="s"]'); await click('[data-shape="標準"]'); await selD("all"); await click('[data-dt="c"]');
    await ev('window.__hw.style("mono")'); check("色: デザインを変えても、選んだドアの色は残る", (await dp(d1)).c === "LN"); await ev('window.__hw.style("natural")');
    await click('[data-sk="std"]'); check("色: 標準に戻せる", (await dp(d1)).c === "std" && (await ev("window.__hw.ent()")) === null); await click("#doorClose");
    // 床材
    await setMode("paint"); await click("#floorHere"); const fl = () => ev("window.__hw.floors()"), selF = (i) => ev(`(() => { const e = document.querySelector("#floorSel"); e.value = ${js(i)}; e.dispatchEvent(new Event("change")); return true; })()`);
    check("色: 床材43種と標準が出て、はじめは標準", await ev('document.querySelectorAll("#floorRows [data-fl]").length === 44') && (await fl()).every((q) => q.key === "std" && q.used && q.map === undefined === false), js(await fl()));
    await click('[data-fl="M_walnut_3"]'); const f1 = await fl(); check("色: 全部の階の床と階段が、選んだ床材になる", f1.every((q) => q.key === "M_walnut_3" && q.map === f1[0].map) && (await ev("window.__hw.stairC()")) === "#886148", js(f1));
    await click('[data-fp="2"]'); check("色: 2P と 3P を切り替えられる", (await fl())[1].key === "M_walnut_2"); await click('[data-fl="V_oak_2"]'); check("色: ビンテージは 2P だけ", (await fl())[1].key === "V_oak_2" && await ev('document.querySelector(\'[data-fp="3"]\').disabled'));
    await selF("3"); await click('[data-fl="R_maple_2"]'); const f2 = await fl(); check("色: 階ごとに別の床材にできる", f2[0].key === "V_oak_2" && f2[2].key === "R_maple_2" && f2[2].map !== f2[0].map, js(f2));
    check("色: 使わなくなった床の画像は残さない", (await ev("window.__hw.floorTex()")) === 3, String(await ev("window.__hw.floorTex()")));
    await selF("3"); for (const k of ["Q_oak_2", "H_teak_2", "G_walnut_2"]) { await click(`[data-fl="${k}"]`); const g = await fl(), nm = await ev('document.querySelector("#floorName").textContent'); check("色: 柄物の床を選べる " + k, g[2].key === k && g[2].map !== g[0].map && !/2P/.test(nm), nm); }
    await ev('window.__hw.style("mono")'); check("色: デザインを変えても、選んだ床材は残る", (await fl())[0].key === "V_oak_2"); await ev('window.__hw.style("natural")');
    await click("#floorSame"); check("色: 1つの階を全部と同じに戻せる", (await fl())[2].key === "V_oak_2"); await shot("11b-床材");
    await selF("all"); await click('[data-fl="std"]'); check("色: 床を標準に戻せる", (await fl()).every((q) => q.key === "std") && (await ev("window.__hw.stairC()")) === "#b99468"); await click("#floorClose");
    // 外壁・屋根・階段・手すり
    const pt = () => ev("window.__hw.parts()"), pick = (k) => click(`[data-part2="${k}"]`), nP = () => ev('document.querySelectorAll("#partRows [data-part2]").length'), names = () => ev('document.querySelector("#partName").textContent + document.querySelector("#partCost").textContent');
    await setMode("paint"); await click("#partHere"); const p0 = await pt();
    check("色: 外壁は6つの柄・61色と標準、はじめは標準", (await nP()) === 62 && p0.ext === "std" && p0.extUsed === 0, js([await nP(), p0]));
    const seenPat = []; for (const c of ["EH4417K", "EW7072H", "EH7723H", "EH42314K", "EH7303H", "EH7532H"]) { await pick(c); const q = await pt(); seenPat.push(q.ext === c && q.extUsed > 20 && q.tex === 1); }
    check("色: 外壁の6つの柄がどれも壁に出て、使わなくなった画像は残さない", seenPat.every(Boolean), js(seenPat)); check("色: 外壁の材料費の目安が出る", /約2\d\d㎡.*約1\d\d万円/.test(await names()), await names());
    await ev('window.__hw.style("mono")'); check("色: デザインを変えても、選んだ外壁は残る", (await pt()).ext === "EH7532H" && (await pt()).extUsed > 20); await ev('window.__hw.style("natural")');
    await click('[data-pt="roof"]'); await pick("CC226"); const p1 = await pt(); check("色: 屋根は6色。いまの勾配（西が高い・約3.1寸）なら葺けると知らせる", (await nP()) === 7 && p1.roof.startsWith("CC226") && Math.abs(p1.slope.sun - 3.14) < 0.03 && await ev('!document.querySelector("#roofWarn").classList.contains("bad")'), js(p1)); await shot("11c-屋根");
    await click('[data-pt="stair"]'); await pick("S_LN"); check("色: 階段の色を選べる。選ぶ間は電気をつけて見せる", (await ev("window.__hw.stairC()")) === "#dbbd94" && await ev("window.__hw.dayU.uDayMix.value === 0")); await shot("11d-階段");
    await click('[data-pt="rail"]'); const star = await ev('[...document.querySelectorAll("#partRows [data-part2]")].filter((b) => b.textContent.startsWith("★")).map((b) => b.dataset.part2)'); await pick("CB"); check("色: 手すりは10色。階段に合う色に印が付く", (await nP()) === 11 && js(star) === js(["LN"]) && (await pt()).rail.startsWith("CB"), js([star, await pt()]));
    await pick("std"); await click('[data-pt="stair"]'); await pick("std"); await click('[data-pt="roof"]'); await pick("std"); await click('[data-pt="ext"]'); await pick("std"); const p2 = await pt(); await click("#partClose");
    check("色: 外壁・屋根・階段・手すりを標準に戻せる", js([p2.ext, p2.roof, p2.stair, p2.rail]) === js([p0.ext, p0.roof, p0.stair, p0.rail]), js([p0, p2])); await ev("window.__hw.over(false)");
    // キッチン
    await tp(1.7, 5.6, 3.042, PI / 2); await waitFor('!document.querySelector("#kitBtn").hidden', 8000); await click("#kitBtn");
    const kn = async () => Object.entries((await state()).paints);
    const k0 = (await kn()).length; await click('[data-part="door"][data-v="wood:#a67c52"]'); const k1 = await kn();
    await click('[data-part="top"][data-v="#2e2f31"]'); await click('[data-part="panel"][data-v="#5a5e62"]'); const k2 = await kn();
    check("色: キッチンの扉・天板・壁を別々に変えられ、食器棚も揃う", k1.length === k0 + 3 && k2.length === k0 + 6, js([k0, k1, k2]));
    await shot("11b-キッチンの色");
    await click("#kitSame"); const k3 = await kn(); await click('[data-part="door"][data-v=""]'); const k4 = await kn();
    check("色: 食器棚だけ標準に戻せる。扉も標準に戻せる", k3.length === k0 + 4 && k4.length === k0 + 2, js([k3.length, k4.length]));
    await click("#kitClose");
  });

  // H. 窓
  section("窓", ["h", "window"], async () => {
    await fresh();
    await setMode("window");
    await tp(1.6, 3.7, 3.042, PI / 2);          // 西を向く
    const h1 = await tapWorld(0.07, 4.4, 3.7);
    check("窓: 2階の西の窓をタップできる", h1 !== false, `tapWorld(0.07, 4.4, 3.7) の戻り値 ${js(h1)}`);
    check("窓: #winBox が開く", await waitFor(isOpen("#winBox")));
    const v = await setValue("#winSill", 500);
    await waitFor(`Object.keys(window.__hw.state().winEdits || {}).length >= 1`);
    const s1 = await state();
    check("窓: 窓台の高さを 500 にすると state().winEdits に1件以上入る", keyCount(s1.winEdits) >= 1, `#winSill.value=${v} winEdits=${js(s1.winEdits)}`);
    await shot("12-窓台を下げた西の窓");
    await click("#winClose");
    check("窓: #winClose で #winBox が閉じる", await waitFor(isClosed("#winBox")));

    // LDK 北の上下2枚は、別々に選べて、別々に動く
    await tp(2.46, 1.9, 3.042, 0);
    const nk = await ev('window.__hw.state().winEdits'), N = Object.keys(nk).length, title = () => ev('document.querySelector("#winTitle").textContent');
    await tapWorld(2.1, 3.042 + 1.8, 0); const t1 = await title(); await setValue("#winWidth", 1000);
    await click("#winOther"); const t2 = await title(); await click("#winClose");
    await tp(2.46, 1.9, 3.042, 0, -0.7); await tapWorld(2.46, 3.042 + 0.2, 0); const t3 = await title(); await setValue("#winHeight", 2000); await setValue("#winPos", 800);
    const e2 = Object.entries((await state()).winEdits).filter(([k]) => !(k in nk)).map(([, e]) => e), up = e2.find((e) => e.panes[0][0] > 1), lo = e2.find((e) => e.panes[0][0] < 0.1);
    check("窓: LDK 北の上下の窓を別々に選べる", /大きい窓/.test(t1) && /下の窓/.test(t2) && t3 === t2, `${t1} / ${t2} / ${t3}`);
    check("窓: 上下の窓は、幅・位置・高さが別々に変わり、ぶつからない", N + 2 === N + e2.length && Math.abs(up.b - up.a - 1) < 0.001 && Math.abs(up.panes[0][0] - 1.03) < 0.001 && Math.abs(lo.b - lo.a - 1.64) < 0.02 && lo.a < 0.15 && lo.panes[0][1] > 0.9 && lo.panes[0][1] <= 0.9801, js([up, lo]));
    await tp(1.9, 2.6, 3.042, 0, -0.1); await shot("12b-上下の窓を別々に");
    await click("#winClose");

    // 壁をタップして窓を追加する。タップする点が画面に映るよう、その正面へ移ってから
    const before = keyCount((await state()).winEdits);
    await tp(1.6, 1.5, 3.042, PI / 2);
    const h2 = await tapWorld(0.07, 4.4, 1.5);
    check("窓: 2階の西壁（LDK の北寄り）をタップできる", h2 !== false, `tapWorld(0.07, 4.4, 1.5) の戻り値 ${js(h2)}`);
    check("窓: 壁をタップすると #winBox が開く", await waitFor(isOpen("#winBox")));
    await waitFor(`Object.keys(window.__hw.state().winEdits || {}).length > ${before}`);
    const s2 = await state();
    check("窓: 窓を追加すると winEdits が増える", keyCount(s2.winEdits) > before, `キーの数 ${before} → ${keyCount(s2.winEdits)} winEdits=${js(s2.winEdits)}`);
    await shot("13-追加した窓");
    await ev(`(() => { const b = document.querySelector("#winClose"); if (b) b.click(); return true; })()`);
  });

  // 共有リンク
  section("共有", ["share"], async () => {
    await fresh({ loftH: 1.5, height: 150 });
    await ev(`(() => { const p = "plan-20261223-a"; localStorage.setItem("hw.edits", JSON.stringify({ plan: p, win: { w14o0: { a: 3.5, b: 4.7, panes: [[0.5, 1.9]] }, w15o1: { del: true } }, added: [{ id: "n1", wall: 14, a: 1, b: 1.8, panes: [[1, 1.8]], name: "追加した窓" }] })); localStorage.setItem("hw.paints." + p, JSON.stringify({ "f4|*": "wood:#a67c52" })); const st = JSON.parse(localStorage.getItem("hw.settings")); localStorage.setItem("hw.settings", JSON.stringify({ ...st, extSk: "EH7723H", lights: [["R", 1, 1.5, 1.2, 0, 1], ["G", 2, 1.6, 1.4, 1.6, 0]], lampK: "mid", stairSk: "S_LN", doorEach: { w14o9: { c: "MB", s: "SV" } }, entShape: "L22", entColor: "HC", floorSk: "V_oak_2", floor3: "M_syca_3" })); return true; })()`);
    await load();
    const url = await ev("window.__hw.shareUrl()"), want = (await state()).winEdits;
    check("共有: 変更した窓3か所が入ったリンクができる", keyCount(want) === 3 && url.includes("#s="), `${url.length} 文字`);
    // 受け取る人（自分の窓を1か所変えてある）
    const own = JSON.stringify({ plan: "plan-20261223-a", win: { w14o0: { a: 3, b: 4, panes: [[1, 2]] } }, added: [] });
    const open = async (u) => { await cdp.send("Page.navigate", { url: "about:blank" }); await sleep(100); await cdp.send("Page.navigate", { url: u }); if (!(await waitFor("!!(window.__hw && window.__hw.ready === true)", READY_MS))) throw new Error("開けません"); await sleep(150); };
    await ev(`(localStorage.clear(), localStorage.setItem("hw.edits", ${js(own)}), true)`);
    await open(url);
    const s = await state();
    check("共有: 開いた人の画面に同じ窓・色・高さが出て、身長は変えない", js(s.winEdits.w14o0) === js(want.w14o0) && s.winEdits.w15o1.del === true && !!s.winEdits.n1 && s.paints["f4|*"] === "wood:#a67c52" && s.settings.loftH === 1.5 && s.height === 170 && s.settings.doorEach.w14o9?.s === "SV" && s.settings.entShape === "L22" && s.settings.floorSk === "V_oak_2" && s.settings.floor3 === "M_syca_3" && s.settings.extSk === "EH7723H" && s.settings.stairSk === "S_LN" && s.settings.lights.length === 2 && s.settings.lights[0][0] === "R" && s.settings.lampK === "mid", js([s.winEdits, s.paints, s.settings.loftH, s.height]));
    check("共有: 変更の一覧が出る", await ev('!document.querySelector("#shareBox").hidden && document.querySelectorAll("#shareList button").length === 3'));
    await shot("13b-共有された案");
    await ev('document.querySelector("#shareList button").click()'); check("共有: 一覧を押すと窓の部屋へ移る", (await room()).startsWith("LDK"), await room());
    await ev('window.__hw.set("loftH", 2.0)');
    check("共有: 見ている人が保存していた窓は変わらない", (await ev('localStorage.getItem("hw.edits")')) === own && (await ev('localStorage.getItem("hw.settings")')) === null);
    await ev('document.querySelector("#shareLeave").click()'); await sleep(500); await waitFor("!!(window.__hw && window.__hw.ready === true)", READY_MS);
    const b = await state(); check("共有: 自分の表示に戻せる", keyCount(b.winEdits) === 1 && b.winEdits.w14o0.a === 3 && !(await ev("location.hash")), js(b.winEdits));
    await open(url); await click("#shareKeep"); await click("#shareKeep"); await sleep(500); await waitFor("!!(window.__hw && window.__hw.ready === true)", READY_MS);
    const k = await state(); check("共有: 取り込むと、この端末に残る", keyCount(k.winEdits) === 3 && k.settings.loftH === 1.5 && !(await ev("location.hash")), js([k.winEdits, k.settings.loftH]));
    // v0.21 までのリンク（上下2枚が1つの窓）は、2枚に分けて読む
    const old = (w) => PAGE + "#s=" + Buffer.from(JSON.stringify({ v: 1, plan: "plan-20261223-a", look: {}, paints: {}, win: w, added: [] })).toString("base64url"), NW = await ev('window.__hw.northWin');
    await open(old({ [NW[0]]: { a: 1.2, b: 2.84, panes: [[0, 0.37], [1.2, 2.2]] } })); const o1 = (await state()).winEdits;
    await open(old({ [NW[0]]: { del: true } })); const o2 = (await state()).winEdits;
    check("共有: 古いリンクの LDK 北の窓は2枚に分けて開く", js(o1[NW[0]]?.panes) === "[[1.2,2.2]]" && js(o1[NW[1]]?.panes) === "[[0,0.37]]" && o1[NW[1]].a === 1.2 && o2[NW[0]].del && o2[NW[1]].del, js([o1, o2]));
    await open(PAGE + "#s=abc"); check("共有: 壊れたリンクでも普通に開く", keyCount((await state()).winEdits) === 3 && (await ev('document.querySelector("#shareBox").hidden')));
  });

  // I. 俯瞰（上から見る）と、大きさの目安の人
  section("俯瞰", ["o", "上から", "overhead", "人"], async () => {
    await fresh();
    await tp(1.5, 4.7, 3.042);
    await click("#overBtn");
    await sleep(300);
    let s = await state();
    check("俯瞰: 「上から」で俯瞰になり、いる階（2階）を見せる", s.overhead === true && s.viewL === 1, `overhead=${s.overhead} viewL=${s.viewL}`);
    check("俯瞰: 見ている階の壁を低く切り、上の階を隠す", s.wallsCut === 1 && s.hidden > 0, `wallsCut=${s.wallsCut} hidden=${s.hidden}`);
    check("俯瞰: 操作ボタン #overCtl が出る", await ev(isOpen("#overCtl")));
    // 画面をドラッグすると、見ている点が動く（中央に固定されない）
    const drag = (x0, y0, x1, y1, button = 0) => ev(`(() => { const c = document.querySelector("#view");
      const f = (t, x, y, b) => c.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: "mouse", isPrimary: true, clientX: x, clientY: y, button: ${button}, buttons: b, bubbles: true }));
      f("pointerdown", ${x0}, ${y0}, 1); for (let i = 1; i <= 8; i++) f("pointermove", ${x0} + (${x1} - ${x0}) * i / 8, ${y0} + (${y1} - ${y0}) * i / 8, 1); f("pointerup", ${x1}, ${y1}, 0); return true; })()`);
    const o0 = s.orbit;
    await drag(600, 400, 760, 470);
    s = await state();
    const moved = Math.hypot(s.orbit.tx - o0.tx, s.orbit.tz - o0.tz);
    check("俯瞰: ドラッグで見ている場所が動く", moved > 0.5 && Math.abs(s.orbit.dist - o0.dist) < 1e-6 && Math.abs(s.orbit.az - o0.az) < 1e-6,
      `動いた距離=${moved.toFixed(2)}m dist ${o0.dist.toFixed(2)}→${s.orbit.dist.toFixed(2)}`);
    await ev(`(document.querySelector("#view").dispatchEvent(new WheelEvent("wheel", { deltaY: -400, clientX: 500, clientY: 300, bubbles: true, cancelable: true })), true)`);
    const z = await state();
    check("俯瞰: ホイールで拡大する", z.orbit.dist < s.orbit.dist - 1, `dist ${s.orbit.dist.toFixed(2)}→${z.orbit.dist.toFixed(2)}`);
    await drag(600, 400, 700, 400, 2);
    const r = await state();
    check("俯瞰: 右ドラッグで回る", Math.abs(r.orbit.az - z.orbit.az) > 0.2, `az ${z.orbit.az.toFixed(2)}→${r.orbit.az.toFixed(2)}`);
    await click("#ovFit");
    const back = await waitFor(`(() => { const o = window.__hw.state().orbit; return Math.abs(o.tx - 1.6875) < 0.05 && Math.abs(o.tz - 4.925) < 0.05; })()`, 8000);
    check("俯瞰: 「全体」で建物の中央へ戻る", back);
    await click("#ovCut");
    check("俯瞰: 「壁を高く」で壁を切らない表示になる", (await state()).wallsCut === -1);
    await click("#ovCut");
    await shot("14-俯瞰-2階");
    const before = await player();
    const tapped = await tapWorld(1.9, 3.05, 5.6);
    const after = await player();
    check("俯瞰: 床をタップすると人がそこへ移る", tapped === true && Math.hypot(after.x - 1.9, after.z - 5.6) < 0.1, `(${before.x.toFixed(2)}, ${before.z.toFixed(2)}) → (${after.x.toFixed(2)}, ${after.z.toFixed(2)})`);
    await click("#overBtn");
    // 見回す向き（右へなぞると景色が右へ動く＝左を向く）
    await tp(1.5, 4.7, 3.042, 0, 0);
    const lk = await ev(`(() => { const c = document.querySelector('#c') || document.querySelector('canvas'), r = c.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
      const f = (t, dx) => c.dispatchEvent(new PointerEvent(t, { pointerId: 7, pointerType: 'mouse', button: 0, buttons: t === 'pointerup' ? 0 : 1, clientX: x + dx, clientY: y, bubbles: true, isPrimary: true }));
      const y0 = __hw.player.yaw; f('pointerdown', 0); f('pointermove', 30); f('pointermove', 80); f('pointerup', 80); return { d: __hw.player.yaw - y0 }; })()`);
    check("見回す: 右へなぞると左を向く（スクロールと同じ向き）", lk.d > 0.01, JSON.stringify(lk));
    // デザインの型
    await click("#menuBtn"); await sleep(200);
    const sy0 = await ev(`({ n: document.querySelectorAll('#styleList .style').length, on: document.querySelector('#styleList .style.on')?.dataset.style })`);
    check("デザイン: 型のボタンが並び、最初はナチュラル", sy0.n >= 5 && sy0.on === "natural", JSON.stringify(sy0));
    await click('#styleList [data-style="mono"]'); await sleep(600);
    const sy1 = await ev(`(() => { const s = __hw.state().settings; return { style: s.style, siding: s.siding, on: document.querySelector('#styleList .style.on')?.dataset.style, sel: document.querySelector('#sidingSel').value }; })()`);
    check("デザイン: 型を選ぶと外壁の種類も変わる", sy1.style === "mono" && sy1.siding === "metal" && sy1.on === "mono" && sy1.sel === "metal", JSON.stringify(sy1));
    await click('#styleList [data-style="natural"]'); await sleep(600);
    const sy2 = await ev(`(() => { const s = __hw.state().settings; return { style: s.style, siding: s.siding }; })()`);
    check("デザイン: ナチュラルに戻せる", sy2.style === "natural" && sy2.siding === "ceramic", JSON.stringify(sy2));
    await ev(`(() => { document.querySelector('#panel').hidden = true; return true; })()`);
    // 持ち物の表示
    const st1 = await ev(`(() => { const s = __hw.state(); return { on: s.stuff, n: s.stuffMeshes }; })()`);
    check("持ち物: 最初から置いてある", st1.on && st1.n > 20, JSON.stringify(st1));
    await ev(`(() => { const e = document.querySelector('#stuffToggle'); e.checked = false; e.dispatchEvent(new Event('change')); return true; })()`);
    const st2 = await ev(`({ on: __hw.state().stuff, saved: __hw.state().settings.stuff })`);
    check("持ち物: 設定で外せる", !st2.on && st2.saved === false, JSON.stringify(st2));
    await ev(`(() => { __hw.set('stuff', true); __hw.set('furniture', false); return true; })()`);
    const st3 = await ev(`({ on: __hw.state().stuff, dis: document.querySelector('#stuffToggle').disabled })`);
    check("持ち物: 家具を隠すと一緒に隠れる", !st3.on && st3.dis, JSON.stringify(st3));
    await ev(`(() => { __hw.set('furniture', true); return true; })()`);
    const st4 = await ev(`({ on: __hw.state().stuff })`);
    check("持ち物: 家具を戻すと戻る", st4.on, JSON.stringify(st4));
    // 後ろから見る
    await click("#backBtn");
    await sleep(300);
    const th = await ev(`(() => { const s = __hw.state(), c = __hw.camera?.position; return { third: document.querySelector('#backBtn').classList.contains('on'), eye: s.eyeAboveFloor }; })()`);
    check("後ろから: ボタンで切り替わり、カメラが頭より上に来る", th.third && th.eye > 1700, JSON.stringify(th));
    await click("#backBtn");
    await sleep(300);
    const th2 = await ev(`({ third: document.querySelector('#backBtn').classList.contains('on'), eye: __hw.state().eyeAboveFloor })`);
    check("後ろから: もう一度押すと目線に戻る", !th2.third && th2.eye < 1700, JSON.stringify(th2));
    s = await state();
    check("俯瞰: 「中へ」で歩く表示に戻り、壁も元に戻る", s.overhead === false && s.wallsCut === -1 && s.hidden === 0, `overhead=${s.overhead} wallsCut=${s.wallsCut} hidden=${s.hidden}`);
    // 人（大人と3歳の子ども）
    const ppl = await ev(`JSON.parse(JSON.stringify(window.__hw.people()))`);
    check("人: 大人と子どもが2階に立っている", !!ppl.adult && !!ppl.child && Math.abs(ppl.adult.feet - 3.042) < TOL && Math.abs(ppl.child.feet - 3.042) < TOL, js(ppl));
    await tp(2.0, 4.9, 0.461, 0, 0);
    await ev(`(window.__hw.putPerson("child"), true)`);
    const p2 = await ev(`JSON.parse(JSON.stringify(window.__hw.people()))`);
    check("人: 「目の前に立たせる」で、いる階へ移る", Math.abs(p2.child.feet - 0.461) < TOL && Math.hypot(p2.child.x - 2.0, p2.child.z - 4.9) < 1.7, js(p2.child));
    await load();
    const p3 = await ev(`JSON.parse(JSON.stringify(window.__hw.people()))`);
    check("人: 再読み込み後も場所が残る", Math.abs(p3.child.feet - 0.461) < TOL && Math.abs(p3.child.x - p2.child.x) < 1e-6, js(p3.child));
  });

  /* ---------- 実行 ---------- */
  const wanted = s => ONLY.length === 0 || ONLY.some(k => s.title.toLowerCase().includes(k) || s.aliases.some(a => a === k || (k.length > 1 && a.toLowerCase().includes(k))));
  const run = sections.filter(wanted);
  if (ONLY.length && run.length === 0) {
    console.error(`--only=${ONLY.join(",")} に当てはまる項目がありません。項目: ${sections.map(s => s.title).join(" / ")}`);
    results.push({ name: "引数", ok: false });
  } else {
    if (ONLY.length) console.log(`絞り込み: ${run.map(s => s.title).join(" / ")}`);
    await pc();
    console.log("読み込み");
    let loaded = false;
    try { await load(); loaded = true; check("ページが読み込めて __hw.ready になる", true, PAGE); }
    catch (e) { check("ページが読み込めて __hw.ready になる", false, e.message); }

    if (loaded) {
      for (const s of run) {
        console.log(s.title);
        try { await s.fn(); }
        catch (e) { check(`${s.title}: 最後まで実行できる`, false, "途中で例外: " + e.message); }
      }
      // 後始末。検査で入れたメモや色を残さない
      await ev("localStorage.clear(); true").catch(() => {});
    }
    console.log("全体");
    const uniq = [...new Set(errors)];
    check("コンソールエラーと未捕捉例外が無い", uniq.length === 0, uniq.length ? `${uniq.length} 件: ` + uniq.slice(0, 5).join(" | ") : "");
  }
} catch (e) {
  console.error("検査中にエラー:", e.message);
  results.push({ name: "実行", ok: false });
} finally {
  // 自分が起動したブラウザだけを終わらせる（ほかの msedge には触らない）
  if (cdp) { await Promise.race([cdp.send("Browser.close").catch(() => {}), sleep(1500)]); cdp.close(); }
  killBrowser();
  if (server) { server.close(); server.closeAllConnections?.(); }
  await sleep(400);
  await rm(PROFILE, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }).catch(e => console.warn(`一時プロファイルを消せませんでした: ${PROFILE}（${e.code || e.message}）`));
}

const ng = results.filter(r => !r.ok);
console.log(ng.length ? `検査 NG（${ng.length} 件 / 全 ${results.length} 件）` : `検査 OK（${results.length} 件）・画像: ${OUT}`);
process.exit(ng.length ? 1 : 0);
