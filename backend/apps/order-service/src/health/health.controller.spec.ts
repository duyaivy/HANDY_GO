import { Test, TestingModule } from '@nestjs/testing';
import { HealthController } from './health.controller.js';
import { RabbitMQService } from '@app/rabbitmq';
import { vi } from 'vitest';

describe('HealthController', () => {
  let controller: HealthController;
  const isConnected = vi.fn();

  beforeEach(async () => {
    isConnected.mockReturnValue(true);
    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [{ provide: RabbitMQService, useValue: { isConnected } }],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('should be defined', () => {
    expect(controller).toBeDefined();
  });

  it('does not report healthy when requests cannot reach matching and bidding', () => {
    expect(controller.check()).toMatchObject({ status: 'ok' });
    isConnected.mockReturnValue(false);
    expect(() => controller.check()).toThrow(expect.objectContaining({ status: 503 }));
  });
});
