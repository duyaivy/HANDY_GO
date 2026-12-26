import { PaymentServiceModule } from './payment-service.module.js';
import { bootstrapApplication } from '@app/common';
import { connectRabbitMQ, RABBITMQ_QUEUES } from '@app/rabbitmq';

await bootstrapApplication(PaymentServiceModule, {
  connectMicroservices: (app) => {
    connectRabbitMQ(app, RABBITMQ_QUEUES.PAYMENT, 10);
  },
});
