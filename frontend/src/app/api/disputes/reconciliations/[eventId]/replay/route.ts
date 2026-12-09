import { proxyDisputeRequest } from "../../../_proxy";

type RouteContext = {
  params: Promise<{ eventId: string }>;
};

export async function POST(request: Request, context: RouteContext) {
  const { eventId } = await context.params;
  return proxyDisputeRequest(request, {
    method: "POST",
    backendPath: `/admin/orders/dispute-reconciliations/${encodeURIComponent(eventId)}/replay`,
  });
}
