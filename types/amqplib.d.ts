declare module 'amqplib' {
  export type MessageProperties = {
    headers?: Record<string, unknown>;
    contentType?: string;
    persistent?: boolean;
  };

  export type ConsumeMessage = {
    content: { toString: () => string };
    properties: MessageProperties;
  };

  export type Channel = {
    assertExchange(name: string, type: string, options?: unknown): Promise<unknown>;
    assertQueue(name: string, options?: unknown): Promise<unknown>;
    bindQueue(queue: string, exchange: string, routingKey: string): Promise<unknown>;
    publish(exchange: string, routingKey: string, content: unknown, options?: MessageProperties): boolean;
    sendToQueue(queue: string, content: unknown, options?: MessageProperties): boolean;
    consume(
      queue: string,
      onMessage: (msg: ConsumeMessage | null) => void,
      options?: { noAck?: boolean },
    ): Promise<unknown>;
    ack(message: ConsumeMessage): void;
    prefetch(count: number): Promise<void> | void;
  };

  export type ConfirmChannel = Channel & {
    waitForConfirms(): Promise<void>;
  };

  export type Connection = {
    createChannel(): Promise<Channel>;
    createConfirmChannel(): Promise<ConfirmChannel>;
  };

  export function connect(url: string): Promise<Connection>;
}


