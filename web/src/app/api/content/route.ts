import {read} from '../../../../lib/store';
import {NextResponse} from 'next/server';
export async function GET(){return NextResponse.json((await read()).copy,{headers:{'Cache-Control':'no-store'}})}
