import { Suspense } from "react";
import DisputeManagement from "@/feature/dispute/components/dispute-management";

export default function ComplaintsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-4 text-sm text-slate-500">
          Đang tải trang quản lý khiếu nại...
        </div>
      }
    >
      <DisputeManagement />
    </Suspense>
  );
}