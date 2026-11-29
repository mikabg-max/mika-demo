import { createRequire } from 'node:module';

export const INTER_FONT_PATH = createRequire(import.meta.url).resolve('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2');

export const CSS = `
@font-face{font-family:"Inter";font-style:normal;font-weight:100 900;font-display:swap;src:url(/static/inter.woff2) format("woff2")}
:root{
  --bg:#f5f5f7;--card:#fff;--text:#1d1d1f;--text2:#424245;--muted:#86868b;--line:rgba(0,0,0,.08);--fill:#f5f5f7;--fill2:#e8e8ed;
  --blue:#0071e3;--blue-h:#0077ed;--blue-bg:#e8f1fc;
  --green:#248a3d;--green-bg:#e6f4ea;--orange:#c45500;--orange-bg:#fff2e0;--red:#d70015;--red-bg:#fdebec;--purple:#8944ab;--purple-bg:#f4ebf8;
  --r-lg:22px;--r-md:14px;--r-sm:10px;
  --shadow:0 0 0 1px rgba(0,0,0,.03),0 2px 4px rgba(0,0,0,.02),0 12px 32px -8px rgba(0,0,0,.06);
}
*{box-sizing:border-box}
html{-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale;text-rendering:optimizeLegibility}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 "Inter",-apple-system,BlinkMacSystemFont,"SF Pro Text","Helvetica Neue",sans-serif;letter-spacing:-.011em;font-feature-settings:"cv11","ss01","ss03"}
a{color:var(--blue);text-decoration:none}a:hover{text-decoration:underline}
svg.i{width:18px;height:18px;flex:none;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}

/* nav */
.nav{position:sticky;top:0;z-index:10;background:rgba(255,255,255,.72);backdrop-filter:saturate(180%) blur(20px);-webkit-backdrop-filter:saturate(180%) blur(20px);border-bottom:1px solid var(--line)}
.nav-in{max-width:1120px;margin:0 auto;height:56px;display:flex;align-items:center;gap:32px;padding:0 24px}
.brand{display:flex;align-items:center;gap:10px;font-weight:600;font-size:16px;color:var(--text);letter-spacing:-.02em}.brand:hover{text-decoration:none}
.mark{width:28px;height:28px;border-radius:8px;display:grid;place-items:center;color:#fff;background:linear-gradient(135deg,#2997ff,#0040dd);box-shadow:inset 0 1px 0 rgba(255,255,255,.25)}
.mark svg.i{width:16px;height:16px;stroke-width:2.2}
.mark.lg{width:56px;height:56px;border-radius:16px;margin:0 auto 28px}.mark.lg svg.i{width:30px;height:30px}
.nav-links{display:flex;gap:4px;flex:1}
.nav-links a{color:var(--text2);font-size:13.5px;font-weight:500;padding:6px 12px;border-radius:980px;transition:background .15s,color .15s}
.nav-links a:hover{background:var(--fill);text-decoration:none;color:var(--text)}
.nav-links a.on{background:var(--text);color:#fff}
.who{display:flex;align-items:center;gap:10px;font-size:13px;color:var(--text2)}
.who form{margin:0}
.avatar{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;font-size:12px;font-weight:600;color:#fff;background:linear-gradient(135deg,#a1a1a6,#6e6e73);flex:none;letter-spacing:0}
.avatar.sm{width:30px;height:30px;font-size:11px}
.av0{background:linear-gradient(135deg,#64d2ff,#0a84ff)}.av1{background:linear-gradient(135deg,#ffd60a,#ff9f0a)}.av2{background:linear-gradient(135deg,#30d158,#00a86b)}.av3{background:linear-gradient(135deg,#bf5af2,#7d3cff)}.av4{background:linear-gradient(135deg,#ff6482,#ff375f)}.av5{background:linear-gradient(135deg,#66d4cf,#30b0c7)}
.who-text{display:flex;flex-direction:column;line-height:1.25;text-align:right}.who-text b{font-weight:600;color:var(--text)}

/* layout */
main{max-width:1120px;margin:0 auto;padding:48px 24px 96px}
h1{font-size:40px;line-height:1.08;font-weight:700;letter-spacing:-.035em;margin:0}
h2{font-size:17px;font-weight:600;letter-spacing:-.02em;margin:0}
.eyebrow{font-size:13px;font-weight:600;color:var(--muted);margin:0 0 6px;display:flex;align-items:center;gap:6px}
.eyebrow a{color:var(--muted)}.eyebrow a:hover{color:var(--blue)}
.sub{color:var(--muted);font-size:17px;margin:8px 0 0;letter-spacing:-.015em}
.head{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin-bottom:28px}
.card{background:var(--card);border-radius:var(--r-lg);box-shadow:var(--shadow);margin-bottom:20px;overflow:hidden}
.card-h{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:20px 24px 4px}
.card-b{padding:16px 24px 24px}
.grid{display:grid;grid-template-columns:minmax(0,1.5fr) minmax(0,1fr);gap:20px;align-items:start}
@media(max-width:860px){.grid{grid-template-columns:1fr}h1{font-size:32px}.who-text{display:none}.stats{grid-template-columns:1fr 1fr!important}}

/* stats + segmented */
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin-bottom:28px}
.stat{background:var(--card);border-radius:var(--r-lg);box-shadow:var(--shadow);padding:18px 20px}
.stat .k{font-size:13px;color:var(--muted);font-weight:500;display:flex;align-items:center;gap:8px}
.stat .v{font-size:28px;font-weight:650;letter-spacing:-.03em;margin-top:6px;font-variant-numeric:tabular-nums}
.dot{width:8px;height:8px;border-radius:50%;display:inline-block;flex:none;background:var(--muted)}
.dot.pending{background:#ff9f0a}.dot.approved,.dot.success{background:#30d158}.dot.rejected,.dot.denied{background:#ff3b30}.dot.all{background:var(--blue)}
.seg{display:inline-flex;background:var(--fill2);border-radius:10px;padding:2px;gap:2px}
.seg a{font-size:13px;font-weight:500;color:var(--text);padding:5px 14px;border-radius:8px;transition:background .15s}
.seg a:hover{text-decoration:none;background:rgba(255,255,255,.5)}
.seg a.on{background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.1),0 0 0 .5px rgba(0,0,0,.04);font-weight:600}

/* tables */
table{width:100%;border-collapse:collapse}
th{text-align:left;font-size:12px;font-weight:500;color:var(--muted);padding:14px 16px 10px;white-space:nowrap}
th:first-child,td:first-child{padding-left:24px}th:last-child,td:last-child{padding-right:24px}
td{padding:14px 16px;border-top:1px solid var(--line);vertical-align:middle}
tbody tr{transition:background .12s}tbody tr:hover td{background:#fafafa}
td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}td.num{font-weight:600;letter-spacing:-.02em}
.cust{display:flex;align-items:center;gap:12px;min-width:0}.cust b{font-weight:550;display:block;color:var(--text)}
a.rowlink{color:inherit}a.rowlink:hover{text-decoration:none}a.rowlink:hover b{color:var(--blue)}
.chev{color:#c7c7cc;display:flex;justify-content:flex-end}tr:hover .chev{color:var(--muted)}
.mono{font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:12.5px;letter-spacing:0}
.muted{color:var(--muted)}.small{font-size:13px}.nowrap{white-space:nowrap}
.empty{text-align:center;padding:56px 24px;color:var(--muted)}

/* pills / chips */
.pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 9px;border-radius:980px;font-size:12px;font-weight:600;background:var(--fill);color:var(--text2);white-space:nowrap;text-transform:capitalize}
.pill.approved,.pill.success{background:var(--green-bg);color:var(--green)}
.pill.pending{background:var(--orange-bg);color:var(--orange)}
.pill.rejected,.pill.denied{background:var(--red-bg);color:var(--red)}
.pill.role{background:var(--fill);color:var(--text2);font-weight:500}
.pill.plain{text-transform:none}
.chips{display:flex;gap:4px;flex-wrap:wrap}
.chip{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;font-weight:500;padding:2px 8px;border-radius:6px;background:var(--fill);color:var(--text2)}
.chip.done{background:var(--green-bg);color:var(--green)}.chip.no{background:var(--red-bg);color:var(--red)}
.chip svg.i{width:12px;height:12px;stroke-width:2.4}
.code{font-family:ui-monospace,"SF Mono",Menlo,monospace;font-size:12px;background:var(--fill);padding:2px 7px;border-radius:6px;color:var(--text2)}

/* buttons */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;border:0;border-radius:980px;padding:9px 18px;font:inherit;font-size:14px;font-weight:550;cursor:pointer;background:var(--blue);color:#fff;transition:background .15s,transform .1s;letter-spacing:-.01em;white-space:nowrap}
.btn:hover{background:var(--blue-h);text-decoration:none}.btn:active{transform:scale(.98)}
.btn svg.i{width:16px;height:16px;stroke-width:2.2}
.btn.secondary{background:var(--fill2);color:var(--text)}.btn.secondary:hover{background:#dcdce1}
.btn.danger{background:var(--red-bg);color:var(--red)}.btn.danger:hover{background:#fbdcde}
.btn.ghost{background:none;color:var(--blue);padding:6px 10px}.btn.ghost:hover{background:var(--blue-bg)}
.btn.lg{padding:14px 30px;font-size:17px}
.btn.wide{flex:1}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}

/* forms */
label{display:block;font-size:13px;font-weight:550;margin:0 0 7px;color:var(--text2)}
input,select,textarea{width:100%;font:inherit;font-size:15px;padding:12px 14px;border:1px solid transparent;border-radius:var(--r-md);background:var(--fill);color:var(--text);outline:none;transition:border .15s,box-shadow .15s,background .15s;appearance:none}
select{padding-right:40px}
.select{position:relative;display:block}.select::after{content:"";position:absolute;right:17px;top:50%;width:7px;height:7px;border-right:1.8px solid var(--muted);border-bottom:1.8px solid var(--muted);transform:translateY(-70%) rotate(45deg);pointer-events:none}
input:hover,select:hover,textarea:hover{background-color:#efeff2}
input:focus,select:focus,textarea:focus{background-color:#fff;border-color:var(--blue);box-shadow:0 0 0 4px rgba(0,113,227,.14)}
::placeholder{color:#a1a1a6}
textarea{min-height:96px;resize:vertical}
.field{margin-bottom:20px}
.amount{position:relative}.amount span{position:absolute;left:15px;top:50%;transform:translateY(-50%);color:var(--muted);font-weight:500}.amount input{padding-left:30px;font-size:22px;font-weight:600;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.hint{font-size:12.5px;color:var(--muted);margin-top:8px}

/* grouped list (Settings style) */
.list{margin:0;padding:0 24px 8px}
.list .li{display:flex;justify-content:space-between;align-items:center;gap:16px;padding:14px 0;border-top:1px solid var(--line)}
.list .li:first-child{border-top:0}
.list .lbl{color:var(--muted);font-size:14px}.list .val{font-weight:500;text-align:right;min-width:0;overflow-wrap:anywhere}

/* notices */
.notice{display:flex;gap:12px;align-items:flex-start;border-radius:var(--r-md);padding:14px 16px;font-size:14px;background:var(--fill);color:var(--text2);line-height:1.45}
.notice svg.i{margin-top:1px}
.notice.warn{background:var(--orange-bg);color:#8a3c00}.notice.ok{background:var(--green-bg);color:#1b6b30}.notice.err{background:var(--red-bg);color:#a0000f}
.notice.info{background:var(--blue-bg);color:#0050a8}
.flash{margin-bottom:20px}

/* timeline */
.tl{list-style:none;margin:0;padding:4px 24px 20px}
.tl li{position:relative;display:flex;gap:14px;padding:12px 0}
.tl li:not(:last-child)::after{content:"";position:absolute;left:15px;top:46px;bottom:-6px;width:2px;background:var(--fill2);border-radius:2px}
.tl .node{width:32px;height:32px;border-radius:50%;display:grid;place-items:center;flex:none;background:var(--fill);color:var(--muted)}
.tl .node svg.i{width:16px;height:16px;stroke-width:2.4}
.tl .node.done{background:var(--green-bg);color:var(--green)}.tl .node.no{background:var(--red-bg);color:var(--red)}.tl .node.wait{background:var(--orange-bg);color:var(--orange)}
.tl .t{flex:1;min-width:0}.tl .t b{font-weight:600;display:block}.tl .t .muted{font-size:13px}
.tl blockquote{margin:8px 0 0;padding:8px 12px;background:var(--fill);border-radius:var(--r-sm);font-size:13.5px;color:var(--text2)}

/* rule tiers */
.tiers{padding:0 24px 20px;display:grid;gap:10px}
.tier{display:flex;align-items:center;gap:14px;padding:14px;border-radius:var(--r-md);background:var(--fill)}
.tier .ic{width:36px;height:36px;border-radius:10px;display:grid;place-items:center;flex:none;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.06)}
.tier b{display:block;font-weight:600;font-size:14px}.tier span{font-size:13px;color:var(--muted)}
.ic.green{color:var(--green)}.ic.orange{color:var(--orange)}.ic.purple{color:var(--purple)}.ic.blue{color:var(--blue)}

/* hero */
body.landing{background:radial-gradient(1200px 600px at 50% -10%,#dbe9ff 0%,rgba(219,233,255,0) 60%),radial-gradient(900px 500px at 90% 10%,#f3e6ff 0%,rgba(243,230,255,0) 55%),var(--bg)}
.hero{min-height:calc(100vh - 140px);display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:32px 0}
.hero h1{font-size:64px;letter-spacing:-.045em;line-height:1.04;max-width:760px}
.grad{background:linear-gradient(90deg,#0071e3,#7d3cff 60%,#d63384);-webkit-background-clip:text;background-clip:text;color:transparent}
.hero .sub{font-size:21px;max-width:560px;margin:18px auto 36px;line-height:1.4;color:var(--text2)}
.hero .fine{margin-top:16px;font-size:13px;color:var(--muted);display:flex;align-items:center;gap:6px;justify-content:center}
.features{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;max-width:1000px;margin:64px auto 0;text-align:left}
@media(max-width:860px){.features{grid-template-columns:1fr 1fr}.hero h1{font-size:44px}}
.feature{background:rgba(255,255,255,.7);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-radius:var(--r-lg);padding:22px;box-shadow:var(--shadow)}
.feature .ic{width:40px;height:40px;border-radius:12px;display:grid;place-items:center;margin-bottom:14px}
.feature .ic.blue{background:var(--blue-bg)}.feature .ic.green{background:var(--green-bg)}.feature .ic.orange{background:var(--orange-bg)}.feature .ic.purple{background:var(--purple-bg)}
.feature b{display:block;font-size:15px;font-weight:600;margin-bottom:4px}.feature p{margin:0;font-size:13.5px;color:var(--muted);line-height:1.45}
.center-card{max-width:480px;margin:10vh auto 0;text-align:center;padding:44px 40px}
.center-card .ic{width:56px;height:56px;border-radius:16px;display:grid;place-items:center;margin:0 auto 20px}
.center-card .ic svg.i{width:28px;height:28px}
.center-card h1{font-size:30px}.center-card .sub{font-size:16px;margin:10px 0 24px}
.ic.red{background:var(--red-bg);color:var(--red)}
.revealed{font-family:ui-monospace,"SF Mono",Menlo,monospace;background:var(--orange-bg);color:#8a3c00;padding:3px 8px;border-radius:6px;font-weight:600}
.mt{margin-top:16px}
.card-b.pt{padding-top:24px}.card-b.pt0{padding-top:0}.card-h.pb{padding-bottom:16px}.title-row{gap:14px}.cust.end{justify-content:flex-end}.stats.three{grid-template-columns:repeat(3,1fr)}
`;
