import { Skeleton } from "@/components/ui/skeleton";

export default function ProfileSkeleton() {
    return (
        <div
            className="space-y-6"
            aria-busy="true"
            aria-label="Đang tải thông tin cá nhân"
        >
            <div className="space-y-2">
                <Skeleton className="h-8 w-48" />
                <Skeleton className="h-4 w-64 max-w-full" />
            </div>

            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white">
                <Skeleton className="h-28 w-full rounded-none sm:h-36" />

                <div className="relative flex flex-col items-center gap-5 px-6 pb-6 sm:flex-row sm:items-start">
                    <Skeleton className="-mt-12 h-28 w-28 shrink-0 rounded-full border-4 border-white" />

                    <div className="w-full flex-1 space-y-3 pt-3">
                        <Skeleton className="h-7 w-48 max-w-full" />
                        <Skeleton className="h-5 w-36" />
                        <Skeleton className="h-4 w-64 max-w-full" />
                    </div>
                </div>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white">
                <div className="flex items-center justify-between border-b border-slate-100 p-6">
                    <div className="flex items-center gap-3">
                        <Skeleton className="h-10 w-10 rounded-xl" />

                        <div className="space-y-2">
                            <Skeleton className="h-5 w-36" />
                            <Skeleton className="h-3 w-40" />
                        </div>
                    </div>

                    <Skeleton className="h-9 w-24" />
                </div>

                <div className="grid grid-cols-1 gap-5 p-6 md:grid-cols-2">
                    {Array.from({ length: 7 }).map(
                        (_, index) => (
                            <div
                                key={index}
                                className="space-y-2"
                            >
                                <Skeleton className="h-4 w-28" />
                                <Skeleton className="h-12 w-full rounded-xl" />
                            </div>
                        ),
                    )}
                </div>
            </div>
        </div>
    );
}