'use client';
import Link from 'next/link';
import { Copy } from './copy';
import { nav } from '../constants/navigation';
import { useVisual } from '../context/visual';
import { resolveOrder, orderAttributes } from '../utils/editor-order';

export function NavigationLinks({mobile=false,onNavigate}:{mobile?:boolean;onNavigate?:()=>void}) {
  const {data,admin,editing}=useVisual();
  const key='global/order:navigation';
  const order=resolveOrder(nav.map(([,path])=>path),data.visualCopy[key]);
  return <>{order.map((path,index)=>{
    const name=nav.find(([,p])=>p===path)![0];
    return <Link key={path} href={path} {...orderAttributes(admin&&editing,key,path,order)} style={mobile?{'--menu-index':index} as React.CSSProperties:undefined} onClick={onNavigate}><Copy id={`nav.${path}`}>{name}</Copy>{mobile&&<span aria-hidden="true">↗</span>}</Link>;
  })}</>;
}
