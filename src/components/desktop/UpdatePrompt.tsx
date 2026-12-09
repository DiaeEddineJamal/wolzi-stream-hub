// Desktop app only: once a newer version has downloaded in the background (src-tauri/src/updater.rs),
// show what changed with "Restart now". "Later" keeps it for when the app closes.
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';

type Status =
  | { state:'idle' } | { state:'installing' }
  | { state:'downloading'; version:string; notes:string; progress:number }
  | { state:'ready'; version:string; notes:string };

const POLL_MS=60_000;
const DISMISSED_KEY='admax-update-dismissed';

const readStatus=():Promise<Status|undefined>=>fetch('/desktop/update',{cache:'no-store'}).then(r=>r.ok?r.json():undefined).catch(()=>undefined);

// `code` and **bold** inside a changelog line.
function inline(text:string):ReactNode{
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g).map((part,i)=>
    part.startsWith('`')&&part.endsWith('`')?<code key={i}>{part.slice(1,-1)}</code>
    :part.startsWith('**')&&part.endsWith('**')?<strong key={i}>{part.slice(2,-2)}</strong>
    :<Fragment key={i}>{part}</Fragment>);
}

// The release notes are this version's CHANGELOG.md section. The download links are for new installs, so they're left out.
function Notes({markdown}:{markdown:string}){
  const blocks:ReactNode[]=[];let list:string[]=[];let skip=false;
  const flush=()=>{if(list.length){blocks.push(<ul key={blocks.length}>{list.map((item,i)=><li key={i}>{inline(item)}</li>)}</ul>);list=[];}};
  for(const raw of markdown.split(/\r?\n/)){
    const line=raw.trim();
    const heading=/^#{2,4}\s+(.*)/.exec(line);
    if(heading){flush();skip=/^downloads?$/i.test(heading[1]);if(!skip)blocks.push(<h4 key={blocks.length}>{heading[1]}</h4>);continue;}
    if(skip)continue;
    if(/^[-*]\s+/.test(line)){list.push(line.replace(/^[-*]\s+/,''));continue;}
    // A wrapped bullet continues on the next indented line.
    if(line&&list.length&&/^\s{2,}/.test(raw)){list[list.length-1]+=' '+line;continue;}
    flush();
    if(line)blocks.push(<p key={blocks.length}>{inline(line)}</p>);
  }
  flush();
  return <div className="update-notes">{blocks}</div>;
}

export default function UpdatePrompt(){
  const [status,setStatus]=useState<Status>({state:'idle'});
  const [open,setOpen]=useState(false);
  const [restarting,setRestarting]=useState(false);

  useEffect(()=>{
    let alive=true;
    const poll=()=>{void readStatus().then(next=>{
      if(!alive||!next)return;
      setStatus(next);
      let dismissed:string|null=null;try{dismissed=sessionStorage.getItem(DISMISSED_KEY);}catch{/* Storage is optional. */}
      // Not over fullscreen video: the dialog would sit outside the fullscreen view. It opens on a later poll.
      if(next.state==='ready'&&dismissed!==next.version&&!document.fullscreenElement)setOpen(true);
    });};
    poll();const timer=window.setInterval(poll,POLL_MS);
    return()=>{alive=false;window.clearInterval(timer);};
  },[]);

  if(status.state!=='ready')return null;
  const later=()=>{try{sessionStorage.setItem(DISMISSED_KEY,status.version);}catch{/* Storage is optional. */}setOpen(false);};
  // The app closes during the install, so the request may never answer.
  const restart=()=>{setRestarting(true);void fetch('/desktop/update/install',{method:'POST'}).then(r=>{if(!r.ok)setRestarting(false);}).catch(()=>undefined);};

  return <Dialog open={open} onOpenChange={value=>{if(!value)later();}}>
    <DialogContent className="glass-dialog update-dialog max-w-lg">
      <DialogHeader>
        <DialogTitle>A&amp;D MAX {status.version} is ready</DialogTitle>
        <DialogDescription>It has downloaded. Restart to use it now, or it installs when you close the app.</DialogDescription>
      </DialogHeader>
      {status.notes.trim()?<Notes markdown={status.notes}/>:null}
      <DialogFooter>
        <Button variant="ghost" onClick={later} disabled={restarting}>Later</Button>
        <Button onClick={restart} disabled={restarting}>{restarting?'Restarting…':'Restart now'}</Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}
