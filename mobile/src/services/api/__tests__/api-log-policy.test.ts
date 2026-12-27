import { apiLogPath, privateApiPayload } from '../api-log-policy';

it('never logs private chat, orders, or upload signatures', () => {
  expect(privateApiPayload('/conversations/id/messages?afterSequence=1')).toBe(
    true,
  );
  expect(privateApiPayload('/uploads/video/init')).toBe(true);
  expect(privateApiPayload('/uploads/image')).toBe(true);
  expect(privateApiPayload('/orders')).toBe(true);
  expect(privateApiPayload('/booking-proposals/me')).toBe(true);
  expect(privateApiPayload('/catalog/services')).toBe(false);
  expect(apiLogPath('/orders/private-id/status-history')).toBe('/orders');
  expect(apiLogPath('/booking-proposals/me?page=2')).toBe('/booking-proposals');
});
