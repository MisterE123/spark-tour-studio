// Complete website folder helpers for the Electron checks. Authors publish with Publish → A folder on this
// computer; scenes hosted somewhere else are left out there by Scene files (specs/publishing/README.md 5.16).
// `hosting`, when given, replaces the open tour's hosting for this export only.
export async function exportTourToFolder(page, {portable=true, hosting=null}={}){
  const out=await page.evaluate(async({portable,hosting})=>{
    const state=window.__studioCloseState?.();
    if(!state?.project)throw new Error('No project is open');
    return window.studio.exportTour(state.project,hosting||state.hosting,portable);
  },{portable,hosting});
  if(!out)throw new Error('Export was cancelled');
  return out;
}

export async function exportTourPortable(page){
  return exportTourToFolder(page,{portable:true});
}
