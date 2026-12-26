"use client";

import Link from "next/link";
import { useEffect } from "react";
import { Button, buttonClasses } from "@/components/ui/Button";
import { useMessages } from "@/lib/locale-context";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const m = useMessages();
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div className="grid min-h-dvh place-items-center bg-hero-glow px-4">
      <div className="max-w-md text-center">
        <span
          aria-hidden
          className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-danger/10 text-lg font-extrabold text-danger"
        >
          !
        </span>
        <h1 className="mt-4 text-xl font-extrabold text-text">
          {m.errorPage.title}
        </h1>
        <p className="mt-2 text-sm leading-7 text-text-muted">
          {m.errorPage.body}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <Button onClick={reset}>{m.errorPage.retry}</Button>
          <Link href="/" className={buttonClasses({ variant: "ghost" })}>
            {m.errorPage.home}
          </Link>
        </div>
      </div>
    </div>
  );
}
