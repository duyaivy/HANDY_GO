import { useRouter } from 'expo-router';
import { Button } from '@/components/ui/button';
import { RouteNames } from '@/constants/route-names';
import { useConnectivity } from '@/lib/network/connectivity';
import { useAuthStore } from '@/stores/use-auth-store';
import { useBookingDraftStore } from '../../stores/use-booking-draft-store';

export function ContinueBooking() {
  const router = useRouter();
  const localDraftId = useBookingDraftStore(state => state.localDraftId);
  const hasSubmission = useBookingDraftStore(state => Boolean(state.createdRequestId || state.createUncertain));
  const published = useBookingDraftStore(state => state.publishedBooking);
  const offline = useConnectivity(state => state.connected === false);
  const onlineSession = useAuthStore.use.isAuthenticated();
  if (localDraftId) {
    return (
      <Button
        label="Tiếp tục bản nháp"
        variant="outline"
        onPress={() => router.push(hasSubmission ? RouteNames.CUSTOMER_BOOKING_SUMMARY : RouteNames.CUSTOMER_BOOKING)}
      />
    );
  }
  if (published && onlineSession && !offline) {
    return (
      <Button
        label="Xem yêu cầu đã gửi"
        variant="outline"
        onPress={() => router.push(published.status === 'open_for_bidding' || published.status === 'bidding_closed'
          ? { pathname: RouteNames.CUSTOMER_BOOKING_RADAR, params: { requestId: published.id, serviceName: published.serviceName } }
          : {
              pathname: RouteNames.CUSTOMER_ORDERS,
              params: { tab: published.status === 'converted_to_order' ? 'In process' : 'Cancelled' },
            })}
      />
    );
  }
  return null;
}
