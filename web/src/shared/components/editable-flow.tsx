'use client';
import { Children, cloneElement, isValidElement, useContext, type ReactNode, type ReactElement } from 'react';
import { Scope, useVisual } from '../context/visual';
import { resolveOrder, orderAttributes } from '../utils/editor-order';

/** Keeps the existing DOM hierarchy: only sibling content blocks change order. */
export function EditableFlow({group,children}:{group:string;children:ReactNode}) {
  const scope = useContext(Scope);
  const {data, editing, admin} = useVisual();
  const key = `${scope}/order:${group}`;
  const nodes = Children.toArray(children).filter(isValidElement) as ReactElement<Record<string,unknown>>[];
  const ids = nodes.map((_,i)=>String(i));
  const order = resolveOrder(ids, data.visualCopy[key]);
  return <>{order.map(id=>{
    const node=nodes[ids.indexOf(id)];
    return cloneElement(node,{...orderAttributes(admin&&editing,key,id,order),key:id});
  })}</>;
}
