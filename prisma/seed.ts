import { PrismaClient } from "@prisma/client";
import bcryptjs from "bcryptjs";
import { calculateSemesterAndCGPA } from "../lib/calculator";

const prisma = new PrismaClient();

async function main() {
  const demoFullName = "Demo Student";
  const demoFullNameKey = demoFullName.trim().toLowerCase();
  const passwordHash = await bcryptjs.hash("demo1234", 10);

  const user = await prisma.user.upsert({
    where: { fullNameKey: demoFullNameKey },
    update: {
      fullName: demoFullName,
      department: "Computer Science",
      faculty: "Science",
      passwordHash,
    },
    create: {
      fullName: demoFullName,
      fullNameKey: demoFullNameKey,
      department: "Computer Science",
      faculty: "Science",
      passwordHash,
      photoPath: null,
    },
  });

  // Reset demo student's sample semesters so seeding is idempotent
  await prisma.semesterRecord.deleteMany({
    where: { userId: user.id },
  });

  // Sample Semester 1: Year 1 - 1st Semester (QP=35, CU=9, GPA=3.88)
  const sem1Courses = [
    { codeOrTitle: "CSC 101 - Introduction to Computing", creditUnit: 3, grade: "A" },
    { codeOrTitle: "MTH 101 - Elementary Mathematics I", creditUnit: 2, grade: "B" },
    { codeOrTitle: "PHY 101 - General Physics I", creditUnit: 4, grade: "C" },
  ];
  const sem1Calc = calculateSemesterAndCGPA(sem1Courses);

  await prisma.semesterRecord.create({
    data: {
      userId: user.id,
      yearLevel: 1,
      semester: 1,
      totalQualityPoints: sem1Calc.totalQualityPoints,
      totalCreditUnits: sem1Calc.totalCreditUnits,
      gpa: sem1Calc.gpa,
      cgpa: sem1Calc.cgpa,
      courses: {
        create: sem1Calc.courses,
      },
    },
  });

  // Sample Semester 2: Year 1 - 2nd Semester (QP=27, CU=6, GPA=4.50, CGPA=4.13)
  const sem2Courses = [
    { codeOrTitle: "CSC 102 - Programming Fundamentals", creditUnit: 3, grade: "B" },
    { codeOrTitle: "MTH 102 - Elementary Mathematics II", creditUnit: 3, grade: "A" },
  ];
  const sem2Calc = calculateSemesterAndCGPA(sem2Courses, [
    {
      totalQualityPoints: sem1Calc.totalQualityPoints,
      totalCreditUnits: sem1Calc.totalCreditUnits,
    },
  ]);

  await prisma.semesterRecord.create({
    data: {
      userId: user.id,
      yearLevel: 1,
      semester: 2,
      totalQualityPoints: sem2Calc.totalQualityPoints,
      totalCreditUnits: sem2Calc.totalCreditUnits,
      gpa: sem2Calc.gpa,
      cgpa: sem2Calc.cgpa,
      courses: {
        create: sem2Calc.courses,
      },
    },
  });

  console.log("Seeded demo student and sample semesters:");
  console.log("  Full Name: Demo Student");
  console.log("  Password:  demo1234");
  console.log("  Y1S1 GPA:  3.88 (QP=35, CU=9)");
  console.log("  Y1S2 GPA:  4.50 (QP=27, CU=6), Cumulative CGPA: 4.13");
}

main()
  .catch((error) => {
    console.error("Failed to seed database:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
