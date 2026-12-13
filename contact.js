(() => {
  const shell=document.getElementById('appShell');
  const heading=shell?.querySelector('#view-dashboard .page-heading');
  if(!heading||!window.SamaSupport)return;
  heading.insertAdjacentHTML('afterend','<button type="button" id="samaSupportOpen" hidden></button><button type="button" id="samaNewsOpen" hidden></button>');
  const identity=()=>{
    if(shell.hidden||shell.classList.contains('hidden')||!currentBusinessId||!supabaseClient)return null;
    const staff=window.SamaStaffSession;
    if(!['owner','manager'].includes(staff?.getActiveProfile()?.role))return null;
    const key=staff.getSessionToken();
    return key?currentBusinessId+':'+key:null;
  };
  const transport=rpc=>async payload=>{
      const before=identity();
      if(!before)throw Error('403');
      const {data,error,status}=await supabaseClient.rpc(rpc,{
        p_session:window.SamaStaffSession.getSessionToken(),
        p_data:{...payload,business:currentBusinessId,side:'shop'}
      });
      if(!identity()||identity()!==before)throw Error('403');
      if(error)throw Error(error.code==='40001'?'409':String(status));
      return data;
  };
  const support=window.SamaSupport.mount({founder:false,identity,send:transport('sama_support_v7')});
  const news=window.SamaNews?.mount({founder:false,identity,send:transport('sama_announcements_v8')});
  const refresh=()=>{support.tick();news?.tick()};
  new MutationObserver(refresh).observe(shell,{attributes:true,attributeFilter:['hidden','class','aria-hidden']});
  refresh();
})();
