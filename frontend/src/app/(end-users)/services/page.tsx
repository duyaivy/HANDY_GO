import React, { Suspense } from "react";
import CategoryService from "@/feature/end-user/categories-service/components/CategoryService";

// Next.js Route: /(end-users)/services
export default function CategoryServiceAppPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-white" />}>
      <CategoryService />
    </Suspense>
  );
}
