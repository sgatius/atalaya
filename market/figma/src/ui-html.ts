// HTML autocontenido de la pantalla (sin CDN). El script no usa backticks ni ${…}.
export const UI_HTML = `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>Figma · Atalaya</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<style>
:root{color-scheme:light dark;--bg:#0f1115;--panel:#181b22;--line:#2a2f3a;--txt:#e6e8ee;--mut:#9aa3b2;--acc:#a259ff}
@media (prefers-color-scheme:light){:root{--bg:#f6f7f9;--panel:#fff;--line:#e2e5ea;--txt:#1b1f27;--mut:#5d6675}}
*{box-sizing:border-box}body{margin:0;font:14px system-ui,sans-serif;background:var(--bg);color:var(--txt);display:flex;height:100vh}
aside{width:290px;border-right:1px solid var(--line);padding:12px;overflow:auto;background:var(--panel)}
main{flex:1;overflow:auto;padding:16px}
h2{font-size:13px;text-transform:uppercase;color:var(--mut);margin:14px 0 6px}
input,select,button{font:inherit;padding:6px 8px;border-radius:6px;border:1px solid var(--line);background:var(--bg);color:var(--txt)}
button{cursor:pointer}button.pri{background:var(--acc);border-color:var(--acc);color:#fff}
.row{display:flex;gap:6px;margin:4px 0}.row>input{flex:1;min-width:0}
.link{padding:6px 8px;border-radius:6px;cursor:pointer;display:flex;justify-content:space-between;gap:6px}
.link:hover,.link.sel{background:var(--line)}.mut{color:var(--mut);font-size:12px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:12px}
.card{border:1px solid var(--line);border-radius:8px;background:var(--panel);overflow:hidden;position:relative}
.card img{width:100%;height:140px;object-fit:contain;background:#0003;display:block}
.card .b{padding:8px;display:flex;gap:6px;align-items:center}.card .b span{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.card.sel{outline:2px solid var(--acc)}
.bar{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-bottom:12px;position:sticky;top:-16px;background:var(--bg);padding:8px 0;z-index:1}
#msg{margin-left:auto;font-size:13px}.err{color:#ff6b6b}.ok{color:#3ecf8e}
</style></head><body>
<aside>
  <div id="me" class="mut">Conectando…</div>
  <h2>Enlazar archivo</h2>
  <div class="row"><input id="newUrl" placeholder="URL de Figma"></div>
  <div class="row"><input id="newAsset" placeholder="Activo (opcional)"><button id="add">Añadir</button></div>
  <h2>Archivos</h2><div id="links"></div>
  <h2>Vigilancia</h2><div id="watch" class="mut"></div>
  <div class="row"><button id="check">Comprobar cambios</button></div>
</aside>
<main>
  <div class="bar">
    <select id="page"></select>
    <select id="change"><option value="">— cambio —</option></select>
    <button id="dump" class="pri">Traer al cambio</button>
    <input id="title" placeholder="Título del cambio nuevo">
    <button id="newChange">Crear cambio desde frame</button>
    <span id="msg"></span>
  </div>
  <div id="frames" class="grid"><p class="mut">Elige o enlaza un archivo de Figma.</p></div>
</main>
<script>
var state={file:null,outline:null,sel:{}};
function $(id){return document.getElementById(id)}
function esc(s){return String(s==null?"":s).replace(/[&<>"]/g,function(c){return {"&":"&amp;","<":"&lt;",">":"&gt;","\\"":"&quot;"}[c]})}
function msg(t,cls){var m=$("msg");m.textContent=t||"";m.className=cls||""}
function api(p,opt){return fetch(p,opt).then(function(r){return r.json().then(function(j){if(!r.ok)throw new Error(j.error||("HTTP "+r.status));return j})})}
function post(p,b){return api(p,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(b)})}
function loadMe(){api("/api/me").then(function(m){$("me").textContent="Figma: "+m.handle}).catch(function(e){$("me").innerHTML='<span class="err">'+esc(e.message)+"</span>"})}
function loadLinks(){api("/api/links").then(function(ls){
  var h=ls.map(function(l){return '<div class="link'+(state.file===l.fileKey?" sel":"")+'" data-k="'+esc(l.fileKey)+'"><span>'+esc(l.name)+'<br><span class="mut">'+esc(l.asset||"sin activo")+'</span></span><span class="mut" data-del="'+esc(l.fileKey)+'" title="Quitar">✕</span></div>'}).join("");
  $("links").innerHTML=h||'<p class="mut">Sin archivos enlazados.</p>';
})}
function loadChanges(){api("/api/changes").then(function(cs){
  $("change").innerHTML='<option value="">— cambio —</option>'+cs.map(function(c){return '<option value="'+esc(c.id)+'">'+esc(c.id)+" · "+esc(c.title)+"</option>"}).join("")
})}
function loadWatch(){api("/api/watch").then(function(ws){$("watch").innerHTML=ws.length?ws.map(function(w){return esc(w.name)+(w.changeId?" → "+esc(w.changeId):"")}).join("<br>"):"Nada vigilado (usa figma_watch)."})}
function openFile(k){state.file=k;state.sel={};loadLinks();$("frames").innerHTML='<p class="mut">Cargando…</p>';
  api("/api/outline?file="+encodeURIComponent(k)).then(function(o){state.outline=o;
    $("page").innerHTML=o.pages.map(function(p,i){return '<option value="'+i+'">'+esc(p.name)+" ("+p.frames.length+")</option>"}).join("");renderPage()
  }).catch(function(e){$("frames").innerHTML='<p class="err">'+esc(e.message)+"</p>"})}
function renderPage(){var p=state.outline&&state.outline.pages[+$("page").value||0];if(!p)return;
  var fr=p.frames.filter(function(f){return f.type!=="TEXT"&&f.type!=="VECTOR"});
  $("frames").innerHTML=fr.map(function(f){return '<div class="card'+(state.sel[f.id]?" sel":"")+'" data-id="'+esc(f.id)+'"><img loading="lazy" src="/api/thumb?file='+encodeURIComponent(state.file)+"&id="+encodeURIComponent(f.id)+'" alt=""><div class="b"><input type="checkbox" '+(state.sel[f.id]?"checked":"")+'><span title="'+esc(f.name)+'">'+esc(f.name)+'</span><span class="mut">'+esc(f.type)+"</span></div></div>"}).join("")||'<p class="mut">Página sin frames.</p>'}
function selected(){return Object.keys(state.sel).filter(function(k){return state.sel[k]})}
$("links").onclick=function(e){var d=e.target.getAttribute("data-del");if(d){api("/api/links?file="+encodeURIComponent(d),{method:"DELETE"}).then(loadLinks);return}
  var el=e.target.closest(".link");if(el)openFile(el.getAttribute("data-k"))};
$("frames").onclick=function(e){var c=e.target.closest(".card");if(!c)return;var id=c.getAttribute("data-id");state.sel[id]=!state.sel[id];renderPage()};
$("page").onchange=renderPage;
$("add").onclick=function(){msg("Enlazando…");post("/api/links",{file:$("newUrl").value,asset:$("newAsset").value}).then(function(l){$("newUrl").value="";msg("Enlazado "+l.name,"ok");loadLinks();openFile(l.fileKey)}).catch(function(e){msg(e.message,"err")})};
$("dump").onclick=function(){var c=$("change").value,ids=selected();if(!state.file||!ids.length)return msg("Selecciona frames","err");if(!c)return msg("Elige un cambio","err");
  msg("Trayendo "+ids.length+" frame(s)…");post("/api/dump",{changeId:c,file:state.file,nodeIds:ids}).then(function(r){msg("Volcado en "+r.dir,"ok")}).catch(function(e){msg(e.message,"err")})};
$("newChange").onclick=function(){var ids=selected();if(!state.file||ids.length!==1)return msg("Selecciona exactamente un frame","err");
  var t=$("title").value.trim();if(!t)return msg("Escribe el título del cambio","err");msg("Creando cambio…");
  post("/api/change",{title:t,file:state.file,nodeId:ids[0]}).then(function(r){msg("Creado "+r.id,"ok");loadChanges()}).catch(function(e){msg(e.message,"err")})};
$("check").onclick=function(){msg("Comprobando…");post("/api/watch/check",{}).then(function(r){msg(r.changed.length?r.changed.length+" archivo(s) con cambios":"Sin cambios","ok");loadWatch()}).catch(function(e){msg(e.message,"err")})};
loadMe();loadLinks();loadChanges();loadWatch();
</script></body></html>`;
