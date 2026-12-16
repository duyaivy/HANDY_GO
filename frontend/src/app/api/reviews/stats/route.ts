
import { proxyReview } from "../_proxy";

export function GET(request: Request) {
  return proxyReview(request, "GET", "/stats");
}
