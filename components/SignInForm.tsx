"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import React, { useState } from "react";
import { type SignInField, validateSignInFields } from "@/lib/validation";
import { useToast } from "./ToastProvider";

interface SignInResponse {
  error?: string;
  fieldErrors?: Partial<Record<SignInField, string>>;
}

export function SignInForm() {
  const router = useRouter();
  const { showToast } = useToast();

  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Partial<Record<SignInField, string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  function clearFieldError(field: SignInField) {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const validation = validateSignInFields({ fullName, password });
    if (!validation.valid) {
      setFieldErrors(validation.fieldErrors);
      showToast("Please enter your Full Name and Password.", "error");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch("/api/auth/signin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fullName: fullName.trim(),
          password,
        }),
      });

      const data = (await response.json().catch(() => ({}))) as SignInResponse;

      if (!response.ok) {
        if (data.fieldErrors) {
          setFieldErrors(data.fieldErrors);
        }
        const fallbackMessage =
          response.status === 401
            ? "Invalid Full Name or Password."
            : "Unable to sign in right now. Please try again.";
        const message = data.error || fallbackMessage;
        setFormError(message);
        showToast(message, "error");
        return;
      }

      showToast("Signed in successfully!", "success");
      router.push("/dashboard");
      router.refresh();
    } catch {
      const message = "Network error while signing in. Please try again.";
      setFormError(message);
      showToast(message, "error");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {formError ? (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm font-medium text-rose-800"
        >
          {formError}
        </div>
      ) : null}

      <div>
        <label htmlFor="fullName" className="block text-sm font-medium text-slate-700">
          Full Name
        </label>
        <input
          id="fullName"
          name="fullName"
          type="text"
          autoComplete="username"
          required
          value={fullName}
          onChange={(e) => {
            setFullName(e.target.value);
            clearFieldError("fullName");
          }}
          aria-invalid={Boolean(fieldErrors.fullName)}
          aria-describedby={fieldErrors.fullName ? "signin-fullName-error" : undefined}
          placeholder="Enter your full name"
          className={`mt-1.5 w-full rounded-xl border px-3.5 py-2.5 text-sm text-slate-900 placeholder-slate-400 outline-none transition ${
            fieldErrors.fullName
              ? "border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"
              : "border-slate-300 bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
          }`}
        />
        {fieldErrors.fullName ? (
          <p id="signin-fullName-error" className="mt-1.5 text-xs font-medium text-rose-600">
            {fieldErrors.fullName}
          </p>
        ) : null}
      </div>

      <div>
        <label htmlFor="password" className="block text-sm font-medium text-slate-700">
          Password
        </label>
        <div className="relative mt-1.5">
          <input
            id="password"
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete="current-password"
            required
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              clearFieldError("password");
            }}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={fieldErrors.password ? "signin-password-error" : undefined}
            placeholder="Enter your password"
            className={`w-full rounded-xl border py-2.5 pl-3.5 pr-16 text-sm text-slate-900 placeholder-slate-400 outline-none transition ${
              fieldErrors.password
                ? "border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-2 focus:ring-rose-500/20"
                : "border-slate-300 bg-white focus:border-indigo-600 focus:ring-2 focus:ring-indigo-500/20"
            }`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((prev) => !prev)}
            className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 text-xs font-semibold text-slate-500 transition hover:bg-slate-100 hover:text-slate-700"
          >
            {showPassword ? "Hide" : "Show"}
          </button>
        </div>
        {fieldErrors.password ? (
          <p id="signin-password-error" className="mt-1.5 text-xs font-medium text-rose-600">
            {fieldErrors.password}
          </p>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full cursor-pointer rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isSubmitting ? "Signing in..." : "Sign In"}
      </button>

      <p className="pt-1 text-center text-sm text-slate-600">
        Don&apos;t have an account?{" "}
        <Link
          href="/"
          className="font-semibold text-indigo-600 hover:text-indigo-700 hover:underline"
        >
          Sign up
        </Link>
      </p>
    </form>
  );
}

