import { NextResponse } from 'next/server';
import { requireUser } from '@/lib/session';
import { apiError } from '@/lib/api-error';
import { listZReports } from '@/lib/reports';

// Historique des clôtures Z.
export async function GET(request: Request) {
  try {
    await requireUser(false, 'rapports');
    const before = Number(new URL(request.url).searchParams.get('before'));
    return NextResponse.json(await listZReports(50, Number.isSafeInteger(before) && before>0 ? before : undefined));
  } catch (error) {
    return apiError(error);
  }
}
