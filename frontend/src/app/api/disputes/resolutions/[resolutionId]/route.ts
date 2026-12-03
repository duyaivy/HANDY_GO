import { proxyDisputeRequest } from "../../_proxy";

type RouteContext = {
  params: Promise<{ resolutionId: string }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { resolutionId } = await context.params;
  return proxyDisputeRequest(request, {
    method: "GET",
    backendPath: `/admin/orders/dispute-resolutions/${encodeURIComponent(resolutionId)}`,
  });
}
