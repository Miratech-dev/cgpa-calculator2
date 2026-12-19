import { Prisma } from "@prisma/client";
import { NextResponse } from "next/server";
import { attachSessionCookie, hashPassword } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import {
  deleteUploadedPhoto,
  saveProfilePhoto,
  UploadValidationError,
} from "@/lib/uploads";
import { validateSignUpFields } from "@/lib/validation";

export async function POST(request: Request) {
  let formData: FormData;
  try {
    formData = await request.formData();
  } catch {
    return NextResponse.json(
      { error: "Invalid form submission." },
      { status: 400 },
    );
  }

  const fullNameEntry = formData.get("fullName");
  const departmentEntry = formData.get("department");
  const facultyEntry = formData.get("faculty");
  const passwordEntry = formData.get("password");

  const fullName = typeof fullNameEntry === "string" ? fullNameEntry.trim() : "";
  const department =
    typeof departmentEntry === "string" ? departmentEntry.trim() : "";
  const faculty = typeof facultyEntry === "string" ? facultyEntry.trim() : "";
  const password = typeof passwordEntry === "string" ? passwordEntry : "";
  const photoEntry = formData.get("photo");

  const validation = validateSignUpFields({
    fullName,
    department,
    faculty,
    password,
  });

  if (!validation.valid) {
    return NextResponse.json(
      {
        error: "Please fix the highlighted fields.",
        fieldErrors: validation.fieldErrors,
      },
      { status: 400 },
    );
  }

  const fullNameKey = fullName.toLowerCase();
  const existingUser = await prisma.user.findUnique({
    where: { fullNameKey },
    select: { id: true },
  });

  if (existingUser) {
    return NextResponse.json(
      {
        error: "That Full Name is already registered.",
        fieldErrors: {
          fullName: "This Full Name is already taken. Please sign in or choose another.",
        },
      },
      { status: 409 },
    );
  }

  let photoPath: string | null = null;
  if (photoEntry instanceof File && photoEntry.size > 0) {
    try {
      photoPath = await saveProfilePhoto(photoEntry);
    } catch (error) {
      const message =
        error instanceof UploadValidationError
          ? error.message
          : "Unable to process uploaded photo.";
      return NextResponse.json(
        {
          error: message,
          fieldErrors: { photo: message },
        },
        { status: 400 },
      );
    }
  }

  try {
    const passwordHash = await hashPassword(password);
    const user = await prisma.user.create({
      data: {
        fullName,
        fullNameKey,
        department,
        faculty,
        passwordHash,
        photoPath,
      },
      select: {
        id: true,
        fullName: true,
        department: true,
        faculty: true,
        photoPath: true,
      },
    });

    const response = NextResponse.json({ user }, { status: 201 });
    await attachSessionCookie(response, user.id);
    return response;
  } catch (error) {
    await deleteUploadedPhoto(photoPath);

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === "P2002"
    ) {
      return NextResponse.json(
        {
          error: "That Full Name is already registered.",
          fieldErrors: {
            fullName: "This Full Name is already taken. Please sign in or choose another.",
          },
        },
        { status: 409 },
      );
    }

    console.error("Sign-up error:", error);
    const message =
      error instanceof Error && error.message.includes("SESSION_SECRET")
        ? "Authentication is not configured (SESSION_SECRET missing)."
        : "Unable to create account right now. Please try again.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

