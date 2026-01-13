/**
 * RabbitMQ metrics helpers
 * Track message processing, failures, and queue lag
 */

import { inc, observe } from './metrics';

/**
 * Track RabbitMQ message processed successfully
 */
export function trackMessageProcessed(queue: string, eventType: string, durationMs: number): void {
  inc('rabbitmq_messages_processed_total', { queue, event_type: eventType });
  observe('rabbitmq_message_processing_duration_seconds', { queue, event_type: eventType }, durationMs / 1000);
}

/**
 * Track RabbitMQ message failed
 */
export function trackMessageFailed(queue: string, eventType: string, reason: string): void {
  inc('rabbitmq_messages_failed_total', { queue, event_type: eventType, reason });
}

/**
 * Track RabbitMQ message sent to DLQ
 */
export function trackMessageDLQ(queue: string, eventType: string, retries: number): void {
  inc('rabbitmq_messages_dlq_total', { queue, event_type: eventType });
  observe('rabbitmq_message_retries', { queue, event_type: eventType }, retries);
}

/**
 * Track RabbitMQ message retry
 */
export function trackMessageRetry(queue: string, eventType: string, retryCount: number): void {
  inc('rabbitmq_messages_retry_total', { queue, event_type: eventType });
  observe('rabbitmq_message_retry_count', { queue, event_type: eventType }, retryCount);
}

