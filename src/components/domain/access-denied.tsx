import Link from "next/link";
import { Lock } from "lucide-react";
import { Card, CardBody } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button";

export function AccessDenied({
  title = "You do not have access to this area",
  description = "Your current role does not include permission for this record set. Ask an institution administrator if you believe this is a mistake.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <Card className="mx-auto max-w-xl">
      <CardBody className="flex flex-col items-center py-10 text-center">
        <span className="mb-4 flex h-11 w-11 items-center justify-center rounded-full border border-line bg-ivory-100 text-brass-600">
          <Lock className="h-5 w-5" />
        </span>
        <h1 className="font-display text-2xl text-forest">{title}</h1>
        <p className="mt-2 text-sm text-ink-muted">{description}</p>
        <div className="mt-5">
          <ButtonLink href="/overview" variant="secondary" size="sm">
            Back to overview
          </ButtonLink>
        </div>
        <p className="mt-4 text-xs text-ink-soft">
          <Link className="underline decoration-brass underline-offset-4" href="/settings">
            Review your membership
          </Link>
        </p>
      </CardBody>
    </Card>
  );
}
