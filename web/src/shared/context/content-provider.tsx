'use client';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Context, empty } from './visual';
import { saveVisual } from '@/services/visual';
import type { VisualData } from '../types/visual';

const EDITING_STORAGE_KEY = 'nada-editing';

export function ContentProvider({
  children,
  initial = empty,
  admin = false,
}: {
  children: ReactNode;
  initial?: VisualData;
  admin?: boolean;
}) {
  const [data, setData] = useState(initial);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!admin) {
      setEditing(false);
      try {
        sessionStorage.removeItem(EDITING_STORAGE_KEY);
      } catch {}
      return;
    }
    try {
      setEditing(sessionStorage.getItem(EDITING_STORAGE_KEY) === '1');
    } catch {}
  }, [admin]);

  const changeEditing = useCallback((value: boolean) => {
    setEditing(value);
    try {
      sessionStorage.setItem(EDITING_STORAGE_KEY, value ? '1' : '0');
    } catch {}
  }, []);

  async function save(body: Record<string, unknown>) {
    setData(await saveVisual(body));
  }

  return (
    <Context.Provider value={{ data, admin, editing, setEditing: changeEditing, save }}>
      {children}
    </Context.Provider>
  );
}
