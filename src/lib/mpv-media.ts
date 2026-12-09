// Desktop app only: makes mpv (driven by src-tauri/src/mpv.rs) look like an HTMLVideoElement to the
// website's player controls, so the same UI runs on top of mpv's video. Commands go to
// POST /desktop/mpv; state comes back as mpv property changes over GET /desktop/mpv/events.
import type { CaptionPreferences } from '@/lib/captions';

type Listener = EventListenerOrEventListenerObject;
interface MpvTrack { id:number; type:'video'|'audio'|'sub'; title?:string; lang?:string; selected?:boolean; external?:boolean; 'external-filename'?:string; codec?:string; 'demux-channel-count'?:number }

const post=(body:Record<string,unknown>)=>fetch('/desktop/mpv',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)}).then(response=>{if(!response.ok)throw new Error('mpv command failed');});

class TrackList<T> extends EventTarget {
  items:T[]=[];
  get length(){return this.items.length;}
  [index:number]:T;
  replace(items:T[]){
    for(let i=0;i<Math.max(items.length,this.items.length);i++){if(i<items.length)this[i]=items[i];else delete this[i];}
    this.items=items;
  }
  [Symbol.iterator](){return this.items[Symbol.iterator]();}
  getTrackById(id:string){return (this.items as {id:string}[]).find(track=>track.id===id) as T|undefined??null;}
}

// The fields of TextTrack the controls read; mpv renders the subtitles itself, so there are no cues.
class MpvTextTrack extends EventTarget {
  readonly kind='subtitles';readonly cues=null;readonly activeCues=null;readonly inBandMetadataTrackDispatchType='';
  // src: the downloaded subtitle's address (external tracks only), which auto-sync reads the cues from.
  constructor(private owner:MpvMedia,readonly mpvId:number,readonly id:string,readonly label:string,readonly language:string,readonly src?:string){super();}
  get mode():TextTrackMode{return this.owner.subtitleId===this.mpvId?'showing':'disabled';}
  set mode(value:TextTrackMode){
    if(value==='showing')this.owner.selectSubtitle(this.mpvId);
    else if(this.owner.subtitleId===this.mpvId)this.owner.selectSubtitle(null);
  }
  addCue(){}removeCue(){}oncuechange=null;
}

class MpvAudioTrack {
  constructor(private owner:MpvMedia,readonly mpvId:number,readonly id:string,readonly label:string,readonly language:string,readonly kind:string){}
  get enabled(){return this.owner.audioId===this.mpvId;}
  set enabled(value:boolean){if(value)this.owner.selectAudio(this.mpvId);}
}

export class MpvMedia extends EventTarget {
  // HTMLMediaElement state mirrored from mpv.
  currentTime_=0;duration=NaN;paused=true;ended=false;seeking=false;readyState=0;videoHeight=0;
  volume_=1;muted_=false;playbackRate_=1;cacheEnd=0;
  subtitleId:number|null=null;audioId:number|null=null;
  readonly textTracks=new TrackList<MpvTextTrack>();
  readonly audioTracks=new TrackList<MpvAudioTrack>();
  readonly isMpv=true;
  private events:EventSource|undefined;
  private loaded=false;private stalled=false;private subtitleUrls=new Set<string>();
  constructor(readonly stage:HTMLElement){super();}

  // ---- HTMLMediaElement surface used by PlayerControls / StreamingPlayer ----
  get currentTime(){return this.currentTime_;}
  set currentTime(value:number){if(!Number.isFinite(value))return;this.currentTime_=value;this.seeking=true;this.emit('seeking');void post({op:'seek',time:value}).catch(()=>{});}
  get volume(){return this.volume_;}
  set volume(value:number){this.volume_=Math.max(0,Math.min(1,value));void post({op:'set',name:'volume',value:Math.round(this.volume_*100)}).catch(()=>{});this.emit('volumechange');}
  get muted(){return this.muted_;}
  set muted(value:boolean){this.muted_=value;void post({op:'set',name:'mute',value}).catch(()=>{});this.emit('volumechange');}
  get playbackRate(){return this.playbackRate_;}
  set playbackRate(value:number){this.playbackRate_=value;void post({op:'set',name:'speed',value}).catch(()=>{});this.emit('ratechange');}
  get buffered(){const end=Math.max(this.cacheEnd,this.currentTime_);return {length:this.loaded?1:0,start:()=>0,end:()=>end} as unknown as TimeRanges;}
  get clientHeight(){return this.stage.clientHeight;}
  play(){this.paused=false;this.emit('play');return post({op:'set',name:'pause',value:false});}
  pause(){this.paused=true;this.emit('pause');void post({op:'set',name:'pause',value:true}).catch(()=>{});}
  load(){}
  canPlayType(){return '';}
  querySelectorAll(){return [] as unknown as NodeListOf<HTMLTrackElement>;}
  requestPictureInPicture():Promise<PictureInPictureWindow>{return Promise.reject(new Error('Picture in picture is not available for this video.'));}
  override addEventListener(type:string,listener:Listener|null,options?:boolean|AddEventListenerOptions){super.addEventListener(type,listener,options);}

  // ---- mpv-specific ----
  async open(url:string,{autoplay,start,headers=[],subtitles=[],background}:{autoplay:boolean;start?:number;headers?:string[];subtitles?:{url:string;label:string;lang:string}[];background?:string}){
    this.events=new EventSource('/desktop/mpv/events');
    this.events.onmessage=message=>{try{this.onMpv(JSON.parse(message.data));}catch{/* Ignore malformed lines. */}};
    if(background)await post({op:'background',color:background}).catch(()=>{});
    await post({op:'set',name:'pause',value:!autoplay});
    this.paused=!autoplay;
    await post({op:'load',url:new URL(url,window.location.origin).href,headers,start:start||0});
    this.pendingSubtitles=subtitles;
  }
  private pendingSubtitles:{url:string;label:string;lang:string}[]=[];
  addSubtitle(url:string,label:string,lang:string){
    if(this.subtitleUrls.has(url))return;
    this.subtitleUrls.add(url);
    void post({op:'sub-add',url:new URL(url,window.location.origin).href,title:label,lang}).catch(()=>{});
  }
  selectSubtitle(id:number|null){this.subtitleId=id;void post({op:'set',name:'sid',value:id??'no'}).catch(()=>{});this.textTracks.dispatchEvent(new Event('change'));}
  selectAudio(id:number){this.audioId=id;void post({op:'set',name:'aid',value:id}).catch(()=>{});this.audioTracks.dispatchEvent(new Event('change'));}
  // alignment: auto-sync's result for the selected downloaded track (start*scale+offset).
  applyCaptions(captions:CaptionPreferences,alignment?:{offset:number;scale:number}){
    void post({op:'set',name:'sub-delay',value:captions.delay+(alignment?.offset??0)}).catch(()=>{});
    void post({op:'set',name:'sub-speed',value:alignment?.scale??1}).catch(()=>{});
    void post({op:'set',name:'sub-scale',value:captions.size/100}).catch(()=>{});
    if(/^#[\da-f]{6}$/i.test(captions.color))void post({op:'set',name:'sub-color',value:captions.color}).catch(()=>{});
    void post({op:'set',name:'sub-pos',value:Math.min(100,Math.round(captions.position+10))}).catch(()=>{});
  }
  place(rect:{x:number;y:number;width:number;height:number}|null){void post(rect?{op:'rect',...rect}:{op:'hide'}).catch(()=>{});}
  destroy(){this.events?.close();this.events=undefined;void post({op:'stop'}).catch(()=>{});}

  private emit(type:string){this.dispatchEvent(new Event(type));}
  private onMpv(message:{event:string;name?:string;data?:unknown;reason?:string;file_error?:string;samples?:[number,number][]}){
    if(message.event==='end-file'&&(message.reason==='error'||message.file_error)){this.emit('error');return;}
    if(message.event==='admax-exit'){this.emit('error');return;}
    // Voice-band loudness from mpv's audio, [streamTime, dB] pairs, for subtitle auto-sync.
    if(message.event==='admax-speech'){if(Array.isArray(message.samples))this.dispatchEvent(new CustomEvent('admax:speech',{detail:message.samples}));return;}
    if(message.event==='file-loaded'){
      this.loaded=true;this.readyState=4;this.ended=false;
      this.emit('loadedmetadata');this.emit('loadeddata');this.emit('canplay');
      for(const track of this.pendingSubtitles)this.addSubtitle(track.url,track.label,track.lang);
      this.pendingSubtitles=[];
      if(!this.paused)this.emit('playing');
      return;
    }
    if(message.event==='playback-restart'){if(this.seeking){this.seeking=false;this.emit('seeked');}return;}
    if(message.event!=='property-change')return;
    const value=message.data;
    switch(message.name){
      case 'time-pos':if(typeof value==='number'){this.currentTime_=value;this.emit('timeupdate');}break;
      case 'duration':if(typeof value==='number'){this.duration=value;this.emit('durationchange');}break;
      case 'pause':if(typeof value==='boolean'&&value!==this.paused){this.paused=value;this.emit(value?'pause':'play');if(!value&&this.loaded)this.emit('playing');}break;
      case 'paused-for-cache':if(value===true){this.stalled=true;this.emit('waiting');}else if(this.stalled){this.stalled=false;this.emit('playing');}break;
      case 'seeking':if(value===false&&this.seeking){this.seeking=false;this.emit('seeked');}break;
      case 'eof-reached':if(value===true){this.ended=true;this.paused=true;this.emit('pause');this.emit('ended');}else if(value===false)this.ended=false;break;
      case 'volume':if(typeof value==='number'){this.volume_=value/100;this.emit('volumechange');}break;
      case 'mute':if(typeof value==='boolean'){this.muted_=value;this.emit('volumechange');}break;
      case 'speed':if(typeof value==='number'){this.playbackRate_=value;this.emit('ratechange');}break;
      case 'demuxer-cache-time':if(typeof value==='number'){this.cacheEnd=value;this.emit('progress');}break;
      case 'height':if(typeof value==='number'){this.videoHeight=value;}break;
      case 'sid':this.subtitleId=typeof value==='number'?value:null;this.textTracks.dispatchEvent(new Event('change'));break;
      case 'aid':this.audioId=typeof value==='number'?value:null;this.audioTracks.dispatchEvent(new Event('change'));break;
      case 'track-list':if(Array.isArray(value))this.updateTracks(value as MpvTrack[]);break;
    }
  }
  private updateTracks(list:MpvTrack[]){
    const subs=list.filter(track=>track.type==='sub'),audio=list.filter(track=>track.type==='audio');
    const previous=new Map(this.textTracks.items.map(track=>[track.mpvId,track]));
    this.textTracks.replace(subs.map(track=>previous.get(track.id)||new MpvTextTrack(this,track.id,'mpv-sub-'+track.id,track.title||(track.external?'Subtitle':'Embedded'),track.lang||'und',track.external?track['external-filename']:undefined)));
    this.subtitleId=subs.find(track=>track.selected)?.id??null;
    this.audioTracks.replace(audio.map(track=>new MpvAudioTrack(this,track.id,'mpv-audio-'+track.id,[track.title,track.codec?.toUpperCase(),track['demux-channel-count']?track['demux-channel-count']+' ch':''].filter(Boolean).join(' · '),track.lang||'',track.selected?'main':'alternative')));
    this.audioId=audio.find(track=>track.selected)?.id??null;
    this.textTracks.dispatchEvent(new Event('addtrack'));this.audioTracks.dispatchEvent(new Event('addtrack'));
  }
}

// Files WebView2 usually cannot decode go straight to mpv; anything else falls back to it on error.
// `names` is the add-on's filename, name and description, where release names often carry the
// container ("Movie.2160p.TrueHD.REMUX.mkv [52 GB]") even when the URL does not.
export function prefersMpv(url:string,names=''){
  const inUrl=/\.(mkv|avi|wmv|flv|ts|m2ts|mov|vob|mpg|mpeg)(?:[?#]|$)/i,inName=/\.(mkv|avi|wmv|flv|m2ts|vob|mpg|mpeg)\b/i;
  return inUrl.test(url)||inName.test(names)||/^\/streaming-service\/[a-f\d]{40}\//i.test(url);
}

export function cssColorToHex(color:string){
  const match=/rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(color);
  return match?'#'+match.slice(1,4).map(value=>Number(value).toString(16).padStart(2,'0')).join(''):'#000000';
}
