import React from "react";

import { OwnerVenueDashboard } from "@/components/OwnerVenueDashboard";
import { Alert, AlertDescription } from "@/components/ui/alert";

export default async function OwnerVenueDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const venueId = Number(id);

  if (!Number.isInteger(venueId) || venueId <= 0) {
    return (
      <Alert className="mx-auto max-w-lg bg-red-100 text-red-950">
        <AlertDescription>شناسه مجموعه معتبر نیست.</AlertDescription>
      </Alert>
    );
  }

  return <OwnerVenueDashboard venueId={venueId} />;
}
