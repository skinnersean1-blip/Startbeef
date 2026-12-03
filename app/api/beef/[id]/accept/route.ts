import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { startBeef } from "@/lib/startBeef";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { id } = await params;
  const body = await req.json().catch(() => ({}));

  const beef = await prisma.beef.findUnique({ where: { id }, select: { durationHours: true } });
  if (!beef) return NextResponse.json({ error: "Beef not found" }, { status: 404 });

  const result = await startBeef({
    beefId: id,
    responderId: session.user.id,
    responderIsAnon: Boolean(body.responderIsAnon),
    durationHours: beef.durationHours,
  });

  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status });
  return NextResponse.json({ beef: result.beef });
}
