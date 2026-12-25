import { NavLink } from 'react-router-dom';
import { Compass, Clapperboard, Tv, Drama, Library } from '@/components/icons';
const items=[{to:'/',label:'Discover',icon:Compass},{to:'/movies',label:'Movies',icon:Clapperboard},{to:'/tv-series',label:'Series',icon:Tv},{to:'/anime',label:'Anime',icon:Drama},{to:'/library',label:'My List',icon:Library}];
export default function MobileBottomNav(){
  return <nav className="mobile-dock" aria-label="Mobile navigation"><div className="dock-glass"><div className="glass-surface__content"><div className="dock-links">{items.map(({to,label,icon:Icon})=><NavLink end={to==='/'} key={to} to={to}><span className="dock-icon"><Icon size={22} strokeWidth={1.7}/></span><span>{label}</span></NavLink>)}</div></div></div></nav>;
}
