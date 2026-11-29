export const CSS = `
:root{--bg:#f5f5f7;--card:#fff;--text:#1d1d1f;--muted:#6e6e73;--line:#e5e5ea;--blue:#0071e3;--blue-h:#0077ed;--green:#1f8a3b;--green-bg:#e3f5e8;--orange:#b25000;--orange-bg:#fff1e0;--red:#d70015;--red-bg:#ffe5e7;--radius:18px}
*{box-sizing:border-box}
html{-webkit-font-smoothing:antialiased}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.47 -apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",Helvetica,Arial,sans-serif;letter-spacing:-.01em}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}
.nav{position:sticky;top:0;z-index:10;background:rgba(251,251,253,.8);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px);border-bottom:1px solid rgba(0,0,0,.08)}
.nav-in{max-width:1080px;margin:0 auto;height:52px;display:flex;align-items:center;gap:28px;padding:0 22px}
.brand{font-weight:600;font-size:17px;color:var(--text)}.brand:hover{text-decoration:none}
.nav-links{display:flex;gap:22px;flex:1}.nav-links a{color:var(--text);opacity:.8;font-size:13px}.nav-links a.on{opacity:1;font-weight:600}
.who{display:flex;align-items:center;gap:12px;font-size:13px;color:var(--muted)}
.who form{margin:0}
main{max-width:1080px;margin:0 auto;padding:44px 22px 80px}
h1{font-size:40px;line-height:1.1;font-weight:700;letter-spacing:-.025em;margin:0}
h2{font-size:21px;font-weight:600;letter-spacing:-.015em;margin:0 0 14px}
.sub{color:var(--muted);font-size:17px;margin:8px 0 0}
.head{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin-bottom:32px}
.card{background:var(--card);border-radius:var(--radius);padding:26px 28px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 6px 24px rgba(0,0,0,.04);margin-bottom:20px}
.grid{display:grid;grid-template-columns:1.4fr 1fr;gap:20px;align-items:start}
@media(max-width:820px){.grid{grid-template-columns:1fr}h1{font-size:32px}}
table{width:100%;border-collapse:collapse}
th{text-align:left;font-size:12px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;padding:0 12px 10px}
td{padding:14px 12px;border-top:1px solid var(--line);vertical-align:middle}
tr.link{cursor:pointer}tr.link:hover td{background:#fafafc}
td.num{font-variant-numeric:tabular-nums;text-align:right;font-weight:500}th.num{text-align:right}
.mono{font-family:"SF Mono",ui-monospace,Menlo,monospace;font-size:13px}
.muted{color:var(--muted)}.small{font-size:13px}
.pill{display:inline-block;padding:3px 10px;border-radius:980px;font-size:12px;font-weight:600}
.pill.approved,.pill.success{background:var(--green-bg);color:var(--green)}
.pill.pending{background:var(--orange-bg);color:var(--orange)}
.pill.rejected,.pill.denied{background:var(--red-bg);color:var(--red)}
.pill.role{background:#f0f0f5;color:var(--text);font-weight:500}
.btn{display:inline-flex;align-items:center;justify-content:center;border:0;border-radius:980px;padding:9px 20px;font:inherit;font-size:15px;font-weight:500;cursor:pointer;background:var(--blue);color:#fff;transition:background .15s}
.btn:hover{background:var(--blue-h);text-decoration:none}
.btn.secondary{background:#e8e8ed;color:var(--text)}.btn.secondary:hover{background:#dcdce1}
.btn.danger{background:#fff;color:var(--red);box-shadow:inset 0 0 0 1px #f2c2c6}.btn.danger:hover{background:var(--red-bg)}
.btn.link{background:none;color:var(--blue);padding:0;font-size:13px}
.btn.lg{padding:12px 28px;font-size:17px}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
label{display:block;font-size:13px;font-weight:600;margin:0 0 6px}
input,select,textarea{width:100%;font:inherit;padding:11px 14px;border:1px solid #d2d2d7;border-radius:12px;background:#fff;color:var(--text);outline:none;transition:border .15s,box-shadow .15s}
input:focus,select:focus,textarea:focus{border-color:var(--blue);box-shadow:0 0 0 4px rgba(0,113,227,.15)}
textarea{min-height:80px;resize:vertical}
.field{margin-bottom:18px}
dl{display:grid;grid-template-columns:140px 1fr;gap:12px 16px;margin:0}dt{color:var(--muted)}dd{margin:0;font-weight:500}
.notice{border-radius:14px;padding:14px 16px;font-size:14px;background:#f5f5f7;color:var(--text)}
.notice.warn{background:var(--orange-bg);color:#7a3a00}.notice.ok{background:var(--green-bg);color:#145c27}.notice.err{background:var(--red-bg);color:#8a0010}
.steps{list-style:none;margin:0;padding:0}.steps li{display:flex;justify-content:space-between;align-items:center;padding:12px 0;border-top:1px solid var(--line)}.steps li:first-child{border-top:0}
.hero{min-height:70vh;display:flex;align-items:center;justify-content:center;text-align:center}
.hero h1{font-size:56px}.hero .sub{font-size:21px;margin:12px 0 32px}
.revealed{font-family:"SF Mono",ui-monospace,Menlo,monospace;background:var(--orange-bg);padding:2px 8px;border-radius:6px}
.mt{margin-top:16px}
`;
