/**
 * ローカル確認用の静的サーバー（依存ゼロ）。リポジトリ直下（この scripts フォルダの親）を配信する。
 *   node scripts/serve.mjs [port]     既定 8123、127.0.0.1 だけで待ち受ける
 *
 * check.mjs からは startServer() を読み込んで、同じプロセス内で空きポートに立てる。
 * python の http.server はこの機で転送が途中で切れることがあるので使わない。
 */
import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 配信するフォルダ（リポジトリ直下） */
export const ROOT = path.resolve(HERE, "..");

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
};

async function handle(req, res) {
  // URL クラスに通すと ".." が先に畳まれて「外へのパス」を見分けられないので、生のパスを自分で復号する
  let p;
  try { p = decodeURIComponent(String(req.url).split(/[?#]/)[0]); }
  catch { res.writeHead(400, { "content-type": "text/plain; charset=utf-8" }); return res.end("bad request"); }
  if (p.endsWith("/")) p += "index.html";
  const f = path.normalize(path.join(ROOT, p));
  if (f !== ROOT && !f.startsWith(ROOT + path.sep)) {
    res.writeHead(403, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    return res.end("forbidden");
  }
  try {
    const body = await readFile(f);
    res.writeHead(200, {
      "content-type": TYPES[path.extname(f).toLowerCase()] || "application/octet-stream",
      "content-length": body.length,
      "cache-control": "no-store",
    });
    res.end(req.method === "HEAD" ? undefined : body);
  } catch {
    res.writeHead(404, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" });
    res.end("not found: " + p);
  }
}

/**
 * サーバーを立てる。port に 0 を渡すと空きポートが選ばれる。
 * 戻り値は { server, port, url }。止めるときは server.close() と server.closeAllConnections()。
 */
export function startServer(port = 8123, host = "127.0.0.1") {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch {} });
    });
    server.once("error", reject);
    server.listen(port, host, () => {
      const actual = server.address().port;
      resolve({ server, port: actual, url: `http://${host}:${actual}` });
    });
  });
}

// 直接実行されたときだけ待ち受ける（check.mjs から読み込まれたときは何もしない）
const isMain = import.meta.main ?? (!!process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url));
if (isMain) {
  const port = Number(process.argv[2] || 8123);
  try {
    const { url } = await startServer(port);
    console.log(`${url}/  （配信元: ${ROOT}）`);
  } catch (e) {
    console.error(`サーバーを起動できませんでした（ポート ${port}）: ${e.message}`);
    process.exit(1);
  }
}
