import type { INestApplication } from '@nestjs/common';
import type { AmqpConnectionManager } from 'amqp-connection-manager';
import { createRabbitMQOptions } from './rabbitmq.config.js';
import { RabbitMQService } from './rabbitmq.service.js';

/** One TCP connection per service for its consumer and confirmed event publisher. */
export function connectRabbitMQ(app: INestApplication, queue: string, prefetchCount = 10) {
  const transport = app.connectMicroservice(createRabbitMQOptions(queue, prefetchCount));
  app.get(RabbitMQService).useConsumerConnection(() => transport.unwrap<AmqpConnectionManager>());
  return transport;
}
