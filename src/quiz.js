/* Test « Quelle sorcière es-tu ? » : tout se passe dans le navigateur, aucune réponse n'est envoyée */
(function(){
"use strict";
var box=document.getElementById("qz"),dt=document.getElementById("qz-data");if(!box||!dt)return;
var D=JSON.parse(dt.textContent),T=D.types,U=D.ui,ans=[],i=0,start=box.innerHTML;
function esc(s){return String(s).replace(/[&<>"]/g,function(c){return{"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]})}
function byKey(k){for(var t in T)if(T[t].key===k)return t;return""}
var duo=byKey(new URLSearchParams(location.search).get("duo")||"");
function ev(n){try{window.goatcounter&&goatcounter.count&&goatcounter.count({path:n,title:n,event:true})}catch(e){}}
function toast(m){var t=document.getElementById("toast");if(!t)return;t.textContent=m;t.hidden=false;clearTimeout(toast.h);toast.h=setTimeout(function(){t.hidden=true},2600)}
function top(){var f=box.querySelector("[data-focus]");if(f)f.focus({preventScroll:true});box.scrollIntoView({block:"start"})}
function intro(){box.innerHTML=start;ans=[];i=0;
  if(duo){var p=document.createElement("p");p.className="qz-inv";p.textContent=U.invited.replace("%",T[duo].n);box.insertBefore(p,box.firstChild)}}
function ask(){var q=D.q[i],h='<div class="qz-bar"><i style="width:'+Math.round(i/D.q.length*100)+'%"></i></div><div class="qz-top"><p class="label">'+U.question+" "+(i+1)+" / "+D.q.length+"</p>"+(i?'<button type="button" class="qz-back" data-back>'+U.back+"</button>":"")+'</div><h2 tabindex="-1" data-focus>'+esc(q[0])+'</h2><div class="qz-opts">';
  for(var k in q[1])h+='<button type="button" data-a="'+k+'"'+(ans[i]===k?' aria-pressed="true"':"")+">"+esc(q[1][k])+"</button>";
  box.innerHTML=h+"</div>";top()}
function winner(){var n={},best="";ans.forEach(function(a){n[a]=(n[a]||0)+1});
  /* égalité : la réponse la plus récente l'emporte */
  for(var j=ans.length-1;j>=0;j--)if(!best||n[ans[j]]>n[best])best=ans[j];return best}
function link(t){return location.origin+location.pathname+"?duo="+T[t].key}
function result(w){var t=T[w],h='<div class="qz-res"><div class="qz-emb">'+t.svg+'</div><p class="label">'+U.youare+'</p><h2 tabindex="-1" data-focus>'+esc(t.n)+'</h2><p class="qz-dek">'+esc(t.dek)+"</p></div>";
  if(duo){var o=T[duo],same=duo===w;h+='<div class="qz-duo"><p class="label">'+U.duolab+"</p><p>"+(same?U.same:esc(o.n)+" "+esc(o.don)+U.and+esc(t.n).replace(/^(La|The) /,function(m){return m.toLowerCase()})+" "+esc(t.don)+".")+"</p><p>"+U.duoq+" <i>"+esc(o.q)+"</i></p><p>"+U.duodo+' <a href="'+o.duo[1]+'">'+esc(o.duo[0])+"</a>.</p></div>"}
  h+='<p class="qz-t">'+esc(t.t)+'</p><dl class="qz-dl"><div><dt>'+U.force+"</dt><dd>"+esc(t.force)+"</dd></div><div><dt>"+U.ombre+"</dt><dd>"+esc(t.ombre)+"</dd></div><div><dt>"+U.moment+"</dt><dd>"+esc(t.moment)+"</dd></div><div><dt>"+U.ing+'</dt><dd><a href="'+t.ing[1]+'">'+esc(t.ing[0])+"</a></dd></div><div><dt>"+U.fig+'</dt><dd><a href="'+U.figurl+'">'+esc(t.fig)+"</a>, "+esc(t.figt)+'</dd></div></dl><h3>'+U.spells+'</h3><div class="linkgrid">'+t.spells.map(function(s){return'<a class="lcard" href="'+s[1]+'"><b>'+esc(s[0])+"</b><span>"+esc(s[2])+"</span></a>"}).join("")+'</div><div class="qz-share"><h3>'+U.duot+"</h3><p>"+U.duop+'</p><div class="cta-line"><button type="button" class="btn" data-duo="'+w+'">'+U.invite+'</button><button type="button" class="btn ghost" data-card="'+w+'">'+U.card+'</button><button type="button" class="btn ghost" data-again>'+U.again+"</button></div></div>";
  box.innerHTML=h;top();ev("test-"+D.lang+"-"+t.key+(duo?"-duo":""))}
function dl(u,n){var a=document.createElement("a");a.href=u;a.download=n;document.body.appendChild(a);a.click();a.remove()}
function copy(u){if(navigator.clipboard&&navigator.clipboard.writeText)navigator.clipboard.writeText(u).then(function(){toast(U.copied)},function(){window.prompt(U.copyask,u)});else window.prompt(U.copyask,u)}
box.addEventListener("click",function(e){var b=e.target.closest("button");if(!b)return;
  if(b.hasAttribute("data-start")){i=0;ans=[];ask();ev("test-"+D.lang+"-debut")}
  else if(b.hasAttribute("data-back")){i--;ask()}
  else if(b.hasAttribute("data-a")){ans[i]=b.getAttribute("data-a");i++;if(i<D.q.length)ask();else result(winner())}
  else if(b.hasAttribute("data-again")){intro();top()}
  else if(b.hasAttribute("data-duo")){var w=b.getAttribute("data-duo"),u=link(w),x=U.msg.replace("%",T[w].n);ev("test-"+D.lang+"-invitation");
    if(navigator.share)navigator.share({title:U.title,text:x,url:u}).catch(function(er){if(er.name!=="AbortError")copy(u)});else copy(u)}
  else if(b.hasAttribute("data-card")){var k=T[b.getAttribute("data-card")],src=k.card,name=src.split("/").pop();ev("test-"+D.lang+"-image");
    if(!k.file){dl(src,name);return}
    if(navigator.canShare&&navigator.canShare({files:[k.file]}))navigator.share({files:[k.file]}).catch(function(er){if(er.name!=="AbortError")dl(src,name)});else dl(src,name)}
});
/* l'image est préparée dès l'affichage du résultat : iOS refuse le partage si on la télécharge après le clic */
new MutationObserver(function(){var b=box.querySelector("[data-card]");if(!b)return;var k=T[b.getAttribute("data-card")];if(k.file||k.load||!window.File)return;k.load=1;
  fetch(k.card).then(function(r){return r.blob()}).then(function(bl){k.file=new File([bl],k.card.split("/").pop(),{type:"image/jpeg"})}).catch(function(){k.load=0})}).observe(box,{childList:true});
if(duo)intro();
})();
