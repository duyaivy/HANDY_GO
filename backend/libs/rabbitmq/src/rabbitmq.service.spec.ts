import { Test, TestingModule } from '@nestjs/testing';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { RabbitMQService } from './rabbitmq.service.js';

describe('RabbitMQService', () => {
  let service: RabbitMQService;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RabbitMQService,
        {
          provide: 'RABBITMQ_CLIENT',
          useValue: {
            emit: () => ({ toPromise: () => Promise.resolve() }),
            send: () => ({ toPromise: () => Promise.resolve() }),
            close: () => Promise.resolve(),
          },
        },
      ],
    }).compile();

    service = module.get<RabbitMQService>(RabbitMQService);
  });

  it('should be defined', () => {
    expect(service).toBeDefined();
  });

  it('publishes persistent Nest envelopes on one confirm channel of the consumer connection', async () => {
    const publish = vi.fn().mockResolvedValue(true);
    const channel = { publish, on: vi.fn(), close: vi.fn() };
    const createChannel = vi.fn().mockReturnValue(channel);
    const connection = { isConnected: () => true, createChannel };
    const client = { emit: vi.fn(), send: vi.fn(), close: vi.fn() };
    const shared = new RabbitMQService(client as any);
    shared.useConsumerConnection(() => connection as any);

    await shared.emit('service_request.published', { eventId: 'event-1', requestId: 'request-1' });
    await shared.emit('order.created', { eventId: 'event-2' });

    expect(client.emit).not.toHaveBeenCalled();
    expect(createChannel).toHaveBeenCalledTimes(1);
    expect(createChannel).toHaveBeenCalledWith(expect.objectContaining({ confirm: true, publishTimeout: 5000 }));
    const [exchange, pattern, body, options] = publish.mock.calls[0];
    expect(exchange).toBe('handy-go.events');
    expect(pattern).toBe('service_request.published');
    expect(JSON.parse(body.toString())).toEqual({ pattern, data: { eventId: 'event-1', requestId: 'request-1' } });
    expect(options).toMatchObject({ persistent: true, timeout: 5000 });
    const assertExchange = vi.fn().mockResolvedValue({});
    await createChannel.mock.calls[0][0].setup({ assertExchange });
    expect(assertExchange).toHaveBeenCalledWith(exchange, 'topic', { durable: true });
  });

  it('does not open a fallback connection when the shared transport is unavailable', async () => {
    const client = { emit: vi.fn(), send: vi.fn(), close: vi.fn() };
    const shared = new RabbitMQService(client as any);
    const createChannel = vi.fn();
    shared.useConsumerConnection(() => ({ isConnected: () => false, createChannel }) as any);
    expect(shared.isConnected()).toBe(false);
    await expect(shared.emit('event', {})).rejects.toThrow('not connected');
    expect(createChannel).not.toHaveBeenCalled();
    expect(client.emit).not.toHaveBeenCalled();
    shared.useConsumerConnection(() => { throw new Error('Transport has not started'); });
    expect(shared.isConnected()).toBe(false);
    await expect(shared.emit('event', {})).rejects.toThrow('Transport has not started');
  });

  it('waits for the broker confirm and propagates failed confirms to the durable outbox', async () => {
    let confirm!: () => void;
    const pending = new Promise<boolean>(resolve => { confirm = () => resolve(true); });
    const publish = vi.fn().mockReturnValueOnce(pending).mockRejectedValueOnce(new Error('confirm timed out'));
    const channel = { publish, on: vi.fn(), close: vi.fn() };
    const connection = { isConnected: () => true, createChannel: () => channel, close: vi.fn() };
    const client = { close: vi.fn() };
    const shared = new RabbitMQService(client as any);
    shared.useConsumerConnection(() => connection as any);
    let acknowledged = false;
    const first = shared.emit('event', {}).then(() => { acknowledged = true; });
    await Promise.resolve();
    expect(acknowledged).toBe(false);
    confirm();
    await first;
    expect(acknowledged).toBe(true);
    await expect(shared.emit('event', {})).rejects.toThrow('confirm timed out');
    await shared.onModuleDestroy();
    expect(channel.close).toHaveBeenCalledOnce();
    expect(client.close).toHaveBeenCalledOnce();
    expect(connection.close).not.toHaveBeenCalled();
  });
});
