import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/session';
import { apiError } from '@/lib/api-error';
import { archive } from '@/lib/reports';
export async function GET(req: Request) {
  try {
    await requireUser(false, 'rapports');
    const params = new URL(req.url).searchParams;
    const type = params.get('type'),
      page = Number(params.get('page'));
    if (
      (type !== 'X' && type !== 'Z' && type !== 'A') ||
      !Number.isSafeInteger(page) ||
      page < 0 ||
      page > 100000
    )
      throw Error('Historique invalide.');
    return NextResponse.json(await archive(type, params.get('id'), page));
  } catch (error) {
    return apiError(error);
  }
}
