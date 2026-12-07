import { proxyDisputeRequest } from "./_proxy";

const QUERY_KEYS = [
  "page",
  "limit",
  "search",
  "previousStatus",
  "disputedFrom",
  "disputedTo",
  "sortBy",
  "sortOrder",
];

export function GET(request: Request) {
  return proxyDisputeRequest(request, {
    method: "GET",
    backendPath: "/admin/orders/disputes",
    queryKeys: QUERY_KEYS,
  });
}
