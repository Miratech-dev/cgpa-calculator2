import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import {
  isEarlierSemester,
  parseCalculationMode,
  parseSemesterNumber,
  parseYearLevel,
} from "@/lib/academic-records";
import { getSessionUser } from "@/lib/auth";
import {
  type CalculatedCourse,
  calculateSemesterAndCGPA,
} from "@/lib/calculator";
import { type RawCourseRow, validateCourseRows } from "@/lib/course-validation";
import { prisma } from "@/lib/prisma";
import { recalculateLaterSemesters } from "@/lib/recalculate";

interface CalculateRequestBody {
  mode?: unknown;
  yearLevel?: unknown;
  semester?: unknown;
  courses?: unknown;
}

/**
 * Inserts course rows in a single parameterized SQL statement so it runs cleanly
 * over stateless HTTP adapters (PrismaNeonHttp) without starting a DB transaction.
 * Generated IDs share a monotonic prefix + zero-padded index so `orderBy: { id: "asc" }`
 * preserves the submitted course row order.
 */
async function insertCoursesForRecord(
  semesterRecordId: string,
  courses: readonly CalculatedCourse[],
): Promise<string[]> {
  const batchPrefix = Date.now().toString(36).padStart(10, "0");
  const rows = courses.map((course, index) => ({
    id: `${batchPrefix}-${String(index).padStart(4, "0")}-${crypto.randomUUID().slice(0, 8)}`,
    semesterRecordId,
    codeOrTitle: course.codeOrTitle,
    creditUnit: course.creditUnit,
    grade: course.grade,
    gradePoint: course.gradePoint,
    qualityPoint: course.qualityPoint,
  }));

  const values = Prisma.join(
    rows.map(
      (row) =>
        Prisma.sql`(${row.id}, ${row.semesterRecordId}, ${row.codeOrTitle}, ${row.creditUnit}, ${row.grade}, ${row.gradePoint}, ${row.qualityPoint})`,
    ),
  );

  await prisma.$executeRaw`
    INSERT INTO "Course" ("id", "semesterRecordId", "codeOrTitle", "creditUnit", "grade", "gradePoint", "qualityPoint")
    VALUES ${values}
  `;

  return rows.map((row) => row.id);
}

export async function POST(request: Request) {
  const user = await getSessionUser();
  if (!user) {
    return NextResponse.json(
      { error: "Authentication required." },
      { status: 401 },
    );
  }

  let body: CalculateRequestBody;
  try {
    const parsed: unknown = await request.json();
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return NextResponse.json(
        { error: "Invalid request payload." },
        { status: 400 },
      );
    }
    body = parsed as CalculateRequestBody;
  } catch {
    return NextResponse.json(
      { error: "Invalid request payload." },
      { status: 400 },
    );
  }

  const mode = parseCalculationMode(body.mode) ?? "gpa";
  const yearLevel = parseYearLevel(body.yearLevel);
  const semester = parseSemesterNumber(body.semester);

  if (!yearLevel || !semester) {
    return NextResponse.json(
      { error: "Please select a valid Year (1–8) and Semester (1 or 2)." },
      { status: 400 },
    );
  }

  const validation = validateCourseRows(body.courses as RawCourseRow[]);
  if (!validation.valid) {
    return NextResponse.json(
      {
        error: validation.formError ?? "Invalid course entries.",
        rowErrors: validation.rowErrors,
      },
      { status: 400 },
    );
  }

  try {
    const existingRecords = await prisma.semesterRecord.findMany({
      where: { userId: user.id },
      select: {
        id: true,
        yearLevel: true,
        semester: true,
        totalQualityPoints: true,
        totalCreditUnits: true,
        gpa: true,
        cgpa: true,
      },
      orderBy: [{ yearLevel: "asc" }, { semester: "asc" }],
    });

    const earlierRecords = existingRecords.filter((record) =>
      isEarlierSemester(record, { yearLevel, semester }),
    );

    const calculated = calculateSemesterAndCGPA(
      validation.courses,
      earlierRecords,
    );

    const currentExisting = existingRecords.find(
      (record) =>
        record.yearLevel === yearLevel && record.semester === semester,
    );

    let upsertedId: string;

    if (currentExisting) {
      const updated = await prisma.semesterRecord.update({
        where: { id: currentExisting.id },
        data: {
          totalQualityPoints: calculated.totalQualityPoints,
          totalCreditUnits: calculated.totalCreditUnits,
          gpa: calculated.gpa,
          cgpa: calculated.cgpa,
        },
        select: { id: true, gpa: true, cgpa: true },
      });

      const insertedCourseIds = await insertCoursesForRecord(
        updated.id,
        calculated.courses,
      );

      await prisma.course.deleteMany({
        where: {
          semesterRecordId: updated.id,
          id: { notIn: insertedCourseIds },
        },
      });

      upsertedId = updated.id;
    } else {
      const created = await prisma.semesterRecord.create({
        data: {
          userId: user.id,
          yearLevel,
          semester,
          totalQualityPoints: calculated.totalQualityPoints,
          totalCreditUnits: calculated.totalCreditUnits,
          gpa: calculated.gpa,
          cgpa: calculated.cgpa,
        },
        select: { id: true, gpa: true, cgpa: true },
      });

      try {
        await insertCoursesForRecord(created.id, calculated.courses);
      } catch (insertError) {
        // Compensate if course insertion fails because HTTP mode has no multi-statement transaction.
        await prisma.semesterRecord
          .delete({ where: { id: created.id } })
          .catch(() => {});
        throw insertError;
      }

      upsertedId = created.id;
    }

    // Recompute CGPA for any chronologically later semesters if an earlier semester was added/updated.
    await recalculateLaterSemesters(prisma, user.id, { yearLevel, semester });

    const savedRecord = {
      id: upsertedId,
      mode,
      yearLevel,
      semester,
      totalQualityPoints: calculated.totalQualityPoints,
      totalCreditUnits: calculated.totalCreditUnits,
      gpa: calculated.gpa,
      cgpa: calculated.cgpa,
    };

    return NextResponse.json(
      {
        recordId: savedRecord.id,
        record: savedRecord,
      },
      { status: 200 },
    );
  } catch (error) {
    console.error("Failed to calculate and save semester record:", error);
    return NextResponse.json(
      { error: "Unable to save semester calculation. Please try again." },
      { status: 500 },
    );
  }
}

