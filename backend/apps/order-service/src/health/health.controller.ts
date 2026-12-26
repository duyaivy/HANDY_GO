import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { RabbitMQService } from '@app/rabbitmq';

@Controller('health')
export class HealthController {
  constructor(private readonly rabbitmq: RabbitMQService) {}

  @Get()
  check() {
    if (!this.rabbitmq.isConnected()) {
      throw new ServiceUnavailableException({ status: 'degraded', service: 'order-service', dependency: 'rabbitmq' });
    }
    return {
      status: 'ok',
      service: 'order-service',
      timestamp: new Date().toISOString(),
    };
  }
}
