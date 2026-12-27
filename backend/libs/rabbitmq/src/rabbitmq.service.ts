import { Inject, Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ClientProxy } from '@nestjs/microservices';
import { lastValueFrom } from 'rxjs';
import type { AmqpConnectionManager, ChannelWrapper } from 'amqp-connection-manager';
import type { ConfirmChannel } from 'amqplib';
import { optionalValue } from '../../config/src/optional-env.js';

@Injectable()
export class RabbitMQService implements OnModuleDestroy {
  private consumerConnection?: () => AmqpConnectionManager;
  private publisher?: ChannelWrapper;
  private readonly logger = new Logger(RabbitMQService.name);
  constructor(
    @Inject('RABBITMQ_CLIENT')
    private readonly client: ClientProxy,
  ) {}

  /** Reuse the transport connection; publishing needs a channel, not another TCP connection. */
  useConsumerConnection(connection: () => AmqpConnectionManager): void {
    this.consumerConnection = connection;
  }

  isConnected(): boolean {
    try {
      return this.consumerConnection?.().isConnected() ?? false;
    } catch {
      return false;
    }
  }

  async emit<T>(pattern: string, data: T): Promise<void> {
    if (this.consumerConnection) {
      const connection = this.consumerConnection();
      if (!connection.isConnected()) {
        throw new Error('RabbitMQ transport is not connected');
      }
      const exchange = optionalValue(process.env.RABBITMQ_EXCHANGE) ?? 'handy-go.events';
      if (!this.publisher) {
        this.publisher = connection.createChannel({
          name: 'shared-event-publisher',
          json: false,
          confirm: true,
          publishTimeout: 5000,
          setup: (channel: ConfirmChannel) => channel.assertExchange(exchange, 'topic', { durable: true }),
        });
        this.publisher.on('error', () => this.logger.error('RabbitMQ publisher channel setup failed; durable events remain pending'));
      }
      // Keep the Nest RMQ wire envelope and wait for the broker confirmation.
      await this.publisher.publish(exchange, pattern, Buffer.from(JSON.stringify({ pattern, data })), {
        persistent: true,
        timeout: 5000,
      });
      return;
    }
    await this.client.emit(pattern, data).toPromise();
  }

  async send<TRequest, TResponse>(
    pattern: string,
    data: TRequest,
  ): Promise<TResponse> {
    return lastValueFrom(this.client.send<TResponse, TRequest>(pattern, data));
  }

  async onModuleDestroy(): Promise<void> {
    await this.publisher?.close();
    await this.client.close();
  }
}
