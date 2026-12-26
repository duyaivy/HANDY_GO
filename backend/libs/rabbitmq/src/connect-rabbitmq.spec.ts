import { describe, expect, it, vi } from 'vitest';
import { connectRabbitMQ } from './connect-rabbitmq.js';
import { RabbitMQService } from './rabbitmq.service.js';

describe('connectRabbitMQ', () => {
  it('binds the publisher lazily to the same Nest consumer transport and preserves queue settings', () => {
    const connection = { isConnected: () => true };
    const transport = { unwrap: vi.fn().mockReturnValue(connection) };
    const publisher = { useConsumerConnection: vi.fn() };
    const app = { connectMicroservice: vi.fn().mockReturnValue(transport), get: vi.fn().mockReturnValue(publisher) };
    expect(connectRabbitMQ(app as any, 'bidding-service', 5)).toBe(transport);
    expect(app.connectMicroservice).toHaveBeenCalledWith(expect.objectContaining({
      options: expect.objectContaining({ queue: 'bidding-service', prefetchCount: 5, noAck: false, persistent: true }),
    }));
    expect(app.get).toHaveBeenCalledWith(RabbitMQService);
    expect(transport.unwrap).not.toHaveBeenCalled();
    expect(publisher.useConsumerConnection.mock.calls[0][0]()).toBe(connection);
  });
});
