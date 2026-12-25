import { Link } from 'react-router-dom';
import MainLayout from '@/layouts/MainLayout';
import { Button } from '@/components/ui/button';
import { useEffect } from 'react';
import { useSEO } from '@/hooks/useSEO';
export default function NotFound(){
  useSEO({title:'Page not found — A&D MAX'});
  useEffect(()=>{document.querySelector('meta[name="robots"]')?.setAttribute('content','noindex, follow');},[]);
  return <MainLayout><div className="empty-state min-h-[60vh]"><p className="eyebrow">Error 404</p><h1>Page not found</h1><p>This page may have moved, or the link may have taken a wrong turn.</p><Button asChild><Link to="/">Back to discover</Link></Button></div></MainLayout>;
}
