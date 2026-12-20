// Run against the checked-out HTML and scripts, without credentials or any production connection.
const fs119=require('node:fs'),cp119=require('node:child_process'),os119=require('node:os'),path119=require('node:path');
const test119=require('node:test'),assert119=require('node:assert/strict');
const read119=f=>fs119.readFileSync(f,'utf8');
const browser119=['google-chrome','chromium','chromium-browser'].find(c=>cp119.spawnSync(c,['--version']).status===0);
test119("V119 • Chrome • mobile roles, languages, Enter and quick sale",{skip:browser119?false:"Chrome unavailable"},()=>{
 const dir=fs119.mkdtempSync(path119.join(os119.tmpdir(),'sama119-'));
 try{
 const html=read119("index.html").replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi,"").replace(/<link\b[^>]*>/gi,"").replace(/<img\b[^>]*>/gi,"");
 const js=(s)=>'<script>'+s.replace(/<\/script/gi,"<\\/script")+'</script>';
 const assets=['styles.css','quick-sale.css','mobile-tools.css','compact-nav.css'].map(f=>'<style>'+read119(f)+'</style>').join('');
 const boot=js(`window.errors119=[];window.onerror=m=>errors119.push(String(m));window.fetch=()=>Promise.reject(Error("test offline"));window.samaOnline=()=>false;`);
 const setup=js(`currentBusinessId="pilot";window.profile119={role:'owner',id:'demo'};window.SamaStaffSession={getActiveProfile:()=>window.profile119,getSessionToken:()=>null};currentSubscription={plan:"premium",status:"active",current_period_end:"2099-01-01"};window.samaOnline=()=>false;$("appShell").classList.remove("hidden");$("authScreen").classList.add("hidden");`);
 const probe=js(`try{
  const check=(value,msg)=>{if(!value)throw Error(msg)};
  setupProductSteps($("productForm"));
  for(const lang of ["fr","en","wo"]){
   $("language").value=lang;applyLanguage(lang);
   for(const plan of ["starter","business","premium"])for(const role of ["owner","manager","viewer","cashier"]){
    currentSubscription.plan=plan;window.profile119={id:role,role};
    window.dispatchEvent(new Event("sama:profile-changed"));
    const allowed=["owner","manager"].includes(role)||role==="cashier"&&plan!=="starter";
    const launches=[...document.querySelectorAll(".sbCreditLaunch")];
    check(launches.length===2&&launches.every(b=>!b.hidden===allowed),[lang,plan,role,"credits"]);
   }
  }
  const show=id=>document.querySelectorAll(".view").forEach(n=>{n.hidden=n.id!=="view-"+id;n.classList.toggle("hidden",n.hidden);n.classList.toggle("active",!n.hidden)});
  show("sales");document.querySelector(".qs-launch").click();
  check($("qsCredit")&&$("quickSale").open,"cashier quick sale");
  $("quickSale").close();show("products");window.profile119={role:"manager",id:"M"};window.dispatchEvent(new Event("sama:profile-changed"));
  for(const [id,next] of [["productName","productPrice"],["productPrice","productCost"],["productCost","productStock"],["productStock","productBarcode"]]){
   $(id).value="10";$(id).focus();$(id).dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,cancelable:true}));check(document.activeElement.id===next,id+" focus "+document.activeElement.id)
  }
  for(const view of ["products","sales","expenses","cash","dashboard","settings"]){
   show(view);check(document.documentElement.scrollWidth<=innerWidth+1,view+" overflow "+document.documentElement.scrollWidth+"/"+innerWidth);
  }
  check(!errors119.length,errors119.join("/"));
  document.body.textContent="PILOT_OK";
 }catch(e){document.body.textContent="PILOT_FAIL "+String(e)+" "+errors119.join("/")}`);
 const body=html.replace('</head>',assets+'</head>').split('</body>')[0]+boot+js(read119("app.js").split("/* DÉMARRAGE APRÈS CHARGEMENT DU HTML")[0])+setup+['commerce.js','quick-sale.js','compact-nav.js'].map(f=>js(read119(f))).join('')+probe+'</body></html>';
 const file=path119.join(dir,"pilot.html");fs119.writeFileSync(file,body);
 for(const width of [390,320,768]){
  const p=cp119.spawnSync(browser119,['--headless','--disable-background-networking','--disable-gpu','--no-first-run','--host-resolver-rules=MAP * ~NOTFOUND','--user-data-dir='+dir+'/profile','--window-size='+width+',844','--dump-dom','file://'+file],{encoding:"utf8",timeout:20000,maxBuffer:5000000});
  assert119.equal(p.status,0,p.stderr?.slice(-280));
  assert119.ok(/<body[^>]*>PILOT_OK<\/body>/.test(p.stdout),width+' '+p.stdout.slice(-380));
 }
 }finally{fs119.rmSync(dir,{recursive:true,force:true})}
});
