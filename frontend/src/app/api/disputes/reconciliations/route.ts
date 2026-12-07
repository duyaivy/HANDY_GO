import { proxyDisputeRequest } from "../_proxy";

const QUERY_KEYS = ["status", "orderId", "page", "limit"];

export function GET(request: Request) {
  return proxyDisputeRequest(request, {
    method: "GET",
    backendPath: "/admin/orders/dispute-reconciliations",
    queryKeys: QUERY_KEYS,
  });
}
