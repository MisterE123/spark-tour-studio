// Save as copies the whole project folder, scenes included: often gigabytes. It counts the files first, then says how
// many are copied (specs/state-audit.md), where fs.cp said nothing for minutes. `skip(path, stat)` leaves an entry out.
const fs=require('node:fs/promises');
const path=require('node:path');

const filesWord=n=>n===1?'file':'files';
/** "Copying the project to its new folder · 3 of 120 files" */
const copyLine=(done,total)=>`Copying the project to its new folder · ${done} of ${total} ${filesWord(total)}`;

async function copyProject(from,to,{progress=()=>{},skip=async()=>false,now=Date.now}={}){
 const entries=[];
 const walk=async dir=>{
  for(const item of await fs.readdir(dir,{withFileTypes:true})){
   const source=path.join(dir,item.name),stat=await fs.lstat(source);
   if(await skip(source,stat))continue;
   entries.push({source,stat});
   if(stat.isDirectory())await walk(source);
  }
 };
 progress('Counting the project’s files…');
 await walk(from);
 const total=entries.filter(entry=>!entry.stat.isDirectory()).length;let done=0,said=0;
 const report=(force=false)=>{if(force||now()-said>=200){said=now();progress(copyLine(done,total));}};
 report(true);
 await fs.mkdir(to,{recursive:true});
 for(const {source,stat} of entries){
  const target=path.join(to,path.relative(from,source));
  if(stat.isDirectory()){await fs.mkdir(target,{recursive:true});continue;}
  if(stat.isSymbolicLink())await fs.symlink(await fs.readlink(source),target);
  else await fs.copyFile(source,target);
  done++;report(done===total);
 }
 return {files:total};
}
module.exports={copyProject,copyLine};
