// Vercel 版を作るスクリプト：node build-web.js
// nyukin-kanri.html（claude.ai 版）に Supabase 用の部品を差し込んで web/index.html を作ります。
const fs = require("fs");
const path = require("path");
const root = __dirname;
const app = fs.readFileSync(path.join(root, "nyukin-kanri.html"), "utf8");
const out = path.join(root, "web");
fs.mkdirSync(out, { recursive: true });

const head = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex,nofollow">
<style>*,*::before,*::after{box-sizing:border-box}html,body{margin:0}</style>
<script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.js"></script>
<script src="supabase-adapter.js"></script>
</head>
<body>
`;
fs.writeFileSync(path.join(out, "index.html"), head + app + "\n</body>\n</html>\n");
fs.copyFileSync(path.join(root, "web-src", "supabase-adapter.js"), path.join(out, "supabase-adapter.js"));
fs.writeFileSync(path.join(out, "robots.txt"), "User-agent: *\nDisallow: /\n");
console.log("web/ を作りました");
