import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { recalculateLaterSemesters } from "@/lib/recalculate";

export async function GET(
  _request: Request,
  context: { params: Promise<{ recordId: string }> },
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const { recordId } = await context.params;
  if (!recordId) {
    return NextResponse.json({ error: "Record ID is required." }, { status: 400 });
  }

  // Enforce ownership in the query: users can only read their own records.
  const record = await prisma.semesterRecord.findFirst({
    where: {
      id: recordId,
      userId: user.id,
    },
    include: {
      courses: {
        orderBy: { id: "asc" },
      },
    },
  });

  if (!record) {
    return NextResponse.json({ error: "Record not found." }, { status: 404 });
  }

  return NextResponse.json({ record }, { status: 200 });
}

export async function DELETE(
  _request: Request,
  context: { params: Promise<{ recordId: string }> },
) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  const { recordId } = await context.params;
  if (!recordId) {
    return NextResponse.json({ error: "Record ID is required." }, { status: 400 });
  }

  try {
    const existing = await prisma.semesterRecord.findFirst({
      where: {
        id: recordId,
        userId: user.id,
      },
      select: {
        id: true,
        yearLevel: true,
        semester: true,
      },
    });

    if (!existing) {
      return NextResponse.json({ error: "Record not found." }, { status: 404 });
    }

    await prisma.semesterRecord.delete({
      where: { id: existing.id },
    });

    const updates = await recalculateLaterSemesters(prisma, user.id, {
      yearLevel: existing.yearLevel,
      semester: existing.semester,
    });

    return NextResponse.json(
      {
        ok: true,
        deletedId: existing.id,
        recalculatedCount: updates.length,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("Failed to delete semester record:", error);
    return NextResponse.json(
      { error: "Unable to delete semester record. Please try again." },
      { status: 500 },
    );
  }
}
