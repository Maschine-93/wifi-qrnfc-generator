import { readFileSync, writeFileSync } from 'node:fs';
let h = readFileSync('dist/index.html', 'utf8');
h = h.replace(/<!doctype html>\s*<html[^>]*>\s*<head>/i, '').replace(/<meta charset[^>]*>\s*/i, '').replace(/<meta name="viewport"[^>]*>\s*/i, '')
  .replace('</head>', '').replace(/<body>/, '').replace(/<\/body>\s*<\/html>\s*$/i, '');
h = h.replace('(prefers-color-scheme:dark){:root{', '(prefers-color-scheme:dark){:root:not([data-theme="light"]){color-scheme:dark;')
  .replace('}\n*{box-sizing', '}\n:root[data-theme="dark"]{color-scheme:dark;--bg:#14161a;--panel:#1c1f25;--fg:#e8eaed;--mut:#9aa0aa;--line:#2f343c;--acc:#4da3ff;--warn:#3b3114;--warnfg:#ffd77a}\n*{box-sizing')
  .replace('body{margin:0;', 'html{height:100%}body{margin:0;').replace('height:100vh}', 'height:100%}');
writeFileSync('dist/artifact.html', h);
