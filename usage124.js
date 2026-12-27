// Usage only. Never write to the shop's operational sync queue.
(() => {
  "use strict";
  const prefix = "sama.usage124.", idle = 1800000;
  let key, opening, segment, lastInput, tick, row, busy=false, nextSend=0;
  const date = t => new Date(t).toISOString();
  function identity(){
    const shell=document.getElementById("appShell");
    if (!shell || shell.hidden || shell.classList.contains("hidden") ||
        !currentUser?.id || !currentBusinessId) return "";
    return currentUser.id+"."+currentBusinessId;
  }
  function keys(){
    return Object.keys(localStorage).filter(k=>k.startsWith(prefix));
  }
  function prune(){
    const cutoff=date(Date.now()-30*86400000).slice(0,10);
    const list=keys().sort((a,b)=>a.slice(-10).localeCompare(b.slice(-10)));
    list.forEach((k,i)=>{if(k.slice(-10)<cutoff || i<list.length-500)localStorage.removeItem(k)});
  }
  function save(){
    if(row)localStorage.setItem(prefix+key+"."+row.s+"."+row.d,JSON.stringify(row));
  }
  async function flush(){
    if(busy || !navigator.onLine || !key || !supabaseClient || Date.now()<nextSend)return;
    busy=true;
    const target=key;
    try{
      const [owner_id,store_id]=target.split(".");
      const pending=keys().filter(k=>k.startsWith(prefix+target+".")).slice(0,25);
      const packets=[], sent=[];
      for(const k of pending){
        const raw=localStorage.getItem(k);
        try{
          const value=JSON.parse(raw);
          if(value?.s && value?.o){packets.push(value);sent.push([k,raw])}
        }catch{}
      }
      if(!packets.length)return;
      nextSend=Date.now()+60000;
      const {data,error}=await supabaseClient.rpc("sama_usage_124",{owner_id,store_id,packets});
      if(error || data!==true)return;
      for(const [k,raw] of sent)if(localStorage.getItem(k)===raw)localStorage.removeItem(k);
      if(pending.length===25)nextSend=0;
    }catch{}finally{busy=false}
  }
  function sample(input=false,hide=false){
    try{
      const now=Date.now(), id=identity();
      if(id!==key){
        save(); key=id; opening=null; row=null; tick=null; nextSend=0;
      }
      if(!key)return;
      if((!hide && document.hidden) || (hide && tick===null))return;
      if(!opening || now-lastInput>=idle || now<lastInput){
        if(opening && (!input || hide)){tick=null;return}
        save(); prune(); opening=crypto.randomUUID(); segment=crypto.randomUUID();
        row=null;lastInput=now;tick=null;nextSend=0;
      }
      const end=Math.min(now,lastInput+60000);
      if(tick!==null && end>tick && end-tick<=60000 && row && row.d===date(end).slice(0,10)){
        row.ms+=end-tick;row.b=date(end);
      }
      if(input)lastInput=now;
      if(now-lastInput<=60000){
        const d=date(now).slice(0,10);
        if(!row || d!==row.d){
          save();row={o:opening,s:segment,d,a:date(now),b:date(now),ms:0};
        }
        row.b=date(now);
      }
      tick=hide?null:now;
      if(hide || row?.a===date(now) || (!input && now-lastInput<71000))save();
      if(!input || hide)void flush();
    }catch{} // Storage restrictions must never prevent a sale.
  }
  const activity=()=>sample(true);
  for(const type of ["pointerdown","keydown","touchstart","scroll"])
    addEventListener(type,activity,{passive:true,capture:true});
  document.addEventListener("visibilitychange",()=>sample(!document.hidden,document.hidden));
  addEventListener("pagehide",()=>sample(false,true));
  addEventListener("pageshow",activity);
  addEventListener("online",()=>{nextSend=0;sample();void flush()});
  const shell=document.getElementById("appShell");
  if(shell)new MutationObserver(()=>sample()).observe(shell,{attributes:true,attributeFilter:["hidden","class"]});
  setInterval(()=>sample(),10000);
  sample();
})();
