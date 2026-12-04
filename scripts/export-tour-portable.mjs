// Complete website folder helpers. Authors now use Publish → A folder on this
// computer for a complete copy, and File → Export tour only to omit local splats.
export async function exportTourToFolder(page, {portable=true, omitSplats=false}={}){
  const out=await page.evaluate(async({portable,omitSplats})=>{
    const state=window.__studioCloseState?.();
    if(!state?.project)throw new Error('No project is open');
    return window.studio.exportTour(state.project,state.hosting,portable,omitSplats);
  },{portable,omitSplats});
  if(!out)throw new Error('Export was cancelled');
  return out;
}

export async function exportTourPortable(page){
  return exportTourToFolder(page,{portable:true,omitSplats:false});
}
