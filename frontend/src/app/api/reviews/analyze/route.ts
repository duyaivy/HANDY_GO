
import { proxyReview } from "../_proxy";

export function POST(request: Request) {
  return proxyReview(request, "POST", "/analyze");
}
