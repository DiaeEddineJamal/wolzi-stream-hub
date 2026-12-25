export function artworkSize(url:string,size:string){return url?.replace(/(image\.tmdb\.org\/t\/p\/)(?:w\d+|original)\//,`$1${size}/`);}
// TMDB has no backdrop between 1280 px and the 4K original (~2 MB). For screens that would stretch the
// 1280 px copy, wsrv.nl (a free, open-source image CDN) resizes the original to a 1920 or 2560 px WebP of
// roughly 250 or 430 KB: sharp, at about the weight of the 1280 px JPEG. Phones and tablets stay on TMDB's
// 780/1280 px files. If the resizer fails, dropResizedCandidates falls back to TMDB's own sizes.
const RESIZER='https://wsrv.nl/';
const largeScreen=typeof window!=='undefined'&&window.innerWidth>=1024;
const resized=(url:string,width:number)=>RESIZER+'?url='+encodeURIComponent(artworkSize(url,'original').replace(/^https?:\/\//,''))+'&w='+width+'&we&output=webp&q=80';
export function artworkSet(url:string,kind:'poster'|'backdrop'='backdrop'){
  if(!url?.includes('image.tmdb.org/t/p/'))return undefined;
  const sizes=kind==='poster'?['w185','w342','w500','w780']:['w780','w1280'];
  const set=sizes.map(size=>artworkSize(url,size)+' '+size.slice(1)+'w');
  if(kind==='backdrop'&&largeScreen)set.push(resized(url,1920)+' 1920w',resized(url,2560)+' 2560w');
  return set.join(', ');
}
/** After a load error: removes the resized candidates so the image retries with TMDB's sizes. False if there were none. */
export function dropResizedCandidates(image:HTMLImageElement){
  if(!image.srcset.includes(RESIZER))return false;
  image.srcset=image.srcset.split(', ').filter(candidate=>!candidate.startsWith(RESIZER)).join(', ');
  return true;
}
export function paletteFromPixels(pixels:ArrayLike<number>){
  const bins=new Map<string,{r:number;g:number;b:number;weight:number}>();
  for(let i=0;i<pixels.length;i+=4){
    const r=pixels[i],g=pixels[i+1],b=pixels[i+2],max=Math.max(r,g,b),min=Math.min(r,g,b);
    if(max<30||min>220)continue;
    const weight=1+(max-min)/40,key=[r>>5,g>>5,b>>5].join(',');
    const color=bins.get(key)||{r:0,g:0,b:0,weight:0};color.r+=r*weight;color.g+=g*weight;color.b+=b*weight;color.weight+=weight;bins.set(key,color);
  }
  const dominant=[...bins.values()].sort((a,b)=>b.weight-a.weight)[0];
  const rgb=dominant?[dominant.r,dominant.g,dominant.b].map(v=>Math.round(v/dominant.weight)):[80,80,80];
  return {'--scene-color':'#161616','--scene-accent':`rgb(${rgb.join(' ')})`,'--scene-glow':`rgb(${rgb.map(v=>Math.round(v*.6)).join(' ')})`};
}
