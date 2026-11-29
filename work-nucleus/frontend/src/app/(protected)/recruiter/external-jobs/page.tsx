import { Suspense } from "react";
import { ExternalJobsWorkspace } from "@/components/external-jobs/ExternalJobsWorkspace";
import { ExternalJobSkeletonGrid } from "@/components/external-jobs/ExternalJobSkeleton";

export default function RecruiterExternalJobsPage() {
  return (
    <Suspense
      fallback={
        <div className="max-w-7xl mx-auto px-6 py-8">
          <ExternalJobSkeletonGrid count={6} />
        </div>
      }
    >
      <ExternalJobsWorkspace portal="recruiter" />
    </Suspense>
  );
}
